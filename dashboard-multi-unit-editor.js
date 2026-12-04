import { unitEditorAllowed,unitEditorContext,prepareUnitDraft,unitStockLabel,unitBaseDisplayPrice,unitEditorRows,hierarchyPreviewRows,removeUnitTier,unitConversionChanges } from './dashboard-multi-unit-model.js';
import { normalizeUnitRegistry } from './dashboard-lib-inventoryV2.js';
const h=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=value=>'Rp '+Number(value).toLocaleString('id-ID');
const decimal=value=>String(value??'').replace(/\.0+$/,'').replace(/(\.\d*?)0+$/,'$1');
const id=()=>`U-${crypto.randomUUID()}`;
export { unitEditorAllowed,unitStockLabel,unitBaseDisplayPrice,unitEditorRows,hierarchyPreviewRows };
export function unitAction(data,product){return data?.inventorySetup?.dashboard_unit_live===true && !data.preparedUnitProducts?.includes(product.id) && unitEditorAllowed(data,data?.outletId,product.id)?`<button class="ops-edit mu-open" type="button" data-ops="product-units" data-id="${h(product.id)}" aria-label="Satuan dan harga ${h(product.name)}">Satuan & harga</button>`:'';}
export function unitEditorShell(){return '<div class="mu-editor" data-unit-editor></div>';}
/** Injected adapter must commit registry/conversion/metadata atomically. No Supabase/imported client in this module. */
export function mountUnitEditor(host,{data,product,adapter,initialRows,isCurrent=()=>true,onSaved=()=>{},onCancel=()=>{}}){
  host.classList.add('mu-editor');
  const context=unitEditorContext(data,product),controller=new AbortController();let units=context.units,rows=[],busy=false,error='',draftSequence=0;
  let operation={id:id(),signature:null};
  let review = null;
  if(initialRows)prepareUnitDraft(context,initialRows);
  rows=initialRows?structuredClone(initialRows):unitEditorRows(context);
  const base=context.item.base_unit_id,baseUnit=units.find(u=>u.id===base),currencyGroup=(index,group)=>{
    const found=rows[index].group_prices.find(row=>row.price_group_id===group.id);
    return `<label><span>${h(group.name)}</span><input type="number" min="0" step="1" inputmode="numeric" data-mu-group="${h(group.id)}" data-index="${index}" value="${h(found?.price??'')}" placeholder="Ikuti harga normal satuan"></label>`;
  };
  const render=()=>{
    if(controller.signal.aborted)return;
    if (review) {
      const list = review.changes.map(({ unit_id, before, after }) => {
        const unit = units.find(row => row.id === unit_id);
        const current = `1 ${h(unit.code)} = ${h(decimal(before))} ${h(baseUnit.code)}`;
        const updated = after === null ? 'Dihapus dari pilihan penjualan' : `1 ${h(unit.code)} = ${h(decimal(after))} ${h(baseUnit.code)}`;
        return `<li><span>${current}</span> → <strong>${updated}</strong></li>`;
      }).join('');
      host.innerHTML = `<form data-mu-form data-mu-review><h2 tabindex="-1">Periksa perubahan satuan</h2>
        <p>${h(product.name)}</p><ul>${list}</ul>
        <p>Konversi ini menentukan stok yang terpakai pada penjualan berikutnya setelah kasir menyinkronkan katalog.</p>
        <div class="mu-footer"><button type="button" data-mu-action="edit-review">Kembali mengedit</button>
        <button type="submit" class="mu-primary">Simpan perubahan satuan</button></div></form>`;
      host.querySelector('h2').focus();
      return;
    }
    rows=hierarchyPreviewRows(rows,units);
    const balance=data.inventorySetup.balances?.find(b=>b.product_id===product.id)?.qty??String(product.stock||0);
    host.innerHTML=`<form data-mu-form novalidate><div class="mu-title"><div><span class="mu-eyebrow">SATU PRODUK · SATU SALDO STOK</span><h2>${h(product.name)}</h2><p>Maksimal 5 tingkat, termasuk satuan dasar. Isi setiap kemasan berdasarkan tingkat sebelumnya; harga setiap tingkat diatur sendiri.</p></div><span class="mu-test-label">Premium</span></div><div class="mu-summary"><div><span>Satuan dasar</span><strong>${h(baseUnit.name)} (${h(baseUnit.code)})</strong><small>Tidak diubah untuk produk yang sudah tersimpan.</small></div><div><span>Saldo saat ini</span><strong>${h(unitStockLabel(data,product)||'—')}</strong><small>${h(unitStockLabel(data,product,{mode:'mixed'})||'')}</small></div></div>
      <section class="mu-chain" aria-label="Urutan tingkat satuan"><span class="mu-chain-title">ALUR SATUAN</span><ol>${rows.map((row,index)=>{const unit=units.find(u=>u.id===row.unit_id),name=unit?.code==='pcs'?'pcs':unit?.name||'Pilih satuan';return `<li><span>${h(name)}</span>${index<rows.length-1?'<i aria-hidden="true">→</i>':''}</li>`;}).join('')}</ol><span class="mu-chain-count">${rows.length}/5 tingkat</span></section>
      <div class="mu-unit-list">${rows.map((row,index)=>{
        const isBase=row.unit_id===base,previousUnit=index?units.find(u=>u.id===rows[index-1].unit_id):baseUnit,currentUnit=units.find(u=>u.id===row.unit_id);
        return `<section class="mu-row" data-mu-row="${index}"><header><h3>Satuan ${index+1}${isBase?' · dasar':''}</h3>${isBase?'<span class="mu-lock">Tetap</span>':`<button type="button" class="mu-remove" data-mu-action="remove" data-index="${index}" aria-label="Hapus satuan ${index+1}">Hapus satuan</button>`}</header><div class="mu-grid"><label><span>Satuan penjualan</span><select data-mu-field="unit_id" data-index="${index}" ${isBase?'disabled':''}><option value="" disabled ${!row.unit_id?'selected':''}>Pilih satuan…</option>${units.filter(u=>u.is_active&&!rows.some((other,j)=>j!==index&&other.unit_id===u.id)).map(u=>`<option value="${h(u.id)}" ${u.id===row.unit_id?'selected':''}>${h(u.name)} · ${h(u.code)}</option>`).join('')}</select></label><label><span>${isBase?'Satuan dasar tetap':`1 ${h(currentUnit?.code||'satuan')} = berapa ${h(previousUnit?.code||'satuan sebelumnya')}?`}</span><input data-mu-field="quantity_in_previous" data-index="${index}" inputmode="decimal" value="${h(decimal(row.quantity_in_previous))}" ${isBase?'readonly':''}><small data-mu-conversion="${index}">${row.conversion?`1 ${h(currentUnit?.code||'satuan')} = setara ${h(decimal(row.conversion))} ${h(baseUnit.code)}`:'Isi rasio tingkat sebelumnya dengan benar.'}</small></label><label><span>Harga jual normal (Rp)</span><input data-mu-field="price" data-index="${index}" inputmode="numeric" value="${h(row.price)}"><small>${isBase?'Harga normal untuk satuan dasar produk.':'Diisi sendiri; tidak harus kelipatan harga dasar.'}</small></label><label><span>SKU / barcode satuan</span><input data-mu-field="sku" data-index="${index}" value="${h(row.sku||'')}" maxlength="80" ${isBase?'readonly':''}><small>${isBase?'SKU dasar tersimpan dipertahankan.':'Opsional; harus unik dalam outlet.'}</small></label><label><span>Jumlah minimum</span><input data-mu-field="min_qty" data-index="${index}" inputmode="decimal" value="${h(decimal(row.min_qty))}"></label><label><span>Kelipatan jumlah</span><input data-mu-field="step_qty" data-index="${index}" inputmode="decimal" value="${h(decimal(row.step_qty))}"></label></div>${context.priceGroups.length?`<details class="mu-group-prices"><summary>Harga grup pelanggan (${context.priceGroups.length})</summary><p>Jika kosong, pakai harga normal pada satuan yang sama.</p><div class="mu-grid">${context.priceGroups.filter(g=>g.is_active!==false).map(g=>currencyGroup(index,g)).join('')}</div></details>`:''}</section>`;
      }).join('')}</div><div class="mu-add"><button type="button" data-mu-action="add" ${rows.length>=5?'disabled':''}>+ Tambah tingkat satuan</button><small class="mu-limit">${rows.length}/5 tingkat · satuan dasar termasuk batas ini.</small><details class="mu-custom"><summary>Buat satuan sendiri</summary><div class="mu-grid"><label><span>Nama satuan</span><input name="custom_name" maxlength="80" placeholder="Contoh: Tray"></label><label><span>Kode singkat</span><input name="custom_code" maxlength="20" placeholder="Contoh: tray"></label><label><span>Angka desimal</span><select name="custom_precision">${[0,1,2,3,4,5,6].map(n=>`<option value="${n}">${n}</option>`).join('')}</select><small>Pcs / kemasan biasanya 0.</small></label></div><button type="button" data-mu-action="custom" ${rows.length>=5?'disabled':''}>Tambahkan tingkat dengan satuan ini</button></details></div><p class="mu-policy">Perubahan rasio suatu tingkat menghitung ulang tingkat berikutnya. Harga setiap tingkat tidak ikut berubah otomatis. Perubahan berlaku untuk transaksi baru setelah tersimpan dan disinkronkan. Pesanan tersimpan, transaksi offline, harga, dan konversi pada struk lama tetap memakai catatan aslinya. Stok minus tetap diperbolehkan.</p><p class="mu-error" role="alert" data-mu-error ${error?'':'hidden'}>${h(error)}</p><div class="mu-footer"><span data-mu-status role="status">${busy?'Menyimpan draf…':''}</span><button type="button" data-mu-action="cancel">Batal</button><button type="submit" class="mu-primary">Simpan satuan & harga</button></div></form>`;
    if(busy)host.querySelectorAll('button,input,select').forEach(el=>el.disabled=true);
  };
  const showError=e=>{error=e?.message||'Belum tersimpan. Periksa kembali isian satuan.';let box=host.querySelector('[data-mu-error]');box.hidden=false;box.textContent=error;if(Number.isInteger(e?.row)){host.querySelector(`[data-mu-row="${e.row}"] input`)?.focus();host.querySelector(`[data-mu-row="${e.row}"]`)?.scrollIntoView({block:'nearest'});}};
  const syncInput=event=>{
    const input=event.target,index=Number(input.dataset.index);if(!rows[index])return;
    if(input.dataset.muField==='unit_id'&&rows[index].unit_id!==input.value){rows[index]={unit_id:input.value,quantity_in_previous:'',conversion:null,price:'',sku:'',min_qty:'1',step_qty:'1',group_prices:[]};draftSequence++;render();return;}
    if(input.dataset.muField){rows[index][input.dataset.muField]=input.value;draftSequence++;if(input.dataset.muField==='quantity_in_previous'){rows=hierarchyPreviewRows(rows,units);rows.forEach((row,i)=>{const unit=units.find(u=>u.id===row.unit_id),label=host.querySelector(`[data-mu-conversion="${i}"]`);if(label)label.textContent=row.conversion?`1 ${unit?.code||'satuan'} = setara ${decimal(row.conversion)} ${baseUnit.code}`:'Isi rasio tingkat sebelumnya dengan benar.';});}}
    if(input.dataset.muGroup){let group=rows[index].group_prices.find(g=>g.price_group_id===input.dataset.muGroup);if(!group){group={price_group_id:input.dataset.muGroup,price:''};rows[index].group_prices.push(group);}group.price=input.value;draftSequence++;}
  };
  host.addEventListener('input',syncInput,{signal:controller.signal});
  host.addEventListener('change',syncInput,{signal:controller.signal});
  host.addEventListener('click',event=>{
    const action=event.target.closest('[data-mu-action]');if(!action||busy)return;
    try{
      if(action.dataset.muAction==='cancel'){onCancel();return;}
      if (action.dataset.muAction === 'edit-review') {
        review = null;
        render();
        host.querySelector('button[type="submit"]').focus();
        return;
      }
      if (action.dataset.muAction === 'remove') {
        rows = removeUnitTier(rows, Number(action.dataset.index), units);
        draftSequence++;
        error = '';
        render();
      }
      if(action.dataset.muAction==='add'){
        if(rows.length>=5)throw new Error('Maksimal 5 tingkat satuan, termasuk satuan dasar.');
        const unit=units.find(u=>u.is_active&&!rows.some(row=>row.unit_id===u.id));if(!unit)throw new Error('Semua satuan sudah dipakai. Buat satuan sendiri terlebih dahulu.');
        rows.push({unit_id:'',quantity_in_previous:'',conversion:null,price:'',sku:'',min_qty:'1',step_qty:'1',group_prices:[]});draftSequence++;error='';render();
      }
      if(action.dataset.muAction==='custom'){
        if(rows.length>=5)throw new Error('Maksimal 5 tingkat satuan, termasuk satuan dasar.');
        const form=host.querySelector('form'),fields=new FormData(form),name=String(fields.get('custom_name')||'').trim(),code=String(fields.get('custom_code')||'').trim();
        if(!name||!code)throw new Error('Satuan baru: isi nama dan kode singkat.');
        if(units.some(u=>u.code.toLowerCase()===code.toLowerCase()))throw new Error('Satuan baru: kode sudah dipakai.');
        const unit={id:crypto.randomUUID(),name,code,precision:Number(fields.get('custom_precision')),is_active:true};
        // Validate without dropping any existing unsaved row.
        normalizeUnitRegistry([...units,unit]);units=[...units,unit];rows.push({unit_id:unit.id,quantity_in_previous:'',conversion:null,price:'',sku:'',min_qty:'1',step_qty:'1',group_prices:[]});draftSequence++;error='';render();
      }
    }catch(e){showError(e);}
  },{signal:controller.signal});
  host.addEventListener('submit',async event=>{
    event.preventDefault();if(busy||!isCurrent())return;
    try{
      const draft=prepareUnitDraft(context,rows,{units});
      if(adapter?.atomicUnitCatalog!==true||typeof adapter.commit!=='function')throw new Error('Muat ulang halaman produk untuk memeriksa akses pengaturan satuan.');
      const signature = JSON.stringify(draft);
      const changes = unitConversionChanges(context, draft);
      if (changes.length && review?.signature !== signature) {
        review = { signature, changes };
        render();
        return;
      }
      review = null;
      if (operation.signature !== signature) operation = { id: id(), signature };
      const sequence=draftSequence;busy=true;error='';render();
      const result=await adapter.commit({...draft,operation_id:operation.id});
      if(!isCurrent()||controller.signal.aborted)return;
      if(result?.outlet_id!==context.outletId||result?.product_id!==product.id||result?.operation_id!==operation.id||!Number.isSafeInteger(result?.config_version)||result.config_version<context.configVersion||!Number.isSafeInteger(result?.catalog_version)||result.catalog_version<=(context.catalog.catalog_version||0)||!Number.isSafeInteger(result?.inventory_item_version)||result.inventory_item_version<context.item.version)throw new Error('Bukti penyimpanan belum sesuai. Muat ulang sebelum melanjutkan.');
      if(sequence!==draftSequence)throw new Error('Draf berubah selama penyimpanan. Muat ulang data tersimpan.');
      host.querySelector('[data-mu-status]').textContent='Satuan produk tersimpan.';await onSaved(result);
    }catch(e){if(isCurrent()&&!controller.signal.aborted){busy=false;review=null;render();showError(e);}}
    finally{busy=false;if(!controller.signal.aborted)host.querySelectorAll('button,input,select').forEach(el=>el.disabled=false);host.querySelectorAll('[data-mu-field="unit_id"]').forEach(el=>{if(el.value===base)el.disabled=true;});if(rows.length>=5)host.querySelectorAll('[data-mu-action="add"],[data-mu-action="custom"]').forEach(el=>el.setAttribute('disabled',''));}
  },{signal:controller.signal});
  render();return ()=>{controller.abort();host.replaceChildren();};
}
