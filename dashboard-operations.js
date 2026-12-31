import { renderOnlineOrderPricing, mountOnlineOrderPricing, renderOnlineOrderSettings, mountOnlineOrderSettings } from '/dashboard-online-order-pricing.js';
import { onlineOrderEntitled, saveOnlineOrderPlatforms, saveOnlineProductPrices } from '/dashboard-operations-data.js';
import { loadOperations, saveProduct, saveExtraGroup, deleteProduct, addCategory, saveStaff, deleteStaff, patchSettings, savePayment, uploadLogo, PAYMENT_TYPES, newId, prepareImportRows, runImport, hasSpecialPricing, hasCommissionPilot } from '/dashboard-operations-data.js';
import { outletDisplayName } from '/dashboard-data.js';
import { createProductWorkbook, productWorkbookParts, readProductWorkbook } from '/dashboard-product-workbook.js';
import { specialPricingShell, mountSpecialPricing } from '/dashboard-special-pricing.js';
import { commissionShell, mountCommissions } from '/dashboard-commissions.js';
import { negotiationConfig, minimumNegotiatedPrice } from '/dashboard-lib-productNegotiation.js';
import { getRegisterCloseSchedule } from '/dashboard-lib-registerCloseSchedule.js';
import { mountProductExtraEditor } from '/dashboard-product-extra-editor.js';
export { loadOperations };
/** Keep the real attached download target alive so WebKit can finish saving. */
export function downloadXlsxFile(bytes, filename) {
  downloadFile(bytes, filename, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Unduh Excel');
}
function downloadFile(content, filename, type, label) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.textContent = label;
  link.setAttribute('aria-hidden', 'true');
  link.tabIndex = -1;
  link.style.position = 'fixed';
  link.style.left = '-10000px';
  document.body.append(link);
  try {
    // Keep this synchronous with the click that initiated the export.
    link.click();
  } finally {
    // WebKit can consume the target after the event returns. Do not revoke early.
    setTimeout(() => { link.remove(); URL.revokeObjectURL(url); }, 60000);
  }
}
const icons = {
  plus: '<path d="M12 5v14M5 12h14"/>', search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  down: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5"/>', up: '<path d="M12 16V4m-4 4 4-4 4 4M4 17v4h16v-4"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>', chevron: '<path d="m9 5 7 7-7 7"/>', check: '<path d="m5 12 4 4L19 6"/>',
  box: '<path d="m12 3 9 5v8l-9 5-9-5V8zM3 8l9 5 9-5M12 13v8M7 5.5l10 5"/>',
  layers: '<path d="m12 3 10 5-10 5L2 8zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  alert: '<path d="m12 3 10 18H2zM12 9v5M12 17h.01"/>', edit: '<path d="m15 4 5 5M4 20l5-1L21 7a2 2 0 0 0-5-5L4 14z"/>',
  cup: '<path d="M5 9h12v7a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM17 10h2a3 3 0 0 1 0 6h-2M8 3v3M13 3v3"/>',
  pastry: '<path d="m3 14 3-7 5-2 5 2 5 7-3 4-6-2-6 2zM7 8l2 8M16 8l-2 8M3 14l5-2M21 14l-5-2"/>',
  file: '<path d="M14 3H5v18h14V8zM14 3v5h5M8 12h8M8 16h6"/>',
  sync: '<path d="M20 7a8 8 0 0 0-14-2L3 8m0-5v5h5M4 17a8 8 0 0 0 14 2l3-3m0 5v-5h-5"/>',
  chart: '<path d="M4 3v17h17M8 15v-4M13 15V6M18 15v-7"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  store: '<path d="m4 3-2 6h20l-2-6zM3 9v12h18V9M9 21v-8h6v8"/>', percent: '<circle cx="7" cy="7" r="3"/><circle cx="17" cy="17" r="3"/><path d="m4 20 16-16"/>',
  wallet: '<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M17 10h4v6h-4a3 3 0 0 1 0-6z"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6M18 15a5 5 0 0 1 3 5"/>',
  receipt: '<path d="M5 3v18l3-2 4 2 4-2 3 2V3zM8 8h8M8 12h8M8 16h4"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',
  shield: '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6zM8 12l3 3 5-6"/>', qr: '<path d="M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h3v3h3v3h-6z"/>',
};
const icon = name => `<svg class="ops-icon" viewBox="0 0 24 24" aria-hidden="true">${icons[name] || icons.box}</svg>`;
const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const currency = value => 'Rp ' + Number(value).toLocaleString('id-ID');
const pill = (text, variant = '') => `<span class="ops-pill ${variant}">${escape(text)}</span>`;
const heading = (eyebrow, _title, _text, actions = '') => `<div class="ops-heading"><span class="ops-eyebrow">${eyebrow}</span><div class="ops-heading-actions">${actions}</div></div>`;
const button = (text, action, style = 'secondary', glyph = '') => `<button type="button" class="btn btn-${style}" data-ops="${action}">${glyph ? icon(glyph) : ''}${text}</button>`;

const tabs=[['business','Bisnis & outlet','store'],['pricing','Harga spesial','percent'],['online-pricing','Harga ojek online','store'],['commissions','Komisi staf','users'],['tax','Pajak & layanan','percent'],['payments','Pembayaran','wallet'],['users','Pengguna & akses','users'],['receipt','Tampilan struk','receipt']];
const pricingAllowed=()=>hasSpecialPricing(state.data,state.outlet);
const commissionPilotAllowed=()=>hasCommissionPilot(state.data,state.outlet);
const availableTabs=()=>tabs.filter(([key])=>(key!=='online-pricing'||onlineOrderEntitled(state.data,state.outlet))&&(key!=='pricing'||pricingAllowed())&&(key!=='commissions'||commissionPilotAllowed()));
const roles={owner:'Owner',admin:'Manager / Admin',manager:'Manager',cashier:'Kasir',staff:'Staf · hanya absen'};
const state={scope:'',page:0,tab:'all',category:'all',search:'',settings:'business',data:null,outlet:null,receipt:null,unitPilot:null,paper:'58'};
const input=(label,name,value,type='text',extra='')=>`<label class="field ops-field"><span>${label}</span><input class="input" name="${name}" type="${type}" value="${escape(value??'')}" ${extra}></label>`;
const toggle=(name,checked,label,extra='')=>`<label class="ops-switch"><input type="checkbox" name="${name}" ${checked?'checked':''} aria-label="${escape(label)}" ${extra}><span></span></label>`;
const title=(name,description)=>`<div class="ops-settings-title"><h2>${name}</h2><p>${description}</p></div>`;
const footer=()=>`<div class="ops-save-bar"><span>${icon('sync')}Tersimpan ke outlet setelah berhasil dikonfirmasi server.</span><button class="btn btn-primary" type="submit">Simpan perubahan</button></div><p class="ops-inline-error" data-ops-form-error role="alert" hidden></p>`;
const profile=()=>state.data.settings.profile_data||{};
const businessName=()=>outletDisplayName({...state.outlet,businessName:profile().businessName});
const receiptDefaults={showReceiptNumber:true,showOrderNumber:false,showCustomer:false,showServer:false,showProductStaff:true,showCashier:true,showPaymentMethod:true,showWifi:true,showLogo:true,autoPrintSavedOrder:true,footer:'Terima kasih atas kunjungan Anda'};
function filtered(){const needle=state.search.toLowerCase();return state.data.products.filter(p=>(state.tab!=='tracked'||p.track_stock)&&(state.tab!=='low'||p.track_stock&&Number(p.stock)<=10)&&(state.category==='all'||p.category===state.category)&&`${p.name} ${p.sku}`.toLowerCase().includes(needle));}
function productStock(product){
  if(!product.track_stock)return '—';
  const low=Number(product.stock)<=10?'ops-stock-low':'';
  const base=state.unitPilot?.unitStockLabel(state.data,product);
  if(base==null)return `<span class="${low}">${Number(product.stock)||0}</span><small class="ops-unit">${escape(product.unit||'Pcs')}</small>`;
  const mixed=state.unitPilot.unitStockLabel(state.data,product,{mode:'mixed'});
  return `<span class="${low}">${escape(base)}</span>${mixed!==base?`<small class="ops-unit">${escape(mixed)}</small>`:''}`;
}
function productRows(){
  const list=filtered();
  state.page=Math.min(state.page,Math.max(0,Math.ceil(list.length/50)-1));
  const rows=list.slice(state.page*50,(state.page+1)*50);
  if(!rows.length)return '<tr><td colspan="7"><div class="ops-empty">Belum ada produk yang sesuai.<small>Tambahkan produk atau ubah filter pencarian.</small></div></td></tr>';
  return rows.map(p=>{
    const price=state.unitPilot?.unitBaseDisplayPrice(state.data,p)??p.price;
    const unitAction=state.unitPilot?.unitAction(state.data,p)||'';
    return `<tr><td><div class="ops-product"><span class="ops-product-picture mint">${icon('box')}</span><div><strong>${escape(p.name)}</strong><small>${escape(p.sku||'Tanpa SKU')}</small></div></div></td><td>${escape(p.category||'—')}</td><td class="ops-number">${currency(price)}</td><td class="ops-number">${currency(p.buy_price||0)}</td><td class="ops-number">${productStock(p)}</td><td>${pill(p.track_stock?'Dipantau':'Tidak dipantau',p.track_stock?'green':'neutral')}</td><td><button class="ops-edit" type="button" data-ops="edit-product" data-id="${escape(p.id)}" aria-label="Edit ${escape(p.name)}">${icon('edit')}</button>${unitAction}</td></tr>`;
  }).join('');
}
function pagination(){const pages=Math.max(1,Math.ceil(filtered().length/50));return `<button class="btn btn-secondary" data-ops="prev-page" ${state.page===0?'disabled':''}>Sebelumnya</button><span>Halaman ${state.page+1} / ${pages}</span><button class="btn btn-secondary" data-ops="next-page" ${state.page>=pages-1?'disabled':''}>Berikutnya</button>`;}
function productsView(){const products=state.data.products;return `<section class="ops-page" data-ops-view="products">${heading('KATALOG OUTLET','','',button('Impor produk','import-options','secondary','up')+button('Ekspor produk','export-products','secondary','down')+button('Tambah produk','add-product','primary','plus')+button('Kelola ekstra','manage-extras','secondary','layers')+(pricingAllowed()?button('Harga spesial','special-prices','secondary','percent'):''))}<div class="ops-metrics">${[['box','Total produk',products.length,'produk','Tercatat di outlet ini'],['layers','Stok dipantau',products.filter(p=>p.track_stock).reduce((s,p)=>s+Number(p.stock||0),0),'item','Produk dengan monitor persediaan'],['alert','Stok perlu perhatian',products.filter(p=>p.track_stock&&Number(p.stock)<=10).length,'produk','Tersisa 10 item atau kurang']].map(([i,t,n,u,d])=>`<article class="card ops-metric"><span class="ops-metric-icon">${icon(i)}</span><div><span>${t}</span><strong>${n}<small>${u}</small></strong><p>${d}</p></div></article>`).join('')}</div><section class="card ops-products-card"><div class="ops-table-top"><div class="ops-tabs">${[['all','Semua produk'],['tracked','Stok dipantau'],['low','Stok menipis']].map(([k,t])=>`<button type="button" class="${state.tab===k?'active':''}" data-ops="product-tab" data-tab="${k}">${t}</button>`).join('')}</div></div><div class="ops-filter-row"><label class="ops-search">${icon('search')}<input type="search" data-ops-search placeholder="Cari nama produk atau SKU…" aria-label="Cari produk" value="${escape(state.search)}"></label><select class="input ops-category-filter" data-ops-category aria-label="Filter kategori"><option value="all">Semua kategori</option>${state.data.categories.map(c=>`<option value="${escape(c.name)}" ${c.name===state.category?'selected':''}>${escape(c.name)}</option>`).join('')}</select>${button('Tambah kategori','add-category','secondary','plus')}</div><div class="table-wrap ops-table-wrap"><table class="ops-table"><thead><tr><th>Nama produk</th><th>Kategori</th><th>Harga jual</th><th>Harga pokok</th><th>Stok</th><th>Persediaan</th><th>Aksi</th></tr></thead><tbody data-ops-products>${productRows()}</tbody></table></div><div class="ops-table-bottom"><span data-ops-count>${filtered().length} dari ${products.length} produk</span><div class="ops-pagination" data-ops-pagination>${pagination()}</div></div></section></section>`;}
function business(){
  const p=profile(),schedule=getRegisterCloseSchedule(p);
  const zones=[['Asia/Jakarta','WIB · Jakarta'],['Asia/Makassar','WITA · Makassar'],['Asia/Jayapura','WIT · Jayapura']];
  if(!zones.some(([zone])=>zone===schedule.timezone))zones.push([schedule.timezone,`${schedule.timezone} · tersimpan`]);
  return `${title('Profil bisnis','Informasi bisnis yang digunakan aplikasi kasir dan identitas struk.')}
    <form data-ops-settings-form="business"><div class="ops-brand-upload"><div class="ops-business-avatar">${icon('store')}</div><div><strong>Logo bisnis</strong><p>PNG, JPG, atau WebP · maksimal 2 MB. Otomatis menjadi 500 × 500 piksel, maksimal 300 KB.</p><label class="btn btn-secondary ops-file-button">${icon('up')}Unggah logo<input type="file" accept="image/png,image/jpeg,image/webp" data-ops-logo></label><small data-ops-logo-state>${p.logoUri?'Logo tersimpan di profil.':'Belum ada logo tersimpan.'}</small></div></div>
    <div class="ops-form-grid">${input('Nama bisnis','businessName',businessName(),'text','required maxlength="200"')}${input('Nama owner','ownerName',state.data.staff.find(s=>s.role==='owner')?.name||'','text','readonly')}${input('Nomor telepon bisnis','phone',p.phone,'tel','maxlength="40"')}${input('Email bisnis','email',p.email,'email','maxlength="254"')}<label class="field ops-field full"><span>Alamat bisnis</span><textarea class="input" name="address" rows="3" maxlength="1000">${escape(p.address||state.outlet.address||'')}</textarea></label>${input('Kata sandi Wi-Fi (opsional)','wifiPassword',p.wifiPassword,'text','maxlength="100"')}
    <label class="field ops-field"><span>Zona waktu outlet</span><select class="input" name="timezone" required>${zones.map(([zone,label])=>`<option value="${escape(zone)}" ${zone===schedule.timezone?'selected':''}>${escape(label)}</option>`).join('')}</select><small>Digunakan untuk jadwal tutup kasir dan tanggal nomor struk. Perubahan tidak mengubah transaksi lama.</small></label></div>
    <section class="ops-settings-section"><div class="ops-setting-row divided"><div><h3>Pengingat tutup kasir otomatis</h3><p>Kunci kasir ke halaman tutup kasir setelah jam yang ditentukan.</p></div>${toggle('registerCloseEnabled',schedule.enabled,'Aktifkan jadwal tutup kasir')}</div>
    ${input('Jam tutup kasir setiap hari','registerCloseTime',schedule.time,'time','required step="60"')}
    <div class="ops-note">${icon('info')}Default pukul 00.00 sesuai zona waktu outlet. Kasir tetap harus menghitung uang dan mengonfirmasi tutup kasir sendiri. Jadwal ini tidak melakukan settlement otomatis. Jika aplikasi ditutup saat batas waktu terlewati, halaman tutup kasir muncul saat aplikasi dibuka kembali.</div></section>
    <div class="ops-note">${icon('sync')}Simpan pengaturan lalu sinkronkan aplikasi kasir saat online. Jadwal yang sudah tersimpan di perangkat tetap bekerja saat offline.</div>${footer()}</form>`;
}
function roundingSelect(name,value){
  const current=Number(value),valid=Number.isSafeInteger(current)&&current>0&&current<=1000000000000;
  const values=[100,500,1000];if(valid&&!values.includes(current))values.push(current);
  return `<label class="field ops-field"><span>Besaran pembulatan</span><select class="input" name="${name}">${values.map(amount=>`<option value="${amount}" ${amount===(valid?current:100)?'selected':''}>${currency(amount)}${![100,500,1000].includes(amount)?' · tersimpan':''}</option>`).join('')}</select></label>`;
}
export function productNegotiationHint(product){
  const config=negotiationConfig(product);
  if(!config.enabled)return 'Harga produk ini tidak dapat diturunkan melalui pilihan harga nego di kasir.';
  try{return `Harga terendah dari harga jual normal: ${currency(minimumNegotiatedPrice(product,Number(product.price)))}. Jika pelanggan memakai harga khusus, batas persentase dihitung dari harga khusus tersebut. Ekstra tidak ikut dinego.`;}
  catch{return 'Isi harga jual dalam Rupiah bulat dan batas nego 0–100% (maksimal dua desimal).';}
}
export function renderProductNegotiation(product){
  const config=negotiationConfig(product);
  return `<section class="ops-settings-section ops-product-negotiation"><div class="ops-setting-row"><div><h3>Harga nego</h3><p>Izinkan kasir menurunkan harga dasar produk sampai batas yang ditentukan.</p></div>${toggle('negotiation_enabled',config.enabled,'Izinkan harga nego')}</div>${input('Maksimal penurunan harga (%)','max_negotiation_percent',config.maxPercent,'number','min="0" max="100" step="0.01" required')}<p class="ops-footnote" data-ops-negotiation-hint aria-live="polite">${escape(productNegotiationHint(product))}</p></section>`;
}
function taxScope(config){
  const restricted=config.ppnScope==='categories';
  const categories=(state.data.categories||[]).filter(c=>c.outlet_id===state.outlet.id&&c.deleted_at==null&&typeof c.name==='string'&&c.name.trim());
  const selected=new Set(restricted&&Array.isArray(config.ppnCategories)?config.ppnCategories:[]);
  const counts=new Map();
  for(const product of state.data.products||[]){
    if(product.outlet_id===state.outlet.id&&product.deleted_at==null)counts.set(product.category,(counts.get(product.category)||0)+1);
  }
  const count=categories.filter(c=>selected.has(c.name)).length;
  const choices=categories.map(({name})=>`<label class="ops-tax-choice"><input type="checkbox" name="ppnCategories" value="${escape(name)}" ${selected.has(name)?'checked':''}><span>${escape(name)}</span><small>${counts.get(name)||0} produk</small></label>`).join('');
  return `<fieldset class="ops-tax-scope">
    <legend>Produk yang dikenai pajak</legend>
    <div class="ops-tax-options">
      <label><input type="radio" name="ppnScope" value="all" ${!restricted?'checked':''}>Semua produk</label>
      <label><input type="radio" name="ppnScope" value="categories" ${restricted?'checked':''} aria-controls="ops-tax-picker">Kategori tertentu</label>
    </div>
    <div id="ops-tax-picker" ${restricted?'':'hidden'}>
      <p>Centang kategori yang dikenai pajak. Produk lain, termasuk produk tanpa kategori atau dalam kategori baru, tetap bebas pajak.</p>
      <p class="ops-tax-inactive" data-tax-inactive role="status" ${config.ppnActive?'hidden':''}>Pajak masih nonaktif. Aktifkan Pajak penjualan untuk menerapkan pilihan ini.</p>
      ${restricted&&!selected.size?'<p data-tax-archived class="ops-tax-warning" role="status">Tidak ada kategori pajak yang aktif. Semua produk tetap bebas pajak sampai Anda memilih kategori atau beralih ke Semua produk.</p>':''}
      ${selected.size>count?'<p class="ops-tax-warning" role="alert">Sebagian kategori yang pernah dipilih sudah tidak tersedia. Periksa kembali pilihan sebelum menyimpan.</p>':''}
      ${categories.length?`<div class="ops-tax-tools"><strong data-tax-count role="status">${count} dari ${categories.length} kategori dipilih</strong>
        ${categories.length>8?'<input type="search" class="input" placeholder="Cari kategori" aria-label="Cari kategori pajak" data-tax-search>':''}</div>
        <div class="ops-tax-list">${choices}</div>
        <p data-tax-no-match hidden>Kategori tidak ditemukan. Coba kata lain.</p>`:
        '<p class="ops-tax-warning">Belum ada kategori. Buat kategori di menu Produk terlebih dahulu atau pilih Semua produk.</p>'}
      <p class="ops-tax-warning">${icon('alert')}<span><strong>Perbarui semua kasir ke VORA 1.0.57 atau lebih baru.</strong> Versi lama bisa mengenakan pajak pada semua produk. Setelah menyimpan, muat ulang kasir web dan sinkronkan semua perangkat.</span></p>
    </div>
  </fieldset>`;
}
function updateTaxPicker(form){
  const picker=form.querySelector('#ops-tax-picker');
  picker.hidden=form.elements.ppnScope.value!=='categories';
  picker.querySelector('[data-tax-inactive]').hidden=form.elements.ppnActive.checked;
  const count=picker.querySelector('[data-tax-count]');
  const archived=picker.querySelector('[data-tax-archived]');
  if(archived)archived.hidden=!!picker.querySelector('input:checked');
  if(count)count.textContent=`${picker.querySelectorAll('input:checked').length} dari ${picker.querySelectorAll('.ops-tax-choice').length} kategori dipilih`;
}
function filterTaxPicker(search){
  const picker=search.closest('#ops-tax-picker');
  const query=search.value.trim().toLocaleLowerCase('id');
  let visible=0;
  for(const input of picker.querySelectorAll('[name="ppnCategories"]')){
    const match=input.value.toLocaleLowerCase('id').includes(query);
    input.closest('label').hidden=!match;
    if(match)visible++;
  }
  picker.querySelector('[data-tax-no-match]').hidden=visible>0;
}
function taxes(){
  const t=state.data.settings.tax_config||{},r=state.data.settings.rounding_config||{};
  return `${title('Pajak & biaya layanan','Atur tarif dan pilih produk yang dikenai pajak di outlet ini.')}
    <form data-ops-settings-form="tax">
      <div class="ops-setting-row"><div><h3>Pajak penjualan</h3><p>Dasar pajak memakai harga jual beserta ekstra sebelum potongan promo.</p></div>${toggle('ppnActive',t.ppnActive,'Aktifkan pajak')}</div>
      <div class="ops-form-grid">${input('Tarif pajak (%)','ppnRate',t.ppnRate??0,'number','min="0" max="100" step="0.01" required')}<label class="field ops-field"><span>Perhitungan</span><select class="input" name="isInclusive"><option value="false" ${!t.isInclusive?'selected':''}>Di luar harga (eksklusif)</option><option value="true" ${t.isInclusive?'selected':''}>Termasuk harga (inklusif)</option></select></label></div>
      ${taxScope(t)}
      <div class="ops-setting-row divided"><div><h3>Biaya layanan</h3><p>Tarif layanan tetap berlaku untuk semua produk, termasuk produk bebas pajak.</p></div>${toggle('serviceActive',t.serviceActive,'Aktifkan layanan')}</div>
      ${input('Tarif layanan (%)','serviceRate',t.serviceRate??0,'number','min="0" max="100" step="0.01" required')}
      <div class="ops-setting-row divided"><div><h3>Biaya layanan dikenakan pajak</h3><p>Pajak atas biaya layanan mengikuti proporsi nilai produk kena pajak dalam pesanan.</p></div>${toggle('serviceTaxable',t.serviceTaxable,'Pajak biaya layanan')}</div>
      <div class="ops-note">${icon('info')}Perubahan berlaku pada transaksi baru setelah kasir menyinkronkan pengaturan.</div>${footer()}
    </form>
    <section class="ops-settings-section">${title('Pembulatan total','Atur pembulatan tunai dan nontunai secara terpisah.')}<form data-ops-settings-form="rounding"><div class="ops-setting-row"><div><h3>Pembayaran tunai</h3><p>Bulatkan total untuk mempermudah kembalian.</p></div>${toggle('cashActive',r.cashActive,'Aktifkan pembulatan tunai')}</div>${roundingSelect('cashMultiplier',r.cashMultiplier)}<div class="ops-setting-row divided"><div><h3>Pembayaran nontunai</h3><p>Pembulatan untuk pembayaran digital atau kartu.</p></div>${toggle('nonCashActive',r.nonCashActive,'Aktifkan pembulatan nontunai')}</div>${roundingSelect('nonCashMultiplier',r.nonCashMultiplier)}<div class="ops-note">${icon('info')}Total dibulatkan ke kelipatan terdekat, sama seperti aplikasi kasir. Contoh Rp12.260 menjadi Rp12.300 dengan pembulatan Rp100. Simpan bagian ini terpisah dari pajak dan biaya layanan.</div>${footer()}</form></section>`;
}
function payments(){const list=state.data.settings.payment_methods||[];return `${title('Metode pembayaran','Kelompokkan metode sesuai bank dan penyedia pembayaran outlet.')}<div class="ops-settings-toolbar"><span>${list.length} metode nontunai</span>${button('Tambah metode','add-payment','primary','plus')}</div><div class="ops-cash-row"><span class="ops-metric-icon">${icon('wallet')}</span><div><h3>Tunai</h3><p>Selalu tersedia di aplikasi kasir.</p></div>${pill('Aktif','green')}</div><div class="ops-payment-groups">${PAYMENT_TYPES.map(type=>{const methods=list.filter(m=>m.type===type);return `<section class="ops-payment-group"><header><div><span class="ops-payment-group-icon">${icon(type==='QRIS'?'qr':'wallet')}</span><h3>${escape(type)}</h3><small>${methods.length} metode</small></div><button class="ops-text-button" data-ops="add-payment" data-group="${escape(type)}">${icon('plus')}Tambah</button></header>${methods.length?methods.map(m=>`<div class="ops-payment-child"><span class="ops-payment-branch"></span><div><strong>${escape(m.name)}</strong><small>Biaya pelanggan ${Number(m.customer_mdr)||0}% · merchant ${Number(m.merchant_mdr)||0}%</small></div>${pill(m.is_active?'Aktif':'Nonaktif',m.is_active?'green':'neutral')}<button class="ops-text-button" data-ops="edit-payment" data-id="${escape(m.id)}">${icon('edit')}Ubah</button></div>`).join(''):'<p class="ops-payment-empty">Belum ada metode pada kelompok ini.</p>'}</section>`;}).join('')}</div><div class="ops-note">${icon('info')}Metode ini mencatat pilihan pembayaran kasir. Menambahkan QRIS atau bank tidak otomatis menghubungkan penyedia pembayaran.</div>`;}
function users(){return `${title('Pengguna & hak akses','Kelola staf outlet dan PIN yang digunakan pada aplikasi kasir.')}<div class="ops-settings-toolbar"><span>${state.data.staff.length} anggota tim</span>${button('Tambah staf / kasir','add-staff','primary','plus')}</div><div class="ops-access-info">${icon('shield')}Kasir tidak memiliki akses laporan penjualan dan laba rugi. Staf hanya absen tidak dapat membuka kasir.</div><div class="ops-user-list">${state.data.staff.map(s=>`<div class="ops-user-row"><span class="ops-user-avatar">${escape(s.name.trim().slice(0,2).toUpperCase())}</span><div><strong>${escape(s.name)}</strong><small>${escape(roles[s.role]||s.role)}</small></div>${pill(roles[s.role]||s.role,s.role==='owner'?'green':'neutral')}${s.role!=='owner'?`<button class="ops-edit" data-ops="edit-staff" data-id="${escape(s.id)}" aria-label="Edit ${escape(s.name)}">${icon('edit')}</button>`:''}</div>`).join('')}</div><div class="ops-note">${icon('shield')}PIN tidak ditampilkan atau diunduh. Perubahan PIN/peran dapat mengharuskan staf masuk kembali di kasir.</div>`;}
const receiptGroups=[['Identitas bisnis',[['showLogo','Logo profil (pratinjau)'],['showWifi','Informasi Wi-Fi']]],['Informasi transaksi',[['showReceiptNumber','Nomor struk'],['showOrderNumber','Nomor order / meja'],['showCustomer','Nama pelanggan'],['showServer','Staf pemesan'],['showProductStaff','Staf yang melayani produk'],['showCashier','Kasir pembayaran']]],['Pembayaran',[['showPaymentMethod','Metode pembayaran']]],['Cetak otomatis',[['autoPrintSavedOrder','Cetak saat simpan pesanan']]]];
function receiptPreview(){const p=profile(),r=state.receipt||receiptDefaults;const pair=(l,v)=>`<div><span>${l}</span><span>${v}</span></div>`;return `<div class="ops-paper" data-paper="${state.paper}">${r.showLogo&&p.logoUri?'<small>Logo profil tersimpan · gambar tidak dicetak thermal teks</small>':''}<strong class="ops-receipt-brand">${escape(businessName())}</strong><small>${escape(p.address||state.outlet.address||'')}</small><small>${escape(p.phone||'')}</small><hr>${r.showReceiptNumber?pair('No. struk','INV/141126/K01/000001'):''}${pair('Tanggal','Contoh transaksi')}${r.showOrderNumber?pair('Pesanan','Meja 01'):''}${r.showCashier?pair('Kasir','Nama kasir'):''}${r.showServer?pair('Pemesan','Nama staf'):''}${r.showCustomer?pair('Pelanggan','Nama pelanggan'):''}<hr><strong>Produk contoh</strong>${r.showProductStaff?'<span class="ops-paper-note">Dilayani: Dina, Arni</span>':''}${pair('2 × 25.000','50.000')}<span class="ops-paper-note">+ Ekstra contoh</span><span class="ops-paper-note">Catatan: tanpa gula</span><hr>${pair('Subtotal','50.000')}${pair('Pajak (ilustrasi)','5.000')}<div class="ops-receipt-total"><strong>Total</strong><strong>Rp 55.000</strong></div>${r.showPaymentMethod?pair('Pembayaran','Tunai'):''}<hr><p>${escape(r.footer||receiptDefaults.footer).replaceAll('\n','<br>')}</p>${r.showWifi&&p.wifiPassword?`<small>Wi-Fi: ${escape(p.wifiPassword)}</small>`:''}<small class="ops-paper-demo">CONTOH TAMPILAN · BUKAN TRANSAKSI</small></div>`;}
function receipts(){return `${title('Tampilan struk','Atur informasi yang didukung APK. Pratinjau memakai transaksi ilustrasi.')}<form data-ops-settings-form="receipt"><div class="ops-receipt-editor"><div class="ops-receipt-controls"><div class="ops-receipt-width"><label class="field ops-field"><span>Ukuran pratinjau</span><select class="input" data-ops-paper>${['58','76','80'].map(v=>`<option ${state.paper===v?'selected':''} value="${v}">${v==='58'?'57 / 58':v} mm</option>`).join('')}</select><small>Ukuran printer tetap diatur pada perangkat kasir.</small></label><button type="button" class="ops-text-button ops-preview-jump" data-ops="receipt-preview">${icon('receipt')}Lihat pratinjau</button></div><div class="ops-receipt-options">${receiptGroups.map(([name,fields],i)=>`<details class="ops-receipt-group" ${i===0?'open':''}><summary><span><strong>${name}</strong></span>${icon('chevron')}</summary><div>${fields.map(([key,label])=>`<div class="ops-receipt-option"><span>${label}</span>${toggle(key,state.receipt[key],label,`data-ops-receipt="${key}"`)}</div>`).join('')}</div></details>`).join('')}<details class="ops-receipt-group"><summary><strong>Bagian akhir</strong>${icon('chevron')}</summary><div><label class="field ops-field ops-footer-message"><span>Pesan penutup</span><textarea class="input" rows="4" maxlength="500" data-ops-receipt="footer">${escape(state.receipt.footer||'')}</textarea></label></div></details></div><div class="ops-receipt-required">${icon('shield')}Nama bisnis, alamat, telepon, tanggal, item, jumlah, harga, ekstra/catatan, rincian pajak/diskon, dan total mengikuti formatter APK dan selalu tampil bila tersedia. Logo gambar belum dicetak pada mode thermal teks.</div></div><aside class="ops-receipt-live" data-ops-receipt-panel><div class="ops-receipt-live-heading"><span class="ops-eyebrow">PRATINJAU STRUK</span>${pill('Ilustrasi','neutral')}</div><div data-ops-receipt-preview>${receiptPreview()}</div><p>Nominal hanya contoh. Nomor INV diurutkan setiap hari per kode kasir, misalnya K01. Nomor tetap sama saat offline dan setelah tersinkron. Catatan produk tetap dicetak; nama staf mengikuti pilihan di atas.</p></aside></div>${footer()}</form>`;}
function settingsView(){const content={business,'online-pricing':()=>renderOnlineOrderSettings(state.data.onlineOrderCatalog),pricing:specialPricingShell,commissions:commissionShell,tax:taxes,payments,users,receipt:receipts}[state.settings]();return `<section class="ops-page" data-ops-view="settings">${heading('PENGATURAN OUTLET','','',pill(businessName(),'green')+(commissionPilotAllowed()&&state.data.features?.tier?pill(state.data.features.tier==='premium'?'Premium'+(state.data.features.source==='trial'?' · Trial':''):'Starter','neutral'):''))}<div class="ops-settings-layout"><nav class="card ops-settings-nav" aria-label="Bagian pengaturan">${availableTabs().map(([key,name,i])=>`<button class="${state.settings===key?'active':''}" data-ops="settings-tab" data-tab="${key}" aria-pressed="${state.settings===key}">${icon(i)}<span>${name}</span>${icon('chevron')}</button>`).join('')}</nav><section class="card ops-settings-content">${content}</section></div></section>`;}
export function renderOperations(view,{tab,data,outlet,unitPilot}={}){
  if(!data||!outlet||data.outletId!==outlet.id)return '<div class="ops-empty">Data outlet belum tersedia. Muat ulang halaman.</div>';
  if(state.scope!==outlet.id){state.scope=outlet.id;state.page=0;state.tab='all';state.category='all';state.search='';state.settings='business';}
  state.data=data;state.outlet=outlet;state.unitPilot=unitPilot;state.receipt={...receiptDefaults,...data.settings.receipt_data};
  if(availableTabs().some(([key])=>key===tab))state.settings=tab;
  if (!availableTabs().some(([key])=>key===state.settings)) state.settings='business';
  if((state.settings==='pricing'&&!pricingAllowed())||(state.settings==='commissions'&&!commissionPilotAllowed()))state.settings='business';
  const unitNotice=data.multiUnitLoadError?`<div class="ops-note" role="alert">${escape(data.multiUnitLoadError)}</div>`:'';
  return view==='products'?unitNotice+productsView():view==='settings'?settingsView():'';
}
export function bindOperations(container,api){
  const abortController=new AbortController();let modalController,busy=false,logoDraft=null,importAttempt=0,pricingCleanup,commissionCleanup,unitCleanup;
  const readyDownloads=new Map();
  const current=()=>!abortController.signal.aborted&&!api.signal?.aborted&&api.isCurrent();
  const guard=()=>{if(!current())throw new DOMException('Halaman outlet berubah.','AbortError');};
  const context=()=>[api.client,api.user,api.outlet];
  const toast=message=>{if(current())api.toast(message);};
  function modal(options){unitCleanup?.();unitCleanup=null;importAttempt++;modalController?.abort();modalController=new AbortController();return api.modal(options);}
  function on(panel,type,fn){panel.addEventListener(type,fn,{signal:modalController.signal});}
  function inlineError(panel,error){let box=panel.querySelector('[data-ops-form-error]');if(!box){box=document.createElement('p');box.className='ops-inline-error';box.setAttribute('role','alert');box.dataset.opsFormError='';(panel.querySelector('form')||panel).append(box);}box.hidden=false;box.textContent=error?.message||'Permintaan belum berhasil. Periksa koneksi lalu coba lagi.';}
  async function mutate(panel,job,message,{close=true}={}){
    if(busy||!current())return;busy=true;const controls=[...panel.querySelectorAll('button,input,select,textarea')];const previous=controls.map(el=>el.disabled);controls.forEach(el=>el.disabled=true);panel.setAttribute('aria-busy','true');
    const status=document.createElement('p');status.className='ops-saving';status.setAttribute('role','status');status.innerHTML='<span class="ops-loading-spinner"></span>Menyimpan ke outlet…';panel.append(status);
    let saved=false;
    try{guard();await job();saved=true;guard();if(close)api.closeModal();toast(message);await api.refresh();}
    catch(error){if(error?.name==='AbortError')return;if(saved)toast('Data sudah tersimpan, tetapi tampilan belum diperbarui. Tekan Perbarui.');else if(current())inlineError(panel,error);}
    finally{busy=false;status.remove();panel.removeAttribute('aria-busy');controls.forEach((el,i)=>el.disabled=previous[i]);}
  }
  function onlineOptions(signal) {
    const active = () => current() && onlineOrderEntitled(api.data, api.outlet);
    return { signal, active, saveCatalog(version, platforms) {
      if (!active()) throw new Error('Akses outlet berubah. Muat ulang dashboard.');
      return saveOnlineOrderPlatforms(...context(), version, platforms, signal);
    }, onCatalog(catalog) {
      if (active()) api.data.onlineOrderCatalog = catalog;
    } };
  }
  function editOnlinePrice(id, platformId) {
    const catalog = api.data.onlineOrderCatalog, product = api.data.products.find(row => row.id === id);
    if (!product || !catalog || !onlineOrderEntitled(api.data, api.outlet)) return;
    const panel = modal({ title: 'Atur harga ojek online', description: product.name,
      content: '<form>' + input('Harga normal (Rp)','price',product.price,'number','readonly') +
        renderOnlineOrderPricing(catalog, product, {managePlatforms:false}) +
        '<p class="ops-inline-error" data-ops-form-error role="alert" hidden></p></form>',
      footer: button('Batal','modal-close') + button('Simpan harga','save-online-prices','primary') });
    const editor = mountOnlineOrderPricing(panel, catalog, onlineOptions(modalController.signal));
    async function save(event) {
      event.preventDefault();
      if (!current() || busy) return;
      const rules = editor.readRules();
      if (rules) await mutate(panel, () => saveOnlineProductPrices(...context(), product, rules, api.signal), 'Harga ojek online tersimpan.');
    }
    on(panel, 'submit', save);
    on(panel, 'click', event => {
      closeAction(event);
      if (event.target.closest('[data-ops="save-online-prices"]')) void save(event);
    });
    const row = Array.from(panel.querySelectorAll('[data-online-rule]')).find(row => row.dataset.onlineRule === platformId);
    row?.querySelector('select')?.focus();
  }
  const bindPricing=()=>{
    const onlineHost=container.querySelector('[data-online-settings]');
    if (onlineHost && onlineOrderEntitled(api.data,api.outlet) && api.data.onlineOrderCatalog) {
      mountOnlineOrderSettings(onlineHost,api.data.onlineOrderCatalog,api.data.products,{...onlineOptions(abortController.signal),editPrice:editOnlinePrice});
    }
    commissionCleanup?.();commissionCleanup=null;const commissionHost=container.querySelector('[data-commissions]');if(commissionHost)commissionCleanup=mountCommissions(commissionHost,api);pricingCleanup?.();pricingCleanup=null;const host=container.querySelector('[data-special-pricing]');if(host&&hasSpecialPricing(api.data,api.outlet))pricingCleanup=mountSpecialPricing(host,api);};
  const rerender=view=>{if(current()){container.innerHTML=renderOperations(view,{tab:state.settings,data:api.data,outlet:api.outlet,unitPilot:api.unitPilot});bindPricing();}};
  const closeAction=event=>{if(event.target.closest('[data-ops="modal-close"]')&&!busy){importAttempt++;modalController?.abort();api.closeModal();}};
  function readyWorkbook(bytes,filename,panel,signal,active){
    const host=panel||container;readyDownloads.get(host)?.();
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
    const feedback=document.createElement('div'),label=document.createElement('span'),link=document.createElement('a');
    feedback.className='ops-import-template';feedback.dataset.opsReadyDownload='';feedback.setAttribute('role','status');
    label.textContent='File Excel siap. Klik tombol untuk mengunduh.';
    link.className='btn btn-primary';link.textContent='Unduh file Excel';link.href=url;link.download=filename;
    feedback.append(label,link);
    let observer,released=false;
    const signals=[abortController.signal,api.signal,signal].filter(Boolean);
    const release=()=>{
      if(released)return;released=true;observer?.disconnect();
      signals.forEach(s=>s.removeEventListener('abort',release));
      feedback.remove();URL.revokeObjectURL(url);
      if(readyDownloads.get(host)===release)readyDownloads.delete(host);
    };
    readyDownloads.set(host,release);signals.forEach(s=>s.addEventListener('abort',release,{once:true}));
    link.addEventListener('click',event=>{if(!active()){event.preventDefault();release();}});
    // A real user click on this persistent link also works when WebKit declines
    // downloads triggered programmatically after asynchronous XLSX generation.
    if(panel)(panel.querySelector('.modal-body')||panel).append(feedback);
    else{const heading=container.querySelector('.ops-heading');if(heading)heading.after(feedback);else container.prepend(feedback);}
    observer=new MutationObserver(()=>{if(!active()||!feedback.isConnected)release();});
    observer.observe(document.body,{childList:true,subtree:true});
    link.focus();
  }
  async function downloadWorkbook(mode,trigger,panel=null){
    if(!current()||trigger.disabled)return;
    const outletId=api.outlet.id,scope=api.data.outletId,signal=panel?modalController.signal:null;
    const active=()=>current()&&api.outlet.id===outletId&&api.data.outletId===scope&&scope===outletId&&(!panel||(panel.isConnected&&!signal.aborted));
    const original=trigger.innerHTML;trigger.disabled=true;trigger.setAttribute('aria-busy','true');trigger.innerHTML='<span class="ops-loading-spinner"></span>Menyiapkan Excel…';
    try{
      guard();if(scope!==outletId)throw new Error('Data outlet belum siap. Muat ulang halaman produk.');
      const selector=mode==='update'?panel?.querySelector('[data-product-part]'):null;
      const part=selector?Number(selector.value):undefined;
      const bytes=await createProductWorkbook({mode,part,outlet:{...api.outlet},products:api.data.products.map(p=>({...p})),categories:api.data.categories.map(c=>({...c}))});
      if(!active())return;
      const prefix={add:'template-tambah-produk',update:'template-ubah-produk',export:'ekspor-produk'}[mode];
      const suffix=selector?`-bagian-${part}-dari-${selector.options.length}`:'';
      readyWorkbook(bytes,`${prefix}-vora-${new Date().toISOString().slice(0,10)}${suffix}.xlsx`,panel,signal,active);
    }catch(error){if(active()){if(panel)inlineError(panel,error);else toast(error?.message||'File Excel belum berhasil disiapkan. Coba lagi.');}}
    finally{trigger.disabled=false;trigger.removeAttribute('aria-busy');trigger.innerHTML=original;}
  }
  function unitProductModal(id,initialRows){
    if(!api.unitPilot)return;
    unitCleanup=api.unitPilot.openUnitProductEditor(api,api.data.products.find(p=>p.id===id),{
      modal, initialRows,
      signal:()=>modalController.signal,
      current,
      onClose:()=>{unitCleanup?.();unitCleanup=null;modalController.abort();api.closeModal();},
    });
  }
  function extraEditor(panel, assignments) {
    const host = panel.querySelector('[data-extra-library]');
    const signal = modalController.signal;
    return mountProductExtraEditor(host, {
      groups: api.data.extras || [], assignments, signal,
      active: () => current() && host.isConnected && !signal.aborted,
      nextId: () => newId('EX'),
      saveGroup: (draft, existing) => saveExtraGroup(...context(), draft, existing, signal),
      onSaved: saved => {
        api.data.extras = [...(api.data.extras || []).filter(group => group.id !== saved.id), saved];
        toast('Grup ekstra tersimpan.');
      },
    });
  }
  function extraLibraryModal() {
    const panel = modal({
      title: 'Kelola ekstra produk',
      description: 'Grup ekstra tersedia untuk produk di outlet ' + api.outlet.name + '.',
      content: '<section class="ops-product-extras ops-extra-library" data-extra-library></section>',
      footer: button('Tutup','modal-close'),
    });
    extraEditor(panel);
    on(panel, 'click', closeAction);
  }
  function productModal(id){
    const existing=api.data.products.find(p=>p.id===id);const p=existing||{id:newId('P'),name:'',sku:'',category:api.data.categories[0]?.name||'',unit:'Pcs',price:'',buy_price:0,stock:0,track_stock:false,extras:[]};
    const lockedByPlan=api.data.lockedUnitProductIds?.includes(p.id)===true;
    const unitConfigured=!!existing && (lockedByPlan || !!api.data.multiUnitLoadError || api.data.inventorySetup?.items.some(item=>item.product_id===p.id)===true);
    const unitLocked=api.data.multiUnitCatalogs?.some(item=>item.product_id===p.id)===true;
    const editCatalog=unitLocked && !!api.unitPilot?.canConfigureProductUnits(api.data,api.outlet);
    const readOnlyUnit=unitConfigured?' readonly':'';
    const onlineCatalog=onlineOrderEntitled(api.data,api.outlet) ? api.data.onlineOrderCatalog : null;
    const panel=modal({title:existing?'Edit produk':'Tambah produk',description:'Perubahan akan tersimpan di outlet '+api.outlet.name+'.',content:`<form class="ops-modal-form" data-ops-product-form><div class="ops-form-grid">${input('Nama produk','name',p.name,'text','required maxlength="200"')}${input('SKU / barcode','sku',p.sku,'text','required maxlength="100"'+readOnlyUnit)}<label class="field ops-field"><span>Kategori</span><select class="input" name="category" required>${api.data.categories.map(c=>`<option value="${escape(c.name)}" ${p.category===c.name?'selected':''}>${escape(c.name)}</option>`).join('')}</select></label>${input('Satuan','unit',p.unit,'text','required maxlength="40"'+readOnlyUnit)}${input('Harga jual (Rp)','price',p.price,'number','min="0" max="1000000000000" step="0.01" required'+(editCatalog?'':readOnlyUnit))}${input('Harga pokok (Rp)','buy_price',p.buy_price||0,'number','min="0" max="1000000000000" step="0.01" required')}${input(existing?'Saldo stok (hanya baca)':'Stok awal','stock',p.stock||0,'number',`min="0" max="2147483647" step="1" required ${existing?'readonly':''}`)}<div class="ops-setting-row"><div><h3>Monitor persediaan</h3><p>Stok berkurang mengikuti penjualan.</p></div>${toggle('track_stock',p.track_stock,'Monitor persediaan',unitConfigured?'disabled':'')}</div></div>${api.unitPilot?.productUnitsSection(api.data,api.outlet,p)||''}${renderOnlineOrderPricing(onlineCatalog,p)}${renderProductNegotiation(p)}<details class="ops-product-extras" open><summary>Ekstra produk</summary><div data-extra-library></div></details><div class="ops-note">${icon('info')}${lockedByPlan?'Produk ini memiliki multi satuan. Paket Premium diperlukan untuk mengubah harga dasar, SKU, atau satuannya. ':unitLocked&&!editCatalog?'Harga dan konversi diatur melalui Satuan & harga. ':''}${existing?'Saldo stok tidak ditimpa. Sinkronkan transaksi semua perangkat sebelum mengubah HPP atau monitor persediaan. Foto dan data produk lain dipertahankan.':'Produk baru menggunakan stok awal yang Anda masukkan. Pastikan kategori sudah tersedia.'}</div><p class="ops-inline-error" data-ops-form-error role="alert" hidden></p></form>`,footer:`${existing&&!unitConfigured?button('Hapus produk','delete-product','secondary'):''}${button('Batal','modal-close')}${button('Simpan produk','save-product','primary')}`});
    const onlinePricing=onlineCatalog ? mountOnlineOrderPricing(panel,onlineCatalog,onlineOptions(modalController.signal)) : null;
    const productUnits=api.unitPilot?.mountProductUnits(panel,{data:api.data,outlet:api.outlet,product:p,existing,client:api.client,signal:modalController.signal});
    const productExtras = extraEditor(panel, p.extras || []);
    async function save(event) {
      event.preventDefault();
      if (busy || !current()) return;
      const form = panel.querySelector('[data-ops-product-form]');
      let extras;
      try { extras = productExtras.readAssignments(); }
      catch (error) { inlineError(panel, error); return; }
      if (!form.reportValidity()) return;
      const fields = new FormData(form);
      const onlineRules=onlinePricing?.readRules();
      if (onlinePricing && !onlineRules) return;
      const draft={...Object.fromEntries(fields),...(onlineRules?{online_order_prices:onlineRules}:{}),...(unitConfigured?{sku:p.sku,unit:p.unit,...(editCatalog?{}:{price:p.price})}:{}),id:p.id,track_stock:unitConfigured?!!p.track_stock:fields.get('track_stock')==='on',negotiation_enabled:fields.get('negotiation_enabled')==='on',extras};
      const saveSingle=()=>saveProduct(...context(),draft,existing,api.signal);
      await mutate(panel,()=>productUnits ? productUnits.save(draft,saveSingle) : saveSingle(),'Produk berhasil disimpan.');}
    on(panel,'input',event=>{if(!['price','negotiation_enabled','max_negotiation_percent'].includes(event.target.name))return;const fields=new FormData(panel.querySelector('form'));panel.querySelector('[data-ops-negotiation-hint]').textContent=productNegotiationHint({price:Number(fields.get('price')),negotiation_enabled:fields.get('negotiation_enabled')==='on',max_negotiation_percent:fields.get('max_negotiation_percent')});});
    on(panel,'submit',save);on(panel,'click',event=>{closeAction(event);const a=event.target.closest('[data-ops]')?.dataset.ops;if(a==='save-product')void save(event);if(a==='delete-product'&&existing&&!unitConfigured&&!busy)confirmDelete('produk',existing,()=>deleteProduct(...context(),existing,api.signal));});
  }
  function confirmDelete(kind,row,job){const panel=modal({title:`Hapus ${kind}?`,description:`${row.name} akan dikeluarkan dari daftar aktif outlet. Riwayat transaksi tetap dipertahankan.`,content:'<p class="ops-footnote">Tindakan ini berlaku pada outlet yang sedang dipilih.</p><p class="ops-inline-error" data-ops-form-error hidden role="alert"></p>',footer:button('Batal','modal-close')+button(`Ya, hapus ${kind}`,'confirm-delete','primary')});on(panel,'click',event=>{closeAction(event);if(event.target.closest('[data-ops="confirm-delete"]'))void mutate(panel,job,`${kind==='produk'?'Produk':'Staf'} berhasil dihapus.`);});}
  function categoryModal(){const panel=modal({title:'Tambah kategori',description:'Kategori hanya ditambahkan pada outlet '+api.outlet.name+'.',content:`<form>${input('Nama kategori','name','','text','required maxlength="100"')}<p class="ops-inline-error" data-ops-form-error hidden role="alert"></p></form>`,footer:button('Batal','modal-close')+button('Tambah kategori','save-category','primary')});const save=e=>{e.preventDefault();const form=panel.querySelector('form');if(form.reportValidity())void mutate(panel,()=>addCategory(...context(),form.elements.name.value,api.signal),'Kategori berhasil ditambahkan.');};on(panel,'submit',save);on(panel,'click',e=>{closeAction(e);if(e.target.closest('[data-ops="save-category"]'))save(e);});}
  function paymentModal(id,group){const existing=(api.data.settings.payment_methods||[]).find(p=>p.id===id);const p=existing||{id:newId('PAY'),name:'',type:PAYMENT_TYPES.includes(group)?group:'QRIS',is_active:true,customer_mdr:0,merchant_mdr:0};const panel=modal({title:existing?'Ubah metode pembayaran':'Tambah metode pembayaran',description:'Metode akan tersedia di kasir setelah pengaturan tersinkron.',content:`<form class="ops-modal-form"><div class="ops-form-grid"><label class="field ops-field"><span>Kelompok pembayaran</span><select class="input" name="type">${PAYMENT_TYPES.map(type=>`<option ${type===p.type?'selected':''}>${escape(type)}</option>`).join('')}</select></label>${input('Nama metode','name',p.name,'text','required maxlength="100" placeholder="Contoh: QRIS BCA"')}${input('Biaya pelanggan (%)','customer_mdr',p.customer_mdr||0,'number','required min="0" max="100" step="0.01"')}${input('Biaya merchant (%)','merchant_mdr',p.merchant_mdr||0,'number','required min="0" max="100" step="0.01"')}</div><div class="ops-setting-row divided"><div><h3>Aktifkan metode</h3><p>Tampilkan sebagai pilihan kasir.</p></div>${toggle('is_active',p.is_active,'Aktifkan metode')}</div><p class="ops-inline-error" data-ops-form-error hidden role="alert"></p></form>`,footer:`${existing?button('Hapus metode','delete-payment'):''}${button('Batal','modal-close')}${button('Simpan metode','save-payment','primary')}`});const save=e=>{e.preventDefault();const form=panel.querySelector('form');if(!form.reportValidity())return;const data=new FormData(form);void mutate(panel,()=>savePayment(...context(),{...Object.fromEntries(data),id:p.id,is_active:data.get('is_active')==='on'},existing?.id,api.signal,false,existing),'Metode pembayaran tersimpan.');};on(panel,'submit',save);on(panel,'click',e=>{closeAction(e);if(e.target.closest('[data-ops="save-payment"]'))save(e);if(e.target.closest('[data-ops="delete-payment"]')&&existing&&!busy){const confirm=modal({title:'Hapus metode pembayaran?',description:existing.name+' tidak lagi menjadi pilihan kasir. Riwayat pembayaran tetap tersimpan.',content:'<p class="ops-inline-error" data-ops-form-error role="alert" hidden></p>',footer:button('Batal','modal-close')+button('Hapus metode','confirm-payment-delete','primary')});on(confirm,'click',ev=>{closeAction(ev);if(ev.target.closest('[data-ops="confirm-payment-delete"]'))void mutate(confirm,()=>savePayment(...context(),{},existing.id,api.signal,true,existing),'Metode pembayaran dihapus.');});}});}
  function staffModal(id){const existing=api.data.staff.find(s=>s.id===id);if(existing?.role==='owner')return;const p=existing||{id:newId('S'),name:'',role:'cashier'};const panel=modal({title:existing?'Edit staf':'Tambah staf / kasir',description:'Akses berlaku pada outlet '+api.outlet.name+'.',content:`<form class="ops-modal-form" autocomplete="off"><div class="ops-form-grid">${input('Nama staf','name',p.name,'text','required maxlength="200"')}<label class="field ops-field"><span>Peran</span><select class="input" name="role">${['cashier','staff','admin'].map(role=>`<option value="${role}" ${role===p.role||(role==='admin'&&p.role==='manager')?'selected':''}>${roles[role]}</option>`).join('')}</select></label><label class="field ops-field full"><span>PIN 6 angka (opsional)</span><input class="input" type="password" inputmode="numeric" name="pin" pattern="[0-9]{6}" minlength="6" maxlength="6" autocomplete="new-password" placeholder="${existing?'Kosongkan untuk mempertahankan PIN':'Kosongkan untuk PIN default 123456'}"><small>${existing?'Kosongkan untuk mempertahankan PIN sekarang.':'PIN staf baru adalah 123456 jika kolom ini kosong.'} PIN tidak akan ditampilkan atau dibaca kembali.</small></label></div><div class="ops-access-info ops-staff-role-note">${icon('shield')}Kasir dapat mencatat pengeluaran tanpa akses laporan penjualan atau laba rugi. Staf hanya absen tidak bisa masuk kasir.</div><p class="ops-inline-error" data-ops-form-error hidden role="alert"></p></form>`,footer:`${existing?button('Hapus staf','delete-staff'):''}${button('Batal','modal-close')}${button('Simpan staf','save-staff','primary')}`});const save=e=>{e.preventDefault();const form=panel.querySelector('form');if(!form.reportValidity())return;const name=form.elements.name.value,role=form.elements.role.value,pin=form.elements.pin.value;void mutate(panel,async()=>{await saveStaff(...context(),{id:p.id,name,role,pin},existing,api.signal);form.elements.pin.value='';},'Staf berhasil disimpan.');};on(panel,'submit',save);on(panel,'click',e=>{closeAction(e);if(e.target.closest('[data-ops="save-staff"]'))save(e);if(e.target.closest('[data-ops="delete-staff"]')&&existing&&!busy)confirmDelete('staf',existing,()=>deleteStaff(...context(),existing,api.signal));});}
  async function unitImportOptions() {
    const attempt=++importAttempt;
    try{
      const {openUnitWorkbookModal}=await import('./dashboard-unit-workbook-modal.js');
      if(!current()||attempt!==importAttempt)return;
      openUnitWorkbookModal({data:api.data,modal,signal:()=>modalController.signal,current,
        close:()=>{modalController.abort();api.closeModal();},download:readyWorkbook,openProduct:unitProductModal});
    }catch(error){if(current()&&attempt===importAttempt)toast(error.message);}
  }
  function updateTemplateControl() {
    const count=api.data.products.filter(p=>!p.deleted_at).length;
    const parts=productWorkbookParts(count);
    const label=parts.length>1
      ? '<label>Bagian katalog <select data-product-part>'+parts.map(part=>
        '<option value="'+part.number+'">Bagian '+part.number+' dari '+parts.length+' · Produk '+part.first+'–'+part.last+'</option>'
      ).join('')+'</select></label>'
      : '<span>'+count+' produk outlet '+escape(api.outlet.name)+'</span>';
    return '<div class="ops-import-template">'+label+
      '<button type="button" class="ops-text-button" data-ops="template-update">'+(parts.length>1?'Unduh bagian terpilih (.xlsx)':'Unduh template ubah (.xlsx)')+'</button></div>';
  }
  function importOptions(){
    const panel=modal({title:'Impor produk',description:'Gunakan template Excel sesuai kebutuhan, lalu periksa hasil impor sebelum menyimpan.',content:`<div class="ops-import-choices"><button class="ops-import-choice" data-ops="import-add"><span class="ops-metric-icon">${icon('plus')}</span><span><strong>Tambah produk massal</strong><small>Template dengan satu produk contoh untuk diubah atau dihapus sebelum impor.</small></span>${icon('chevron')}</button><button class="ops-import-choice" data-ops="import-update"><span class="ops-metric-icon blue">${icon('sync')}</span><span><strong>Ubah produk massal</strong><small>Perbarui produk outlet berdasarkan ID produk. Saldo stok dipertahankan.</small></span>${icon('chevron')}</button></div><div class="ops-import-template"><span>Untuk menambahkan produk baru</span><button type="button" class="ops-text-button" data-ops="template-add">Unduh template tambah (.xlsx)</button></div>${updateTemplateControl()}<p class="ops-footnote">Excel maksimal 5 MB dan 500 produk per impor. Gunakan kategori yang ada atau ketik nama kategori baru. Kategori baru dibuat pada outlet terpilih saat Simpan. Gunakan Y atau T untuk kolom pilihan. Hanya file Excel (.xlsx) yang dapat diimpor.</p><p class="ops-inline-error" data-ops-form-error hidden role="alert"></p>`,footer:button('Batal','modal-close')});
    on(panel,'click',event=>{
      closeAction(event);const trigger=event.target.closest('[data-ops]'),action=trigger?.dataset.ops;
      if(action==='template-add'||action==='template-update')void downloadWorkbook(action==='template-add'?'add':'update',trigger,panel);
      if(action==='import-add'||action==='import-update')importFile(action==='import-add'?'add':'update');
    });
  }
  function importFile(mode){
    let entries;const update=mode==='update';
    const panel=modal({title:update?'Ubah produk massal':'Tambah produk massal',description:'File diperiksa pada perangkat ini sebelum ada data yang disimpan.',content:`<div class="ops-upload-zone"><span>${icon('up')}</span><h3>Pilih file Excel produk</h3><p>${update?'Unduh template ubah, lalu isi perubahan yang diperlukan. Pertahankan ID produk. Kolom kosong mempertahankan nilai sekarang dan saldo stok tetap.':'Ganti atau hapus produk contoh di baris 5, lalu isi produk Anda. Pilih kategori yang ada atau ketik nama kategori baru.'}</p><label class="btn btn-primary ops-file-button">Pilih file (.xlsx)<input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" data-ops-import-file></label><small>Maksimal 500 produk · File Excel maksimal 5 MB</small></div>${update?updateTemplateControl():'<div class="ops-import-template"><span>Satu produk contoh, petunjuk, dan daftar kategori outlet. Ganti nama dan SKU contoh sebelum impor.</span><button type="button" class="ops-text-button" data-ops="template-add">Unduh template tambah (.xlsx)</button></div>'}<div data-ops-import-review aria-live="polite"></div><p class="ops-inline-error" data-ops-form-error hidden role="alert"></p>`,footer:button('Batal','modal-close')+'<button class="btn btn-primary" data-ops="commit-import" disabled>Simpan produk</button>'});
    const modalSignal=modalController.signal,outletId=api.outlet.id;
    const active=attempt=>current()&&panel.isConnected&&!modalSignal.aborted&&attempt===importAttempt&&api.outlet.id===outletId&&api.data.outletId===outletId;
    on(panel,'change',async event=>{
      if(!event.target.matches('[data-ops-import-file]')||busy)return;
      const file=event.target.files?.[0],attempt=++importAttempt;
      // Let the browser fire change again for the same filename after corrections.
      event.target.value='';
      entries=null;panel.querySelector('[data-ops="commit-import"]').disabled=true;
      const review=panel.querySelector('[data-ops-import-review]');
      panel.querySelector('[data-ops-form-error]').hidden=true;
      review.innerHTML='<p class="ops-saving" role="status"><span class="ops-loading-spinner"></span>Memeriksa file produk…</p>';
      review.setAttribute('aria-busy','true');
      try{
        if(!file)throw new Error('Pilih file Excel (.xlsx) produk.');
        if(!/\.xlsx$/i.test(file.name))throw new Error('Format file harus Excel (.xlsx). Gunakan template Excel VORA.');
        if(file.size>5*1024*1024)throw new Error('Pilih file Excel maksimal 5 MB.');
        const bytes=await file.arrayBuffer();if(!active(attempt))return;
        const rows=await readProductWorkbook(bytes,mode,outletId);if(!active(attempt))return;
        const prepared=prepareImportRows(rows,mode,api.data,outletId,{xlsx:true});
        if(!active(attempt))return;
        entries=prepared;
        const newCategories=[...new Set(entries.map(row=>row.newCategory).filter(Boolean))];
        const categoryReview=newCategories.length?`<div class="ops-note ops-import-categories"><strong>${newCategories.length} kategori baru akan dibuat</strong><p>Hanya pada outlet ${escape(api.outlet.name)} setelah Anda memilih Simpan produk. Kategori yang sudah ada akan digunakan kembali.</p><ul>${newCategories.map(name=>`<li>${escape(name)}</li>`).join('')}</ul></div>`:'';
        review.innerHTML=`<div class="ops-review-summary"><span>${icon('check')}</span><div><h3>${entries.length} produk siap disimpan</h3><p>${escape(file.name)} · seluruh baris lolos validasi</p></div></div>${categoryReview}<div class="table-wrap"><table class="ops-table compact"><thead><tr><th>SKU</th><th>Nama</th><th>Kategori</th><th>Harga</th></tr></thead><tbody>${entries.slice(0,10).map(row=>`<tr><td>${escape(row.draft.sku)}</td><td>${escape(row.draft.name)}</td><td>${escape(row.draft.category)}${row.newCategory?' <span class="ops-import-category-state">Kategori baru</span>':''}</td><td>${currency(row.draft.price)}</td></tr>`).join('')}</tbody></table></div><p class="ops-footnote">Menampilkan ${Math.min(10,entries.length)} dari ${entries.length} baris. Penyimpanan dilakukan per produk. Jika proses terhenti, produk dan kategori yang sudah tersimpan tetap ada; klik Simpan kembali untuk melanjutkan baris yang belum selesai.</p>`;
        panel.querySelector('[data-ops="commit-import"]').disabled=false;
      }catch(error){if(active(attempt)){
        if(Array.isArray(error.issues)&&error.issues.length){
          const issues=error.issues;
          review.innerHTML=`<div class="ops-note" role="alert"><strong>${issues.length} masalah ditemukan di template</strong><p>Perbaiki sel di bawah, simpan file, lalu pilih lagi file Excel yang sama. Belum ada produk yang disimpan.</p></div><div class="table-wrap"><table class="ops-table compact"><thead><tr><th>Baris</th><th>Sel</th><th>Kolom</th><th>Cara memperbaiki</th></tr></thead><tbody>${issues.slice(0,50).map(item=>`<tr><td>${escape(item.line)}</td><td>${escape(item.cell||'—')}</td><td>${escape(item.field||'—')}</td><td>${escape(item.message)}</td></tr>`).join('')}</tbody></table></div>${issues.length>50?'<p class="ops-footnote">Menampilkan 50 masalah pertama. Unggah lagi setelah dikoreksi untuk memeriksa sisanya.</p>':''}`;
        }else{
          review.textContent='';
          inlineError(panel,error);
        }
      }}
      finally{if(active(attempt))review.removeAttribute('aria-busy');}
    });
    on(panel,'click',event=>{
      closeAction(event);const trigger=event.target.closest('[data-ops]'),action=trigger?.dataset.ops;
      if(action===`template-${mode}`)void downloadWorkbook(mode,trigger,panel);
      if(action!=='commit-import'||!entries||busy||!active(importAttempt))return;
      const commit=panel.querySelector('[data-ops="commit-import"]'),prepared=entries;
      void mutate(panel,async()=>{
        const result=await runImport(...context(),prepared,api.signal,progress=>{commit.textContent=`Menyimpan ${progress.completed}/${progress.total}…`;});
        if(result.failed.length)throw new Error(`${result.completed}/${result.total} produk tersimpan. Baris ${result.failed[0].line}: ${result.failed[0].message}. Kategori yang sudah dibuat tetap tersimpan. Klik Simpan untuk melanjutkan baris yang belum berhasil tanpa membuat ulang kategori tersebut.`);
      },'Semua produk dalam file berhasil disimpan.');
    });
  }
  async function saveSettings(form,event){event.preventDefault();if(!form.reportValidity())return;const fields=new FormData(form),kind=form.dataset.opsSettingsForm;let changes,field;
    if(kind==='business'){field='profile_data';changes={businessName:fields.get('businessName').trim(),address:fields.get('address').trim(),phone:fields.get('phone').trim(),email:fields.get('email').trim(),wifiPassword:fields.get('wifiPassword'),timezone:fields.get('timezone'),registerCloseSchedule:{enabled:fields.get('registerCloseEnabled')==='on',time:fields.get('registerCloseTime')}};if(logoDraft)changes.logoUri=logoDraft;}
    if(kind==='tax'){
      field='tax_config';
      const baseline=api.data.settings.tax_config||{};
      const scope=fields.get('ppnScope');
      const names=scope==='categories'?fields.getAll('ppnCategories'):[];
      const archived=baseline.ppnScope==='categories'&&Array.isArray(baseline.ppnCategories)&&!baseline.ppnCategories.length;
      if(scope==='categories'&&!names.length&&(!archived||(!baseline.ppnActive&&fields.get('ppnActive')==='on'))){
        inlineError(form,new Error('Pilih minimal satu kategori pajak atau gunakan Semua produk.'));
        form.querySelector('[name="ppnCategories"],[name="ppnScope"][value="categories"]').focus();
        return;
      }
      changes={ppnActive:fields.get('ppnActive')==='on',ppnRate:Number(fields.get('ppnRate')),serviceActive:fields.get('serviceActive')==='on',serviceRate:Number(fields.get('serviceRate')),serviceTaxable:fields.get('serviceTaxable')==='on',isInclusive:fields.get('isInclusive')==='true'};
      if(scope==='categories'||baseline.ppnScope!=null||baseline.ppnCategories!=null){
        changes.ppnScope=scope;
        const old=Array.isArray(baseline.ppnCategories)?baseline.ppnCategories:[];
        const selection=new Set(names);
        if(old.length!==names.length||old.some(name=>!selection.has(name))||scope!==baseline.ppnScope)changes.ppnCategories=names;
      }
    }
    if(kind==='rounding'){field='rounding_config';changes={cashActive:fields.get('cashActive')==='on',cashMultiplier:Number(fields.get('cashMultiplier')),nonCashActive:fields.get('nonCashActive')==='on',nonCashMultiplier:Number(fields.get('nonCashMultiplier'))};}
    if(kind==='receipt'){field='receipt_data';changes=Object.fromEntries(Object.keys(receiptDefaults).map(key=>[key,state.receipt[key]]));}
    if(field){const baseline=api.data.settings[field]||{};changes=Object.fromEntries(Object.entries(changes).filter(([key,value])=>JSON.stringify(value)!==JSON.stringify(baseline[key])));if(!Object.keys(changes).length){toast('Tidak ada perubahan untuk disimpan.');return;}await mutate(form,()=>patchSettings(...context(),field,changes,api.signal,baseline),'Pengaturan berhasil disimpan.',{close:false});}
  }
  container.addEventListener('keydown',event=>{
    if(event.key==='Enter'&&event.target.matches('[data-tax-search]'))event.preventDefault();
  },{signal:abortController.signal});
  container.addEventListener('input',event=>{if(!current())return;const el=event.target;if(el.matches('[data-ops-search]')){state.search=el.value;state.page=0;container.querySelector('[data-ops-products]').innerHTML=productRows();container.querySelector('[data-ops-count]').textContent=`${filtered().length} dari ${api.data.products.length} produk`;container.querySelector('[data-ops-pagination]').innerHTML=pagination();}
    if(el.matches('[data-tax-search]'))filterTaxPicker(el);
    if(el.matches('[data-ops-receipt]')){const key=el.dataset.opsReceipt;if(key==='footer')state.receipt.footer=el.value;else state.receipt[key]=el.checked;container.querySelector('[data-ops-receipt-preview]').innerHTML=receiptPreview();}}, {signal:abortController.signal});
  container.addEventListener('change',event=>{if(!current())return;const el=event.target;if(el.matches('[data-ops-category]')){state.category=el.value;state.page=0;container.querySelector('[data-ops-products]').innerHTML=productRows();container.querySelector('[data-ops-count]').textContent=`${filtered().length} dari ${api.data.products.length} produk`;container.querySelector('[data-ops-pagination]').innerHTML=pagination();}
    if(el.matches('[name=ppnScope],[name=ppnCategories],[name=ppnActive]'))updateTaxPicker(el.form);
    if(el.matches('[data-ops-paper]')){state.paper=el.value;container.querySelector('[data-ops-receipt-preview]').innerHTML=receiptPreview();}
    if(el.matches('[data-ops-logo]')){const file=el.files?.[0];if(!file||busy)return;const form=el.closest('form');busy=true;el.disabled=true;const label=form.querySelector('[data-ops-logo-state]');label.textContent='Mengunggah logo…';void uploadLogo(...context(),file,api.signal).then(url=>{guard();logoDraft=url;label.textContent='Logo diunggah. Tekan Simpan perubahan untuk memakainya.';}).catch(error=>{if(current()){label.textContent='Logo belum berhasil diunggah.';inlineError(form,error);}}).finally(()=>{busy=false;el.disabled=false;});}}, {signal:abortController.signal});
  container.addEventListener('submit',event=>{if(event.target.matches('[data-ops-settings-form]'))void saveSettings(event.target,event);},{signal:abortController.signal});
  container.addEventListener('click',event=>{const el=event.target.closest('[data-ops]');if(!el||!current()||busy)return;const action=el.dataset.ops;
    if(action==='settings-tab'&&availableTabs().some(([key])=>key===el.dataset.tab)){api.navigate('settings?tab='+el.dataset.tab);}
    if(action==='product-tab'){state.tab=el.dataset.tab;state.page=0;rerender('products');}
    if(action==='prev-page'||action==='next-page'){state.page=Math.max(0,state.page+(action==='next-page'?1:-1));rerender('products');}
    if(action==='add-product'||action==='edit-product')productModal(el.dataset.id);
    if(action==='product-units')unitProductModal(el.dataset.id);
    if(action==='add-category')categoryModal();
    if(action==='manage-extras')extraLibraryModal();
    if(action==='special-prices'&&hasSpecialPricing(api.data,api.outlet))api.navigate('settings?tab=pricing');
    if(action==='add-payment'||action==='edit-payment')paymentModal(el.dataset.id,el.dataset.group);
    if(action==='add-staff'||action==='edit-staff')staffModal(el.dataset.id);
    if(action==='export-products')void downloadWorkbook('export',el);
    if(action==='import-options'){
      if(api.data.multiUnitLoadError){toast(api.data.multiUnitLoadError);return;}
      if(api.unitPilot && api.data.inventorySetup?.dashboard_unit_live===true){void unitImportOptions();return;}
      importOptions();
    }
    if(action==='receipt-preview')container.querySelector('[data-ops-receipt-panel]')?.scrollIntoView({behavior:'smooth',block:'start'});
  },{signal:abortController.signal});
  bindPricing();
  return ()=>{unitCleanup?.();importAttempt++;abortController.abort();modalController?.abort();pricingCleanup?.();commissionCleanup?.();logoDraft=null;};
}
