// Searchable PDF text with a local canvas fallback for non-WinAnsi characters.
import { StandardFonts, rgb } from '/dashboard-vendor-pdf.js';
const ink=rgb(.09,.19,.17);
const printable=value=>String(value??'—').normalize('NFC').replace(/\r\n?/g,'\n').replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g,' ');
export async function makeText(doc){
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
  const measure=(s,size,font=regular)=>canEncode(s)?font.widthOfTextAtSize(s,size):ctx(size,font===bold).measureText(s).width/3;
  const split=(s,width,size,font=regular)=>{
    const lines=[];
    for(const para of printable(s).split('\n')){
      if(para.length<180&&measure(para,size,font)<=width){lines.push(para);continue}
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

  const put=async(page,text,x,top,size=10,font=regular,color=ink,alignRight=false)=>{
    const H=page.getHeight();
    if(text==null||text==='')return;
    text=printable(text);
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

  return {regular,bold,measure,split,put};
}

const number = new Intl.NumberFormat('id-ID');
// Add decimal values as printed by the workbook, without floating point drift.
// Unknown values must propagate to their group and period totals.
const decimal = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 20 });
export function amount(value) {
  if (!Number.isFinite(value)) return null;
  const [whole, fraction = ''] = decimal.format(value).split('.');
  return BigInt(whole + fraction.padEnd(20, '0'));
}
export function show(value, rupiah = false) {
  if (value === null) return '—';
  const digits = (value < 0n ? -value : value).toString().padStart(21, '0');
  const fraction = digits.slice(-20).replace(/0+$/, '');
  return (rupiah ? 'Rp ' : '') + (value < 0n ? '-' : '') +
    number.format(BigInt(digits.slice(0, -20))) + (fraction ? ',' + fraction : '');
}
export const sum = (a, b) => a === null || b === null ? null : a + b;
