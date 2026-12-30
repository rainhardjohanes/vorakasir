// One compact ledger in workbook order. Regulatory and technical fields remain in the XLSX.
import { PDFDocument, PageSizes, rgb } from '/dashboard-vendor-pdf.js';
import { makeText, amount, show, sum } from '/dashboard-sales-text.js';
import { validateRange } from '/dashboard-data.js';

const [W,H]=PageSizes.A4, pad=30, width=W-2*pad, bottom=H-57;
const green=rgb(.03,.32,.245), ink=rgb(.085,.18,.16), muted=rgb(.26,.36,.33);
const pale=rgb(.915,.961,.94), line=rgb(.79,.87,.83), white=rgb(1,1,1);
const dates=new Intl.DateTimeFormat('id-ID',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'});
const period=new Intl.DateTimeFormat('id-ID',{timeZone:'UTC',dateStyle:'long'});
const num=v=>show(amount(v));
const present=v=>v!=null&&v!=='—'&&String(v).trim()!=='';
const label=(key,v)=>present(v)?key+' '+v:'';
const join=values=>values.filter(Boolean).join('   ·   ');
const wait=()=>new Promise(done=>setTimeout(done,0));
const totalsOf=(rows,index)=>rows.reduce((total,r)=>sum(total,amount(r[index])),0n);

function attachItems(model) {
  const {saleIds,rows:items}=model.itemDetails;
  if(!saleIds||saleIds.length!==model.rows.length||new Set(saleIds).size!==saleIds.length)
    throw new TypeError('Kolom laporan tidak sesuai dengan transaksi.');
  const byId=new Map(saleIds.map((id,index)=>[id,{row:model.rows[index],items:[]}]));
  for(const item of items){
    const receipt=byId.get(item[1]);
    if(!receipt||item[0]!==receipt.row[0]||item[2]!==receipt.row[1])
      throw new TypeError('Kolom laporan tidak sesuai dengan rincian.');
    receipt.items.push(item);
  }
  return byId.values();
}

export async function createDetailPdf(model,{valid=()=>true,progress=()=>{}}={}){
  const check=()=>{if(!valid())throw new DOMException('Sesi laporan berubah.','AbortError')};
  check();
  const {start,end}=validateRange(model.range);
  if(model.view!=='sales'||model.headers[16]!=='Penerimaan bersih'||model.itemDetails?.headers?.[21]!=='Nilai item'||
    model.rows.some(r=>!r[1]||r[1]<start||r[1]>end))throw new TypeError('Kolom laporan atau periode tidak sesuai.');
  const receipts=attachItems(model);
  const doc=await PDFDocument.create();
  doc.setTitle('Detail penjualan per struk');doc.setAuthor('VORA Kasir');doc.setCreator('VORA Kasir');
  const {regular,bold,measure,split,put}=await makeText(doc);
  const periodName=period.formatRange(new Date(start),new Date(end)).replace(/\s+/g,' ');
  const outlet=String(model.outletName||'Outlet').replace(/\s+/g,' ').trim();
  const longName=measure(outlet,12,bold)>width-measure(periodName,10,bold)-30;
  const metrics=[
    ['Jumlah struk',num(model.rows.length),93],
    ['Total struk',show(totalsOf(model.rows,14),true),148],
    ['Refund',show(totalsOf(model.rows,15),true),131],
    ['Penerimaan bersih',show(totalsOf(model.rows,16),true),width-372],
  ];
  const receiptCols=[119,62,38,74,82,76,width-451];
  const productCols=[189,123,139,width-451];
  let page,y;
  const box=(x,top,w,h,color)=>page.drawRectangle({x,y:H-top-h,width:w,height:h,color});
  const write=(...args)=>put(page,...args);
  const fit=(s,w,size,font)=>Math.min(size,size*w/Math.max(1,measure(s,size,font)));
  function cells(values,cols,size,font=regular){
    const rows=[];
    let x=pad;
    for(const [i,w] of cols.entries()){
      const right=i===cols.length-1;
      const text=String(values[i]??'—');
      const lines=split(text,w-10,size,font);
      lines.forEach((s,n)=>(rows[n]??=[]).push({s,x:right?x+w-6:x+6,right}));
      x+=w;
    }
    return rows.map(cells=>({cells,size,font,h:size+3}));
  }
  async function draw(row,color){
    for(const cell of row.cells)await write(cell.s,cell.x,y,row.size,row.font,color,cell.right);
    y+=row.h;
  }
  async function begin(first=false){
    check();
    page=doc.addPage(PageSizes.A4);
    const count=doc.getPageCount();
    progress(count);
    box(pad,24,4,15,green);
    await write(longName?'VORA Kasir':outlet,pad+11,24,12,bold,green);
    await write(periodName,W-pad,26,10,bold,muted,true);
    await write('Detail penjualan per struk',pad,first?43:41,first?21:14,bold,ink);
    await write('Dalam rupiah',W-pad,first?54:45,9,regular,muted,true);
    y=first?72:63;
    if(first){
      let x=pad;
      box(pad,y,width,45,pale);
      for(const [key,value,w] of metrics){
        await write(key,x+10,y+6,9,regular,muted);
        const size=fit(value,w-19,15,bold);
        await write(value,x+10,y+33-size,size,bold,green);
        x+=w;
      }
      y+=53;
      const scope=join([longName?outlet:'',model.scopeLabel||'Seluruh periode']);
      for(const s of split(scope,width,9)){
        if(y>bottom-95)await begin();
        await write(s,pad,y,9,regular,muted);
        y+=13;
      }
      y+=5;
    }
    box(pad,y,width,33,green);
    y+=3;
    for(const r of cells(['Nomor struk','Tanggal','Jam','Kasir','Metode','Status','Bersih'],receiptCols,8.6,bold))await draw(r,white);
    y+=2;
    for(const r of cells(['    Produk / layanan','Jumlah × harga satuan','Staf pelaksana','Nilai item'],productCols,8.3))await draw(r,white);
    y+=8;
    if(count%5===0){await wait();check()}
  }
  const prose=(text,isBold=false)=>{
    if(!present(text))return [];
    const font=isBold?bold:regular,size=8.4;
    return split(text,width-23,size,font).map(s=>({cells:[{s,x:pad+16}],size,font,h:11.5,secondary:true}));
  };
  function linesFor({row:r,items}){
    const a=items[0];
    const body=[];
    function text(s,b=false){for(const row of prose(s,b))body.push(row)}
    const order=a?.[8];
    // Keep readable order references. Raw internal UUIDs remain in Excel.
    const internal=/^(?:ORD-)?[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(order);
    text(join([label('Pelanggan',r[3]),present(r[5])&&r[5]!=='Tanpa Jenis Order'?r[5]:'',
      label('Platform',r[20]),label('Driver / resi',r[21]),internal?'':label('Order',order),label('Pemesan',a?.[9])]));
    if(!a){
      text(label('Staf',r[17]));
      text(present(r[19])?r[19]:'Rincian item tidak tersedia.');
      text(label('Catatan',r[18]));
    }else{
      text(label('Catatan pesanan',a[10]));
      if(present(a[31])&&(a[31]!=='full'||present(a[35]))){
        const kind=({item:'Pisah per item',nominal:'Pisah nominal',full:'Pelunasan'})[a[31]]||a[31];
        text(join([kind,'Pokok '+num(a[33]),'Nilai pesanan '+num(a[34])]),true);
      }
    }
    for(const item of items){
      const adj=item[12]==='Penyesuaian pembayaran';
      const name=(adj?'Penyesuaian · ':'')+(item[13]||'—')+(present(item[15])?' ('+item[15]+')':'');
      const qty=num(item[17])+(present(item[16])?' '+item[16]:'');
      for(const row of cells(['    '+name,qty+' × '+num(item[20]),item[22]||'—',num(item[21])],productCols,8.6))body.push(row);
      const refund=item[18]!==0&&(present(item[18])||r[15]!==0)?'Qty refund '+num(item[18])+'  /  tersisa '+num(item[19]):'';
      text(join([refund,label('Ekstra',item[24]),label('Catatan',item[23])]));
      text(join([label('Kelompok harga',item[25]),present(item[30])?'Harga nego '+num(item[30])+' dari '+num(item[27]):'']));
    }
    const fields=['Diskon','Pajak','Layanan','Surcharge','MDR'].map((k,i)=>r[i+9]!==0?k+' '+num(r[i+9]):'');
    if(fields.some(Boolean)||r[8]!==r[14]||r[15]!==0){
      text(join(['Subtotal '+num(r[8]),...fields,r[15]!==0?'Total struk '+num(r[14]):'',r[15]!==0?'Refund '+num(r[15]):'']),true);
    }
    return body;
  }
  const height=list=>list.reduce((n,l)=>n+l.h,0);
  await begin(true);
  if(!model.rows.length)await write('Tidak ada transaksi yang sesuai dengan filter ini.',pad+6,y+12,10,regular,muted);
  let index=0;
  for(const receipt of receipts){
    if(++index%35===0){await wait();check()}
    const r=receipt.row;
    const header=cells([r[0],dates.format(new Date(r[1])),r[2],r[4],r[6],r[7],num(r[16])],receiptCols,8.6,bold);
    const body=linesFor(receipt);
    const h=height(header)+height(body)+12;
    // A fresh page has a 99pt heading. Start oversized receipts right away
    // unless even their first line would be orphaned on the current sheet.
    const minStart=Math.min(h,Math.min(height(header),55)+36);
    if(y+h>bottom&&(h<=bottom-100||bottom-y<minStart))await begin();
    // Keep a normal receipt intact. Repeat the reference only for overlong blocks.
    async function continuation(){
      await begin();
      const name=String(r[0]).replace(/\s+/g,' ');
      const ref=(measure(name,8.6,bold)<width-98?name:'Struk ke-'+num(index))+'  (lanjutan)';
      box(pad,y,width,17,pale);
      await write(ref,pad+6,y+3,8.6,bold,green);
      y+=19;
    }
    let pos=0;
    while(pos<header.length){
      if(y+header[pos].h+4>bottom)await continuation();
      let end=pos,chunk=4;
      while(end<header.length&&y+chunk+header[end].h<=bottom)chunk+=header[end++].h;
      box(pad,y,width,chunk,pale);
      y+=2;
      while(pos<end)await draw(header[pos++],green);
      y+=2;
    }
    y+=3;
    for(const row of body){
      if(y+row.h>bottom)await continuation();
      await draw(row,row.secondary?muted:ink);
    }
    y+=5;
  }
  const pages=doc.getPages();
  const source=['VORA Kasir','Data tersinkron',model.generatedLabel,model.timeZone].filter(Boolean).join('  ·  ');
  for(const [i,p] of pages.entries()){
    page=p;
    box(pad,H-51,width,.6,line);
    await write('Nilai item termasuk ekstra. Tanda — berarti data tidak tersedia. Kolom tambahan tersedia di Excel.',pad,H-46,8.2,regular,muted);
    await write(source,pad,H-33,fit(source,width-75,8.3,regular),regular,muted);
    await write((i+1)+' / '+pages.length,W-pad,H-33,9,bold,green,true);
  }
  check();
  const bytes=await doc.save();
  check();
  return bytes;
}
