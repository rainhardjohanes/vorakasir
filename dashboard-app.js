import { loadRefundRegister } from '/dashboard-refund-register.js';
import { loadSalesAnalysis, renderSalesAnalysis } from '/dashboard-sales-analysis.js';
import { loadShiftReportSnapshot } from '/dashboard-shift-report-data.js';
import { renderShiftReport, bindShiftReport, readShiftReportFilters } from '/dashboard-shift-report.js';
import { buildShiftReportModel } from '/dashboard-shift-report-model.js';
import { createShiftReportWorkbook, SHIFT_REPORT_XLSX_MIME } from '/dashboard-shift-report-workbook.js';
import { createShiftReportPrintMarkup } from '/dashboard-shift-report-print.js';
import { customerDirectoryShell, bindCustomers } from '/dashboard-customers.js';
import { renderTaxReport, bindTaxReport, readTaxReportFilters } from '/dashboard-tax-report.js';
import { createTaxReportWorkbook, TAX_REPORT_XLSX_MIME } from '/dashboard-tax-report-workbook.js';
import { createTaxReportPrintMarkup } from '/dashboard-tax-report-print.js';
import { promotionsShell, mountPromotions } from '/dashboard-promotions.js';
import { loadUnpaidOrders } from '/dashboard-unpaid-orders-data.js';
import { renderUnpaidOrders, bindUnpaidOrders } from '/dashboard-unpaid-orders.js';
import { loadOutletFeatures, hasCommissionPilot } from '/dashboard-operations-data.js';
import { loadCommissionReport } from '/dashboard-commissions-data.js';
import { renderCommissionReport, bindCommissionReport, readCommissionReportFilters } from '/dashboard-commissions.js';
import { createCommissionWorkbook, COMMISSION_XLSX_MIME } from '/dashboard-commission-workbook.js';
import { loadStaffPerformance } from '/dashboard-staff-performance-data.js';
import { renderStaffPerformance, bindStaffPerformance, readStaffPerformanceFilters } from '/dashboard-staff-performance.js';
import { createStaffPerformanceWorkbook, STAFF_PERFORMANCE_XLSX_MIME } from '/dashboard-staff-performance-workbook.js';
import { createStaffPerformancePrintMarkup } from '/dashboard-staff-performance-print.js';
import { config } from '/dashboard-config.js';
import { loadOutlets, loadReport, requestScope, outletDisplayName } from '/dashboard-data.js';
import { identityGuard, validatePublicConfig, boundedFetch } from '/dashboard-session.js';
import { createAuthStorage, finishAuthLogout } from '/dashboard-auth-session.js';
import { icon, escape as h } from '/dashboard-icons.js';
import { renderAuth, bindAuth } from '/dashboard-auth.js';
import { renderReport, bindReport, reportExportRows, readSalesFilters } from '/dashboard-reports.js';
import { loadOperations, renderOperations, bindOperations } from '/dashboard-operations.js?v=20261214.extra1';
import { formatRange, mountDateRange } from '/dashboard-date-range.js';
import { renderSubscriptionCard, billingReturnId } from '/dashboard-subscription.js?v=billing2';
import { createReportWorkbook, REPORT_XLSX_MIME } from '/dashboard-report-workbook.js';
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
const authRoutes = new Set(['login','signup','verify','business','forgot','reset']);
let billingReturn = location.search ? billingReturnId(location.search) : null;
const operationRoutes = new Set(['subscription','products','settings','promotions','customers','inventory']);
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
const state = { user:null,outlets:[],outletId:'',ready:false,loading:true,error:'',report:null,data:null,unpaid:null,commissionPilotEnabled:false,commissionEnabled:false,range:rangePreset('month') };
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
function sidebar(current) {
  const reports=['reports','sales','sales-analysis','shift-report','profit','product-report','payments','tax-report','staff-performance','attendance-report','staff-report','refunds','expenses'];
  const tab=settingsTab(), commission=current==='commission-report'||(current==='settings'&&tab==='commissions');
  const link=(key,label,glyph,active=current===key,child=false)=>`<a class="nav-item ${child?'nav-child ':''}${active?'active':''}" href="#${key}" data-route="${key}" ${active?'aria-current="page"':''}>${glyph?icon(glyph):''}<span>${label}</span></a>`;
  return `<button class="mobile-scrim" data-action="close-menu" aria-label="Tutup menu"></button><aside class="sidebar" aria-label="Navigasi dashboard">${picker()}<nav class="side-nav"><span class="nav-group-label">PENJUALAN</span>${link('overview','Ringkasan','grid')}${link('saved-orders','Pesanan tersimpan','clock')}<details class="nav-section" ${reports.includes(current)?'open':''}><summary class="nav-item ${reports.includes(current)?'section-active':''}">${icon('chart')}<span>Laporan usaha</span>${icon('down')}</summary><div class="nav-children">${reports.map(key=>link(key,key==='reports'?'Semua laporan':titles[key][0],null,current===key,true)).join('')}</div></details><span class="nav-group-label">KELOLA OUTLET</span>${link('products','Produk & kategori','box')}${link('inventory','Persediaan','layers')}${link('customers','Pelanggan','users')}${link('promotions','Diskon & promo','spark')}${link('settings?tab=users','Karyawan','users',current==='settings'&&tab==='users')}${state.commissionEnabled?`<details class="nav-section" ${commission?'open':''}><summary class="nav-item ${commission?'section-active':''}">${icon('wallet')}<span>Komisi staf</span>${icon('down')}</summary><div class="nav-children">${link('settings?tab=commissions','Grup komisi',null,current==='settings'&&tab==='commissions',true)}${link('commission-report','Laporan komisi',null,current==='commission-report',true)}</div></details>`:`<button type="button" class="nav-item" data-action="commission-upgrade" ${state.loading?'disabled':''}>${icon('wallet')}<span>Komisi staf</span><span class="nav-premium-label">Premium</span></button>`}${link('subscription','Langganan','receipt')}${link('settings','Pengaturan','settings',current==='settings'&&!['users','commissions'].includes(tab))}</nav><div class="side-bottom"><a class="sidebar-help" href="https://wa.me/6285755180005" target="_blank" rel="noopener noreferrer">${icon('help')}<span><strong>Perlu bantuan?</strong><small>Hubungi tim VORA</small></span>${icon('arrow')}</a><span class="sidebar-footnote">VORA POS · Bisnis lebih terpantau</span></div></aside>`;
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
  return `<header class="topbar">${brand()}<button class="icon-btn menu-toggle" data-action="menu" aria-label="Buka menu navigasi" aria-expanded="false">${icon('menu')}</button><nav class="module-nav" aria-label="Modul bisnis">${moduleLink('sales','overview','Penjualan')}${moduleLink('inventory','inventory','Persediaan')}${moduleLink('staff','settings?tab=users','Karyawan')}${moduleLink('settings','settings','Pengaturan')}</nav><div class="top-actions"><button class="icon-btn" data-action="refresh" aria-label="Muat ulang data" ${state.loading?'disabled':''}>${icon('clock')}</button><button class="icon-btn search-button" data-action="search" aria-label="Cari menu">${icon('search')}</button><button class="top-profile" data-action="profile" aria-label="Akun dan keluar"><span class="avatar">${initials()}</span><span class="top-profile-copy"><strong>${h(outletDisplayName(outlet())||'Bisnis Anda')}</strong><small>Akun pemilik</small></span>${icon('down')}</button></div></header>${sidebar(current)}<div class="main-shell"><main class="dashboard-main" data-section="${staff?'staff':module}" id="main" tabindex="-1"><div class="mobile-outlet-context">${picker(true)}</div><div class="page-context"><span>${h(moduleName)}</span>${icon('chevron')}<strong>${h(title)}</strong></div><section class="page-heading"><div><h1>${h(title)}</h1><p>${h(description)}</p></div>${isReport&&current!=='attendance-report'?`<div class="page-heading-actions"><button class="btn btn-primary" data-action="export" ${!state.report||state.loading?'disabled':''}>${icon('download')} Ekspor laporan</button></div>`:current==='saved-orders'?'<span class="page-readonly">'+icon('lock')+' Pemantauan pesanan</span>':''}</section>${isReport?`<section class="period-toolbar" aria-label="Filter laporan"><div><span class="period-label">Periode laporan</span><button class="btn btn-secondary period-select" data-action="period" aria-haspopup="dialog">${icon('calendar')}<span>${h(formatRange(state.range))}</span>${icon('down')}</button></div><p>${current==='sales-analysis'?'Cakupan':'Outlet'}: <strong>${h(current==='sales-analysis'&&new URLSearchParams(location.hash.split('?')[1]).get('scope')==='all'?'Semua outlet saya':outletDisplayName(outlet()))}</strong></p></section>`:''}${subscriptionPanel(current)}<div id="page-content">${content}</div><footer class="page-footer"><span>© VORA POS · ${h(outletDisplayName(outlet()))}</span><span>Data tersinkron dari aplikasi kasir</span></footer></main></div>`;
}
function loading(message='Memuat data outlet…') { return `<div class="loading-state" role="status"><span class="vora-spinner" aria-hidden="true"></span><strong>${h(message)}</strong><p>Mohon tunggu sebentar.</p></div>`; }
function errorView(message) { return `<div class="card error-state" role="alert"><h2>Data belum tersedia</h2><p>${h(message)}</p><button class="btn btn-primary" data-action="refresh">Coba lagi</button><button class="btn btn-secondary" data-action="logout">Keluar akun</button></div>`; }
function resetData() { clearPrintSnapshot(); subscriptionRefreshRequest=null;outletsScope.cancel();pageScope.cancel();state.outlets=[];state.outletId='';state.report=null;state.data=null;state.unpaid=null;state.commissionPilotEnabled=false;state.commissionEnabled=false;state.ready=false;state.error='';cleanupPage?.();cleanupPage=null;closeModal(); }
async function adoptSession(session, preferredOutlet) {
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
  const scope=pageScope.begin(),validIdentity=identity.capture(),selected=outlet();state.loading=true;state.report=null;state.data=null;state.unpaid=null;state.commissionPilotEnabled=false;state.commissionEnabled=false;state.error='';
  app.innerHTML=shell(current,loading());syncMenuAccess();window.scrollTo(0,0);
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
      return;
    }
    const features=!operationRoutes.has(current)?await loadOutletFeatures(client,selected,scope.signal):null;
    if(current==='commission-report'&&features?.pilot_enabled!==true)throw new Error('Halaman belum tersedia untuk outlet ini.');
    const eventRegister = current === 'refunds' && new URLSearchParams(location.hash.split('?')[1]).get('tab') !== 'struk';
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
      : ['promotions','customers'].includes(current)?{outletId:selected.id,featureOwnerId:state.user.id,settings:{outlet_id:selected.id,profile_data:{businessName:selected.businessName}},features:await loadOutletFeatures(client,selected,scope.signal)}:current==='saved-orders'?await loadUnpaidOrders(client,state.user,selected,scope.signal):current==='shift-report'?await loadShiftReportSnapshot(client,state.user,selected,state.range,scope.signal):current==='staff-performance'?await loadStaffPerformance(client,state.user,selected,state.range,features,scope.signal):current==='commission-report'?await loadCommissionReport(client,state.user,selected,state.range,scope.signal):operationRoutes.has(current)?await loadOperations(client,state.user,selected,scope.signal):await loadReport(client,state.user.id,selected,state.range,scope.signal,{inventoryFinance:['overview','reports','profit'].includes(current)});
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
    state.commissionPilotEnabled=operationRoutes.has(current)?hasCommissionPilot(state.data,selected):features?.pilot_enabled===true;
    state.commissionEnabled=(operationRoutes.has(current)?state.data?.features?.staff_commissions:features?.staff_commissions)===true;
    state.loading=false;
    const tab=new URLSearchParams(location.hash.split('?')[1]||'').get('tab');
    const content=warehouse?warehouse[1].renderInventory(state.data,{tab}):attendance?attendance[1].renderAttendanceReport(state.report):current==='sales-analysis'?renderSalesAnalysis(state.report,state.outlets.length):current==='shift-report'?renderShiftReport(state.report,{outlet:selected,range:state.range}):current==='customers'?customerDirectoryShell():current==='tax-report'?renderTaxReport(state.report,{outlet:selected,range:state.range}):current==='promotions'?promotionsShell():current==='saved-orders'?renderUnpaidOrders(state.unpaid):current==='staff-performance'?renderStaffPerformance(state.report):current==='commission-report'?renderCommissionReport(state.report,{outlet:selected}):operationRoutes.has(current)?renderOperations(current,{tab,data:state.data,outlet:selected,unitPilot}):renderReport(current,{report:state.report,outlet:selected,range:state.range,commissionPilotEnabled:state.commissionPilotEnabled});
    app.innerHTML=shell(current,content);syncMenuAccess();
    const api=commonApi(sequence,scope.signal);
    if(unitPilot)api.unitPilot=unitPilot;
    cleanupPage=warehouse?warehouse[1].bindInventory(document.querySelector('#page-content'),api):attendance?attendance[1].bindAttendanceReport(document.querySelector('#page-content'),api):current==='shift-report'?bindShiftReport(document.querySelector('#page-content'),api):current==='customers'?bindCustomers(document.querySelector('#page-content'),api):current==='tax-report'?bindTaxReport(document.querySelector('#page-content'),api):current==='promotions'?mountPromotions(document.querySelector('#page-content'),api):current==='saved-orders'?bindUnpaidOrders(document.querySelector('#page-content'),api):current==='staff-performance'?bindStaffPerformance(document.querySelector('#page-content'),api):current==='commission-report'?bindCommissionReport(document.querySelector('#page-content'),api):operationRoutes.has(current)?bindOperations(document.querySelector('#page-content'),api):bindReport(document.querySelector('#page-content'),api);
  }catch(error){if(sequence!==renderSequence||!scope.current()||!validIdentity())return;state.loading=false;state.error=safeError(error);app.innerHTML=shell(current,errorView(state.error));syncMenuAccess();}
}
async function logout({broadcast=true}={}) {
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
function exportReport() {
  openReportExport(false);
}
function openReportExport(entirePeriod) {
  if(!state.report||state.loading||state.error)return;
  const current=route(),report=state.report,selected=outlet(),range={...state.range};
  if(current==='shift-report')return exportShiftReport(report,selected);
  if(current==='tax-report')return exportTaxReport(report,selected);
  if(current==='commission-report')return exportCommissionReport(report,selected);
  if(current==='staff-performance')return exportStaffPerformance(report,selected);
  const sequence=renderSequence,validIdentity=identity.capture();
  const salesFilters=current==='sales'?(entirePeriod?{}:readSalesFilters(document.querySelector('#page-content'))):undefined;
  const scopeOptions={view:current,report,outlet:selected,range,...(salesFilters?{salesFilters}:{})};
  const allSales='Excel dan PDF memuat seluruh catatan pada periode serta outlet terpilih, termasuk baris yang tidak terlihat pada halaman tabel. Pencarian tabel tidak membatasi ekspor ini.';
  const scopeLabel=current==='sales-analysis'?report.scopeName:outletDisplayName(selected);
  const scopeText=current==='sales-analysis'?'Excel dan PDF memuat periode terpilih, periode pembanding, dan rincian sesuai cakupan analisis.':salesFilters&&!entirePeriod?'Excel dan PDF memuat seluruh catatan yang cocok dengan filter penjualan, termasuk semua halaman.':allSales;
  const switchScope=current==='sales'?`<button type="button" class="btn btn-secondary" id="switch-export-scope">${entirePeriod?'Kembali ke hasil filter':'Ekspor seluruh periode'}</button>`:'';
  const el=modal({title:'Ekspor laporan',description:`${scopeLabel} · ${range.start} – ${range.end}`,content:'<p>'+scopeText+'</p>'+switchScope+'<p>Untuk PDF, pilih <strong>Simpan sebagai PDF</strong> pada dialog cetak browser.</p><p id="report-export-status" role="status">Menyiapkan file Excel…</p>',footer:'<button class="btn btn-secondary" id="export-print">Simpan PDF</button><span id="report-xlsx-download"></span>'});
  const signal=modalCleanup.signal,valid=()=>!signal.aborted&&el.isConnected&&validIdentity()&&sequence===renderSequence&&state.report===report&&state.outletId===selected.id&&route()===current&&(current!=='sales-analysis'||report.all===(new URLSearchParams(location.hash.split('?')[1]).get('scope')==='all'))&&(current!=='refunds'||Boolean(report.refundEvents)===(new URLSearchParams(location.hash.split('?')[1]).get('tab')!=='struk'))&&state.range.start===range.start&&state.range.end===range.end&&!state.loading&&!state.error;
  el.querySelector('#switch-export-scope')?.addEventListener('click',()=>{if(valid())openReportExport(!entirePeriod);},{signal});
  el.querySelector('#export-print').addEventListener('click',()=>{if(!valid())return;closeModal();printSnapshot(scopeOptions);},{signal});
  void createReportWorkbook({...scopeOptions,generatedAt:new Date().toISOString()}).then(bytes=>{
    if(!valid())return;
    const url=URL.createObjectURL(new Blob([bytes],{type:REPORT_XLSX_MIME}));let downloaded=false;
    signal.addEventListener('abort',()=>{if(downloaded)setTimeout(()=>URL.revokeObjectURL(url),60000);else URL.revokeObjectURL(url);},{once:true});
    const link=document.createElement('a');link.className='btn btn-primary';link.href=url;link.download=`VORA-${current}-${range.start}-${range.end}.xlsx`;link.textContent='Unduh Excel';
    link.addEventListener('click',event=>{if(!valid()){event.preventDefault();return;}downloaded=true;el.querySelector('#report-export-status').textContent='Unduhan Excel dimulai.';},{signal});
    el.querySelector('#report-xlsx-download').append(link);el.querySelector('#report-export-status').textContent='File Excel siap. Klik Unduh Excel untuk menyimpannya.';link.focus();
  }).catch(()=>{if(valid())el.querySelector('#report-export-status').textContent='Excel belum dapat disiapkan. Tutup dialog dan coba lagi.';});
}
function exportCommissionReport(report,selected) {
  const current='commission-report',range={...state.range};
  const host=document.querySelector('#page-content'),filters=readCommissionReportFilters(host),surface=host?.querySelector('[data-commission-report]');
  const options={outlet:selected,filters,generatedAt:new Date().toISOString(),timeZone:surface?.dataset.timeZone};
  const sequence=renderSequence,validIdentity=identity.capture();
  const el=modal({title:'Ekspor komisi karyawan',description:`${outletDisplayName(selected)} · ${report.date_from} – ${report.date_until}`,content:`<p>Excel berisi ringkasan lima kolom dan seluruh rincian komisi, sesuai periode dan pencarian saat ini.</p><p>Filter: <strong>${h(filters.search||'Semua karyawan dan cabang')}</strong></p><p id="commission-export-status" role="status">Menyiapkan file Excel…</p>`,footer:'<button class="btn btn-secondary" id="export-print">Cetak / PDF</button><span id="commission-xlsx-download"></span>'});
  const signal=modalCleanup.signal,valid=()=>!signal.aborted&&el.isConnected&&validIdentity()&&sequence===renderSequence&&state.report===report&&state.outletId===selected.id&&route()===current&&state.range.start===range.start&&state.range.end===range.end&&!state.loading&&!state.error;
  el.querySelector('#export-print').addEventListener('click',()=>{if(!valid())return;closeModal();printSnapshot({view:'commission-report',report,...options});},{signal});
  void createCommissionWorkbook({report,...options}).then(bytes=>{
    if(!valid())return;
    const url=URL.createObjectURL(new Blob([bytes],{type:COMMISSION_XLSX_MIME}));let downloaded=false;
    signal.addEventListener('abort',()=>{if(downloaded)setTimeout(()=>URL.revokeObjectURL(url),60000);else URL.revokeObjectURL(url);},{once:true});
    const link=document.createElement('a');link.className='btn btn-primary';link.href=url;link.download=`VORA-Komisi-Karyawan-${report.date_from}-${report.date_until}.xlsx`;link.textContent='Unduh Excel';
    link.addEventListener('click',event=>{if(!valid()){event.preventDefault();return;}downloaded=true;el.querySelector('#commission-export-status').textContent='Unduhan Excel dimulai. File mengikuti periode dan filter terpilih.';},{signal});
    el.querySelector('#commission-xlsx-download').append(link);el.querySelector('#commission-export-status').textContent='File Excel siap. Klik Unduh Excel untuk menyimpannya.';link.focus();
  }).catch(error=>{if(valid())el.querySelector('#commission-export-status').textContent=error instanceof TypeError?error.message:'Excel belum dapat disiapkan. Tutup dialog dan coba lagi.';});
}
function exportStaffPerformance(model,selected) {
  const current='staff-performance',range={...state.range};
  const host=document.querySelector('#page-content'),filters=readStaffPerformanceFilters(host);
  const options={model,filters,outlet:selected,generatedAt:new Date().toISOString()};
  const sequence=renderSequence,validIdentity=identity.capture();
  const el=modal({title:'Ekspor kinerja staf',description:`${outletDisplayName(selected)} · ${range.start} – ${range.end}`,content:'<p>Excel dan PDF memuat ringkasan staf, layanan/produk, dan catatan komisi sesuai periode serta filter staf yang dipilih.</p><p>Penjualan mengikuti nilai item pada struk. Status data komisi dan layanan bersama ikut dicantumkan dalam laporan.</p><p id="staff-export-status" role="status">Menyiapkan file Excel…</p>',footer:'<button class="btn btn-secondary" id="export-print">Cetak / PDF</button><span id="staff-xlsx-download"></span>'});
  const signal=modalCleanup.signal,valid=()=>!signal.aborted&&el.isConnected&&validIdentity()&&sequence===renderSequence&&state.report===model&&state.outletId===selected.id&&route()===current&&state.range.start===range.start&&state.range.end===range.end&&!state.loading&&!state.error;
  el.querySelector('#export-print').addEventListener('click',()=>{if(!valid())return;closeModal();printSnapshot({view:current,...options});},{signal});
  void createStaffPerformanceWorkbook(options).then(bytes=>{
    if(!valid())return;
    const url=URL.createObjectURL(new Blob([bytes],{type:STAFF_PERFORMANCE_XLSX_MIME}));let downloaded=false;
    signal.addEventListener('abort',()=>{if(downloaded)setTimeout(()=>URL.revokeObjectURL(url),60000);else URL.revokeObjectURL(url);},{once:true});
    const link=document.createElement('a');link.className='btn btn-primary';link.href=url;link.download=`VORA-Kinerja-Staf-${range.start}-${range.end}.xlsx`;link.textContent='Unduh Excel';
    link.addEventListener('click',event=>{if(!valid()){event.preventDefault();return;}downloaded=true;el.querySelector('#staff-export-status').textContent='Unduhan Excel dimulai.';},{signal});
    el.querySelector('#staff-xlsx-download').append(link);el.querySelector('#staff-export-status').textContent='File Excel siap. Klik Unduh Excel untuk menyimpannya.';link.focus();
  }).catch(error=>{if(valid())el.querySelector('#staff-export-status').textContent=error instanceof TypeError?error.message:'Excel belum dapat disiapkan. Tutup dialog dan coba lagi.';});
}
function exportShiftReport(report,selected,{shiftId,kind}={}) {
  if(route()!=='shift-report'||!report||state.report!==report||state.loading||state.error||!selected)return;
  if(kind!==undefined&&!['excel','pdf'].includes(kind))return;
  const range={...state.range},host=document.querySelector('#page-content');
  const filters={...readShiftReportFilters(host),...(shiftId?{shiftId}:{})};
  let model;
  try{model=buildShiftReportModel(report,filters);}
  catch{toast('Laporan tutup kasir belum dapat diekspor. Muat ulang data lalu coba lagi.');return;}
  const options={model,outlet:selected,range,generatedAt:new Date().toISOString()};
  const sequence=renderSequence,validIdentity=identity.capture();
  const contextValid=()=>validIdentity()&&sequence===renderSequence&&state.report===report&&state.outletId===selected.id&&route()==='shift-report'&&state.range.start===range.start&&state.range.end===range.end&&!state.loading&&!state.error;
  if(kind==='pdf'){if(contextValid()){closeModal();printSnapshot({view:'shift-report',...options});}return;}
  const el=modal({title:shiftId?'Ekspor rincian shift':'Ekspor laporan tutup kasir',description:`${outletDisplayName(selected)} · ${formatRange(range)}`,content:'<p>Excel dan PDF memuat seluruh shift sesuai filter, rincian pembayaran, transaksi, kas masuk/keluar, refund, dan catatan penutupan.</p><p>Angka kas aktual dan selisih mengikuti catatan penutupan. Transaksi lama yang belum dapat dipastikan shiftnya ditandai untuk diperiksa.</p><p id="shift-export-status" role="status">Menyiapkan file Excel…</p>',footer:'<button class="btn btn-secondary" id="export-print">Cetak / PDF</button><span id="shift-xlsx-download"></span>'});
  const signal=modalCleanup.signal,valid=()=>!signal.aborted&&el.isConnected&&contextValid();
  el.querySelector('#export-print').addEventListener('click',()=>{if(valid()){closeModal();printSnapshot({view:'shift-report',...options});}},{signal});
  void createShiftReportWorkbook(options).then(bytes=>{
    if(!valid())return;
    const url=URL.createObjectURL(new Blob([bytes],{type:SHIFT_REPORT_XLSX_MIME}));let downloaded=false;
    signal.addEventListener('abort',()=>{if(downloaded)setTimeout(()=>URL.revokeObjectURL(url),60000);else URL.revokeObjectURL(url);},{once:true});
    const link=document.createElement('a');link.className='btn btn-primary';link.href=url;link.download=`VORA-Tutup-Kasir-${range.start}-${range.end}${shiftId?'-Per-Shift':''}.xlsx`;link.textContent='Unduh Excel';
    link.addEventListener('click',event=>{if(!valid()){event.preventDefault();return;}downloaded=true;el.querySelector('#shift-export-status').textContent='Unduhan Excel dimulai. Seluruh rincian sesuai filter disertakan.';},{signal});
    el.querySelector('#shift-xlsx-download').append(link);el.querySelector('#shift-export-status').textContent='File Excel siap. Klik Unduh Excel untuk menyimpannya.';link.focus();
  }).catch(()=>{if(valid())el.querySelector('#shift-export-status').textContent='Excel belum dapat disiapkan. Tutup dialog dan muat ulang laporan sebelum mencoba lagi.';});
}
function exportTaxReport(report,selected) {
  const current='tax-report',range={...state.range};
  const host=document.querySelector('#page-content'),filters=readTaxReportFilters(host);
  const options={report,range,filters,outlet:selected,generatedAt:new Date().toISOString()};
  const sequence=renderSequence,validIdentity=identity.capture();
  const el=modal({title:'Ekspor laporan pajak',description:`${outletDisplayName(selected)} · ${formatRange(range)}`,content:'<p>Excel dan PDF memuat seluruh rincian pajak sesuai periode dan pencarian yang dipilih.</p><p>Pajak mengikuti nilai yang tercatat saat pembayaran dan koreksi refund, bukan tarif pengaturan saat ini. Nilai yang belum tersedia ditampilkan sebagai —.</p><p id="tax-export-status" role="status">Menyiapkan file Excel…</p>',footer:'<button class="btn btn-secondary" id="export-print">Cetak / PDF</button><span id="tax-xlsx-download"></span>'});
  const signal=modalCleanup.signal,valid=()=>!signal.aborted&&el.isConnected&&validIdentity()&&sequence===renderSequence&&state.report===report&&state.outletId===selected.id&&route()===current&&state.range.start===range.start&&state.range.end===range.end&&!state.loading&&!state.error;
  el.querySelector('#export-print').addEventListener('click',()=>{if(!valid())return;closeModal();printSnapshot({view:current,...options});},{signal});
  void createTaxReportWorkbook(options).then(bytes=>{
    if(!valid())return;
    const url=URL.createObjectURL(new Blob([bytes],{type:TAX_REPORT_XLSX_MIME}));let downloaded=false;
    signal.addEventListener('abort',()=>{if(downloaded)setTimeout(()=>URL.revokeObjectURL(url),60000);else URL.revokeObjectURL(url);},{once:true});
    const link=document.createElement('a');link.className='btn btn-primary';link.href=url;link.download=`VORA-Pajak-${range.start}-${range.end}.xlsx`;link.textContent='Unduh Excel';
    link.addEventListener('click',event=>{if(!valid()){event.preventDefault();return;}downloaded=true;el.querySelector('#tax-export-status').textContent='Unduhan Excel dimulai.';},{signal});
    el.querySelector('#tax-xlsx-download').append(link);el.querySelector('#tax-export-status').textContent='File Excel siap. Klik Unduh Excel untuk menyimpannya.';link.focus();
  }).catch(error=>{if(valid())el.querySelector('#tax-export-status').textContent=error instanceof TypeError?error.message:'Excel belum dapat disiapkan. Tutup dialog dan coba lagi.';});
}
function periodDialog() {
  const el=modal({title:'Periode laporan',description:'Pilih tanggal awal dan akhir. Maksimal 93 hari, mengikuti tanggal bisnis pada transaksi.',content:'<div data-range-picker></div>',footer:'<div class="range-summary" data-range-summary aria-live="polite"></div><div class="range-footer-actions"><button class="btn btn-secondary" data-close-modal>Batal</button><button class="btn btn-primary" type="button" data-range-apply>Terapkan</button></div>'});
  el.classList.add('date-range-panel');
  mountDateRange(el,{range:state.range,signal:modalCleanup.signal,onApply:range=>{state.range=range;void render();}});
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
  if(name==='commission-upgrade')return modal({title:'Komisi staf tersedia di Premium',description:'Kelola komisi karyawan dengan paket yang sesuai untuk outlet Anda.',content:'<p>Fitur komisi staf merupakan bagian dari paket Premium. Silakan upgrade paket outlet untuk mengatur komisi karyawan dan melihat laporannya.</p><p>Hubungi tim VORA untuk informasi paket dan bantuan aktivasi.</p>',footer:'<button class="btn btn-secondary" data-close-modal>Tutup</button><a class="btn btn-primary" href="https://wa.me/6285755180005" target="_blank" rel="noopener noreferrer">Hubungi admin</a>'});
  if(name==='export')return exportReport();if(name==='period')return periodDialog();
  if(name==='outlet'){
    const el=modal({title:'Pilih outlet',description:'Laporan, produk, dan pengaturan hanya untuk outlet yang dipilih.',content:state.outlets.map(o=>`<button class="outlet-option ${o.id===state.outletId?'selected':''}" data-outlet-id="${h(o.id)}">${icon('store')}<span><strong>${h(outletDisplayName(o))}</strong><small>${h(o.address||'')}</small></span>${o.id===state.outletId?'<span class="badge">Dipilih</span>':''}</button>`).join('')});
    el.querySelectorAll('[data-outlet-id]').forEach(b=>b.addEventListener('click',()=>{if(!state.outlets.some(o=>o.id===b.dataset.outletId))return;state.outletId=b.dataset.outletId;state.data=null;state.report=null;void render();}));return;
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
