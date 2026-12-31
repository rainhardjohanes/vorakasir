// Keep this read-only tax model aligned with POS managementReports.js.
// Never reconstruct historical tax from current settings or current prices.
import { categoryTaxBalance, refundAmount } from '/dashboard-lib-refundReports.js';
import { receiptIdentity } from '/dashboard-lib-importedHistory.js';
const finite = value => typeof value === 'number' && Number.isFinite(value);
const amount = value => finite(value) && Number.isSafeInteger(value) && value >= 0;
const itemsOf = sale => sale.cart_data ?? sale.cartData ?? [];
const validSales = sales => sales.filter(sale => ['SUCCESS', 'PARTIAL_REFUND', 'REFUNDED'].includes(sale.status));
const sumKnown = values => values.some(value => value === null) ? null : values.reduce((sum, value) => sum + value, 0);
const compare = (a, b) => a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' });

export function buildTaxReport(sales, logs = []) {
  let hasCategories = false, inclusiveCategory = false, incomplete = false;
  const rows = validSales(sales).map(sale => {
    const saved = itemsOf(sale)[0]?._voraTaxSnapshot;
    const snapshot = saved?.version === 1 ? saved : null;
    const refund = refundAmount(sale, logs), tax = amount(sale.tax) ? sale.tax : null;
    const keptRatio = amount(sale.total) && sale.total > 0 && refund !== null ? (sale.total - refund) / sale.total : sale.total === 0 && refund === 0 ? 1 : null;
    const balance = categoryTaxBalance(sale, refund);
    if (balance) hasCategories = true;
    if (balance && snapshot?.inclusive === true && snapshot.base == null) inclusiveCategory = true;
    else if (!amount(snapshot?.base)) incomplete = true;
    if (!finite(snapshot?.rate)) incomplete = true;
    const netTax = balance ? balance.tax : tax === null || keptRatio === null ? null : Math.round(tax * keptRatio);
    const name = balance ? `${snapshot.label || 'Pajak'} · kategori terpilih` : snapshot?.label || 'Nama pajak belum tersimpan';
    return { id: sale.id, receipt: receiptIdentity(sale), date: sale.date, name,
      rate: finite(snapshot?.rate) ? snapshot.rate : null,
      inclusive: typeof snapshot?.inclusive === 'boolean' ? (snapshot.inclusive ? 'Termasuk harga' : 'Di luar harga') : 'Belum tersedia',
      base: amount(snapshot?.base) ? snapshot.base : null, tax, refundTax: tax === null || netTax === null ? null : tax - netTax, netTax };
  }).sort((a, b) => String(a.date).localeCompare(String(b.date)) || compare(a.receipt, b.receipt));
  return { rows, totals: { tax: sumKnown(rows.map(row => row.tax)), refundTax: sumKnown(rows.map(row => row.refundTax)), net: sumKnown(rows.map(row => row.netTax)) }, warnings: [
    hasCategories
      ? 'Pada transaksi dengan kategori terpilih, dasar pajak awal hanya mencakup nilai yang dikenai pajak. Refund mengikuti pajak item yang dikembalikan. Pada transaksi lain, koreksi mengikuti proporsi nilai refund tercatat.'
      : 'Pajak mengikuti nominal yang disimpan saat transaksi. Koreksi refund mengikuti proporsi nilai refund tercatat. Laporan ini merupakan ringkasan operasional, bukan formulir pelaporan pajak resmi.',
    ...(hasCategories && rows.some(row => row.netTax === null) ? ['Sebagian koreksi pajak tidak dapat dihitung karena rincian refund belum lengkap.'] : []),
    ...(inclusiveCategory ? ['Untuk kategori dengan pajak termasuk harga, kasir mencatat harga akhir tanpa menambahkan pajak atau memisahkan dasar pajaknya.'] : []),
    ...(incomplete ? ['Nama, tarif atau dasar pajak pada transaksi lama belum tersimpan. Pengaturan pajak saat ini tidak digunakan untuk menebaknya.'] : []),
  ] };
}
