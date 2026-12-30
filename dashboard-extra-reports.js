import { outletDisplayName, validateRange } from '/dashboard-data.js';
import { filteredUnpaidOrders, unpaidOrdersSummary } from '/dashboard-unpaid-orders-model.js?v=export1';

const limit = 50000;
const states = { all: 'Semua status', open: 'Belum lunas', partial: 'Dibayar sebagian', review: 'Perlu diperiksa' };
const actions = { IN: 'Masuk', OUT: 'Pulang' };
const dayFormatter = new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });
const day = date => date ? dayFormatter.format(new Date(date + 'T00:00:00Z')) : '—';
const rupiah = value => value == null ? 'Belum tersedia' : 'Rp ' + value.toLocaleString('id-ID');

// Only scalar values may reach a workbook. ExcelJS writes strings (even those
// starting with a formula marker) as strings, never hyperlinks or formulas.
function scalar(value) {
  if (value == null || value === '') return '—';
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') throw new TypeError('Nilai laporan tidak valid. Muat ulang data.');
  if (value.length > 32767) throw new TypeError('Teks terlalu panjang untuk satu sel. Isi laporan tidak dipotong.');
  return value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ' ');
}
function section(name, headers, rows, money = []) {
  if (rows.length > limit) throw new TypeError('Lebih dari 50.000 baris. Pilih filter yang lebih spesifik.');
  return { name, headers, rows: rows.map(row => row.map(scalar)), moneyColumns: headers.map(label => money.includes(label)) };
}

function attendance(report, range, { staff = '', action = '' }) {
  validateRange(range);
  if (range.start !== report.range?.start || range.end !== report.range?.end || !Array.isArray(report.rows)
      || !report.timeZone || typeof staff !== 'string' || !['', 'IN', 'OUT'].includes(action)) {
    throw new TypeError('Periode atau filter absensi tidak valid. Muat ulang laporan.');
  }
  const timeZone = report.timeZone;
  const calendar = new Intl.DateTimeFormat('en-GB', {timeZone, year:'numeric', month:'2-digit', day:'2-digit', calendar:'gregory', numberingSystem:'latn'});
  const clock = new Intl.DateTimeFormat('id-ID', { timeZone, hourCycle:'h23', hour:'2-digit', minute:'2-digit', second:'2-digit' });
  const seen = new Set(), rows = [];
  let incoming = 0, outgoing = 0;
  for (const row of report.rows) {
    if (!row?.id || seen.has(row.id) || row.outlet_id !== report.outletId || typeof row.created_at !== 'string'
        || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(row.created_at) || !Number.isFinite(Date.parse(row.created_at))) {
      throw new TypeError('Catatan absensi tidak sesuai outlet atau tidak valid. Muat ulang laporan.');
    }
    seen.add(row.id);
    const stamp = new Date(row.created_at);
    const {year,month,day:date} = Object.fromEntries(calendar.formatToParts(stamp).map(p => [p.type,p.value]));
    const localDate = [year,month,date].join('-');
    if (localDate < range.start || localDate > range.end) throw new TypeError('Catatan absensi di luar periode laporan.');
    if ((staff && row.staff_name !== staff) || (action && row.action_type !== action)) continue;
    if (row.action_type === 'IN') incoming++;
    if (row.action_type === 'OUT') outgoing++;
    rows.push([row.staff_name || 'Nama belum tercatat', day(localDate), clock.format(stamp),
      Object.hasOwn(actions,row.action_type) ? actions[row.action_type] : 'Status tidak diketahui',
      row.photo_url ? 'Foto tercatat' : 'Tanpa foto']);
  }
  return {
    title: 'Absensi karyawan', timeZone,
    filterLabel: scalar([staff || 'Semua karyawan', actions[action] || 'Semua jenis'].join(' · ')),
    notes: [
      'Periode ' + day(range.start) + ' hingga ' + day(range.end) + ' · ' + timeZone,
      rows.length + ' catatan · ' + incoming + ' masuk · ' + outgoing + ' pulang',
      'Buka dashboard untuk melihat foto absensi. File ini hanya mencantumkan status pencatatan foto.',
    ],
    sections: [section('Riwayat absensi', ['Nama karyawan','Tanggal','Jam','Jenis absensi','Foto'], rows)],
  };
}

function orders(report, { query = '', paymentState = 'all', sort = 'newest', dateFrom = '', dateUntil = '' }) {
  if (report.complete !== true || [query,paymentState,sort,dateFrom,dateUntil].some(value => typeof value !== 'string')) {
    throw new TypeError('Daftar pesanan belum lengkap. Muat ulang daftar.');
  }
  const rows = filteredUnpaidOrders(report, {query,paymentState,sort,dateFrom,dateUntil});
  const totals = unpaidOrdersSummary(rows);
  const open = [], items = [], notes = [];
  for (const [index,row] of rows.entries()) {
    const key = [index + 1, row.reference];
    open.push([...key, day(row.date), [row.orderType,row.tableName || row.name].filter(Boolean).join('\n'),
      row.customer?.name || 'Tanpa pelanggan', row.servedBy, row.paidPrincipal, row.remainingTotal, row.paymentLabel]);
    for (const item of row.items) {
      if (items.length >= limit) throw new TypeError('Lebih dari 50.000 rincian produk. Pilih filter yang lebih spesifik.');
      const extras = (item.extras || []).map(extra => [extra.group,extra.name].filter(Boolean).join(' · ')).join('\n');
      items.push([...key, item.name, item.qty, item.price, item.total, item.servedBy, extras, item.note]);
    }
    if (row.orderNote || row.warnings?.length) notes.push([...key,row.orderNote,(row.warnings || []).join('\n')]);
  }
  const sections = [
    section('Pesanan', ['No.','No. pesanan','Tanggal','Jenis / meja','Pelanggan','Dilayani oleh','Terbayar','Sisa tagihan','Status'],
      open, ['Terbayar','Sisa tagihan']),
    section('Rincian produk', ['No.','No. pesanan','Produk / layanan','Jumlah','Harga satuan','Nilai item','Dilayani oleh','Ekstra','Catatan'],
      items, ['Harga satuan','Nilai item']),
  ];
  if (notes.length) sections.push(section('Catatan pesanan', ['No.','No. pesanan','Catatan pesanan','Catatan pemeriksaan'], notes));
  const dates = [dateFrom && 'Dari ' + day(dateFrom), dateUntil && 'Sampai ' + day(dateUntil)].filter(Boolean).join(' · ');
  return {
    title: 'Pesanan tersimpan', timeZone: 'Asia/Makassar',
    filterLabel: scalar([states[paymentState],query.trim() && 'Pencarian “' + query.trim() + '”'].filter(Boolean).join(' · ')),
    notes: [
      dates || 'Semua tanggal pesanan',
      totals.count + ' pesanan · ' + totals.partialCount + ' dibayar sebagian · Sisa tagihan ' + rupiah(totals.remainingTotal),
      'Pesanan yang sudah tersinkron dan belum lunas. Sisa tagihan terpisah dari omzet. Tanda — menunjukkan data yang belum tersedia.',
    ],
    sections,
  };
}

export function extraReportModel({view, report, outlet, range, filters = {}, generatedAt = new Date().toISOString()} = {}) {
  if (!outlet?.id || outlet.is_deleted === true || report?.outletId !== outlet.id || report.complete === false
      || !['attendance-report','saved-orders'].includes(view)) {
    throw new TypeError('Laporan tidak sesuai outlet atau belum lengkap. Muat ulang laporan.');
  }
  const model = view === 'attendance-report' ? attendance(report,range,filters) : orders(report,filters);
  const created = new Date(generatedAt);
  const generatedLabel = new Intl.DateTimeFormat('id-ID', {timeZone:model.timeZone, dateStyle:'long',timeStyle:'medium',hourCycle:'h23'}).format(created);
  return { ...model, generatedAt: created.toISOString(), generatedLabel, outletName: scalar(outletDisplayName(outlet)) };
}

function sheetFor(workbook, model, data) {
  const sheet = workbook.addWorksheet(data.name);
  const width = data.headers.length;
  const green = 'FF17664C', ink = 'FF18372B';
  const fill = argb => ({type:'pattern', pattern:'solid', fgColor:{argb}});
  const label = (row, value, size = 11, bold = false, color = ink) => {
    sheet.mergeCells(row,1,row,width);
    const c = sheet.getCell(row,1);
    c.value = scalar(value);
    c.font = {name:'Aptos', size, bold, color:{argb:color}};
    c.alignment = {wrapText:true,vertical:'middle'};
    sheet.getRow(row).height = size > 13 ? 34 : 26;
  };
  sheet.columns = data.headers.map(h => ({width: h === 'No.' ? 8 : /nama|produk|catatan|meja|ekstra|pelanggan|dilayani/i.test(h) ? 32 : 23}));
  label(1,'VORA POS',14,true,green);
  label(2,model.title + ' · ' + data.name,17,true);
  label(3,model.outletName + ' · ' + model.notes[0]);
  label(4,model.filterLabel);
  label(5,model.notes[1],11,true,green);
  label(6,'Dibuat ' + model.generatedLabel + ' (' + model.timeZone + ')');
  const head = sheet.getRow(8);
  head.values = data.headers;
  head.height = 32;
  head.eachCell(cell => {
    cell.font = {name:'Aptos',bold:true,color:{argb:'FFFFFFFF'}};
    cell.fill = fill(green);
    cell.alignment = {wrapText:true,vertical:'middle'};
  });
  for (const [index,values] of data.rows.entries()) {
    const row = sheet.addRow(values);
    row.height = Math.min(400, Math.max(30,...values.map((value,col) =>
      8 + 15 * String(value).split('\n').reduce((n,line) => n + Math.max(1,Math.ceil(line.length / (sheet.getColumn(col+1).width * 0.8))),0))));
    row.eachCell((cell,col) => {
      const number = typeof cell.value === 'number';
      cell.numFmt = !number ? '@' : data.moneyColumns[col-1] ? '"Rp "#,##0;[Red]("Rp "#,##0);"Rp "0' : '#,##0';
      cell.font = {name:'Aptos',size:11,color:{argb:ink}};
      cell.alignment = {wrapText:true,vertical:'middle',horizontal:number?'right':'left'};
      if (index % 2 === 0) cell.fill = fill('FFF0F7F2');
    });
  }
  if (!data.rows.length) label(9,'Tidak ada catatan yang sesuai dengan filter ini.');
  const end = Math.max(9,8+data.rows.length)+2;
  label(end,model.notes[2],10);
  sheet.getRow(end).height = 42;
  sheet.views = [{state:'frozen', ySplit:8, showGridLines:false}];
  sheet.autoFilter = {from:{row:8,column:1},to:{row:8+data.rows.length,column:width}};
  sheet.pageSetup = {paperSize:9, orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0,printTitlesRow:'8:8'};
  sheet.headerFooter = {oddFooter:'&LVORA Kasir&RHalaman &P dari &N'};
}

export async function createExtraWorkbook(options) {
  const model = extraReportModel(options);
  const {Workbook} = await import('/dashboard-vendor-excel-workbook.js');
  const workbook = new Workbook();
  workbook.creator = 'VORA Kasir';
  workbook.title = model.title;
  workbook.subject = model.outletName;
  workbook.created = workbook.modified = new Date(model.generatedAt);
  for (const data of model.sections) sheetFor(workbook,model,data);
  return new Uint8Array(await workbook.xlsx.writeBuffer({useStyles:true,useSharedStrings:true}));
}
