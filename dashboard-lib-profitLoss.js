import { categoryTaxBalance } from '/dashboard-lib-refundReports.js';
import { verifiedSaleRefund } from '/dashboard-sales-refund-amount.js';
import { readReceiptCost, readCostReturn, readInventoryItemCost } from '/dashboard-lib-paymentCost.js';
import { isImportedHistory, historicalTenderSnapshot } from '/dashboard-lib-importedHistory.js';

const amount = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0;
const inventoryMoney=value=>Number.isSafeInteger(value)&&Math.abs(value)<=1000000000000;

/** Read-only append-only valuation ledger; never changes a paid receipt snapshot. */
export async function fetchInventoryFinance(client, outletId, range, cancelled = () => false, signal) {
  const unavailable={version:2,outlet_id:outletId,enabled:false,complete:false,unavailable:true,valuations:[],adjustments:[],waste:[]};
  const date=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
  if(!outletId||!date(range?.start)||!date(range?.end)||range.start>range.end||Date.parse(range.end)-Date.parse(range.start)>366*86400000)throw new Error('Periode penilaian persediaan belum valid.');
  const timezone=range.timezone??'Asia/Makassar';
  try{if(typeof timezone!=='string'||!timezone||timezone!==timezone.trim())throw new Error();new Intl.DateTimeFormat('en',{timeZone:timezone}).format(0);}catch{throw new Error('Zona waktu laporan persediaan belum valid.');}
  const check=()=>{if(cancelled()||signal?.aborted){const error=new Error('Laporan penilaian dibatalkan.');error.name='AbortError';throw error;}};check();
  if(typeof client.rpc!=='function')return unavailable;
  const result={...unavailable,start:range.start,end:range.end,unavailable:false},seen={valuations:new Set(),adjustments:new Set(),waste:new Set()},cursors=new Set();let cursor=null,enabled;
  for(;;){
    check();let query=client.rpc('vora_inventory_finance',{p_outlet_id:outletId,p_start:range.start,p_end:range.end,p_cursor:cursor,p_limit:100,p_timezone:timezone});
    const response=await(signal&&typeof query.abortSignal==='function'?query.abortSignal(signal):query);check();
    if(response.error){if(['PGRST202','42883'].includes(response.error.code))return unavailable;throw response.error;}
    const page=response.data;
    if(!page||page.version!==2||page.outlet_id!==outletId||typeof page.enabled!=='boolean'||typeof page.complete!=='boolean'||!['valuations','adjustments','waste'].every(key=>Array.isArray(page[key]))||!(page.next_cursor===null||typeof page.next_cursor==='string')||enabled!==undefined&&page.enabled!==enabled)throw new Error('Penilaian persediaan tidak lengkap atau outlet berubah.');
    enabled=page.enabled;let count=0;
    for(const key of ['valuations','adjustments','waste'])for(const row of page[key]){
      const id=key==='valuations'?row?.sale_id:row?.id;
      if(!row||typeof id!=='string'||!id||seen[key].has(id)||row.outlet_id!==undefined&&row.outlet_id!==outletId)throw new Error('Penilaian persediaan berulang atau lintas outlet.');
      if(key==='valuations'){if(typeof row.provisional!=='boolean'||['actual_cost','baseline_cost','returned_cost','actual_net_cost'].some(field=>Object.prototype.hasOwnProperty.call(row,field)&&row[field]!==null&&!inventoryMoney(row[field])))throw new Error('Status penilaian HPP belum valid.');}
      else if(row.outlet_id!==outletId||!Number.isSafeInteger(row.value)||Math.abs(row.value)>1000000000000||key==='waste'&&row.value<0||!date(row.business_date)||row.business_date<range.start||row.business_date>range.end||!Number.isFinite(Date.parse(row.effective_at))||!Number.isFinite(Date.parse(row.created_at))||typeof row.source_document_id!=='string'||key==='adjustments'&&typeof row.sale_id!=='string')throw new Error('Rincian penyesuaian HPP tidak sesuai periode laporan.');
      seen[key].add(id);result[key].push({...row});count++;
    }
    if(result.valuations.length+result.adjustments.length+result.waste.length>50000)throw new Error('Penilaian persediaan terlalu besar. Perpendek periode; data tidak dipotong.');
    if(page.complete){if(page.next_cursor!==null)throw new Error('Akhir penilaian persediaan belum sesuai.');return {...result,enabled,complete:true};}
    if(!count||!page.next_cursor||cursors.has(page.next_cursor))throw new Error('Halaman penilaian persediaan terhenti.');cursors.add(page.next_cursor);cursor=page.next_cursor;
  }
}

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
export function calculateProfitLoss(sales, logs = [], inventory = null) {
  const result = { transactions: sales.length, receipts: 0, refunds: 0, netReceipts: 0,
    subtotal: 0, discount: 0, rounding: 0, tax: 0, service: 0, surcharge: 0,
    revenue: 0, cogs: 0, mdr: 0, grossProfit: 0, contribution: 0, margin: null,
    cogsSnapshot: 0, cogsAdjustments: 0, cogsResolved: 0, inventoryWaste: 0, inventoryInUse: false,
    inventoryAdjustments: [], inventoryResolvedRows: [], inventoryWasteRows: [], issues: [], complete: true };
  let provisionalReceiptCost = false;
  let unknownRefund = false;
  let unknownCategoryTax = false;
  const issues = new Set();let cogsUnknown=false;const costIssue=message=>{cogsUnknown=true;issues.add(message);};
  const inventorySales = new Map(),unknownInventoryCost=new Set(),recognized=new Map();
  for (const sale of sales) {
    if (!amount(sale.total)) { costIssue('Ada nominal transaksi tidak valid.'); continue; }
    const total = Number(sale.total);
    const cogsBefore=result.cogs;
    const refund = verifiedSaleRefund(sale, logs);
    if (refund === null) {
      unknownRefund = true;
      const legacyRefund = !Number(sale.refund_revision) && ['PARTIAL_REFUND', 'REFUNDED'].includes(sale.status);
      issues.add(legacyRefund ? 'Ada refund lama yang perlu direkonsiliasi.' : 'Ada refund yang perlu direkonsiliasi.');
    }
    const balance = categoryTaxBalance(sale, refund);
    if (balance?.tax === null) {
      unknownCategoryTax = true;
      issues.add('Rincian pajak untuk refund per kategori belum lengkap.');
    }
    const kept = balance?.kept ?? (total > 0 ? (total - (refund ?? 0)) / total : 1);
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
    result.tax += balance?.tax ?? Math.round(parts.tax * kept);
    result.service += Math.round(parts.service * kept);
    result.surcharge += Math.round(parts.payment_surcharge * kept);
    // Actual MDR charged to merchant is not automatically returned on refund.
    result.mdr += parts.mdr_fee;
    const items = sale.cart_data ?? sale.cartData;
    const inventoryItems = (Array.isArray(items) ? items : []).filter(item=>item?._voraInventory);
    if(inventoryItems.length){result.inventoryInUse=true;inventorySales.set(sale.id,sale);}
    const inventorySettlements=(Array.isArray(items)?items:[]).filter(item=>item?._voraInventorySettlement);
    if(inventorySettlements.length){
      result.inventoryInUse=true;inventorySales.set(sale.id,sale);const settlement=inventorySettlements[0]._voraInventorySettlement,receipt=readReceiptCost(items),seen=new Set();
      const unknown=settlement.cost===null&&!items.some(item=>Object.hasOwn(item,'_voraReceiptCost'));
      let valid=inventorySettlements.length===1&&settlement.version===2&&['full','item','nominal'].includes(settlement.mode)&&(unknown||inventoryMoney(settlement.cost)&&receipt.kind==='snapshot'&&receipt.amount===settlement.cost)&&(settlement.total_cost===null&&unknown||inventoryMoney(settlement.total_cost)&&settlement.total_cost>=0)&&Array.isArray(settlement.sources)&&settlement.sources.length>0&&settlement.sources.length<=500;
      for(const source of Array.isArray(settlement.sources)?settlement.sources:[]){const key=`${source?.document_id}:${source?.line_id}`;if(!source||!['document_id','line_id','product_id','snapshot_id'].every(field=>typeof source[field]==='string'&&source[field].length>0&&source[field].length<=128)||typeof source.qty!=='string'||!/^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/.test(source.qty)||Number(source.qty)<=0||Number(source.qty)>1000000000000||seen.has(key))valid=false;seen.add(key);}
      if(!valid)costIssue('Snapshot alokasi pembayaran persediaan belum valid.');
      else if(unknown)unknownInventoryCost.add(sale.id);
    }
    if(!unknownInventoryCost.has(sale.id))for(const item of inventoryItems)if(!readInventoryItemCost(item))costIssue('Snapshot HPP bahan atau alokasi pembagian item tidak valid.');
    if (!Array.isArray(items) || !items.length) costIssue('Ada rincian item transaksi yang belum tersedia.');
    const cost = readReceiptCost(items);
    if(unknownInventoryCost.has(sale.id)){recognized.set(sale.id,null);continue;}
    if (cost.kind !== 'legacy') {
      const returned = readCostReturn(Array.isArray(items) ? items : [], sale.refunded_stock_quantities);
      if (cost.kind === 'invalid' || returned === null) costIssue('Snapshot alokasi HPP atau pengembalian stok tidak valid.');
      else {
        result.cogs += cost.amount - returned;
        if (items.some(item => item._voraInventory?.cost?.provisional === true ||
            item._voraInventorySettlement?.mode === 'nominal' && !item._voraInventory)) provisionalReceiptCost = true;
      }
      if (!Number(sale.refund_revision) && ['REFUNDED', 'PARTIAL_REFUND'].includes(sale.status)) costIssue('Pengembalian stok refund lama belum dapat dipastikan.');
      recognized.set(sale.id,result.cogs-cogsBefore);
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
      if(item._voraInventory){const frozen=readInventoryItemCost(item),returnCost=readCostReturn([item],{0:returned});if(!frozen||returnCost===null)costIssue('HPP persediaan atau pengembalian stok belum valid.');else result.cogs+=frozen.amount-returnCost;}
      else result.cogs += Number(item.buyPrice) * (Number(item.qty) - returned);
    }
    recognized.set(sale.id,result.cogs-cogsBefore);
  }
  result.cogsSnapshot=cogsUnknown||unknownInventoryCost.size?null:result.cogs;
  // Server valuation is read separately. Frozen paid receipt HPP is never edited.
  // A capable outlet can return no rows for a legacy-only period; that period
  // keeps its established calculation and completeness semantics.
  if(inventorySales.size||inventory?.enabled===true||inventory?.valuations?.length||inventory?.adjustments?.length||inventory?.waste?.length){
    result.inventoryInUse=true;
    if(!inventory||inventory.version!==2||inventory.complete!==true||!Array.isArray(inventory.valuations)||!Array.isArray(inventory.adjustments)||!Array.isArray(inventory.waste))issues.add('Penilaian HPP persediaan belum terverifikasi server. Laba masih sementara.');
    else{
      const outlets=new Set(sales.map(sale=>sale.outlet_id).filter(Boolean)),saleIds=new Set(sales.map(sale=>sale.id)),seen=new Set();let valid=outlets.size<=1&&(!outlets.size||outlets.has(inventory.outlet_id));
      const valuations=new Map();for(const row of inventory.valuations){if(!row||typeof row.sale_id!=='string'||!saleIds.has(row.sale_id)||valuations.has(row.sale_id)||typeof row.provisional!=='boolean'||row.outlet_id!==undefined&&row.outlet_id!==inventory.outlet_id)valid=false;else valuations.set(row.sale_id,row);}
      if([...valuations.values()].some(row=>row.provisional))issues.add('Ada HPP bahan yang masih sementara atau belum selesai dinilai.');
      for(const sale of inventorySales.values())if(valuations.get(sale.id)?.provisional!==false||!inventoryMoney(valuations.get(sale.id)?.actual_net_cost))issues.add('Ada HPP bahan yang masih sementara atau belum selesai dinilai.');
      const adjustmentRows=new Set(inventory.adjustments);
      for(const row of [...inventory.adjustments,...inventory.waste]){if(!row||typeof row.id!=='string'||seen.has(row.id)||row.outlet_id!==inventory.outlet_id||!Number.isSafeInteger(row.value)||Math.abs(row.value)>1000000000000||adjustmentRows.has(row)&&(!saleIds.has(row.sale_id)||unknownInventoryCost.has(row.sale_id)&&row.value!==0))valid=false;else seen.add(row.id);}
      if(!valid)issues.add('Rincian penyesuaian HPP persediaan belum valid; tidak ada penyesuaian sebagian yang dihitung.');
      else{
        const adjustmentsBySale=new Map();
        for(const row of inventory.adjustments)adjustmentsBySale.set(row.sale_id,(adjustmentsBySale.get(row.sale_id)??0)+row.value);
        for(const sale of inventorySales.values()){
          const valuation=valuations.get(sale.id),delta=adjustmentsBySale.get(sale.id)??0;
          if(valuation?.provisional!==false||!inventoryMoney(valuation.actual_net_cost))continue;
          if(unknownInventoryCost.has(sale.id)){
            if(valuation.baseline_cost!==null||delta!==0)issues.add('HPP asal belum diketahui dan tidak boleh dianggap nol untuk membuat penyesuaian.');
            else{result.cogsResolved+=valuation.actual_net_cost;result.inventoryResolvedRows.push({...valuation,outlet_id:inventory.outlet_id,value:valuation.actual_net_cost});}
          }else if(recognized.get(sale.id)+delta!==valuation.actual_net_cost)issues.add('HPP struk dan penyesuaian belum cocok dengan penilaian server. Laba masih sementara.');
        }
        result.cogsAdjustments=inventory.adjustments.reduce((sum,row)=>sum+row.value,0);result.inventoryWaste=inventory.waste.reduce((sum,row)=>sum+row.value,0);
        if(!Number.isSafeInteger(result.cogsAdjustments)||!Number.isSafeInteger(result.inventoryWaste)||!Number.isSafeInteger(result.cogsResolved)){result.cogsAdjustments=0;result.cogsResolved=0;result.inventoryResolvedRows=[];result.inventoryWaste=0;issues.add('Nilai penyesuaian persediaan melampaui batas laporan.');}
        else{result.inventoryAdjustments=inventory.adjustments.map(row=>({...row}));result.inventoryWasteRows=inventory.waste.map(row=>({...row}));result.cogs+=result.cogsAdjustments+result.cogsResolved;}
      }
    }
  }
  result.netReceipts = result.receipts - result.refunds;
  result.revenue = result.netReceipts - result.tax - result.service - result.surcharge;
  const costUnavailable = cogsUnknown || unknownInventoryCost.size > result.inventoryResolvedRows.length;
  if (costUnavailable) result.cogs = null;
  result.grossProfit = costUnavailable ? null : result.revenue - result.cogs;
  result.contribution = costUnavailable ? null : result.grossProfit - result.mdr;
  result.issues = [...issues];
  result.complete = !issues.size;
  result.costProvisional = provisionalReceiptCost && !result.complete;
  result.margin = result.complete && result.revenue > 0 ? result.contribution / result.revenue * 100 : null;
  if (unknownCategoryTax || unknownRefund || sales.some(isImportedHistory)) {
    // Keep the established native calculations above, but never expose partial
    // accumulator values as complete historical totals. Propagate unknowns to
    // dependent figures, also for incomplete native rows in the same period.
    const unknown = new Set(unknownCategoryTax ? ['tax', 'service', 'surcharge', 'revenue'] : []);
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
    return { ...result, ...Object.fromEntries([...unknown].map(key => [key, null])), cogsSnapshot: unknown.has('cogs') ? null : result.cogsSnapshot,
      grossProfit: complete ? result.grossProfit : null, contribution: complete ? result.contribution : null,
      margin: complete ? result.margin : null, complete, issues: [...issues] };
  }
  return result;
}
