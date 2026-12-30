// Keep amounts, ratios and unit conversions from the checked workbook rows.
import { amount, show, sum } from '/dashboard-sales-text.js';

const present = value => value != null && value !== '—' && String(value).trim() !== '';
const number = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 6 });
const qty = value => Number.isFinite(value) ? number.format(value) : '—';
const withUnit = (value, unit) => present(unit) ? qty(value) + ' ' + unit : qty(value);
const total = (rows, index) => show(rows.reduce((n, r) => sum(n, amount(r[index])), 0n), true);

export function productLayout(m) {
  const historical = m.headers[2] === 'Kuantitas pada struk sebelum refund';
  if (m.view !== 'product-report' || m.headers.length !== 15 || m.headers[0] !== 'Produk' ||
      (!historical && m.headers[2] !== 'Kuantitas neto') || m.headers[9] !== 'Penjualan neto produk' ||
      m.headers[12] !== 'Status HPP' || m.rows.some(r => r.length !== 15)) {
    throw new TypeError('Kolom laporan produk tidak sesuai. Muat ulang data.');
  }
  const provisional = m.rows.some(r => r[12] === 'Sementara');
  const missing = m.rows.some(r => r[12] === 'Belum tersedia' || !Number.isFinite(r[10]));
  const headers = ['Produk', 'Kategori', 'Terjual', 'Refund', 'Qty neto', 'Nilai item', 'Penjualan neto', 'HPP neto', 'Laba kotor', 'Margin (%)', 'Kontribusi (%)'];
  const widths = [151, 72, 43, 43, 57, 72, 76, 69, 73, 56, 68];
  const moneyColumns = headers.map((_, i) => i >= 5 && i <= 8);
  // For imported data with unverified refunds the source only reports gross quantities.
  if (historical) {
    headers[2] = 'Qty terjual';
    headers.splice(4, 1);
    widths[2] = 72;
    widths.splice(4, 1);
    moneyColumns.splice(4, 1);
  }
  const details = [], rows = [];
  for (const r of m.rows) {
    const [name, category, quantity, value, unit, sku, sold, refunded, breakdown, net, cost, profit, status, margin, contribution] = r;
    const quantityLabel = withUnit(quantity, unit);
    const quantities = historical ? [quantityLabel, refunded] : [sold, refunded, quantityLabel];
    rows.push([name, category, ...quantities, value, net, cost, profit, margin, contribution]);
    const extra = [];
    if (present(sku)) extra.push('SKU ' + sku);
    if (present(breakdown) && breakdown !== quantityLabel) extra.push('Satuan jual ' + breakdown);
    if (historical && sold !== quantity) extra.push('Terjual dalam satuan dasar ' + withUnit(sold, unit));
    if (status !== 'Tercatat' && status !== 'Belum tersedia') extra.push('HPP ' + status);
    details.push(extra.join('   ·   '));
  }
  const suffix = provisional ? ' sementara' : '';
  const metrics = [
    [historical ? 'Nilai item sebelum refund' : 'Nilai item', total(m.rows, 3)],
    ['Penjualan neto produk', total(m.rows, 9)],
    ['HPP neto' + suffix, total(m.rows, 10)],
    ['Laba kotor' + suffix, total(m.rows, 11)],
  ];
  const notes = [
    historical
      ? 'Sebagian refund belum terverifikasi. Kuantitas, satuan jual dan nilai item mengikuti struk sebelum refund.'
      : 'Terjual, refund dan kuantitas neto memakai satuan dasar. Rincian satuan jual mengikuti kuantitas neto.',
    'Nilai item sebelum diskon dan pajak struk. Kontribusi dihitung dari penjualan neto produk. HPP mengikuti struk dan pengembalian stok.',
    missing ? 'HPP bertanda — belum tersedia. Total ditampilkan hanya jika seluruh nilai dalam kolom tersebut tersedia.' : '',
    provisional ? 'HPP sementara dapat mengubah laba dan margin setelah verifikasi.' : '',
    ...(m.notes || []),
  ].filter(Boolean);
  return {
    landscape: true, metrics, notes,
    sections: [{
      name: 'Penjualan dan laba per produk  ·  ' + number.format(rows.length) + ' produk',
      headers, widths, rows, details, moneyColumns, inlineSku:true,
      right: headers.map((_, i) => i).slice(2),
    }],
  };
}
