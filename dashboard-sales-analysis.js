import { collect, validateRange, outletDisplayName, escapeHtml } from '/dashboard-data.js';
import { formatRange, shiftDate } from '/dashboard-date-range.js';
import { verifiedSaleRefund } from '/dashboard-sales-refund-amount.js';

const columns = 'id,outlet_id,date,time,total,table_type,status,refund_revision,refunded_amount,refund_requires_review,migration:cart_data->0->_voraMigration';
const number = new Intl.NumberFormat('id-ID', {maximumFractionDigits:2});
const format = v => v == null ? '—' : number.format(v);
const rupiah = v => v == null ? '—' : 'Rp ' + format(v);
const note = 'Penerimaan neto mencakup pajak dan layanan setelah refund, menurut tanggal usaha struk asal. Tanda pisah berarti nominal belum dapat dipastikan.';

export function previousSalesPeriod(range) {
  validateRange(range);
  const days = 1 + Math.round((Date.parse(range.end) - Date.parse(range.start)) / 86400000);
  return { start:shiftDate(range.start,-days), end:shiftDate(range.start,-1) };
}
const emptyBucket = () => ({count:0, gross:0, net:0});
function add(bucket, count, gross, net) {
  bucket.count += count;
  bucket.gross = gross === null || bucket.gross === null ? null : bucket.gross + gross;
  bucket.net = net === null || bucket.net === null ? null : bucket.net + net;
}
function bucket(map, key) {
  if (!map.has(key)) map.set(key,emptyBucket());
  return map.get(key);
}
function hourOf(time) {
  const match = /^(\d{1,2})[:.][0-5]\d(?:[:.][0-5]\d)?$/.exec(String(time || '').trim());
  return match && +match[1]<24 ? match[1].padStart(2,'0')+'.00' : 'Jam tidak tercatat';
}

async function readOutlet(client, outletId, range, signal) {
  const rows = await collect(
    () => client.from('sales').select(columns).eq('outlet_id',outletId).gte('date',range.start).lte('date',range.end),
    row => row.outlet_id===outletId && row.date>=range.start && row.date<=range.end, signal
  );
  const needLogs = rows.filter(s => s.status==='PARTIAL_REFUND' && !(s.refund_revision>0) && !s.refund_requires_review && !s.migration);
  const logsBySale = new Map();
  for (let i=0;i<needLogs.length;i+=100) {
    const ids = needLogs.slice(i,i+100).map(s=>s.id);
    const logs = await collect(
      () => client.from('void_logs').select('id,outlet_id,sale_id,total_amount').eq('outlet_id',outletId).in('sale_id',ids),
      row => row.outlet_id===outletId && ids.includes(row.sale_id),signal
    );
    for (const log of logs) {
      if (!logsBySale.has(log.sale_id)) logsBySale.set(log.sale_id,[]);
      logsBySale.get(log.sale_id).push(log);
    }
  }
  return rows.map(row=>{
    const gross = row.total != null && row.total!=='' && Number.isFinite(+row.total) && +row.total>=0 ? +row.total : null;
    const imported = row.migration != null || String(row.id).startsWith('MIG-MJ-');
    const sale = imported ? {...row,cart_data:[{_voraMigration:row.migration}]} : row;
    const refund = verifiedSaleRefund(sale,logsBySale.get(row.id));
    const net = gross === null || refund === null ? null : gross - refund;
    return {date:row.date,hour:hourOf(row.time),order:String(row.table_type || '').trim() || 'Tanpa jenis order',gross,net};
  });
}

export async function loadSalesAnalysis(client, userId, selected, outlets, range, signal, all=false) {
  const previous = previousSalesPeriod(range);
  const targets = all ? outlets : [selected];
  if (!userId || !selected?.id || !targets.some(o=>o.id===selected.id) ||
      targets.some(o=>!o.id || o.merchant_id!==userId || o.is_deleted!==false) ||
      new Set(targets.map(o=>o.id)).size!==targets.length) throw new Error('Data lintas outlet ditolak.');
  const current = emptyBucket(), prior = emptyBucket(), branches = [], hours = new Map(), orders = new Map(), days = new Map();
  // Keep one outlet in memory at a time and restrict the period on the server.
  for (const outlet of targets) {
    const local = emptyBucket(), before = emptyBucket();
    const rows = await readOutlet(client,outlet.id,{start:previous.start,end:range.end},signal);
    for (const row of rows) {
      if (row.date<range.start) {
        add(before,1,row.gross,row.net);
      } else {
        add(local,1,row.gross,row.net);
        for (const group of [bucket(hours,row.hour),bucket(orders,row.order),bucket(days,row.date)]) add(group,1,row.gross,row.net);
      }
    }
    add(current,local.count,local.gross,local.net);
    add(prior,before.count,before.gross,before.net);
    branches.push({id:outlet.id,label:outletDisplayName(outlet),current:local,previous:before});
  }
  return {kind:'sales-analysis',outletId:selected.id,scopeName:all?'Semua outlet saya':outletDisplayName(selected),
    all,range:{...range},previous,current,prior,branches,hours:[...hours].sort(),days:[...days].sort(),
    orders:[...orders].sort((a,b)=>b[1].count-a[1].count || a[0].localeCompare(b[0]))};
}

const average = group => group.count && group.net!==null ? group.net/group.count : null;
const share = (value,total) => value!==null && total>0 ? value*100/total : null;
function groupRows(groups, total) {
  return groups.map(([label,value])=>[label,value.count,value.gross,value.net,average(value),share(value.net,total)]);
}
const headers = ['Kelompok','Jumlah struk','Nilai sebelum refund','Penerimaan neto','Rata-rata per struk','Kontribusi neto (%)'];
function htmlTable(names, rows, formats) {
  return '<div class="r-table-wrap" tabindex="0" role="region" aria-label="Tabel analisis penjualan"><table><thead><tr>'+names.map(x=>'<th scope="col">'+escapeHtml(x)+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map((v,i)=>'<td>'+escapeHtml(formats[i]?formats[i](v):v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function panel(title,body) {
  return '<section class="r-card"><header class="r-card-head"><h2>'+escapeHtml(title)+'</h2></header>'+body+'</section>';
}
export function renderSalesAnalysis(report, outletCount, paginate = rows => ({ chosen:rows, footer:'' })) {
  const {current,prior} = report;
  const sections = [];
  if (outletCount>1) sections.push('<nav aria-label="Cakupan analisis" class="r-chart-controls"><a class="btn btn-secondary" href="#sales-analysis" '+(!report.all?'aria-current="page"':'')+'>Outlet terpilih</a><a class="btn btn-secondary" href="#sales-analysis?scope=all" '+(report.all?'aria-current="page"':'')+'>Semua outlet saya</a></nav>');
  sections.push(panel('Perbandingan periode · '+report.scopeName,htmlTable(
    ['Periode','Jumlah struk','Nilai sebelum refund','Penerimaan neto','Rata-rata per struk'],
    [[formatRange(report.range),current.count,current.gross,current.net,average(current)],[formatRange(report.previous),prior.count,prior.gross,prior.net,average(prior)]],
    [null,format,rupiah,rupiah,rupiah])));
  const rows = report.branches.map(b=>[b.label,b.current.count,b.current.net,b.previous.net,b.current.net===null||b.previous.net===null?null:b.current.net-b.previous.net,share(b.current.net,current.net)]);
  const outlets = paginate(rows, 'branches');
  sections.push(panel('Penjualan per outlet', htmlTable(['Outlet','Jumlah struk','Neto periode ini','Neto sebelumnya','Perubahan','Kontribusi (%)'],outlets.chosen,[null,format,rupiah,rupiah,rupiah,format]) + outlets.footer));
  for (const [key,title,label,groups] of [['days','Penjualan per hari','Tanggal usaha',report.days.map(([day,amount])=>[formatRange({start:day,end:day}),amount])],['hours','Waktu penjualan','Jam pada struk',report.hours],['orders','Jenis pesanan','Jenis pesanan',report.orders]]) {
    const { chosen, footer } = paginate(groups, key);
    const lines = groupRows(chosen, current.net);
    sections.push(panel(title,lines.length ? htmlTable([label,...headers.slice(1)],lines,[null,format,rupiah,rupiah,rupiah,format]) + footer : '<p>Belum ada transaksi pada periode ini.</p>'));
  }
  return '<div class="reports-surface" data-sales-analysis>'+sections.join('')+'<p class="r-footnote">'+note+'</p></div>';
}

export function salesAnalysisExport(report,outlet,range) {
  if (report?.kind!=='sales-analysis' || !outlet?.id || outlet.id!==report.outletId ||
      !report.branches.some(b=>b.id===outlet.id) || range.start!==report.range.start || range.end!==report.range.end) throw new Error('Data tidak sesuai outlet atau periode laporan.');
  const rows = [];
  const addRow=(kind,label,period,value,total)=>rows.push([kind,label,formatRange(period),value.count,value.gross,value.net,average(value),share(value.net,total)]);
  for(const [period,group,key] of [[range,report.current,'current'],[report.previous,report.prior,'previous']]) {
    addRow('Ringkasan',report.scopeName,period,group,group.net);
    for(const b of report.branches) addRow('Outlet',b.label,period,b[key],group.net);
  }
  for(const [kind,groups] of [['Hari',report.days],['Jam',report.hours],['Jenis pesanan',report.orders]]) {
    for(const [label,group] of groups) addRow(kind,label,range,group,report.current.net);
  }
  return {headers:['Rincian','Kelompok','Periode',...headers.slice(1)],rows,notes:[note,'Rincian hari, jam, jenis pesanan dan outlet merupakan pengelompokan atas struk yang sama.'],outletName:report.scopeName,moneyColumns:[false,false,false,false,true,true,true,false]};
}
