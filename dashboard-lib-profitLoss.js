import { verifiedSaleRefund } from '/dashboard-sales-refund-amount.js';
import { readReceiptCost, readCostReturn } from '/dashboard-lib-paymentCost.js';
import { isImportedHistory, historicalTenderSnapshot } from '/dashboard-lib-importedHistory.js';

const amount = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0;

// Read-only report query; never replaces the transactional/offline cache.
export async function fetchReportSales(client, outletId, range, cancelled = () => false) {
  if (!outletId) throw new Error('Outlet belum tersedia.');
  const rows = [];
  let cursor;
  while (!cancelled()) {
    let query = client.from('sales').select('*').eq('outlet_id', outletId)
      .gte('date', range.start).lte('date', range.end).order('id').limit(500);
    if (cursor) query = query.gt('id', cursor);
    const { data, error } = await query;
    if (cancelled()) throw new Error('Laporan dibatalkan.');
    if (error) throw error;
    if (!Array.isArray(data) || data.some(row => row.outlet_id !== outletId)) throw new Error('Data laporan tidak sesuai outlet.');
    rows.push(...data);
    if (data.length < 500) return rows;
    const next = data[data.length - 1].id;
    if (!next || next === cursor) throw new Error('Halaman laporan tidak dapat dilanjutkan.');
    cursor = next;
  }
  throw new Error('Laporan dibatalkan.');
}

export function mergeReportSales(remote, local, outletId, range) {
  const rows = new Map();
  for (const sale of [...remote, ...local]) {
    if (sale.outlet_id !== outletId || sale.date < range.start || sale.date > range.end) continue;
    const prior = rows.get(sale.id);
    // Preserve fresh remote refunds, and include locally committed offline refunds.
    if (!prior || Number(sale.refund_revision || 0) > Number(prior.refund_revision || 0)) rows.set(sale.id, sale);
  }
  return [...rows.values()].map(sale => ({ ...sale, cartData: sale.cart_data ?? sale.cartData, table: sale.table_type ?? sale.table }));
}

/** Management report on original-sale-date basis, not a statutory ledger.
 * Missing costs remain unknown. Never substitute today's product cost.
 */
export function calculateProfitLoss(sales, logs = []) {
  const result = { transactions: sales.length, receipts: 0, refunds: 0, netReceipts: 0,
    subtotal: 0, discount: 0, rounding: 0, tax: 0, service: 0, surcharge: 0,
    revenue: 0, cogs: 0, mdr: 0, grossProfit: 0, contribution: 0, margin: null,
    issues: [], complete: true };
  let provisionalReceiptCost = false;
  let unknownRefund = false;
  const issues = new Set();
  let costUnknown = false;
  function costIssue(message) {
    costUnknown = true;
    issues.add(message);
  }
  for (const sale of sales) {
    if (!amount(sale.total)) { costIssue('Ada nominal transaksi tidak valid.'); continue; }
    const total = Number(sale.total);
    const refund = verifiedSaleRefund(sale, logs);
    if (refund === null) {
      unknownRefund = true;
      const legacyRefund = !Number(sale.refund_revision) && ['PARTIAL_REFUND', 'REFUNDED'].includes(sale.status);
      issues.add(legacyRefund ? 'Ada refund lama yang perlu direkonsiliasi.' : 'Ada refund yang perlu direkonsiliasi.');
    }
    const kept = total > 0 ? (total - (refund ?? 0)) / total : 1;
    const parts = {};
    for (const key of ['subtotal', 'discount', 'tax', 'service', 'payment_surcharge', 'mdr_fee']) {
      if (!amount(sale[key])) issues.add('Ada komponen tagihan atau biaya pembayaran yang belum tercatat.');
      parts[key] = amount(sale[key]) ? Number(sale[key]) : 0;
    }
    result.receipts += total;
    result.refunds += refund ?? 0;
    result.subtotal += parts.subtotal;
    result.discount += parts.discount;
    result.rounding += total - (parts.subtotal - parts.discount + parts.tax + parts.service + parts.payment_surcharge);
    result.tax += Math.round(parts.tax * kept);
    result.service += Math.round(parts.service * kept);
    result.surcharge += Math.round(parts.payment_surcharge * kept);
    // Actual MDR charged to merchant is not automatically returned on refund.
    result.mdr += parts.mdr_fee;
    const items = sale.cart_data ?? sale.cartData;
    if (!Array.isArray(items) || !items.length) costIssue('Ada rincian item transaksi yang belum tersedia.');
    const cost = readReceiptCost(items);
    if (cost.kind !== 'legacy') {
      const returned = readCostReturn(Array.isArray(items) ? items : [], sale.refunded_stock_quantities);
      if (cost.kind === 'invalid' || returned === null) costIssue('Snapshot alokasi HPP atau pengembalian stok tidak valid.');
      else {
        result.cogs += cost.amount - returned;
        if (items.some(item => item._voraInventory?.cost?.provisional === true ||
            item._voraInventorySettlement?.mode === 'nominal' && !item._voraInventory)) provisionalReceiptCost = true;
      }
      if (!Number(sale.refund_revision) && ['REFUNDED', 'PARTIAL_REFUND'].includes(sale.status)) costIssue('Pengembalian stok refund lama belum dapat dipastikan.');
      continue;
    }
    for (const [index, item] of (Array.isArray(items) ? items : []).entries()) {
      if (item.isPayment) {
        costIssue('Pembayaran nominal terpisah memerlukan rekonsiliasi HPP antarstruk/periode.');
        continue;
      }
      if (!amount(item.buyPrice) || !amount(item.qty)) { costIssue('Ada item tanpa snapshot HPP yang valid.'); continue; }
      if (!Number(sale.refund_revision) && ['REFUNDED', 'PARTIAL_REFUND'].includes(sale.status)) {
        costIssue('Pengembalian stok refund lama belum dapat dipastikan.');
      }
      const returned = Number(sale.refunded_stock_quantities?.[index] ?? 0);
      if (!Number.isFinite(returned) || returned < 0 || returned > Number(item.qty)) {
        costIssue('Jumlah pengembalian stok perlu diperiksa.'); continue;
      }
      result.cogs += Number(item.buyPrice) * (Number(item.qty) - returned);
    }
  }
  result.netReceipts = result.receipts - result.refunds;
  result.revenue = result.netReceipts - result.tax - result.service - result.surcharge;
  if (costUnknown) result.cogs = null;
  result.grossProfit = costUnknown ? null : result.revenue - result.cogs;
  result.contribution = costUnknown ? null : result.grossProfit - result.mdr;
  result.issues = [...issues];
  result.complete = !issues.size;
  result.costProvisional = provisionalReceiptCost;
  result.margin = result.complete && result.revenue > 0 ? result.contribution / result.revenue * 100 : null;
  if (unknownRefund || sales.some(isImportedHistory)) {
    // Keep the established native calculations above, but never expose partial
    // accumulator values as complete historical totals. Propagate unknowns to
    // dependent figures, also for incomplete native rows in the same period.
    const unknown = new Set();
    for (const sale of sales) {
      if (historicalTenderSnapshot(sale).kind === 'invalid') {
        for (const key of ['receipts', 'refunds', 'netReceipts', 'subtotal', 'discount', 'rounding', 'tax', 'service', 'surcharge', 'revenue', 'cogs', 'mdr']) unknown.add(key);
        issues.add('Ada identitas atau alokasi pembayaran riwayat impor yang belum terverifikasi.');
      }
      if (verifiedSaleRefund(sale, logs) === null) {
        for (const key of ['refunds', 'netReceipts', 'tax', 'service', 'surcharge', 'revenue']) unknown.add(key);
        if (isImportedHistory(sale)) unknown.add('cogs');
      }
      for (const [source, field] of [['subtotal', 'subtotal'], ['discount', 'discount'], ['tax', 'tax'], ['service', 'service'], ['payment_surcharge', 'surcharge'], ['mdr_fee', 'mdr']]) {
        if (!amount(sale[source])) { unknown.add(field); if (field !== 'mdr') { unknown.add('rounding'); unknown.add('revenue'); } }
      }
      const items = sale.cart_data ?? sale.cartData, cost = readReceiptCost(items);
      if (!Array.isArray(items) || !items.length || cost.kind === 'invalid'
        || (cost.kind === 'legacy' && items.some(item => item.isPayment || !amount(item.buyPrice) || !amount(item.qty)))
        || (cost.kind !== 'legacy' && readCostReturn(items || [], sale.refunded_stock_quantities) === null)) unknown.add('cogs');
    }
    if (unknown.size) issues.add('Komponen riwayat yang belum diketahui ditampilkan sebagai belum tersedia, bukan nol.');
    const complete = result.complete && unknown.size === 0;
    return { ...result, ...Object.fromEntries([...unknown].map(key => [key, null])),
      grossProfit: complete ? result.grossProfit : null, contribution: complete ? result.contribution : null,
      margin: complete ? result.margin : null, complete, issues: [...issues] };
  }
  return result;
}
