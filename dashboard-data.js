import { summarizeProducts } from '/dashboard-product-sales-report.js';
import { applyHistoricalReportCompatibility } from '/dashboard-historical-reports.js';
import { inventoryTimezone } from '/dashboard-lib-inventoryBusinessTime.js';
import { calculateProfitLoss, fetchInventoryFinance } from '/dashboard-lib-profitLoss.js';
import { summarizeExpenses } from '/dashboard-lib-businessExpenses.js';
import { verifiedSaleRefund } from '/dashboard-sales-refund-amount.js';
import { resolveCashOutTimezone, summarizeManualCashOut } from '/dashboard-manual-cash-out.js';

export const PAGE_SIZE = 500;
export const MAX_ROWS = 25000;
export function validateRange(range) {
  for (const date of [range?.start, range?.end]) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) throw new Error('Pilih tanggal laporan yang valid.');
  }
  const days = (Date.parse(range.end) - Date.parse(range.start)) / 86400000;
  if (days < 0 || days > 92) throw new Error('Pilih rentang 1–93 hari. Untuk laporan yang besar, gunakan periode lebih pendek.');
  return range;
}
export function requestScope() {
  let generation = 0, controller;
  return {
    cancel() { generation++; controller?.abort(); },
    begin() {
      controller?.abort(); controller = new AbortController();
      const version = ++generation, signal = controller.signal;
      return { signal, current: () => generation === version && !signal.aborted };
    },
  };
}
export async function collect(makeQuery, validate, signal, limit = MAX_ROWS) {
  const rows = [], seen = new Set(); let cursor;
  for (;;) {
    if (signal?.aborted) throw new DOMException('Dibatalkan', 'AbortError');
    let q = makeQuery().order('id', { ascending: true }).limit(PAGE_SIZE);
    if (cursor !== undefined) q = q.gt('id', cursor);
    if (signal) q = q.abortSignal(signal);
    const { data, error } = await q;
    if (signal?.aborted) throw new DOMException('Dibatalkan', 'AbortError');
    if (error) throw error;
    if (!Array.isArray(data) || data.some(row => !validate(row))) throw new Error('Data tidak sesuai akses outlet. Laporan tidak ditampilkan.');
    // Keep paging even when a server caps results below our requested page size.
    if (!data.length) return rows;
    for (const row of data) {
      if (!row.id || seen.has(row.id)) throw new Error('Halaman laporan berubah atau berulang. Muat ulang laporan.');
      seen.add(row.id); rows.push(row);
    }
    if (rows.length > limit) throw new Error('Data periode ini terlalu besar untuk dimuat sekaligus. Persempit rentang tanggal; tidak ada angka yang dipotong.');
    cursor = data[data.length - 1].id;
  }
}
export function outletDisplayName(outlet) {
  const name = outlet?.businessName;
  return typeof name === 'string' && name.trim() ? name.trim() : outlet?.name || '';
}
export async function loadOutlets(client, userId, signal) {
  if (!userId) throw new Error('Masuk terlebih dahulu.');
  const outlets = await collect(() => client.from('outlets').select('id,name,merchant_id,address,is_deleted,subscription_plan,subscription_end_date')
    .eq('merchant_id', userId).eq('is_deleted', false), row => row.merchant_id === userId && row.is_deleted === false, signal, 1000);
  const names = new Map();
  for (let i = 0; i < outlets.length; i += 100) {
    const ids = outlets.slice(i, i + 100).map(outlet => outlet.id), allowed = new Set(ids);
    // Fetch only the displayed name, never the rest of the business profile.
    const profiles = await collect(() => client.from('settings').select('id,outlet_id,business_name:profile_data->businessName')
      .in('outlet_id', ids), row => allowed.has(row.outlet_id), signal, ids.length);
    for (const profile of profiles) {
      if (names.has(profile.outlet_id)) throw new Error('Data outlet berulang. Muat ulang daftar outlet.');
      names.set(profile.outlet_id, profile.business_name);
    }
  }
  return outlets.map(outlet => ({ ...outlet, businessName: names.get(outlet.id) }));
}
export async function loadReport(client, userId, outlet, range, signal, {inventoryFinance:includeFinance=true,salesReader}={}) {
  validateRange(range);
  if (!userId || outlet?.merchant_id !== userId || outlet?.is_deleted !== false || !outlet?.id) throw new Error('Outlet tidak tersedia untuk akun ini.');
  const valid = row => row.outlet_id === outlet.id;
  const inRange = row => valid(row) && row.date >= range.start && row.date <= range.end;
  const envelopeStart = new Date(Date.parse(range.start) - 14 * 3600000).toISOString();
  const envelopeEnd = new Date(Date.parse(range.end) + 38 * 3600000).toISOString();
  const [sales, legacy, ledger, context] = await Promise.all([
    salesReader ? salesReader().then(rows=>{
      if(!Array.isArray(rows)||rows.length>MAX_ROWS||!rows.every(row=>row.id&&inRange(row))||
        new Set(rows.map(row=>row.id)).size!==rows.length)throw new Error('Perubahan data penjualan tidak lengkap.');
      return rows;
    }) : collect(() => client.from('sales').select('*').eq('outlet_id', outlet.id).gte('date', range.start).lte('date', range.end), inRange, signal),
    collect(() => client.from('cash_flows').select('*,linked_expenses:vora_operating_expenses(id,outlet_id,cash_flow_id)').eq('outlet_id', outlet.id).eq('type', 'OUT').gte('created_at', envelopeStart).lt('created_at', envelopeEnd), valid, signal),
    collect(() => client.from('vora_operating_expenses').select('*').eq('outlet_id', outlet.id).gte('business_date', range.start).lte('business_date', range.end), valid, signal),
    (async()=>{
      const profiles=await collect(()=>client.from('settings').select('id,outlet_id,timezone:profile_data->timezone').eq('outlet_id',outlet.id),valid,signal,1);
      const timeZone=resolveCashOutTimezone(profiles[0]?.timezone);
      const inventoryFinance=includeFinance?await fetchInventoryFinance(client,outlet.id,{...range,timezone:inventoryTimezone({timezone:profiles[0]?.timezone})},()=>signal?.aborted===true,signal):null;
      return {inventoryFinance,timeZone};
    })(),
  ]);
  const refundIds = sales.filter(s => ['PARTIAL_REFUND', 'REFUNDED'].includes(s.status) || Number(s.refunded_amount) > 0).map(s => s.id);
  const logMap = new Map();
  for (let i = 0; i < refundIds.length; i += 100) {
    const batch = refundIds.slice(i, i + 100), allowed = new Set(batch);
    const logs = await collect(() => client.from('void_logs').select('*').eq('outlet_id', outlet.id).in('sale_id', batch), row => valid(row) && allowed.has(row.sale_id), signal);
    logs.forEach(log => logMap.set(log.id, log));
    if (logMap.size > MAX_ROWS) throw new Error('Riwayat refund terlalu besar. Persempit periode laporan.');
  }
  return summarizeReport(sales, [...logMap.values()], [...legacy, ...ledger], outlet.id, range, context.inventoryFinance, context.timeZone);
}

export function summarizeReport(sales, logs, expenses, outletId, range, inventoryFinance = null, timeZone = 'Asia/Makassar') {
  // Even in-memory fixtures/imports must not merge data belonging to another outlet.
  if (sales.some(s => s.outlet_id !== outletId) || logs.some(s => s.outlet_id !== outletId) || expenses.some(s => s.outlet_id !== outletId)) throw new Error('Data lintas outlet ditolak.');
  if(inventoryFinance&&inventoryFinance.outlet_id!==outletId)throw new Error('Penilaian persediaan lintas outlet ditolak.');
  const finance = calculateProfitLoss(sales, logs, inventoryFinance);
  const expense = summarizeExpenses(expenses, outletId, range);
  const manualCashOut = summarizeManualCashOut(expenses, outletId, range, timeZone);
  const days = new Map(), methods = new Map(), cashiers = new Map(), orderTypes = new Map();
  const addKnown = (total, value) => total === null || value === null ? null : total + value;
  const group = (map, name, sale, net, refund) => {
    const item = map.get(name) || { name, count: 0, gross: 0, refund: 0, net: 0, mdr: 0 };
    item.count++; item.gross += Number(sale.total) || 0; item.refund = addKnown(item.refund, refund);
    item.net = addKnown(item.net, net); item.mdr += Number(sale.mdr_fee) || 0; map.set(name, item);
  };
  for (let d = Date.parse(range.start); d <= Date.parse(range.end); d += 86400000) days.set(new Date(d).toISOString().slice(0, 10), { net: 0, count: 0 });
  for (const sale of sales) {
    const refund = verifiedSaleRefund(sale, logs);
    const net = refund === null ? null : Number(sale.total) - refund;
    const day = days.get(sale.date); if (day) { day.net = addKnown(day.net, net); day.count++; }
    group(methods, sale.method || 'Belum tercatat', sale, net, refund);
    group(cashiers, sale.cashier || 'Belum tercatat', sale, net, refund);
    group(orderTypes, sale.table_type || 'Belum tercatat', sale, net, refund);

  }
  const ranked = map => [...map.values()].sort((a, b) => (b.net ?? -1) - (a.net ?? -1) || a.name.localeCompare(b.name));
  return applyHistoricalReportCompatibility({ sales: [...sales].sort((a, b) => `${b.date} ${b.time} ${b.id}`.localeCompare(`${a.date} ${a.time} ${a.id}`)), logs,
    finance, expense, manualCashOut, inventoryFinance, operatingProfit: finance.contribution === null ? null : finance.contribution - expense.total - finance.inventoryWaste,
    days: [...days].map(([date, value]) => ({ date, ...value })), methods: ranked(methods), cashiers: ranked(cashiers), orderTypes: ranked(orderTypes),
    products: summarizeProducts(sales, logs),
    refunds: sales.filter(s => ['REFUNDED', 'PARTIAL_REFUND'].includes(s.status) || Number(s.refunded_amount) > 0),
    range: { ...range }, outletId, loadedAt: new Date().toISOString() });
}

export function csvCell(value) {
  let text = String(value ?? '');
  // Spreadsheet formulas may be hidden behind whitespace, tabs or carriage returns.
  if (typeof value !== 'number' && (/^[\s\u0000-\u001f]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text))) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
export const makeCsv = rows => '\ufeff' + rows.map(row => row.map(csvCell).join(';')).join('\r\n');
export function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
