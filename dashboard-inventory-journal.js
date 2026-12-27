// Functional request recovery only. Keys are owner + outlet scoped; this module
// never enumerates storage, stores authentication material, or clears other keys.
const PREFIX='vora.inventory.request.v2:';
const RPCS=['vora_inventory_activate','vora_inventory_save','vora_inventory_post','vora_inventory_product_save'];
const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const fail=message=>{throw new TypeError(message);};
const key=(owner,outlet)=>{if(typeof owner!=='string'||!owner||typeof outlet!=='string'||!outlet)fail('Sesi owner dan outlet belum valid.');return `${PREFIX}${encodeURIComponent(owner)}:${encodeURIComponent(outlet)}`;};
function storage(){try{const value=globalThis.localStorage;if(!value||typeof value.getItem!=='function'||typeof value.setItem!=='function'||typeof value.removeItem!=='function')throw Error();return value;}catch{fail('Penyimpanan pemulihan tidak tersedia. Izinkan penyimpanan browser sebelum mencatat dokumen. Belum ada permintaan yang dikirim.');}}
function canonical(value,depth=0){
 if(depth>40)fail('Permintaan persediaan terlalu dalam.');
 if(value===null||typeof value==='string'||typeof value==='boolean'||typeof value==='number'&&Number.isSafeInteger(value))return JSON.stringify(value);
 if(Array.isArray(value)){if(Object.keys(value).length!==value.length||Object.keys(value).some((name,index)=>name!==String(index)))fail('Daftar permintaan belum valid.');return `[${value.map((row,index)=>{if(!Object.getOwnPropertyDescriptor(value,String(index))?.hasOwnProperty('value'))fail('Daftar permintaan belum valid.');return canonical(row,depth+1);}).join(',')}]`;}
 if(!value||typeof value!=='object'||Object.getPrototypeOf(value)!==Object.prototype)fail('Permintaan persediaan belum valid.');
 const keys=Object.keys(value).sort();if(keys.some(name=>!Object.getOwnPropertyDescriptor(value,name)?.hasOwnProperty('value')))fail('Permintaan harus berisi nilai tetap.');if(keys.some(name=>/^(?:password|pin|access_token|refresh_token|authorization|credentials|service_role)$/i.test(name)))fail('Permintaan tidak boleh berisi kredensial.');
 return `{${keys.map(name=>`${JSON.stringify(name)}:${canonical(value[name],depth+1)}`).join(',')}}`;
}
async function digest(request){if(!globalThis.crypto?.subtle)fail('Browser perlu koneksi aman untuk menyimpan permintaan pemulihan.');const bytes=new TextEncoder().encode(canonical(request)),hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));return [...hash].map(byte=>byte.toString(16).padStart(2,'0')).join('');}
function validate(record,owner,outlet){
 if(!record||record.version!==2||record.owner_id!==owner||record.outlet_id!==outlet||!['pending','confirmed'].includes(record.state)||!RPCS.includes(record.request?.rpc)||record.request.args?.p_outlet_id!==outlet||!UUID.test(record.request.args?.p_operation_id||'')||record.operation_id!==record.request.args.p_operation_id||!/^[a-f0-9]{64}$/.test(record.payload_hash||''))fail('Catatan pemulihan belum valid. Jangan membuat permintaan pengganti sebelum catatan ini diperiksa.');
 canonical(record.request);return record;
}
export function peekInventoryJournal(owner,outlet){
 const raw=storage().getItem(key(owner,outlet));if(raw===null)return null;if(raw.length>2*1024*1024)fail('Catatan pemulihan terlalu besar untuk dibaca dengan aman.');
 let value;try{value=JSON.parse(raw);}catch{fail('Catatan pemulihan tidak terbaca. Jangan membuat transaksi pengganti.');}return validate(value,owner,outlet);
}
function persist(record){
 const store=storage(),name=key(record.owner_id,record.outlet_id),serialized=JSON.stringify(record);if(serialized.length>2*1024*1024)fail('Permintaan terlalu besar. Pisahkan menjadi dokumen yang lebih kecil.');
 try{store.setItem(name,serialized);if(store.getItem(name)!==serialized)throw Error();}catch{fail('Browser belum berhasil menyimpan permintaan pemulihan. Belum ada permintaan baru yang dikirim.');}
}
export async function beginInventoryJournal(owner,outlet,request){
 const store=storage(); // This must succeed before an authorization/network read.
 const payload_hash=await digest(request);let existing=peekInventoryJournal(owner,outlet);
 if(existing){
  if(await digest(existing.request)!==existing.payload_hash)fail('Catatan pemulihan berubah. Jangan membuat permintaan pengganti.');
  if(existing.state==='confirmed'){try{store.removeItem(key(owner,outlet));}catch{fail('Konfirmasi sudah diterima, tetapi penyimpanan browser belum dapat dibersihkan.');}if(store.getItem(key(owner,outlet))!==null)fail('Konfirmasi lama belum dapat dibersihkan.');existing=null;}
  else if(existing.payload_hash!==payload_hash)fail('Permintaan sebelumnya belum terkonfirmasi. Periksa permintaan yang sama sebelum membuat dokumen lain.');
 }
 if(existing)return existing;
 const record={version:2,owner_id:owner,outlet_id:outlet,operation_id:request.args?.p_operation_id,payload_hash,request:structuredClone(request),state:'pending',created_at:new Date().toISOString()};
 validate(record,owner,outlet);persist(record);return record;
}
export async function readInventoryJournal(owner,outlet){const record=peekInventoryJournal(owner,outlet);if(record&&await digest(record.request)!==record.payload_hash)fail('Catatan pemulihan berubah. Periksa catatan yang sama sebelum melanjutkan.');return record;}
export function finishInventoryJournal(owner,outlet,operationId){
 const record=peekInventoryJournal(owner,outlet);if(!record)return;if(record.operation_id!==operationId)fail('Identitas konfirmasi berbeda dari catatan pemulihan.');
 persist({...record,state:'confirmed',confirmed_at:new Date().toISOString()});
 try{storage().removeItem(key(owner,outlet));}catch{/* A confirmed marker remains safe to recover on the next page. */}
}
export function rejectInventoryJournal(owner,outlet,operationId){const record=peekInventoryJournal(owner,outlet);if(!record)return;if(record.operation_id!==operationId)fail('Permintaan yang ditolak berbeda dari catatan pemulihan.');try{storage().removeItem(key(owner,outlet));}catch{fail('Penolakan sudah diterima, tetapi catatan pemulihan belum dapat dibersihkan.');}}
