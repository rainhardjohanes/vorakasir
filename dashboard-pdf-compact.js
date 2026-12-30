// Render checked report models in the browser. Keep notes with their rows and repeat
// context across page breaks. The sales report already has its own receipt layout.
import { PDFDocument, PageSizes, rgb } from '/dashboard-vendor-pdf.js';
import { makeText } from '/dashboard-sales-text.js';
import { reportLayout } from '/dashboard-pdf-layouts.js';

const green=rgb(.028,.313,.236),ink=rgb(.074,.17,.15),muted=rgb(.263,.36,.33);
const shade=rgb(.956,.974,.965),mint=rgb(.904,.953,.927),line=rgb(.79,.87,.84),white=rgb(1,1,1);
const number=new Intl.NumberFormat('id-ID',{maximumFractionDigits:20});
const tick=()=>new Promise(done=>setTimeout(done,0));
const clean=t=>String(t??'').replace(/\s+/g,' ').trim();
function text(v){
  if(v==null)return '—';
  if(typeof v==='number'){
    if(!Number.isFinite(v))throw new TypeError('Nilai laporan tidak valid.');
    return number.format(v===0?0:v);
  }
  if(typeof v==='boolean')return v?'Ya':'Tidak';
  if(typeof v!=='string')throw new TypeError('Nilai sel tidak valid.');
  return v;
}

export async function createCompactPdf(options,{valid=()=>true,progress=()=>{},summary=false}={}){
  const check=()=>{if(!valid())throw new DOMException('Sesi laporan berubah.','AbortError')};
  check();
  const model=reportLayout(options,summary);
  if(model.receipts){
    const {createDetailPdf}=await import('/dashboard-sales-detail.js');
    return createDetailPdf(model.receipts,{valid,progress});
  }
  return renderCompact(model,{check,progress});
}

export async function renderCompact(model,{check=()=>{},progress=()=>{}}={}){
  check();
  const doc=await PDFDocument.create();
  const {regular,bold,measure,split,put}=await makeText(doc);
  const [short,long]=PageSizes.A4;
  const [W,H]=model.landscape?[long,short]:[short,long];
  const left=28,right=W-left,width=right-left,bottom=H-42;
  const title=model.title,period=clean(model.period);
  const outlet=clean(model.outletName)||'Outlet';
  doc.setTitle(title);doc.setAuthor('VORA Kasir');doc.setCreator('VORA Kasir');
  let page,y=0,bodyTop=0;
  const write=(...a)=>put(page,...a);
  function rect(x,top,w,h,color){page.drawRectangle({x,y:H-top-h,width:w,height:h,color})}
  const fit=(s,max,size,f=regular)=>Math.min(size,size*max/Math.max(measure(s,size,f),1));
  const longOutlet=measure(outlet,11,bold)>width-30-measure(period,10,bold);
  const notes=new Set();
  if(longOutlet)notes.add('Outlet  ·  '+outlet);
  const scope=clean(model.filterLabel).replace(/^seluruh periode$/,'Seluruh periode');
  const longScope=measure(scope,9)>width-5;
  if(longScope)notes.add('Filter  ·  '+scope);
  for(const note of model.notes||[]){
    if(!clean(note))continue;
    if(clean(note)==='Seluruh catatan periode ini disertakan; pencarian dan halaman tabel tidak membatasi ekspor.')continue;
    if(clean(note).startsWith('Data hanya mencakup catatan tersinkron.'))notes.add('Data tersinkron mengikuti tanggal usaha pada struk.');
    else if(clean(note).startsWith('— berarti data belum'))notes.add('Tanda — menunjukkan data yang tidak tersedia atau tidak berlaku.');
    else notes.add(clean(note));
  }
  const hasMoney=model.sections.some(s=>s.moneyColumns?.some(Boolean)||s.moneyRows?.length);
  const metrics=model.metrics||[];
  let freeSpace;
  async function begin(){
    if(page&&y<bottom-25&&(!freeSpace||freeSpace.y>y))freeSpace={page,y};
    check();page=doc.addPage([W,H]);
    const n=doc.getPageCount(),first=n===1;
    progress(n);
    if(n%4===0){await tick();check()}
    rect(left,20,4,14,green);
    await write(longOutlet?'VORA Kasir':outlet,left+11,20,11,bold,green);
    await write(period,right,21,10,bold,muted,true);
    const size=first?19:13.5;
    await write(title,left,first?37:36,fit(title,width-120,size,bold),bold,ink);
    if(hasMoney)await write('Dalam rupiah',right,first?46:40,9,regular,muted,true);
    y=first?62:56;
    if(first&&scope){
      await write(longScope?'Filter terpilih tercantum di catatan laporan.':scope,left,y,9,regular,muted);
      y+=15;
    }
    if(first&&metrics.length){
      y+=2;
      const step=width/metrics.length;
      rect(left,y,width,41,mint);
      for(const [i,[key,v]] of metrics.entries()){
        const x=left+step*i+10,value=text(v);
        if(i)rect(x-10,y+8,.65,25,line);
        const fs=fit(value,step-20,14,bold);
        await write(key,x,y+5,fit(key,step-20,9),regular,muted);
        await write(value,x,y+31-fs,fs,bold,green);
      }
      y+=49;
    }
    bodyTop=y;
  }
  async function section(s){
    const {headers,rows,details=[],moneyColumns=[],totals=[]}=s;
    if(!Array.isArray(rows)||rows.length>50000)throw new TypeError('Rincian melebihi 50.000 baris.');
    if(!headers?.length||rows.some(r=>!Array.isArray(r)||r.length>headers.length)
      ||(s.widths&&s.widths.length!==headers.length)||(details.length&&details.length!==rows.length))
      throw new TypeError('Kolom laporan tidak sesuai.');
    const numbers=new Set(s.right||[]);
    const totalSet=new Set(totals);
    const cols=headers.map((h,i)=>{
      const monetary=moneyColumns[i]||i===1&&s.moneyRows?.length;
      const weight=s.widths?.[i]||(headers.length===2&&i===0?2.35:monetary?1.25:/catatan|kategori|pelanggan|keterangan|produk|struk|nama|periode|metode|kelompok/i.test(h)?1.55:1);
      if(!Number.isFinite(weight)||weight<=0)throw new TypeError('Kolom laporan tidak valid.');
      const align=!!monetary||numbers.has(i);
      return {weight,align};
    });
    const totalWeight=cols.reduce((sum,c)=>sum+c.weight,0);
    const size=headers.length>=9?8.5:headers.length>=6?8.9:9.3;
    const lead=size+2.35;
    let cursor=left;
    for(const [i,c] of cols.entries()){
      c.w=width*c.weight/totalWeight;
      c.x=c.align?cursor+c.w-5:cursor+5;
      c.head=split(headers[i],c.w-10,8.25,bold);
      cursor+=c.w;
    }
    const headH=8+Math.max(...cols.map(c=>c.head.length))*10;
    let name=clean(s.name||'Rincian');
    if(measure(name,10,bold)>width-80){
      const code='Bagian '+(model.sections.indexOf(s)+1);
      notes.add(code+'  ·  '+name);name=code+'  ·  Lihat catatan laporan';
    }
    const drawHead=async(continuation=false)=>{
      const label=name+(continuation?'  (lanjutan)':'');
      await write(label,left,y,10,bold,green);
      y+=16;
      if(!rows.length)return;
      rect(left,y,width,headH,green);
      for(const c of cols){
        const top=y+(headH-c.head.length*10)/2;
        for(const [i,t] of c.head.entries())await write(t,c.x,top+i*10,8.25,bold,white,c.align);
      }
      y+=headH;
    };
    function renderLines(r,index){
      const strong=totalSet.has(index),font=strong?bold:regular;
      const lines=[];
      let note=details[index];
      for(const [i,c] of cols.entries()){
        let label=text(r[i]);
        if(s.inlineSku&&i===0&&/^SKU [^\n]+$/.test(note)&&!note.includes('   ·   ')){
          const combined=label+'  ·  '+note;
          if(measure(combined,size,font)<=c.w-10){label=combined;note=''}
        }
        const fs=c.align&&typeof r[i]==='number'?Math.max(7.8,fit(label,c.w-10,size,font)):size;
        const data=split(label,c.w-10,fs,font);
        for(const [j,t] of data.entries()){
          (lines[j]??=[]).push({t,x:c.x,fs,font,align:c.align,color:strong?green:ink});
        }
      }
      if(note)for(const t of split(note,width-20,8.2))lines.push([{t,x:left+10,fs:8.2,font:regular,color:muted}]);
      return {lines,strong,h:lines.length*lead+4.5};
    }
    const firstRow=rows.length?renderLines(rows[0],0):null;
    const required=16+(firstRow?headH+Math.min(64,firstRow.h):20);
    if(y+required>bottom&&y>bodyTop)await begin();
    await drawHead();
    if(!rows.length){
      await write('Tidak ada catatan yang sesuai dengan filter ini.',left,y,9,regular,muted);
      y+=21;return;
    }
    let next=firstRow;
    for(let i=0;i<rows.length;i++){
      if(i%100===0){check();if(i)await tick();check()}
      const {strong,lines,h}=next;
      next=i+1<rows.length?renderLines(rows[i+1],i+1):null;
      const keep=h+(next?.strong?next.h:0);
      const capacity=bottom-56-16-headH;
      if(y+keep>bottom&&keep<=capacity&&y>bodyTop+16+headH){
        await begin();await drawHead(true);
      }
      let pos=0;
      while(pos<lines.length){
        if(bottom-y<lead+4.5){
          await begin();await drawHead(true);
          if(pos){
            await write('Baris '+number.format(i+1)+'  ·  lanjutan',left+5,y+1,8.3,bold,green);
            y+=14;
          }
        }
        const take=Math.min(lines.length-pos,Math.floor((bottom-y-4.5)/lead));
        if(take<1)throw new TypeError('Kolom laporan terlalu panjang.');
        const h=take*lead+4.5;
        if(strong||i%2)rect(left,y,width,h,strong?mint:shade);
        for(let j=0;j<take;j++)for(const item of lines[pos+j]){
          await write(item.t,item.x,y+2+j*lead,item.fs,item.font,item.color,item.align);
        }
        pos+=take;y+=h;
      }
    }
    rect(left,y-.2,width,.45,line);
    y+=10;
  }
  if(!model.sections?.length)throw new TypeError('Kolom laporan belum tersedia.');
  await begin();
  for(const s of model.sections){check();await section(s)}
  if(notes.size){
    // Avoid a separate sheet for a few short notes. Fill spare space after a
    // finished section when the last page is completely occupied.
    let entries=[...notes].flatMap(n=>split(n,width,8.3));
    if(y+14+11*entries.length>bottom&&entries.length<=16){
      const compact=split([...notes].join('   •   '),width,8.3);
      if(compact.length<entries.length)entries=compact;
      if(y+14+11*entries.length>bottom&&freeSpace&&freeSpace.y+14+11*entries.length<=bottom){
        page=freeSpace.page;y=freeSpace.y;
      }
    }
    let pos=0;
    while(pos<entries.length){
      if(bottom-y<14+11*Math.min(3,entries.length-pos))await begin();
      await write(pos?'Catatan laporan  (lanjutan)':'Catatan laporan',left,y,9,bold,green);
      y+=14;
      while(pos<entries.length&&y+11<=bottom){
        await write(entries[pos++],left,y,8.3,regular,muted);
        y+=11;
      }
    }
  }
  const pages=doc.getPages();
  const footer=['VORA Kasir',model.generatedLabel,model.timeZone,'Kolom lengkap tersedia di Excel'].filter(Boolean).join('  ·  ');
  for(const [i,p] of pages.entries()){
    check();page=p;
    rect(left,H-34,width,.6,line);
    await write(footer,left,H-28,fit(footer,width-80,8.2),regular,muted);
    await write((i+1)+' / '+pages.length,right,H-28,9,bold,green,true);
  }
  check();
  const bytes=await doc.save({objectsPerTick:32});
  check();return bytes;
}
