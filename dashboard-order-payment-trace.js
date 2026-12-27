import { verifyOwner } from '/dashboard-operations-data.js';
import { collect } from '/dashboard-data.js';
import { UNPAID_ORDER_FIELDS } from '/dashboard-unpaid-orders-data.js';
import { orderReference, normalizeUnpaidOrder } from '/dashboard-unpaid-orders-model.js';
import { normalizeReceiptDetails } from '/dashboard-receipt-details.js';
import { isImportedHistory, receiptIdentity } from '/dashboard-lib-importedHistory.js';
import { verifiedSaleRefund } from '/dashboard-sales-refund-amount.js';
import { escape as h } from '/dashboard-icons.js';

const orderNumberPath = 'cart_data->0->_voraOrder->>order_number';
const paymentOrderPath = 'cart_data->0->_voraCommission->payment->>order_id';
const amount = value => (typeof value === 'number' || typeof value === 'string' && /^\d+(?:\.0+)?$/.test(value)) && Number.isSafeInteger(Number(value)) && Number(value) >= 0 ? Number(value) : null;
const currency = value => value === null ? 'Belum terverifikasi' : 'Rp ' + value.toLocaleString('id-ID');
const displayDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && Number.isFinite(Date.parse(value))
  ? new Intl.DateTimeFormat('id-ID', { day:'numeric', month:'short', year:'numeric', timeZone:'UTC' }).format(new Date(value)) : 'Tanggal belum tersedia';

function nativeNumber(row) {
  const marker = row?.cart_data?.[0]?._voraOrder;
  if (!marker) return null;
  const ref = orderReference(row);
  return ref.referenceKind === 'number' && ref.reference === marker.order_number ? ref.reference : null;
}
export function receiptOrderSource(sale) {
  if (!sale?.outlet_id || isImportedHistory(sale)) return null;
  const payment = normalizeReceiptDetails(sale).payment;
  const number = nativeNumber(sale);
  return payment?.orderId || number ? { outletId:sale.outlet_id, orderId:payment?.orderId || null, number } : null;
}

export async function loadOrderPaymentTrace(client, user, outlet, source, signal) {
  if (!source || source.outletId !== outlet?.id || !(source.orderId || source.number)) throw new Error('Pesanan tidak sesuai outlet.');
  await verifyOwner(client, user, outlet, signal);
  const scoped = (table, fields) => client.from(table).select(fields).eq('outlet_id', outlet.id);
  const own = row => row?.outlet_id === outlet.id;
  const orders = await collect(() => scoped('orders', UNPAID_ORDER_FIELDS)
    .eq(source.orderId ? 'id' : orderNumberPath, source.orderId || source.number), own, signal, 2);
  if (orders.length > 1) throw new Error('Nomor pesanan tercatat lebih dari sekali.');
  const order = orders[0];
  if (order && (source.orderId && order.id !== source.orderId || source.number && nativeNumber(order) !== source.number))
    throw new Error('Referensi pesanan berubah.');
  const orderId = order?.id || source.orderId, number = order ? nativeNumber(order) : source.number;
  if (source.orderId && number) {
    const sameNumber = await collect(() => scoped('orders', 'id,outlet_id').eq(orderNumberPath, number), own, signal, 2);
    if (sameNumber.length !== 1 || sameNumber[0].id !== orderId) throw new Error('Nomor pesanan tidak unik.');
  }
  const open = order?.status === 'unpaid' ? normalizeUnpaidOrder(order, outlet.id) : null;
  const matches = [];
  if (orderId) matches.push([paymentOrderPath, orderId]);
  if (number) matches.push([orderNumberPath, number]);
  const batches = await Promise.all(matches.map(([key, value]) => collect(() => scoped('sales', '*').eq(key, value), own, signal, 1000)));
  const receipts = new Map();
  let inconsistent = false;
  for (const sale of batches.flat()) {
    const anchor = receiptOrderSource(sale);
    if (!anchor || anchor.orderId && orderId && anchor.orderId !== orderId || anchor.number && number && anchor.number !== number ||
        !(orderId && anchor.orderId === orderId || number && anchor.number === number)) {
      inconsistent = true;
      continue;
    }
    const other = receipts.get(sale.id);
    if (other && ['updated_at', 'status', 'total', 'payment_surcharge', 'refunded_amount', 'refund_revision', 'refund_requires_review']
      .some(key => other[key] !== sale[key])) {
      throw new Error('Pembayaran berubah saat riwayat dimuat. Silakan coba lagi.');
    }
    receipts.set(sale.id, sale);
  }
  const expectedIds = new Set(open?.referencedReceiptIds || []);
  for (const sale of receipts.values())
    for (const prior of normalizeReceiptDetails(sale).payment?.previousSaleIds || []) expectedIds.add(prior);
  if ([...expectedIds].some(id => !receipts.has(id))) inconsistent = true;
  const legacyIds = [...receipts.values()].filter(sale => sale.status === 'PARTIAL_REFUND' &&
    !sale.refund_requires_review && !(Number(sale.refund_revision) > 0)).map(sale => sale.id);
  const refundLogs = new Map();
  for (let i = 0; i < legacyIds.length; i += 100) {
    const ids = legacyIds.slice(i, i + 100);
    const logs = await collect(() => scoped('void_logs', 'id,outlet_id,sale_id,total_amount').in('sale_id', ids),
      row => own(row) && ids.includes(row.sale_id), signal);
    for (const log of logs) {
      if (!refundLogs.has(log.sale_id)) refundLogs.set(log.sale_id, []);
      refundLogs.get(log.sale_id).push(log);
    }
  }
  // These are original payment amounts. A later refund does not reopen a paid
  // order. Unpaid principal always comes from the server order's current row.
  const rows = [...receipts.values()].sort((a,b) => String(a.date).localeCompare(String(b.date)) ||
    String(a.time).localeCompare(String(b.time)) || String(a.id).localeCompare(String(b.id))).map(sale => {
    const payment = normalizeReceiptDetails(sale).payment;
    const total = amount(sale.total), fee = amount(sale.payment_surcharge);
    const principal = total === null || fee === null || total < fee ? null : total - fee;
    const verifiedPrincipal = payment && payment.principal !== principal ? null : principal;
    return { id:sale.id, reference:receiptIdentity(sale), date:sale.date, time:sale.time, cashier:sale.cashier,
      method:sale.method, mode:payment?.mode || null, total, principal:verifiedPrincipal,
      refund:verifiedSaleRefund(sale, refundLogs.get(sale.id)), refundReview:sale.refund_requires_review === true };
  });
  if (open?.paidPrincipal != null && (rows.some(row => row.principal === null) ||
      rows.reduce((sum, row) => sum + row.principal, 0) !== open.paidPrincipal)) inconsistent = true;
  const reference = order ? orderReference(order) : null;
  return { reference:reference?.referenceKind === 'number' ? reference.reference : number || source.reference || null,
    status:order?.status || null, original:open?.originalTotal ?? null, paid:open?.paidPrincipal ?? null,
    remaining:open ? open.remainingTotal : order?.status === 'paid' ? 0 : null, rows, inconsistent };
}

export function renderOrderPaymentTrace(trace) {
  const badge = {unpaid:'Pesanan terbuka', paid:'Pesanan lunas'}[trace.status] || 'Status pesanan belum terverifikasi';
  const metric = (key, value) => '<div><dt>' + h(key) + '</dt><dd>' + h(currency(value)) + '</dd></div>';
  const methods = {nominal:'Pembayaran sebagian per nominal', item:'Pembayaran per item', full:'Pembayaran penuh atau pelunasan'};
  const rows = trace.rows.map(row => '<li><strong>' + h(row.reference) + '</strong><div>' + h(displayDate(row.date)) +
    ' · ' + h(row.time || '—') + ' · ' + h(row.method || 'Metode belum tercatat') + ' · ' + h(row.cashier || 'Kasir belum tercatat') +
    '</div><div>' + h(methods[row.mode] || 'Pembayaran') + ' · Total struk ' + h(currency(row.total)) +
    (row.principal !== row.total ? ' · Pokok ' + h(currency(row.principal)) : '') +
    (row.refund === null || row.refundReview ? ' · Refund perlu diperiksa di laporan' : row.refund > 0 ? ' · Refund ' + h(currency(row.refund)) : '') +
    '</div></li>').join('');
  return '<section class="order-trace"><h3>Riwayat pembayaran pesanan</h3><p>' + h(badge) +
    (trace.reference ? ' · ' + h(trace.reference) : '') + '</p><dl class="up-detail-totals">' +
    (trace.original !== null ? metric('Total awal tercatat', trace.original) : '') +
    (trace.paid !== null ? metric('Pokok dibayar tercatat', trace.paid) : '') +
    metric('Sisa tagihan saat ini', trace.remaining) + '</dl>' +
    (rows ? '<h4>Struk pembayaran terkait</h4><ul>' + rows + '</ul>' : '<p>Belum ada struk dengan referensi yang dapat dicocokkan ke pesanan ini.</p>') +
    (trace.inconsistent ? '<p role="status">Ada referensi struk yang belum dapat dicocokkan. Daftar ini belum lengkap.</p>' : '') + '</section>';
}

export const orderTraceControl = '<section class="order-trace-control"><button class="btn btn-secondary" type="button" data-order-trace>Tampilkan riwayat pembayaran pesanan</button><div data-order-trace-content aria-live="polite"></div></section>';

export function bindOrderPaymentTrace(panel, api, source) {
  const button = panel?.querySelector?.('[data-order-trace]');
  const target = panel?.querySelector?.('[data-order-trace-content]');
  if (!button || !target) return;
  button.addEventListener('click', async () => {
    if (button.disabled || api.isCurrent?.() === false || api.signal?.aborted) return;
    button.disabled = true;
    target.textContent = 'Memuat struk pembayaran…';
    try {
      const trace = await loadOrderPaymentTrace(api.client, api.user, api.outlet, source, api.signal);
      if (!panel.isConnected || api.signal?.aborted || api.isCurrent?.() === false) return;
      target.innerHTML = renderOrderPaymentTrace(trace);
      button.hidden = true;
    } catch {
      if (!panel.isConnected || api.signal?.aborted || api.isCurrent?.() === false) return;
      target.textContent = 'Riwayat belum dapat dimuat atau referensinya perlu diperiksa. Coba lagi.';
      button.disabled = false;
    }
  }, api.signal ? { signal:api.signal } : undefined);
}
