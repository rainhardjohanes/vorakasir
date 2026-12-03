import { collect, MAX_ROWS, validateRange } from '/dashboard-data.js';
import { receiptIdentity } from '/dashboard-lib-importedHistory.js';

const logFields = 'id,outlet_id,sale_id,date,time,cashier_name,authorizer_name,reason,item_name,qty,total_amount';
const ledgerFields = 'id,outlet_id,sale_id,amount,lines';
const ledgerPrefix = 'VOID-RF-';
const isText = value => typeof value === 'string' && value.trim().length > 0;
const labels = { refund: 'Refund pembayaran', void: 'VOID pesanan', unknown: 'Perlu diperiksa' };
const numericAmount = value => (typeof value === 'number' || isText(value))
  && Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= Number.MAX_SAFE_INTEGER ? Number(value) : null;

async function readByIds(client, table, columns, key, outletId, ids, signal) {
  const unique = [...new Set(ids.filter(isText))], rows = [];
  for (let offset = 0; offset < unique.length; offset += 100) {
    const batch = unique.slice(offset, offset + 100), allowed = new Set(batch);
    rows.push(...await collect(() => client.from(table).select(columns).eq('outlet_id', outletId).in(key, batch),
      row => row.outlet_id === outletId && allowed.has(row[key]), signal, MAX_ROWS - rows.length));
  }
  return rows;
}

function eventItems(log, ledger, sale) {
  if (Array.isArray(ledger?.lines)) {
    return ledger.lines.map(line => {
      const item = Number.isInteger(line?.index) && line.index >= 0 ? sale?.cart_data?.[line.index] : null;
      const qty = numericAmount(line?.qty);
      const unit = item?._voraUnit?.unit_code || item?.unit || '';
      return [qty === null ? '' : String(qty), unit, item?.name || 'Produk belum teridentifikasi'].filter(Boolean).join(' ');
    }).join('\n');
  }
  if (!isText(log.item_name)) return '';
  return [numericAmount(log.qty) ?? '', log.item_name].filter(value => value !== '').join(' ');
}

function eventRow(log, sale, ledger) {
  // Modern refunds write a ledger row AND a dated VOID-RF audit log atomically.
  // The latter records the local operation date, even if an offline device syncs days later.
  const linkedRefund = log.id.startsWith(ledgerPrefix);
  const orderReference = !sale && /^ORD[-/]/i.test(log.sale_id || '');
  const legacyRefund = sale && (['PARTIAL_REFUND', 'REFUNDED'].includes(sale.status) || numericAmount(sale.refunded_amount) > 0);
  const kind = linkedRefund || legacyRefund ? 'refund' : orderReference ? 'void' : 'unknown';
  const recorded = numericAmount(log.total_amount);
  const conflict = ledger && (ledger.sale_id !== log.sale_id || numericAmount(ledger.amount) !== recorded);
  const amount = conflict || (linkedRefund && !ledger) ? null : recorded;
  return {
    id: log.id, outlet_id: log.outlet_id, date: log.date, time: log.time || '', kind, label: labels[kind],
    reference: sale ? receiptIdentity(sale) : log.sale_id || '', saleId: sale?.id || '', saleDate: sale?.date || '',
    cashier: log.cashier_name || '', authorizer: log.authorizer_name || '', reason: log.reason || '',
    items: eventItems(log, conflict ? null : ledger, sale), amount, recordedAmount: recorded,
    needsReview: kind === 'unknown' || amount === null || (linkedRefund && (!sale || !ledger)),
  };
}

export async function loadRefundRegister(client, userId, outlet, range, signal) {
  validateRange(range);
  if (!userId || !outlet?.id || outlet.merchant_id !== userId || outlet.is_deleted !== false)
    throw new Error('Outlet tidak tersedia untuk akun ini.');
  const logs = await collect(() => client.from('void_logs').select(logFields).eq('outlet_id', outlet.id)
    .gte('date', range.start).lte('date', range.end),
    row => row.outlet_id === outlet.id && typeof row.date === 'string' && row.date >= range.start && row.date <= range.end,
    signal);
  const [sales, ledger] = await Promise.all([
    readByIds(client, 'sales', '*', 'id', outlet.id, logs.map(log => log.sale_id), signal),
    readByIds(client, 'vora_sale_refunds', ledgerFields, 'id', outlet.id,
      logs.filter(log => log.id.startsWith(ledgerPrefix)).map(log => log.id.slice(ledgerPrefix.length)), signal),
  ]);
  // A legacy receipt opened from the register still needs its lifetime log history
  // to display a partial refund correctly, independently of the active event dates.
  const legacyIds = sales.filter(sale => sale.status === 'PARTIAL_REFUND' && !Number(sale.refund_revision)).map(sale => sale.id);
  const legacyLogs = await readByIds(client, 'void_logs', logFields, 'sale_id', outlet.id, legacyIds, signal);
  const bySale = new Map(sales.map(sale => [sale.id, sale])), byLedger = new Map(ledger.map(row => [row.id, row]));
  const refundEvents = logs.map(log => eventRow(log, bySale.get(log.sale_id), log.id.startsWith(ledgerPrefix) ? byLedger.get(log.id.slice(ledgerPrefix.length)) : undefined))
    .sort((a,b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time) || a.id.localeCompare(b.id));
  const allLogs = new Map([...logs, ...legacyLogs].map(log => [log.id, log]));
  return { outletId: outlet.id, range: { ...range }, sales, logs: [...allLogs.values()], refundEvents, loadedAt: new Date().toISOString() };
}

export function refundEventRows(report) {
  const headers = ['Tanggal kejadian', 'Waktu', 'Jenis kejadian', 'Struk / pesanan', 'Tanggal struk asal', 'Kasir', 'Otorisasi',
    'Alasan', 'Item dan kuantitas tercatat', 'Refund', 'Nilai VOID', 'Nominal log yang perlu diperiksa', 'Pemeriksaan', 'ID kejadian'];
  return [headers, ...report.refundEvents.map(event => [event.date, event.time, event.label, event.reference,
    event.saleDate, event.cashier, event.authorizer, event.reason, event.items, event.kind === 'refund' ? event.amount : null,
    event.kind === 'void' ? event.amount : null, event.needsReview ? event.recordedAmount : null, event.needsReview ? 'Perlu diperiksa' : '', event.id])];
}
