/** Pilot owner editor model. Inventory item.purchase_units is the sole factor authority. */
import { normalizeUnitRegistry, normalizeItemConversions, normalizeInventoryDecimal, parseInventoryDecimal, convertInventoryQuantity, parseQuantity, divideInventoryDecimals } from './dashboard-lib-inventoryV2.js';
import { normalizeMultiUnitCatalog, multiUnitEnabled, formatUnitStock, resolveUnitPrice, validateStandardUnitConversions, buildUnitHierarchy } from './dashboard-multi-unit-core.js';
const clone = value => JSON.parse(JSON.stringify(value));
export function unitEditorAllowed(data, outletId, productId) {
  const setup=data?.inventorySetup;
  return !!outletId && data?.outletId===outletId && setup?.outlet_id===outletId && (multiUnitEnabled(setup) || setup.dashboard_unit_editable === true) &&
    Array.isArray(setup.items) && setup.items.some(item=>item.product_id===productId && item.is_sellable===true);
}
export function unitEditorContext(data, product, {readOnlyIndex=false}={}) {
  if (!unitEditorAllowed(data, data?.outletId, product?.id) || product.outlet_id!==data.outletId) throw new Error('Multi satuan belum tersedia untuk produk dan outlet ini. Produk lama tetap memakai satuan semula.');
  const setup=data.inventorySetup,item=setup.items.find(row=>row.product_id===product.id);
  const units=normalizeUnitRegistry(setup.units),catalog=(data.multiUnitCatalogs||[]).find(row=>row.product_id===product.id) || {
    version:1,product_id:product.id,inventory_item_version:item.version,
    options:[{unit_id:item.base_unit_id,price:Number(product.price),sku:product.sku||'',min_qty:'1.000000',step_qty:'1.000000',group_prices:(data.unitBaseGroupPrices||[]).filter(row=>row.product_id===product.id).map(row=>({price_group_id:row.price_group_id,price:Number(row.price)}))}]
  };
  return {product:clone(product),item:clone(item),units:clone(units),catalog:clone(catalog),priceGroups:clone(data.priceGroups||[]),
    allCatalogs:readOnlyIndex?(data.multiUnitCatalogs||[]):clone(data.multiUnitCatalogs||[]),allProducts:readOnlyIndex?(data.products||[]):clone(data.products||[]),configVersion:setup.config_version,outletId:data.outletId};
}
function errorAt(index, field, message) { const error=new Error(`Satuan baris ${index+1} · ${field}: ${message}`);error.field=field;error.row=index;throw error; }
/** Persist factor and price together through an injected atomic owner command, never direct table writes. */
export function prepareUnitDraft(context, rows, {units=context.units}={}) {
  const registry=normalizeUnitRegistry(units),allowed=new Map(registry.map(unit=>[unit.id,unit]));
  if(!Array.isArray(rows)||!rows.length||rows.length>5)throw new Error('Gunakan maksimal 5 tingkat satuan, termasuk satuan dasar.');
  let hierarchy=null;
  if(rows.some(row=>Object.hasOwn(row,'quantity_in_previous'))){const levels=[];rows.forEach((row,index)=>{try{levels.push({unit_id:row.unit_id,quantity_in_previous:index===0?'1':parseQuantity(String(row.quantity_in_previous||''),{positive:true})});hierarchy=buildUnitHierarchy(levels,registry);}catch(e){errorAt(index,'Isi per tingkat sebelumnya',e.message);}});}
  if(hierarchy&&hierarchy.base_unit_id!==context.item.base_unit_id)throw new Error('Tingkat pertama wajib satuan dasar tersimpan.');
  if(hierarchy)rows=rows.map(row=>({...row,conversion:hierarchy.purchase_units.find(f=>f.unit_id===row.unit_id).conversion}));
  const seen=new Set(),skus=new Set();
  const previous=context.item;
  const purchase_units=[],options=[];
  rows.forEach((row,index)=>{
    if(!allowed.has(row.unit_id)||!allowed.get(row.unit_id).is_active)errorAt(index,'Satuan','pilih satuan aktif.');
    if(seen.has(row.unit_id))errorAt(index,'Satuan','satuan sudah dipakai pada baris lain.');seen.add(row.unit_id);
    let conversion,min,step;
    try{conversion=parseQuantity(String(row.conversion),{positive:true});}catch(e){errorAt(index,'Konversi',e.message);}
    if(row.unit_id===previous.base_unit_id&&conversion!=='1.000000')errorAt(index,'Konversi','satuan dasar wajib bernilai 1.');
    try{validateStandardUnitConversions({...previous,purchase_units:[{unit_id:previous.base_unit_id,conversion:'1.000000'},...(row.unit_id===previous.base_unit_id?[]:[{unit_id:row.unit_id,conversion}])]},registry);}catch(e){errorAt(index,'Konversi',e.message);}
    if(!/^\d+$/.test(String(row.price).trim())||!Number.isSafeInteger(Number(row.price))||String(row.price).trim()===''||Number(row.price)<0||Number(row.price)>1000000000000)errorAt(index,'Harga jual','isi Rupiah bulat, minimal 0.');
    try{min=parseQuantity(String(row.min_qty),{positive:true});step=parseQuantity(String(row.step_qty),{positive:true});}catch(e){errorAt(index,'Jumlah minimum / kelipatan',e.message);}
    if(parseInventoryDecimal(min)%parseInventoryDecimal(step)!==0n)errorAt(index,'Jumlah minimum','harus sesuai kelipatan jumlah.');
    const sku=String(row.sku||'').trim();
    if(row.unit_id===previous.base_unit_id&&sku!==String(context.product.sku||'').trim())errorAt(index,'SKU / barcode','SKU satuan dasar tersimpan tidak diubah pada editor ini.');
    if(sku.length>80||/[\u0000-\u001f\u007f]/.test(sku))errorAt(index,'SKU / barcode','maksimal 80 karakter tanpa karakter kontrol.');
    const key=sku.toLocaleLowerCase('en-US');
    if(sku&&skus.has(key))errorAt(index,'SKU / barcode','kode sama dipakai lebih dari satu satuan.');if(sku)skus.add(key);
    const otherSku=(context.allProducts||[]).some(p=>p.id!==context.product.id&&String(p.sku||'').trim().toLowerCase()===key)||
      (context.allCatalogs||[]).some(c=>c.product_id!==context.product.id&&c.options?.some(o=>String(o.sku||'').trim().toLowerCase()===key));
    if(sku&&otherSku)errorAt(index,'SKU / barcode','kode sudah dipakai produk lain di outlet ini.');
    const groups=new Set(); const group_prices=(row.group_prices||[]).filter(g=>g.price!==''&&g.price!=null).map(g=>{
      if(!(context.priceGroups||[]).some(known=>known.id===g.price_group_id&&known.is_active!==false)||groups.has(g.price_group_id))errorAt(index,'Harga khusus','grup tidak aktif, tidak dikenal, atau berulang.');
      groups.add(g.price_group_id); if(!/^\d+$/.test(String(g.price).trim())||!Number.isSafeInteger(Number(g.price))||Number(g.price)<0||Number(g.price)>1000000000000)errorAt(index,'Harga khusus','isi Rupiah bulat, minimal 0.');
      return {price_group_id:g.price_group_id,price:Number(g.price)};
    });
    purchase_units.push({unit_id:row.unit_id,conversion});options.push({unit_id:row.unit_id,price:Number(row.price),sku,min_qty:min,step_qty:step,group_prices});
  });
  if(!seen.has(previous.base_unit_id))throw new Error('Satuan dasar tidak boleh dihapus.');
  const item={...clone(previous),purchase_units:clone(normalizeItemConversions({...previous,purchase_units:[...(previous.purchase_units||[]).filter(old=>!purchase_units.some(row=>row.unit_id===old.unit_id)),...purchase_units]},registry,previous))};
  options.forEach((row,index)=>{
    try{convertInventoryQuantity(row.min_qty,row.unit_id,item,registry);convertInventoryQuantity(row.step_qty,row.unit_id,item,registry);}catch(e){errorAt(index,'Jumlah minimum / kelipatan',e.message);}
    // Base stock has its own precision: 0.5 pcs cannot be created through a carton fraction.
    const base=allowed.get(item.base_unit_id),quantum=10n**BigInt(6-base.precision);
    for(const q of [row.min_qty,row.step_qty])if(parseInventoryDecimal(convertInventoryQuantity(q,row.unit_id,item,registry).base_qty)%quantum!==0n)errorAt(index,'Jumlah minimum / kelipatan','hasil konversi melampaui presisi satuan dasar.');
  });
  if(hierarchy)item.levels=hierarchy.levels.map(row=>({unit_id:row.unit_id,quantity_in_previous:row.quantity_in_previous}));
  const metadata={version:1,catalog_version:context.catalog.catalog_version||1,product_id:context.product.id,inventory_item_version:item.version,unit_order:rows.map(row=>row.unit_id),options};
  const catalog=normalizeMultiUnitCatalog(metadata,{product:context.product,item,units:registry,priceGroups:context.priceGroups});
  return {outlet_id:context.outletId,expected_config_version:context.configVersion,expected_item_version:context.item.version,
    units:clone(registry),item,catalog:clone(catalog)};
}
export function unitStockLabel(data,product,{mode='base',unitId}={}){
  if(!unitEditorAllowed(data,data?.outletId,product.id))return null;
  const item=data.inventorySetup.items.find(i=>i.product_id===product.id),balance=data.inventorySetup.balances?.find(b=>b.product_id===product.id);
  return formatUnitStock(balance?.qty??normalizeInventoryDecimal(String(product.stock??0)),item,data.inventorySetup.units,{mode,unitId,unitOrder:data.multiUnitCatalogs?.find(c=>c.product_id===product.id)?.unit_order});
}
export function previewUnitPrice(context,draft,{unitId,qty='1',priceGroupId=null}={}){
  return resolveUnitPrice({product:context.product,item:draft.item,units:draft.units,catalog:draft.catalog,unitId,priceGroupId,priceGroups:context.priceGroups,quantity:parseQuantity(qty,{positive:true})});
}

/** Catalog base price is authoritative for an activated pilot; legacy rows stay untouched. */
export function unitBaseDisplayPrice(data,product){
 if(!unitEditorAllowed(data,data?.outletId,product.id))return product.price;
 const item=data.inventorySetup.items.find(row=>row.product_id===product.id),option=data.multiUnitCatalogs?.find(row=>row.product_id===product.id)?.options?.find(row=>row.unit_id===item.base_unit_id);
 return Number.isSafeInteger(option?.price)&&option.price>=0?option.price:product.price;
}

/** UI chain ratios are a view over canonical product factors, never another stock balance. */
export function unitEditorRows(context){
 const factors=new Map(context.item.purchase_units.map(row=>[row.unit_id,row.conversion]));
 const order=context.catalog.unit_order||[context.item.base_unit_id,...context.catalog.options.filter(o=>o.unit_id!==context.item.base_unit_id).map(o=>o.unit_id)];
 return order.map((unit_id,index)=>{const option=context.catalog.options.find(o=>o.unit_id===unit_id);if(!option)throw new Error('Urutan satuan belum lengkap.');return {...JSON.parse(JSON.stringify(option)),sku:option.sku||'',conversion:factors.get(unit_id),quantity_in_previous:index===0?'1.000000':divideInventoryDecimals(factors.get(unit_id),factors.get(order[index-1]))};});
}
export function hierarchyPreviewRows(rows,units){
 return rows.map((row,index)=>{try{const hierarchy=buildUnitHierarchy(rows.slice(0,index+1).map((r,i)=>({unit_id:r.unit_id,quantity_in_previous:i===0?'1':parseQuantity(String(r.quantity_in_previous||''),{positive:true})})),units);return {...row,conversion:hierarchy.purchase_units.find(f=>f.unit_id===row.unit_id).conversion};}catch(error){return {...row,conversion:null,hierarchyError:error.message};}});
}


/** Reparent the next tier using the exact factor in the current draft. */
export function removeUnitTier(rows, index, units) {
  if (!Number.isInteger(index) || index < 1 || index >= rows.length) {
    throw new Error('Pilih tingkat kemasan yang akan dihapus. Satuan dasar wajib dipertahankan.');
  }
  const remaining = rows.filter((_, position) => position !== index);
  if (index === remaining.length) return remaining;

  const before = hierarchyPreviewRows(rows.slice(0, index + 2), units);
  const child = before[index + 1];
  if (!child.conversion) {
    throw new Error('Lengkapi konversi sampai tingkat setelah satuan ini, atau hapus tingkat paling akhir terlebih dahulu.');
  }
  const parent = before[index - 1];
  const ratio = divideInventoryDecimals(child.conversion, parent.conversion);
  remaining[index] = { ...remaining[index], quantity_in_previous: ratio };
  // Division rounds to six decimals. Accept the new ratio only if it reconstructs
  // the original stock quantity exactly and respects the new parent's precision.
  const rebased = hierarchyPreviewRows(remaining.slice(0, index + 1), units)[index];
  if (rebased.conversion !== child.conversion) {
    throw new Error('Tingkat ini masih diperlukan agar konversi kemasan berikutnya tetap tepat. Pertahankan tingkat ini atau ubah susunan kemasannya.');
  }
  return remaining;
}

export function unitConversionChanges(context, draft) {
  const oldFactors = new Map(context.item.purchase_units.map(row => [row.unit_id, row.conversion]));
  const newFactors = new Map(draft.item.purchase_units.map(row => [row.unit_id, row.conversion]));
  const sellingUnits = new Set(draft.catalog.unit_order);
  const changes = [];
  for (const { unit_id } of context.catalog.options) {
    const before = normalizeInventoryDecimal(oldFactors.get(unit_id));
    const after = sellingUnits.has(unit_id) ? newFactors.get(unit_id) : null;
    if (before !== after) changes.push({ unit_id, before, after });
  }
  return changes;
}
