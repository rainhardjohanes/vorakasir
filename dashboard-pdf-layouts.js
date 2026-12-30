// Layouts only. All scopes, money, unit conversions, and entitlements are validated by the same models as Excel.
import { reportWorkbookModel } from '/dashboard-report-workbook.js?v=salespdf1';
import { commissionReportModel } from '/dashboard-commission-report-model.js';
import { shiftReportExportModel } from '/dashboard-shift-report-model.js';
import { staffPerformanceExportModel } from '/dashboard-staff-performance.js';
import { filterStaffPerformance } from '/dashboard-staff-performance-model.js';
import { taxReportExportModel } from '/dashboard-tax-report-model.js';
import { extraReportModel } from '/dashboard-extra-reports.js';
import { formatRange } from '/dashboard-date-range.js';
import { amount, show, sum } from '/dashboard-sales-text.js';
import { commissionLayout } from '/dashboard-pdf-commission.js';
import { productLayout } from '/dashboard-pdf-products.js';

const dateText=new Intl.DateTimeFormat('id-ID',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const date=s=>/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))?dateText.format(new Date(s)):s;
const num=x=>show(amount(x));
const money=x=>show(amount(x),true);
const filled=x=>x!=null&&x!==''&&x!=='—';
const join=arr=>arr.filter(Boolean).join('   ·   ');
const field=(key,value)=>filled(value)?key+' '+value:'';
const tally=(rows,i)=>rows.reduce((total,r)=>sum(total,amount(r[i])),0n);
const table=(name,headers,rows,widths=[],money=[],more={})=>({
  name,headers,rows,widths:widths.length?widths:undefined,
  moneyColumns:headers.map((_,i)=>money.includes(i)),...more
});
function checkShape(m,n){
  if(m.headers?.length!==n||m.rows.some(r=>r.length!==n))throw new TypeError('Kolom laporan tidak sesuai.');
}
function products(m,summary){
  const layout=productLayout(m);
  if(!summary)return layout;
  const groups=new Map();
  for(const row of m.rows){
    const key=filled(row[1])?row[1]:null;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(row);
  }
  const rows=Array.from(groups,([key,products])=>{
    const status=[];
    if(products.some(r=>!Number.isFinite(r[10])))status.push('Belum lengkap');
    if(products.some(r=>r[12]==='Sementara'))status.push('Sementara');
    return [key??'Tanpa kategori',products.length,...[3,9,10,11].map(i=>show(tally(products,i))),status.join(' / ')||'Tercatat'];
  });
  rows.sort((a,b)=>String(a[0]).localeCompare(String(b[0]),'id',{numeric:true}));
  return {landscape:true,metrics:layout.metrics,sections:[table('Rekap per kategori',
    ['Kategori','Produk','Nilai item','Penjualan neto','HPP neto','Laba kotor','Status HPP'],rows,
    [165,66,99,110,105,105,115],[2,3,4,5],{right:[1]})],
    notes:['Produk menunjukkan jumlah baris produk. Kuantitas dari satuan berbeda tidak dijumlahkan.',
      'Nilai item dihitung sebelum diskon dan pajak struk. Nilai — berarti data belum lengkap. HPP sementara dapat mengubah laba setelah verifikasi.',
      ...m.notes]};
}
function staff(m,summary,original){
  const main={...m.summary,name:'Ringkasan per staf dan tim',right:[1,2,3,4,5,6,7,8],
    widths:[143,61,60,63,88,85,81,85,81]};
  checkShape(main,9);checkShape(m.details,25);
  const seen=new Set(),duplicates=new Set(),sources=new Set();
  for(const [name] of main.rows){
    if(seen.has(name))duplicates.add(name);
    seen.add(name);
  }
  if(duplicates.size){
    const selected=filterStaffPerformance(original,m.filters).summary;
    const labels={name:'nama di struk',id:'ID staf',shared:'tim',unassigned:'belum tercatat'};
    const counts=new Map();
    const key=s=>JSON.stringify([s.staffName,s.identityKind]);
    for(const s of selected)counts.set(key(s),(counts.get(key(s))||0)+1);
    main.rows=main.rows.map((r,i)=>{
      const s=selected[i];
      if(s?.staffName!==r[0])throw new TypeError('Kolom laporan kinerja tidak sesuai.');
      if(!duplicates.has(r[0]))return r;
      const id=counts.get(key(s))>1?s.staffId||s.key:'';
      return [join([r[0],labels[s.identityKind]||s.identityLabel,id]),...r.slice(1)];
    });
  }
  const sections=[main];
  if(!summary){
    const services=[],ledger=[],extra=[],corrections=[];
    for(const r of m.details.rows){
      if(r[2]==='Layanan / produk'||r[2]==='Partisipasi layanan bersama'){
        services.push([r[0],date(r[5]),r[3],r[6],r[7],r[11],r[12],r[13],r[14],r[15]]);
        const shared=r[2]==='Partisipasi layanan bersama';
        if(!shared&&filled(r[17]))sources.add(r[17]);
        extra.push(join([shared?r[2]:'',field('Kategori',r[8]),field('SKU',r[9]),
          field('Satuan',r[10]),field('Catatan',r[16]),shared?r[17]:r[1]]));
      }else{
        ledger.push([r[0],date(r[5]),r[3],r[2],r[7],r[19],r[20],r[21],r[22]]);
        corrections.push(join([field('Jenis',r[18]),field('Unit',r[11]),field('Unit refund',r[12]),field('Refund',r[23])]));
      }
    }
    if(services.length)sections.push(table('Produk dan layanan',['Staf / tim','Tanggal','No. struk','Baris','Produk / layanan','Unit','Refund','Neto','Harga satuan','Nilai item'],
      services,[102,67,127,40,146,40,46,40,80,86],[8,9],{details:extra,right:[3,5,6,7]}));
    if(ledger.length)sections.push(table('Rincian komisi',['Staf','Tanggal','No. struk','Jenis catatan','Produk / layanan','Grup','Lunas','Koreksi','Bersih'],
      ledger,[92,68,118,85,109,82,76,70,76],[6,7,8],{details:corrections}));
  }
  return {sections,landscape:true,notes:[...m.notes,...sources]};
}
function shifts(m,summary,original){
  const sections=[];
  const src=Object.fromEntries(m.sections.map(s=>[s.key,s]));
  const top=src.summary.rows;
  const metrics=[['Jumlah shift',num(top[0][1])],['Kas sistem saat ditutup',money(top[11][1])],['Kas fisik saat ditutup',money(top[12][1])],['Selisih saat ditutup',money(top[13][1])]];
  const keyRows=[];
  for(let i=1;i<=5;i++)keyRows.push([...top[i],...top[i+5]]);
  sections.push(table('Ringkasan kas',['Keterangan','Nilai','Keterangan','Nilai'],keyRows,[244,100,292,117],[3],{right:[1]}));
  const keys=new Map(src.shifts.rows.map((r,i)=>[r[0],'S'+(i+1)]));
  const ref=r=>keys.get(r[0])??r[0];
  function add(key,count,title,headers,columns,widths,monetary,more){
    const s=src[key];
    checkShape(s,count);
    if(!s.rows.length)return;
    const rows=s.rows.map(r=>columns.map(i=>i===0&&key!=='unassigned'?ref(r):r[i]));
    sections.push(table(title,headers,rows,widths,monetary,{details:more?s.rows.map(more):[]}));
  }
  add('shifts',21,'Rekonsiliasi per shift',['Shift','Kasir','Buka','Tutup','Status','Kas awal','Tunai','Nontunai','Kas sistem','Kas fisik','Selisih'],
    [0,1,2,3,4,5,6,7,13,14,15],[40,75,87,87,63,71,75,76,77,77,70],[5,6,7,8,9,10],r=>join([
      'ID '+r[0],'Diterima tunai '+num(r[8]),'nontunai '+num(r[9]),'Refund nontunai '+num(r[10]),'Masuk '+num(r[11]),'Keluar '+num(r[12]),
      'Kas terkini '+num(r[16]),'Selisih kini '+num(r[17]),'Perubahan '+num(r[18]),field('Catatan',r[19]),field('Info',r[20])]));
  add('payments',10,'Pembayaran per shift',['Shift','Kasir','Metode','Kategori','Struk','Diterima','Refund','Bersih kini','Rekonsiliasi','MDR'],
    [0,1,2,3,4,5,6,7,8,9],[45,92,107,78,50,89,72,87,88,69],[5,6,7,8,9]);
  if(!summary){
    add('sales',19,'Penjualan per shift',['Shift','No. struk','Tanggal','Jam','Metode','Status','Diterima','Refund','Bersih kini','Rekonsiliasi'],
      [0,2,3,4,5,6,7,8,9,10],[43,119,69,52,89,84,85,75,83,87],[6,7,8,9],r=>join([
        ...['Subtotal','Diskon','Pajak','Layanan','Surcharge','Penyesuaian','MDR'].map((key,i)=>r[11+i]===0&&i>0?'':key+' '+num(r[11+i])),
        field('Pemetaan',r[18])]));
    add('items',12,'Produk dan layanan per struk',['Shift','No. struk','Produk / layanan','Kategori','Jumlah','Harga','Nilai item','Staf pelaksana'],
      [0,2,3,4,5,6,7,8],[44,122,158,95,56,87,88,129],[5,6],r=>join([field('Ekstra',r[9]),field('Catatan',r[10]),r[11]==='Produk / layanan'?'':r[11]]));
    add('cash',13,'Arus kas',['Shift','Tanggal','Jam','Jenis','Kategori','Keterangan','Staf','No. struk','Jumlah'],
      [0,2,3,4,5,6,7,8,9],[43,68,48,85,98,155,90,109,80],[8],r=>join([field('Refund',r[11]),field('Biaya',r[12])]));
    add('refunds',11,'Refund dan VOID',['Shift','Jenis','No. struk','Tanggal','Jam','Alasan','Staf','Nominal'],[0,2,3,4,5,7,8,6],
      [43,107,116,69,50,169,104,97],[7],r=>field('Arus kas refund',r[10]));
  }
  if(!summary)add('unassigned',8,'Perlu pemeriksaan · belum terpetakan',['No. struk','Tanggal','Jam','Kasir','Metode','Diterima','Alasan','Kandidat shift'],
    [0,1,2,3,4,5,6,7],[120,69,46,82,95,85,141,135],[5]);
  const notes=summary?[
    original.warnings.some(s=>s.startsWith('Periode mengikuti tanggal tutup shift'))?'':original.periodBasis,
    src.unassigned.rows.length?num(src.unassigned.rows.length)+' catatan belum terpetakan. Periksa alasan dan nomor struk di PDF laporan detail.':'',
    'Kas sistem, kas fisik dan selisih mengikuti saat penutupan. Refund setelah penutupan dapat mengubah rincian terkini.',
    'Tunai dan nontunai mengikuti rekonsiliasi shift. Tanda — menunjukkan nilai yang belum dapat dipastikan.',
    ...original.warnings.filter(s=>!(src.unassigned.rows.length&&s.startsWith('Sebagian pembayaran belum dapat ditetapkan ke shift')))
  ]:m.notes;
  return {sections,metrics,landscape:true,notes};
}
function refunds(m) {
  const rows=m.rows;
  if(m.headers.length===14){
    checkShape(m,14);
    return {sections:[table('Kejadian refund dan VOID',['Tanggal','Jam','Jenis','Struk / pesanan','Kasir','Otorisasi','Alasan','Refund','VOID'],
      rows.map(r=>[date(r[0]),r[1],r[2],r[3],r[5],r[6],r[7],r[9],r[10]]),
      [68,48,92,114,76,76,145,79,77],[7,8],{details:rows.map(r=>join([
        field('Tanggal struk',date(r[4])),field('Item',r[8]),r[12],filled(r[11])?'Nominal log '+num(r[11]):'']))})]};
  }
  checkShape(m,17);
  const details=rows.map(r=>join([r[9],field('Alasan',r[10]),field('Staf',r[11]),field('Catatan',r[12]),r[14],r[15],r[16]]));
  const sections=[table('Pengembalian per struk',['No. struk','Tanggal','Jam','Kasir','Metode','Status','Total struk','Refund','Sisa'],
    rows.map(r=>[r[0],date(r[1]),r[2],r[3],r[4],r[5],r[6],r[7],r[8]]),[119,75,52,90,95,96,89,82,88],[6,7,8],{details})];
  const lines=m.itemDetails?.rows||[];
  const present=new Set(lines.map(row=>JSON.stringify([row[0],row[2],row[3]])));
  for(const [i,r] of rows.entries())if(!present.has(JSON.stringify(r.slice(0,3)))&&filled(r[13]))details[i]=join([details[i],r[13]]);
  if(lines.length)sections.push(table('Rincian item pada struk',['No. struk','Produk / layanan','Unit','Refund','Sisa','Harga','Nilai item','Staf'],
    lines.map(r=>[r[0],r[13],r[17],r[18],r[19],r[20],r[21],r[22]]),[127,170,55,56,54,95,106,122],[5,6],{
      details:lines.map(r=>join([r[12]==='Produk / layanan'?'':r[12],field('SKU',r[15]),field('Satuan',r[16]),field('Ekstra',r[24]),field('Catatan',r[23])]))}));
  return {sections};
}
function standard(o,summary){
  const m=reportWorkbookModel(o);
  const view=o.view;
  if(['reports','overview'].includes(view))return {receipts:{...m,view:'sales'}};
  const base={...m,filterLabel:m.scopeLabel,landscape:true};
  const rows=m.rows;
  if(view==='product-report')return {...base,...products(m,summary),title:summary?'Rekap penjualan per kategori':'Penjualan per produk'};
  if(view==='refunds')return {...base,...refunds(m)};
  if(view==='expenses'){
    checkShape(m,10);
    return {...base,sections:[table('Biaya dan kas keluar',['Tanggal','Kategori','Keterangan','Sumber dana','Staf','Status','Asal','Nominal'],
      rows.map(r=>[date(r[1]),r[2],r[3],r[4],r[5],r[6],r[8],r[7]]),[73,93,167,92,92,77,87,90],[7],{
        details:rows.map(r=>join([field('Ref.',r[0]),r[9]]))})]};
  }
  if(view==='sales-analysis'){
    const groups=new Map();
    for(const r of rows){
      const key=join([r[0],r[2]]);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push([r[1],...r.slice(3)]);
    }
    const sections=Array.from(groups,([name,rs])=>table(name,['Kelompok','Struk','Sebelum refund','Penerimaan neto','Rata-rata / struk','Kontribusi (%)'],
      rs,[155,67,103,111,97,81],[2,3,4],{right:[1,5]}));
    return {...base,landscape:false,sections};
  }
  if(view==='payments'||view==='staff-report'){
    return {...base,sections:[{name:view==='payments'?'Penerimaan per metode':'Penerimaan per kasir',headers:m.headers,rows,moneyColumns:m.moneyColumns,right:[1],widths:[149,80,119,87,122,117,81]}]};
  }
  return {...base,landscape:m.headers.length>5,sections:[{name:view==='profit'?'Pendapatan dan biaya':'Rincian',headers:m.headers,rows,moneyColumns:m.moneyColumns,
    totals:view==='profit'?rows.flatMap((r,i)=>/^laba|^penjualan bersih/i.test(r[0])?[i]:[]):[]}]};
}
function layout(o,summary){
  const {view}=o;
  if(view==='commission-report'){
    const m=commissionReportModel(o.report,o);
    if(m.dateFrom!==o.range.start||m.dateUntil!==o.range.end)throw new TypeError('Periode komisi berubah. Muat ulang laporan.');
    const l=commissionLayout(m);
    if(summary){
      l.sections=l.sections.slice(0,1);
      l.landscape=false;
      l.sections[0].widths=[133,64,54,81,...(m.hasHistorical?[76]:[]),75,79];
      l.notes=l.notes.filter(s=>!s.startsWith('Koreksi refund mengurangi komisi.'));
    }
    return {...m,...l,title:summary?'Rekap komisi karyawan':'Komisi karyawan',filterLabel:m.filters.search?'Pencarian “'+m.filters.search+'”':'Semua karyawan'};
  }
  if(view==='staff-performance'){
    const m=staffPerformanceExportModel(o);
    return {...m,...staff(m,summary,o.model),title:summary?'Rekap kinerja staf':'Kinerja staf pelaksana'};
  }
  if(view==='shift-report'){
    const m=shiftReportExportModel(o);
    if(m.range.start!==o.range.start||m.range.end!==o.range.end)throw new TypeError('Periode laporan berubah.');
    return {...m,...shifts(m,summary,o.model),title:summary?'Rekap tutup kasir':m.title};
  }
  if(view==='tax-report'){
    const m=taxReportExportModel(o);
    const metrics=[['Catatan pajak',num(m.rows.length)],['Pajak awal',money(m.totals.tax)],['Koreksi refund',money(m.totals.refundTax)],['Pajak bersih',money(m.totals.net)]];
    return {...m,title:'Pajak penjualan',metrics,landscape:true,sections:[table('Rincian per struk',
      ['No. struk','Tanggal','Nama pajak','Tarif (%)','Harga','Dasar pajak','Pajak awal','Koreksi','Bersih'],
      m.rows.map(r=>[r[0],r[2],r[3]==='Nama pajak belum tersimpan'?'Belum tersimpan':r[3],...r.slice(4)]),[123,74,93,56,108,94,79,77,81],[5,6,7,8],{right:[3]})]};
  }
  if(view==='attendance-report'||view==='saved-orders'){
    const m=extraReportModel(o);
    m.landscape=view==='saved-orders';
    m.filterLabel=join([m.filterLabel,m.notes[1]]);
    m.notes=m.notes.slice(2);
    if(view==='attendance-report')m.sections[0].widths=[172,104,74,92,90];
    else{
      m.sections[0].widths=[36,119,72,85,97,102,81,83,94];
      m.sections[1].widths=[36,114,118,54,78,79,88,94,100];
    }
    return m;
  }
  return standard(o,summary);
}
export function reportLayout(o,summary=false){
  const m=layout(o,summary);
  const period=o.view==='saved-orders'?
    [o.filters?.dateFrom?date(o.filters.dateFrom):'Awal catatan',o.filters?.dateUntil?date(o.filters.dateUntil):'Sekarang'].join(' – '):formatRange(o.range);
  return {...m,period,filterLabel:m.filterLabel?.startsWith(period+' · ')?m.filterLabel.slice(period.length+3):m.filterLabel};
}
