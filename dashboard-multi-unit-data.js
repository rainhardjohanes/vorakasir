/** Owner editor for production outlets with an enabled server catalog. */
import {normalizeInventorySetup} from './dashboard-lib-inventoryV2.js';
import {multiUnitEnabled,normalizeMultiUnitCatalog,validateMultiUnitSkus} from './dashboard-multi-unit-core.js';
const clone=value=>JSON.parse(JSON.stringify(value));
const aborted=signal=>{if(signal?.aborted)throw new DOMException('Permintaan dibatalkan.','AbortError');};
function ownerScope(client,user,outlet){
 const uid=typeof user==='string'?user:user?.id;
 return typeof client?.rpc==='function'&&!!uid&&!!outlet?.id&&outlet.merchant_id===uid&&outlet.is_deleted===false;
}
function canLoadOutletUnits(client,user,outlet,features){
 return ownerScope(client,user,outlet) && features?.tier==='premium' && features.subscription_active===true;
}
async function rpc(client,name,args,signal){aborted(signal);const query=client.rpc(name,args),response=await(signal?query.abortSignal(signal):query);aborted(signal);if(response.error)throw response.error;return response.data;}
export function validateOwnerUnitSetup(raw,products,outletId,priceGroups=[]){
 if(raw?.outlet_id!==outletId)throw new Error('Konfigurasi satuan berasal dari outlet berbeda.');
 const enabled=multiUnitEnabled(raw);
 if(!enabled && raw?.dashboard_unit_editable!==true)return {};
 const setup={...normalizeInventorySetup(raw),multi_unit_version:raw.multi_unit_version,multi_unit_enabled:enabled,
   capability:{...raw.capability},dashboard_unit_editable:raw.dashboard_unit_editable===true,dashboard_unit_live:raw.dashboard_unit_live===true};
 if(!Array.isArray(raw.multi_unit_catalog))throw new Error('Katalog satuan belum lengkap.');
 const known=new Set(),preparedUnitProducts=[],catalogs=raw.multi_unit_catalog.map(({dashboard_unit_prepared,...catalog})=>{if(known.has(catalog?.product_id))throw new Error('Katalog satuan produk berulang.');known.add(catalog?.product_id);if(dashboard_unit_prepared===true)preparedUnitProducts.push(catalog.product_id);const product=products.find(row=>row.id===catalog.product_id&&row.outlet_id===outletId),item=setup.items.find(row=>row.product_id===catalog.product_id);if(!product||!item)throw new Error('Produk satuan belum lengkap. Muat ulang katalog.');return clone(normalizeMultiUnitCatalog(catalog,{product,item,units:setup.units,priceGroups}));});
 validateMultiUnitSkus(catalogs);return {inventorySetup:setup,multiUnitCatalogs:catalogs,preparedUnitProducts,priceGroups:clone(priceGroups)};
}
export async function loadMultiUnitOwnerData(client,user,outlet,products,signal,features){
 if(!ownerScope(client,user,outlet))return {};
 try{
  const setup=await rpc(client,'vora_dashboard_unit_setup',{p_outlet_id:outlet.id},signal);
  if(setup?.outlet_id!==outlet.id)throw new Error('Konfigurasi satuan berasal dari outlet berbeda.');
  if(setup.dashboard_unit_editable!==true || !canLoadOutletUnits(client,user,outlet,features)){
    if(!Array.isArray(setup.locked_product_ids) || setup.locked_product_ids.some(id=>typeof id!=='string'))throw new Error('Data penguncian satuan belum tersedia.');
    return {lockedUnitProductIds:setup.locked_product_ids};
  }
  const prices=await rpc(client,'vora_price_catalog',{p_outlet_id:outlet.id},signal);
  if(prices?.outlet_id!==outlet.id||!Array.isArray(prices.groups)||prices.groups.some(group=>group.outlet_id!==outlet.id))throw new Error('Grup harga satuan belum lengkap atau berasal dari outlet berbeda.');
  if(!Array.isArray(prices.prices)||prices.prices.some(row=>row.outlet_id!==outlet.id||!products.some(p=>p.id===row.product_id)||!prices.groups.some(g=>g.id===row.price_group_id)||!Number.isSafeInteger(Number(row.price))||Number(row.price)<0))throw new Error('Harga grup satuan dasar belum lengkap.');
  return {...validateOwnerUnitSetup(setup,products,outlet.id,prices.groups),unitBaseGroupPrices:clone(prices.prices)};
 }catch(error){if(error?.name==='AbortError')throw error;return {multiUnitLoadError:'Konfigurasi multi satuan belum dapat dimuat. Muat ulang halaman produk.'};}
}
const unitRecord=unit=>({id:unit.id,code:unit.code,name:unit.name,precision:unit.precision,is_active:unit.is_active!==false});
export function createOwnerUnitAdapter({client,user,outlet,data,signal}){
 if(!canLoadOutletUnits(client,user,outlet,data?.features)||data?.outletId!==outlet.id||data.inventorySetup?.outlet_id!==outlet.id||data.inventorySetup.dashboard_unit_live!==true||!multiUnitEnabled(data.inventorySetup))return null;
 const setup=clone(data.inventorySetup),catalogs=clone(data.multiUnitCatalogs||[]);
 return {atomicUnitCatalog:true,async commit(command){
  aborted(signal);
  if(!canLoadOutletUnits(client,user,outlet,data.features))throw new Error('Akses outlet berubah. Muat ulang.');
  if(command.outlet_id!==outlet.id||command.expected_config_version!==setup.config_version)throw new Error('Outlet atau konfigurasi satuan berubah. Muat ulang.');
  const product=data.products.find(row=>row.id===command.item.product_id&&row.outlet_id===outlet.id),original=setup.items.find(row=>row.product_id===command.item.product_id);
  if(!product||!original||original.version!==command.expected_item_version||command.item.base_unit_id!==original.base_unit_id)throw new Error('Versi atau satuan dasar produk berubah. Muat ulang.');
  const match=/^U-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(command.operation_id||'');if(!match)throw new Error('Identitas penyimpanan satuan tidak valid.');
  const catalog=normalizeMultiUnitCatalog(command.catalog,{product,item:command.item,units:command.units,priceGroups:data.priceGroups});
  const units=command.units.flatMap(unit=>{const previous=setup.units.find(row=>row.id===unit.id),record=unitRecord(unit);return previous&&JSON.stringify(unitRecord(previous))===JSON.stringify(record)?[]:[{record,expected_version:previous?.version||0}];});
  const expected=catalogs.find(row=>row.product_id===product.id)?.catalog_version||0;
  const request={version:1,product_id:product.id,expected_inventory_version:original.version,expected_catalog_version:expected,units,item:{base_unit_id:original.base_unit_id,purchase_units:command.item.purchase_units,...(command.item.levels?{levels:command.item.levels}:{})},catalog:{version:1,product_id:product.id,inventory_item_version:original.version,unit_order:catalog.unit_order,options:catalog.options}};
  const response=await rpc(client,'vora_multi_unit_product_save',{p_outlet_id:outlet.id,p_operation_id:match[1],p_request:request},signal);
  if(response?.atomic!==true||response.outlet_id!==outlet.id||response.operation_id!==match[1]||response.catalog?.product_id!==product.id||!Number.isSafeInteger(response.catalog?.catalog_version)||response.catalog.catalog_version<=expected)throw new Error('Bukti penyimpanan atomik belum sesuai. Muat ulang sebelum mencoba perubahan lain.');
  const baseOption=response.catalog.options?.find(row=>row.unit_id===original.base_unit_id),savedProduct=response.product;
  if(!baseOption||savedProduct?.id!==product.id||savedProduct.outlet_id!==outlet.id||String(savedProduct.unit??'')!==String(product.unit??'')||savedProduct.price==null||!Number.isSafeInteger(Number(savedProduct.price))||Number(savedProduct.price)!==baseOption.price)throw new Error('Harga dasar produk dan bukti katalog belum sesuai. Muat ulang sebelum melanjutkan.');
  const confirmedProducts=data.products.map(row=>row.id===product.id?{...row,...clone(savedProduct)}:row);
  const validated=validateOwnerUnitSetup(response.setup,confirmedProducts,outlet.id,data.priceGroups);
  if(!validated.inventorySetup||validated.inventorySetup.config_version<setup.config_version||!Number.isSafeInteger(response.inventory_item_version)||response.inventory_item_version<original.version||!validated.inventorySetup.items.some(row=>row.product_id===product.id&&row.version===response.inventory_item_version)||!validated.multiUnitCatalogs.some(row=>row.product_id===product.id&&row.catalog_version===response.catalog.catalog_version))throw new Error('Snapshot setelah penyimpanan belum sesuai. Muat ulang.');
  return {outlet_id:outlet.id,product_id:product.id,operation_id:command.operation_id,config_version:validated.inventorySetup.config_version,catalog_version:response.catalog.catalog_version,inventory_item_version:response.inventory_item_version,product:clone(savedProduct),...validated};
 }};
}
