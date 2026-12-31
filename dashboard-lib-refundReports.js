import { parseInventoryDecimal } from '/dashboard-lib-inventoryV2.js';
import { importedRefundAmount } from '/dashboard-lib-importedHistory.js';

/** Refund reporting follows the date of the original sale (net-sales basis).
 * Structured aggregates are authoritative, including while queued offline.
 * Legacy partials use all distinct logs; missing legacy amounts stay unknown.
 */
export function refundAmount(sale, logs = []) {
  const imported = importedRefundAmount(sale);
  if (imported !== undefined) return imported;
  const total = Math.max(0, Number(sale.total) || 0);
  if (Number(sale.refund_revision) > 0) return Math.min(total, Math.max(0, Number(sale.refunded_amount) || 0));
  if (sale.status === 'REFUNDED') return total;
  if (sale.refund_requires_review) return null;
  if (sale.status !== 'PARTIAL_REFUND') return 0;
  const unique = new Map(logs.filter(log => log.sale_id === sale.id).map(log => [log.id, log]));
  if (!unique.size) return null;
  return Math.min(total, [...unique.values()].reduce((sum, log) => sum + Math.max(0, Number(log.total_amount) || 0), 0));
}
export function netSaleAmount(sale, logs = []) {
  const refund = refundAmount(sale, logs);
  return refund === null ? null : Math.max(0, Number(sale.total) - refund);
}
export function remainingLineQty(sale, index, stockOnly = false) {
  const item = (sale.cart_data ?? sale.cartData ?? [])[index];
  if (!item) return 0;
  const quantities = stockOnly ? sale.refunded_stock_quantities : sale.refunded_quantities;
  const legacyFull = !Number(sale.refund_revision) && sale.status === 'REFUNDED';
  return legacyFull ? 0 : Math.max(0, Number(item.qty) - Number(quantities?.[index] ?? 0));
}

// Refunds with a cash-flow entry leave that entry's shift, not the sale's shift.
// Add back only the already-recorded cash refund to avoid subtracting it twice.
export function shiftSaleReceipts(sale, logs = []) {
  const net = netSaleAmount(sale, logs);
  return net === null ? null : net + (sale.method === 'TUNAI' ? Number(sale.refund_cash_flow_amount || 0) : 0);
}

const unknownCategoryBalance = Object.freeze({ tax: null, kept: null });

/**
 * Mixed receipts carry the tax allocated to each paid line. Refunds reverse
 * the cumulative allocation for that line, even after rates/categories change.
 * null selects the legacy path. Missing evidence on a scoped receipt must not
 * silently shift tax from one product to another.
 */
export function categoryTaxBalance(sale, refund) {
  const items = sale.cart_data ?? sale.cartData;
  const saved = items?.[0]?._voraTaxSnapshot;
  if (saved?.version !== 1 || saved.ppnScope !== 'categories') return null;
  const tax = sale.tax, total = sale.total;
  if (!Number.isSafeInteger(total) || total < 0 || !Number.isSafeInteger(tax) || tax < 0 ||
      !Number.isSafeInteger(refund) || refund < 0 || refund > total ||
      sale.refund_requires_review || saved.tax !== tax) return unknownCategoryBalance;
  if (refund === total && (total > 0 || sale.status === 'REFUNDED')) return { tax: 0, kept: 0 };
  if (!refund && sale.status === 'SUCCESS') return { tax, kept: 1 };
  const quantities = sale.refunded_quantities;
  if (!Array.isArray(items) || !Array.isArray(saved.lineTax) || saved.lineTax.length !== items.length ||
      !quantities || typeof quantities !== 'object' ||
      Object.keys(quantities).some(key => !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= items.length)) return unknownCategoryBalance;
  let allocated = 0, returned = 0, hasReturned = false;
  for (let index = 0; index < items.length; index++) {
    const lineTax = saved.lineTax[index], item = items[index];
    if (!item || !Number.isSafeInteger(lineTax) || lineTax < 0 || (lineTax > 0 && item.price < 0)) return unknownCategoryBalance;
    allocated += lineTax;
    if (!Number.isSafeInteger(allocated) || allocated > tax) return unknownCategoryBalance;
    if (quantities[index] === undefined || quantities[index] === 0) continue;
    try {
      const qty = parseInventoryDecimal(String(item.qty), { positive: true });
      const refunded = parseInventoryDecimal(String(quantities[index]), { signed: false });
      if (refunded > qty || (item.price < 0 && refunded > 0n)) return unknownCategoryBalance;
      hasReturned ||= refunded > 0n;
      returned += Number((2n * BigInt(lineTax) * refunded + qty) / (2n * qty));
    } catch { return unknownCategoryBalance; }
  }
  if (allocated !== tax || !hasReturned) return unknownCategoryBalance;
  // Service and surcharge are allocated over the non-tax part of the receipt.
  const principal = total - tax;
  const kept = principal > 0 ? (principal - refund + returned) / principal : total ? (total - refund) / total : 1;
  return { tax: tax - returned, kept: Math.max(0, Math.min(1, kept)) };
}
