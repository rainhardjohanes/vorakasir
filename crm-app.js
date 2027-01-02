import {LEAD_STAGES,LEAD_LISTS,CALL_OUTCOMES,leadPayload,callPayload,leadError,leadBadge,callOptions,leadOptions,leadContactHint,leadHistory,LITE_STAGES,LITE_CHANNELS,hasLiteConsent,liteLocalTime,liteContactArgs,liteContactTarget,liteUpdateArgs} from '/crm-telesales.js?v=20261226.2';
import {canManageTier,validateEntitlement,tierPayload,tierError,tierBody,renewalTierPayload,validateTierRenewalResult} from '/crm-tiers.js';
import { createAuth } from '/crm-auth.js';
import { createApi } from '/crm-data.js?v=20261228.2';
import { STATUS, USAGE_STAGES, USAGE_HELP, USAGE_SORTS, usageCount, saleDate, OUTCOME, ROLES, ROLE_HELP, PLANS, esc, money, date, remaining, customerExpiry, whatsapp, renewalPreview, renewalPayload, isRenewalConflict, allowedPages, humanError, DEMO_CATEGORIES, DEMO_STATUS, demoAccountPayload, demoRecovery, demoError, telesalesPayload, referralError } from '/crm-model.js?v=20261226.2';
const app = document.querySelector('#app'),
  modalRoot = document.querySelector('#modal-root');
const paths = {
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75',
  chat: 'M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z',
  clock: 'M12 8v4l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  shield: 'M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11 M9 12l2 2 4-4',
  audit: 'M9 3h6v4H9z M9 5H5v16h14V5h-4 M8 12h8 M8 16h5',
  arrow: 'M5 12h14 M13 6l6 6-6 6',
  refresh: 'M20 7v5h-5 M4 17v-5h5 M6 7a7 7 0 0 1 11.5-2L20 8 M4 16l2.5 3A7 7 0 0 0 18 17',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4 M16 17l5-5-5-5 M21 12H9',
  menu: 'M3 6h18 M3 12h18 M3 18h18',
  close: 'M6 6l12 12 M18 6 6 18',
  search: 'M21 21l-5-5 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0',
  plus: 'M12 5v14 M5 12h14',
  check: 'M20 6 9 17l-5-5',
  store: 'M3 10h18l-2-7H5z M5 10v11h14V10 M9 21v-7h6v7',
  mail: 'M3 5h18v14H3z M3 5l9 7 9-7',
  lock: 'M5 10h14v11H5z M8 10V6a4 4 0 0 1 8 0v4',
  chevron: 'M9 5l7 7-7 7',
  calendar: 'M8 2v4 M16 2v4 M3 10h18 M3 4h18v18H3z',
  spark: 'M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z'
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name] || paths.grid}"/></svg>`;
const nav = {
  overview: ['Ringkasan', 'grid'],
  users: ['Pengguna', 'users'],
  followups: ['Follow-up', 'chat'],
  renewals: ['Perpanjangan', 'clock'],
  demos: ['Akun demo', 'spark'],
  telesales: ['Telesales', 'chat'],
  lite: ['Prospek Lite', 'mail'],
  referrals: ['Tim & kode referral', 'users'],
  team: ['Tim & akses', 'shield'],
  audit: ['Log aktivitas', 'audit']
};
const state = {
  userId: null,
  session: null,
  page: 'overview',
  data: null,
  loading: false,
  error: '',
  search: '',
  status: 'all',
  usage: 'all',
  sort: 'recent',
  offset: 0,
  menu: false,
  epoch: 0,
  loadId: 0,
  modal: null,
  authMode: 'login',
  authEmail: '',
  authError: '',
  authBusy: false,
  authMessage: '',
  leadFilters: {stage:'all',list:'all',outcome:'all',owner:''},
  liteFilters: {stage:'all',channel:'all',owner:''},
  litePending: null,
  liteSummary: undefined,
  demo: freshDemo()
};
let auth,
  api,
  authEpoch = 0,
  authorizeUser = null,
  searchTimer,
  liteTimer,
  litePoll,
  modalReturnFocus,
  logoutPromise;
const uuid = () => crypto.randomUUID();
const initials = value => String(value || 'V').split(/[\s@]+/).filter(Boolean).slice(0, 2).map(x => x[0]).join('').toUpperCase();
const badge = (status, labels = STATUS) => `<span class="status ${esc(status)}">${esc(labels[status] || status || 'Belum dihubungi')}</span>`;
const can = permission => Boolean(state.session?.permissions?.[permission]);
function denyAccess(error) {
  if (!['42501', 'PGRST301', 'PGRST302'].includes(error?.code)) return false;
  clearPrivate();
  state.authError = humanError(error);
  renderDenied();
  return true;
}
const customerName = item => item.owner_name || item.email || item.outlets?.[0]?.name || 'Akun pengguna';
const empty = (title, subtitle = '', symbol = 'users') => `<div class="empty">${icon(symbol)}<h3>${esc(title)}</h3><p>${esc(subtitle)}</p></div>`;
const loading = () => '<div class="loading"><span class="spinner"></span>Memuat data…</div>';
function toast(message) {
  const node = document.createElement('div');
  node.className = 'toast';
  node.textContent = message;
  document.querySelector('#toasts').append(node);
  setTimeout(() => node.remove(), 5500);
}
function freshDemo() {
  return {operationId: null, localPart: '', outletName: '', result: null, error: '', busy: false, submitted: false, needsInput: false, canReset: false};
}
function demoStore(operationId = undefined) {
  try { return demoRecovery(window.sessionStorage, state.userId, operationId); } catch { return null; }
}
function clearPrivate() {
  state.liteSummary = undefined;
  state.epoch++;
  state.loadId++;
  api?.cancel();
  state.userId = null;
  state.session = null;
  state.data = null;
  state.demo = freshDemo();
  state.leadFilters = {stage:'all',list:'all',outcome:'all',owner:''};
  state.liteFilters = {stage:'all',channel:'all',owner:''};
  state.litePending = null;
  state.error = '';
  state.loading = false;
  state.search = '';
  state.status = 'all';
  state.usage = 'all';
  state.sort = 'recent';
  state.offset = 0;
  state.page = 'overview';
  state.menu = false;
  authorizeUser = null;
  clearTimeout(searchTimer);
  clearTimeout(liteTimer);
  litePoll = undefined;
  closeModal();
  document.querySelector('#toasts').replaceChildren();
}
function bootAuth() {
  const epoch = ++authEpoch;
  auth = createAuth((event, session) => {
    if (epoch !== authEpoch || auth.isRetired()) return;
    if (event === 'SIGNED_OUT') {
      void signOut(false);
      return;
    }
    if (session?.user) {
      if (session.user.id !== state.userId) void authorize(session);else if (event === 'TOKEN_REFRESHED' && state.session) void loadPage();
    } else if (event === 'INITIAL_SESSION' && !state.userId) {
      renderAuth();
    }
  });
  api = createApi(auth.client);
}
async function authorize(session) {
  if (authorizeUser === session.user.id) return;
  clearPrivate();
  state.userId = session.user.id;
  authorizeUser = session.user.id;
  const epoch = state.epoch;
  app.innerHTML = `<main class="boot" id="main"><img src="/crm-assets-vora-logo-transparent.png" alt="VORA">${loading()}</main>`;
  try {
    const result = await api.session();
    if (epoch !== state.epoch) return;
    if (!result?.member?.active) throw new Error('Email ini belum mendapat akses CRM. Minta pemilik menambahkan email Anda di Tim & akses.');
    state.session = result;
    if (can('create_demo')) state.demo.operationId = demoStore();
    state.page = state.session.member.role==='telesales'&&can('read_leads') ? 'telesales' : can('read_customers') ? 'overview' : can('renew') ? 'renewals' : can('read_leads') ? 'telesales' : 'overview';
    state.authBusy = false;
    render();
    await loadPage();
  } catch (error) {
    if (epoch !== state.epoch) return;
    state.session = null;
    state.authBusy = false;
    state.authError = humanError(error);
    renderDenied();
  } finally {
    if (epoch === state.epoch) authorizeUser = null;
  }
}
async function signOut(broadcast = true) {
  if (logoutPromise) return logoutPromise;
  const old = auth;
  ++authEpoch;
  clearPrivate();
  state.authMode = 'login';
  state.authError = '';
  state.authBusy = true;
  state.authMessage = '';
  state.authEmail = '';
  renderAuth();
  logoutPromise = (async () => {
    let storageError;
    try {
      const result = await old.logout(broadcast);
      storageError = result?.storageError;
    } catch {
      storageError = true;
    }
    if (storageError) {
      state.authError = 'Penyimpanan sesi belum dapat dibersihkan. Tutup tab ini sebelum memakai perangkat bersama.';
      state.authBusy = true;
    } else {
      bootAuth();
      state.authBusy = false;
    }
    renderAuth();
  })();
  try {
    await logoutPromise;
  } finally {
    logoutPromise = null;
  }
}
function authLayout(content) {
  app.innerHTML = `<main id="main" class="auth-page"><section class="auth-story"><div class="brand"><img src="/crm-assets-vora-logo-transparent.png" alt="VORA"><span>CRM</span></div><div class="auth-story-content"><div class="eyebrow">Ruang kerja internal</div><h1>Kenali pengguna.<br>Bangun <em>hubungan.</em></h1><p>Satu tempat untuk memahami perjalanan pengguna, menindaklanjuti trial, dan menjaga bisnis mereka terus berjalan.</p></div><div class="story-foot">VORA · Customer relationship management</div></section><section class="auth-form-side">${content}<div class="auth-privacy">${icon('shield')}<span>Akses khusus tim yang diberi izin oleh pemilik. Data pengguna hanya tersedia setelah akun Anda diverifikasi.</span></div></section></main>`;
}
function renderAuth() {
  let body = '';
  if (state.authMode === 'verify') {
    body = `<div class="eyebrow">Aktivasi akun tim</div><h2>Periksa email Anda.</h2><p class="intro muted">Masukkan kode verifikasi yang dikirim ke <strong>${esc(state.authEmail)}</strong>.</p><form id="verify-form"><label class="field">Kode verifikasi<input name="token" type="text" inputmode="numeric" pattern="[0-9]{8}" minlength="8" maxlength="8" autocomplete="one-time-code" required placeholder="8 digit kode"></label><div class="error" role="alert">${esc(state.authError)}</div><button class="button primary full" ${state.authBusy ? 'disabled' : ''}>${state.authBusy ? 'Memverifikasi…' : 'Verifikasi & masuk'}</button></form><div class="auth-footer"><button class="link-button" data-action="auth-mode" data-mode="login">Kembali ke masuk</button></div>`;
  } else if (state.authMode === 'signup') {
    body = `<div class="eyebrow">Akses tim</div><h2>Aktifkan akun tim.</h2><p class="intro muted">Gunakan email yang sudah diberi akses oleh pemilik CRM.</p><form id="signup-form"><label class="field">Email tim<input type="email" name="email" autocomplete="email" value="${esc(state.authEmail)}" required placeholder="nama@contoh.com"></label><label class="field">Kata sandi<input type="password" name="password" minlength="8" autocomplete="new-password" required placeholder="Minimal 8 karakter"></label><label class="field">Ulangi kata sandi<input type="password" name="confirm" minlength="8" autocomplete="new-password" required placeholder="Masukkan kembali kata sandi"></label><div class="notice">Akun ini juga menjadi akun VORA Anda. Jika sudah memiliki akun VORA, gunakan email dan kata sandi yang sama untuk masuk.</div><div class="error" role="alert">${esc(state.authError)}</div><button class="button primary full" ${state.authBusy ? 'disabled' : ''}>${state.authBusy ? 'Mengirim kode…' : 'Kirim kode verifikasi'} ${icon('arrow')}</button></form><div class="auth-footer">Sudah punya akun? <button class="link-button" data-action="auth-mode" data-mode="login">Masuk</button></div>`;
  } else {
    body = `<div class="eyebrow">VORA CRM</div><h2>Selamat datang kembali.</h2><p class="intro muted">Masuk untuk melanjutkan hubungan baik dengan pengguna VORA.</p><form id="login-form"><label class="field">Email<input type="email" name="email" autocomplete="username" required value="${esc(state.authEmail)}" placeholder="nama@contoh.com"></label><label class="field">Kata sandi<input type="password" name="password" autocomplete="current-password" required placeholder="Masukkan kata sandi"></label><div class="row between"><span class="helper">Gunakan akun VORA Anda.</span><a class="small" href="https://vorakasir.com/forgot-password.html" target="_blank" rel="noopener noreferrer">Lupa kata sandi?</a></div><div class="error" role="alert">${esc(state.authError)}</div>${state.authMessage ? `<div class="notice">${esc(state.authMessage)}</div>` : ''}<button class="button primary full" ${state.authBusy ? 'disabled' : ''}>${state.authBusy ? 'Memeriksa akses…' : 'Masuk ke CRM'} ${icon('arrow')}</button></form><div class="auth-footer">Anggota tim baru? <button class="link-button" data-action="auth-mode" data-mode="signup">Aktifkan akun tim</button></div>`;
  }
  authLayout(body);
}
function renderDenied() {
  authLayout(`<div class="account-lock">${icon('lock')}</div><h2>Akses belum tersedia.</h2><p class="intro muted">Hanya akun yang diberi izin oleh pemilik dapat membuka CRM.</p><div class="error" role="alert">${esc(state.authError)}</div><div class="stack"><p class="helper">Jika baru mendapat akses, coba periksa kembali. Pastikan email akun Anda sudah terverifikasi.</p><button class="button primary full" data-action="recheck-access">Periksa akses lagi</button><button class="button full" data-action="logout">Keluar & gunakan akun lain</button></div>`);
}
function render() {
  if (!state.session) return;
  const member = state.session.member;
  const pages = allowedPages(state.session.permissions);
  app.innerHTML = `<div class="app-shell ${state.menu ? 'menu-open' : ''}"><button class="mobile-overlay" aria-label="Tutup navigasi" data-action="menu-close"></button><aside class="sidebar"><div class="brand"><img src="/crm-assets-vora-logo-transparent.png" alt="VORA"><span>CRM</span></div><div class="nav-label">WORKSPACE</div><nav class="nav-list" aria-label="Navigasi CRM">${pages.filter(p => !['referrals', 'team', 'audit'].includes(p)).map(p => navButton(p)).join('')}</nav>${pages.some(p => ['referrals', 'team', 'audit'].includes(p)) ? `<div class="nav-label">PENGELOLAAN</div><nav class="nav-list" aria-label="Pengelolaan CRM">${pages.filter(p => ['referrals', 'team', 'audit'].includes(p)).map(p => navButton(p)).join('')}</nav>` : ''}<div class="sidebar-bottom"><div class="row"><div class="member-avatar">${esc(initials(member.email))}</div><div class="member-copy"><strong>${esc(member.email?.split('@')[0] || 'Tim VORA')}</strong><small>${esc(ROLES[member.role] || member.role)}</small></div><button class="logout-button" data-action="logout" aria-label="Keluar" title="Keluar">${icon('logout')}</button></div><p class="sidebar-note">Ruang kerja internal VORA.<br>Akses sesuai peran Anda. · Versi 27.01.02.1</p></div></aside><div class="workspace"><header class="topbar"><div class="breadcrumb">Workspace <span>/</span> <strong>${nav[state.page][0]}</strong></div><div class="mobile-brand"><button class="icon-button mobile-menu" data-action="menu" aria-label="Buka navigasi" aria-expanded="${state.menu}">${icon('menu')}</button><img src="/crm-assets-vora-logo-transparent.png" alt="VORA"><small>CRM</small></div><div class="topbar-right"><span class="today">${esc(date(new Date()))}</span><span class="private-label">${icon('lock')} INTERNAL ONLY</span></div></header><main id="main" class="main-content" tabindex="-1">${pageHeading()}${state.error ? `<div class="error page-error" role="alert">${esc(state.error)} <button class="link-button" data-action="refresh">Coba lagi</button></div>` : ''}<div id="page-content" ${state.loading ? 'aria-busy="true"' : ''}>${state.loading && !state.data ? loading() : pageContent()}</div></main></div></div>`;
}
function navButton(page) {
  return `<button class="nav-item ${state.page === page ? 'active' : ''}" data-action="nav" data-page="${page}" ${state.page === page ? 'aria-current="page"' : ''}>${icon(nav[page][1])}${nav[page][0]}</button>`;
}
function pageHeading() {
  const titles = {
    overview: ['AKTIVITAS PENGGUNA', 'Siapa yang sudah menggunakan VORA?', 'Lihat kesiapan produk dan kebiasaan transaksi untuk menentukan tindak lanjut.'],
    users: ['DIREKTORI PENGGUNA', 'Pengguna & aktivitas usaha', 'Bandingkan produk, transaksi, dan masa aktif setiap akun usaha.'],
    followups: ['HUBUNGAN PELANGGAN', 'Percakapan berikutnya.', 'Catat hasil komunikasi dan jadwalkan tindak lanjut yang tepat.'],
    renewals: ['LANGGANAN', 'Bantu bisnis terus berjalan.', 'Perpanjang outlet setelah pembayaran pengguna Anda verifikasi.'],
    demos: ['DEMONSTRASI VORA', 'Akun siap untuk demo.', 'Buat akun dengan katalog bergambar dan masa aktif 6 bulan.'],
    telesales: ['RUANG KERJA TELESALES', 'Setiap nomor, satu riwayat.', 'Catat prospek, hasil telepon, dan jadwal tindak lanjut dalam satu tempat.'],
    lite: ['TELESALES  /  VORA LITE', 'Prospek Lite', 'Hanya pengguna yang menyetujui penawaran VORA. Hubungi lewat kanal yang mereka pilih.'],
    referrals: ['TELESALES & REFERRAL', 'Satu kode, hubungan yang berkelanjutan.', 'Kelola kode pendaftaran dan penanggung jawab pelanggan.'],
    team: ['PENGELOLAAN AKSES', 'Tim yang tepat, akses yang tepat.', 'Tentukan siapa yang dapat melihat data dan membantu pelanggan.'],
    audit: ['JEJAK AKTIVITAS', 'Setiap tindakan, tercatat.', 'Lihat perubahan akses, follow-up, dan perpanjangan oleh tim.']
  };
  const t = titles[state.page];
  return `<div class="page-heading"><div><div class="eyebrow">${t[0]}</div><h1>${t[1]}</h1><p>${t[2]}</p></div>${state.page === 'telesales' ? `<button class="button primary" data-action="add-lead">${icon('plus')} Tambah prospek</button>` : state.page === 'referrals' ? `<button class="button primary" data-action="add-telesales">${icon('plus')} Tambah telesales</button>` : state.page === 'team' ? `<button class="button primary" data-action="add-member">${icon('plus')} Tambah tim</button>` : `<button class="button" data-action="refresh" aria-label="Perbarui" ${state.loading ? 'disabled' : ''}>${icon('refresh')} <span class="refresh-text">Perbarui</span></button>`}</div>`;
}
// Only refresh while this directory is in use. Chain calls after completion
// rather than overlapping requests on slower connections.
function queueLiteRefresh(immediate = false) {
  clearTimeout(liteTimer);
  // Retire only the background read. Never interrupt an explicit save or
  // contact request because the user switched tabs.
  if (document.hidden && litePoll) {
    state.loadId++;
    litePoll.abort();
    litePoll = undefined;
  }
  if (state.page !== 'lite' || !can('read_leads') || document.hidden ||
      state.loading || litePoll) return;
  if (immediate && !state.modal?.saving) return loadPage({autoLite:!!state.data});
  liteTimer = setTimeout(() => queueLiteRefresh(true), 5000);
}
document.addEventListener('visibilitychange', () => queueLiteRefresh(true));
window.addEventListener('online', () => queueLiteRefresh(true));

async function loadPage({autoLite = false} = {}) {
  if (!state.session) return;
  const epoch = state.epoch,
    id = ++state.loadId,
    page = state.page;
  const previous = autoLite ? state.data : null;
  clearTimeout(liteTimer);
  litePoll?.abort();
  litePoll = autoLite ? new AbortController() : undefined;
  if (!autoLite) {
    state.loading = true;
    state.error = '';
    render();
  }
  try {
    // The Lite list RPC rechecks membership, active agent and channel consent
    // itself. Avoid a second session round trip on every automatic refresh.
    const session = autoLite ? state.session : await api.session();
    if (epoch !== state.epoch || id !== state.loadId) return;
    if (!session?.member?.active) throw Object.assign(new Error('Akses akun sudah dinonaktifkan.'), {
      code: '42501'
    });
    if (JSON.stringify(state.session.permissions) !== JSON.stringify(session.permissions) || state.session.member?.role !== session.member?.role || state.session.telesales?.id !== session.telesales?.id || state.session.telesales?.active !== session.telesales?.active) {
      state.epoch++;
      state.liteSummary = undefined;
      api.cancel();
      closeModal();
      state.data = null;
      state.demo = freshDemo();
      state.session = session;
      state.loading = false;
      if (page === 'lite') {
        state.litePending = null;
        state.search = '';
        state.offset = 0;
        state.liteFilters = {stage:'all',channel:'all',owner:''};
      }
      if (!allowedPages(session.permissions).includes(page)) state.page = session.permissions.renew ? 'renewals' : 'overview';
      return loadPage();
    }
    state.session = session;
    if (!allowedPages(session.permissions).includes(page)) {
      state.data = null;
      state.page = can('renew') ? 'renewals' : 'overview';
      state.loading = false;
      render();
      return loadPage();
    }
    let data;
    if (page === 'lite') {
      const {stage, channel, owner} = state.liteFilters;
      data = await api.liteLeads({p_search:state.search, p_stage:stage, p_channel:channel,
        p_owner_id:owner || null, p_limit:25, p_offset:state.offset}, litePoll);
      if (epoch !== state.epoch || id !== state.loadId) return;
      if (previous && leadManager(data.permissions) !== leadManager(previous.permissions)) {
        closeModal();
        state.data = null;
        return loadPage();
      }
      if (state.modal?.type === 'lite' && !state.modal.saving) {
        const old = state.modal.lead;
        const fresh = data.items.find(l => l.id === old.id);
        if (!hasLiteConsent(fresh) || fresh.updated_at !== old.updated_at ||
            fresh.whatsapp !== old.whatsapp || fresh.email !== old.email ||
            fresh.assigned_telesales_id !== old.assigned_telesales_id) {
          closeModal();
          toast('Data prospek sudah berubah. Periksa izin terbaru di daftar.');
        }
      }
      if (state.offset && !data.items.length && state.offset >= data.total) {
        state.offset = Math.max(0, Math.floor((data.total-1)/25)*25);
        state.data = null;
        return loadPage();
      }
    } else if (page === 'telesales') data = await api.leads({p_search:state.search,p_stage:state.leadFilters.stage,p_list:state.leadFilters.list,p_outcome:state.leadFilters.outcome,p_owner_id:state.leadFilters.owner||null,p_limit:25,p_offset:state.offset});else if (page === 'referrals') data = await api.telesales({p_search: state.search, p_status: state.status, p_limit: 25, p_offset: state.offset});else if (page === 'demos') data = await api.demos({p_limit: 25, p_offset: state.offset});else if (page === 'team') data = await api.members();else if (page === 'audit') data = await api.audit({
      p_limit: 25,
      p_offset: state.offset
    });else if (page === 'overview' && can('read_customers')) {
      const [all, trial] = await Promise.all([api.activity({
        p_limit: 6
      }), api.list({
        p_status: 'trial',
        p_limit: 100
      })]);
      data = {
        ...all,
        trialItems: trial.items || []
      };
    } else if (['users', 'followups'].includes(page) && can('read_customers')) data = await api.activity({
      p_search: state.search,
      p_status: state.status,
      p_usage: state.usage,
      p_sort: state.sort,
      p_limit: 25,
      p_offset: state.offset
    }); else data = await api.list({
      p_search: state.search,
      p_status: state.status,
      p_limit: 25,
      p_offset: state.offset
    });
    if (epoch !== state.epoch || id !== state.loadId) return;
    if (autoLite) state.error = '';
    state.data = data;
    if (page === 'lite') state.liteSummary = state.liteFilters.owner ? undefined : liteSnapshot(data);
  } catch (error) {
    if (epoch !== state.epoch || id !== state.loadId) return;
    if (denyAccess(error)) return;
    if (page === 'lite') {
      state.liteSummary = undefined;
      if (state.modal?.type === 'lite') closeModal();
      state.data = null;
      state.error = 'Daftar izin belum dapat diperiksa. Perbarui sebelum menghubungi prospek.';
      return;
    }
    state.error = page === 'telesales' ? leadError(error) : page === 'demos' ? demoError(error) : page === 'referrals' ? referralError(error) : humanError(error);
  } finally {
    if (epoch === state.epoch && id === state.loadId) {
      state.loading = false;
      litePoll = undefined;
      if (previous && state.data) refreshLiteResults(previous);
      else render();
      if (!state.error && ['overview','users'].includes(page)) void updateLiteSummary();
      if (page === 'lite') {
        if (!previous && state.data) void refreshLitePending();
        queueLiteRefresh();
      }
    }
  }
}
// Reuse the same permission-checked directory as Prospek Lite. Keep only
// aggregate counts in memory, never put a name or contact into the overview.
function liteSnapshot(reply) {
  const {total, new:fresh, due} = reply?.stats || {};
  const time = Date.parse(reply?.server_now);
  if (![total, fresh, due].every(n=>Number.isSafeInteger(n) && n>=0) ||
      fresh>total || due>total || !Number.isFinite(time)) return null;
  return {total, fresh, due, time, fetched:Date.now()};
}
function liteCounters() {
  const s = state.liteSummary;
  if (!s) return '<span class="muted">Jumlah belum tersedia. Buka Prospek Lite untuk memeriksa kembali.</span>';
  return `<dl>
    <div><dt>Izin aktif</dt><dd>${usageCount(s.total)}</dd></div>
    <div><dt>Baru</dt><dd>${usageCount(s.fresh)}</dd></div>
    <div><dt>Jatuh tempo</dt><dd>${usageCount(s.due)}</dd></div>
  </dl><small>Diperiksa ${esc(date(s.time,true))}</small>`;
}
function liteEntry() {
  if (!can('read_leads') || !['overview','users'].includes(state.page)) return '';
  const agent = state.session.member.role === 'telesales';
  return `<section class="lite-entry" aria-labelledby="lite-title">
    <div><h2 id="lite-title">${icon('chat')} Pengguna VORA Lite</h2>
    <p>${agent ? 'Prospek dari aplikasi yang ditugaskan kepada Anda dan masih mengizinkan kontak.' :
      'Pemilik usaha yang mengizinkan penawaran di aplikasi Lite. Daftar ini terpisah dari akun berlangganan.'}</p></div>
    <div class="lite-summary" aria-live="polite">${state.liteSummary===undefined ? 'Memeriksa izin aktif…' : liteCounters()}</div>
    <button type="button" class="button primary" data-action="lite-directory">Buka Prospek Lite ${icon('arrow')}</button>
  </section>`;
}
async function updateLiteSummary() {
  const {epoch,loadId,page} = state;
  if (!['overview','users'].includes(page) || !can('read_leads') || !state.data ||
      !app.querySelector('.lite-summary') || state.liteSummary?.fetched > Date.now()-60000) return;
  let snapshot = null;
  try {
    // The list endpoint supplies aggregate counts even on its smallest page.
    snapshot = liteSnapshot(await api.liteLeads({p_search:'',p_stage:'all',p_channel:'all',
      p_owner_id:null,p_limit:1,p_offset:0}));
  } catch { /* A failed secondary read must not block the paid directory. */ }
  if (state.epoch!==epoch || state.loadId!==loadId || state.page!==page || !can('read_leads')) return;
  state.liteSummary = snapshot;
  const panel = app.querySelector('.lite-summary');
  if (panel) panel.innerHTML = liteCounters();
}
function liteSyncText() {
  return 'Terakhir diperiksa ' + date(state.data?.server_now, true);
}
function pageContent() {
  if (!state.data) return state.error ? empty('Data belum dapat dimuat', 'Gunakan tombol coba lagi untuk menghubungkan ulang.', 'refresh') : loading();
  if (state.page === 'overview') return liteEntry() + overview();
  if (state.page === 'users') return liteEntry() + directory();
  if (state.page === 'telesales') return prospects();
  if (state.page === 'lite') return liteProspects();
  if (state.page === 'referrals') return referrals();
  if (state.page === 'team') return team();
  if (state.page === 'audit') return audit();
  if (state.page === 'renewals') return renewals();
  if (state.page === 'demos') return demos();
  return directory();
}
function leadManager(permissions=state.data?.permissions){return Boolean(permissions?.manage_assignments);}

function canConfirmLite() {
  return state.page === 'lite' && can('read_leads') && leadManager() &&
    state.session?.member?.active === true && ['owner','admin'].includes(state.session.member.role);
}

// Pending email confirmation is separate from the active directory. Fetch it on
// entry, explicit refresh and confirmation, never on the five-second poll.
let liteCountRequest = 0;
async function refreshLitePending() {
  if (!canConfirmLite() || state.loading || !api.litePending) return;
  const epoch = state.epoch, request = ++liteCountRequest;
  let count = null;
  try {
    const reply = await api.litePending();
    if (Number.isSafeInteger(reply?.count) && reply.count >= 0) count = reply.count;
  } catch {
    // Older installations may not expose this RPC. Keep the directory usable.
  }
  if (request !== liteCountRequest || epoch !== state.epoch || !canConfirmLite()) return;
  state.litePending = count;
  const label = app.querySelector('#lite-pending');
  if (label) label.textContent = usageCount(count);
}

function liteConfirmation() {
  if (!canConfirmLite()) return '';
  return `<section class="panel lite-confirmation" aria-labelledby="lite-confirm-title">
    <header class="row between wrap">
      <h2 id="lite-confirm-title">Konfirmasi izin email</h2>
      <button type="button" class="link-button" data-action="lite-pending" title="Perbarui jumlah permintaan">
        <strong id="lite-pending">${esc(usageCount(state.litePending))}</strong> email menunggu konfirmasi ${icon('refresh')}
      </button>
    </header>
    <p>Salin kode dan alamat pengirim dari email yang dikirim pengguna. Kode berlaku 48 jam.</p>
    <form id="lite-confirm" autocomplete="off" novalidate>
      <fieldset aria-labelledby="lite-confirm-title">
        <label class="field">Kode 16 karakter<input name="code" autocomplete="off" spellcheck="false" autocapitalize="none"
          placeholder="Angka 0–9 dan huruf A–F" pattern="[A-Fa-f0-9]{16}" required></label>
        <label class="field">Alamat email pengirim<input type="email" name="sender" autocomplete="off" spellcheck="false" autocapitalize="none"
          placeholder="nama@contoh.com" required></label>
        <button type="submit" class="button primary">Konfirmasi izin</button>
      </fieldset>
      <p id="lite-confirm-result" role="status" aria-live="polite"></p>
    </form>
  </section>`;
}

function liteProofArgs({code,sender}) {
  if (typeof code !== 'string' || typeof sender !== 'string') return null;
  const proof = code.trim().toLowerCase();
  if (!/^[a-f0-9]{16}$/.test(proof)) return null;
  const from = sender.trim().toLowerCase();
  if (from.length > 150 || !/^[a-z0-9._+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(from)) return null;
  return {p_channel:'email',p_code:proof,p_sender:from};
}

async function confirmLite(form) {
  if (!canConfirmLite() || state.loading || state.modal || form !== app.querySelector('#lite-confirm')) return;
  const fields = form.querySelector('fieldset');
  if (fields.disabled) return;
  const epoch = state.epoch, status = form.querySelector('#lite-confirm-result');
  const args = liteProofArgs(Object.fromEntries(new FormData(form)));
  // Keep raw values out of CRM state, logs, URLs and status messages.
  form.reset();
  if (!args) {
    status.textContent = 'Periksa kode 16 karakter dan alamat pengirim pada email masuk.';
    return;
  }
  fields.disabled = true;
  status.textContent = 'Memeriksa izin…';
  let confirmed = false;
  try {
    confirmed = (await api.liteConfirm(args))?.ok === true;
  } catch {
    // An unknown code, a mismatch and a failed request have the same response.
  } finally {
    fields.disabled = false;
  }
  if (epoch !== state.epoch || !canConfirmLite() || form !== app.querySelector('#lite-confirm')) return;
  status.textContent = confirmed ? 'Izin kontak berhasil dikonfirmasi.' :
    'Konfirmasi belum berhasil. Periksa pesan masuk dan coba lagi.';
  if (confirmed) {
    void refreshLitePending();
    queueLiteRefresh(true);
  }
}

function filterLite({search='', stage='all', channel='all', owner=''}) {
  if (!can('read_leads') || state.page !== 'lite') return;
  state.search = search.trim();
  state.liteFilters = {stage, channel, owner};
  state.offset = 0;
  return loadPage();
}

function liteAgents(agents, selected) {
  return agents.map(a => `<option value="${esc(a.id)}" ${selected===a.id?'selected':''}>${esc(a.name)}</option>`).join('');
}

function liteChannels(lead, contact = false) {
  return Object.entries(LITE_CHANNELS).filter(([channel]) => lead[channel] === true).map(([channel, label]) => {
    const text = icon(channel === 'email' ? 'mail' : 'chat') + label;
    return contact
      ? `<button class="button" type="button" data-action="lite-contact" data-channel="${channel}">${text} ${icon('arrow')}</button>`
      : `<span class="lite-channel ${channel}">${text}${channel==='whatsapp'?' · diisi sendiri':''}</span>`;
  }).join('');
}

function liteResults() {
  const {server_now, items=[]} = state.data;
  const f = state.liteFilters;
  const hasFilters = state.search || f.owner || f.stage !== 'all' || f.channel !== 'all';
  const rows = items.filter(hasLiteConsent).map(l => {
    const due = l.next_followup_at && Date.parse(l.next_followup_at) <= Date.parse(server_now);
    return `<li class="lite-row">
      <div class="lite-business"><span class="initials" aria-hidden="true">${esc(initials(l.store_name))}</span>
        <div><strong>${esc(l.store_name)}</strong><small>${esc(l.owner_name)}</small></div>
      </div>
      <div class="lite-permission"><div class="lite-channels">${liteChannels(l)}</div><small>Izin ${esc(date(l.consented_at))}</small></div>
      <div class="lite-status">${leadBadge(l.stage,LITE_STAGES)}</div>
      <div class="lite-assigned"><small>Petugas</small>${esc(l.assigned_name || 'Belum ditugaskan')}</div>
      <div class="lite-date ${due?'due':''}">${l.next_followup_at?
        `<strong>${esc(date(l.next_followup_at,true))}</strong><small>${due?'Jatuh tempo':'Terjadwal'}</small>`:
        '<span class="muted">Belum dijadwalkan</span>'}</div>
      <button class="button tiny" data-action="lite-view" data-id="${esc(l.id)}" aria-label="Buka ${esc(l.store_name)}">Buka ${icon('arrow')}</button>
    </li>`;
  }).join('');
  return `${rows?`<div class="lite-labels lite-row" aria-hidden="true"><span>Usaha & pemilik</span><span>Izin kontak</span>
        <span>Tahap</span><span>Petugas</span><span>Jadwal berikutnya</span></div>
        <ul class="lite-directory" aria-label="Prospek yang memberi izin">${rows}</ul>`:
        empty(hasFilters?'Tidak ada prospek yang cocok':'Belum ada prospek Lite',hasFilters?'Coba ubah pencarian atau reset filter.':'Prospek muncul setelah izin WhatsApp diterima atau izin email dikonfirmasi.','mail')}
      ${pagination()}`;
}

function refreshLiteResults(previous) {
  const stamp = app.querySelector('.lite-checked');
  if (stamp) stamp.textContent = liteSyncText();
  // Leave the search form and the follow-up drawer in place, including
  // unsubmitted changes and keyboard focus. server_now changes on every call.
  const data = state.data;
  const results = app.querySelector('#lite-results');
  if (!results) return render();
  if (JSON.stringify(previous.agents) !== JSON.stringify(data.agents)) {
    const owner = app.querySelector('#lite-filter [name=owner]');
    if (owner) owner.innerHTML = '<option value="">Semua petugas</option>' + liteAgents(data.agents,owner.value);
  }
  for (const metric of app.querySelectorAll('.lite-metric')) {
    const stage = metric.dataset.stage;
    const count = usageCount(data.stats?.[stage==='all'?'total':stage]);
    const node = metric.querySelector('strong');
    if (node.textContent !== count) node.textContent = count;
  }
  if (previous.total === data.total && previous.stats?.due === data.stats?.due &&
      JSON.stringify(previous.items) === JSON.stringify(data.items)) return;
  const prior = state.modal ? modalReturnFocus : document.activeElement;
  const restore = results.contains(prior);
  results.innerHTML = liteResults();
  if (restore) {
    const match = [...results.querySelectorAll('button')].find(b => b.dataset.action === prior.dataset.action && b.dataset.id === prior.dataset.id);
    if (state.modal) modalReturnFocus = match;
    else match?.focus({preventScroll:true});
  }
}

function liteProspects() {
  if (!can('read_leads')) return '';
  const {stats={}, agents=[], permissions} = state.data;
  const f = state.liteFilters;
  const totals = [['all','Semua prospek','users'],['new','Baru','spark'],['interested','Tertarik','check'],
    ['follow_up','Tindak lanjut','calendar'],['due','Jatuh tempo','clock']];
  const hasFilters = state.search || f.owner || f.stage !== 'all' || f.channel !== 'all';
  return `
    <div class="lite-source"><p><strong>Dari aplikasi VORA Lite.</strong> Setelah tersambung, aplikasi mengirim izin WhatsApp. Untuk email, konfirmasikan kode dari pengguna. Data transaksi tetap di perangkat.</p>
      <span class="lite-checked">${esc(liteSyncText())}</span></div>
    <section class="lite-totals" aria-label="Ringkasan prospek">
      ${totals.map(([stage,label,glyph]) => `<button class="lite-metric ${stage}" data-action="lite-filter" data-stage="${stage}"
         aria-pressed="${f.stage === stage && !state.search && f.channel === 'all'}">
         <span>${icon(glyph)}${label}</span><strong>${esc(usageCount(stats[stage==='all'?'total':stage]))}</strong></button>`).join('')}
    </section>
    ${liteConfirmation()}
    <section class="panel lite-panel">
      <form id="lite-filter" autocomplete="off">
        <label class="search">${icon('search')}<input aria-label="Cari usaha atau pemilik" name="search" placeholder="Cari usaha atau pemilik" maxlength="100" value="${esc(state.search)}"></label>
        <select name="stage" aria-label="Tahap prospek" class="filter">${leadOptions({...LITE_STAGES, due:'Jatuh tempo'},f.stage,{emptyLabel:'Semua tahap'})}</select>
        <select name="channel" aria-label="Kanal pilihan" class="filter">${leadOptions(LITE_CHANNELS,f.channel,{emptyLabel:'Semua kanal'})}</select>
        ${leadManager(permissions)?`<select name="owner" aria-label="Petugas" class="filter"><option value="">Semua petugas</option>${liteAgents(agents,f.owner)}</select>`:''}
        <button class="button primary" type="submit">Terapkan</button>
        ${hasFilters?'<button class="link-button" type="button" data-action="lite-filter" data-stage="all">Reset</button>':''}
      </form>
      <div id="lite-results">${liteResults()}</div>
    </section>
    <p class="lite-foot">${icon('shield')} Izin diperiksa kembali setiap kali Anda membuka WhatsApp atau email. Pengiriman pesan dilakukan manual.</p>`;
}

function openLite(id) {
  if (!can('read_leads') || state.page !== 'lite' || state.loading || state.modal) return;
  const lead = state.data?.items?.find(l => l.id === id);
  if (!hasLiteConsent(lead)) return;
  setModal({type:'lite', lead, epoch:state.epoch, busy:false, values:null, error:''});
}

function liteDetail(m) {
  if (!can('read_leads') || !hasLiteConsent(m.lead)) return '';
  const l = m.lead, agents = state.data?.agents || [];
  const v = m.values || {...l, next_followup_at:liteLocalTime(l.next_followup_at)};
  const stages = {...LITE_STAGES, converted:'Sudah upgrade', stopped:'Jangan hubungi lagi'};
  const body = `<div class="lite-detail">
    <section class="lite-consent">
      <div class="row">${icon('shield')} <strong>Izin diberikan pada ${esc(date(l.consented_at,true))}</strong></div>
      <p>Hubungi ${esc(l.owner_name)} lewat kanal yang dipilih. Periksa pesan sebelum mengirim.</p>
      ${l.whatsapp===true?'<p><strong>Nomor WhatsApp diisi sendiri oleh pengguna.</strong> Kepemilikan nomor belum diperiksa. Pastikan penerima bersedia dihubungi sebelum menawarkan produk. Jika salah nomor, pilih “Jangan hubungi lagi”.</p>':''}
      <div class="row wrap">${liteChannels(l,true)}</div>
    </section>
    <div class="lite-offer">${icon('spark')}<div><strong>Voucher 20% untuk upgrade pertama</strong>
      <p>Pembelian Lite Plus belum tersedia. Pengguna yang memenuhi syarat bisa memakai voucher untuk bulan pertama saat pembelian dibuka.</p></div>
    </div>
    <form id="lite-edit" autocomplete="off" class="stack">
      <div class="row wrap between"><h3>Tindak lanjut</h3><small class="muted">${l.last_contacted_at?'Kontak terakhir '+esc(date(l.last_contacted_at,true)):'Belum ada kontak tercatat'}</small></div>
      <div class="form-row">
        <label class="field">Tahap prospek<select name="stage">${leadOptions(stages,v.stage)}</select></label>
        ${leadManager()?`<label class="field">Petugas<select name="assigned_telesales_id"><option value="">Belum ditugaskan</option>${liteAgents(agents,v.assigned_telesales_id)}</select></label>`:
        `<div class="field">Petugas<strong>${esc(l.assigned_name)}</strong></div>`}
      </div>
      <label class="field">Jadwal berikutnya<input type="datetime-local" name="next_followup_at" value="${esc(v.next_followup_at)}">
        <small>Jam mengikuti waktu perangkat ini.</small>
      </label>
      <label class="field">Catatan tim<textarea name="note" rows="3" maxlength="1000" placeholder="Catat kebutuhan usaha dan langkah berikutnya.">${esc(v.note)}</textarea>
        <small>Jangan tulis nomor HP, alamat email, atau data transaksi di sini.</small>
      </label>
      <p class="helper">Pilih <b>Jangan hubungi lagi</b> jika pengguna menarik izin. Prospek akan keluar dari antrean setelah Anda menyimpan.</p>
    </form>
    <div class="error" role="alert">${esc(m.error)}</div>
  </div>`;
  const footer = `<button class="button" data-action="close-modal" ${m.busy?'disabled':''}>Tutup</button>
    <button class="button primary" type="submit" form="lite-edit" ${m.busy?'disabled':''}>${m.saving?'Menyimpan…':'Simpan perubahan'}</button>`;
  return modalFrame(l.store_name, 'Prospek Lite · ' + l.owner_name, body, footer, true);
}

function currentLite(m) {
  return state.page === 'lite' && can('read_leads') && m?.type === 'lite' &&
    state.modal === m && state.epoch === m.epoch;
}

function staleLite(error) {
  if (denyAccess(error)) return;
  closeModal();
  state.data = null;
  toast('Izin atau data belum dapat dipastikan. Periksa daftar terbaru sebelum melanjutkan.');
  return loadPage();
}

async function contactLite(button) {
  const m = state.modal;
  if (!currentLite(m) || m.busy || state.loading) return;
  const pendingStage = modalRoot.querySelector('#lite-edit [name=stage]')?.value;
  if (['converted','stopped'].includes(pendingStage)) return toast('Simpan perubahan untuk menghentikan penawaran.');
  const channel = button.dataset.channel;
  let args;
  try { args = liteContactArgs(m.lead,channel); } catch { return; }
  // Keep the draft in place and do not store the address in the DOM, state,
  // browser storage or a prefilled message. Resolve it once per user action.
  let tab;
  if (channel === 'whatsapp') {
    tab = window.open('about:blank','_blank');
    if (!tab) return toast('Izinkan tab baru di browser untuk membuka WhatsApp.');
    tab.opener = null;
  }
  m.busy = true;
  button.disabled = true;
  try {
    const {contact} = await api.liteContact(args);
    if (!currentLite(m)) { tab?.close(); return; }
    const target = liteContactTarget(channel,contact);
    if (tab) tab.location.replace(target);
    else window.location.assign(target);
  } catch(error) {
    tab?.close();
    if (currentLite(m)) return staleLite(error);
  } finally {
    m.busy = false;
    button.disabled = false;
  }
}

async function saveLite(form) {
  const m = state.modal;
  if (!currentLite(m) || m.busy || state.loading) return;
  m.values = Object.fromEntries(new FormData(form));
  let args;
  try { args = liteUpdateArgs(m.lead, m.values, state.data.agents||[], leadManager()); }
  catch(error) {
    m.error = error.message;
    renderModal();
    modalRoot.querySelector('[role=alert]')?.scrollIntoView({block:'nearest'});
    return;
  }
  const finish = args.p_changes.stage;
  if (['stopped','converted'].includes(finish) && !window.confirm(
    finish==='stopped'?'Hentikan penawaran? Kontak dan catatan akan dihapus dari antrean Lite.':'Tandai sudah upgrade? Kontak dan catatan akan dihapus dari antrean Lite. Status langganan tidak berubah.'
  )) return;
  m.busy = m.saving = true;
  m.error = '';
  renderModal();
  try {
    const result = await api.liteUpdate(args);
    if (!currentLite(m)) return;
    if (result?.ok !== true) throw Error('update_unconfirmed');
    closeModal();
    toast(finish==='stopped'?'Penawaran dihentikan.':'Perubahan prospek tersimpan.');
    return loadPage();
  } catch(error) {
    if (currentLite(m)) return staleLite(error);
  }
}

function prospects(){
  if(!can('read_leads'))return '';
  const d=state.data, f=state.leadFilters, stats=d.stats||{},agents=d.agents||[];
  const stat=(label,value,cls,attrs)=>`<button class="lead-kpi ${cls}" data-action="lead-quick-filter" ${attrs}><span>${label}</span><strong>${esc(usageCount(value))}</strong><small>Lihat daftar ${icon('arrow')}</small></button>`;
  return `<section class="lead-intro"><div class="lead-intro-icon">${icon('chat')}</div><div><strong>Telepon yang terarah, tanpa nomor berulang.</strong><p>Periksa riwayat lalu pilih <b>Mulai telepon</b> sebelum menghubungi. Nomor yang sama tidak dapat dibuat dua kali. Nomor blacklist tidak dapat ditelepon kembali.</p>${state.session.member.role==='telesales'?'<p class="lead-scope">Anda hanya melihat prospek yang ditugaskan kepada Anda.</p>':''}</div></section><div class="lead-kpis">${stat('Total prospek',stats.total,'','')}<article class="lead-kpi ready"><span>Siap ditelepon</span><strong>${esc(usageCount(stats.ready_to_call))}</strong><small>Sesuai jadwal & penugasan</small></article>${stat('Tertarik',stats.interested,'interested','data-stage="interested"')}${stat('Follow-up',stats.follow_up,'followup','data-stage="follow_up"')}${stat('Blacklist',stats.blacklist,'blocked','data-list="blacklist"')}</div><section class="panel"><form id="lead-search-form" class="toolbar lead-toolbar"><label class="search">${icon('search')}<input name="search" aria-label="Cari prospek" placeholder="Cari nama toko, nomor telepon, atau area…" maxlength="100" value="${esc(state.search)}"></label><label class="filter-field"><span>Tahap prospek</span><select name="stage" class="filter">${leadOptions(LEAD_STAGES,f.stage,{emptyLabel:'Semua tahap'})}</select></label><label class="filter-field"><span>Daftar kontak</span><select name="list" class="filter">${leadOptions(LEAD_LISTS,f.list,{emptyLabel:'Semua daftar kontak'})}</select></label><label class="filter-field"><span>Respon terakhir</span><select name="outcome" class="filter"><option value="all">Semua respon</option>${Object.entries(CALL_OUTCOMES).map(([v,l])=>`<option value="${v}" ${f.outcome===v?'selected':''}>${esc(l)}</option>`).join('')}</select></label>${leadManager()?`<label class="filter-field"><span>Penanggung jawab</span><select name="owner" class="filter"><option value="">Semua telesales</option>${agents.map(a=>`<option value="${esc(a.id)}" ${f.owner===a.id?'selected':''}>${esc(a.name)}</option>`).join('')}</select></label>`:''}<button class="button primary" type="submit">Terapkan filter</button></form><div class="lead-filter-chips" aria-label="Filter cepat"><button class="lead-chip ${f.stage==='interested'?'active':''}" data-action="lead-quick-filter" data-stage="interested">Tertarik</button><button class="lead-chip ${f.stage==='not_interested'?'active':''}" data-action="lead-quick-filter" data-stage="not_interested">Tidak tertarik</button><button class="lead-chip ${f.list==='whitelist'?'active':''}" data-action="lead-quick-filter" data-list="whitelist">Whitelist</button><button class="lead-chip ${f.list==='blacklist'?'active':''}" data-action="lead-quick-filter" data-list="blacklist">Blacklist</button><button class="lead-chip" data-action="lead-quick-filter">Semua prospek</button></div>${(d.items||[]).length?`<p class="table-swipe-hint">Geser tabel ke samping untuk melihat seluruh informasi.</p><div class="table-scroll" tabindex="0" role="region" aria-label="Daftar prospek telesales"><table class="lead-table"><thead><tr><th>Toko & kontak</th><th>Tahap & daftar</th><th>Respon terakhir</th><th>Penanggung jawab</th><th>Tindak lanjut</th><th></th></tr></thead><tbody>${d.items.map(l=>`<tr><td><strong class="lead-store">${esc(l.store_name)}</strong><span class="lead-phone">${esc(l.phone)}</span><small class="cell-secondary">${esc([l.category,l.city].filter(Boolean).join(' · ')||'Jenis usaha / area belum diisi')}</small></td><td>${leadBadge(l.stage)}<span class="cell-secondary">${leadBadge(l.list_status,LEAD_LISTS)}</span></td><td>${l.last_outcome?leadBadge(l.last_outcome,CALL_OUTCOMES):'<span class="muted">Belum ada panggilan</span>'}<small class="cell-secondary">${esc(usageCount(l.call_count))} panggilan${l.last_contacted_at?` · ${esc(date(l.last_contacted_at,true))}`:''}</small></td><td><strong>${esc(l.assigned_name||'Belum ditugaskan')}</strong></td><td>${l.next_followup_at?`<strong>${esc(date(l.next_followup_at,true))}</strong>`:'<span class="muted">Belum ada jadwal</span>'}<small class="lead-contact-hint ${l.can_contact?'ready':''}">${esc(leadContactHint(l))}</small></td><td><button class="button tiny" data-action="lead-detail" data-id="${esc(l.id)}">Buka ${icon('arrow')}</button></td></tr>`).join('')}</tbody></table></div>`:empty('Belum ada prospek yang cocok',state.search||f.stage!=='all'||f.list!=='all'||f.outcome!=='all'?'Ubah pencarian atau filter untuk melihat prospek lain.':'Tambahkan nama toko dan nomor telepon untuk memulai.','store')}${pagination()}</section><p class="lead-footer-note">Whitelist berarti boleh dihubungi, tetap mengikuti penugasan, jadwal, dan jeda panggilan. Penawaran tidak dikirim otomatis dari CRM.</p>`;
}
async function openLead(id){
  if(!can('read_leads'))return;
  const m={type:'lead-detail',id,loading:true,error:'',busy:false,detail:null,epoch:state.epoch};setModal(m);
  try{const detail=await api.lead(id);if(state.epoch!==m.epoch||state.modal!==m)return;m.detail=detail;m.loading=false;
    // A returned server claim may be resumed only by its same CRM actor; no local claim can grant authority.
    if(detail.lead?.claim_actor_id===state.userId&&new Date(detail.lead.claim_expires_at)>new Date(detail.server_now||Date.now())){m.claimId=detail.lead.claim_id;m.claimExpiresAt=detail.lead.claim_expires_at;}
  }catch(error){if(state.epoch!==m.epoch||state.modal!==m)return;if(denyAccess(error))return;m.loading=false;m.error=leadError(error);}renderModal();
}
function leadDetailModal(m){
  if(!can('read_leads'))return '';
  if(m.loading)return modalFrame('Prospek telesales','Memuat data terbaru',loading(),'',true);
  if(!m.detail)return modalFrame('Prospek belum tersedia','',`<div class="error" role="alert">${esc(m.error)}</div>`,`<button class="button" data-action="lead-reload">Perbarui data</button>`,true);
  const l=m.detail.lead,locked=m.busy||m.uncertain,editing=leadManager(m.detail.permissions);
  const controls=m.claimId?`<section class="lead-call-card"><div class="row between"><h3>Catat hasil telepon</h3><span class="lead-status contacting">Sesi Anda aktif</span></div><p class="helper">Nomor ditandai sedang Anda tangani hingga ${esc(date(m.claimExpiresAt,true))}. Telepon dilakukan manual; CRM tidak menelepon atau mengirim pesan.</p><form id="lead-call-form" class="stack"><label class="field">Respon setelah telepon<select name="outcome" id="lead-call-outcome" required ${locked?'disabled':''}>${callOptions(m.values?.outcome)}</select></label><div class="lead-outcome-note" id="lead-outcome-note" role="status">${m.values?.outcome==='do_not_contact'?'Nomor akan masuk blacklist dan tidak boleh dihubungi kembali.':''}</div><label class="field">Catatan panggilan<textarea name="note" maxlength="3000" rows="4" placeholder="Catat kebutuhan, nama PIC, atau hal yang perlu ditindaklanjuti…" ${locked?'readonly':''}>${esc(m.values?.note||'')}</textarea></label><label class="field">Jadwal tindak lanjut / meeting (opsional)<input type="datetime-local" name="followup_at" value="${esc(m.values?.followup_at||'')}" ${locked?'readonly':''}><span class="helper">Wajib jika diminta menelepon kembali atau meeting sudah dijadwalkan. Jam mengikuti perangkat ini.</span></label></form></section>`:`<section class="lead-call-card ${l.can_contact?'':'blocked'}"><h3>${l.can_contact?'Siap menghubungi prospek?':'Periksa status kontak'}</h3><p>${esc(leadContactHint(l))}</p>${l.can_contact?'<p class="helper">Klik Mulai telepon agar telesales lain mengetahui nomor sedang ditangani. Satu sesi berlaku 10 menit.</p>':''}</section>`;
  const err=m.error?`<div class="error" role="alert">${esc(m.error)}</div>`:'';
  const retry=m.conflict?'<button class="button primary" data-action="lead-reload">Perbarui data</button>':m.claimId?`<button class="button primary" type="submit" form="lead-call-form" ${m.busy?'disabled':''}>${m.busy?'Menyimpan…':m.uncertain?'Periksa & simpan hasil':'Simpan hasil telepon'}</button>`:`<button class="button primary" data-action="claim-lead" ${m.busy||(!l.can_contact&&!m.uncertain)?'disabled':''}>${m.busy?'Memeriksa…':m.uncertain?'Periksa sesi telepon':'Mulai telepon'}</button>`;
  return modalFrame(l.store_name,'Prospek telesales',`<div class="row wrap">${leadBadge(l.stage)}${leadBadge(l.list_status,LEAD_LISTS)}</div><dl class="detail-grid">${datum('Nomor telepon',l.phone)}${datum('Jenis usaha',l.category)}${datum('Kota / area',l.city)}${datum('Penanggung jawab',l.assigned_name||'Belum ditugaskan')}${datum('Telepon terakhir',date(l.last_contacted_at,true))}${datum('Jumlah panggilan',usageCount(l.call_count))}</dl>${l.notes?`<div class="lead-notes"><strong>Catatan prospek</strong><p>${esc(l.notes)}</p></div>`:''}${controls}${err}${m.uncertain?'<div class="notice warning">Hasil permintaan belum pasti. Gunakan tombol periksa untuk melanjutkan permintaan yang sama; jangan memulai panggilan baru.</div>':''}<section class="detail-section"><div class="row between"><h3>Riwayat telepon</h3><span class="badge-count">${esc(usageCount(l.call_count))} panggilan</span></div>${leadHistory(m.detail.calls||[])}${Number(l.call_count)>200?'<p class="helper">Menampilkan 200 riwayat telepon terbaru.</p>':''}</section>`,`<button class="button" data-action="close-modal" ${locked?'disabled':''}>Tutup</button>${!m.claimId&&!m.uncertain?`<button class="button" data-action="edit-lead" ${m.busy?'disabled':''}>${editing?'Edit & penugasan':'Edit prospek'}</button>`:''}${retry}`,true);
}
function openLeadEdit(lead=null,permissions=state.data?.permissions){
  if(!can('read_leads'))return;
  const manageAssignments=leadManager(permissions);
  setModal({type:'lead-edit',lead,permissions,manageAssignments,agents:state.data?.agents||[],values:lead?{...lead}:{store_name:'',phone:'',category:'',city:'',stage:'new',list_status:'normal',notes:'',assigned_telesales_id:state.session.telesales?.id||''},operationId:uuid(),epoch:state.epoch,busy:false,error:''});
}
function leadEditModal(m){
  if(!can('read_leads'))return '';
  const v=m.values,locked=m.busy||m.uncertain,stopped=m.lead&&['not_interested','converted','invalid'].includes(m.lead.stage)&&!m.manageAssignments;
  const statuses=stopped?{[m.lead.stage]:LEAD_STAGES[m.lead.stage]}:LEAD_STAGES;
  const lists=m.lead?.list_status==='blacklist'&&!m.manageAssignments?{blacklist:LEAD_LISTS.blacklist}:LEAD_LISTS;
  return modalFrame(m.lead?'Edit prospek':'Tambah prospek','Satu nomor telepon disimpan satu kali untuk seluruh tim.',`<form id="lead-edit-form" class="stack"><label class="field">Nama toko / usaha<input name="store_name" maxlength="150" required value="${esc(v.store_name)}" placeholder="Contoh: Kopi Pagi" ${locked?'readonly':''}></label><label class="field">Nomor telepon<input name="phone" type="tel" inputmode="tel" maxlength="40" required value="${esc(v.phone)}" placeholder="08xxxxxxxxxx / +62xxxxxxxxxx" ${locked||m.lead?'readonly':''}><span class="helper">${m.lead?'Nomor tidak dapat diubah agar riwayat dan blacklist tetap terjaga.':'Nomor diperiksa lintas telesales untuk mencegah duplikat.'}</span></label><div class="form-row"><label class="field">Jenis usaha<input name="category" maxlength="100" value="${esc(v.category||'')}" placeholder="Cafe, retail, salon…" ${locked?'readonly':''}></label><label class="field">Kota / area<input name="city" maxlength="100" value="${esc(v.city||'')}" placeholder="Contoh: Denpasar" ${locked?'readonly':''}></label></div><div class="form-row"><label class="field">Tahap prospek<select name="stage" ${locked?'disabled':''}>${leadOptions(statuses,v.stage)}</select></label><label class="field">Daftar kontak<select name="list_status" ${locked?'disabled':''}>${leadOptions(lists,v.list_status)}</select></label></div>${m.manageAssignments?`<label class="field">Penanggung jawab telesales<select name="assigned_telesales_id" ${locked?'disabled':''}><option value="">Belum ditugaskan / owner</option>${m.agents.filter(a=>a.active!==false||a.id===v.assigned_telesales_id).map(a=>`<option value="${esc(a.id)}" ${v.assigned_telesales_id===a.id?'selected':''}>${esc(a.name)}${a.active===false?' · nonaktif':''}</option>`).join('')}</select></label>`:'<div class="notice">Prospek baru otomatis menjadi tanggung jawab Anda. Penugasan ke telesales lain dilakukan owner atau admin.</div>'}<label class="field">Catatan prospek<textarea name="notes" maxlength="3000" rows="4" placeholder="Nama PIC, kebutuhan usaha, atau informasi penting…" ${locked?'readonly':''}>${esc(v.notes||'')}</textarea></label><p class="helper">Blacklist berarti jangan dihubungi. Whitelist tetap mengikuti penugasan dan jeda panggilan. Hanya owner atau admin yang dapat membuka kembali prospek yang berhenti.</p>${m.error?`<div class="error" role="alert">${esc(m.error)}</div>`:''}${m.uncertain?'<div class="notice warning">Hasil penyimpanan belum pasti. Periksa permintaan yang sama sebelum membuat data baru.</div>':''}</form>`,`<button class="button" data-action="close-modal" ${locked?'disabled':''}>Batal</button>${m.conflict?'<button class="button primary" data-action="lead-reload">Perbarui data</button>':`<button class="button primary" type="submit" form="lead-edit-form" ${m.busy?'disabled':''}>${m.busy?'Menyimpan…':m.uncertain?'Periksa & simpan':'Simpan prospek'}</button>`}`);
}
function leadDefinite(error){return ['PT409','PT412','PT423','PT429','PT403','40001','22023','23505','42501','PGRST202','42883'].includes(error?.code);}
function leadConflict(error){return ['PT409','PT412','PT423','PT429','PT403','40001'].includes(error?.code);}
async function saveLead(form){
  const m=state.modal;if(!can('read_leads')||m?.type!=='lead-edit'||m.busy||m.conflict)return;
  if(!m.payload){try{m.values=Object.fromEntries(new FormData(form));m.payload=leadPayload(m.values,m.operationId,m.lead,{manageAssignments:m.manageAssignments});}catch(error){m.error=leadError(error);renderModal();return;}}
  m.busy=true;m.error='';renderModal();
  try{await api.saveLead(m.payload);if(state.modal!==m||state.epoch!==m.epoch)return;closeModal();toast('Prospek tersimpan. Nomor dan riwayatnya digunakan bersama oleh tim.');await loadPage();}
  catch(error){if(state.modal!==m||state.epoch!==m.epoch)return;if(denyAccess(error))return;m.busy=false;m.error=leadError(error);m.uncertain=!leadDefinite(error);m.conflict=leadConflict(error);if(!m.uncertain&&!m.conflict)m.payload=null;renderModal();}
}
async function claimLead(){
  const m=state.modal;if(!can('read_leads')||m?.type!=='lead-detail'||m.busy||m.conflict||m.claimId||!m.detail?.lead)return;
  if(!m.detail.lead.can_contact&&!m.uncertain)return;
  m.claimPayload||={p_operation_id:uuid(),p_id:m.id,p_expected_updated_at:m.detail.lead.updated_at};m.busy=true;m.error='';renderModal();
  try{const result=await api.claimLead(m.claimPayload);if(state.modal!==m||state.epoch!==m.epoch)return;m.detail.lead=result.lead;m.claimId=result.claim_id;m.claimExpiresAt=result.claim_expires_at;m.operationId=uuid();m.busy=false;m.uncertain=false;m.values={outcome:'',note:'',followup_at:''};renderModal();}
  catch(error){if(state.modal!==m||state.epoch!==m.epoch)return;if(denyAccess(error))return;m.busy=false;m.error=leadError(error);m.uncertain=!leadDefinite(error);m.conflict=leadConflict(error);if(!m.uncertain)m.claimPayload=null;renderModal();}
}
async function saveCall(form){
  const m=state.modal;if(!can('read_leads')||m?.type!=='lead-detail'||m.busy||m.conflict||!m.claimId)return;
  if(!m.callPayload){try{m.values=Object.fromEntries(new FormData(form));m.operationId||=uuid();m.callPayload=callPayload(m.values,m.operationId,m.detail.lead,m.claimId);}catch(error){m.error=leadError(error);renderModal();return;}}
  m.busy=true;m.error='';renderModal();
  try{await api.logCall(m.callPayload);if(state.modal!==m||state.epoch!==m.epoch)return;closeModal();toast('Hasil telepon dan jadwal tindak lanjut tersimpan.');await loadPage();}
  catch(error){if(state.modal!==m||state.epoch!==m.epoch)return;if(denyAccess(error))return;m.busy=false;m.error=leadError(error);m.uncertain=!leadDefinite(error);m.conflict=leadConflict(error);if(!m.uncertain&&!m.conflict)m.callPayload=null;renderModal();}
}

function kpi(label, value, hint, symbol, featured = false) {
  return `<article class="kpi ${featured ? 'featured' : ''}"><div class="label">${esc(label)}${icon(symbol)}</div><div class="value">${esc(value ?? 0)}</div><div class="hint">${esc(hint)}</div></article>`;
}
function usageBadge(usage) {
  if (!can('read_customers')) return '';
  const stage = usage?.stage;
  return USAGE_STAGES[stage] ? `<span class="usage-badge ${esc(stage)}" title="${esc(USAGE_HELP[stage])}">${esc(USAGE_STAGES[stage])}</span>` : '<span class="usage-unavailable">Aktivitas belum tersedia</span>';
}
function usageWindowNote(meta = state.data?.usage_meta) {
  if (!can('read_customers')) return '';
  return `<div class="usage-method"><strong>Data penggunaan yang tersinkron</strong><p>Transaksi selesai dan refund sebagian dihitung; refund penuh, draf, batal, dan nilai nol tidak dihitung. Setiap struk pembayaran dihitung terpisah, termasuk split bill. Akun demo yang dibuat melalui CRM tidak dihitung. Data uji lama belum dapat dibedakan. Transaksi offline yang belum tersinkron belum terlihat.</p><p>Rentang 7/30 hari mencakup hari ini, dengan acuan kalender WITA. Tanggal transaksi mengikuti tanggal pada perangkat kasir.${meta?.as_of_date ? ` Acuan data: ${esc(saleDate(meta.as_of_date))}.` : ''}</p></div>`;
}
function usageOverview(d) {
  const s = d.usage_summary;
  return `<section class="adoption-section" aria-labelledby="adoption-title"><div class="section-heading"><div><h2 id="adoption-title">Penggunaan aplikasi</h2><p>Jumlah akun usaha, digabung dari seluruh outlet yang masih ada.</p></div><button class="button tiny" data-action="nav" data-page="users">Lihat aktivitas ${icon('arrow')}</button></div><div class="kpis usage-kpis">${kpi('Sudah punya produk', usageCount(s?.product_ready), 'Minimal 1 produk tersimpan', 'store', true)}${kpi('Bertransaksi 7 hari', usageCount(s?.active_7d), 'Ada transaksi dalam 7 hari terakhir', 'check')}${kpi('Rutin bertransaksi', usageCount(s?.regular), 'Transaksi pada 3+ hari berbeda / 7 hari', 'calendar')}${kpi('Belum bertransaksi', usageCount(s?.no_transactions), 'Belum ada transaksi yang dihitung', 'clock')}</div>${!s ? '<div class="notice warning">Ringkasan aktivitas belum tersedia. Muat ulang setelah layanan aktivitas siap; nilai kosong bukan berarti tidak digunakan.</div>' : ''}<div class="usage-stage-list" aria-label="Tahap penggunaan">${Object.entries(USAGE_STAGES).map(([key,label])=>`<button class="usage-stage-button" data-action="usage-filter" data-usage="${key}" title="${esc(USAGE_HELP[key])}"><span class="usage-badge ${key}">${label}</span><strong>${usageCount(s?.[key])}</strong>${icon('chevron')}</button>`).join('')}</div></section>`;
}
function telesalesScopeNote() {
  if (state.session?.member?.role !== 'telesales' || !can('read_customers')) return '';
  const profile = state.session.telesales;
  return `<div class="notice referral-access-note"><strong>Pelanggan yang ditugaskan kepada Anda</strong>Daftar, ringkasan aktivitas, dan follow-up hanya mencakup pelanggan yang sedang menjadi tanggung jawab Anda.${profile?.code ? `<p>Kode referral Anda: <code class="referral-code">${esc(profile.code)}</code></p>` : ''}</div>`;
}
function overview() {
  const d = state.data,
    s = d.summary || {},
    ending = (d.trialItems || []).filter(c => Number(c.days_remaining) <= 3).sort((a, b) => a.days_remaining - b.days_remaining).slice(0, 5);
  if (!can('read_customers')) return empty('Ruang kerja Anda siap', 'Gunakan menu yang tersedia sesuai akses yang diberikan pemilik.', 'shield');
  return `${telesalesScopeNote()}${usageOverview(d)}<section class="account-stats" aria-label="Ringkasan akun"><div><span>Total pengguna</span><strong>${usageCount(s.total)}</strong></div><div><span>Sedang trial</span><strong>${usageCount(s.trial)}</strong></div><div><span>Berlangganan aktif</span><strong>${usageCount(s.active)}</strong></div><div><span>Follow-up jatuh tempo</span><strong>${usageCount(s.followup_due)}</strong></div></section><div class="overview-grid"><section class="panel"><header class="panel-header"><div><h2>Aktivitas transaksi terbaru</h2><p>Urutan transaksi terakhir; akun tanpa transaksi berada di bawah.</p></div><button class="button tiny" data-action="nav" data-page="users">Lihat semua ${icon('arrow')}</button></header>${customerTable(d.items || [], true)}<footer class="panel-footer">Aktivitas membantu menentukan kebutuhan pendampingan, bukan memastikan niat membeli.</footer></section><div class="stack"><section class="panel"><header class="panel-header"><div><h2>Trial segera berakhir</h2><p>Sisa trial 3 hari atau kurang. Buka detail untuk melihat penggunaannya.</p></div><span class="badge-count">${ending.length}</span></header>${ending.length ? `<div class="list">${ending.map(c => `<div class="list-item"><div class="initials">${esc(initials(customerName(c)))}</div><div><button class="link-button" data-action="detail" data-id="${esc(c.merchant_id)}">${esc(customerName(c))}</button><div class="subtitle">${esc(c.outlets?.[0]?.name || 'Belum ada outlet')}</div></div><div class="right"><span class="status trial">${esc(remaining(c.days_remaining, 'trial'))}</span></div></div>`).join('')}</div>` : empty('Tidak ada trial segera berakhir', 'Belum ada trial yang segera berakhir dalam daftar ini.', 'clock')}<footer class="panel-footer">Dari maksimal 100 pengguna trial terbaru.</footer></section><section class="panel"><div class="panel-body"><h3>Perlu pendampingan</h3><div class="stat-row"><span>Menunggu verifikasi email</span><span class="value">${usageCount(s.unverified)}</span></div><div class="stat-row"><span>Belum membuat outlet</span><span class="value">${usageCount(s.onboarding)}</span></div><div class="stat-row"><span>Masa aktif berakhir</span><span class="value">${usageCount(s.expired)}</span></div><button class="button full" data-action="nav" data-page="followups">Buka follow-up ${icon('arrow')}</button></div></section></div></div>${usageWindowNote()}`;
}
function toolbar() {
  const activity = can('read_customers') && ['users', 'followups'].includes(state.page);
  return `<form id="search-form" class="toolbar ${activity ? 'activity-toolbar' : ''}"><label class="search">${icon('search')}<input name="search" id="customer-search" aria-label="Cari pengguna" placeholder="${can('read_customers') ? 'Cari nama, email, nomor HP, atau outlet…' : 'Cari nama outlet…'}" maxlength="100" value="${esc(state.search)}"></label><label class="filter-field"><span>Status akun</span><select name="status" id="status-filter" class="filter" aria-label="Filter status"><option value="all">Semua status</option>${state.page === 'followups' ? `<option value="followup_due" ${state.status === 'followup_due' ? 'selected' : ''}>Follow-up jatuh tempo</option>` : ''}${Object.entries(STATUS).map(([key, value]) => `<option value="${key}" ${state.status === key ? 'selected' : ''}>${value}</option>`).join('')}</select></label>${activity ? `<label class="filter-field"><span>Aktivitas penggunaan</span><select name="usage" id="usage-filter" class="filter"><option value="all">Semua aktivitas</option>${Object.entries(USAGE_STAGES).map(([key,label])=>`<option value="${key}" ${state.usage===key?'selected':''}>${label}</option>`).join('')}</select></label><label class="filter-field"><span>Urutkan berdasarkan</span><select name="sort" id="usage-sort" class="filter">${Object.entries(USAGE_SORTS).map(([key,label])=>`<option value="${key}" ${state.sort===key?'selected':''}>${label}</option>`).join('')}</select></label>` : ''}<button class="button" type="submit">Terapkan</button></form>`;
}
function pagination() {
  const d = state.data,
    total = Number(d.total || 0),
    count = (d.items || []).length;
  return `<div class="pagination"><span>${total ? `${state.offset + 1}–${Math.min(state.offset + count, total)} dari ${total}` : '0'} ${state.page === 'audit' ? 'aktivitas' : 'data'}</span><span class="spacer"></span><button class="button" data-action="previous" ${state.offset <= 0 ? 'disabled' : ''}>Sebelumnya</button><button class="button" data-action="next" ${state.offset + 25 >= total ? 'disabled' : ''}>Berikutnya</button></div>`;
}
function transactionCell(usage) {
  return `<strong class="metric-number">${usageCount(usage?.transactions_7d)}</strong><span class="cell-secondary">${usageCount(usage?.transactions_30d)} dalam 30 hari</span>`;
}
function latestSale(usage) {
  if (!usage) return '—';
  if (!usage.last_transaction_date) return usageCount(usage.transactions_total) === '0' ? 'Belum transaksi' : 'Tanggal belum tersedia';
  return esc(saleDate(usage.last_transaction_date, usage.last_transaction_time));
}
function customerTable(items, compact = false) {
  if (!can('read_customers')) return '';
  if (!items.length) return empty('Tidak ada pengguna yang cocok', 'Ubah pencarian atau filter aktivitas untuk melihat pengguna lain.');
  return `<p class="table-swipe-hint">Geser tabel ke samping untuk melihat kolom lainnya.</p><div class="table-scroll" tabindex="0" role="region" aria-label="Tabel aktivitas pengguna"><table class="activity-table"><thead><tr><th>Pengguna</th><th>Penggunaan</th><th>Produk</th><th>Transaksi 7 hari</th>${!compact ? '<th>Transaksi terakhir</th><th>Status & masa aktif</th><th>Kontak</th>' : ''}<th>Detail</th></tr></thead><tbody>${items.map(c => `<tr><td><div class="table-name"><span class="initials">${esc(initials(customerName(c)))}</span><div><strong>${esc(customerName(c))}</strong><small>${esc(c.outlets?.[0]?.name || c.email || 'Belum ada outlet')}${!compact ? ` · ${usageCount(c.outlet_count ?? c.outlets?.length)} outlet` : ''}</small>${referralBadge(c.referral)}</div></div></td><td>${usageBadge(c.usage)}</td><td><strong class="metric-number">${usageCount(c.usage?.product_count)}</strong></td><td>${transactionCell(c.usage)}</td>${!compact ? `<td>${latestSale(c.usage)}</td><td>${badge(c.status)}<span class="cell-secondary">${esc(remaining(c.days_remaining, c.status))} · ${esc(date(customerExpiry(c)))}</span></td><td>${esc(c.phone || 'Belum diisi')}<span class="cell-secondary">${esc(c.email || '—')}</span></td>` : ''}<td><button class="table-action" data-action="detail" data-id="${esc(c.merchant_id)}">Buka ${icon('arrow')}</button></td></tr>`).join('')}</tbody></table></div>`;
}
function directory() {
  const items = state.data.items || [];
  if (state.page === 'users') return `${telesalesScopeNote()}<section class="panel">${toolbar()}${customerTable(items)}${pagination()}</section>${usageWindowNote()}`;
  return `${telesalesScopeNote()}<section class="panel">${toolbar()}${items.length ? `<p class="table-swipe-hint">Geser tabel ke samping untuk melihat kolom lainnya.</p><div class="table-scroll" tabindex="0" role="region" aria-label="Tabel aktivitas dan follow-up"><table class="activity-table"><thead><tr><th>Pengguna</th><th>Aktivitas</th><th>Transaksi 7 hari</th><th>Status akun</th><th>Follow-up terakhir</th><th>Jadwal berikutnya</th><th>Tindakan</th></tr></thead><tbody>${items.map(c => {
    const f = c.last_followup;
    const due = c.next_followup_at && new Date(c.next_followup_at) <= new Date(state.data.server_now || Date.now());
    return `<tr><td><div class="table-name"><span class="initials">${esc(initials(customerName(c)))}</span><div><strong>${esc(customerName(c))}</strong><small>${esc(c.phone || c.email || 'Kontak belum diisi')}</small>${referralBadge(c.referral)}</div></div></td><td>${usageBadge(c.usage)}</td><td>${transactionCell(c.usage)}</td><td>${badge(c.status)}</td><td>${f ? badge(f.outcome, OUTCOME) : '<span class="muted">Belum dihubungi</span>'}${f ? `<span class="cell-secondary">${esc(date(f.created_at))}</span>` : ''}</td><td>${c.next_followup_at ? `${due ? '<span class="status trial">Perlu ditindaklanjuti</span>' : ''}<span class="cell-secondary">${esc(date(c.next_followup_at, true))}</span>` : '<span class="muted">Belum dijadwalkan</span>'}</td><td><button class="table-action" data-action="detail" data-id="${esc(c.merchant_id)}">${can('followup') ? 'Tindak lanjuti' : 'Lihat catatan'} ${icon('arrow')}</button></td></tr>`;
  }).join('')}</tbody></table></div>` : empty('Belum ada pengguna untuk dihubungi', 'Coba ubah pencarian atau filter status.', 'chat')}${pagination()}</section>${usageWindowNote()}`;
}
function renewals() {
  const items = state.data.items || [],
    outlets = items.flatMap(c => (c.outlets || []).map(o => ({
      ...o,
      merchant_id: c.merchant_id,
      owner_name: c.owner_name
    })));
  return `<div class="notice warning page-error">Perpanjangan dilakukan manual setelah Anda memverifikasi pembayaran di luar CRM. Sistem mencatat perpanjangan; sistem tidak memeriksa transfer bank secara otomatis.</div><section class="panel">${toolbar()}${outlets.length ? `<div class="table-scroll"><table><thead><tr><th>Outlet</th><th>Status</th><th>Paket sekarang</th><th>Masa aktif hingga</th><th>Tindakan</th></tr></thead><tbody>${outlets.map(o => `<tr><td><div class="table-name"><span class="initials">${icon('store')}</span><div><strong>${esc(o.name || 'Outlet')}</strong>${o.owner_name ? `<small>${esc(o.owner_name)}</small>` : ''}</div></div></td><td>${badge(o.status)}</td><td>${esc(planName(o.subscription_plan))}</td><td>${esc(date(o.subscription_end_date))}<span class="cell-secondary">${esc(remaining(o.days_remaining, o.status))}</span></td><td><button class="button tiny primary" data-action="renew" data-id="${esc(o.id)}">Perpanjang ${icon('arrow')}</button></td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada outlet dalam daftar', 'Pengguna perlu membuat outlet sebelum langganannya dapat diperpanjang.', 'store')}${pagination()}</section>`;
}
const planName = value => ({
  trial: 'Trial',
  'free trial': 'Trial',
  monthly: 'Bulanan',
  yearly: 'Tahunan',
  annual: 'Tahunan',
  biannual: '2 tahun',
  biennial: '2 tahun',
  free: 'Gratis'
})[String(value || '').toLowerCase()] || value || '—';

function demos() {
  if (!can('create_demo')) return '';
  const d = state.demo, result = d.result, ready = result?.status === 'ready';
  const locked = d.busy || d.submitted || Boolean(result?.email);
  const recovered = d.operationId && !d.localPart && !result && !d.needsInput;
  const catalog = state.data?.catalog;
  const items = state.data?.items || [];
  const outcome = result ? `<section class="panel demo-result" aria-live="polite"><header class="panel-header"><div><h2>${ready ? 'Akun demo siap digunakan' : 'Periksa hasil pembuatan'}</h2><p>${esc(DEMO_STATUS[result.status] || 'Status belum diketahui')}</p></div>${badge(ready ? 'active' : 'trial', {active: 'Akun demo', trial: 'Diproses'})}</header><div class="panel-body stack"><dl class="detail-grid">${datum('Email masuk', result.email || 'Belum tersedia')}${datum('Nama outlet', result.outlet_name || 'Belum tersedia')}${datum('Masa aktif hingga', date(result.subscription_end_date))}${datum('Isi katalog', `${usageCount(result.product_count)} produk · ${usageCount(result.category_count)} kategori · ${usageCount(result.photo_count)} foto`)}</dl>${ready ? `<div class="notice"><strong>PIN owner awal: 123456.</strong> Masuk dengan email dan kata sandi yang Anda tentukan, pilih Owner, lalu gunakan PIN ini. Ubah PIN melalui Pengaturan sebelum akun dibagikan.</div><p class="helper">Kata sandi tidak ditampilkan ulang. Bagikan kredensial secara pribadi kepada petugas demo.</p><div class="row wrap"><a class="button primary" href="https://www.vorakasir.com/kasir/" target="_blank" rel="noopener noreferrer">Buka kasir web ${icon('arrow')}</a><button class="button" data-action="demo-new">Buat akun lainnya</button></div>` : `<div class="notice warning">Akun belum siap digunakan. Periksa status atau lanjutkan permintaan yang sama; tidak perlu membuat akun baru.</div><button class="button" data-action="demo-status" ${d.busy ? 'disabled' : ''}>${d.busy ? 'Memeriksa…' : 'Periksa status'}</button>`}</div></section>` : '';
  const formPanel = `<section class="panel"><header class="panel-header"><div><h2>Buat akun demo</h2><p>Hanya untuk pemilik dan Admin CRM.</p></div>${icon('spark')}</header><div class="panel-body">${outcome && ready ? '<div class="notice">Akun selesai disiapkan. Gunakan tombol Buat akun lainnya untuk permintaan berikutnya.</div>' : `<form id="demo-form" class="stack"><label class="field">Nama email<div class="demo-email"><input name="local_part" id="demo-email-local" type="text" minlength="3" maxlength="48" pattern="[A-Za-z0-9][A-Za-z0-9._-]{1,46}[A-Za-z0-9]" autocapitalize="none" spellcheck="false" autocomplete="off" value="${esc(d.localPart)}" placeholder="demo.cafe" required ${locked || recovered ? 'readonly' : ''}><span>@vorakasir.com</span></div><small>Isi nama sebelum @. Alamat ini adalah identitas login; tidak membuat kotak email.</small></label><label class="field">Nama outlet (opsional)<input name="outlet_name" id="demo-outlet-name" type="text" maxlength="80" value="${esc(d.outletName)}" placeholder="Contoh: Demo Cafe VORA" autocomplete="off" ${locked || recovered ? 'readonly' : ''}><small>Jika kosong, nama outlet menjadi Demo diikuti nama email.</small></label><label class="field">Kata sandi akun<div class="demo-password"><input name="password" id="demo-password" type="password" minlength="12" maxlength="72" autocomplete="new-password" required ${d.busy || recovered ? 'disabled' : ''} placeholder="Minimal 12 karakter"><button type="button" class="button" data-action="demo-reveal" aria-controls="demo-password" aria-pressed="false" ${d.busy || recovered ? 'disabled' : ''}>Lihat</button></div><small>12-72 karakter, mengandung huruf dan angka. Kata sandi dikosongkan setelah permintaan dikirim.</small></label><div class="notice">Akun baru mendapat 6 bulan kalender sejak berhasil disiapkan, 5 kategori dan 50 produk bergambar. Data contoh dapat diedit di kasir. Akun ini tidak otomatis mendapat akses CRM.</div>${d.error ? `<div class="error" role="alert">${esc(d.error)}</div>` : ''}${d.canReset ? '<button class="button" type="button" data-action="demo-new">Gunakan nama email lain</button>' : ''}${d.operationId ? `<div class="notice warning">Permintaan ini memiliki identitas tetap. Periksa status dahulu. Jika akun sudah terbentuk, kata sandi awal tetap berlaku; mengisi ulang tidak mengganti kata sandi akun. Gunakan kata sandi awal bila perlu melanjutkan.</div><button class="button" type="button" data-action="demo-status" ${d.busy ? 'disabled' : ''}>Periksa status</button>` : ''}<button class="button primary full" type="submit" ${d.busy || recovered ? 'disabled' : ''}>${d.busy ? 'Menyiapkan akun…' : d.operationId ? 'Lanjutkan permintaan yang sama' : 'Buat akun demo 6 bulan'} ${icon('arrow')}</button></form>`}</div></section>`;
  return `<div class="demo-grid">${ready ? outcome : formPanel}<aside class="stack"><section class="panel"><header class="panel-header"><div><h2>Katalog contoh UMKM</h2><p>Siap digunakan untuk presentasi produk.</p></div></header><div class="panel-body"><div class="demo-stat"><strong>50</strong><span>produk dengan foto</span></div><ul class="demo-categories">${DEMO_CATEGORIES.map(name => `<li><span>${name}</span><strong>10 produk</strong></li>`).join('')}</ul><p class="helper demo-note">Harga dan stok adalah data contoh. Akun demo baru dipisahkan dari metrik pelanggan nyata dan email pengingat pelanggan.</p>${catalog && Number(catalog.products ?? catalog.product_count) !== 50 ? '<div class="notice warning">Katalog server belum sesuai. Hubungi pemilik sebelum membuat akun.</div>' : ''}</div></section>${ready ? '' : outcome}</aside></div><section class="panel demo-history"><header class="panel-header"><div><h2>Riwayat akun demo</h2><p>Status dan masa aktif berdasarkan hasil server. Kata sandi tidak disimpan di riwayat.</p></div></header>${items.length ? `<div class="table-scroll"><table><thead><tr><th>Email / outlet</th><th>Status</th><th>Masa aktif hingga</th><th>Produk</th><th>Tindakan</th></tr></thead><tbody>${items.map(item => `<tr><td><strong>${esc(item.email)}</strong><span class="cell-secondary">${esc(item.outlet_name || 'Outlet demo')}</span></td><td>${esc(DEMO_STATUS[item.status] || item.status)}</td><td>${esc(date(item.subscription_end_date))}</td><td>${usageCount(item.product_count)}</td><td><button class="button tiny" data-action="demo-view" data-id="${esc(item.operation_id)}" ${d.busy ? 'disabled' : ''}>Lihat hasil</button></td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada akun demo', 'Buat akun pertama melalui formulir di atas.', 'spark')}${pagination()}</section>`;
}
function applyDemoResult(result) {
  if (!result || !['pending','ready','failed'].includes(result.status)) throw new Error('Invalid demo result');
  state.demo.result = result;
  if (typeof result.email === 'string' && result.email.endsWith('@vorakasir.com')) state.demo.localPart = result.email.slice(0, -'@vorakasir.com'.length);
  if (typeof result.outlet_name === 'string') state.demo.outletName = result.outlet_name;
  if (result.status === 'ready') {
    demoStore(null);
    state.demo.error = '';
  } else if (result.error_code) {
    state.demo.error = demoError({code: result.error_code});
    state.demo.canReset = result.error_code === 'EMAIL_EXISTS';
  }
}
async function createDemo(form) {
  if (!can('create_demo') || state.demo.busy || state.demo.result?.status === 'ready') return;
  const d = state.demo, epoch = state.epoch;
  let payload;
  try {
    const input = Object.fromEntries(new FormData(form));
    payload = demoAccountPayload({...input, ...(d.submitted ? {local_part: d.localPart, outlet_name: d.outletName} : {})}, d.operationId || uuid());
    // Non-secret metadata may remain in memory; password lives only in the
    // input and this request. It is never attached to state or recovery storage.
    d.localPart = payload.local_part; d.outletName = payload.outlet_name;
    d.operationId = payload.operation_id; d.submitted = true; d.error = ''; d.busy = true;
    demoStore(d.operationId);
    form.elements.password.value = '';
    render();
    const result = await api.demo(payload);
    if (epoch !== state.epoch || d !== state.demo) return;
    applyDemoResult(result);
  } catch (error) {
    if (epoch !== state.epoch || d !== state.demo) return;
    if (denyAccess(error)) return;
    d.error = payload ? demoError(error) : error.message;
    d.canReset = error?.code === 'EMAIL_EXISTS' || error?.code === 'email_exists';
  } finally {
    payload = null;
    if (epoch === state.epoch && d === state.demo) {
      d.busy = false;
      if (d.result?.status === 'ready') {
        await loadPage();
        if (state.page === 'demos') document.querySelector('.demo-result')?.scrollIntoView?.({block: 'start', behavior: 'smooth'});
      } else if (state.page === 'demos') render();
    }
  }
}
async function checkDemo(operationId = state.demo.operationId) {
  if (!can('create_demo') || state.demo.busy || !operationId) return;
  const epoch = state.epoch, d = state.demo;
  d.operationId = operationId; d.submitted = true; d.busy = true; d.error = '';
  demoStore(operationId);
  if (state.page === 'demos') render();
  try {
    const result = await api.demo({action: 'status', operation_id: operationId});
    if (epoch !== state.epoch || d !== state.demo) return;
    applyDemoResult(result);
  } catch (error) {
    if (epoch !== state.epoch || d !== state.demo) return;
    if (denyAccess(error)) return;
    d.error = demoError(error);
    if (error?.code === 'NOT_FOUND' || error?.code === 'not_found') { d.submitted = false; d.needsInput = true; d.result = null; }
    d.canReset = error?.code === 'EMAIL_EXISTS' || error?.code === 'email_exists';
  } finally {
    if (epoch === state.epoch && d === state.demo) {
      d.busy = false;
      if (state.page === 'demos') {
        if (d.result?.status === 'ready') await loadPage(); else render();
        document.querySelector('.demo-result')?.scrollIntoView?.({block: 'start', behavior: 'smooth'});
      }
    }
  }
}
function referralBadge(referral) {
  if (!can('read_customers') || !referral) return '';
  const label = referral.current_name || 'Menunggu penanggung jawab';
  return `<span class="referral-label ${referral.current_telesales_id ? '' : 'unassigned'}">${icon('users')} ${esc(label)}</span>`;
}
function referralDetails(referral) {
  if (!can('read_customers')) return '';
  if (!referral) return '<section class="detail-section"><h3>Referral & penanggung jawab</h3><p class="muted">Akun ini tidak memiliki catatan referral.</p></section>';
  return `<section class="detail-section"><div class="row between wrap"><h3>Referral & penanggung jawab</h3>${!referral.current_telesales_id && can('manage_referrals') ? '<button class="button tiny" data-action="assign-telesales">Pilih penanggung jawab</button>' : ''}</div><dl class="detail-grid">${datum('Kode saat mendaftar', referral.code)}${datum('Telesales asal', referral.original_name)}${datum('Penanggung jawab saat ini', referral.current_name || 'Belum ditetapkan — dikelola pemilik')}${datum('Penugasan terakhir', date(referral.assigned_at, true))}${datum('Referral tercatat', date(referral.recorded_at, true))}</dl><p class="helper">Asal referral tetap tersimpan meskipun telesales berhenti. Penanggung jawab aktif tetap terikat pada pelanggan ini.</p></section>`;
}
function referrals() {
  if (!can('manage_referrals')) return '';
  const items = state.data.items || [];
  return `<div class="referral-intro"><div class="referral-intro-icon">${icon('users')}</div><div><h2>Kode pribadi untuk setiap telesales</h2><p>Pelanggan memasukkan kode saat mendaftar dan terhubung dengan telesales tersebut. Email dan kode tidak dapat diganti atau digunakan kembali oleh orang lain.</p></div></div><section class="panel"><form id="telesales-search" class="toolbar referral-toolbar"><label class="search">${icon('search')}<input name="search" aria-label="Cari telesales" placeholder="Cari nama, email, atau kode referral…" maxlength="100" value="${esc(state.search)}"></label><label class="filter-field"><span>Status telesales</span><select name="status" class="filter"><option value="all">Semua status</option><option value="active" ${state.status === 'active' ? 'selected' : ''}>Aktif</option><option value="resigned" ${state.status === 'resigned' ? 'selected' : ''}>Sudah berhenti</option></select></label><button class="button" type="submit">Terapkan</button></form>${items.length ? `<p class="table-swipe-hint">Geser tabel ke samping untuk melihat kolom lainnya.</p><div class="table-scroll" tabindex="0" role="region" aria-label="Daftar telesales dan kode referral"><table class="referral-table"><thead><tr><th>Telesales</th><th>Kode referral</th><th>Ditangani</th><th>Asal referral</th><th>Status</th><th>Kelola</th></tr></thead><tbody>${items.map(item => `<tr><td><div class="table-name"><span class="initials">${esc(initials(item.name))}</span><div><strong>${esc(item.name)}</strong><small>${esc(item.email)}</small></div></div></td><td><code class="referral-code">${esc(item.code)}</code></td><td><strong class="metric-number">${usageCount(item.assigned_count)}</strong></td><td>${usageCount(item.referral_count)}</td><td>${badge(item.active ? 'active' : 'expired', {active: 'Aktif', expired: 'Sudah berhenti'})}${item.resigned_at ? `<span class="cell-secondary">${esc(date(item.resigned_at))}</span>` : ''}</td><td>${item.active ? `<div class="referral-actions"><button class="button tiny" data-action="edit-telesales" data-id="${esc(item.id)}">Ubah nama</button><button class="button tiny danger" data-action="resign-telesales" data-id="${esc(item.id)}">Tandai berhenti</button></div>` : '<span class="muted">Riwayat disimpan</span>'}</td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada telesales yang cocok', state.search || state.status !== 'all' ? 'Ubah pencarian atau filter untuk melihat data lain.' : 'Tambahkan telesales untuk membuat kode referral pertamanya.', 'users')}${pagination()}<footer class="panel-footer">Pelanggan saat ini termasuk penugasan pengganti. Referral sejak awal menghitung akun yang mendaftar dengan kode tersebut; riwayat asal tidak berubah.</footer></section><div class="notice referral-access-note"><strong>Akses CRM diberikan terpisah.</strong> Menambah telesales di sini tidak membuat akun atau memberi akses CRM.${can('manage_members') ? ' Kelola email dan hak akses melalui menu Tim & akses.' : ' Pemilik CRM yang mengatur akses melalui Tim & akses.'}</div>`;
}
function openTelesales(existing = null) {
  if (!can('manage_referrals')) return;
  if (existing && !existing.active) return;
  setModal({type: 'telesales', existing: existing ? {...existing} : null,
    values: {name: existing?.name || '', email: existing?.email || '', code: existing?.code || ''},
    operationId: uuid(), busy: false, uncertain: false, error: '', payload: null});
}
function telesalesModal(m) {
  if (!can('manage_referrals')) return '';
  const locked = m.busy || m.uncertain;
  return modalFrame(m.existing ? 'Ubah nama telesales' : 'Tambah telesales', 'Kode referral digunakan saat pelanggan mendaftar.', `<form id="telesales-form" class="stack"><label class="field">Nama telesales<input name="name" value="${esc(m.values.name)}" maxlength="120" required autocomplete="off" ${locked ? 'readonly' : ''}></label><label class="field">Email telesales<input name="email" type="email" value="${esc(m.values.email)}" maxlength="254" required autocomplete="off" ${locked || m.existing ? 'readonly' : ''}></label><label class="field">Kode referral<input class="referral-code-input" name="code" value="${esc(m.values.code)}" minlength="4" maxlength="24" required autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Contoh: VORA-RANI" ${locked || m.existing ? 'readonly' : ''}><small>4–24 karakter: huruf, angka, atau tanda hubung. Huruf disimpan sebagai huruf besar.</small></label><div class="notice">Email dan kode tidak dapat diganti setelah disimpan. Kode tetap menjadi milik telesales ini meskipun sudah berhenti. Akses CRM tidak otomatis diberikan.</div>${m.error ? `<div class="error" role="alert">${esc(m.error)}</div>` : ''}${m.uncertain ? '<div class="notice warning">Hasil belum pasti. Formulir dikunci agar pemeriksaan mengulang permintaan yang sama tanpa duplikasi.</div>' : ''}</form>`, `<button class="button" data-action="close-modal" ${locked ? 'disabled' : ''}>Batal</button>${m.conflict ? '<button class="button primary" data-action="referral-reload">Muat ulang daftar</button>' : `<button class="button primary" form="telesales-form" type="submit" ${m.busy ? 'disabled' : ''}>${m.busy ? 'Menyimpan…' : m.uncertain ? 'Periksa & simpan' : 'Simpan telesales'}</button>`}`);
}
async function saveTelesales(form) {
  const m = state.modal;
  if (!can('manage_referrals') || m?.type !== 'telesales' || m.busy || m.conflict) return;
  if (!m.uncertain) {
    m.values = Object.fromEntries(new FormData(form));
    try { m.payload = telesalesPayload(m.values, m.operationId, m.existing); }
    catch (error) { m.error = error.message; renderModal(); return; }
  }
  await saveReferralMutation(m, () => api.saveTelesales(m.payload), 'Telesales dan kode referral tersimpan.');
}
async function saveReferralMutation(m, request, message) {
  const epoch = state.epoch;
  m.busy = true; m.error = ''; renderModal();
  try {
    const result = await request();
    if (epoch !== state.epoch || state.modal !== m) return;
    closeModal(); toast(result?.replayed ? 'Permintaan ini sudah tersimpan. Tidak ada perubahan ganda.' : message);
    void loadPage();
  } catch (error) {
    if (epoch !== state.epoch || state.modal !== m) return;
    if (denyAccess(error)) return;
    m.error = referralError(error);
    m.conflict = isRenewalConflict(error) || error?.code === 'P0002';
    m.uncertain = !m.conflict && !definiteError(error);
    if (!m.uncertain) {m.operationId = uuid(); m.payload = null;}
  } finally {
    if (epoch === state.epoch && state.modal === m) {m.busy = false; renderModal();}
  }
}

function openResignTelesales(item) {
  if (!can('manage_referrals') || !item?.active) return;
  setModal({type: 'resign-telesales', existing: {...item}, values: {confirmation: '', note: ''}, operationId: uuid(), busy: false, uncertain: false, error: '', payload: null});
}
function resignTelesalesModal(m) {
  if (!can('manage_referrals')) return '';
  const locked = m.busy || m.uncertain;
  return modalFrame('Tandai telesales berhenti', m.existing.name, `<form id="resign-telesales-form" class="stack"><div class="notice warning"><strong>Kode ${esc(m.existing.code)} akan dinonaktifkan.</strong><p>Pelanggan yang terikat akan kembali dikelola pemilik hingga diberi penanggung jawab baru. Catatan referral dan follow-up tetap tersimpan.</p><p>Akses CRM dengan peran Telesales untuk email ini juga dinonaktifkan. Kode ini tidak dapat digunakan lagi.</p></div><label class="field">Catatan (opsional)<textarea name="note" maxlength="2000" ${locked ? 'readonly' : ''}>${esc(m.values.note)}</textarea></label><label class="field">Ketik ${esc(m.existing.code)} untuk mengonfirmasi<input name="confirmation" value="${esc(m.values.confirmation)}" autocomplete="off" spellcheck="false" required ${locked ? 'readonly' : ''}></label>${m.error ? `<div class="error" role="alert">${esc(m.error)}</div>` : ''}${m.uncertain ? '<div class="notice warning">Hasil belum pasti. Periksa ulang dengan permintaan yang sama; jangan menandai ulang dari tab lain.</div>' : ''}</form>`, `<button class="button" data-action="close-modal" ${locked ? 'disabled' : ''}>Batal</button>${m.conflict ? '<button class="button primary" data-action="referral-reload">Muat ulang daftar</button>' : `<button class="button danger" form="resign-telesales-form" type="submit" ${m.busy ? 'disabled' : ''}>${m.busy ? 'Menyimpan…' : m.uncertain ? 'Periksa & simpan' : 'Konfirmasi berhenti'}</button>`}`);
}
async function resignTelesales(form) {
  const m = state.modal;
  if (!can('manage_referrals') || m?.type !== 'resign-telesales' || m.busy || m.conflict) return;
  if (!m.uncertain) {
    m.values = Object.fromEntries(new FormData(form));
    if (String(m.values.confirmation || '').trim().toUpperCase() !== m.existing.code) {m.error = 'Kode konfirmasi belum sesuai.'; renderModal(); return;}
    const note = String(m.values.note || '').trim();
    if (note.length > 2000) {m.error = 'Catatan maksimal 2.000 karakter.'; renderModal(); return;}
    m.payload = {p_operation_id: m.operationId, p_id: m.existing.id, p_expected_updated_at: m.existing.updated_at,
      p_replacement_id: null, p_note: note};
  }
  await saveReferralMutation(m, () => api.resignTelesales(m.payload), 'Telesales dinonaktifkan. Pelanggan kembali dikelola pemilik; riwayat tetap tersimpan.');
}
function openAssignTelesales() {
  const customer = state.modal?.detail?.customer;
  if (!can('manage_referrals') || !customer?.referral || customer.referral.current_telesales_id) return;
  const m = {type: 'assign-telesales', customer, operationId: uuid(), busy: false, uncertain: false, error: '', payload: null,
    values: {telesales: '', note: ''}, candidates: [], search: '', offset: 0, total: 0, candidatesLoading: false, candidatesError: '', candidateLoadId: 0};
  setModal(m); void loadTelesalesCandidates(m);
}
async function loadTelesalesCandidates(m) {
  if (!can('manage_referrals') || state.modal !== m || m.busy || m.uncertain) return;
  const epoch = state.epoch, loadId = ++m.candidateLoadId;
  m.candidatesLoading = true; m.candidatesError = ''; m.values.telesales = ''; renderModal();
  try {
    const result = await api.telesales({p_search: m.search, p_status: 'active', p_limit: 25, p_offset: m.offset});
    if (epoch !== state.epoch || state.modal !== m || loadId !== m.candidateLoadId) return;
    m.candidates = (result.items || []).filter(item => item.active); m.total = Number(result.total) || 0;
  } catch (error) {
    if (epoch !== state.epoch || state.modal !== m || loadId !== m.candidateLoadId) return;
    if (denyAccess(error)) return;
    m.candidates = []; m.candidatesError = referralError(error);
  } finally {
    if (epoch === state.epoch && state.modal === m && loadId === m.candidateLoadId) {m.candidatesLoading = false; renderModal();}
  }
}
function assignTelesalesModal(m) {
  if (!can('manage_referrals')) return '';
  const locked = m.busy || m.uncertain;
  return modalFrame('Pilih penanggung jawab', customerName(m.customer), `<p class="helper">Asal referral tetap ${esc(m.customer.referral.original_name || 'tercatat')} · ${esc(m.customer.referral.code)}. Penugasan baru hanya untuk pelanggan yang belum memiliki penanggung jawab aktif.</p><form id="telesales-candidate-search" class="referral-candidate-search"><label class="field">Cari telesales aktif<input name="search" value="${esc(m.search)}" maxlength="100" placeholder="Nama, email, atau kode…" ${locked || m.candidatesLoading ? 'readonly' : ''}></label><button type="submit" class="button" ${locked || m.candidatesLoading ? 'disabled' : ''}>Cari</button></form>${m.candidatesError ? `<div class="error">${esc(m.candidatesError)}</div>` : ''}<form id="assign-telesales-form" class="stack"><label class="field">Penanggung jawab baru<select name="telesales" required ${locked || m.candidatesLoading ? 'disabled' : ''}><option value="">${m.candidatesLoading ? 'Memuat telesales…' : 'Pilih telesales'}</option>${m.candidates.map(item => `<option value="${esc(item.id)}" ${item.id === m.values.telesales ? 'selected' : ''}>${esc(item.name)} · ${esc(item.code)}</option>`).join('')}</select></label>${!m.candidatesLoading && !m.candidatesError && !m.candidates.length ? '<div class="notice">Tidak ada telesales aktif yang cocok. Ubah pencarian atau tambahkan telesales terlebih dahulu.</div>' : ''}<div class="row between"><span class="helper">${m.total ? `${m.offset + 1}–${Math.min(m.offset + m.candidates.length, m.total)} dari ${m.total}` : '0'} telesales</span><div class="row"><button type="button" class="button tiny" data-action="telesales-candidate-previous" ${locked || m.candidatesLoading || m.offset === 0 ? 'disabled' : ''}>Sebelumnya</button><button type="button" class="button tiny" data-action="telesales-candidate-next" ${locked || m.candidatesLoading || m.offset + 25 >= m.total ? 'disabled' : ''}>Berikutnya</button></div></div><label class="field">Catatan penugasan (opsional)<textarea name="note" maxlength="2000" ${locked ? 'readonly' : ''}>${esc(m.values.note)}</textarea></label>${m.error ? `<div class="error" role="alert">${esc(m.error)}</div>` : ''}${m.uncertain ? '<div class="notice warning">Hasil belum pasti. Periksa ulang permintaan yang sama untuk menghindari penugasan ganda.</div>' : ''}</form>`, `<button class="button" data-action="close-modal" ${locked ? 'disabled' : ''}>Batal</button>${m.conflict ? '<button class="button primary" data-action="referral-reload">Muat ulang daftar</button>' : `<button class="button primary" form="assign-telesales-form" type="submit" ${m.busy || m.candidatesLoading || (!m.uncertain && !m.candidates.length) ? 'disabled' : ''}>${m.busy ? 'Menyimpan…' : m.uncertain ? 'Periksa & simpan' : 'Simpan penanggung jawab'}</button>`}`);
}
async function assignTelesales(form) {
  const m = state.modal;
  if (!can('manage_referrals') || m?.type !== 'assign-telesales' || m.busy || m.candidatesLoading || m.conflict) return;
  if (!m.uncertain) {
    m.values = Object.fromEntries(new FormData(form));
    if (!m.candidates.some(item => item.active && item.id === m.values.telesales)) {m.error = 'Pilih telesales aktif dari daftar.'; renderModal(); return;}
    const note = String(m.values.note || '').trim();
    if (note.length > 2000) {m.error = 'Catatan maksimal 2.000 karakter.'; renderModal(); return;}
    m.payload = {p_operation_id: m.operationId, p_merchant_id: m.customer.merchant_id, p_telesales_id: m.values.telesales,
      p_expected_assigned_at: m.customer.referral.assigned_at, p_note: note};
  }
  await saveReferralMutation(m, () => api.assignTelesales(m.payload), 'Penanggung jawab baru tersimpan. Asal referral tetap dipertahankan.');
}

function team() {
  const items = state.data.items || [];
  return `<div class="notice page-error">Tambahkan email tim dan tentukan perannya. Anggota baru dapat memilih <strong>Aktifkan akun tim</strong> di halaman masuk CRM, lalu memverifikasi emailnya. Pemilik tetap menjadi satu-satunya pihak yang mengelola akses.</div><section class="panel"><header class="panel-header"><div><h2>Anggota CRM</h2><p>Izin hanya berlaku untuk ruang kerja CRM.</p></div><span class="badge-count">${items.length} anggota</span></header>${items.length ? `<div class="table-scroll"><table><thead><tr><th>Anggota</th><th>Akses</th><th>Status</th><th>Akun</th><th>Kelola</th></tr></thead><tbody>${items.map(m => `<tr><td><div class="table-name"><span class="initials">${esc(initials(m.email))}</span><div><strong>${esc(m.email)}</strong><small>Ditambahkan ${esc(date(m.created_at))}</small></div></div></td><td>${esc(ROLES[m.role] || m.role)}</td><td>${badge(m.active ? 'active' : 'expired', {
    active: 'Aktif',
    expired: 'Dinonaktifkan'
  })}</td><td>${m.auth_user_id ? '<span class="muted">Terhubung</span>' : '<span class="status trial">Menunggu aktivasi</span>'}</td><td>${m.role === 'owner' ? '<span class="muted">Pemilik</span>' : `<button class="table-action" data-action="edit-member" data-id="${esc(m.id)}">Ubah akses ${icon('arrow')}</button>`}</td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada anggota tim', 'Tambahkan akses melalui tombol Tambah tim.', 'shield')}<footer class="panel-footer">Bagikan tautan masuk secara manual: crm.vorakasir.com</footer></section>`;
}
function audit() {
  const labels = {
    'followup.created': 'Follow-up dicatat',
    'renewal.created': 'Langganan diperpanjang',
    'outlet.tier_changed': 'Paket fitur outlet diubah',
    'member.created': 'Akses tim ditambahkan',
    'member.updated': 'Akses tim diubah',
    'member.bound': 'Akun tim diaktifkan',
    'demo.created': 'Akun demo dibuat',
    'demo.ready': 'Akun demo siap',
    'demo.requested': 'Akun demo diminta',
    'lite.contact_viewed': 'Kanal prospek Lite dibuka',
    'lite.confirmed': 'Izin email Lite dikonfirmasi',
    'lite.updated': 'Tindak lanjut Lite diperbarui',
    'telesales.created': 'Telesales ditambahkan',
    'telesales.updated': 'Telesales diperbarui',
    'telesales.resigned': 'Telesales dinonaktifkan',
    'referral.assigned': 'Penanggung jawab ditetapkan',
    'referral.reassigned': 'Penanggung jawab diganti'
  };
  return `<section class="panel"><header class="panel-header"><div><h2>Aktivitas tim</h2><p>Catatan waktu dan pelaku setiap perubahan.</p></div></header>${state.data.items?.length ? `<div class="table-scroll"><table><thead><tr><th>Waktu</th><th>Aktivitas</th><th>Oleh</th><th>Detail</th></tr></thead><tbody>${state.data.items.map(a => `<tr><td>${esc(date(a.created_at, true))}</td><td>${esc(labels[a.action] || a.action)}</td><td>${esc(a.actor_email || 'Sistem')}</td><td class="audit-details">${esc(auditSummary(a.details))}</td></tr>`).join('')}</tbody></table></div>` : empty('Belum ada aktivitas', 'Perubahan yang dilakukan tim akan tercatat di sini.', 'audit')}${pagination()}</section>`;
}
function auditSummary(d) {
  if (!d) return '—';
  const r = d.renewal || d.followup || d.member || d.telesales || d.after || d;
  return [r.name, r.email, r.code, r.outlet_name, r.tier ? `Paket ${r.tier === 'premium' ? 'Premium' : 'Starter'}` : null, r.previous_tier ? `Sebelumnya ${r.previous_tier === 'premium' ? 'Premium' : 'Starter'}` : null, r.version ? `Versi ${r.version}` : null, r.months ? `${r.months} bulan` : null, r.amount_idr ? money(r.amount_idr) : null, r.payment_reference, r.outcome ? OUTCOME[r.outcome] : null, r.role ? ROLES[r.role] : null, r.note].filter(Boolean).join(' · ') || JSON.stringify(d);
}
function setModal(value) {
  if (!state.modal) modalReturnFocus = document.activeElement;
  state.modal = value;
  renderModal();
}
function closeModal() {
  state.modal = null;
  modalRoot.replaceChildren();
  document.body.classList.remove('has-modal');
  modalReturnFocus?.focus?.();
  modalReturnFocus = null;
}
function modalFrame(title, subtitle, body, footer = '', drawer = false) {
  const m = state.modal;
  return `<div class="overlay ${drawer ? 'drawer-overlay' : ''}"><section class="modal ${drawer ? 'drawer' : ''}" role="dialog" aria-modal="true" aria-labelledby="modal-title" tabindex="-1"><header class="modal-header"><div><div class="eyebrow">${drawer ? 'PROFIL PENGGUNA' : 'VORA CRM'}</div><h2 id="modal-title">${esc(title)}</h2>${subtitle ? `<p>${esc(subtitle)}</p>` : ''}</div><button class="icon-button" data-action="close-modal" aria-label="Tutup" ${m?.busy ? 'disabled' : ''}>${icon('close')}</button></header><div class="modal-body">${body}</div>${footer ? `<footer class="modal-footer">${footer}</footer>` : ''}</section></div>`;
}
function renderModal() {
  const m = state.modal;
  if (!m) {
    closeModal();
    return;
  }
  document.body.classList.add('has-modal');
  if (m.type === 'lite') modalRoot.innerHTML = liteDetail(m);
  if (m.type === 'lead-detail') modalRoot.innerHTML = leadDetailModal(m);
  if (m.type === 'lead-edit') modalRoot.innerHTML = leadEditModal(m);
  if (m.type === 'detail') modalRoot.innerHTML = detailModal(m);
  if (m.type === 'renew') modalRoot.innerHTML = renewModal(m);
  if (m.type === 'tier') modalRoot.innerHTML = tierModal(m);
  if (m.type === 'followup') modalRoot.innerHTML = followupModal(m);
  if (m.type === 'member') modalRoot.innerHTML = memberModal(m);
  if (m.type === 'telesales') modalRoot.innerHTML = telesalesModal(m);
  if (m.type === 'resign-telesales') modalRoot.innerHTML = resignTelesalesModal(m);
  if (m.type === 'assign-telesales') modalRoot.innerHTML = assignTelesalesModal(m);
  if (m.type === 'receipt') modalRoot.innerHTML = receiptModal(m);
  requestAnimationFrame(() => {
    if (!modalRoot.contains(document.activeElement)) modalRoot.querySelector('[role="dialog"]')?.focus();
  });
}
async function openDetail(id) {
  if (!can('read_customers')) return;
  const m = {
    type: 'detail',
    id,
    busy: true,
    detail: null,
    error: ''
  };
  setModal(m);
  const epoch = state.epoch;
  try {
    const detail = await api.detail(id);
    if (state.modal !== m || epoch !== state.epoch) return;
    m.detail = detail;
  } catch (error) {
    if (state.modal !== m || epoch !== state.epoch) return;
    if (denyAccess(error)) return;
    m.error = humanError(error);
  } finally {
    if (state.modal === m && epoch === state.epoch) {
      m.busy = false;
      renderModal();
    }
  }
}
function datum(label, value) {
  return `<div class="datum"><dt>${esc(label)}</dt><dd>${esc(value || '—')}</dd></div>`;
}
function usageDetails(usage, compact = false) {
  if (!can('read_customers')) return '';
  if (!usage) return '<div class="notice warning">Data aktivitas belum tersedia. Nilai kosong tidak berarti pengguna belum menggunakan aplikasi.</div>';
  const metrics = [
    ['Produk tersimpan', usage.product_count],
    ['Kategori', usage.category_count],
    ['Staf selain owner', usage.staff_count],
    ['Metode bayar aktif', usage.payment_method_count],
    ['Transaksi 7 hari', usage.transactions_7d],
    ['Transaksi 30 hari', usage.transactions_30d],
    ['Hari transaksi / 7 hari', usage.active_days_7d],
    ['Hari transaksi / 30 hari', usage.active_days_30d]
  ];
  return `<div class="usage-detail ${compact ? 'compact' : ''}"><div class="row wrap">${usageBadge(usage)}</div><p class="usage-stage-help">${esc(USAGE_HELP[usage.stage] || '')}</p><dl class="usage-metrics">${metrics.map(([label,value])=>`<div><dt>${label}</dt><dd>${usageCount(value)}</dd></div>`).join('')}</dl><div class="usage-last"><div><span>Total transaksi</span><strong>${usageCount(usage.transactions_total)}</strong></div><div><span>Transaksi terakhir</span><strong>${latestSale(usage)}</strong></div></div></div>`;
}
function detailModal(m) {
  if (!can('read_customers')) return '';
  if (!m.detail) return modalFrame('Detail pengguna', '', m.error ? `<div class="error">${esc(m.error)}</div><button class="button" data-action="retry-detail">Coba lagi</button>` : loading(), ' ', true);
  const c = m.detail.customer,
    url = whatsapp(c.phone);
  return modalFrame(customerName(c), c.email || '', `<div class="row wrap">${badge(c.status)}<span class="small muted">${esc(remaining(c.days_remaining, c.status))}</span><span class="spacer"></span>${url ? `<a class="button tiny" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${icon('chat')} WhatsApp</a>` : ''}</div><dl class="detail-grid">${datum('Nomor HP', c.phone)}${datum('Terdaftar', date(c.created_at, true))}${datum('Login akun terakhir', date(c.last_sign_in_at, true))}${datum('ID pengguna', c.merchant_id)}${datum('Email diverifikasi', date(c.email_confirmed_at, true))}${datum('Trial dimulai', date(c.first_confirmed_at, true))}${datum('Trial awal berakhir', date(c.trial_end_date, true))}${datum('Masa aktif hingga', date(customerExpiry(c), true))}${datum('Jumlah outlet', `${c.outlet_count || c.outlets?.length || 0} outlet`)}</dl>${referralDetails(c.referral)}<section class="detail-section"><h3>Penggunaan seluruh outlet</h3>${usageDetails(c.usage)}<p class="helper usage-login-note">Login akun terakhir menunjukkan autentikasi akun, bukan waktu terakhir kasir digunakan.</p>${usageWindowNote(m.detail.usage_meta)}</section><section class="detail-section"><div class="row between"><h3>Outlet & langganan</h3></div>${c.outlets?.length ? c.outlets.map(o => `<article class="outlet-card"><div class="row"><div><strong>${esc(o.name || 'Outlet')}</strong><p>${esc(planName(o.subscription_plan))} · ${esc(remaining(o.days_remaining, o.status))}</p></div>${canManageTier(state.session)?`<button class="button tiny" data-action="outlet-tier" data-id="${esc(o.id)}">Paket fitur</button>`:''}${can('renew') ? `<button class="button tiny primary" data-action="renew" data-id="${esc(o.id)}">Perpanjang</button>` : ''}</div><p>Aktif hingga ${esc(date(o.subscription_end_date, true))}</p>${o.address ? `<p>${esc(o.address)}</p>` : ''}${o.type ? `<p>${esc(o.type)}</p>` : ''}${o.email ? `<p>Email outlet: ${esc(o.email)}</p>` : ''}${o.phone ? `<p>Kontak outlet: ${esc(o.phone)}</p>` : ''}${usageDetails(o.usage, true)}</article>`).join('') : empty('Belum ada outlet', 'Pengguna belum menyelesaikan pembuatan outlet.', 'store')}</section><section class="detail-section"><div class="row between"><h3>Catatan follow-up</h3>${can('followup') ? '<button class="button tiny" data-action="followup">+ Catat follow-up</button>' : ''}</div>${m.detail.followups?.length ? `<div class="timeline">${m.detail.followups.map(f => `<div class="timeline-item">${badge(f.outcome, OUTCOME)}<p>${esc(f.note)}</p><small>${esc(date(f.created_at, true))} · ${esc(f.actor_email || 'Tim CRM')}</small>${f.next_followup_at ? `<p class="muted">Berikutnya: ${esc(date(f.next_followup_at, true))}</p>` : ''}</div>`).join('')}</div>` : empty('Belum ada percakapan tercatat', 'Catat hasil komunikasi agar tindak lanjut tetap terarah.', 'chat')}${m.detail.followups_total > 100 ? '<p class="helper">Menampilkan 100 catatan terbaru.</p>' : ''}</section><section class="detail-section"><h3>Riwayat perpanjangan</h3>${m.detail.renewals?.length ? `<div class="timeline">${m.detail.renewals.map(r => `<div class="timeline-item"><strong>${esc(r.outlet_name || 'Outlet')} · ${esc(r.months)} bulan</strong><p>${esc(money(r.amount_idr))} · ${esc(r.payment_reference)}</p><small>Aktif hingga ${esc(date(r.new_subscription_end_date))}<br>${esc(date(r.created_at, true))} · ${esc(r.actor_email || 'Tim CRM')}</small></div>`).join('')}</div>` : empty('Belum ada perpanjangan', 'Perpanjangan manual yang dicatat di CRM akan tampil di sini.', 'clock')}${m.detail.renewals_total > 50 ? '<p class="helper">Menampilkan 50 perpanjangan terbaru.</p>' : ''}</section>`, can('followup') ? '<button class="button primary" data-action="followup">Catat follow-up</button>' : '<button class="button" data-action="close-modal">Tutup</button>', true);
}
function findOutlet(id) {
  let customers = state.data?.items || [];
  if (state.modal?.detail?.customer) customers = [state.modal.detail.customer, ...customers];
  return customers.flatMap(c => (c.outlets || []).map(o => ({
    ...o,
    merchant_id: c.merchant_id,
    owner_name: c.owner_name
  }))).find(o => o.id === id);
}
async function openTier(id) {
  if(!canManageTier(state.session))return;
  const outlet=findOutlet(id)|| (state.modal?.type==='tier'&&state.modal.outlet.id===id?state.modal.outlet:null);
  if(!outlet)return toast('Muat ulang daftar outlet terlebih dahulu.');
  const m={type:'tier',outlet:{...outlet},busy:true,entitlement:null,values:null,error:'',operationId:uuid()};
  setModal(m);const epoch=state.epoch;
  try {const value=validateEntitlement(await api.entitlement(id),id);if(state.modal!==m||epoch!==state.epoch)return;m.entitlement=value;m.values={tier:value.tier,note:''};}
  catch(error){if(state.modal!==m||epoch!==state.epoch)return;if(denyAccess(error))return;m.error=tierError(error);}
  finally{if(state.modal===m&&epoch===state.epoch){m.busy=false;renderModal();}}
}
function tierModal(m){
  const action=(m.saved||m.entitlement?.pilot_enabled===false)?'<button class="button primary" data-action="close-modal">Selesai</button>':m.conflict||!m.entitlement?`<button class="button" data-action="tier-reload" ${m.busy?'disabled':''}>Muat ulang status</button>`:m.uncertain?`<button class="button primary" data-action="tier-retry" ${m.busy?'disabled':''}>${m.busy?'Memeriksa…':'Periksa kembali'}</button>`:`<button class="button" data-action="close-modal" ${m.busy?'disabled':''}>Batal</button><button class="button primary" type="submit" form="tier-form" ${m.busy?'disabled':''}>${m.busy?'Menyimpan…':'Simpan paket fitur'}</button>`;
  return modalFrame('Paket fitur outlet',m.outlet.name,tierBody(m),action);
}
async function saveTier(form){
  const m=state.modal;if(!m||m.type!=='tier'||m.busy||m.conflict||m.saved||!canManageTier(state.session))return;
  const epoch=state.epoch;
  try{if(!m.payload){m.values=Object.fromEntries(new FormData(form));m.payload=tierPayload({...m.values,outlet:m.outlet.id},m.entitlement,m.operationId);}}
  catch(error){m.error=tierError(error);renderModal();return;}
  m.busy=true;m.error='';renderModal();
  try{const result=await api.setTier(m.payload);if(state.modal!==m||epoch!==state.epoch)return;const entitlement=validateEntitlement(result?.entitlement,m.outlet.id);if(entitlement.tier!==m.payload.p_tier||entitlement.version!==m.payload.p_expected_version+1||typeof result.replayed!=='boolean')throw new TypeError('Konfirmasi paket fitur belum cocok. Periksa kembali permintaan yang sama.');m.entitlement=entitlement;m.saved=true;m.uncertain=false;toast('Paket fitur outlet diperbarui. Masa aktif tidak berubah.');}
  catch(error){if(state.modal!==m||epoch!==state.epoch)return;if(denyAccess(error))return;m.conflict=error?.code==='PT409';m.uncertain=!m.conflict;m.error=tierError(error);}
  finally{if(state.modal===m&&epoch===state.epoch){m.busy=false;renderModal();}}
}
async function openRenew(id) {
  if (!can('renew')) return;
  const outlet = findOutlet(id) || (state.modal?.type === 'renew' && state.modal.outlet.id === id ? state.modal.outlet : null);
  if (!outlet) return toast('Muat ulang daftar outlet terlebih dahulu.');
  const m = {
    type: 'renew',
    outlet: {
      ...outlet
    },
    phase: 'form',
    values: {
      months: 1,
      amount: PLANS[1],
      reference: '',
      note: '',
      tier: ''
    },
    withTier: canManageTier(state.session),
    entitlement: null,
    operationId: uuid(),
    busy: false,
    error: '',
    uncertain: false,
    serverNow: state.modal?.detail?.server_now || state.data?.server_now || state.session.server_now
  };
  m.busy = m.withTier;
  setModal(m);
  if (!m.withTier) return;
  const epoch = state.epoch;
  try {
    const value = validateEntitlement(await api.entitlement(id), id);
    if (state.modal !== m || state.epoch !== epoch) return;
    if (!can('renew') || !canManageTier(state.session)) { closeModal(); return; }
    m.entitlement = value;
    m.values.tier = value.tier;
  } catch (error) {
    if (state.modal !== m || state.epoch !== epoch) return;
    if (denyAccess(error)) return;
    m.error = tierError(error);
  } finally {
    if (state.modal === m && state.epoch === epoch) { m.busy = false; renderModal(); }
  }
}
function renewModal(m) {
  const o = m.outlet;
  const packageLabel = tier => tier === 'premium' ? 'Premium' : 'Starter';
  if (m.withTier && !m.entitlement) return modalFrame('Tambah / perpanjang langganan', o.name,
    m.busy ? '<p role="status">Memuat paket fitur outlet…</p>' : `<div class="error" role="alert">${esc(m.error || 'Status paket belum tersedia. Muat ulang sebelum melanjutkan.')}</div>`,
    `<button class="button" data-action="close-modal">Batal</button>${m.busy ? '' : '<button class="button primary" data-action="renew-status-retry">Muat ulang status</button>'}`);
  const packageSummary = m.withTier ? datum('Paket fitur', packageLabel(m.payload?.p_tier || m.values.tier)) : datum('Paket fitur', 'Tetap seperti saat ini');
  if (m.phase === 'confirm') return modalFrame('Konfirmasi langganan', o.name, `<div class="stack"><div class="preview-card"><strong>${esc(o.name)}</strong><p class="helper">${m.withTier ? `${esc(packageLabel(m.payload.p_tier))} · ` : ''}${esc(m.payload.p_months)} bulan · ${esc(money(m.payload.p_amount_idr))}</p><div class="dates"><div><small>Aktif sebelumnya</small><strong>${esc(date(o.subscription_end_date))}</strong></div>${icon('arrow')}<div><small>Perkiraan aktif hingga</small><strong>${esc(date(renewalPreview(o, m.payload.p_months, m.serverNow)))}</strong></div></div></div><div class="notice">Tanggal akhir dihitung ulang oleh server dari masa aktif saat ini atau waktu perpanjangan, mana yang lebih akhir. Tanggal pasti akan tampil pada bukti langganan.</div><dl class="detail-grid">${packageSummary}${datum('Durasi', `${m.payload.p_months} bulan`)}${datum('Referensi pembayaran', m.payload.p_payment_reference)}${datum('Catatan', m.payload.p_note)}</dl><div class="notice warning">Pastikan pembayaran ${esc(money(m.payload.p_amount_idr))} sudah Anda terima. ${m.withTier ? `Paket ${esc(packageLabel(m.payload.p_tier))} dan masa aktif akan disimpan bersama untuk outlet ini.` : 'Tindakan ini menambah masa aktif outlet; paket fitur tetap.'}</div>${m.error ? `<div class="error" role="alert">${esc(m.error)}</div>` : ''}${m.uncertain ? '<div class="notice warning">Hasil transaksi belum dapat dipastikan. Klik Periksa & lanjutkan untuk mengirim ulang transaksi yang sama tanpa menambah langganan kedua. Jangan membuat transaksi baru.</div>' : ''}</div>`, `${!m.uncertain && !m.conflict ? `<button class="button" data-action="renew-back" ${m.busy ? 'disabled' : ''}>Kembali</button>` : ''}${m.conflict ? '<button class="button primary" data-action="renew-reload">Muat ulang outlet</button>' : `<button class="button primary" data-action="save-renewal" ${m.busy ? 'disabled' : ''}>${m.busy ? 'Memproses…' : m.uncertain ? 'Periksa & lanjutkan' : 'Konfirmasi langganan'}</button>`}`);
  return modalFrame('Tambah / perpanjang langganan', o.name, `<form id="renew-form" class="stack"><div class="preview-card"><strong>${esc(o.name)}</strong><p class="helper">${esc(planName(o.subscription_plan))} · Aktif hingga ${esc(date(o.subscription_end_date))}</p></div>${m.withTier ? `<label class="field">Paket fitur<select name="tier" id="renew-tier" required><option value="starter" ${m.values.tier === 'starter' ? 'selected' : ''}>Starter — fitur dasar</option><option value="premium" ${m.values.tier === 'premium' ? 'selected' : ''}>Premium — harga spesial & komisi staf</option></select><small>Pilih paket terpisah dari durasi. Pembayaran dicatat sesuai nominal yang Anda terima.</small></label>` : '<div class="notice">Paket fitur tetap seperti saat ini. Perubahan Starter / Premium memerlukan pemilik atau admin CRM.</div>'}<div class="form-row"><label class="field">Durasi<select name="months" id="renew-months">${[1, 12, 24].map(month => `<option value="${month}" ${Number(m.values.months) === month ? 'selected' : ''}>${month === 1 ? '1 bulan' : month === 12 ? '1 tahun' : '2 tahun'}</option>`).join('')}</select></label><label class="field">Pembayaran diterima (Rp)<input name="amount" id="renew-amount" type="number" min="1" max="999999999999" step="1" value="${esc(m.values.amount)}" required></label></div><label class="field">Referensi pembayaran<input name="reference" maxlength="160" value="${esc(m.values.reference)}" required placeholder="Contoh: TRF-081026-001"><small>Nomor transaksi atau referensi internal untuk penelusuran.</small></label><label class="field">Catatan (opsional)<textarea name="note" maxlength="2000" placeholder="Detail pembayaran atau informasi tambahan">${esc(m.values.note)}</textarea></label><label class="check-line"><input type="checkbox" name="verified" required><span>Saya sudah memeriksa paket, durasi, dan menerima pembayaran untuk outlet ini.</span></label><div class="error" role="alert">${esc(m.error)}</div></form>`, `<button class="button" data-action="close-modal">Batal</button><button class="button primary" type="submit" form="renew-form">Tinjau langganan ${icon('arrow')}</button>`);
}
function prepareRenewal(form) {
  const m = state.modal;
  if (!m || m.type !== 'renew' || m.phase !== 'form' || m.busy || m.uncertain || m.conflict || !can('renew')) return;
  try {
    m.values = Object.fromEntries(new FormData(form));
    if (m.values.verified !== 'on') throw new Error('Periksa paket dan pembayaran, lalu centang konfirmasi.');
    const values = {...m.values, outlet: m.outlet.id};
    m.payload = Object.freeze(m.withTier ? renewalTierPayload(values, m.entitlement, m.operationId, state.session, m.outlet) : {
      ...renewalPayload(values, m.operationId), p_expected_end_date: m.outlet.subscription_end_date || null, p_expected_plan: m.outlet.subscription_plan || null
    });
    m.phase = 'confirm'; m.error = '';
  } catch (error) { m.error = error.message || 'Periksa data langganan.'; }
  renderModal();
}
async function saveRenewal() {
  const m = state.modal;
  if (!m || m.type !== 'renew' || m.busy || !m.payload || m.conflict || !can('renew') || (m.withTier && !canManageTier(state.session))) return;
  const epoch = state.epoch;
  m.busy = true;
  m.error = '';
  renderModal();
  try {
    const result = m.withTier ? await api.renewWithTier(m.payload) : await api.renew(m.payload);
    if (epoch !== state.epoch || state.modal !== m) return;
    if (!can('renew') || (m.withTier && !canManageTier(state.session))) { closeModal(); return; }
    if (!result?.renewal) throw new TypeError('Respons server belum dapat dipastikan.');
    if (m.withTier) validateTierRenewalResult(result, m.payload);
    setModal({
      type: 'receipt',
      renewal: result.renewal,
      replayed: result.replayed,
      tier: m.withTier ? result.tier : null
    });
    void loadPage();
  } catch (error) {
    if (epoch !== state.epoch || state.modal !== m) return;
    if (denyAccess(error)) return;
    m.error = humanError(error);
    m.conflict = isRenewalConflict(error);
    m.uncertain = !m.conflict && !definiteError(error);
    m.busy = false;
    renderModal();
  } finally {
    if (epoch === state.epoch && state.modal === m) {
      m.busy = false;
      renderModal();
    }
  }
}
function definiteError(error) {
  return Boolean(error?.code) && !String(error.code).startsWith('PGRST00') && !String(error.code).startsWith('5') && !/fetch|network|abort/i.test(error.message || '');
}
function receiptModal(m) {
  const r = m.renewal;
  return modalFrame('Perpanjangan berhasil', '', `<div class="receipt"><div class="receipt-icon">${icon('check')}</div><h2>Bisnis siap berlanjut.</h2><p>${m.replayed ? 'Transaksi ini sudah tercatat sebelumnya. Tidak ada perpanjangan tambahan.' : 'Langganan outlet berhasil diperpanjang dan tersimpan.'}</p><div class="receipt-details"><div class="row"><span class="muted">Outlet</span><strong>${esc(r.outlet_name || 'Outlet')}</strong></div>${m.tier ? `<div class="row"><span class="muted">Paket fitur</span><strong>${m.tier === 'premium' ? 'Premium' : 'Starter'}</strong></div>` : ''}<div class="row"><span class="muted">Durasi</span><strong>${esc(r.months)} bulan</strong></div><div class="row"><span class="muted">Pembayaran</span><strong>${esc(money(r.amount_idr))}</strong></div><div class="row"><span class="muted">Aktif hingga</span><strong>${esc(date(r.new_subscription_end_date, true))}</strong></div><div class="row"><span class="muted">Referensi</span><strong class="word-break">${esc(r.payment_reference)}</strong></div><div class="row"><span class="muted">Dicatat oleh</span><strong class="word-break">${esc(r.actor_email || 'Tim CRM')}</strong></div></div></div>`, `${can('read_customers') ? `<button class="button" data-action="receipt-detail" data-id="${esc(r.merchant_id)}">Lihat riwayat</button>` : ''}<button class="button primary" data-action="close-modal">Selesai</button>`);
}
function openFollowup() {
  const c = state.modal?.detail?.customer;
  if (!c || !can('followup')) return;
  setModal({
    type: 'followup',
    customer: c,
    operationId: uuid(),
    busy: false,
    error: '',
    values: {
      outcome: 'contacted',
      note: '',
      next: ''
    }
  });
}
function followupModal(m) {
  return modalFrame('Catat follow-up', customerName(m.customer), `<form id="followup-form" class="stack"><label class="field">Hasil komunikasi<select name="outcome" ${m.uncertain || m.busy ? 'disabled' : ''}>${Object.entries(OUTCOME).map(([key, label]) => `<option value="${key}" ${key === m.values.outcome ? 'selected' : ''}>${label}</option>`).join('')}</select></label><label class="field">Catatan<textarea name="note" maxlength="3000" required placeholder="Kebutuhan pengguna, kendala, atau hasil pembicaraan…" ${m.uncertain || m.busy ? 'readonly' : ''}>${esc(m.values.note)}</textarea></label><label class="field">Jadwal follow-up berikutnya (opsional)<input name="next" type="datetime-local" value="${esc(m.values.next)}" ${m.uncertain || m.busy ? 'readonly' : ''}><small>Waktu mengikuti zona waktu perangkat Anda. Jadwal ditampilkan di CRM; tidak mengirim pesan otomatis.</small></label><div class="error" role="alert">${esc(m.error)}</div>${m.uncertain ? '<div class="notice warning">Hasil penyimpanan belum pasti. Coba kembali untuk memeriksa catatan yang sama tanpa menggandakannya.</div>' : ''}</form>`, `<button class="button" data-action="close-modal" ${m.busy ? 'disabled' : ''}>Batal</button><button class="button primary" type="submit" form="followup-form" ${m.busy ? 'disabled' : ''}>${m.busy ? 'Menyimpan…' : m.uncertain ? 'Periksa & simpan' : 'Simpan catatan'}</button>`);
}
async function saveFollowup(form) {
  const m = state.modal;
  if (!m || m.busy) return;
  if (!m.uncertain) {
    const values = Object.fromEntries(new FormData(form));
    m.values = values;
    if (!values.note?.trim()) {
      m.error = 'Catatan wajib diisi.';
      renderModal();
      return;
    }
    m.payload = {
      p_operation_id: m.operationId,
      p_merchant_id: m.customer.merchant_id,
      p_outcome: values.outcome,
      p_note: values.note.trim(),
      p_next_followup_at: values.next ? new Date(values.next).toISOString() : null
    };
  }
  const epoch = state.epoch;
  m.busy = true;
  m.error = '';
  renderModal();
  try {
    await api.followup(m.payload);
    if (epoch !== state.epoch || state.modal !== m) return;
    toast('Follow-up berhasil dicatat.');
    void openDetail(m.customer.merchant_id);
    void loadPage();
  } catch (error) {
    if (epoch !== state.epoch || state.modal !== m) return;
    if (denyAccess(error)) return;
    m.error = humanError(error);
    m.uncertain = !definiteError(error);
    if (!m.uncertain) m.operationId = uuid();
  } finally {
    if (epoch === state.epoch && state.modal === m) {
      m.busy = false;
      renderModal();
    }
  }
}
function memberModal(m) {
  const v = m.member || {
    email: '',
    role: 'viewer',
    active: true
  };
  return modalFrame(m.editing ? 'Ubah akses anggota' : 'Tambahkan anggota tim', 'Berikan akses sesuai tanggung jawabnya.', `<form id="member-form" class="stack"><label class="field">Email anggota<input name="email" type="email" value="${esc(v.email)}" required ${m.editing ? 'readonly' : ''} autocomplete="off" placeholder="nama@contoh.com"></label><label class="field">Peran<select name="role" id="member-role">${Object.entries(ROLE_HELP).map(([key]) => `<option value="${key}" ${v.role === key ? 'selected' : ''}>${esc(ROLES[key])}</option>`).join('')}</select><span class="role-description" id="role-description">${esc(ROLE_HELP[v.role])}</span></label>${m.editing ? `<label class="check-line"><input name="active" type="checkbox" ${v.active ? 'checked' : ''}><span>Akses CRM aktif untuk anggota ini.</span></label>` : ''}<div class="notice">Anggota yang sudah punya akun VORA dapat langsung masuk. Anggota baru perlu mengaktifkan akun dan memverifikasi email melalui halaman masuk CRM.</div><div class="error" role="alert">${esc(m.error)}</div></form>`, `<button class="button" data-action="close-modal" ${m.busy ? 'disabled' : ''}>Batal</button><button class="button primary" type="submit" form="member-form" ${m.busy ? 'disabled' : ''}>${m.busy ? 'Menyimpan…' : 'Simpan akses'}</button>`);
}
async function saveMember(form) {
  const m = state.modal;
  if (!m || m.busy) return;
  const values = Object.fromEntries(new FormData(form)),
    epoch = state.epoch;
  m.member = {
    email: values.email,
    role: values.role,
    active: m.editing ? values.active === 'on' : true
  };
  m.busy = true;
  m.error = '';
  renderModal();
  try {
    await api.saveMember({
      p_email: values.email.trim(),
      p_role: values.role,
      p_active: m.member.active
    });
    if (epoch !== state.epoch || state.modal !== m) return;
    closeModal();
    toast('Akses anggota berhasil disimpan.');
    void loadPage();
  } catch (error) {
    if (epoch !== state.epoch || state.modal !== m) return;
    if (denyAccess(error)) return;
    m.error = humanError(error);
  } finally {
    if (epoch === state.epoch && state.modal === m) {
      m.busy = false;
      renderModal();
    }
  }
}
async function handleAuth(form, type) {
  if (state.authBusy) return;
  const values = Object.fromEntries(new FormData(form));
  state.authEmail = (values.email || state.authEmail).trim();
  state.authError = '';
  if (type === 'signup' && values.password !== values.confirm) {
    state.authError = 'Kata sandi dan konfirmasi belum sama.';
    renderAuth();
    return;
  }
  state.authBusy = true;
  renderAuth();
  const thisAuth = auth,
    epoch = authEpoch;
  try {
    let result;
    if (type === 'login') result = await thisAuth.client.auth.signInWithPassword({
      email: state.authEmail,
      password: values.password
    });
    if (type === 'signup') result = await thisAuth.client.auth.signUp({
      email: state.authEmail,
      password: values.password
    });
    if (type === 'verify') result = await thisAuth.client.auth.verifyOtp({
      email: state.authEmail,
      token: values.token,
      type: 'email'
    });
    if (epoch !== authEpoch) return;
    if (result.error) throw result.error;
    if (result.data?.session) {
      state.authBusy = false;
      await authorize(result.data.session);
    } else if (type === 'signup') {
      state.authMode = 'verify';
      state.authBusy = false;
      renderAuth();
    } else throw new Error('Sesi belum tersedia. Silakan masuk kembali.');
  } catch (error) {
    if (epoch !== authEpoch) return;
    state.authError = humanError(error);
    state.authBusy = false;
    renderAuth();
  }
}
function navigate(page, usage = 'all') {
  if (!allowedPages(state.session?.permissions || {}).includes(page)) return;
  state.page = page;
  state.menu = false;
  state.data = null;
  state.search = '';
  state.status = 'all';
  state.usage = USAGE_STAGES[usage] ? usage : 'all';
  state.leadFilters={stage:'all',list:'all',outcome:'all',owner:''};
  state.liteFilters={stage:'all',channel:'all',owner:''};
  state.litePending=null;
  state.sort = 'recent';
  state.offset = 0;
  state.error = '';
  void loadPage();
}
async function action(button) {
  const a = button.dataset.action;
  if (a === 'logout') return signOut();
  if (a === 'auth-mode') {
    state.authMode = button.dataset.mode;
    state.authError = '';
    state.authMessage = '';
    renderAuth();
    return;
  }
  if (a === 'recheck-access') {
    button.disabled = true;
    const thisAuth = auth, epoch = authEpoch;
    try {
      const {data} = await thisAuth.client.auth.getSession();
      if (epoch !== authEpoch || thisAuth !== auth) return;
      if (data.session) await authorize(data.session);else renderAuth();
    } catch (error) {
      if (epoch !== authEpoch || thisAuth !== auth) return;
      state.authError = humanError(error);
      renderDenied();
    } finally {
      if (epoch === authEpoch && thisAuth === auth) button.disabled = false;
    }
    return;
  }
  if (!state.session) return;
  if (a === 'demo-reveal' && can('create_demo')) {
    const input = document.querySelector('#demo-password');
    if (input && !state.demo.busy) {
      const visible = input.type === 'password';
      input.type = visible ? 'text' : 'password';
      button.textContent = visible ? 'Sembunyikan' : 'Lihat';
      button.setAttribute('aria-pressed', String(visible));
    }
    return;
  }
  if (a === 'demo-status') return checkDemo();
  if (a === 'demo-view' && can('create_demo') && !state.demo.busy) {
    const item = state.data?.items?.find(item => item.operation_id === button.dataset.id);
    if (!item) return;
    state.demo = freshDemo();
    return checkDemo(item.operation_id);
  }
  if (a === 'demo-new' && can('create_demo') && !state.demo.busy && (state.demo.result?.status === 'ready' || state.demo.canReset)) {
    demoStore(null); state.demo = freshDemo(); render();
    document.querySelector('#demo-email-local')?.focus();
    return;
  }
  if (a === 'nav') return navigate(button.dataset.page);
  if (a === 'lite-directory' && can('read_leads')) return navigate('lite');
  if (a?.startsWith('lite-') && can('read_leads') && state.page === 'lite') {
    if (a === 'lite-pending') return refreshLitePending();
    if (a === 'lite-view') return openLite(button.dataset.id);
    if (a === 'lite-contact') return contactLite(button);
    if (a === 'lite-filter') return filterLite({stage:button.dataset.stage,owner:button.classList?.contains('lite-metric') ? state.liteFilters.owner : ''});
  }
  if (a === 'usage-filter' && can('read_customers')) return navigate('users', button.dataset.usage);
  if (a === 'menu') {
    state.menu = true;
    render();
    return;
  }
  if (a === 'menu-close') {
    state.menu = false;
    render();
    return;
  }
  if(a==='add-lead'&&can('read_leads'))return openLeadEdit();
  if(a==='lead-detail'&&can('read_leads'))return openLead(button.dataset.id);
  if(a==='edit-lead'&&can('read_leads')&&state.modal?.type==='lead-detail'&&!state.modal.busy&&!state.modal.uncertain&&!state.modal.claimId)return openLeadEdit(state.modal.detail.lead,state.modal.detail.permissions);
  if(a==='claim-lead')return claimLead();
  if(a==='lead-reload'&&state.modal&&!state.modal.busy){const id=state.modal.id||state.modal.lead?.id;if(id)return openLead(id);closeModal();return loadPage();}
  if(a==='lead-quick-filter'&&can('read_leads')){state.search='';state.leadFilters={stage:'all',list:'all',outcome:'all',owner:''};if(button.dataset.stage)state.leadFilters.stage=button.dataset.stage;if(button.dataset.list)state.leadFilters.list=button.dataset.list;state.offset=0;return loadPage();}
  if (a === 'refresh') { state.liteSummary = undefined; return loadPage(); }
  if (a === 'previous' || a === 'next') {
    state.offset = Math.max(0, state.offset + (a === 'next' ? 25 : -25));
    return loadPage();
  }
  if (a === 'detail' || a === 'receipt-detail') return openDetail(button.dataset.id);
  if (a === 'retry-detail') return openDetail(state.modal.id);
  if (a === 'close-modal') {
    if (state.modal?.busy) return;
    if (state.modal?.uncertain) return toast('Periksa hasil penyimpanan dengan tombol coba kembali sebelum menutup.');
    closeModal();
    return;
  }
  if (a === 'outlet-tier') return openTier(button.dataset.id);
  if (a === 'tier-reload') return openTier(state.modal.outlet.id);
  if (a === 'tier-retry') return saveTier();
  if (a === 'renew') return openRenew(button.dataset.id);
  if (a === 'renew-status-retry' && state.modal?.type === 'renew' && !state.modal.busy && !state.modal.uncertain) return openRenew(state.modal.outlet.id);
  if (a === 'followup') return openFollowup();
  if (a === 'save-renewal') return saveRenewal();
  if (a === 'renew-back') {
    if (state.modal?.type !== 'renew' || state.modal.busy || state.modal.uncertain || state.modal.conflict) return;
    state.modal.phase = 'form';
    state.modal.error = '';
    state.modal.operationId = uuid();
    state.modal.payload = null;
    renderModal();
    return;
  }
  if (a === 'renew-reload') {
    closeModal();
    return loadPage();
  }
  if (a === 'referral-reload' && can('manage_referrals') && state.modal?.conflict && !state.modal.busy) {closeModal(); return loadPage();}
  if (a === 'resign-telesales' && can('manage_referrals')) {
    const item = state.data?.items?.find(item => item.id === button.dataset.id);
    if (item?.active) return openResignTelesales(item);
    return;
  }
  if (a === 'assign-telesales') return openAssignTelesales();
  if (['telesales-candidate-next', 'telesales-candidate-previous'].includes(a)) {
    const m = state.modal;
    if (!can('manage_referrals') || m?.type !== 'assign-telesales' || m.busy || m.uncertain || m.candidatesLoading) return;
    m.offset = Math.max(0, m.offset + (a === 'telesales-candidate-next' ? 25 : -25));
    return loadTelesalesCandidates(m);
  }
  if (a === 'add-telesales' && can('manage_referrals')) return openTelesales();
  if (a === 'edit-telesales' && can('manage_referrals')) {
    const item = state.data?.items?.find(item => item.id === button.dataset.id);
    if (item?.active) return openTelesales(item);
    return;
  }
  if (a === 'add-member') {
    if (can('manage_members')) setModal({
      type: 'member',
      member: null,
      editing: false,
      busy: false,
      error: ''
    });
    return;
  }
  if (a === 'edit-member') {
    const member = state.data?.items?.find(m => m.id === button.dataset.id);
    if (can('manage_members') && member && member.role !== 'owner') setModal({
      type: 'member',
      member: {
        ...member
      },
      editing: true,
      busy: false,
      error: ''
    });
  }
}
function onClick(event) {
  const button = event.target.closest('[data-action]');
  if (button && !button.disabled) void action(button);
}
app.addEventListener('click', onClick);
modalRoot.addEventListener('click', onClick);
document.addEventListener('submit', event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  if (form.id === 'login-form') return void handleAuth(form, 'login');
  if (form.id === 'signup-form') return void handleAuth(form, 'signup');
  if (form.id === 'verify-form') return void handleAuth(form, 'verify');
  if (form.id === 'demo-form') return void createDemo(form);
  if (form.id === 'lite-filter') return void filterLite(Object.fromEntries(new FormData(form)));
  if (form.id === 'lite-confirm') return void confirmLite(form);
  if (form.id === 'lite-edit') return void saveLite(form);
  if(form.id==='lead-edit-form')return void saveLead(form);
  if(form.id==='lead-call-form')return void saveCall(form);
  if(form.id==='lead-search-form') {const v=Object.fromEntries(new FormData(form));state.search=String(v.search||'').trim();state.leadFilters={stage:v.stage||'all',list:v.list||'all',outcome:v.outcome||'all',owner:v.owner||''};state.offset=0;return void loadPage();}
  if (form.id === 'search-form') {
    const values = Object.fromEntries(new FormData(form));
    state.search = values.search.trim();
    state.status = values.status;
    state.usage = values.usage || 'all';
    state.sort = values.sort || 'recent';
    state.offset = 0;
    return void loadPage();
  }
  if (form.id === 'renew-form') {
    return prepareRenewal(form);
  }
  if (form.id === 'tier-form') return void saveTier(form);
  if (form.id === 'followup-form') return void saveFollowup(form);
  if (form.id === 'member-form') return void saveMember(form);
  if (form.id === 'telesales-form') return void saveTelesales(form);
  if (form.id === 'resign-telesales-form') return void resignTelesales(form);
  if (form.id === 'assign-telesales-form') return void assignTelesales(form);
  if (form.id === 'telesales-candidate-search') {
    const m = state.modal;
    if (!can('manage_referrals') || m?.type !== 'assign-telesales' || m.busy || m.uncertain || m.candidatesLoading) return;
    m.search = String(new FormData(form).get('search') || '').trim(); m.offset = 0;
    return void loadTelesalesCandidates(m);
  }
  if (form.id === 'telesales-search') {
    const values = Object.fromEntries(new FormData(form));
    state.search = String(values.search || '').trim(); state.status = values.status || 'all'; state.offset = 0;
    return void loadPage();
  }
});
document.addEventListener('input', event => {
  if (can('manage_referrals') && state.modal?.type === 'assign-telesales' && !state.modal.busy && !state.modal.uncertain && event.target.name === 'note') state.modal.values.note = event.target.value;
  if (!can('create_demo') || state.demo.busy || state.demo.submitted) return;
  if (event.target.id === 'demo-email-local') state.demo.localPart = event.target.value;
  if (event.target.id === 'demo-outlet-name') state.demo.outletName = event.target.value;
});
document.addEventListener('change', event => {
  if(event.target.id==='lead-call-outcome') {const notice=document.querySelector('#lead-outcome-note');if(notice)notice.textContent=event.target.value==='do_not_contact'?'Nomor akan masuk blacklist dan tidak boleh dihubungi kembali.':event.target.value==='not_interested'?'Nomor tidak masuk antrean penawaran lagi sampai owner atau admin membukanya kembali.':'';}

  if (['status-filter', 'usage-filter', 'usage-sort'].includes(event.target.id)) {
    const form = event.target.form;
    state.search = form.elements.search.value.trim();
    state.status = form.elements.status.value;
    state.usage = form.elements.usage?.value || 'all';
    state.sort = form.elements.sort?.value || 'recent';
    state.offset = 0;
    void loadPage();
  }
  if (event.target.id === 'renew-months') {
    document.querySelector('#renew-amount').value = PLANS[event.target.value];
  }
  if (event.target.id === 'member-role') {
    document.querySelector('#role-description').textContent = ROLE_HELP[event.target.value] || '';
  }
});
document.addEventListener('keydown', event => {
  if (!state.modal) return;
  if (event.key === 'Escape' && !state.modal.busy && !state.modal.uncertain) {
    event.preventDefault();
    closeModal();
    return;
  }
  if (event.key !== 'Tab') return;
  const focusable = [...modalRoot.querySelectorAll('button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]')].filter(el => el.getClientRects().length);
  if (!focusable.length) {
    event.preventDefault();
    return;
  }
  const first = focusable[0],
    last = focusable.at(-1);
  if (event.shiftKey && (document.activeElement === first || !focusable.includes(document.activeElement))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (document.activeElement === last || !focusable.includes(document.activeElement))) {
    event.preventDefault();
    first.focus();
  }
});
window.addEventListener('pageshow', event => {
  if (event.persisted && state.session) void loadPage();
});
bootAuth();
