import { reportWorkbookModel } from '/dashboard-report-workbook.js?v=export1';
import { shiftReportExportModel } from '/dashboard-shift-report-model.js';
import { commissionReportModel, commissionSummaryRows, commissionDetailRows } from '/dashboard-commission-report-model.js';
import { taxReportExportModel } from '/dashboard-tax-report-model.js';
import { staffPerformanceExportModel } from '/dashboard-staff-performance.js';
import { extraReportModel } from '/dashboard-extra-reports.js';
import { formatRange } from '/dashboard-date-range.js';

// A4 sections repeat the identifier on wide tables, instead of shrinking 39 columns to one page.
function columns(section,name,indexes){
  return {name,headers:indexes.map(i=>section.headers[i]),moneyColumns:indexes.map(i=>section.moneyColumns?.[i]),
    rows:section.rows.map(row=>row.length ? indexes.map(i=>row[i]) : [])};
}
const filled=value=>value!==undefined && value!==null && value!=='' && value!=='—';
function grouped(section,keys,groups){
  const parts=[];
  for(const [name,fields] of groups){
    const meaningful=fields.filter(i=>section.rows.some(row=>filled(row[i])));
    if(meaningful.length){
      const rows=section.rows.filter(row=>meaningful.some(i=>filled(row[i])));
      parts.push(columns({...section,rows},name,[...keys,...meaningful]));
    }
  }
  return parts;
}
// Split long grids only if every field is accounted for. Keep the full model on schema changes.
function splitGrid(s,groups){
  if(!s.rows.length||!groups)return [s];
  const indexes=new Set(groups.flatMap(([,fields])=>fields));
  if(indexes.size!==s.headers.length||s.headers.some((_,i)=>!indexes.has(i)))return [s];
  return groups.map(([name,fields])=>columns(s,name,fields));
}
const shiftGrids={
  sales:[['Invoice per shift',[0,1,2,3,4,5,6,7]],['Rekonsiliasi invoice',[0,2,8,9,10,17,18]],
    ['Komponen tagihan',[0,2,11,12,13,14,15,16]]],
  items:[['Produk per struk',[0,1,2,3,4,5,6,7,8]],['Rincian layanan',[0,2,3,9,10,11]]],
  cash:[['Arus kas',[0,1,2,3,4,5,6,7,9]],['Referensi arus kas',[0,10,8,11,12]]],
  refunds:[['Refund',[0,1,2,3,4,5,6,7,8]],['Referensi refund',[0,3,9,10]]]
};
function standard(options) {
  const m=reportWorkbookModel(options);
  const sections=[];
  const sales=['sales','overview','reports'].includes(options.view);
  if(sales && m.headers[16]==='Penerimaan bersih' && m.headers.length===22 && m.rows.length){
    sections.push(columns(m,'Penerimaan per struk',[0,1,2,4,6,7,14,15,16]));
    sections.push(columns(m,'Rincian tagihan',[0,8,9,10,11,12,13,14]));
    const detailed=new Set(m.itemDetails?.rows.map(r=>r[0]));
    const receipts={...m,rows:m.rows.map(row=>detailed.has(row[0]) ? row.map((v,i)=>i===19?'':v) : row)};
    sections.push(...grouped(receipts,[0],[['Pesanan dan layanan',[3,5,17,18,19,20,21]]]));
  } else if(options.view==='product-report' && m.headers.length===15 && m.rows.length){
    sections.push(columns(m,'Penjualan dan laba produk',[0,1,2,3,9,10,11,12]));
    sections.push(columns(m,'Satuan dan margin',[0,4,5,6,7,8,13,14]));
  } else sections.push({name:'Rincian laporan',headers:m.headers,rows:m.rows,moneyColumns:m.moneyColumns});
  const items=m.itemDetails;
  if(items?.rows.length && items.headers.length===39){
    sections.push(columns(items,'Rincian item',[0,11,13,16,17,18,19,20,21]));
    sections.push(...grouped(items,[0,11],[
      ['Produk dan layanan',[12,14,15,22,23,24]],['Pelanggan dan pesanan',sales?[6,7,8,9,10]:[5,6,7,8,9,10]],
      ['Harga khusus',[25,26,27,28,29,30]],['Pembayaran order',[31,32,33,34,35]],
      ...sales?[]:[['Jenis pesanan dan platform',[36,37,38]]]
    ]));
  } else if(items)sections.push({...items,name:'Rincian item',notes:[]});
  const totals=m.notes.find(n=>n.includes('struk · Total struk'));
  return {...m,filterLabel:[m.scopeLabel,totals].filter(Boolean).join(' · '),sections,
    notes:[...m.notes.filter(n=>n!==totals),...(items?.notes||[])]};
}
function scopedModel(options){
  const {view,report,range}=options;
  if(view==='shift-report'){
    const m=shiftReportExportModel(options);
    return {...m,sections:m.sections.flatMap(s=>splitGrid(s,shiftGrids[s.key]))};
  }
  if(view==='attendance-report'||view==='saved-orders')return extraReportModel(options);
  if(view==='tax-report'){
    const m=taxReportExportModel(options);
    return {...m,title:'Laporan pajak penjualan',sections:[
      {name:'Ringkasan pajak',headers:['Pajak awal','Koreksi refund','Pajak bersih'],moneyColumns:[true,true,true],rows:[[m.totals.tax,m.totals.refundTax,m.totals.net]]},
      columns(m,'Pajak per transaksi',[0,2,3,4,5,6,7,8,9])]};
  }
  if(view==='staff-performance'){
    const m=staffPerformanceExportModel(options);
    return {...m,title:'Kinerja staf pelaksana',sections:[{...m.summary,name:'Kinerja staf'},
      ...splitGrid({...m.details,name:'Rincian layanan dan komisi'},[
        ['Penjualan item per staf',[0,3,5,6,7,11,13,14,15]],['Produk dan layanan',[0,3,6,8,9,10,12,16]],
        ['Informasi staf dan transaksi',[0,1,2,3,4,6,17]],['Komisi staf',[0,3,6,18,19,20,21,22]],
        ['Referensi komisi dan refund',[0,3,6,23,24]]
      ])]};
  }
  if(view==='commission-report'){
    const m=commissionReportModel(report,options);
    if(m.dateFrom!==range.start||m.dateUntil!==range.end)throw new TypeError('Periode komisi berubah. Muat ulang laporan.');
    const [headers,...rows]=commissionSummaryRows(m),[detail,...lines]=commissionDetailRows(m);
    return {...m,title:'Komisi karyawan',filterLabel:m.filters.search||'Semua karyawan',sections:[
      {name:'Ringkasan komisi',headers,rows:[...rows,[m.totalLabel,'','','',m.totals.net]],moneyColumns:[false,false,false,false,true]},
      {name:'Rincian komisi',headers:detail,rows:lines,moneyColumns:detail.map((_,i)=>[20,21,22,23].includes(i))}],
      notes:[m.countNote,...m.warnings,'Catatan komisi tidak membuktikan pembayaran gaji.']};
  }
  return standard(options);
}
export function pdfModel(options){
  const model=scopedModel(options);
  return {...model,period:options.view==='saved-orders'?'Pesanan terbuka':formatRange(options.range)};
}
