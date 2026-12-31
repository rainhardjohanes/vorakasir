import {peekInventoryJournal,beginInventoryJournal,finishInventoryJournal,rejectInventoryJournal} from '/dashboard-inventory-journal.js';
import {inventorySignature} from '/dashboard-lib-inventoryV2.js';
import { onlineOrderUnitPrice, sameOnlineOrderPrices, validateOnlineOrderPlatforms, validateOnlineOrderPrices } from '/dashboard-online-order-pricing.js';
import { importValidationError } from '/dashboard-product-workbook.js';
import { prepareBrowserOutletLogo } from '/dashboard-logo-image.js';
import { negotiationConfig } from '/dashboard-lib-productNegotiation.js';
import { validateRegisterCloseSchedule } from '/dashboard-lib-registerCloseSchedule.js';
// Owner backoffice operations. RLS remains the authority; every request also carries outlet scope.
export const PRODUCT_FIELDS = 'id,outlet_id,name,sku,category,unit,price,buy_price,stock,track_stock,image_uri,icon,extras,is_favorite,negotiation_enabled,max_negotiation_percent,updated_at,deleted_at';
const EXTRA_GROUP_FIELDS = 'id,outlet_id,name,options';
const ONLINE_ORDER_PRODUCT_FIELDS = PRODUCT_FIELDS + ',online_order_prices';
export const STAFF_FIELDS = 'id,outlet_id,name,role,updated_at,deleted_at';
const SETTINGS_FIELDS = 'id,outlet_id,profile_data,tax_config,rounding_config,payment_methods,receipt_data';
const pendingCreations = new Map();
export const PAYMENT_TYPES = ['Bank Transfer', 'e-Wallet', 'QRIS', 'EDC / Kartu'];
export const RECEIPT_KEYS = ['showReceiptNumber','showOrderNumber','showCustomer','showServer','showProductStaff','showCashier','showPaymentMethod','showWifi','showLogo','autoPrintSavedOrder'];
const abort = signal => { if (signal?.aborted) throw new DOMException('Permintaan dibatalkan.', 'AbortError'); };
function scope(user, outlet) {
  const uid = typeof user === 'string' ? user : user?.id;
  if (!uid || !outlet?.id || outlet.merchant_id !== uid || outlet.is_deleted !== false) throw new Error('Outlet tidak tersedia untuk akun ini.');
  return uid;
}
async function result(query, signal) { abort(signal); const response = await (signal ? query.abortSignal(signal) : query); abort(signal); if (response.error) throw response.error; return response.data; }
function ownRow(row, outlet) { if (!row || row.outlet_id !== outlet.id) throw new Error('Data lintas outlet ditolak.'); return row; }
export async function verifyOwner(client,user,outlet,signal) {
  const uid=scope(user,outlet);
  const row=await result(client.from('outlets').select('id,merchant_id,is_deleted').eq('id',outlet.id).eq('merchant_id',uid).eq('is_deleted',false).single(),signal);
  if (row?.id !== outlet.id || row?.merchant_id !== uid || row?.is_deleted !== false) throw new Error('Akses outlet berubah. Muat ulang halaman.');
}
async function rows(client,table,fields,outlet,signal,key='id',limit=20000,softDelete=true) {
  const all=[];let cursor;const seen=new Set();
  for(;;){
    let q=client.from(table).select(fields).eq('outlet_id',outlet.id).order(key,{ascending:true}).limit(500);
    if(softDelete)q=q.is('deleted_at',null);
    if(cursor!==undefined)q=q.gt(key,cursor);
    const page=await result(q,signal);
    if(!Array.isArray(page))throw new Error('Respons data tidak valid.');
    if(!page.length)return all;
    for(const row of page){ownRow(row,outlet);if(row[key]==null||seen.has(row[key]))throw new Error('Data berubah saat dimuat. Muat ulang.');seen.add(row[key]);all.push(row);}
    if(all.length>limit)throw new Error('Katalog terlalu besar untuk dimuat sekaligus. Hubungi dukungan; data tidak dipotong.');
    cursor=page[page.length-1][key];
  }
}
async function settingsRow(client,outlet,signal){const row=await result(client.from('settings').select(SETTINGS_FIELDS).eq('outlet_id',outlet.id).maybeSingle(),signal);return row?ownRow(row,outlet):null;}
// This is an optional server-granted feature. A missing RPC/network failure must
// hide private pricing without blocking the ordinary catalog or settings pages.
export async function loadClientFeatures(client, signal) {
  abort(signal);
  try {
    const data = await result(client.rpc('vora_client_features'), signal);
    const valid = !!data && !Array.isArray(data) && typeof data === 'object';
    return { vpos: valid && data.vpos === true, special_pricing: valid && data.special_pricing === true };
  } catch (error) {
    abort(signal); if (error?.name === 'AbortError') throw error;
    return { vpos: false, special_pricing: false };
  }
}
export async function loadOutletFeatures(client, outlet, signal) {
  try {
    const data = await result(client.rpc('vora_outlet_entitlements', {p_outlet_id:outlet.id}), signal);
    if (!data || data.outlet_id !== outlet.id || !['starter','premium'].includes(data.tier) || !Number.isSafeInteger(data.version)) return {special_pricing:false,staff_commissions:false};
    // Missing or malformed commission fields cannot confirm either access or an upgrade.
    const active=data.subscription_active===true, pilot=data.pilot_enabled===true;
    const allowed=pilot&&active&&data.tier==='premium';
    const verified=typeof data.subscription_active==='boolean'&&typeof data.pilot_enabled==='boolean'&&
      data.version>=0&&data.features?.staff_commissions===allowed;
    return {subscription_active:active,special_pricing:data.features?.special_pricing===true,
      commission_verified:verified,staff_commissions:verified&&allowed,pilot_enabled:pilot,
      tier:data.tier,source:data.source,version:data.version};
  } catch (error) {
    abort(signal); if(error?.name==='AbortError')throw error;
    // Compatibility with the separately deployed private-pricing server only.
    // Permission/network failures never fall back to a broader feature grant.
    if(error?.code==='PGRST202')return {...await loadClientFeatures(client,signal),staff_commissions:false};
    return {special_pricing:false,staff_commissions:false};
  }
}
// A pilot may inspect historical rules/reports after its paid feature expires.
// This visibility flag is server-issued and remains bound to the selected owner/outlet.
export function hasCommissionPilot(data, outlet) {
  return !!outlet?.merchant_id && outlet.is_deleted===false && data?.outletId===outlet.id && data?.featureOwnerId===outlet.merchant_id && data?.features?.pilot_enabled===true;
}
export function hasStaffCommissions(data, outlet) {
  return !!outlet?.merchant_id && outlet.is_deleted===false && data?.outletId===outlet.id && data?.featureOwnerId===outlet.merchant_id && data?.features?.pilot_enabled===true && data?.features?.staff_commissions===true;
}
export function hasSpecialPricing(data, outlet) {
  return !!outlet?.merchant_id && outlet.is_deleted === false && data?.outletId === outlet.id &&
    data?.featureOwnerId === outlet.merchant_id && data?.features?.special_pricing === true;
}
function onlineOrderCatalogResponse(data, outlet) {
  ownRow(data, outlet);
  if (!Number.isSafeInteger(data.version) || data.version < 0) throw new Error('Versi daftar platform ojek online tidak valid.');
  return {outlet_id:outlet.id, version:data.version, platforms:validateOnlineOrderPlatforms(data.platforms)};
}
export async function loadOnlineOrderCatalog(client,user,outlet,signal) {
  scope(user,outlet);
  abort(signal);
  if (typeof client.rpc !== 'function') return null;
  try {
    return onlineOrderCatalogResponse(await result(client.rpc('vora_online_order_catalog',{p_outlet_id:outlet.id}),signal),outlet);
  } catch (error) {
    abort(signal);
    if (error?.name === 'AbortError') throw error;
    // A server without online pricing must still load and edit the regular catalog.
    return null;
  }
}
export async function saveOnlineOrderPlatforms(client,user,outlet,version,platforms,signal) {
  scope(user,outlet);
  if (!Number.isSafeInteger(version) || version < 0) throw new Error('Muat ulang daftar platform sebelum menyimpan.');
  const expected = validateOnlineOrderPlatforms(platforms);
  const signature=list=>JSON.stringify([...list].sort((a,b)=>a.id.localeCompare(b.id)));
  const matches=catalog=>signature(catalog.platforms)===signature(expected);
  await verifyOwner(client,user,outlet,signal);
  try {
    const request=client.rpc('vora_online_order_platforms_save',{p_outlet_id:outlet.id,p_expected_version:version,p_platforms:expected});
    const saved=onlineOrderCatalogResponse(await result(request,signal),outlet);
    if(!matches(saved))throw new Error('Daftar platform belum dapat dikonfirmasi.');
    return saved;
  } catch (error) {
    abort(signal);
    if(error?.name==='AbortError')throw error;
    if (error?.code && !['PT409','40001'].includes(error.code)) throw error;
    const fresh=await loadOnlineOrderCatalog(client,user,outlet,signal);
    // Read back ambiguous saves before reporting them as committed.
    if (fresh && matches(fresh)) return fresh;
    if (fresh && fresh.version!==version) {
      const conflict=new Error('Daftar platform berubah. Periksa daftar terbaru lalu coba lagi.');
      conflict.catalog=fresh;
      throw conflict;
    }
    throw error;
  }
}
async function loadProductCatalog(client,user,outlet,signal){
  const onlineOrderCatalog=await loadOnlineOrderCatalog(client,user,outlet,signal);
  try{
    const products=await rows(client,'products',onlineOrderCatalog?ONLINE_ORDER_PRODUCT_FIELDS:PRODUCT_FIELDS,outlet,signal);
    return {products,onlineOrderCatalog};
  }catch(error){
    if(!onlineOrderCatalog||!['42703','PGRST204'].includes(error?.code))throw error;
    // During a staggered schema refresh the optional field can lag the RPC cache.
    return {products:await rows(client,'products',PRODUCT_FIELDS,outlet,signal),onlineOrderCatalog:null};
  }
}
export function onlineOrderEntitled(data, outlet) {
  return !!outlet?.merchant_id && outlet.is_deleted === false && data?.outletId === outlet.id &&
    data?.featureOwnerId === outlet.merchant_id && data.features?.subscription_active === true &&
    ['starter', 'premium'].includes(data.features.tier);
}

export async function saveOnlineProductPrices(client, user, outlet, product, rules, signal) {
  await verifyOwner(client,user,outlet,signal);
  ownRow(product,outlet);
  if (!product.updated_at) throw new Error('Versi produk belum tersedia. Muat ulang dashboard.');
  const prices = validateOnlineOrderPrices(rules);
  for (const rule of Object.values(prices)) {
    if (onlineOrderUnitPrice(Number(product.price), rule) === null) throw new Error('Harga setelah markup melebihi batas Rupiah.');
  }
  if (sameOnlineOrderPrices(prices, product.online_order_prices ?? {})) return product;
  // Compare the original row revision so a concurrent catalog edit cannot be overwritten.
  const target = () => client.from('products');
  const withinProduct = query => query.eq('id',product.id).eq('outlet_id',outlet.id).is('deleted_at',null);
  let saved;
  try {
    saved = await result(withinProduct(target().update({online_order_prices: prices})).eq('updated_at', product.updated_at).select(ONLINE_ORDER_PRODUCT_FIELDS).maybeSingle(), signal);
  } catch (error) {
    abort(signal);
    if (error?.name === 'AbortError' || error?.code && error.code !== 'PGRST000') throw error;
    // A lost response can arrive after commit. Confirm the intended state without writing twice.
  }
  saved ??= await result(withinProduct(target().select(ONLINE_ORDER_PRODUCT_FIELDS)).maybeSingle(), signal);
  if (!saved || saved.id !== product.id || !saved.online_order_prices || !sameOnlineOrderPrices(saved.online_order_prices, prices)) {
    throw new Error('Harga produk belum dapat dikonfirmasi. Muat ulang dashboard sebelum mencoba kembali.');
  }
  return ownRow(saved, outlet);
}

export async function loadOperations(client,user,outlet,signal,{inventory}={}){
  await verifyOwner(client,user,outlet,signal);
  const [{products,onlineOrderCatalog},categories,staff,settings,extras,features]=await Promise.all([
    loadProductCatalog(client,user,outlet,signal), rows(client,'categories','name,outlet_id,sort_order,deleted_at',outlet,signal,'name'),
    rows(client,'staff',STAFF_FIELDS,outlet,signal),settingsRow(client,outlet,signal),rows(client,'extras_library','id,outlet_id,name,options',outlet,signal,'id',20000,false),loadOutletFeatures(client,outlet,signal),
  ]);
  const inventoryCapabilities=inventory?.supported&&inventory.outlet_id===outlet.id?{product_save:inventory.capability?.product_save===true,units:inventory.units,items:inventory.items}:null;
  const unitData=inventoryCapabilities?await (await import('/dashboard-multi-unit-data.js')).loadMultiUnitOwnerData(client,user,outlet,products,signal,features):{};
  return {...unitData,inventoryCapabilities,inventory_items:inventoryCapabilities?.items,inventory_units:inventoryCapabilities?.units,outletId:outlet.id,products,onlineOrderCatalog,categories,staff,settings:settings||{outlet_id:outlet.id},extras,features,featureOwnerId:scope(user,outlet),loadedAt:new Date().toISOString()};
}
export async function loadProductWriteCapabilities(client,outlet,signal){
  const unavailable={product_save:false,units:[],items:[]};abort(signal);if(typeof client.rpc!=='function')return unavailable;
  try{
    const raw=await result(client.rpc('vora_inventory_setup',{p_outlet_id:outlet.id}),signal);
    const flags=raw?.capability;
    if(raw?.version!==2||raw.outlet_id!==outlet.id||flags?.inventory_v2!==true||!Array.isArray(raw.units)||!Array.isArray(raw.items)||
      [...raw.units,...raw.items].some(row=>!row||row.outlet_id!==undefined&&row.outlet_id!==outlet.id))return {...unavailable,blocked:true};
    if(flags.product_save===true)return {product_save:true,units:raw.units,items:raw.items};
    // A Starter outlet without an inventory ledger retains ordinary whole-unit opening stock.
    // Downgraded outlets with an existing ledger may edit metadata but cannot bypass it.
    if(flags.product_save===false&&flags.inventory_activation_v1===false&&flags.full_inventory===false&&
      !!outlet.merchant_id&&raw.actor_id===outlet.merchant_id&&raw.recipes_enabled===false&&typeof raw.enabled==='boolean')
      return {...unavailable,items:raw.items,legacyStock:!raw.enabled,managedStock:raw.enabled};
    return {...unavailable,blocked:true};
  }
  catch(error){abort(signal);if(error?.name==='AbortError')throw error;return ['PGRST202','42883'].includes(error?.code)?unavailable:{...unavailable,blocked:true};}
}
function text(value,label,max=200){const str=String(value??'').trim();if(!str||str.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(str))throw new Error(`${label} wajib diisi (maksimal ${max} karakter).`);return str;}
function number(value,label,max=1000000000000){if(value===''||value==null||!Number.isFinite(Number(value))||Number(value)<0||Number(value)>max)throw new Error(`${label} harus berupa angka 0–${max}.`);return Number(value);}
function workbookNumber(value,label,max){
  if(typeof value==='string'&&!/^\d+(?:[.,]\d+)?$/.test(value))throw new Error(`${label} harus berupa angka, tanpa Rp atau pemisah ribuan.`);
  return number(typeof value==='string'?value.replace(',','.'):value,label,max);
}
export const newId=prefix=>`${prefix}-${crypto.randomUUID()}`;
function extraGroupOptions(draftOptions, previousOptions) {
  if (!Array.isArray(draftOptions) || !draftOptions.length) throw new Error('Tambahkan minimal satu pilihan ekstra.');
  const names = new Set();
  const reused = new Set();
  return draftOptions.map(option => {
    if (typeof option?.name !== 'string') throw new Error('Nama pilihan ekstra wajib diisi.');
    const name = text(option.name, 'Nama pilihan ekstra');
    const nameKey = name.toLowerCase();
    if (names.has(nameKey)) throw new Error('Nama pilihan dalam satu grup ekstra harus berbeda.');
    names.add(nameKey);

    const input = option.price;
    const price = typeof input === 'string' && /^\d+$/.test(input.trim()) ? Number(input) : input;
    if (!Number.isSafeInteger(price) || price < 0) throw new Error('Harga pilihan ekstra harus berupa rupiah utuh, minimal 0.');

    const index = option.originalIndex ?? previousOptions.findIndex(previous => previous?.name === name);
    if (option.originalIndex != null && (!Number.isInteger(index) || index < 0 || index >= previousOptions.length || reused.has(index))) {
      throw new Error('Pilihan ekstra asal tidak tersedia. Muat ulang grup ekstra.');
    }
    const previous = index >= 0 && !reused.has(index) ? previousOptions[index] : null;
    if (previous) reused.add(index);
    return {...(previous && typeof previous === 'object' && !Array.isArray(previous) ? previous : {}), name, price};
  });
}

function extraOptionsSignature(options) {
  // Postgres jsonb can return object keys in a different order than the request.
  return JSON.stringify(options, (_, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
    : value);
}

export async function saveExtraGroup(client, user, outlet, draft, existing, signal) {
  scope(user, outlet);
  if (typeof draft?.name !== 'string') throw new Error('Nama grup ekstra wajib diisi.');
  if (existing) {
    ownRow(existing, outlet);
    if (typeof existing.id !== 'string' || !existing.id.trim() || typeof existing.name !== 'string' ||
      !Object.hasOwn(existing, 'options') || draft.id != null && draft.id !== existing.id) {
      throw new Error('Identitas grup ekstra berubah. Muat ulang sebelum menyimpan.');
    }
  }
  const id = existing ? existing.id : text(draft.id, 'ID grup ekstra');
  const previousOptions = Array.isArray(existing?.options) ? existing.options : [];
  const name = text(draft.name, 'Nama grup ekstra');
  const options = extraGroupOptions(draft.options, previousOptions);
  const scoped = query => query.eq('id', id).eq('outlet_id', outlet.id);
  await verifyOwner(client, user, outlet, signal);

  let saved;
  if (existing) {
    saved = await result(scoped(client.from('extras_library').update({name, options}))
      .eq('name', existing.name).eq('options', JSON.stringify(existing.options))
      .select(EXTRA_GROUP_FIELDS).maybeSingle(), signal);
  } else {
    try {
      saved = await result(client.from('extras_library').insert({id, outlet_id:outlet.id, name, options})
        .select(EXTRA_GROUP_FIELDS).single(), signal);
    } catch (error) {
      if (error?.code !== '23505') throw error;
    }
  }
  // An already committed retry can have no match for the old version or hit the existing ID.
  saved ??= await result(scoped(client.from('extras_library').select(EXTRA_GROUP_FIELDS)).maybeSingle(), signal);
  if (saved) ownRow(saved, outlet);
  if (!saved || saved.id !== id || saved.name !== name || extraOptionsSignature(saved.options) !== extraOptionsSignature(options)) {
    throw new Error('Grup ekstra berubah atau penyimpanannya belum dapat dikonfirmasi. Muat ulang daftar ekstra lalu coba lagi.');
  }
  return saved;
}

export function productPayload(draft,outletId,existing){
  const out={name:text(draft.name,'Nama produk'),sku:text(draft.sku,'SKU',100),category:text(draft.category,'Kategori'),unit:text(draft.unit||'Pcs','Satuan',40),price:number(draft.price,'Harga jual')};
  if(existing&&out.unit!==String(existing.unit||'Pcs'))throw new Error('Satuan barang tersimpan tidak dapat diganti langsung. Atur konversi pembelian di Persediaan agar saldo dan riwayat lama tetap sesuai.');
  const negotiationChanged=!existing||['negotiation_enabled','max_negotiation_percent'].some(key=>Object.hasOwn(draft,key)&&(key==='negotiation_enabled'?draft[key]!==existing[key]:Number(draft[key])!==Number(existing[key]??0)));
  if(negotiationChanged){
    const enabled=draft.negotiation_enabled??existing?.negotiation_enabled??false;
    if(typeof enabled!=='boolean')throw new Error('Pilihan harga nego belum valid.');
    const percent=number(draft.max_negotiation_percent??existing?.max_negotiation_percent??0,'Batas nego (%)',100);
    if(!negotiationConfig({negotiation_enabled:enabled,max_negotiation_percent:percent}).valid)throw new Error('Batas nego maksimal dua angka di belakang koma.');
    if(enabled&&!Number.isSafeInteger(out.price))throw new Error('Harga jual untuk harga nego harus berupa Rupiah bulat.');
    out.negotiation_enabled=enabled;out.max_negotiation_percent=percent;
  }
  if((out.negotiation_enabled??existing?.negotiation_enabled)===true&&!Number.isSafeInteger(out.price))throw new Error('Harga jual untuk harga nego harus berupa Rupiah bulat.');
  if(!existing || Object.hasOwn(draft,'buy_price')&&Number(draft.buy_price)!==Number(existing.buy_price||0))out.buy_price=number(draft.buy_price??0,'Harga pokok');
  if(!existing || Object.hasOwn(draft,'track_stock')&&!!draft.track_stock!==!!existing.track_stock)out.track_stock=!!draft.track_stock;
  if(Object.hasOwn(draft,'is_favorite')&&draft.is_favorite!==existing?.is_favorite){
    if(typeof draft.is_favorite!=='boolean')throw new Error('Pilihan produk favorit belum valid.');
    out.is_favorite=draft.is_favorite;
  }
  if(!existing){out.id=text(draft.id,'ID produk');out.outlet_id=outletId;out.stock=draft.track_stock?number(productDecimal(draft.stock??0,'Stok awal'),'Stok awal',2147483647):0;if(!Number.isInteger(out.stock))throw new Error('Stok awal harus bilangan bulat.');out.extras=Array.isArray(draft.extras)?draft.extras:[];out.icon='📦';}
  else if(Object.hasOwn(draft,'extras') && JSON.stringify(draft.extras)!==JSON.stringify(existing.extras||[]))out.extras=draft.extras;
  if(Object.hasOwn(draft,'online_order_prices')){
    const prices=validateOnlineOrderPrices(draft.online_order_prices);
    if(Object.values(prices).some(rule=>onlineOrderUnitPrice(out.price,rule)===null))throw new Error('Harga setelah markup melebihi batas Rupiah.');
    if(!sameOnlineOrderPrices(prices,existing?.online_order_prices??{}))out.online_order_prices=prices;
  }
  return out;
}
function productDecimal(value,label){const raw=String(value).trim();if(!/^\d+(?:\.\d{1,6})?$/.test(raw)||Number(raw)<0||Number(raw)>1000000000000)throw new Error(`${label} harus angka tidak negatif, maksimal 6 desimal.`);const [whole,fraction='']=raw.split('.');return `${whole.replace(/^0+(?=\d)/,'')}.${fraction.padEnd(6,'0')}`;}
function version(query,row){return row.updated_at?query.eq('updated_at',row.updated_at):query;}
export async function saveProduct(client,user,outlet,draft,existing,signal){
  const ownerId=scope(user,outlet);
  if(existing)ownRow(existing,outlet);
  const payload=productPayload(draft,outlet.id,existing);
  let durable;try{durable=peekInventoryJournal(ownerId,outlet.id);}catch(error){if(!String(error?.message).startsWith('Penyimpanan pemulihan tidak tersedia.'))throw error;}
  if(durable?.state==='pending'&&durable.request.rpc!=='vora_inventory_product_save')throw new Error('Permintaan persediaan sebelumnya belum terkonfirmasi. Buka Persediaan dan periksa permintaan yang sama.');
  const capabilities=durable?.state==='pending'?{product_save:true}:await loadProductWriteCapabilities(client,outlet,signal);
  if(capabilities.blocked)throw new Error('Kemampuan penyimpanan produk belum dapat diverifikasi. Muat ulang atau periksa koneksi dan akses outlet. Belum ada perubahan produk yang dikirim.');
  const configured=existing&&capabilities.items?.some(row=>(row.product_id||row.id)===existing.id);
  if(configured&&capabilities.managedStock&&Object.hasOwn(payload,'buy_price'))throw new Error('Harga pokok barang terdaftar hanya dapat berubah melalui dokumen persediaan dengan paket Premium aktif.');
  if(configured&&Object.hasOwn(payload,'track_stock'))throw new Error('Monitor barang yang sudah dikonfigurasi dikelola melalui Persediaan. Ubah mode pemakaian barang di sana agar resep dan pengurangan stok tetap sesuai.');
  if(capabilities.legacyStock&&!existing&&(!Number.isSafeInteger(payload.stock)||payload.stock>2147483647))throw new Error('Stok awal harus bilangan bulat hingga 2147483647.');
  if(capabilities.managedStock&&!existing&&payload.stock!==0)throw new Error('Persediaan outlet ini sudah aktif. Gunakan stok awal nol atau perbarui paket Premium untuk mencatat persediaan.');
  if(!capabilities.product_save&&!capabilities.legacyStock&&!existing&&payload.track_stock&&payload.stock!==0)throw new Error('Server perlu diperbarui untuk menyimpan stok awal dan riwayatnya secara atomik. Belum ada produk yang dibuat. Anda dapat membuat produk dengan stok awal nol.');
  const creationKey=`${ownerId}:${outlet.id}:${existing?.id||payload.id}`;
  let atomicRequest;
  const includesOnlinePrices=Object.hasOwn(payload,'online_order_prices');
  const matchingOnlinePrices=row=>!includesOnlinePrices||row?.online_order_prices&&sameOnlineOrderPrices(row.online_order_prices,payload.online_order_prices);
  const pickFields=includesOnlinePrices?ONLINE_ORDER_PRODUCT_FIELDS:PRODUCT_FIELDS;
  if(capabilities.product_save){
    if(existing&&!existing.updated_at)throw new Error('Versi produk belum tersedia. Muat ulang sebelum menyimpan.');
    const p_product={...payload,id:existing?.id||payload.id,outlet_id:outlet.id};if(!existing&&payload.track_stock)p_product.stock=productDecimal(draft.stock??0,'Stok awal');
    if(includesOnlinePrices)p_product.online_order_prices=Object.fromEntries(Object.entries(payload.online_order_prices).map(([id,rule])=>[
      id,{...rule,amount:Number.isInteger(rule.amount)?rule.amount:String(rule.amount)},
    ]));
    const args={p_outlet_id:outlet.id,p_product,p_expected_updated_at:existing?.updated_at||null};
    const previous=durable?.state==='pending'?{args:((({p_operation_id,...rest})=>rest)(durable.request.args)),operationId:durable.operation_id}:null;
    if(previous&&inventorySignature(previous.args)!==inventorySignature(args))throw new Error('Penyimpanan produk sebelumnya belum terkonfirmasi. Periksa permintaan yang sama melalui Persediaan sebelum mengubah formulir.');
    atomicRequest=previous||{args,operationId:crypto.randomUUID()};

  }
  await verifyOwner(client,user,outlet,signal);
  if(!existing&&pendingCreations.has(creationKey)&&pendingCreations.get(creationKey)!==JSON.stringify(payload))throw new Error('Penyimpanan produk sebelumnya belum terkonfirmasi. Kembalikan isi formulir, termasuk stok awal, ke nilai saat Simpan pertama lalu coba lagi. Muat ulang katalog untuk melihat data yang sudah tersimpan.');
  // Validate references under this outlet even when a legacy DB has a global category key.
  const category=await result(client.from('categories').select('name,outlet_id').eq('outlet_id',outlet.id).eq('name',payload.category).is('deleted_at',null).single(),signal);ownRow(category,outlet);
  const duplicates=await result(client.from('products').select('id,outlet_id,sku').eq('outlet_id',outlet.id).is('deleted_at',null).ilike('sku',payload.sku.replace(/[\\%_]/g,'\\$&')).limit(2),signal);
  if((duplicates||[]).some(row=>{ownRow(row,outlet);return row.id!==existing?.id&&row.id!==payload.id;}))throw new Error('SKU sudah dipakai produk lain di outlet ini.');
  if(payload.extras){if(!Array.isArray(payload.extras))throw new Error('Ekstra produk tidak valid.');for(const extra of payload.extras){const id=typeof extra==='string'?extra:extra?.id;if(!id)throw new Error('Ekstra produk tidak valid.');const ref=await result(client.from('extras_library').select('id,outlet_id').eq('outlet_id',outlet.id).eq('id',id).single(),signal);ownRow(ref,outlet);}}
  if(capabilities.product_save){
    // Complete read-only checks before journaling. Local validation failures must be editable.
    await beginInventoryJournal(ownerId,outlet.id,{rpc:'vora_inventory_product_save',args:{...atomicRequest.args,p_operation_id:atomicRequest.operationId}});
    const request=atomicRequest;
    try{const response=await result(client.rpc('vora_inventory_product_save',{...request.args,p_operation_id:request.operationId}),signal);const saved=ownRow(response?.product,outlet);if(response?.version!==2||response.operation_id!==request.operationId||typeof response.replayed!=='boolean'||saved.id!==request.args.p_product.id||!Array.isArray(response.movements)||!Array.isArray(response.balances)||!matchingOnlinePrices(saved))throw new Error('Produk belum dapat dikonfirmasi. Periksa kembali dengan formulir yang sama.');finishInventoryJournal(ownerId,outlet.id,request.operationId);return saved;}
    catch(error){if(['22023','PT409','23505','40001'].includes(error?.code)||error?.code==='42501'&&error.message==='Pengelolaan inventori dan resep memerlukan paket Premium aktif.'){rejectInventoryJournal(ownerId,outlet.id,request.operationId);}throw error;}
  }
  if(existing){const saved=await result(version(client.from('products').update(payload).eq('id',existing.id).eq('outlet_id',outlet.id).is('deleted_at',null),existing).select(pickFields).maybeSingle(),signal);if(!saved)throw new Error('Produk telah berubah di perangkat lain. Tutup formulir dan muat ulang sebelum menyimpan.');if(!matchingOnlinePrices(saved))throw new Error('Harga ojek online belum dapat dikonfirmasi. Muat ulang produk.');return ownRow(saved,outlet);}
  pendingCreations.set(creationKey,JSON.stringify(payload));
  const response=await (signal?client.from('products').insert(payload).select(pickFields).single().abortSignal(signal):client.from('products').insert(payload).select(pickFields).single());abort(signal);
  if(!response.error){const row=ownRow(response.data,outlet);if(!matchingOnlinePrices(row))throw new Error('Harga ojek online belum dapat dikonfirmasi. Muat ulang produk.');pendingCreations.delete(creationKey);return row;}
  if(response.error.code==='23505'){
    const saved=await result(client.from('products').select(pickFields).eq('id',payload.id).eq('outlet_id',outlet.id).is('deleted_at',null).maybeSingle(),signal);
    // A retry after a lost response returns the committed product, without rewriting live stock.
    const matches=saved&&['name','sku','category','unit','price','buy_price','track_stock','negotiation_enabled','max_negotiation_percent','is_favorite'].every(key=>!Object.hasOwn(payload,key)||String(saved[key]??'')===String(payload[key]??''))&&JSON.stringify(saved.extras||[])===JSON.stringify(payload.extras||[]);
    if(matches&&matchingOnlinePrices(saved)){pendingCreations.delete(creationKey);return ownRow(saved,outlet);}
  }
  if(response.error.code && response.error.code!=='23505')pendingCreations.delete(creationKey);
  throw response.error;
}
export async function deleteProduct(client,user,outlet,product,signal){
  await verifyOwner(client,user,outlet,signal);ownRow(product,outlet);
  const saved=await result(version(client.from('products').update({deleted_at:new Date().toISOString()}).eq('id',product.id).eq('outlet_id',outlet.id).is('deleted_at',null),product).select('id,outlet_id').maybeSingle(),signal);
  if(!saved)throw new Error('Produk berubah atau sudah dihapus. Muat ulang katalog.');return ownRow(saved,outlet);
}
export async function addCategory(client,user,outlet,name,signal){await verifyOwner(client,user,outlet,signal);return ownRow(await result(client.from('categories').insert({name:text(name,'Kategori',100),outlet_id:outlet.id,sort_order:0}).select('name,outlet_id,sort_order').single(),signal),outlet);}
export async function saveStaff(client,user,outlet,draft,existing,signal){
  await verifyOwner(client,user,outlet,signal);if(existing){ownRow(existing,outlet);if(existing.role.toLowerCase()==='owner')throw new Error('Akun owner tidak diubah melalui manajemen staf.');}
  const name=text(draft.name,'Nama staf');if(!['admin','manager','cashier','staff'].includes(draft.role))throw new Error('Peran staf tidak valid.');
  const pin=String(draft.pin||'');if(pin&&!/^\d{6}$/.test(pin))throw new Error('PIN harus tepat 6 angka.');
  const payload={name,role:draft.role,...(pin?{pin}:existing?{}:{pin:'123456'})};
  let query;
  if(existing)query=version(client.from('staff').update(payload).eq('id',existing.id).eq('outlet_id',outlet.id).neq('role','owner').is('deleted_at',null),existing);
  else query=client.from('staff').insert({...payload,id:text(draft.id,'ID staf'),outlet_id:outlet.id});
  const response=await (signal?query.select(STAFF_FIELDS).maybeSingle().abortSignal(signal):query.select(STAFF_FIELDS).maybeSingle());abort(signal);
  if(response.error){
    if(!existing&&response.error.code==='23505'){
      // A lost insert response may leave an earlier PIN saved. Do not infer
      // credential success from matching public staff fields on a retry.
      throw new Error('Pembuatan staf belum dapat dipastikan. Tutup formulir dan muat ulang daftar staf. Jika staf sudah ada, gunakan Edit staf untuk mengubah PIN.');
    }
    throw response.error;
  }
  if(!response.data)throw new Error('Staf berubah di perangkat lain. Muat ulang daftar staf.');return ownRow(response.data,outlet);
}
export async function deleteStaff(client,user,outlet,member,signal){await verifyOwner(client,user,outlet,signal);ownRow(member,outlet);if(member.role.toLowerCase()==='owner')throw new Error('Akun owner tidak dapat dihapus.');const row=await result(version(client.from('staff').update({deleted_at:new Date().toISOString()}).eq('id',member.id).eq('outlet_id',outlet.id).neq('role','owner').is('deleted_at',null),member).select(STAFF_FIELDS).maybeSingle(),signal);if(!row)throw new Error('Staf berubah atau sudah dihapus. Muat ulang.');return ownRow(row,outlet);}
const TAX_FIELDS=['ppnActive','ppnRate','ppnScope','ppnCategories','serviceActive','serviceRate','serviceTaxable','isInclusive'];
async function validateTaxSettings(client,outlet,changes,merged,signal,previous){
  for(const key of ['ppnRate','serviceRate'])if(key in changes)merged[key]=number(changes[key],'Persentase',100);
  for(const key of ['ppnActive','serviceActive','serviceTaxable','isInclusive']){
    if(Object.hasOwn(changes,key)&&typeof changes[key]!=='boolean')throw new Error('Pilihan pajak dan layanan belum valid.');
  }
  // Old settings have neither key. Leave them that way when only the rate or service changes.
  if(!Object.hasOwn(merged,'ppnScope')&&!Object.hasOwn(merged,'ppnCategories'))return;
  if(!['all','categories'].includes(merged.ppnScope))throw new Error('Pilih cakupan pajak yang tersedia.');
  if(merged.ppnScope==='all'){
    if(Object.hasOwn(changes,'ppnCategories')&&(!Array.isArray(changes.ppnCategories)||changes.ppnCategories.length))throw new Error('Hapus pilihan kategori sebelum menerapkan pajak ke semua produk.');
    merged.ppnCategories=[];
    return;
  }
  const names=merged.ppnCategories;
  // Archiving the last selected category leaves a restricted, empty list on the server.
  // Preserve it on unrelated edits. Enabling or creating a rule still requires a selection.
  if(Array.isArray(names)&&!names.length&&previous?.ppnScope==='categories'&&
      Array.isArray(previous.ppnCategories)&&!previous.ppnCategories.length&&(!merged.ppnActive||previous.ppnActive))return;
  if(!Array.isArray(names)||!names.length)throw new Error('Pilih minimal satu kategori yang dikenai pajak.');
  if(names.some(name=>typeof name!=='string'||!name.trim())||new Set(names).size!==names.length)throw new Error('Pilihan kategori pajak tidak valid. Muat ulang pengaturan.');
  // Fetch current names independently of the catalog shown on screen. Products reference these names exactly.
  const categories=await rows(client,'categories','name,outlet_id,deleted_at',outlet,signal,'name');
  const available=new Set(categories.filter(row=>row.deleted_at==null).map(row=>row.name));
  if(names.some(name=>!available.has(name)))throw new Error('Kategori pajak sudah berubah atau tidak tersedia di outlet ini. Muat ulang dan pilih kembali.');
}
export async function patchSettings(client,user,outlet,field,changes,signal,baseline){
  await verifyOwner(client,user,outlet,signal);
  if(!['profile_data','tax_config','rounding_config','receipt_data'].includes(field))throw new Error('Pengaturan tidak didukung.');
  const allowed={profile_data:['businessName','address','phone','email','wifiPassword','logoUri','timezone','registerCloseSchedule'],tax_config:TAX_FIELDS,rounding_config:['cashActive','cashMultiplier','nonCashActive','nonCashMultiplier'],receipt_data:[...RECEIPT_KEYS,'footer']}[field];
  if(!changes||Object.keys(changes).some(key=>!allowed.includes(key)))throw new Error('Kolom pengaturan tidak didukung aplikasi kasir.');
  const before=await settingsRow(client,outlet,signal);
  // Rates, scope and taxable service form one pricing rule. Never apply a new percentage
  // to a different set of categories than the owner saw when editing this form.
  const compared=field==='tax_config'?TAX_FIELDS:Object.keys(changes);
  if(baseline&&compared.some(key=>JSON.stringify(before?.[field]?.[key])!==JSON.stringify(baseline[key])))throw new Error('Kolom yang Anda ubah telah diperbarui di perangkat lain. Muat ulang pengaturan.');
  const merged={...(before?.[field]||{}),...changes};
  if(field==='profile_data'){
    if(Object.hasOwn(changes,'timezone')){
      if(typeof changes.timezone!=='string'||!changes.timezone||changes.timezone!==changes.timezone.trim())throw new Error('Pilih zona waktu outlet yang valid.');
      try{new Intl.DateTimeFormat('id-ID',{timeZone:changes.timezone}).format();}catch{throw new Error('Pilih zona waktu outlet yang valid.');}
    }
    if(Object.hasOwn(changes,'registerCloseSchedule')){
      if(!changes.registerCloseSchedule||typeof changes.registerCloseSchedule!=='object'||Array.isArray(changes.registerCloseSchedule)||Object.keys(changes.registerCloseSchedule).some(key=>!['enabled','time'].includes(key)))throw new Error('Pengaturan jadwal tutup kasir belum valid.');
      const previous=before?.[field]?.registerCloseSchedule;
      merged.registerCloseSchedule={...(previous&&typeof previous==='object'&&!Array.isArray(previous)?previous:{}),...validateRegisterCloseSchedule({registerCloseSchedule:changes.registerCloseSchedule})};
    }
  }
  if(field==='tax_config')await validateTaxSettings(client,outlet,changes,merged,signal,before?.tax_config);
  if(field==='rounding_config'){
    for(const key of ['cashActive','nonCashActive'])if(Object.hasOwn(changes,key)&&typeof changes[key]!=='boolean')throw new Error('Pilihan pembulatan belum valid.');
    for(const key of ['cashMultiplier','nonCashMultiplier'])if(Object.hasOwn(changes,key)){
      const value=number(changes[key],'Besaran pembulatan');
      if(!Number.isSafeInteger(value)||value<=0)throw new Error('Besaran pembulatan harus berupa Rupiah bulat lebih dari nol.');
      merged[key]=value;
    }
  }
  const saved=await writeSettingField(client,outlet,field,merged,before,signal);
  if(field==='tax_config'&&TAX_FIELDS.some(key=>JSON.stringify(saved.tax_config?.[key])!==JSON.stringify(merged[key])))throw new Error('Pengaturan pajak belum dapat dikonfirmasi. Muat ulang sebelum mencoba lagi.');
  return saved;
}
async function writeSettingField(client,outlet,field,value,before,signal){
  let q;
  if(before){q=client.from('settings').update({[field]:value}).eq('outlet_id',outlet.id).eq('id',before.id);q=before[field]==null?q.is(field,null):q.eq(field,JSON.stringify(before[field]));}
  else q=client.from('settings').insert({outlet_id:outlet.id,[field]:value});
  const saved=await result(q.select(SETTINGS_FIELDS).maybeSingle(),signal);if(!saved)throw new Error('Pengaturan berubah di perangkat lain. Muat ulang lalu coba lagi.');return ownRow(saved,outlet);
}
export async function savePayment(client,user,outlet,draft,existingId,signal,remove=false,baseline){
  await verifyOwner(client,user,outlet,signal);const before=await settingsRow(client,outlet,signal);
  const list=Array.isArray(before?.payment_methods)?before.payment_methods:[];
  const existing=list.find(item=>item.id===existingId);if(existingId&&!existing)throw new Error('Metode pembayaran tidak ditemukan. Muat ulang.');
  if(existing&&baseline&&JSON.stringify(existing)!==JSON.stringify(baseline))throw new Error('Metode pembayaran berubah di perangkat lain. Muat ulang sebelum menyimpan.');
  let next;
  if(remove)next=list.filter(item=>item.id!==existingId);
  else{if(!PAYMENT_TYPES.includes(draft.type))throw new Error('Kelompok pembayaran tidak valid.');const item={...existing,id:existingId||text(draft.id,'ID pembayaran'),name:text(draft.name,'Nama metode',100),type:draft.type,is_active:!!draft.is_active,customer_mdr:number(draft.customer_mdr??existing?.customer_mdr??0,'Biaya pelanggan (%)',100),merchant_mdr:number(draft.merchant_mdr??existing?.merchant_mdr??0,'Biaya merchant (%)',100)};if(list.some(other=>other.id!==item.id&&other.name.toLowerCase()===item.name.toLowerCase()))throw new Error('Nama metode sudah digunakan.');next=existing?list.map(other=>other.id===item.id?item:other):[...list,item];}
  return writeSettingField(client,outlet,'payment_methods',next,before,signal);
}
export async function uploadLogo(client,user,outlet,file,signal){
  await verifyOwner(client,user,outlet,signal);
  const prepared=await prepareBrowserOutletLogo(file,{signal});
  await verifyOwner(client,user,outlet,signal);abort(signal);
  const path=`${outlet.id}/${crypto.randomUUID()}.${prepared.extension}`;
  const {error}=await client.storage.from('logos').upload(path,prepared.bytes,{contentType:prepared.contentType,upsert:false});abort(signal);if(error)throw error;
  const {data}=client.storage.from('logos').getPublicUrl(path);if(!data?.publicUrl)throw new Error('URL logo belum tersedia.');return data.publicUrl;
}
export const CSV_COLUMNS=['Nama produk','SKU','Kategori','Satuan','Harga jual','Harga pokok','Monitor stok','Stok awal'];
export function csvCell(value){const str=String(value??'');return '"'+(/^[\s]*[=+@-]/.test(str)?"'":'')+str.replaceAll('"','""')+'"';}
export function productCsv(products,template=false){const list=template?[['Nama produk Anda','SKU-001','Kategori Anda','Pcs',25000,8000,'Tidak',0]]:products.map(p=>[p.name,p.sku,p.category,p.unit,p.price,p.buy_price||0,p.track_stock?'Ya':'Tidak','']);return '\uFEFF'+[CSV_COLUMNS,...list].map(row=>row.map(csvCell).join(',')).join('\r\n');}
export function parseCsv(source){
  const text=String(source).replace(/^\uFEFF/,'');if(text.length>2*1024*1024)throw new Error('CSV maksimal 2 MB.');
  const rows=[];let row=[],cell='',quoted=false,closed=false;
  for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;continue;}
    if(c==='"'){if(cell||closed)throw new Error('Tanda kutip CSV tidak valid.');quoted=true;}else if(c===','){row.push(cell);cell='';closed=false;}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(v=>v.trim()))rows.push(row);row=[];cell='';closed=false;}else{if(closed&&!/\s/.test(c))throw new Error('Format CSV setelah kutip tidak valid.');if(!closed)cell+=c;}}
  if(quoted)throw new Error('Tanda kutip CSV belum ditutup.');row.push(cell);if(row.some(v=>v.trim()))rows.push(row);
  if(rows.length<2)throw new Error('CSV belum berisi produk.');if(rows.length>501)throw new Error('Impor maksimal 500 produk per file.');return rows;
}
export function prepareImport(source,mode,data,outletId){
  return prepareImportRows(parseCsv(source),mode,data,outletId);
}
const categoryKey=name=>String(name??'').trim().toLowerCase();
function categoryNames(categories,outletId){
  const names=new Map();
  for(const category of categories){
    if(category.outlet_id!==outletId)throw new Error('Kategori lintas outlet ditolak.');
    const key=categoryKey(category.name);
    if(names.has(key))names.set(key,null);else names.set(key,category);
  }
  return names;
}
// Both upload formats use the same validation and scoped, versioned write path.
export function prepareImportRows(table,mode,data,outletId,{xlsx=false}={}){
  if(!['add','update'].includes(mode)||data.outletId!==outletId)throw new Error('Lingkup impor tidak valid.');
  if(!Array.isArray(table)||table.length<2)throw new Error('File belum berisi produk.');
  if(table.length>501)throw new Error('Impor maksimal 500 produk per file.');
  const [header,...rows]=table;
  if(!Array.isArray(header)||!header.length||header.some(v=>typeof v!=='string'))throw new Error('Judul kolom tidak valid.');
  const names=header.map(v=>v.trim().toLowerCase());
  if(new Set(names).size!==names.length)throw new Error('Judul kolom tidak boleh duplikat.');
  const idMode=xlsx&&mode==='update';
  const fields=table.strictBooleans?[...CSV_COLUMNS,'Favorit','Harga nego','Batas nego']:CSV_COLUMNS;
  const allowed=idMode?[...fields.filter(c=>c!=='Stok awal'),'ID produk','Versi produk']:fields;
  const indexes=new Map(allowed.map(name=>[name,names.indexOf(name.toLowerCase())]));
  if(names.some(name=>!allowed.some(column=>column.toLowerCase()===name)))throw new Error('Ada kolom yang tidak dikenal. Gunakan template yang sesuai dengan jenis impor.');
  if(indexes.get('SKU')<0)throw new Error('Kolom SKU wajib ada.');
  if(idMode&&['ID produk','Versi produk'].some(key=>indexes.get(key)<0))throw new Error('Gunakan template Ubah Produk yang memuat ID dan versi produk.');
  if(mode==='add'&&['Nama produk','Kategori','Harga jual'].some(key=>indexes.get(key)<0))throw new Error('Tambah massal memerlukan Nama produk, SKU, Kategori, dan Harga jual.');
  const seen=new Set(),seenIds=new Set(),catalog=new Map(),byId=new Map();
  const categories=categoryNames(data.categories,outletId),newCategories=new Map();
  for(const p of data.products){
    if(p.outlet_id!==outletId)throw new Error('Katalog lintas outlet ditolak.');
    if(byId.has(String(p.id)))throw new Error('ID katalog tidak unik. Muat ulang produk.');
    byId.set(String(p.id),p);
    const sku=String(p.sku||'').trim().toLowerCase();
    if(catalog.has(sku))catalog.set(sku,null);else catalog.set(sku,p);
  }
  const issues=[];
  function issue(line,key,detail){
    const cell=table.columnLetters?.[key] ? `${table.columnLetters[key]}${line}` : '';
    const field=table.columnLabels?.[key] || key;
    issues.push({line,cell,field,message:detail});
  }
  const prepared=rows.flatMap((cells,index)=>{
    const line=table.sourceRows?.[index]??index+2;
    let field='';
    try{
    if(!Array.isArray(cells)||cells.length!==header.length)throw new Error(`Baris ${line}: jumlah kolom berbeda dari judul.`);
    if(cells.some(v=>v!=null&&!['string','number','boolean'].includes(typeof v)))throw new Error(`Baris ${line}: isi sel tidak valid.`);
    const get=key=>!indexes.has(key)||indexes.get(key)<0?'':String(cells[indexes.get(key)]??'').trim();
    let existing;
    if(idMode){
      field='ID produk';
      const id=text(get('ID produk'),`ID produk baris ${line}`);
      if(seenIds.has(id))throw new Error(`Baris ${line}: ID produk duplikat dalam file.`);seenIds.add(id);
      existing=byId.get(id);
      if(!existing)throw new Error(`Baris ${line}: ID produk tidak ditemukan di outlet ini. Unduh ulang template ubah.`);
      if(get('Versi produk')!==String(existing.updated_at??'')){field='Versi produk';throw new Error(`Baris ${line}: produk berubah setelah template diunduh. Unduh ulang template ubah sebelum menyimpan.`);}
    }
    field='SKU';
    const sku=text(get('SKU')||(idMode?existing.sku:''),`SKU baris ${line}`,100),key=sku.toLowerCase();
    if(seen.has(key))throw new Error(`Baris ${line}: SKU duplikat dalam file.`);seen.add(key);
    if(!idMode)existing=catalog.get(key);
    if(mode==='add'&&catalog.has(key))throw new Error(`Baris ${line}: SKU sudah ada. Gunakan ubah massal.`);
    if(mode==='update'&&!existing)throw new Error(`Baris ${line}: SKU tidak ditemukan atau tidak unik.`);
    if(idMode&&catalog.has(key)&&catalog.get(key)?.id!==existing.id)throw new Error(`Baris ${line}: SKU sudah dipakai produk lain di outlet ini.`);
    if(mode==='update'&&get('Stok awal'))throw new Error(`Baris ${line}: kosongkan Stok awal saat mengubah produk. Saldo stok tidak ditimpa.`);
    const draft={...(existing||{}),id:existing?.id||newId('P'),sku};
    const map={'Nama produk':'name','Kategori':'category','Satuan':'unit','Harga jual':'price','Harga pokok':'buy_price','Stok awal':'stock',...(table.strictBooleans?{'Batas nego':'max_negotiation_percent'}:{})};
    for(const [col,field]of Object.entries(map)){const v=get(col);if(v!==''||mode==='add')draft[field]=v===''?(['buy_price','stock'].includes(field)?0:field==='unit'?'Pcs':''):v;}
    if(table.strictBooleans){
      const before=issues.length;
      for(const [key,property] of [['Monitor stok','track_stock'],['Favorit','is_favorite'],['Harga nego','negotiation_enabled']]){
        const value=get(key);
        if(value&&value!=='Y'&&value!=='T')issue(line,key,'Isi Y atau T.');
        else if(value||mode==='add')draft[property]=value==='Y';
      }
      const check=(key,validate)=>{try{validate();}catch(error){issue(line,key,error.message);}};
      check('Nama produk',()=>text(draft.name,'Nama produk',data.inventoryCapabilities?.product_save?150:200));
      check('Kategori',()=>text(draft.category,'Kategori',100));
      check('Satuan',()=>{
        text(draft.unit,'Satuan',40);
        if(existing&&draft.unit!==String(existing.unit||'Pcs'))throw new Error('Satuan produk tersimpan tidak bisa diubah lewat impor. Gunakan Persediaan.');
      });
      check('Harga jual',()=>{
        const price=workbookNumber(draft.price,'Harga jual');
        draft.price=price;
        if(draft.negotiation_enabled&&!Number.isSafeInteger(price))throw new Error('Gunakan harga Rupiah bulat saat harga nego aktif.');
      });
      check('Harga pokok',()=>{draft.buy_price=workbookNumber(draft.buy_price??0,'Harga beli');});
      if(mode==='add'){
        check('Stok awal',()=>{
          const stock=workbookNumber(draft.stock??0,'Stok awal',2147483647);
          if(!Number.isInteger(stock))throw new Error('Stok awal harus bilangan bulat.');
          draft.stock=stock;
          if(stock&&!draft.track_stock)throw new Error('Isi Monitor Persediaan dengan Y agar stok awal dapat disimpan.');
          if(stock&&data.inventoryCapabilities?.product_save===false)throw new Error('Stok awal harus nol sampai penyimpanan stok awal tersedia di outlet ini.');
        });
      }
      const monitorChanged=existing&&!!draft.track_stock!==!!existing.track_stock;
      if(monitorChanged&&(data.inventory_items||[]).some(item=>(item.product_id||item.id)===existing.id))issue(line,'Monitor stok','Ubah mode stok produk ini melalui Persediaan.');
      const rawPercent=get('Batas nego');
      if(!rawPercent&&mode==='add')draft.max_negotiation_percent=0;
      check('Batas nego',()=>{
        const percent=workbookNumber(draft.max_negotiation_percent??0,'Batas nego (%)',100);
        draft.max_negotiation_percent=percent;
        if(!negotiationConfig({negotiation_enabled:true,max_negotiation_percent:percent}).valid)throw new Error('Batas nego maksimal dua angka di belakang koma.');
      });
      if(issues.length>before)return [];
    }else{
      field='Monitor stok';
      const track=get('Monitor stok').toLowerCase();if(track&&!['y','t','ya','tidak','true','false','1','0'].includes(track))throw new Error(`Baris ${line}: Monitor stok harus Y atau T.`);if(track||mode==='add')draft.track_stock=['y','ya','true','1'].includes(track);
    }
    if(existing && (data.lockedUnitProductIds?.includes(existing.id) || data.multiUnitCatalogs?.some(c=>c.product_id===existing.id))){
      const changes=[['SKU',draft.sku!==existing.sku],['Satuan',draft.unit!==existing.unit],
        ['Harga jual',Number(draft.price)!==Number(existing.price)],['Monitor stok',!!draft.track_stock!==!!existing.track_stock]];
      const structural=changes.find(([,changed])=>changed);
      if(structural){
        field=structural[0];
        throw new Error('Pengaturan dasar produk multi satuan harus diubah melalui formulir produk dengan paket Premium.');
      }
    }
    field='Kategori';
    const categoryName=text(draft.category,`Kategori baris ${line}`,100),categoryId=categoryKey(categoryName),category=categories.get(categoryId);
    if(categories.has(categoryId)&&!category)throw new Error(`Baris ${line}: nama kategori tidak unik setelah huruf besar/kecil disamakan. Rapikan kategori tersebut sebelum impor.`);
    if(category?.deleted_at)throw new Error(`Baris ${line}: kategori sudah dihapus. Gunakan kategori lain atau pulihkan kategori terlebih dahulu.`);
    let newCategory=null;
    if(category)draft.category=category.name;
    else{if(!newCategories.has(categoryId))newCategories.set(categoryId,categoryName);newCategory=newCategories.get(categoryId);draft.category=newCategory;}
    field='';
    productPayload(draft,outletId,existing);return [{line,outletId,draft,existing,newCategory,completed:false}];
    }catch(error){
      if(!table.columnLetters)throw error;
      issue(line,field,error.message);
      return [];
    }
  });
  if(issues.length)throw importValidationError(issues);
  return prepared;
}
async function importCategory(client,user,outlet,name,signal,categories){
  const key=categoryKey(name),existing=categories.get(key);
  if(categories.has(key)&&!existing)throw new Error('Nama kategori tidak unik setelah huruf besar/kecil disamakan. Rapikan kategori tersebut sebelum impor.');
  if(existing){if(existing.deleted_at)throw new Error('Kategori sudah dihapus. Gunakan kategori lain atau pulihkan kategori terlebih dahulu.');return existing.name;}
  // The stable database key is outlet/name, not a generated ID. Re-read it on
  // retries so a committed insert with a lost response never creates a copy.
  await verifyOwner(client,user,outlet,signal);
  const payload={name:text(name,'Kategori',100),outlet_id:outlet.id,sort_order:0};
  const query=client.from('categories').insert(payload).select('name,outlet_id,sort_order,deleted_at').single();
  const response=await (signal?query.abortSignal(signal):query);abort(signal);
  if(!response.error){const row=ownRow(response.data,outlet);if(row.name!==payload.name||row.deleted_at)throw new Error('Kategori tersimpan belum dapat diverifikasi. Muat ulang katalog.');categories.set(key,row);return row.name;}
  if(response.error.code==='23505'){
    // Another request may have inserted it since the first scoped read. Never
    // upsert: a legacy global name key must not transfer another outlet's row.
    const current=categoryNames(await rows(client,'categories','name,outlet_id,sort_order,deleted_at',outlet,signal,'name',20000,false),outlet.id);
    const found=current.get(key);
    if(found&&!found.deleted_at){categories.set(key,found);return found.name;}
    throw new Error('Kategori belum dapat dibuat di outlet ini karena nama berbenturan atau sudah dihapus. Muat ulang kategori atau gunakan nama lain.');
  }
  throw new Error('Kategori belum dapat dipastikan tersimpan. Coba Simpan impor lagi; kategori yang sudah tersimpan akan digunakan kembali.');
}
export async function runImport(client,user,outlet,entries,signal,onProgress=()=>{}){
  if(!Array.isArray(entries)||!entries.length||entries.length>500)throw new Error('Jumlah baris impor tidak valid.');
  scope(user,outlet);abort(signal);
  for(const entry of entries){if(entry.outletId!==undefined&&entry.outletId!==outlet.id||entry.draft?.outlet_id!==undefined&&entry.draft.outlet_id!==outlet.id||entry.existing&&entry.existing.outlet_id!==outlet.id)throw new Error('Rencana impor lintas outlet ditolak.');}
  const failed=[];let completed=entries.filter(row=>row.completed).length,categories;
  for(const entry of entries){abort(signal);if(entry.completed)continue;try{
    if(entry.newCategory){
      if(!categories){await verifyOwner(client,user,outlet,signal);categories=categoryNames(await rows(client,'categories','name,outlet_id,sort_order,deleted_at',outlet,signal,'name',20000,false),outlet.id);}
      entry.draft.category=await importCategory(client,user,outlet,entry.newCategory,signal,categories);
    }
    await saveProduct(client,user,outlet,entry.draft,entry.existing,signal);entry.completed=true;completed++;
  }catch(error){if(error.name==='AbortError')throw error;failed.push({line:entry.line,message:error.message||'Gagal menyimpan'});break;}onProgress({completed,total:entries.length});}
  return {completed,total:entries.length,failed};
}
