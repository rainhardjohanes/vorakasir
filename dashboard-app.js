import { loadRefundRegister } from '/dashboard-refund-register.js';
import { loadSalesAnalysis, renderSalesAnalysis } from '/dashboard-sales-analysis.js';
import { loadShiftReportSnapshot } from '/dashboard-shift-report-data.js';
import { renderShiftReport, bindShiftReport, readShiftReportFilters } from '/dashboard-shift-report.js';
import { buildShiftReportModel } from '/dashboard-shift-report-model.js';
import { createShiftReportWorkbook } from '/dashboard-shift-report-workbook.js';
import { createShiftReportPrintMarkup } from '/dashboard-shift-report-print.js';
import { customerDirectoryShell, bindCustomers } from '/dashboard-customers.js';
import { renderTaxReport, bindTaxReport, readTaxReportFilters } from '/dashboard-tax-report.js';
import { createTaxReportWorkbook } from '/dashboard-tax-report-workbook.js';
import { createTaxReportPrintMarkup } from '/dashboard-tax-report-print.js';
import { promotionsShell, mountPromotions } from '/dashboard-promotions.js';
import { loadUnpaidOrders } from '/dashboard-unpaid-orders-data.js';
import { renderUnpaidOrders, bindUnpaidOrders } from '/dashboard-unpaid-orders.js';
import { loadOutletFeatures, hasCommissionPilot } from '/dashboard-operations-data.js';
import { loadCommissionReport, commissionMemory } from '/dashboard-commissions-data.js?v=reportwindow1';
import { renderCommissionReport, bindCommissionReport, readCommissionReportFilters } from '/dashboard-commissions.js';
import { createCommissionWorkbook } from '/dashboard-commission-workbook.js';
import { loadStaffPerformance } from '/dashboard-staff-performance-data.js?v=reportwindow1';
import { renderStaffPerformance, bindStaffPerformance, readStaffPerformanceFilters } from '/dashboard-staff-performance.js';
import { createStaffPerformanceWorkbook } from '/dashboard-staff-performance-workbook.js';
import { createStaffPerformancePrintMarkup } from '/dashboard-staff-performance-print.js';
import { config } from '/dashboard-config.js';
import { loadOutlets, loadReport, requestScope, outletDisplayName } from '/dashboard-data.js';
import { identityGuard, validatePublicConfig, boundedFetch } from '/dashboard-session.js';
import { createAuthStorage, finishAuthLogout } from '/dashboard-auth-session.js';
import { icon, escape as h } from '/dashboard-icons.js';
import { renderAuth, bindAuth } from '/dashboard-auth.js';
import { renderReport, bindReport, readSalesFilters } from '/dashboard-reports.js';
import { loadOperations, renderOperations, bindOperations } from '/dashboard-operations.js?v=20261214.extra1-taxscope1';
import { formatRange, mountDateRange, validateSalesRange } from '/dashboard-date-range.js?v=reportwindow1';
import { renderSubscriptionCard, billingReturnId } from '/dashboard-subscription.js?v=billing2';
import { createReportWorkbook, reportWorkbookModel, REPORT_XLSX_MIME } from '/dashboard-report-workbook.js?v=salespdf1';
import { createExtraWorkbook } from '/dashboard-extra-reports.js';
import { createReportPrintMarkup } from '/dashboard-report-print.js';

validatePublicConfig(config);
let storage;
try { sessionStorage.setItem('vora-storage-check','1'); sessionStorage.removeItem('vora-storage-check'); storage = sessionStorage; } catch {}
function createClient(authStorage) {
  return window.supabase.createClient(config.supabaseUrl, config.supabaseKey, {
    global: { fetch: boundedFetch },
    auth: { storage: authStorage, storageKey: 'vora-backoffice-auth', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
}
let authStorage = createAuthStorage(storage), client = createClient(authStorage);
const app = document.querySelector('#app'), modalRoot = document.querySelector('#modal-root');
const identity = identityGuard(), outletsScope = requestScope(), pageScope = requestScope();
const recentCommission = commissionMemory();
const useReportService=document.querySelector('meta[name="vora-report-service"]')?.content==='v1';
let serviceModule;
const authRoutes = new Set(['login','signup','verify','business','forgot','reset']);
let billingReturn = location.search ? billingReturnId(location.search) : null;
const operationRoutes = new Set(['subscription','products','settings','promotions','customers','inventory']);
// These views all expose individual receipts in their downloads.
const salesDetails = new Set(['sales','overview','reports']);
const titles = {
  subscription:['Langganan','Pilih paket dan lihat riwayat pembayaran untuk outlet ini.'],
  'attendance-report':['Absensi karyawan','Lihat catatan masuk dan pulang karyawan pada outlet terpilih.'],
  'sales-analysis':['Analisis penjualan','Bandingkan periode, outlet, waktu penjualan, dan jenis pesanan.'],
  overview:['Dashboard penjualan','Perkembangan bisnis dan transaksi outlet Anda.'],
  reports:['Pusat laporan','Laporan operasional dari transaksi yang sudah tersinkron.'],
  sales:['Laporan penjualan','Telusuri transaksi dan penerimaan penjualan.'],
  'saved-orders':['Pesanan tersimpan','Pantau pesanan terbuka, rincian layanan, dan sisa tagihan outlet Anda.'],
  profit:['Laba & rugi','Pendapatan, HPP, dan biaya usaha dalam satu laporan.'],
  'product-report':['Penjualan per produk','Kenali produk yang paling banyak dipilih pelanggan.'],
  'shift-report':['Laporan tutup kasir','Rincian penjualan, pembayaran, arus kas, dan penutupan setiap shift.'],
  'tax-report':['Laporan pajak','Pajak transaksi dan koreksi refund pada periode terpilih.'],
  payments:['Metode pembayaran','Penerimaan tunai dan nontunai outlet Anda.'],
  'commission-report':['Komisi staf','Komisi transaksi lunas dan pengurang refund berdasarkan staf penerima.'],
  'staff-performance':['Kinerja staf','Layanan, penjualan item, dan komisi berdasarkan staf pelaksana.'],
  'staff-report':['Kinerja kasir','Ringkasan transaksi berdasarkan nama kasir pada struk.'],
  refunds:['Refund & pembatalan','Riwayat pembatalan pesanan dan pengembalian pembayaran.'],
  expenses:['Biaya usaha','Biaya operasional yang tercatat dari aplikasi kasir.'],
  promotions:['Diskon & promo','Kelola penawaran yang tersedia di kasir outlet Anda.'],
  customers:['Pelanggan','Riwayat layanan, pembayaran, dan catatan setiap pelanggan outlet Anda.'],
  inventory:['Stok, pembelian & resep','Kelola bahan, pemasok, dan pemakaian stok di outlet ini.'],
  products:['Produk & kategori','Kelola katalog dan impor atau ekspor data produk.'],
  settings:['Pengaturan','Atur profil bisnis, pajak, pembayaran, struk, dan staf.'],
};
const day = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
function rangePreset(value) { const end=new Date(),start=new Date(end); if(value==='month')start.setDate(1);if(value==='week')start.setDate(start.getDate()-6); return { start:day(start),end:day(end) }; }
const state = { user:null,outlets:[],outletId:'',ready:false,loading:true,error:'',report:null,data:null,unpaid:null,commissionPilotEnabled:false,commissionStatus:'unknown',commissionSignal:null,commissionBlocked:false,range:rangePreset('month') };
let cleanupPage, renderSequence=0, authBusy=false, logoutBusy=false, toastTimer, modalCleanup, focusBeforeModal;
let subscriptionRefreshRequest=null;
let manualRefreshBusy=false, manualRefreshAt=0;
function refreshHasDraft() {
  if(modalRoot.childElementCount)return true;
  return [...app.querySelectorAll('#page-content form input,#page-content form textarea,#page-content form select')].some(field=>{
    if(['submit','button','hidden'].includes(field.type))return false;
    if(['checkbox','radio'].includes(field.type))return field.checked!==field.defaultChecked;
    if(field.tagName==='SELECT')return [...field.options].some(option=>option.selected!==option.defaultSelected);
    return field.value!==field.defaultValue;
  });
}
function beginManualRefresh() {
  if(manualRefreshBusy||state.loading||!state.user)return false;
  if(refreshHasDraft()){toast('Simpan atau batalkan isian Anda dahulu sebelum memuat ulang data.');return false;}
  if(!navigator.onLine){toast('Hubungkan internet untuk memuat data terbaru.');return false;}
  const key=`vora-dashboard-refresh:${state.user.id}`, now=Date.now();
  let saved=0;try{saved=Number(storage?.getItem(key))||0;}catch{}
  const remaining=Math.max(manualRefreshAt,saved)+30000-now;
  if(remaining>0){toast(`Data dapat dimuat ulang dalam ${Math.ceil(remaining/1000)} detik.`);return false;}
  manualRefreshAt=now;try{storage?.setItem(key,String(now));}catch{}
  manualRefreshBusy=true;return true;
}
async function refreshDashboard() {
  if(!beginManualRefresh())return;
  recentCommission.clear();
  try{await(state.outlets.length?render():refreshSession());}
  finally{manualRefreshBusy=false;}
}
let restoringSession=true, restoredUserId=null, logoutEventSeen=false, pendingAuthUserId=null, logoutStorageError=null;
const mobile = window.matchMedia('(max-width:1024px)');
const outlet = () => state.outlets.find(o=>o.id===state.outletId);
const route = () => { const name=location.hash.slice(1).split('?')[0]; return name==='data'?'products':titles[name]||authRoutes.has(name)?name:'overview'; };
function syncMenuAccess() { const sidebar=document.querySelector('.sidebar'); if(sidebar)sidebar.inert=mobile.matches&&!document.body.classList.contains('menu-open'); }
mobile.addEventListener('change',syncMenuAccess);
function toast(message) { const stack=document.querySelector('#toast-stack');stack.innerHTML=`<div class="toast">${icon('info')}<span>${h(message)}</span></div>`;clearTimeout(toastTimer);toastTimer=setTimeout(()=>stack.replaceChildren(),6000); }
function closeModal() { modalCleanup?.abort();modalCleanup=null;modalRoot.replaceChildren();document.body.classList.remove('modal-open');document.querySelector('.main-shell')?.removeAttribute('inert');document.querySelector('.sidebar')?.removeAttribute('inert');document.querySelector('.topbar')?.removeAttribute('inert');syncMenuAccess();if(focusBeforeModal?.isConnected)focusBeforeModal.focus(); }
function modal({title,description='',content,footer=''}) {
  if(!modalRoot.childElementCount)focusBeforeModal=document.activeElement;
  modalCleanup?.abort();modalCleanup=new AbortController();
  modalRoot.innerHTML=`<div class="modal-layer"><section class="modal-panel" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><header class="modal-head"><div><h2 id="dialog-title">${h(title)}</h2><p>${h(description)}</p></div><button class="icon-btn" data-close-modal aria-label="Tutup dialog">${icon('cross')}</button></header><div class="modal-body">${content}</div>${footer?`<footer class="modal-footer">${footer}</footer>`:''}</section></div>`;
  document.body.classList.add('modal-open');document.querySelector('.main-shell')?.setAttribute('inert','');document.querySelector('.sidebar')?.setAttribute('inert','');document.querySelector('.topbar')?.setAttribute('inert','');
  const panel=modalRoot.querySelector('.modal-panel');panel.querySelector('input,select,button,a')?.focus();return panel;
}
function safeError(error) {
  if (!navigator.onLine) return 'Pasang koneksi internet untuk membuka atau menyimpan data dashboard.';
  if (error?.status===401 || error?.code==='PGRST301') return 'Sesi akun berakhir. Keluar lalu masuk kembali.';
  const message=String(error?.message||'');
  if (/^(Pilih |Data tidak sesuai|Data lintas|Data periode|Halaman laporan|Riwayat refund|Outlet tidak tersedia)/.test(message)) return message;
  return 'Data belum dapat dimuat lengkap. Periksa koneksi lalu coba lagi. Jika berulang, hubungi dukungan VORA.';
}
function navigate(target) {
  if(authBusy){toast('Proses akun sedang berlangsung. Mohon tunggu sebentar.');return;}
  if(!titles[target.split('?')[0]]&&!authRoutes.has(target.split('?')[0]))target='overview';
  if(location.hash===`#${target}`)void render();else location.hash=target;
}
function picker(isMobile=false) {
  const selected=outlet();return `<div class="outlet-picker ${isMobile?'outlet-picker-mobile':'outlet-picker-sidebar'}"><span class="outlet-picker-label">PILIH OUTLET</span><button class="outlet-picker-button" data-action="outlet" aria-haspopup="dialog">${icon('store')}<span><strong>${h(outletDisplayName(selected)||'Memuat outlet…')}</strong><small>${h(selected?.address||'Outlet bisnis Anda')}</small></span>${icon('down')}</button></div>`;
}
function brand() { return '<a href="#overview" data-route="overview" class="brand" aria-label="VORA POS — beranda"><span class="brand-mark"><img class="brand-logo" src="/dashboard-assets-vora-logo-transparent.png" alt="VORA POS"></span><span class="brand-subtitle">Dashboard<span>Kelola bisnis Anda</span></span></a>'; }
function initials() { return h((state.user?.email||'V').slice(0,2).toUpperCase()); }
function settingsTab() { return new URLSearchParams(location.hash.split('?')[1]||'').get('tab')||'business'; }
const menuLinks=current=>(key,label,glyph,active=current===key,child=false)=>`<a class="nav-item ${child?'nav-child ':''}${active?'active':''}" href="#${key}" data-route="${key}" ${active?'aria-current="page"':''}>${glyph?icon(glyph):''}<span>${label}</span></a>`;
function commissionEntry(current,expand=false) {
  const tab=settingsTab(),commission=current==='commission-report'||(current==='settings'&&tab==='commissions');
  const link=menuLinks(current);
  if(state.commissionStatus==='enabled')return `<details class="nav-section" data-commission-entry ${commission||expand?'open':''}><summary class="nav-item ${commission?'section-active':''}">${icon('wallet')}<span>Komisi staf</span>${icon('down')}</summary><div class="nav-children">${link('settings?tab=commissions','Grup komisi',null,current==='settings'&&tab==='commissions',true)}${link('commission-report','Laporan komisi',null,current==='commission-report',true)}</div></details>`;
  const busy=state.loading||state.commissionStatus==='checking', starter=state.commissionStatus==='starter';
  const label=busy?'Memeriksa…':starter?'Premium':'Cek akses';
  return `<button type="button" class="nav-item" data-commission-entry data-action="${starter?'commission-upgrade':'commission-retry'}" ${state.loading?'disabled aria-busy="true"':busy?'aria-disabled="true" aria-busy="true"':''}>${icon('wallet')}<span>Komisi staf</span><span class="nav-premium-label">${label}</span></button>`;
}
// The plan shown on the billing card can be stale. Only use the selected owner's
// server entitlements. A failed lookup or pending rollout is not a Starter plan.
function resetCommissionAccess(signal=null) {
  state.commissionSignal=signal;state.commissionBlocked=false;
  state.commissionPilotEnabled=false;state.commissionStatus='unknown';
}
function applyCommissionAccess(features,selected) {
  const owned=!!state.user?.id&&selected?.merchant_id===state.user.id&&selected.is_deleted===false&&outlet()?.id===selected.id;
  state.commissionPilotEnabled=owned&&features?.commission_verified===true&&hasCommissionPilot({outletId:selected.id,featureOwnerId:state.user.id,features},selected);
  state.commissionStatus='unknown';
  if(!owned||!features?.commission_verified||!features.subscription_active||features.source==='rollout_pending')return;
  if(features.tier==='premium'&&state.commissionPilotEnabled&&features.staff_commissions===true)state.commissionStatus='enabled';
  else if(features.tier==='starter'&&features.staff_commissions===false)state.commissionStatus='starter';
}
function replaceCommissionEntry(expand=false) {
  const entry=document.querySelector('[data-commission-entry]');
  if(!entry)return;
  const focused=document.activeElement===entry;
  entry.outerHTML=commissionEntry(route(),expand);
  if(focused&&!modalRoot.childElementCount){
    const next=document.querySelector('[data-commission-entry]');
    (next?.querySelector('summary')||next)?.focus({preventScroll:true});
  }
}
async function refreshCommissionMenu(interactive=false) {
  const selected=outlet(),signal=state.commissionSignal;
  if(!selected||!state.user?.id||selected.merchant_id!==state.user.id||selected.is_deleted!==false||
     !signal||signal.aborted||state.loading||state.commissionStatus==='checking')return;
  if(state.commissionBlocked)return render();
  const sequence=renderSequence,validIdentity=identity.capture();
  state.commissionStatus='checking';
  replaceCommissionEntry();
  let features;
  try{features=await loadOutletFeatures(client,selected,signal);}
  catch{features=null;}
  if(signal.aborted||sequence!==renderSequence||!validIdentity()||outlet()?.id!==selected.id)return;
  applyCommissionAccess(features,selected);
  replaceCommissionEntry(interactive);
  if(!interactive||modalRoot.childElementCount||state.commissionStatus==='enabled')return;
  if(state.commissionStatus==='starter')return modal({title:'Komisi staf tersedia di Premium',description:'Kelola komisi karyawan dengan paket yang sesuai untuk outlet Anda.',content:'<p>Fitur komisi staf merupakan bagian dari paket Premium. Silakan upgrade paket outlet untuk mengatur komisi karyawan dan melihat laporannya.</p><p>Hubungi tim VORA untuk informasi paket dan bantuan aktivasi.</p>',footer:'<button class="btn btn-secondary" data-close-modal>Tutup</button><a class="btn btn-primary" href="https://wa.me/6285755180005" target="_blank" rel="noopener noreferrer">Hubungi admin</a>'});
  toast('Akses komisi belum dapat dipastikan. Periksa koneksi dan status langganan, lalu coba lagi.');
}
function showCommissionNotice(current) {
  state.loading=false;state.commissionBlocked=true;
  const starter=state.commissionStatus==='starter';
  const message=starter?'Komisi staf tersedia di paket Premium.':'Akses komisi untuk outlet ini belum dapat dipastikan. Periksa koneksi dan status langganan, lalu coba lagi.';
  const button=starter?'<a class="btn btn-primary" href="#subscription" data-route="subscription">Lihat langganan</a>':'<button class="btn btn-primary" data-action="commission-retry">Coba lagi</button>';
  app.innerHTML=shell(current,`<div class="card error-state" role="alert"><h2>Komisi staf</h2><p>${message}</p>${button}</div>`);
  syncMenuAccess();
}
function sidebar(current) {
  const reports=['reports','sales','sales-analysis','shift-report','profit','product-report','payments','tax-report','staff-performance','attendance-report','staff-report','refunds','expenses'];
  const tab=settingsTab(),link=menuLinks(current);
  return `<button class="mobile-scrim" data-action="close-menu" aria-label="Tutup menu"></button><aside class="sidebar" aria-label="Navigasi dashboard">${picker()}<nav class="side-nav"><span class="nav-group-label">PENJUALAN</span>${link('overview','Ringkasan','grid')}${link('saved-orders','Pesanan tersimpan','clock')}<details class="nav-section" ${reports.includes(current)?'open':''}><summary class="nav-item ${reports.includes(current)?'section-active':''}">${icon('chart')}<span>Laporan usaha</span>${icon('down')}</summary><div class="nav-children">${reports.map(key=>link(key,key==='reports'?'Semua laporan':titles[key][0],null,current===key,true)).join('')}</div></details><span class="nav-group-label">KELOLA OUTLET</span>${link('products','Produk & kategori','box')}${link('inventory','Persediaan','layers')}${link('customers','Pelanggan','users')}${link('promotions','Diskon & promo','spark')}${link('settings?tab=users','Karyawan','users',current==='settings'&&tab==='users')}${commissionEntry(current)}${link('subscription','Langganan','receipt')}${link('settings','Pengaturan','settings',current==='settings'&&!['users','commissions'].includes(tab))}</nav><div class="side-bottom"><a class="sidebar-help" href="https://wa.me/6285755180005" target="_blank" rel="noopener noreferrer">${icon('help')}<span><strong>Perlu bantuan?</strong><small>Hubungi tim VORA</small></span>${icon('arrow')}</a><span class="sidebar-footnote">VORA POS · Bisnis lebih terpantau</span></div></aside>`;
}
function subscriptionPanel(current) {
  if(current==='subscription')return '';
  const card=renderSubscriptionCard(outlet(),state.user?.id,{page:current,loading:!!subscriptionRefreshRequest});
  if(!card.includes('subscription-active'))return card;
  return `<details class="subscription-fold"><summary><span><i aria-hidden="true"></i>Langganan aktif</span><span>Lihat masa aktif & bantuan ${icon('down')}</span></summary>${card}</details>`;
}
function shell(current,content) {
  const tab=settingsTab(), staff=current==='settings'&&tab==='users', commission=current==='commission-report'||(current==='settings'&&tab==='commissions');
  const [title,description]=staff?['Karyawan','Kelola staf dan hak akses outlet Anda.']:commission&&current==='settings'?['Grup komisi','Atur komisi dan karyawan penerima pada outlet terpilih.']:titles[current];
  const module=current==='inventory'?'inventory':staff||commission||['staff-performance','attendance-report'].includes(current)?'staff':['settings','promotions','subscription'].includes(current)?'settings':'sales';
  const moduleName={inventory:'Persediaan',sales:'Penjualan',staff:'Karyawan',settings:'Pengaturan'}[module];
  const isReport=!operationRoutes.has(current)&&current!=='saved-orders';
  const moduleLink=(key,target,label)=>`<a href="#${target}" data-route="${target}" class="module-tab ${module===key?'active':''}" ${module===key?'aria-current="page"':''}>${label}</a>`;
  return `<header class="topbar">${brand()}<button class="icon-btn menu-toggle" data-action="menu" aria-label="Buka menu navigasi" aria-expanded="false">${icon('menu')}</button><nav class="module-nav" aria-label="Modul bisnis">${moduleLink('sales','overview','Penjualan')}${moduleLink('inventory','inventory','Persediaan')}${moduleLink('staff','settings?tab=users','Karyawan')}${moduleLink('settings','settings','Pengaturan')}</nav><div class="top-actions"><button class="icon-btn" data-action="refresh" aria-label="Muat ulang data" ${state.loading?'disabled':''}>${icon('clock')}</button><button class="icon-btn search-button" data-action="search" aria-label="Cari menu">${icon('search')}</button><button class="top-profile" data-action="profile" aria-label="Akun dan keluar"><span class="avatar">${initials()}</span><span class="top-profile-copy"><strong>${h(outletDisplayName(outlet())||'Bisnis Anda')}</strong><small>Akun pemilik</small></span>${icon('down')}</button></div></header>${sidebar(current)}<div class="main-shell"><main class="dashboard-main" data-section="${staff?'staff':module}" id="main" tabindex="-1"><div class="mobile-outlet-context">${picker(true)}</div><div class="page-context"><span>${h(moduleName)}</span>${icon('chevron')}<strong>${h(title)}</strong></div><section class="page-heading"><div><h1>${h(title)}</h1><p>${h(description)}</p></div>${(isReport||current==='saved-orders')?`<div class="page-heading-actions"><button class="btn btn-primary" data-action="export" ${!(current==='saved-orders'?state.unpaid:state.report)||state.loading||state.error?'disabled':''}>${icon('download')} Ekspor Excel / PDF</button></div>`:''}</section>${isReport?`<section class="period-toolbar" aria-label="Filter laporan"><div><span class="period-label">Periode laporan</span><button class="btn btn-secondary period-select" data-action="period" aria-haspopup="dialog">${icon('calendar')}<span>${h(formatRange(state.range))}</span>${icon('down')}</button></div><p>${current==='sales-analysis'?'Cakupan':'Outlet'}: <strong>${h(current==='sales-analysis'&&new URLSearchParams(location.hash.split('?')[1]).get('scope')==='all'?'Semua outlet saya':outletDisplayName(outlet()))}</strong></p></section>`:''}${subscriptionPanel(current)}<div id="page-content">${content}</div><footer class="page-footer"><span>© VORA POS · ${h(outletDisplayName(outlet()))}</span><span>Data tersinkron dari aplikasi kasir</span></footer></main></div>`;
}
function loading(message='Memuat data outlet…') { return `<div class="loading-state" role="status"><span class="vora-spinner" aria-hidden="true"></span><strong>${h(message)}</strong><p>Mohon tunggu sebentar.</p></div>`; }
function errorView(message) { return `<div class="card error-state" role="alert"><h2>Data belum tersedia</h2><p>${h(message)}</p><button class="btn btn-primary" data-action="refresh">Coba lagi</button><button class="btn btn-secondary" data-action="logout">Keluar akun</button></div>`; }
function resetData() { clearPrintSnapshot(); subscriptionRefreshRequest=null;outletsScope.cancel();pageScope.cancel();state.outlets=[];state.outletId='';state.report=null;state.data=null;state.unpaid=null;resetCommissionAccess();state.ready=false;state.error='';cleanupPage?.();cleanupPage=null;closeModal(); }
async function adoptSession(session, preferredOutlet) {
  serviceModule?.clearRemote();
  recentCommission.clear();
  const user=session?.user||null;
  if(identity.id!==user?.id){identity.set(user?.id||null);resetData();}
  state.user=user;
  if(!user){state.loading=false;state.ready=true;await render();return;}
  const scope=outletsScope.begin(), validIdentity=identity.capture();state.loading=true;state.ready=false;state.error='';await render();
  try{
    const list=await loadOutlets(client,user.id,scope.signal);
    if(!scope.current()||!validIdentity())return;
    state.outlets=list;state.outletId=list.some(o=>o.id===preferredOutlet)?preferredOutlet:list.some(o=>o.id===state.outletId)?state.outletId:list[0]?.id||'';
    state.ready=true;state.loading=false;
    if(list.length&&billingReturn)window.history.replaceState(null,'',location.pathname+'#subscription');
    else if(list.length&&authRoutes.has(route()))location.hash='overview';
    else if(!list.length&&route()!=='business')location.hash='business';
    await render();
  }catch(error){if(!scope.current()||!validIdentity())return;state.error=safeError(error);state.ready=true;state.loading=false;await render();}
}
async function refreshSession(options={}) {
  const validIdentity=identity.capture();
  const {data,error}=await client.auth.getUser();
  if(options.signal?.aborted)return;
  if(error||!data.user){if(validIdentity())await logout();return;}
  if(!validIdentity()||(options.userId&&options.userId!==data.user.id))return;
  if(data.user.id!==state.user?.id){await logout();return;}
  await adoptSession({user:data.user},options.outletId||state.outletId);
}
function setAuthBusy(value) {
  authBusy=!!value;
  if(authBusy)return;
  const pendingId=pendingAuthUserId;pendingAuthUserId=null;
  if(!pendingId||pendingId===state.user?.id||logoutBusy)return;
  const version=authEvent;
  // The form may reject a stale/malformed result after the SDK already saved it.
  // Only the guarded onAuthenticated callback is allowed to adopt that identity.
  queueMicrotask(()=>{if(version===authEvent&&!authBusy&&!logoutBusy&&pendingId!==state.user?.id)void logout();});
}
function commonApi(sequence,signal) {
  const validIdentity=identity.capture();
  return {client,user:state.user,outlet:outlet(),data:state.data,report:state.report,unpaid:state.unpaid,range:{...state.range},signal,
    isCurrent:()=>sequence===renderSequence&&validIdentity()&&!signal?.aborted,
    navigate,toast,modal,closeModal,refresh:()=>render(),requestRefresh:refreshDashboard,refreshSession,canWrite:outlet()?.merchant_id===state.user?.id,
    exportShift:(shiftId,kind)=>{if(sequence===renderSequence&&validIdentity()&&!signal?.aborted&&route()==='shift-report')exportShiftReport(state.report,outlet(),{shiftId,kind});},
    setAuthBusy,
    onAuthenticated:session=>sequence===renderSequence&&validIdentity()?adoptSession(session):Promise.resolve(),print:()=>window.print()};
}
async function render() {
  clearPrintSnapshot();
  if(!state.user||operationRoutes.has(route()))recentCommission.clear();
  const sequence=++renderSequence;cleanupPage?.();cleanupPage=null;pageScope.cancel();closeModal();
  let current=route();document.body.classList.remove('menu-open');
  if(!state.user){
    current=authRoutes.has(current)&&current!=='business'?current:'login';document.body.classList.add('auth-mode');
    app.innerHTML=state.loading?loading('VORA menyiapkan sesi Anda…'):renderAuth(current,{user:null});
    if(logoutStorageError)app.innerHTML='<div class="loading-state" role="alert"><strong>Sesi lokal belum dapat dibersihkan.</strong><p>Izinkan penyimpanan browser lalu coba keluar lagi sebelum memakai akun lain.</p><button class="btn btn-primary" data-action="logout">Coba keluar lagi</button></div>';
    else if(!state.loading)cleanupPage=bindAuth(app,commonApi(sequence));
    document.title='VORA — Akun bisnis';window.scrollTo(0,0);return;
  }
  if(!state.ready){document.body.classList.remove('auth-mode');app.innerHTML=loading('Memuat daftar outlet Anda…');return;}
  if(state.error&&!state.outlets.length){app.innerHTML=errorView(state.error);return;}
  if(!state.outlets.length){document.body.classList.add('auth-mode');app.innerHTML=renderAuth('business',{user:state.user});cleanupPage=bindAuth(app,commonApi(sequence));return;}
  if(authRoutes.has(current))current='overview';
  document.body.classList.remove('auth-mode');document.title=`${titles[current][0]} · VORA Backoffice`;
  const scope=pageScope.begin(),validIdentity=identity.capture(),selected=outlet();state.loading=true;state.report=null;state.data=null;state.unpaid=null;resetCommissionAccess(scope.signal);state.error='';
  app.innerHTML=shell(current,loading());syncMenuAccess();window.scrollTo(0,0);
  if(salesDetails.has(current)){
    try { validateSalesRange(state.range); }
    catch(error){
      // A different report may have left a valid 93-day period selected.
      // Don't fetch or silently trim it when the user navigates to sales.
      state.loading=false;state.error=error.message;
      app.innerHTML=shell(current,`<div class="card error-state" role="alert"><h2>Pilih periode penjualan</h2><p>${h(state.error)}</p><button class="btn btn-primary" data-action="period">Ubah periode</button></div>`);
      syncMenuAccess();return;
    }
  }
  try{
    // Billing remains available after expiry. Never require report or POS feature access to renew.
    if(current==='subscription'){
      const {resolveBillingReturn,mountBilling}=await import('/dashboard-subscription-billing.js?v=billing2');
      if(sequence!==renderSequence||!scope.current()||!validIdentity())return;
      const returned=billingReturn?await resolveBillingReturn(client,state.user.id,state.outlets,billingReturn,scope.signal):null;
      if(sequence!==renderSequence||!scope.current()||!validIdentity())return;
      billingReturn=null;
      if(returned?.order)state.outletId=returned.order.outlet_id;
      state.loading=false;
      app.innerHTML=shell(current,loading('Memuat langganan…'));syncMenuAccess();
      cleanupPage=mountBilling(document.querySelector('#page-content'),commonApi(sequence,scope.signal),returned);
      // Billing is already usable, even if the separate entitlement check fails.
      await refreshCommissionMenu();
      return;
    }
    const features=!operationRoutes.has(current)?await loadOutletFeatures(client,selected,scope.signal):null;
    if(sequence!==renderSequence||!scope.current()||!validIdentity()||outlet()?.id!==selected.id)return;
    if(!operationRoutes.has(current))applyCommissionAccess(features,selected);
    if(!features?.staff_commissions||!features?.subscription_active)recentCommission.clear();
    if(current==='commission-report'&&!state.commissionPilotEnabled)return showCommissionNotice(current);
    const eventRegister = current === 'refunds' && new URLSearchParams(location.hash.split('?')[1]).get('tab') !== 'struk';
    if(useReportService&&!operationRoutes.has(current)){
      serviceModule=await import('/dashboard-remote.js?v=service1');
      if(!scope.current()||!validIdentity())return;
      const all=current==='sales-analysis'&&new URLSearchParams(location.hash.split('?')[1]).get('scope')==='all';
      const screen=await serviceModule.prepareScreen(commonApi(sequence,scope.signal),
        {view:current,all,eventRegister,features,refresh:manualRefreshBusy});
      if(!scope.current()||!validIdentity()||sequence!==renderSequence)return;
      if(current==='saved-orders')state.unpaid=screen.report;
      else state.report=screen.report;
      state.loading=false;
      app.innerHTML=shell(current,screen.html);syncMenuAccess();
      cleanupPage=screen.mount(document.querySelector('#page-content'));
      return;
    }
    const attendance = current === 'attendance-report' ? await Promise.all([
      import('/dashboard-attendance-data.js'),
      import('/dashboard-attendance.js'),
    ]) : null;
    const warehouse = current==='inventory' ? await Promise.all([
      import('/dashboard-inventory-data.js'),import('/dashboard-inventory.js')
    ]) : null;
    const value = warehouse ? await warehouse[0].loadInventoryWorkspace(client,state.user,selected,scope.signal,{tab:new URLSearchParams(location.hash.split('?')[1]).get('tab')}) : attendance ? await attendance[0].loadAttendanceReport(client,state.user,selected,state.range,scope.signal)
      : eventRegister ? await loadRefundRegister(client,state.user.id,selected,state.range,scope.signal) : current==='sales-analysis'
      ? await loadSalesAnalysis(client,state.user.id,selected,state.outlets,state.range,scope.signal,new URLSearchParams(location.hash.split('?')[1]).get('scope')==='all')
      : ['promotions','customers'].includes(current)?{outletId:selected.id,featureOwnerId:state.user.id,settings:{outlet_id:selected.id,profile_data:{businessName:selected.businessName}},features:await loadOutletFeatures(client,selected,scope.signal)}
      : current==='saved-orders'?await loadUnpaidOrders(client,state.user,selected,scope.signal)
      : current==='shift-report'?await loadShiftReportSnapshot(client,state.user,selected,state.range,scope.signal)
      : current==='staff-performance'?await loadStaffPerformance(client,state.user,selected,state.range,features,scope.signal,recentCommission)
      : current==='commission-report'?await loadCommissionReport(client,state.user,selected,state.range,scope.signal,{features,memory:recentCommission})
      : operationRoutes.has(current)?await loadOperations(client,state.user,selected,scope.signal):await loadReport(client,state.user.id,selected,state.range,scope.signal,{inventoryFinance:['overview','reports','profit'].includes(current)});
    if(sequence!==renderSequence||!scope.current()||!validIdentity())return;
    let unitPilot;
    if(operationRoutes.has(current)){
      if(value.outletId!==selected.id||value.settings?.outlet_id!==selected.id)throw new Error('Data lintas outlet ditolak.');
      if(current==='products'&&selected.merchant_id===state.user?.id&&selected.is_deleted===false){
        try {
          const pilot = await import('/dashboard-multi-unit-pilot.js?v=20261204.pr1');
          if(sequence!==renderSequence||!scope.current()||!validIdentity())return;
          const unitData = await pilot.loadMultiUnitOwnerData(client,state.user,selected,value.products,scope.signal,value.features);
          if(sequence!==renderSequence||!scope.current()||!validIdentity())return;
          Object.assign(value, unitData);
          if(unitData.inventorySetup){
            unitPilot=pilot;
            pilot.enableUnitStyles();
          }
        } catch(error) {
          if(sequence!==renderSequence||!scope.current()||!validIdentity())return;
          value.multiUnitLoadError='Konfigurasi multi satuan belum dapat dimuat. Muat ulang halaman produk.';
        }
      }
      state.data=value;selected.businessName=value.settings.profile_data?.businessName??selected.businessName;
    }else if(current==='saved-orders'){
      if(value.outletId!==selected.id)throw new Error('Data lintas outlet ditolak.');
      state.unpaid=value;
    }else state.report=value;
    if(operationRoutes.has(current)){
      const valid=state.data?.featureOwnerId===state.user?.id&&state.data?.outletId===selected.id;
      applyCommissionAccess(valid?state.data.features:null,selected);
      if(current==='settings'&&settingsTab()==='commissions'&&!state.commissionPilotEnabled)return showCommissionNotice(current);
    }
    state.loading=false;
    const tab=current==='settings'?settingsTab():new URLSearchParams(location.hash.split('?')[1]||'').get('tab');
    const content=warehouse?warehouse[1].renderInventory(state.data,{tab}):attendance?attendance[1].renderAttendanceReport(state.report):current==='sales-analysis'?renderSalesAnalysis(state.report,state.outlets.length):current==='shift-report'?renderShiftReport(state.report,{outlet:selected,range:state.range}):current==='customers'?customerDirectoryShell():current==='tax-report'?renderTaxReport(state.report,{outlet:selected,range:state.range}):current==='promotions'?promotionsShell():current==='saved-orders'?renderUnpaidOrders(state.unpaid):current==='staff-performance'?renderStaffPerformance(state.report):current==='commission-report'?renderCommissionReport(state.report,{outlet:selected}):operationRoutes.has(current)?renderOperations(current,{tab,data:state.data,outlet:selected,unitPilot}):renderReport(current,{report:state.report,outlet:selected,range:state.range,commissionPilotEnabled:state.commissionPilotEnabled});
    app.innerHTML=shell(current,content);syncMenuAccess();
    const api=commonApi(sequence,scope.signal);
    if(unitPilot)api.unitPilot=unitPilot;
    cleanupPage=warehouse?warehouse[1].bindInventory(document.querySelector('#page-content'),api):attendance?attendance[1].bindAttendanceReport(document.querySelector('#page-content'),api):current==='shift-report'?bindShiftReport(document.querySelector('#page-content'),api):current==='customers'?bindCustomers(document.querySelector('#page-content'),api):current==='tax-report'?bindTaxReport(document.querySelector('#page-content'),api):current==='promotions'?mountPromotions(document.querySelector('#page-content'),api):current==='saved-orders'?bindUnpaidOrders(document.querySelector('#page-content'),api):current==='staff-performance'?bindStaffPerformance(document.querySelector('#page-content'),api):current==='commission-report'?bindCommissionReport(document.querySelector('#page-content'),api):operationRoutes.has(current)?bindOperations(document.querySelector('#page-content'),api):bindReport(document.querySelector('#page-content'),api);
  }catch(error){if(sequence!==renderSequence||!scope.current()||!validIdentity())return;state.loading=false;state.error=safeError(error);app.innerHTML=shell(current,errorView(state.error));syncMenuAccess();}
}
async function logout({broadcast=true}={}) {
  serviceModule?.clearRemote();
  recentCommission.clear();
  restoringSession=false;pendingAuthUserId=null;billingReturn=null;
  if(logoutBusy)return;
  logoutBusy=true;logoutEventSeen=false;
  const closingClient=client, closingStorage=authStorage;
  // Fence persistence synchronously, before yielding to UI, network or refresh.
  logoutStorageError=closingStorage.retire();
  if(!broadcast)closingStorage.clear();
  identity.set(null,true);state.user=null;resetData();state.loading=true;authBusy=false;location.hash='login';await render();
  try{const result=await finishAuthLogout(closingClient.auth,closingStorage,{broadcast,signedOut:()=>logoutEventSeen});logoutStorageError=result.storageError;}
  finally{
    if(!logoutStorageError){authStorage=createAuthStorage(storage);client=createClient(authStorage);listenAuth(client);}
    logoutBusy=false;state.loading=false;await render();
  }
}

function clearPrintSnapshot() { document.querySelector('#vora-full-report-print')?.remove(); }
function printSnapshot(options) {
  clearPrintSnapshot();
  try {
    const markup=options.view==='shift-report'?createShiftReportPrintMarkup(options):options.view==='tax-report'?createTaxReportPrintMarkup(options):options.view==='staff-performance'?createStaffPerformancePrintMarkup(options):createReportPrintMarkup(options),host=document.createElement('section');
    host.id='vora-full-report-print';host.innerHTML=markup;document.body.append(host);
    window.print();
  } catch { clearPrintSnapshot();toast('PDF belum dapat disiapkan. Periksa data dan coba lagi.'); }
}
window.addEventListener('afterprint',clearPrintSnapshot);
// Only safe diagnostic codes are shown. Error details can contain customer or transaction data.
function reportDownloadError(error,format){
  const detail=String(error?.message||'');
  if(/50\.000|terlalu panjang|melebihi batas|lebih pendek|lebih spesifik/i.test(detail))
    return 'Laporan terlalu besar. Pilih periode lebih pendek atau persempit filter dan coba lagi.';
  if(/lintas outlet|tidak sesuai outlet|lingkup outlet|periode laporan berubah/i.test(detail))
    return 'Data laporan belum sesuai dengan outlet atau periode yang dipilih. Muat ulang data sebelum mengunduh. (EKSPOR-LINGKUP)';
  if(/imported module|module script|loading chunk|load module/i.test(detail)||!navigator.onLine)
    return 'Fitur unduh belum termuat. Periksa koneksi, lalu muat ulang dashboard. (EKSPOR-MODUL)';
  if(/angka tidak valid|nilai sel|kolom laporan|nilai laporan/i.test(detail))
    return 'Ada nilai laporan yang tidak dapat dibaca. Sampaikan periode dan kode EKSPOR-NILAI kepada tim VORA.';
  if(/zona waktu/i.test(detail))
    return 'Zona waktu laporan belum dapat dibaca. Hubungi tim VORA dengan kode EKSPOR-ZONA.';
  const location=String(error?.stack||'').match(/\/dashboard-(?:vendor-)?([a-zA-Z-]+)\.js(?:\?[^:\s)]+)?:(\d+):\d+/);
  const code='EKSPOR-'+format.toUpperCase()+(location?'-'+location[1].toUpperCase()+'-'+location[2]:'');
  return 'File belum dapat dibuat. Coba muat ulang dashboard. Jika masih gagal, sampaikan periode dan kode '+code+' kepada tim VORA.';
}
function exportReport(){openReportExport(false)}
function exportShiftReport(report,selected,{shiftId,kind}={}){
  if(route()!=='shift-report'||state.report!==report||outlet()!==selected||!['excel','pdf'].includes(kind))return;
  openReportExport(false,{shiftId,kind});
}
function openReportExport(entirePeriod,{shiftId,kind}={}){
  const view=route(),selected=outlet(),host=document.querySelector('#page-content'),range={...state.range};
  const saved=view==='saved-orders',special=saved||view==='attendance-report';
  const report=saved?state.unpaid:state.report;
  if(report?.invalid)return;
  if(host?.hasAttribute('aria-busy')){toast('Tunggu sebentar, filter laporan sedang diperbarui.');return;}
  if(!report||!selected||state.loading||state.error||!host)return;
  if(salesDetails.has(view)){
    try {validateSalesRange(range);validateSalesRange(report.range);}
    catch(error){toast(error.message);return;}
  }
  const hash=location.hash,sequence=renderSequence,validIdentity=identity.capture();
  const options={view,outlet:selected,range,report,generatedAt:new Date().toISOString()};
  let workbook=createReportWorkbook;
  let description='Seluruh catatan pada periode ini dari semua halaman. Pencarian di tabel tidak membatasi isi file.';
  let scope=outletDisplayName(selected);
  try{
    if(view==='sales'){
      options.salesFilters=entirePeriod?{}:readSalesFilters(host);
      description=entirePeriod?'Seluruh penjualan pada periode ini, tanpa filter tabel.':'Semua halaman yang sesuai dengan filter dan pencarian penjualan saat ini.';
    }else if(view==='sales-analysis'){
      scope=report.scopeName;
      description='Analisis sesuai cakupan yang dipilih, termasuk periode pembanding.';
    }else if(view==='shift-report'){
      options.filters={...readShiftReportFilters(host),...(shiftId?{shiftId}:{})};
      if(!report.remote){
        options.model=buildShiftReportModel(report,options.filters);
        if(!options.model.complete)throw new TypeError('Laporan shift belum lengkap. Muat ulang laporan.');
      }
      workbook=createShiftReportWorkbook;
      description=(shiftId?'Shift terpilih':'Seluruh shift sesuai filter')+' beserta rincian pembayaran, transaksi, kas masuk dan keluar, serta refund.';
    }else if(view==='tax-report'){
      options.filters=readTaxReportFilters(host);workbook=createTaxReportWorkbook;
      description='Seluruh transaksi sesuai pencarian, termasuk koreksi pajak dari refund.';
    }else if(view==='staff-performance'){
      options.model=report;options.filters=readStaffPerformanceFilters(host);workbook=createStaffPerformanceWorkbook;
      description='Semua halaman ringkasan staf, layanan, produk dan komisi sesuai filter.';
    }else if(view==='commission-report'){
      if(report.date_from!==range.start||report.date_until!==range.end)throw new TypeError('Periode komisi berubah. Muat ulang laporan.');
      options.filters=readCommissionReportFilters(host);
      options.timeZone=host.querySelector('[data-commission-report]')?.dataset.timeZone;
      workbook=createCommissionWorkbook;
      description='Ringkasan dan rincian komisi seluruh karyawan yang sesuai pencarian.';
    }else if(special){
      options.filters=saved?Object.fromEntries([...host.querySelectorAll('[data-unpaid-filter]')].map(f=>[f.dataset.unpaidFilter,f.value])):
        {staff:host.querySelector('[data-attendance-staff]').value,action:host.querySelector('[data-attendance-action]').value};
      workbook=createExtraWorkbook;
      description=saved?'Seluruh pesanan terbuka sesuai filter dan rincian produk. Sisa tagihan terpisah dari omzet.':'Seluruh catatan yang sesuai filter karyawan dan jenis absensi. Foto hanya bisa dilihat di dashboard.';
    }
  }catch{toast('Periksa filter dan muat ulang laporan sebelum mengunduh.');return}
  const period=saved?[options.filters.dateFrom||'Awal catatan',options.filters.dateUntil||'Sekarang'].join(' – '):formatRange(range);
  const title=shiftId?'Rincian shift':titles[view][0];
  const toggle=view==='sales'?'<button type="button" id="switch-export-scope" class="vx-toggle">'+(entirePeriod?'Kembali ke hasil filter':'Ekspor seluruh periode')+'</button>':'';
  const choices=!shiftId&&({
    'commission-report':['per karyawan','Komisi, pengurang refund dan hasil akhir tiap karyawan','Rekap dan catatan per struk, produk serta tarif komisi'],
    'product-report':['per kategori','Penjualan neto, HPP dan laba kotor setiap kategori','Semua produk, satuan, refund, HPP dan margin'],
    'staff-performance':['kinerja staf','Layanan, penjualan dan komisi per staf atau tim','Rekap, rincian layanan dan catatan komisi'],
    'shift-report':['per shift','Ringkasan kas, selisih dan metode pembayaran tiap shift','Termasuk struk, item, arus kas, refund dan VOID']
  })[view];
  const formats=choices?
      '<div class="vx-formats vx-sales">'+
      '<button type="button" id="export-pdf-summary">'+icon('document')+'<span>PDF rekap '+h(choices[0])+'<small>'+h(choices[1])+'</small></span>'+icon('download')+'</button>'+
      '<button type="button" id="export-pdf">'+icon('document')+'<span>PDF laporan detail<small>'+h(choices[2])+'</small></span>'+icon('download')+'</button>'+
      '<button type="button" id="export-xlsx">'+icon('download')+'<span>Unduh Excel<small>Seluruh kolom dan referensi dalam XLSX</small></span></button></div>':
    view==='sales'?
      '<div class="vx-formats vx-sales">'+
      '<button type="button" id="export-pdf-daily">'+icon('document')+'<span>PDF rekap harian<small>Jumlah struk, pembayaran, refund dan penerimaan per hari</small></span>'+icon('download')+'</button>'+
      '<button type="button" id="export-pdf">'+icon('document')+'<span>PDF laporan detail<small>Setiap struk beserta produk, staf dan rincian pembayaran</small></span>'+icon('download')+'</button>'+
      '<button type="button" id="export-xlsx">'+icon('download')+'<span>Unduh Excel<small>Semua kolom transaksi dan rincian item dalam XLSX</small></span></button></div>':
      '<div class="vx-formats"><button type="button" id="export-xlsx">'+icon('download')+'<span>Unduh Excel<small>XLSX · Data tabel</small></span></button>'+
      '<button type="button" id="export-pdf">'+icon('document')+'<span>Unduh PDF<small>PDF · Siap cetak</small></span></button></div>';
  const el=modal({title:'Ekspor laporan',description:scope+' · '+period,
    content:'<section class="vx-download"><h3>'+h(title)+'</h3><p>'+h(description)+'</p>'+toggle+formats+
      '<div class="vx-status" role="status" aria-live="polite">File dibuat langsung di perangkat ini.</div></section>',
    footer:(special?'':'<button type="button" class="btn btn-secondary" id="export-print">Cetak</button>')+
      '<button type="button" class="btn btn-primary" data-close-modal>Tutup</button>'});
  el.classList.add('vx-dialog');
  const signal=modalCleanup.signal;
  const valid=()=>!signal.aborted&&el.isConnected&&validIdentity()&&sequence===renderSequence&&
    (saved?state.unpaid:state.report)===report&&state.outletId===selected.id&&route()===view&&location.hash===hash&&
    state.range.start===range.start&&state.range.end===range.end&&!state.loading&&!state.error&&
    (view!=='sales-analysis'||report.all===(new URLSearchParams(hash.split('?')[1]).get('scope')==='all'))&&
    (view!=='refunds'||Boolean(report.refundEvents)===(new URLSearchParams(hash.split('?')[1]).get('tab')!=='struk'));
  const status=el.querySelector('.vx-status');
  const dates=saved?(options.filters.dateFrom||'awal')+'-'+(options.filters.dateUntil||'terkini'):range.start+'-'+range.end;
  const filename='VORA-'+(shiftId?'rincian-shift':view)+'-';
  el.querySelector('#switch-export-scope')?.addEventListener('click',()=>{if(valid())openReportExport(!entirePeriod)},{signal});
  async function completeExport(){
    if(!report.remote||options.report!==report)return;
    const {readSnapshot}=await import('/dashboard-report-read.js');
    if(!valid())return;
    const features=await loadOutletFeatures(client,selected,signal);
    if(!valid())return;
    const complete=await readSnapshot({client,user:state.user,outlet:selected,outlets:state.outlets,features,signal,
      view,range,all:report.all,eventRegister:report.eventRegister});
    if(!valid())return;
    if(view==='shift-report'){
      options.model=buildShiftReportModel(complete,options.filters);
      if(!options.model.complete)throw new TypeError('Laporan shift belum lengkap.');
    }
    if(view==='staff-performance')options.model=complete;
    options.report=complete;
    options.generatedAt=new Date().toISOString();
  }
  if(report.remote)status.textContent='Semua halaman diambil saat Anda memilih format, sesuai data terbaru saat pengunduhan.';
  el.querySelector('#export-print')?.addEventListener('click',async()=>{
    if(!valid()||busy)return;
    busy=true;
    try{
      status.textContent='Menyiapkan laporan cetak…';await completeExport();
      if(!valid())return;closeModal();printSnapshot(options);
    }catch(error){if(valid())status.textContent=reportDownloadError(error,'pdf')}
    finally{busy=false}
  },{signal});
  let busy=false;
  async function download(format,variant='detail'){
    if(busy||!valid())return;
    busy=true;
    const pdf=format==='pdf',buttons=el.querySelectorAll('.vx-formats button,#export-print,#switch-export-scope');
    const salesPdf=pdf&&view==='sales',daily=variant==='daily';
    buttons.forEach(b=>b.disabled=true);
    status.classList.remove('vx-failed');status.textContent=pdf?'Menyiapkan PDF…':'Menyiapkan Excel…';
    try{
      await completeExport();
      if(!valid())return;
      const bytes=pdf?await (async()=>{
        if(salesPdf){
          const build=daily?(await import('/dashboard-sales-daily.js')).createDailyPdf:(await import('/dashboard-sales-detail.js')).createDetailPdf;
          if(!valid())return;
          return build(reportWorkbookModel(options),{valid,progress:n=>{if(valid())status.textContent='Menyiapkan PDF · '+n+' halaman…'}});
        }
        const {createCompactPdf}=await import('/dashboard-pdf-compact.js');
        if(!valid())return;
        return createCompactPdf(options,{summary:variant==='summary',valid,progress:n=>{if(valid())status.textContent='Menyiapkan PDF · '+n+' halaman…'}});
      })():await workbook(options);
      if(!valid())return;
      if(!bytes?.length)throw new Error('File kosong');
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([bytes],{type:pdf?'application/pdf':REPORT_XLSX_MIME}));
      const prefix=salesPdf?(daily?'rekap-harian-':'detail-'):pdf&&choices?(variant==='summary'?'rekap-':'detail-'):'';
      link.download=filename+prefix+dates+'.'+format;
      link.textContent='Unduh lagi';
      const timer=setTimeout(()=>{URL.revokeObjectURL(link.href);link.remove()},120000);
      signal.addEventListener('abort',()=>{clearTimeout(timer);setTimeout(()=>URL.revokeObjectURL(link.href),60000)},{once:true});
      link.addEventListener('click',e=>{if(!valid())e.preventDefault()},{signal});
      status.replaceChildren(document.createTextNode((pdf?'PDF':'Excel')+' siap. Jika unduhan belum dimulai, pilih '),link);
      link.click();
    }catch(error){
      if(!valid())return;
      status.classList.add('vx-failed');
      status.textContent=reportDownloadError(error,format);
    }finally{busy=false;if(valid())buttons.forEach(b=>b.disabled=false)}
  }
  for(const format of ['xlsx','pdf'])el.querySelector('#export-'+format).addEventListener('click',()=>download(format),{signal});
  el.querySelector('#export-pdf-daily')?.addEventListener('click',()=>download('pdf','daily'),{signal});
  el.querySelector('#export-pdf-summary')?.addEventListener('click',()=>download('pdf','summary'),{signal});
  if(kind)void download(kind==='excel'?'xlsx':'pdf');
}

function periodDialog() {
  const salesDetail=salesDetails.has(route());
  const description=salesDetail?'Maksimal 3 bulan per laporan. Pilih bulan dan tahun untuk melihat transaksi lama.':'Pilih tanggal awal dan akhir. Maksimal 93 hari, mengikuti tanggal bisnis pada transaksi.';
  const el=modal({title:'Periode laporan',description,content:'<div data-range-picker></div>',footer:'<div class="range-summary" data-range-summary aria-live="polite"></div><div class="range-footer-actions"><button class="btn btn-secondary" data-close-modal>Batal</button><button class="btn btn-primary" type="button" data-range-apply>Terapkan</button></div>'});
  el.classList.add('date-range-panel');
  mountDateRange(el,{range:state.range,salesDetail,signal:modalCleanup.signal,onApply:range=>{
    if(range.start!==state.range.start||range.end!==state.range.end)recentCommission.clear();
    state.range=range;void render();
  }});
}
async function refreshSubscription() {
  if(subscriptionRefreshRequest||!state.user||!outlet())return;
  if(!beginManualRefresh())return;
  const request={},validIdentity=identity.capture();subscriptionRefreshRequest=request;
  const updateButton=busy=>document.querySelectorAll('[data-action="subscription-refresh"]').forEach(button=>{
    button.disabled=busy;button.setAttribute('aria-busy',String(busy));
    button.textContent=busy?'Memeriksa status…':'Sudah dikonfirmasi admin? Periksa status';
  });
  updateButton(true);
  try{await refreshSession();}
  catch{if(validIdentity())toast('Status belum dapat diperbarui. Periksa koneksi lalu coba lagi.');}
  finally{manualRefreshBusy=false;if(subscriptionRefreshRequest===request){subscriptionRefreshRequest=null;updateButton(false);}}
}
function action(name) {
  if(name==='logout')return void logout();
  if(name==='subscription-refresh')return void refreshSubscription();
  if(name==='refresh')return void refreshDashboard();
  if(name==='menu'||name==='close-menu'){const open=name==='menu'&&!document.body.classList.contains('menu-open');document.body.classList.toggle('menu-open',open);syncMenuAccess();document.querySelector('.menu-toggle')?.setAttribute('aria-expanded',String(open));return;}
  if(name==='commission-retry'||name==='commission-upgrade')return refreshCommissionMenu(true);
  if(name==='export')return exportReport();if(name==='period')return periodDialog();
  if(name==='outlet'){
    const el=modal({title:'Pilih outlet',description:'Laporan, produk, dan pengaturan hanya untuk outlet yang dipilih.',content:state.outlets.map(o=>`<button class="outlet-option ${o.id===state.outletId?'selected':''}" data-outlet-id="${h(o.id)}">${icon('store')}<span><strong>${h(outletDisplayName(o))}</strong><small>${h(o.address||'')}</small></span>${o.id===state.outletId?'<span class="badge">Dipilih</span>':''}</button>`).join('')});
    el.querySelectorAll('[data-outlet-id]').forEach(b=>b.addEventListener('click',()=>{if(!state.outlets.some(o=>o.id===b.dataset.outletId))return;recentCommission.clear();state.outletId=b.dataset.outletId;state.data=null;state.report=null;void render();}));return;
  }
  if(name==='profile')return modal({title:'Akun pemilik bisnis',description:state.user?.email||'',content:`<p>Outlet aktif: <strong>${h(outletDisplayName(outlet()))}</strong></p><p>Keluar hanya mengakhiri sesi browser ini. Sesi aplikasi kasir tetap berjalan.</p>`,footer:'<button class="btn btn-secondary" data-close-modal>Tutup</button><button class="btn btn-primary" data-action="logout">Keluar akun</button>'});
  if(name==='search'){
    const el=modal({title:'Cari menu dashboard',content:`<label class="field">Nama menu<input class="input" id="menu-search" placeholder="Cari laporan, produk, pengaturan…"></label><div class="search-results">${Object.entries(titles).filter(([key])=>key!=='commission-report'||state.commissionPilotEnabled).map(([key,[title]])=>`<a class="search-result" data-route="${key}" href="#${key}">${h(title)}</a>`).join('')}</div>`});
    el.querySelector('input').addEventListener('input',e=>el.querySelectorAll('.search-result').forEach(a=>a.hidden=!a.textContent.toLowerCase().includes(e.target.value.toLowerCase())));
  }
}
document.addEventListener('click',event=>{
  if(event.target.closest?.('.skip-link')){event.preventDefault();document.querySelector('#main')?.focus();return;}
  const target=event.target.closest?.('[data-route],[data-action],[data-close-modal]');
  if(target?.dataset.route){event.preventDefault();navigate(target.dataset.route);return;}
  if(target?.hasAttribute('data-close-modal')){closeModal();return;}
  if(target?.dataset.action)action(target.dataset.action);
  if(event.target.classList?.contains('modal-layer'))closeModal();
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'){closeModal();document.body.classList.remove('menu-open');syncMenuAccess();}
  const dialog=modalRoot.querySelector('.modal-panel');
  if(event.key==='Tab'&&dialog){const items=[...dialog.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]')].filter(e=>e.getClientRects().length);const first=items[0],last=items.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}
});
window.addEventListener('hashchange',()=>{if(!authBusy)void render();});
window.addEventListener('offline',()=>toast('Koneksi terputus. Perubahan dashboard membutuhkan internet.'));
let authEvent=0;
function listenAuth(observedClient) {
observedClient.auth.onAuthStateChange((event,session)=>{
  if(observedClient!==client)return;
  const nextId=session?.user?.id||null;
  if(event==='INITIAL_SESSION'&&!restoringSession)return;
  const version=++authEvent;
  if(event==='SIGNED_OUT'){
    if(logoutBusy){logoutEventSeen=true;authStorage.clear();return;}
    void logout({broadcast:false});return;
  }
  // getSession may refresh an expired stored JWT before it resolves. Accept
  // that same restoration identity; an A→B→A sequence must still invalidate it.
  if(restoringSession){
    if(nextId&&restoredUserId&&nextId!==restoredUserId){
      restoringSession=false;identity.set(null,true);state.user=null;resetData();state.loading=true;
      app.innerHTML=loading('Memeriksa sesi akun…');queueMicrotask(()=>void logout());
    }else if(nextId)restoredUserId=nextId;
    return;
  }
  // An authenticated identity change must invalidate even a pending onboarding write.
  if(state.user&&nextId!==state.user.id){
    identity.set(null,true);state.user=null;resetData();state.loading=true;app.innerHTML=loading('Memeriksa sesi akun…');
    queueMicrotask(()=>void logout());return;
  }
  if(logoutBusy)return;
  // Auth forms explicitly adopt successful results; don't render over their in-flight request.
  if(authBusy){if(nextId!==state.user?.id)pendingAuthUserId=nextId;return;}
  if(nextId===(state.user?.id||null))return;
  // A late SDK response after logout must never re-open private data.
  queueMicrotask(()=>{if(version===authEvent&&!authBusy&&!logoutBusy)void logout();});
});
}
listenAuth(client);
void render();
const initialIdentity=identity.capture();
client.auth.getSession().then(async({data,error})=>{
  if(!restoringSession||!initialIdentity())return;
  const session=data?.session||null;
  if(restoredUserId&&session?.user?.id!==restoredUserId){await logout();return;}
  restoringSession=false;
  if(error){state.loading=false;await render();return;}
  await adoptSession(session);
}).catch(()=>{
  if(!restoringSession||!initialIdentity())return;
  restoringSession=false;state.loading=false;void render();
});
