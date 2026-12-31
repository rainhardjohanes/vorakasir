import {inventoryTimezone,inventoryBusinessDay,inventoryBusinessRange} from '/dashboard-lib-inventoryBusinessTime.js';
import {verifyOwner,loadOperations,loadOutletFeatures} from '/dashboard-operations-data.js';
import {parseQuantity,parseCost,parseInventoryDecimal,normalizeInventoryMoney,inventorySignature,normalizeDoc,normalizeItemConversions,validateInventorySetup as validateSharedSetup} from '/dashboard-lib-inventoryV2.js';
import {peekInventoryJournal,beginInventoryJournal,readInventoryJournal,finishInventoryJournal,rejectInventoryJournal} from '/dashboard-inventory-journal.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const pending=new Map();
const fail=message=>{throw new TypeError(message);};
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const text=(value,label,max=150,optional=false)=>{const result=String(value??'').trim();if((!optional&&!result)||result.length>max||/[\x00-\x1f\x7f]/.test(result))fail(`${label} belum valid (maksimal ${max} karakter).`);return result;};
const id=(value,label='ID',uuid=false)=>{const result=text(value,label,128);if(uuid&&!UUID.test(result))fail(`${label} belum valid.`);return result;};
const version=value=>{if(!Number.isSafeInteger(value)||value<0)fail('Versi pengaturan belum valid. Muat ulang.');return value;};
const money=value=>Number(normalizeInventoryMoney(String(value??'0').trim()));
const decimal=(value,label,{positive=false,signed=false}={})=>{try{return parseQuantity(String(value??'').trim(),{label,positive,signed});}catch(error){fail(error.message);}};
const own=(row,outlet)=>{if(!object(row)||row.outlet_id!==undefined&&row.outlet_id!==outlet)fail('Data persediaan lintas outlet ditolak.');return row;};
const abort=signal=>{if(signal?.aborted)throw new DOMException('Halaman persediaan berubah.','AbortError');};
const inventoryEntitlementRejected=error=>error?.code==='42501'&&[
 'Pengelolaan inventori dan resep memerlukan paket Premium aktif.',
 'Pengaturan resep dan produksi membutuhkan paket Premium aktif.',
 'Pengaturan resep memerlukan paket Premium aktif.',
 'Produk dengan konsumsi resep membutuhkan paket Premium aktif.',
].includes(error.message);
async function rpc(client,name,args,signal){abort(signal);const query=client.rpc(name,args),response=await(signal?query.abortSignal(signal):query);abort(signal);if(response.error)throw response.error;return response.data;}
export function inventoryError(error){
 if(error?.code==='PT409'&&/shift|unpaid|pesanan|giliran/i.test(error.message||''))return 'Selesaikan pesanan yang belum lunas, sinkronkan semua perangkat, lalu tutup seluruh shift sebelum mengubah aktivasi.';
 if(error?.code==='PT409'&&/Sembunyikan produk resep/.test(error.message||''))return 'Sembunyikan produk yang menggunakan resep aktif sebelum menonaktifkan resep.';
 if(error?.code==='PT409'&&/multi satuan/i.test(error.message||''))return 'Atur konversi dan harga jual produk ini di menu Produk & kategori.';
 if(error?.code==='PT409'&&/sedang mengirim/i.test(error.message||''))return 'Kasir sedang mengirim transaksi. Tunggu hingga sinkronisasi selesai.';
 if(error?.code==='42501'&&error.message==='Aktivasi inventori memerlukan langganan aktif.')return error.message;
 if(error?.code==='PT409'||error?.code==='40001')return 'Persediaan atau dokumen berubah. Muat ulang data sebelum membuat permintaan berikutnya.';
 if(error?.code==='23505')return 'Nomor faktur, kode, atau permintaan sudah tercatat. Periksa dokumen yang ada; jangan membuat salinan.';
 if(error?.code==='PGRST202')return 'Persediaan versi baru belum tersedia pada server. Belum ada perubahan yang dikirim ke alur lama.';
 if(inventoryEntitlementRejected(error))return error.message;
 if(error?.code==='42501')return 'Akses owner atau outlet berubah. Masuk kembali dan pilih outlet yang sesuai.';
 if(error?.code==='22023')return 'Periksa jumlah, satuan, konversi, penerimaan, dan dokumen asal. Server menolak permintaan ini.';
 return error?.message&&error instanceof TypeError?error.message:'Permintaan belum dapat dikonfirmasi. Periksa kembali dengan permintaan yang sama.';
}
export function validateInventorySetup(raw,outlet){
 if(!object(raw)||raw.version!==2||raw.outlet_id!==outlet.id||raw.capability?.inventory_v2!==true||typeof raw.enabled!=='boolean'||typeof raw.recipes_enabled!=='boolean'||raw.recipes_enabled&&!raw.enabled)fail('Pengaturan persediaan belum lengkap atau outlet tidak sesuai.');
 version(raw.config_version);
 for(const key of ['units','items','suppliers','recipes','recipe_versions','balances']){if(!Array.isArray(raw[key])||raw[key].length>20000)fail('Katalog persediaan tidak lengkap atau terlalu besar.');const seen=new Set();for(const row of raw[key]){own(row,outlet.id);const keyId=key==='balances'?row.product_id:key==='recipe_versions'?`${row.id}:${row.version}`:row.id;if(!keyId||seen.has(keyId))fail('Katalog persediaan berisi identitas ganda.');seen.add(keyId);}}
 for(const row of raw.units){id(row.id,'ID satuan',true);version(row.version);text(row.code,'Kode satuan',20);text(row.name,'Nama satuan',80);if(!Number.isInteger(row.precision)||row.precision<0||row.precision>6||typeof row.is_active!=='boolean')fail('Ketelitian satuan belum valid.');}
 const flags={};
 for(const key of ['full_inventory','inventory_activation_v1','whole_base_quantity'])if(Object.hasOwn(raw.capability,key)){
  if(typeof raw.capability[key]!=='boolean')fail('Status aktivasi persediaan belum valid.');
  flags[key]=raw.capability[key];
 }
 if(raw.actor_id&&outlet.merchant_id&&raw.actor_id!==outlet.merchant_id)fail('Data persediaan berasal dari pemilik lain.');
 const unitIds=new Set(raw.units.map(unit=>unit.id));
 for(const row of raw.items){id(row.product_id);if(row.id!==row.product_id||!['raw','intermediate','finished'].includes(row.kind)||!['stock','direct'].includes(row.consumption_mode)||typeof row.is_sellable!=='boolean'||!unitIds.has(row.base_unit_id)||!Array.isArray(row.purchase_units))fail('Barang dan satuan dasar belum sesuai.');version(row.version);parseInventoryDecimal(row.low_stock,{signed:false});for(const unit of row.purchase_units){if(!raw.units.some(value=>value.id===unit.unit_id))fail('Satuan pembelian tidak tersedia.');parseInventoryDecimal(unit.conversion,{positive:true});}}
 for(const row of raw.balances){parseInventoryDecimal(row.qty);parseInventoryDecimal(row.unit_cost,{signed:false});if(!Number.isSafeInteger(row.value)||typeof row.provisional!=='boolean'||!Number.isSafeInteger(row.revision))fail('Saldo persediaan belum valid.');}
 try{
  const checked=validateSharedSetup(raw,{outletId:outlet.id,allowDisabled:true,now:Date.now()});
  return {...raw,...checked,capability:{...checked.capability,...flags},supported:true};
 }catch(error){fail(error.message);}
}
export async function loadInventorySetup(client,user,outlet,signal){
 await verifyOwner(client,user,outlet,signal);
 return readInventorySetup(client,outlet,signal);
}
async function readInventorySetup(client,outlet,signal){
 try{return validateInventorySetup(await rpc(client,'vora_inventory_setup',{p_outlet_id:outlet.id},signal),outlet);}
 catch(error){if(error?.code==='PGRST202')return {version:2,outlet_id:outlet.id,supported:false,enabled:false,recipes_enabled:false,config_version:0,units:[],items:[],suppliers:[],recipes:[],recipe_versions:[],balances:[]};throw error;}
}
export function inventoryRange(raw={},profile={}){
 const today=inventoryBusinessDay(profile),from=raw.from||`${today.slice(0,7)}-01`,until=raw.until||today;
 try{return inventoryBusinessRange(from,until,profile);}catch(error){fail(error.message);}
}
export async function loadInventoryHistory(client,user,outlet,filters={},signal,profile={}){
 const range=inventoryRange(filters,profile);await verifyOwner(client,user,outlet,signal);
 const items=[],movements=[],seen=new Set(),movementIds=new Set(),cursors=new Set();let cursor=null,totals;
 for(;;){
  const page=await rpc(client,'vora_inventory_history',{p_outlet_id:outlet.id,p_from:range.p_from,p_until:range.p_until,p_cursor:cursor,p_limit:100},signal);
  if(!object(page)||page.version!==2||page.outlet_id!==undefined&&page.outlet_id!==outlet.id||!Array.isArray(page.items)||!Array.isArray(page.movements)||typeof page.complete!=='boolean'||!(page.next_cursor===null||typeof page.next_cursor==='string'))fail('Riwayat persediaan belum lengkap; tidak ada ekspor sebagian.');
  for(const row of page.items){own(row,outlet.id);const key=row.document_id||row.id;if(!key||seen.has(key)||!Number.isFinite(Date.parse(row.effective_at)))fail('Dokumen riwayat berulang atau tidak valid.');seen.add(key);items.push({...row,id:key,document_id:key,outlet_id:outlet.id});}
  for(const row of page.movements){own(row,outlet.id);if(!row.id||movementIds.has(row.id))fail('Gerakan persediaan berulang.');movementIds.add(row.id);parseInventoryDecimal(row.qty);if(!Number.isSafeInteger(row.value))fail('Nilai gerakan persediaan tidak valid.');movements.push({...row,outlet_id:outlet.id});}
  if(items.length>10000||movements.length>50000)fail('Riwayat terlalu besar. Perpendek periode; catatan tidak dipotong.');
  totals=page.totals;
  if(page.complete){if(page.next_cursor!==null)fail('Penanda akhir riwayat belum sesuai.');return {items,movements,totals,complete:true,filters:{from:range.from,until:range.until,timeZone:range.timeZone}};}
  if(!page.items.length||!page.next_cursor||cursors.has(page.next_cursor))fail('Halaman riwayat terhenti. Muat ulang; tidak ada hasil sebagian.');cursors.add(page.next_cursor);cursor=page.next_cursor;
 }
}
export const inventoryNeedsHistory=tab=>!['items','units','suppliers','recipes'].includes(tab);
const premium=features=>features?.tier==='premium'&&features.subscription_active===true;
export function canManageInventory(data){
 const inv=data?.inventory;
 return inv?.supported===true&&inv.capability?.inventory_activation_v1===true&&
  typeof inv.capability.full_inventory==='boolean'&&premium(data.features)&&
  !!data.outletId&&data.outletId===inv.outlet_id&&!!inv.actor_id&&data.featureOwnerId===inv.actor_id;
}
export async function loadInventoryWorkspace(client,user,outlet,signal,filters={}){
 await verifyOwner(client,user,outlet,signal);
 const features=await loadOutletFeatures(client,outlet,signal);
 const shell={outletId:outlet.id,featureOwnerId:user.id,features,settings:{outlet_id:outlet.id},history:null,products:[],extras:[]};
 const locked={...shell,inventory:{outlet_id:outlet.id,supported:false,premiumRequired:true}};
 // A restored session or stale deep link must not load the previous owner's catalog.
 if(!premium(features))return locked;
 const inventory=await readInventorySetup(client,outlet,signal);
 const workspace={...shell,inventory};
 if(!canManageInventory(workspace))return inventory.capability?.inventory_activation_v1===false?locked:
  {...shell,inventory:{outlet_id:outlet.id,supported:false}};
 if(!inventory.capability.full_inventory)return workspace;
 const legacy=await loadOperations(client,user,outlet,signal,{inventory});
 if(!canManageInventory({...legacy,inventory}))return {...locked,features:legacy.features};
 const history=inventoryNeedsHistory(filters.tab)?await loadInventoryHistory(client,user,outlet,filters,signal,legacy.settings.profile_data):null;
 return {...legacy,inventory:{...inventory,extra_groups:legacy.extras,legacy_products:legacy.products},history};
}
export async function loadInventoryDocument(client,user,outlet,documentId,signal){
 await verifyOwner(client,user,outlet,signal);id(documentId,'ID dokumen',true);
 const result=await rpc(client,'vora_inventory_document',{p_outlet_id:outlet.id,p_document_id:documentId},signal);
 if(!object(result)||result.version!==2||result.document?.document_id!==documentId||result.document.outlet_id!==outlet.id||!Array.isArray(result.lines)||!Array.isArray(result.movements)||!Array.isArray(result.related_documents)||!Array.isArray(result.payments)||!Array.isArray(result.cost_adjustments))fail('Dokumen persediaan belum lengkap atau outlet berubah.');
 for(const field of ['lines','movements','related_documents','payments','cost_adjustments'])for(const row of result[field])own(row,outlet.id);
 return result;
}
export function inventoryEntityDraft(entity,draft,catalog,existing=null){
 if(!catalog?.supported)fail('Persediaan versi baru belum tersedia.');
 if(entity==='settings'){if(typeof draft.enabled!=='boolean'||typeof draft.recipes_enabled!=='boolean'||draft.recipes_enabled&&!draft.enabled)fail('Aktifkan persediaan sebelum resep.');return {enabled:draft.enabled,recipes_enabled:draft.recipes_enabled};}
 const key=id(draft.id,'ID',entity!=='item');
 if(existing&&existing.id!==key)fail('Identitas pengaturan berubah.');
 const unit=unitId=>{const value=catalog.units.find(row=>row.id===unitId&&row.is_active);if(!value)fail('Pilih satuan yang aktif.');return value;};
 if(entity==='unit'){const precision=Number(draft.precision);if(!Number.isInteger(precision)||precision<0||precision>6)fail('Ketelitian satuan harus 0–6 desimal.');return {id:key,code:text(draft.code,'Kode satuan',20),name:text(draft.name,'Nama satuan',80),precision,is_active:draft.is_active===true};}
 if(entity==='supplier')return {id:key,name:text(draft.name,'Nama pemasok'),code:text(draft.code,'Kode pemasok',50,true),is_active:draft.is_active===true};
 if(entity==='item'){
  unit(draft.base_unit_id);if(!['raw','intermediate','finished'].includes(draft.kind)||!['stock','direct'].includes(draft.consumption_mode)||typeof draft.is_sellable!=='boolean'||draft.kind==='raw'&&draft.consumption_mode!=='stock'||draft.kind!=='finished'&&draft.is_sellable)fail('Jenis barang, penjualan, dan pemakaian stok belum sesuai.');
  if(existing&&existing.base_unit_id!==draft.base_unit_id)fail('Satuan dasar barang tersimpan tidak dapat diganti melalui formulir. Gunakan konversi pembelian.');
  if(draft.kind==='finished'&&draft.consumption_mode==='stock'&&catalog.recipes.some(row=>row.product_id===(draft.product_id||key)&&row.is_active))fail('Nonaktifkan resep produk jual terlebih dahulu sebelum memakai stok barang jadi.');
  const product_id=id(draft.product_id||key,'ID barang');if(product_id!==key)fail('ID barang harus mengikuti produk yang dipilih.');
  const legacy=!existing&&catalog.legacy_products?.find(row=>row.id===product_id),baseUnit=catalog.units.find(row=>row.id===draft.base_unit_id);if(legacy&&![baseUnit?.code,baseUnit?.name].some(value=>String(value||'').trim().toLocaleLowerCase('id-ID')===String(legacy.unit||'Pcs').trim().toLocaleLowerCase('id-ID')))fail('Satuan dasar produk lama harus mengikuti satuan yang tersimpan. Tambahkan satuan yang sesuai terlebih dahulu; konversi kemasan diatur terpisah.');
  const seen=new Set(),purchase_units=(draft.purchase_units||[]).map(row=>{unit(row.unit_id);if(seen.has(row.unit_id))fail('Konversi satuan pembelian ganda.');seen.add(row.unit_id);return {unit_id:row.unit_id,conversion:decimal(row.conversion,'Konversi',{positive:true})};});
  return {id:key,product_id,name:text(draft.name,'Nama barang'),kind:draft.kind,is_sellable:draft.is_sellable,base_unit_id:draft.base_unit_id,purchase_units:normalizeItemConversions({...draft,purchase_units},catalog.units,existing),low_stock:decimal(draft.low_stock??'0','Batas stok minimum'),consumption_mode:draft.consumption_mode};
 }
 if(entity==='recipe'){
  const product=catalog.items.find(row=>row.product_id===draft.product_id);if(!product||product.kind==='raw')fail('Pilih barang jadi atau barang setengah jadi.');
  if(product.kind==='finished'&&product.consumption_mode==='stock')fail('Produk jual dengan stok dipantau tidak dapat memakai resep. Ubah cara pemakaian secara eksplisit terlebih dahulu.');
  if(!Array.isArray(draft.components)||!draft.components.length||draft.components.length>500)fail('Isi 1–500 komponen resep.');
  const seen=new Set();const components=draft.components.map(row=>{const component=catalog.items.find(item=>item.product_id===row.product_id);if(!component||component.product_id===product.product_id||seen.has(row.product_id))fail('Komponen resep tidak tersedia, berulang, atau menunjuk dirinya sendiri.');seen.add(row.product_id);const conversion=inventoryConversion(component,row.unit_id,catalog);const waste_percent=decimal(row.waste_percent??'0','Susut');if(parseInventoryDecimal(waste_percent)>100000000n)fail('Susut harus 0–100%.');return {product_id:component.product_id,qty:decimal(row.qty,'Jumlah bahan',{positive:true}),unit_id:row.unit_id,conversion,waste_percent};});
  const modifierKeys=new Set(),modifiers=(draft.modifiers||[]).map(modifier=>{
   const group=(catalog.extra_groups||[]).find(row=>row.id===modifier.extra_group_id),option=group?.options?.find(row=>row.name===modifier.option_name),modifierKey=`${modifier.extra_group_id}:${modifier.option_name}`;
   if(!option||modifierKeys.has(modifierKey)||!Array.isArray(modifier.components)||!modifier.components.length)fail('Pilihan ekstra belum valid, berulang, atau belum memiliki bahan.');modifierKeys.add(modifierKey);
   const extraSeen=new Set();return {extra_group_id:group.id,option_name:option.name,components:modifier.components.map(row=>{const item=catalog.items.find(value=>value.product_id===row.product_id);if(!item||item.product_id===product.product_id||extraSeen.has(item.product_id))fail('Bahan ekstra tidak valid atau ganda.');extraSeen.add(item.product_id);const waste_percent=decimal(row.waste_percent??'0','Susut bahan ekstra');if(parseInventoryDecimal(waste_percent)>100000000n)fail('Susut bahan ekstra harus 0–100%.');return {product_id:item.product_id,qty:decimal(row.qty,'Jumlah bahan ekstra',{positive:true}),unit_id:row.unit_id,conversion:inventoryConversion(item,row.unit_id,catalog),waste_percent};})};
  });
  const record={id:key,product_id:product.product_id,name:text(draft.name,'Nama resep'),yield_qty:decimal(draft.yield_qty,'Hasil resep',{positive:true}),components,modifiers,is_active:draft.is_active===true};
  if(record.is_active&&catalog.capability?.whole_base_quantity&&product.consumption_mode==='direct'){
   const scale=1000000n,yieldQty=parseInventoryDecimal(record.yield_qty);
   for(const row of [...record.components,...record.modifiers.flatMap(modifier=>modifier.components)]){
    const numerator=parseInventoryDecimal(row.qty)*parseInventoryDecimal(row.conversion)*(100n*scale+parseInventoryDecimal(row.waste_percent));
    if(numerator%(100n*scale*scale*yieldQty)!==0n)fail('Pemakaian bahan per porsi setelah susut harus bulat dalam satuan dasar. Gunakan satuan lebih kecil seperti gram atau ml.');
   }
  }
  const recipes=[...catalog.recipes.filter(row=>row.id!==key),record],byProduct=new Map(recipes.filter(row=>row.is_active).map(row=>[row.product_id,row]));
  if(byProduct.size!==recipes.filter(row=>row.is_active).length)fail('Produk ini sudah memiliki resep aktif. Ubah resep yang ada atau nonaktifkan lebih dahulu.');
  const depthById=new Map(),path=new Set();
  function visit(productId){
   if(path.has(productId))fail('Resep membentuk lingkaran. Pilih komponen lain.');
   if(path.size>=20)fail('Resep melebihi 20 tingkat.');
   if(depthById.has(productId))return depthById.get(productId);
   path.add(productId);const recipe=byProduct.get(productId);let depth=1;
   for(const row of [...(recipe?.components||[]),...(recipe?.modifiers||[]).flatMap(value=>value.components)])depth=Math.max(depth,1+visit(row.product_id));
   if(depth>20)fail('Resep melebihi 20 tingkat.');
   path.delete(productId);depthById.set(productId,depth);return depth;
  }
  for(const productId of byProduct.keys())visit(productId);
  return record;
 }
 fail('Jenis pengaturan persediaan tidak didukung.');
}
export function inventoryConversion(item,unitId,catalog){
 if(!catalog.units.some(row=>row.id===unitId&&row.is_active))fail('Satuan tidak tersedia.');
 if(unitId===item.base_unit_id)return '1.000000';
 const match=item.purchase_units.find(row=>row.unit_id===unitId);if(!match)fail('Konversi satuan belum disimpan untuk barang ini.');return decimal(match.conversion,'Konversi',{positive:true});
}
export function inventoryDocumentDraft(draft,catalog,{documentId,createdAt,sourceDocument}={}){
 if(!catalog?.supported||!catalog.enabled)fail('Persediaan belum aktif pada outlet ini.');
 if(!UUID.test(catalog.snapshot_id||'')||!Number.isFinite(Date.parse(catalog.create_until))||Date.parse(catalog.create_until)<=Date.now())fail('Pengaturan transaksi kedaluwarsa. Muat ulang persediaan sebelum membuat dokumen.');
 const kinds=['purchase','receive','opening','count','return','correction','payment','production','reversal'];if(!kinds.includes(draft.kind))fail('Jenis dokumen belum sesuai.');
 const referenceRequired=['receive','return','correction','payment','reversal'].includes(draft.kind),reference_id=draft.reference_id? id(draft.reference_id,'Dokumen asal',true):null;if(referenceRequired&&!reference_id)fail('Pilih dokumen asal.');
 if(!Number.isFinite(Date.parse(draft.effective_at)))fail('Tanggal efektif belum valid.');const effective_at=new Date(draft.effective_at).toISOString();
 const lines=(draft.lines||[]).map(row=>{
  const item=catalog.items.find(value=>value.product_id===row.product_id);if(!item)fail('Barang tidak tersedia.');
  const qty=decimal(row.qty,'Jumlah',{positive:!['count','opening'].includes(draft.kind)});
  const source_line_id=row.source_line_id?id(row.source_line_id,'Baris asal',true):null;
  const line={id:id(row.id,'ID baris',true),source_line_id,product_id:item.product_id,qty,unit_id:row.unit_id,conversion:source_line_id&&['receive','return'].includes(draft.kind)?decimal(row.conversion,'Konversi faktur',{positive:true}):inventoryConversion(item,row.unit_id,catalog)};
  if(['purchase','opening','correction'].includes(draft.kind))line.unit_cost=parseCost(String(row.unit_cost??'0'));
  if(['purchase','correction'].includes(draft.kind)){line.received_qty=decimal(row.received_qty??row.qty,'Jumlah diterima');if(parseInventoryDecimal(line.received_qty)>parseInventoryDecimal(qty))fail('Jumlah diterima melebihi jumlah faktur.');}
  if(['count','opening'].includes(draft.kind)){line.expected_qty=decimal(row.expected_qty,'Saldo sistem',{signed:true});if(row.unit_id!==item.base_unit_id)fail('Saldo awal dan opname memakai satuan dasar.');}
  if(catalog.capability?.whole_base_quantity){
   const conversion=parseInventoryDecimal(line.conversion);
   for(const amount of [line.qty,line.received_qty])if(amount!==undefined&&parseInventoryDecimal(amount)*conversion%1000000000000n!==0n)
    fail('Jumlah dalam satuan dasar harus bulat. Gunakan satuan lebih kecil seperti gram atau ml.');
  }
  if(draft.kind==='production'&&row.role)line.role=row.role;
  return line;
 });
 if(lines.length>500||!['payment','reversal','production'].includes(draft.kind)&&!lines.length||new Set(lines.map(row=>row.id)).size!==lines.length)fail('Isi 1–500 baris dengan identitas unik.');
 if(['count','opening'].includes(draft.kind)&&new Set(lines.map(row=>row.product_id)).size!==lines.length)fail('Barang yang sama cukup dihitung sekali dalam satu dokumen.');
 const record={version:2,outlet_id:catalog.outlet_id,document_id:id(documentId||draft.document_id,'ID dokumen',true),kind:draft.kind,snapshot_id:catalog.snapshot_id,config_version:catalog.config_version,created_at:createdAt||draft.created_at||new Date().toISOString(),effective_at,reference_id,sale_id:null,order_id:null,supplier_id:draft.supplier_id||null,invoice_number:draft.invoice_number?text(draft.invoice_number,'Nomor faktur',100):null,due_date:draft.due_date||null,reason:text(draft.reason,'Keterangan',1000,!['opening','count','return','correction','reversal'].includes(draft.kind)),lines,discount:money(draft.discount),tax:money(draft.tax),tax_recoverable:draft.tax_recoverable===true,freight:money(draft.freight)};
 if(['purchase','correction'].includes(draft.kind)&&(!catalog.suppliers.some(row=>row.id===record.supplier_id&&row.is_active)||!record.invoice_number))fail('Pilih pemasok aktif dan isi nomor faktur.');
 if(record.due_date&&(!/^\d{4}-\d{2}-\d{2}$/.test(record.due_date)||!Number.isFinite(Date.parse(record.due_date))))fail('Tanggal jatuh tempo belum valid.');
 if(draft.payment&&Number(draft.payment.amount)>0){const amount=money(draft.payment.amount);if(!['cash','bank','card','other'].includes(draft.payment.method))fail('Metode pembayaran belum valid.');if(draft.payment.method==='cash')fail('Pembayaran kas laci dilakukan melalui POS dengan shift aktif. Pilih bank, kartu, atau sumber lain di dashboard.');record.payment={amount,method:draft.payment.method,reference:text(draft.payment.reference,'Referensi pembayaran',100,true),shift_id:null};if(Object.hasOwn(draft.payment,'direction')){if(!['in','out'].includes(draft.payment.direction)||draft.payment.direction==='in'&&draft.kind!=='payment')fail('Arah pembayaran pemasok belum sesuai.');record.payment.direction=draft.payment.direction;}}
 if(draft.kind==='payment'&&!record.payment)fail('Isi nominal pembayaran lebih dari nol.');
 if(draft.kind==='production'){
  const recipe=catalog.recipes.find(row=>row.id===draft.recipe_id&&row.is_active);if(!recipe||!catalog.recipes_enabled)fail('Pilih resep aktif dan aktifkan resep terlebih dahulu.');
  record.recipe={id:recipe.id,version:recipe.version,snapshot:structuredClone(recipe)};
  record.production={planned_qty:decimal(draft.planned_qty,'Hasil rencana',{positive:true}),actual_qty:decimal(draft.actual_qty,'Hasil aktual'),waste_qty:decimal(draft.waste_qty??'0','Produk susut')};
 }
 if(!record.reason)delete record.reason;
 try{return normalizeDoc(record,catalog,{now:Date.now(),sourceDocument});}catch(error){fail(error.message);}
}
export const pendingInventoryOperation=(user,outlet)=>{const row=pending.get(`${user?.id}:${outlet?.id}`);if(row)return structuredClone(row.request);try{const record=peekInventoryJournal(user?.id,outlet?.id);return record?.state==='pending'?structuredClone(record.request):null;}catch{return null;}};
export function inventoryRecoveryState(user,outlet){try{if(!user?.id||outlet?.merchant_id!==user.id||outlet.is_deleted!==false)fail('Akun owner atau outlet belum sesuai.');const record=peekInventoryJournal(user.id,outlet.id);return {pending:record?.state==='pending',error:null};}catch(error){return {pending:false,error:inventoryError(error)};}}
async function mutate(client,user,outlet,request,signal){
 if(!user?.id||outlet?.merchant_id!==user.id||outlet.is_deleted!==false)fail('Akun owner atau outlet belum sesuai.');
 abort(signal);
 const durable=await beginInventoryJournal(user.id,outlet.id,request),key=`${user.id}:${outlet.id}`,old=pending.get(key);
 if(old&&inventorySignature(old.request)!==inventorySignature(request))fail('Permintaan sebelumnya belum terkonfirmasi. Periksa kembali permintaan yang sama dahulu.');
 if(old?.busy)fail('Permintaan persediaan sedang diperiksa.');
 const entry=old||{request:structuredClone(durable.request),busy:false};pending.set(key,entry);entry.busy=true;
 try{await verifyOwner(client,user,outlet,signal);const result=await rpc(client,entry.request.rpc,entry.request.args,signal);if(result?.version!==2||result.operation_id!==entry.request.args.p_operation_id||typeof result.replayed!=='boolean')fail('Konfirmasi persediaan belum sesuai. Periksa permintaan yang sama.');
  if(entry.request.rpc==='vora_inventory_activate'){
   const {p_expected_version,p_recipes_enabled}=entry.request.args;
   if(result.config_version!==p_expected_version+1||result.record?.version!==result.config_version||result.record.enabled!==true||result.record.recipes_enabled!==p_recipes_enabled)
    fail('Hasil aktivasi belum terkonfirmasi. Periksa permintaan yang sama.');
  }else if(entry.request.rpc==='vora_inventory_save'){
   const expected=entry.request.args.p_record;if(!object(result.record)||!Number.isSafeInteger(result.config_version)||Object.entries(expected).some(([field,value])=>inventorySignature(value)!==inventorySignature(result.record[field])))fail('Pengaturan yang dikonfirmasi berbeda. Periksa permintaan yang sama.');
   if(entry.request.args.p_entity!=='settings'&&(result.record.id!==expected.id||result.record.version!==entry.request.args.p_expected_version+1))fail('Versi pengaturan yang dikonfirmasi berbeda.');
  }else if(entry.request.rpc==='vora_inventory_post'){
   const expected=entry.request.args.p_document;if(result.document_id!==expected.document_id||!['posted','partial','paid','unpaid','reversed'].includes(result.status)||!Array.isArray(result.balances)||!Array.isArray(result.movements)||!Array.isArray(result.cost_adjustments)||!Number.isSafeInteger(result.document_version))fail('Konfirmasi dokumen persediaan belum lengkap.');
   for(const row of result.balances){own(row,outlet.id);parseInventoryDecimal(row.qty);parseInventoryDecimal(row.unit_cost,{signed:false});if(!Number.isSafeInteger(row.value))fail('Nilai saldo yang dikonfirmasi belum valid.');}
  }else if(entry.request.rpc==='vora_inventory_product_save'){
   if(result.product?.id!==entry.request.args.p_product.id||result.product.outlet_id!==outlet.id)fail('Konfirmasi produk belum cocok dengan catatan pemulihan.');
  }else fail('Jenis permintaan pemulihan tidak valid.');
  finishInventoryJournal(user.id,outlet.id,entry.request.args.p_operation_id);pending.delete(key);return result;}
 catch(error){if(['22023','PT409','40001','23505'].includes(error?.code)||inventoryEntitlementRejected(error)||(entry.request.rpc==='vora_inventory_activate'&&error?.code==='42501'&&error.message==='Aktivasi inventori memerlukan langganan aktif.')){rejectInventoryJournal(user.id,outlet.id,entry.request.args.p_operation_id);pending.delete(key);}throw error;}
 finally{entry.busy=false;}
}
export async function saveInventoryEntity(client,user,outlet,entity,draft,existing,catalog,operationId,signal){
 id(operationId,'ID permintaan',true);const record=inventoryEntityDraft(entity,draft,catalog,existing),expected=entity==='settings'?catalog.config_version:existing?.version||0;
 if(catalog.outlet_id!==outlet.id||catalog.actor_id&&catalog.actor_id!==user.id)fail('Pengaturan tidak sesuai dengan akun atau outlet saat ini.');
 if(catalog.capability?.full_inventory===false||(catalog.capability?.full_inventory===true&&entity==='settings')){
  if(entity!=='settings'||!record.enabled)fail('Aktifkan persediaan untuk outlet ini terlebih dahulu.');
  return mutate(client,user,outlet,{rpc:'vora_inventory_activate',args:{p_outlet_id:outlet.id,p_operation_id:operationId,p_expected_version:version(expected),p_recipes_enabled:record.recipes_enabled}},signal);
 }
 return mutate(client,user,outlet,{rpc:'vora_inventory_save',args:{p_outlet_id:outlet.id,p_operation_id:operationId,p_expected_version:version(expected),p_entity:entity,p_record:record}},signal);
}
export async function postInventoryDocument(client,user,outlet,document,operationId,signal){
 if(document.outlet_id!==outlet.id)fail('Dokumen bukan milik outlet ini.');id(operationId,'ID permintaan',true);
 const result=await mutate(client,user,outlet,{rpc:'vora_inventory_post',args:{p_outlet_id:outlet.id,p_operation_id:operationId,p_document:structuredClone(document)}},signal);
 if(result.document_id!==document.document_id||!['posted','partial','paid','unpaid','reversed'].includes(result.status)||!Array.isArray(result.balances)||!Array.isArray(result.movements)||!Array.isArray(result.cost_adjustments))fail('Konfirmasi dokumen persediaan belum lengkap.');return result;
}
export async function retryInventoryOperation(client,user,outlet,signal){const stored=await readInventoryJournal(user?.id,outlet?.id),request=stored?.request||pendingInventoryOperation(user,outlet);if(!request)fail('Tidak ada permintaan yang tertunda.');return mutate(client,user,outlet,request,signal);}
