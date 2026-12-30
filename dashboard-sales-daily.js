// Date and amount fields come from the same filtered sales rows as the workbook.
// Keep split payments under the method recorded on the receipt, exactly once.
import { PDFDocument, PageSizes, rgb } from '/dashboard-vendor-pdf.js';
import { makeText, amount, show, sum } from '/dashboard-sales-text.js';
import { validateRange } from '/dashboard-data.js';

const [W, H] = PageSizes.A4;
const pad = 31, width = W - pad * 2;
const green = rgb(.03, .32, .245), ink = rgb(.085, .18, .16), muted = rgb(.26, .38, .34);
const pale = rgb(.937, .974, .955), stripe = rgb(.961, .978, .97), white = rgb(1, 1, 1);
const number = new Intl.NumberFormat('id-ID');
const dayLabel = new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
const periodLabel = new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', dateStyle: 'long' });
const dayMs = 86400000;

const methodValue = (bucket, name) => bucket.methods.has(name) ? bucket.methods.get(name) : 0n;
const bucket = () => ({ count: 0, receipts: 0n, refunds: 0n, net: 0n, methods: new Map() });

function groupSales(model) {
  if (model.view !== 'sales') throw new TypeError('Rekap harian hanya tersedia untuk laporan penjualan.');
  const { start, end } = validateRange(model.range);
  const [date, method, total, refund, net] = ['Tanggal usaha', 'Metode', 'Total struk', 'Refund', 'Penerimaan bersih']
    .map(name => {
      const index = model.headers.indexOf(name);
      if (index === -1) throw new TypeError('Kolom penjualan tidak lengkap. Muat ulang laporan.');
      return index;
    });
  const days = new Map(), period = bucket();
  for (let time = Date.parse(start); time <= Date.parse(end); time += dayMs) {
    days.set(new Date(time).toISOString().slice(0, 10), { ...bucket(), label: dayLabel.format(time) });
  }
  for (const row of model.rows) {
    const day = days.get(row[date]);
    if (!day) throw new TypeError('Tanggal struk di luar periode. Muat ulang laporan.');
    const name = String(row[method] ?? '').trim() || '—';
    const receipts = amount(row[total]), refunds = amount(row[refund]), remaining = amount(row[net]);
    for (const b of [day, period]) {
      b.count++;
      b.receipts = sum(b.receipts, receipts);
      b.refunds = sum(b.refunds, refunds);
      b.net = sum(b.net, remaining);
      b.methods.set(name, sum(methodValue(b, name), remaining));
    }
  }
  const methods = [...period.methods.keys()].sort((a, b) =>
    Number(/^tunai$/i.test(b)) - Number(/^tunai$/i.test(a)) || a.localeCompare(b, 'id'));
  return { days: [...days.values()], methods, period };
}

export async function createDailyPdf(model, { valid = () => true, progress = () => {} } = {}) {
  const check = () => { if (!valid()) throw new DOMException('Sesi laporan berubah.', 'AbortError'); };
  check();
  const { days, methods, period } = groupSales(model);
  const doc = await PDFDocument.create();
  doc.setTitle('Rekap penjualan harian');
  doc.setAuthor('VORA Kasir');
  doc.setCreator('VORA Kasir');
  const { regular, bold, put, measure, split } = await makeText(doc);
  const periodName = periodLabel.formatRange(new Date(model.range.start), new Date(model.range.end)).replace(/\s+/g, ' ');
  const notes = [];
  function compact(value, limit, size, font, fallback) {
    const label = String(value).replace(/\s+/g, ' ').trim();
    if (measure(label, size, font) <= limit) return label;
    notes.push(fallback + ' · ' + label);
    return fallback + ' *';
  }
  const outlet = compact(model.outletName || 'Outlet', width - measure(periodName, 10, bold) - 30, 12, bold, 'Outlet');
  const scope = compact(model.scopeLabel || 'Seluruh periode', width - 164, 9, regular, 'Filter terpilih');
  const pageDays = Math.ceil(days.length / Math.ceil(days.length / 31));
  const multiDate = days.length > pageDays, multiMethod = methods.length > 4;
  const metrics = [
    ['Jumlah struk', number.format(period.count), 93],
    ['Total struk', show(period.receipts, true), 148],
    ['Refund', show(period.refunds, true), 131],
    ['Penerimaan bersih', show(period.net, true), width - 372],
  ];
  let page;
  const box = (x, top, w, h, color) => page.drawRectangle({ x, y: H - top - h, width: w, height: h, color });
  const write = (text, x, top, size, font = regular, color = ink, right = false) =>
    put(page, text, x, top, size, font, color, right);
  async function beginPage(title) {
    check();
    page = doc.addPage(PageSizes.A4);
    const pageNo = doc.getPageCount();
    progress(pageNo);
    if (pageNo % 4 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    check();
    box(pad, 25, 4, 15, green);
    await write(outlet, pad + 11, 25, 12, bold, green);
    await write(periodName, W - pad, 27, 10, bold, muted, true);
    await write(title, pad, 44, 21, bold);
  }
  function fitted(text, max, size, font) {
    return Math.min(size, size * max / Math.max(1, measure(text, size, font)));
  }
  const groupSize = 4;
  for (let i = 0; i < Math.max(methods.length, 1); i += groupSize) {
    const group = methods.slice(i, i + groupSize);
    const labels = group.map((name, j) => ({
      label: name === '—' ? 'Tanpa metode' : /^tunai$/i.test(name) ? 'Tunai' : name,
      value: b => show(methodValue(b, name)),
      key: 'Metode ' + (i + j + 1),
    }));
    if (group.length < 2) labels.unshift(
      { label: 'Total struk', value: b => show(b.receipts) },
      { label: 'Refund', value: b => show(b.refunds) },
    );
    const priceWidth = (width - 126) / (labels.length + 1);
    const columns = [
      { label: 'Tanggal', w: 82, value: b => b.label || 'Total periode' },
      { label: 'Struk', w: 44, value: b => number.format(b.count) },
      ...labels.map(c => ({ ...c, w: priceWidth })),
      { label: multiMethod ? 'Bersih semua' : 'Bersih', w: priceWidth, value: b => show(b.net) },
    ];
    for (const c of columns) {
      c.lines = split(c.label, c.w - 13, 9, bold);
      if (c.lines.length > 2) {
        notes.push(c.key + ' · ' + c.label);
        c.lines = [c.key + ' *'];
      }
    }
    const headH = columns.some(c => c.lines.length > 1) ? 34 : 24;
    for (let first = 0; first < days.length; first += pageDays) {
      await beginPage('Rekap penjualan harian');
      await write(scope, pad, 72, 9, regular, muted);
      const range = multiMethod ? 'Metode ' + (i + 1) + '–' + (i + group.length) + ' dari ' + methods.length : '';
      await write([range, 'Dalam rupiah'].filter(Boolean).join('  ·  '), W - pad, 72, 9, regular, muted, true);
      let x = pad;
      box(pad, 93, width, 50, pale);
      for (const [label, value, w] of metrics) {
        await write(label, x + 10, 101, 9, regular, muted);
        const size = fitted(value, w - 19, 15, bold);
        await write(value, x + 10, 128 - size, size, bold, green);
        x += w;
      }
      let y = 155;
      box(pad, y, width, headH, green);
      x = pad;
      for (const [j, c] of columns.entries()) {
        for (const [line, label] of c.lines.entries()) {
          await write(label, j ? x + c.w - 7 : x + 7, y + (headH - 11 * c.lines.length) / 2 + line * 11, 9, bold, white, !!j);
        }
        x += c.w;
      }
      y += headH;
      const visible = days.slice(first, first + pageDays);
      const rowH = Math.min(23, (737 - y) / visible.length);
      for (const [r, b] of [...visible, period].entries()) {
        const total = b === period, height = total ? 25 : rowH;
        if (total || r % 2) box(pad, y, width, height, total ? green : stripe);
        x = pad;
        for (const [j, c] of columns.entries()) {
          const last = j === columns.length - 1, value = c.value(b);
          const font = total || last ? bold : regular;
          const size = fitted(value, c.w - 13, total ? 10 : 9.5, font);
          await write(value, j ? x + c.w - 7 : x + 7, y + (height - size) / 2 - 1, size, font, total ? white : last ? green : ink, !!j);
          x += c.w;
        }
        y += height;
      }
      const explanation = [
        'Nilai per metode mengikuti penerimaan bersih pada struk. Refund mengikuti tanggal struk asal.',
        multiDate || multiMethod ? 'Jumlah struk dan nilai bersih mencakup semua metode. Total periode diulang pada setiap halaman.' : '',
        [period.refunds === null || period.net === null || period.receipts === null ? 'Tanda — menunjukkan nilai yang belum tersedia.' : '',
          notes.length ? '* Lihat keterangan di halaman terakhir.' : ''].filter(Boolean).join('  '),
      ].filter(Boolean);
      for (const line of explanation) {
        await write(line, pad, y + 8, 8.5, regular, muted);
        y += 11;
      }
    }
  }
  if (notes.length) {
    let y = H;
    for (const note of notes) {
      for (const line of split(note, width, 10, regular)) {
        if (y > H - 60) { await beginPage('Keterangan rekap harian'); y = 89; }
        await write(line, pad, y, 10);
        y += 14;
      }
      y += 6;
    }
  }
  const pages = doc.getPages();
  for (const [i, p] of pages.entries()) {
    page = p;
    const source = ['VORA Kasir', 'Data tersinkron', model.generatedLabel, model.timeZone].filter(Boolean).join('  ·  ');
    await write(source, pad, H - 35, fitted(source, width - 72, 8.5, regular), regular, muted);
    await write((i + 1) + ' / ' + pages.length, W - pad, H - 35, 9, bold, green, true);
  }
  check();
  const bytes = await doc.save();
  check();
  return bytes;
}
