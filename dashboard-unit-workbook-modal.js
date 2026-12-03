import { createUnitWorkbook, numberText, previewUnitWorkbook, unitWorkbookParts } from './dashboard-unit-workbook.js';

const html = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = n => 'Rp '+Number(n).toLocaleString('id-ID');
const pageSize=15;
function resultView(result,page) {
  const {mode,records,issues}=result, last=Math.max(0,Math.ceil(records.length/pageSize)-1);
  const summary= mode==='majoo' ? '<p>'+html(result.source)+' · Produk yang lolos per tingkat: '+result.depth.map((n,i)=>'Tingkat '+(i+1)+' ('+n+')').join(' · ')+'</p><p>'+result.independentPrices+' harga jual kemasan dan '+result.independentCosts+' harga beli kemasan berbeda dari kelipatan nilai dasar. Harga beli per kemasan perlu direkonsiliasi sebelum migrasi.</p>' : '';
  const problems=issues.length ? '<details><summary>'+issues.length+' baris perlu diperiksa</summary><ul>'+issues.slice(0,50).map(i=>'<li>Baris '+i.line+' · '+html(i.message)+'</li>').join('')+'</ul>'+(issues.length>50?'<p>Menampilkan 50 masalah pertama. Periksa kembali setelah memperbaiki file.</p>':'')+'</details>' : '';
  const list=records.slice(page*pageSize,(page+1)*pageSize).map((r,i)=>{
    const rows=r.tiers.map(t=>'<li>'+html(t.code)+' · '+html(numberText(t.factor))+' '+html(r.tiers[0].code)+' · '+html(money(t.price))+'</li>').join('');
    const open=mode==='ubah' && !issues.length?'<button type="button" class="ops-text-button" data-unit-open="'+(page*pageSize+i)+'">Tinjau di editor</button>':'';
    return '<tr><td>Baris '+r.line+'<br><strong>'+html(r.name)+'</strong></td><td><ul>'+rows+'</ul></td><td>'+open+'</td></tr>';
  }).join('');
  const pager=last?'<div class="ops-import-template"><button type="button" class="ops-text-button" data-unit-page="'+(page-1)+'" '+(page===0?'disabled':'')+'>Sebelumnya</button><span>Halaman '+(page+1)+' dari '+(last+1)+'</span><button type="button" class="ops-text-button" data-unit-page="'+(page+1)+'" '+(page===last?'disabled':'')+'>Berikutnya</button></div>':'';
  return '<p><strong>'+records.length+' produk lolos pemeriksaan data satuan.</strong> '+issues.length+' baris perlu diperbaiki.</p>'+summary+problems+(records.length?'<div class="ops-table-wrap"><table class="ops-table"><thead><tr><th>Produk</th><th>Jumlah dasar dan harga jual</th><th></th></tr></thead><tbody>'+list+'</tbody></table></div>':'')+pager;
}
export function openUnitWorkbookModal({data, modal, signal, current, close, download, openProduct}) {
  const parts = unitWorkbookParts(data);
  const partSelect = parts.length > 1
    ? '<label>Bagian katalog <select data-unit-part>'+parts.map(part =>
      '<option value="'+part.number+'">Bagian '+part.number+' dari '+parts.length+' · Produk '+part.first+'–'+part.last+'</option>'
    ).join('')+'</select></label>'
    : '';
  const panel=modal({title:'Excel multi satuan',description:'Periksa konversi dan harga jual hingga lima tingkat.',
    content:'<div class="ops-import-template"><button type="button" class="ops-text-button" data-unit-template="tambah">Template rencana produk baru</button>'+partSelect+
      '<button type="button" class="ops-text-button" data-unit-template="ubah"'+(parts.length?'':' disabled')+'>'+(parts.length>1?'Unduh bagian terpilih':'Template satuan produk outlet')+'</button></div>'+
      '<p>Template VORA untuk produk outlet dapat ditinjau dan disimpan satu produk per tindakan melalui editor satuan. File tambah dan file Majoo digunakan untuk pratinjau migrasi.</p>'+
      '<label class="btn btn-primary ops-file-button">Periksa file Excel<input type="file" accept=".xlsx" data-unit-file></label><div role="status" aria-live="polite" data-unit-result></div>',
    footer:'<button type="button" class="btn btn-secondary" data-unit-close>Tutup</button>'});
  const abort=signal(), active=()=>current()&&panel.isConnected&&!abort.aborted;
  const out=panel.querySelector('[data-unit-result]');let sequence=0,result=null;
  panel.addEventListener('change',async event=>{
    const file=event.target.closest('[data-unit-file]')?.files?.[0]; if(!file)return;
    const seq=++sequence;result=null;out.textContent='Memeriksa file di perangkat…';
    try{
      if(file.size>5*1024*1024||!file.name.toLowerCase().endsWith('.xlsx'))throw new Error('Pilih file .xlsx maksimal 5 MB.');
      const inspected=await previewUnitWorkbook(data,await file.arrayBuffer());
      if(!active()||seq!==sequence)return;
      result=inspected;out.innerHTML=resultView(result,0);
    }catch(e){if(active()&&seq===sequence)out.textContent=e.message;}
  },{signal:abort});
  panel.addEventListener('click',async event=>{
    const el=event.target.closest('button');if(!el||!active())return;
    if(el.hasAttribute('data-unit-close')){close();return;}
    if(el.hasAttribute('data-unit-page')&&result){const page=Number(el.dataset.unitPage);if(Number.isInteger(page)&&page>=0&&page*pageSize<result.records.length)out.innerHTML=resultView(result,page);return;}
    if(el.hasAttribute('data-unit-open')&&result?.mode==='ubah'&&!result.issues.length){
      const record=result.records[Number(el.dataset.unitOpen)];
      if(record)openProduct(record.id,record.rows);return;
    }
    if(!el.dataset.unitTemplate)return;
    el.disabled=true;
    try{const mode=el.dataset.unitTemplate, numbered=mode==='ubah'&&parts.length>1;
      const part=numbered?Number(panel.querySelector('[data-unit-part]').value):1;
      const bytes=await createUnitWorkbook(data,mode,part);
      const suffix=numbered?'-bagian-'+part+'-dari-'+parts.length:'';
      if(active())download(bytes,'vora-satuan-'+mode+suffix+'.xlsx',panel,abort,active);
    }catch(e){if(active())out.textContent=e.message;}finally{el.disabled=false;}
  },{signal:abort});
}
