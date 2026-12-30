// Locally create an A4 document from the same checked, full export models as the XLSX files.
import { PDFDocument, StandardFonts, PageSizes, rgb } from '/dashboard-vendor-pdf.js';
const green=rgb(.025,.31,.24), ink=rgb(.09,.19,.17), muted=rgb(.29,.39,.36);
const pale=rgb(.945,.975,.96), rule=rgb(.82,.88,.85), white=rgb(1,1,1);
const number=new Intl.NumberFormat('id-ID',{maximumFractionDigits:20});
const currency=new Intl.NumberFormat('id-ID',{maximumFractionDigits:6});
const printable=value=>String(value??'—').normalize('NFC').replace(/\r\n?/g,'\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,' ');
function display(value,money){
  if(typeof value==='number'){
    if(!Number.isFinite(value))throw new TypeError('Nilai laporan tidak valid.');
    return money?'Rp '+currency.format(value):number.format(value);
  }
  if(typeof value==='boolean')return value?'Ya':'Tidak';
  return printable(value);
}
export async function createPdf(model,{valid=()=>true,progress=()=>{}}={}){
  const check=()=>{if(!valid())throw new DOMException('Sesi laporan berubah.','AbortError')};
  check();
  const doc=await PDFDocument.create();
  doc.setTitle(model.title);doc.setAuthor('VORA Kasir');doc.setCreator('VORA Kasir');
  const regular=await doc.embedFont(StandardFonts.Helvetica), bold=await doc.embedFont(StandardFonts.HelveticaBold);
  const charset=new Set(regular.getCharacterSet());
  const canEncode=s=>!/[^\x20-\x7e]/.test(s)||Array.from(s).every(c=>charset.has(c.codePointAt(0)));
  // Keep searchable PDF text. Use the device's glyphs for individual lines outside WinAnsi.
  let context;
  const ctx=(size,isBold)=>{
    context??=document.createElement('canvas').getContext('2d');
    context.font=(isBold?'700 ':'400 ')+(size*3)+'px Arial, sans-serif';
    return context;
  };
  const measure=(s,size,font)=>canEncode(s)?font.widthOfTextAtSize(s,size):ctx(size,font===bold).measureText(s).width/3;
  const split=(s,width,size,font=regular)=>{
    const lines=[];
    for(const para of printable(s).split('\n')){
      let line='';
      for(const word of para.split(/\s+/)){
        if(!word)continue;
        const attempt=line?line+' '+word:word;
        if(measure(attempt,size,font)<=width){line=attempt;continue}
        if(line){lines.push(line);line=''}
        if(measure(word,size,font)<=width){line=word;continue}
        for(const ch of word){
          if(line&&measure(line+ch,size,font)>width){lines.push(line);line=''}
          line+=ch;
        }
      }
      lines.push(line);
    }
    return lines;
  };
  const pad=32;
  let page,W,H,y;
  const box=(x,top,width,height,color)=>page.drawRectangle({x,y:H-top-height,width,height,color});
  const put=async(text,x,top,size=10,font=regular,color=ink,alignRight=false)=>{
    if(!text)return;
    const w=measure(text,size,font);
    if(alignRight)x-=w;
    if(canEncode(text)){page.drawText(text,{x,y:H-top-size,font,size,color});return}
    const c=ctx(size,font===bold),canvas=c.canvas;
    canvas.width=Math.ceil(w*3)+4;canvas.height=Math.ceil(size*4.3);
    ctx(size,font===bold);
    c.fillStyle='rgb('+[color.red,color.green,color.blue].map(k=>Math.round(k*255)).join(',')+')';
    c.fillText(text,1,3*size);
    const png=await doc.embedPng(canvas.toDataURL('image/png'));
    page.drawImage(png,{x,y:H-top-canvas.height/3,width:canvas.width/3,height:canvas.height/3});
  };
  const room=()=>H-44-y;
  let landscape=false,heading='';
  async function newPage(){
    check();
    page=doc.addPage(landscape?[PageSizes.A4[1],PageSizes.A4[0]]:PageSizes.A4);
    W=page.getWidth();H=page.getHeight();
    box(pad,25,4,17,green);
    await put('VORA  /  KASIR',pad+12,26,11,bold,green);
    await put(model.period||'',W-pad,27,9,bold,muted,true);
    box(pad,50,W-2*pad,.7,rule);
    y=61;
    await put(model.title,pad,y,doc.getPageCount()===1?18:13,bold);
    y+=doc.getPageCount()===1?28:20;
    for(const s of split(model.outletName||'Outlet',W-2*pad,10,bold)){
      await put(s,pad,y,10,bold,green);y+=14;
    }
    if(doc.getPageCount()===1){
      for(const s of [model.filterLabel,model.generatedLabel&&['Dibuat',model.generatedLabel,model.timeZone].filter(Boolean).join(' ')].filter(Boolean)){
        for(const line of split(s,W-2*pad,9)){
          if(room()<18)await newPage();
          await put(line,pad,y,9,regular,muted);y+=13;
        }
      }
    }
    y+=8;
    if(heading){await put(heading,pad,y,10,bold,green);y+=19}
    if(doc.getPageCount()%10===0){progress(doc.getPageCount());await new Promise(resolve=>setTimeout(resolve,0));check()}
  }
  async function paragraph(s){
    for(const line of split(s,W-2*pad,9)){
      if(room()<15)await newPage();
      await put(line,pad,y,9,regular,muted); y+=13;
    }
    y+=4;
  }
  const sections=model.sections;
  if(!sections?.length)throw new TypeError('Isi laporan belum tersedia.');
  const wide=sections.some(s=>s.headers.length>5);
  landscape=wide;
  await newPage();
  for(const [index,section] of sections.entries()){
    check();
    const {headers,rows,moneyColumns=[]}=section;
    if(!Array.isArray(rows)||rows.length>50000)throw new TypeError('Rincian melebihi 50.000 baris. Pilih periode lebih pendek.');
    if(!headers?.length||rows.some(r=>r.length>headers.length))throw new TypeError('Kolom laporan tidak sesuai.');
    const cards=headers.length>9;
    heading=section.name||'Rincian';
    if(room()<92||(index>0&&cards&&rows.length&&room()<177))await newPage();
    else {await put(heading,pad,y,10,bold,green);y+=19}
    const count=cards?3:headers.length, area=W-2*pad;
    const weights=cards?[1,1,1]:headers.map((h,i)=>headers.length===2&&i===0?1.75:moneyColumns[i]?1.24:/catatan|produk|metode|keterangan|komponen|no\.|nama|tanggal|struk|kelompok|periode/i.test(h)?1.32:1);
    const widths=weights.map(w=>area*w/weights.reduce((a,b)=>a+b,0));
    const fontSize=cards||count>=7?8.5:9.5;
    const lh=fontSize+3;
    const columns=widths.map((_,i)=>pad+widths.slice(0,i).reduce((a,b)=>a+b,0));
    const labels=headers.map((h,i)=>split(h,widths[i%count]-14,8.4,bold));
    const headHeight=cards?0:Math.max(...labels.map(l=>l.length))*11+12;
    async function tableHead(){
      if(cards)return;
      box(pad,y,area,headHeight,green);
      for(const [i,lines] of labels.entries())for(const [j,line] of lines.entries())
        await put(line,columns[i]+6,y+5+j*11,8.4,bold,white);
      y+=headHeight;
    }
    if(!rows.length){await paragraph('Tidak ada catatan yang sesuai filter.');y+=7;continue}
    if(room()<headHeight+25)await newPage();
    await tableHead();
    for(const [rowIndex,row] of rows.entries()){
      if(rowIndex%100===0){check();if(rowIndex)await new Promise(resolve=>setTimeout(resolve,0))}
      if(!row.length){y+=7;continue}
      const fields=row.map((v,i)=>({i,value:display(v,moneyColumns[i]||(i===1&&section.moneyRows?.includes(rowIndex))),numeric:typeof v==='number'}));
      const visible=cards?fields.filter(f=>f.value!==''&&f.value!=='—'):fields;
      if(cards&&!visible.length)visible.push(fields[0]);
      const groups=[];
      for(let k=0;k<visible.length;k+=count){
        const cells=visible.slice(k,k+count).map(({value,i,numeric},pos)=>{
          const lines=cards?split(headers[i],widths[pos]-14,8.4,bold).map(text=>({text,key:true})):[];
          for(const text of split(value,widths[pos]-14,fontSize))lines.push({text,key:false});
          return {pos,lines,right:numeric&&!cards};
        });
        const n=Math.max(...cells.map(c=>c.lines.length));
        groups.push({cells,n});
      }
      const full=groups.reduce((sum,g)=>sum+g.n*lh+10,0)+(cards?24:0);
      if(room()<Math.min(full,H-183-headHeight)){await newPage();await tableHead()}
      const marker=async(more=false)=>{
        box(pad,y,area,18,pale);
        await put(heading+'   /   '+number.format(rowIndex+1)+(more?'   (lanjutan)':''),pad+6,y+3,8.5,bold,green);
        y+=19;
      };
      if(cards)await marker();
      for(const {cells,n} of groups){
        let from=0;
        while(from<n){
          if(room()<lh+10){await newPage();if(cards)await marker(true);else await tableHead()}
          const take=Math.min(n-from,Math.floor((room()-10)/lh));
          if(take<1)throw new TypeError('Ukuran halaman PDF tidak mencukupi.');
          const height=take*lh+10;
          if(!cards&&rowIndex%2===0)box(pad,y,area,height,pale);
          for(const {pos,lines,right} of cells)for(const [j,l] of lines.slice(from,from+take).entries()){
            await put(l.text,columns[pos]+(right?widths[pos]-6:6),y+4+j*lh,l.key?8.4:fontSize,l.key?bold:regular,l.key?muted:ink,right);
          }
          from+=take;y+=height;box(pad,y-.4,area,.4,rule);
        }
      }
      if(cards)y+=5;
    }
    y+=12;
    for(const note of section.notes||[])await paragraph(note);
  }
  heading='Catatan laporan';
  const notes=[...new Set(model.notes||[])].filter(Boolean);
  if(notes.length){
    if(room()<58)await newPage();else{await put(heading,pad,y,10,bold,green);y+=19}
    for(const note of notes)await paragraph(note);
  }
  const pages=doc.getPages();
  for(const [i,p] of pages.entries()){
    check();page=p;
    box(pad,H-33,W-2*pad,.6,rule);
    await put('VORA Kasir',pad,H-27,8.5,bold,green);
    await put('Halaman '+(i+1)+' / '+pages.length,W-pad,H-27,8.5,regular,muted,true);
  }
  check();
  return doc.save({objectsPerTick:32});
}
