// This workbook is restricted to the pilot Products route. Majoo documents are read-only.
import { readMigrationXmlParts } from './dashboard-product-workbook.js';
import { unitEditorAllowed, unitEditorContext, unitEditorRows, prepareUnitDraft } from './dashboard-multi-unit-model.js';
import { normalizeInventoryDecimal, parseInventoryDecimal, divideInventoryDecimals } from './dashboard-lib-inventoryV2.js';

const fields = ['Nama produk', ...Array.from({length:5}, (_, i) => ['Kode satuan', 'Isi dalam tingkat sebelumnya', 'Harga jual', 'SKU'].map(s => s+' #'+(i+1))).flat(),
  'ID produk VORA', 'Versi barang', 'Versi satuan', 'Versi produk'];
const fail = message => { throw new Error(message); };
const clean = value => typeof value === 'string' ? value.trim() : value;
const numberText = value => String(value).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
const missing = value => value == null || value === '';
const maxRows = 500;
function scoped(data) {
  if (!data?.outletId || data.inventorySetup?.outlet_id !== data.outletId ||
      data.products.some(p => p.outlet_id !== data.outletId) || !data.inventorySetup.multi_unit_enabled) fail('Katalog satuan dari outlet ini belum tersedia.');
}
const revisions = context => [context.item.version, context.catalog.catalog_version || 0, context.product.updated_at || ''];
function eligibleProducts(data) {
  return data.products.filter(product => unitEditorAllowed(data, data.outletId, product.id));
}
export function unitWorkbookParts(data) {
  scoped(data);
  const count = eligibleProducts(data).length;
  return Array.from({length:Math.ceil(count / maxRows)}, (_, index) => ({
    number:index + 1, first:index * maxRows + 1, last:Math.min((index + 1) * maxRows, count),
  }));
}
export async function createUnitWorkbook(data, mode, part) {
  scoped(data);
  if (!['tambah','ubah'].includes(mode)) fail('Jenis template satuan tidak sesuai.');
  let products = [];
  if (mode === 'ubah') {
    const eligible = eligibleProducts(data);
    const count = Math.ceil(eligible.length / maxRows);
    if (!count) fail('Belum ada produk yang dapat diubah melalui template satuan.');
    if (part === undefined && count > 1) fail('Pilih bagian katalog yang ingin diunduh.');
    const number = part === undefined ? 1 : part;
    if (!Number.isInteger(number) || number < 1 || number > count) fail('Bagian katalog tidak tersedia.');
    products = eligible.slice((number - 1) * maxRows, number * maxRows);
  }
  const { Workbook } = await import('./dashboard-vendor-excel-workbook.js');
  const workbook = new Workbook(), sheet = workbook.addWorksheet('Satuan VORA');
  sheet.columns = fields.map((label, i) => ({width: i === 0 ? 35 : label.startsWith('Isi') ? 24 : 19,
    style:{numFmt:label.startsWith('SKU') || label.startsWith('Kode') ? '@' : 'General'}}));
  sheet.addRows([['VORA_UNIT_XLSX_1',mode],['Outlet',data.outletId],['Konfigurasi satuan',data.inventorySetup.config_version], fields]);
  for (const product of products) {
    const context = unitEditorContext(data,product,{readOnlyIndex:true}), row = [product.name];
    let previous = '1.000000';
    for (const tier of unitEditorRows(context)) {
      if (parseInventoryDecimal(tier.quantity_in_previous)*parseInventoryDecimal(previous)!==parseInventoryDecimal(tier.conversion)*1000000n) {
        fail(product.name+' memiliki faktor yang belum dapat diwakili tepat sebagai rasio antartingkat.');
      }
      row.push(context.units.find(u=>u.id===tier.unit_id).code, tier.quantity_in_previous, tier.price, tier.sku || '');
      previous=tier.conversion;
    }
    while (row.length < 21) row.push('');
    sheet.addRow([...row, product.id, ...revisions(context)]);
  }
  sheet.views = [{state:'frozen', xSplit:1, ySplit:4}];
  sheet.getRow(4).height = 40;
  sheet.getRow(4).eachCell(cell => {
    cell.font = {bold:true,color:{argb:'FFFFFFFF'}};
    cell.fill = {type:'pattern',pattern:'solid',fgColor:{argb:'FF145344'}};
    cell.alignment = {vertical:'middle',wrapText:true};
  });
  const guide = workbook.addWorksheet('Petunjuk');
  guide.columns = [{width:29},{width:115}];
  guide.addRows([['Template satuan',mode],
    ['Tingkat 1','Isi kode satuan dasar, isi 1, harga jual dalam rupiah bulat dan SKU sebagai teks.'],
    ['Tingkat 2 sampai 5','Isi jumlah dalam satuan tepat di sebelah kiri. Contoh pcs → lusin (12) → dus (2) berarti 24 pcs/dus.'],
    ['Harga tiap tingkat','Masukkan harga jual sebenarnya, termasuk 0 jika gratis. Harga kemasan dapat berbeda dari kelipatan harga dasar.'],
    ['Produk lama','Sisakan produk yang akan diperiksa. ID, nama, SKU dasar, dan kolom versi harus tetap. Tinjau perubahan di editor per produk.'],
    ['Produk baru','Template tambah hanya memeriksa rencana produk baru. Harga grup, saldo stok, dan HPP tidak diimpor melalui template ini.'],
    ['Ukuran file','Maksimal 500 produk per pratinjau template VORA. Kode satuan harus sudah terdaftar pada outlet.']]);
  const units=workbook.addWorksheet('Kode satuan');
  units.columns=[{width:26},{width:35}];units.addRow(['Kode satuan','Nama']);
  data.inventorySetup.units.filter(u=>u.is_active!==false).forEach(u=>units.addRow([u.code,u.name]));
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

const children = node => Array.from(node.childNodes).filter(n => n.nodeType === 1);
const tags = (node,name) => Array.from(node.getElementsByTagNameNS('*',name));
const xmlDoc = text => {
  if (!text) fail('Struktur file Excel belum lengkap.');
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (!doc.documentElement || tags(doc,'parsererror').length) fail('XML file Excel tidak valid.');
  return doc;
};
const F = Symbol('formula');
function literalRows(parts) {
  const book = xmlDoc(parts.get('xl/workbook.xml'));
  const sheet = tags(book,'sheet').filter(s => ['Satuan VORA','Template Impor Produk','Template Ubah Produk'].includes(s.getAttribute('name')));
  if (sheet.length !== 1) fail('Pilih template satuan VORA atau template produk Majoo yang didukung.');
  const rels = xmlDoc(parts.get('xl/_rels/workbook.xml.rels'));
  const rel = tags(rels,'Relationship').find(r=>r.getAttribute('Id')===sheet[0].getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id'));
  const target = rel?.getAttribute('Target') || '';
  if (!/^(?:\/xl\/)?worksheets\/sheet\d+\.xml$/.test(target) || rel.getAttribute('TargetMode')==='External') fail('Lokasi sheet produk tidak sesuai.');
  const strings = parts.has('xl/sharedStrings.xml') ? tags(xmlDoc(parts.get('xl/sharedStrings.xml')),'si').map(node=>tags(node,'t').map(t=>t.textContent).join('')) : [];
  const doc = xmlDoc(parts.get(target.startsWith('/') ? target.slice(1) : 'xl/'+target)), rows = new Map();
  const rowElements = tags(doc,'row');
  if (rowElements.length>6000) fail('Pratinjau mendukung hingga 5.000 produk per file Majoo.');
  let count=0;
  for (const row of rowElements) {
    const line=Number(row.getAttribute('r'));
    if (!Number.isInteger(line)||line<1||line>10000||rows.has(line)) fail('Nomor baris Excel rusak atau berulang.');
    const cells=[];
    for (const c of children(row)) {
      if (c.localName!=='c') continue;
      if (++count>270000) fail('Sheet produk melebihi batas pratinjau.');
      const addr=/^([A-Z]{1,3})(\d+)$/.exec(c.getAttribute('r'));
      if (!addr || Number(addr[2])!==line) fail('Alamat sel Excel tidak sesuai.');
      const col=Array.from(addr[1]).reduce((n,l)=>n*26+l.charCodeAt(0)-64,0)-1;
      const nodes=children(c);
      if (col>=256 || cells[col]!==undefined) fail('Kolom Excel berulang atau melebihi batas.');
      const type=c.getAttribute('t'), raw=nodes.find(n=>n.localName==='v')?.textContent;
      if (nodes.some(n=>n.localName==='f')) cells[col]=F;
      else if (type==='s') {
        if(raw===undefined || !/^\d+$/.test(raw) || strings[Number(raw)]===undefined) fail('Teks Excel belum lengkap.');
        cells[col]=strings[Number(raw)];
      } else if (type==='inlineStr') cells[col]=tags(c,'t').map(t=>t.textContent).join('');
      else if (raw!==undefined && raw!=='') cells[col]=type==='str' ? raw : (!type || type==='n') && Number.isFinite(Number(raw)) ? Number(raw) : F;
    }
    if (cells.some(v=>!missing(v))) rows.set(line,cells);
  }
  return {name:sheet[0].getAttribute('name'), rows};
}
function inspectMajoo(name, rows) {
  const labels=(rows.get(4)||[]).map(v=>String(v??'').trim().replace(/\*/g,''));
  const pos = text => {const matches=labels.flatMap((v,i)=>v===text?[i]:[]); if(matches.length!==1)fail('Kolom Majoo tidak sesuai: '+text); return matches[0];};
  const names=labels.flatMap((v,i)=>/^Nama Produk(?: \(max 255 karakter\))?$/.test(v)?[i]:[]);
  if(names.length!==1)fail('Nama produk Majoo tidak ditemukan.');
  const cols=Array.from({length:5},(_,i)=>{const n=i+1;return {code:pos('Satuan #'+n), price:pos('Harga Jual Satuan #'+n), cost:pos('Harga Beli Satuan #'+n), sku:pos('SKU Satuan #'+n), min:pos('Minimum Transaksi Penjualan Satuan #'+n), factor:i?pos('Konversi #'+n):null};});
  const records=[],issues=[],seen=new Set(),depth=[0,0,0,0,0];let independentPrices=0,independentCosts=0;
  const val=v=>v==='-'||missing(clean(v))?'':clean(v);
  for(const [line,cells] of rows){
    if(line<5)continue;
    const productName=val(cells[names[0]]);if (!productName && !cols.some(c=>val(cells[c.code]))) continue;
    if(records.length+issues.length>=5000)fail('Maksimal 5.000 produk per file Majoo.');
    try{
      if(typeof productName!=='string'||!productName)fail('Nama produk belum terisi.');
      const tiers=[];let gap=false;const codes=new Set(),skus=new Set();
      for(const col of cols){
        const unit=val(cells[col.code]), values=['price','cost','sku','min',...(col.factor===null?[]:['factor'])].map(k=>val(cells[col[k]]));
        if(!unit && values.every(missing)){gap=true;continue;}
        if(typeof unit!=='string'||!unit||gap||codes.has(unit.toLowerCase()))fail('Urutan/kode satuan salah atau berulang.');
        codes.add(unit.toLowerCase());
        if(values.includes(F))fail('Ada rumus pada data satuan. Salin sebagai nilai sebelum dinilai.');
        const [price,cost,sku,min]=values, factor=col.factor===null?'1':values[4];
        if(missing(price)||!/^\d+$/.test(String(price))||Number(price)>1e12)fail('Harga jual satuan belum valid.');
        if(!missing(cost)&&(!/^\d+(?:\.\d{1,6})?$/.test(String(cost))||Number(cost)>1e12))fail('Harga beli satuan belum valid.');
        const baseFactor=normalizeInventoryDecimal(String(factor),{positive:true});
        if(!missing(min))normalizeInventoryDecimal(String(min),{positive:true});
        if(typeof sku!=='string')fail('Formatkan SKU sebagai teks agar angka nol di depan terjaga.');
        if(sku&&(seen.has(sku.toLowerCase())||skus.has(sku.toLowerCase())))fail('SKU berulang di file.');
        if(sku)skus.add(sku.toLowerCase());
        const ratio=tiers.length?divideInventoryDecimals(baseFactor,tiers.at(-1).factor):'1.000000';
        if(tiers.length&&parseInventoryDecimal(ratio)*parseInventoryDecimal(tiers.at(-1).factor)!==parseInventoryDecimal(baseFactor)*1000000n)fail('Konversi antar tingkat belum dapat diwakili tepat dalam enam desimal.');
        tiers.push({code:unit,price:Number(price),cost:missing(cost)?null:Number(cost),factor:baseFactor,ratio,sku});
      }
      if(!tiers.length)fail('Satuan dasar wajib diisi.');
      for(const sku of skus)seen.add(sku);
      tiers.forEach((t,i)=>{depth[i]++;if(i&&parseInventoryDecimal(t.factor)*BigInt(tiers[0].price)!==BigInt(t.price)*1000000n)independentPrices++;
        if(i&&t.cost!==null&&tiers[0].cost!==null&&parseInventoryDecimal(String(t.cost))*1000000n!==parseInventoryDecimal(t.factor)*parseInventoryDecimal(String(tiers[0].cost)))independentCosts++;});
      records.push({line,name:productName,tiers});
    }catch(error){issues.push({line,message:error.message});}
  }
  if(!records.length&&!issues.length)fail('Template Majoo belum berisi produk.');
  return {mode:'majoo',source:name,records,issues,depth,independentPrices,independentCosts};
}

export async function previewUnitWorkbook(data,bytes) {
  scoped(data);
  const {name,rows}=literalRows(await readMigrationXmlParts(bytes));
  if(name!=='Satuan VORA')return inspectMajoo(name,rows);
  const mode=rows.get(1)?.[1];
  if(rows.get(1)?.[0]!=='VORA_UNIT_XLSX_1'||!['ubah','tambah'].includes(mode)||rows.get(2)?.[1]!==data.outletId) fail('Versi template atau outlet berbeda. Unduh template dari outlet ini.');
  if(rows.get(3)?.[1]!==data.inventorySetup.config_version)fail('Konfigurasi satuan telah berubah. Unduh template terbaru.');
  const headers=rows.get(4)||[];
  if(headers.length!==fields.length||fields.some((v,i)=>v!==headers[i]))fail('Judul kolom template satuan berubah.');
  const lines=Array.from(rows).filter(([n])=>n>=5);
  if(!lines.length||lines.length>maxRows)fail('Isi 1 sampai 500 produk per file template satuan.');
  const records=[],issues=[],ids=new Set(),skus=new Set();
  const units=data.inventorySetup.units;
  for(const [line,cells] of lines){
    try{
      if(cells.some(v=>v===F)||cells.slice(fields.length).some(v=>!missing(v)))fail('Gunakan nilai biasa dan kolom yang tersedia.');
      const name=clean(cells[0]);
      if(typeof name!=='string'||!name||name.length>255)fail('Nama produk belum valid.');
      const id=cells[21];
      if(mode==='tambah'&&cells.slice(21).some(v=>!missing(v)))fail('Template tambah tidak menerima identitas produk lama.');
      if(mode==='ubah'&&(!id||ids.has(id)||!data.products.some(p=>p.id===id)))fail('ID produk kosong, berulang, atau tidak dikenal di outlet.');
      const context=mode==='ubah'?unitEditorContext(data,data.products.find(p=>p.id===id),{readOnlyIndex:true}):null;
      if(context&&(context.product.name!==name||revisions(context).some((value,i)=>String(value)!==String(cells[i+22]??''))))fail('Produk atau versi telah berubah. Unduh template terbaru.');
      const existing=context?unitEditorRows(context):[], rows=[], tiers=[];
      let gap=false;
      for(let i=0;i<5;i++){
        const [code,ratio,price,sku]=Array.from({length:4},(_,j)=>clean(cells[1+4*i+j])??'');
        if([code,ratio,price,sku].every(missing)){gap=true;continue;}
        const unit=units.find(u=>u.is_active!==false&&u.code.toLowerCase()===String(code).toLowerCase());
        if(!unit||gap)fail('Kode atau urutan satuan tidak dikenali pada tingkat '+(i+1)+'.');
        if(i===0&&normalizeInventoryDecimal(String(ratio),{positive:true})!=='1.000000')fail('Isi satuan dasar harus 1.');
        if(typeof sku!=='string')fail('SKU wajib berformat teks.');
        const old=existing.find(r=>r.unit_id===unit.id);
        rows.push({unit_id:unit.id,quantity_in_previous:String(ratio),price,sku,min_qty:old?.min_qty||'1',step_qty:old?.step_qty||'1',group_prices:old?.group_prices||[]});
        tiers.push({code:unit.code,sku,price,ratio});
      }
      if(!rows.length)fail('Satuan dasar wajib diisi.');
      if(existing.some(r=>!rows.some(n=>n.unit_id===r.unit_id)))fail('Gunakan editor satuan untuk menghapus satuan lama.');
      const provisional='preview-'+line;
      const draft=prepareUnitDraft(context||{product:{id:provisional,sku:rows[0].sku,price:rows[0].price},item:{id:provisional,product_id:provisional,version:1,base_unit_id:rows[0].unit_id,purchase_units:[]},catalog:{},units,priceGroups:[],allProducts:data.products,allCatalogs:data.multiUnitCatalogs,outletId:data.outletId},rows);
      const keys=rows.map(r=>r.sku.toLowerCase()).filter(Boolean);
      if(keys.some(key=>skus.has(key)))fail('SKU berulang antarproduk pada file.');
      keys.forEach(key=>skus.add(key));ids.add(id);
      tiers.forEach((tier,i)=>tier.factor=draft.item.purchase_units.find(u=>u.unit_id===rows[i].unit_id).conversion);
      records.push({id,name,line,tiers,rows});
    }catch(error){issues.push({line,message:error.message});}
  }
  return {mode,records,issues};
}
export { numberText };
