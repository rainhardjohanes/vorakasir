import { refundAmount } from '/dashboard-lib-refundReports.js';

function validAmount(value) {
  return (typeof value === 'number' || typeof value === 'string' && value.trim() !== '') &&
    Number.isSafeInteger(Number(value)) && Number(value) >= 0;
}

// Reports cannot infer a zero refund from a missing amount on an audited receipt.
export function verifiedSaleRefund(sale, logs = []) {
  if (!validAmount(sale.total) || sale.refund_requires_review) return null;
  if (Number(sale.refund_revision) > 0) {
    if (!validAmount(sale.refunded_amount) || Number(sale.refunded_amount) > Number(sale.total)) return null;
  } else if (sale.status === 'PARTIAL_REFUND') {
    const amounts = new Map();
    for (const log of logs) {
      if (log.sale_id !== sale.id) continue;
      if (!log.id || !validAmount(log.total_amount)) return null;
      const amount = Number(log.total_amount);
      if (amounts.has(log.id) && amounts.get(log.id) !== amount) return null;
      amounts.set(log.id, amount);
    }
    if (!amounts.size || [...amounts.values()].reduce((sum, amount) => sum + amount, 0) > Number(sale.total)) return null;
  }
  return refundAmount(sale, logs);
}
