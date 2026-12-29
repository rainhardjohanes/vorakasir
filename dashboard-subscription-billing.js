import { escape as h, icon, rupiah } from '/dashboard-icons.js';
import { outletDisplayName } from '/dashboard-data.js';
import { renewalContactUrl, subscriptionSummary } from '/dashboard-subscription.js?v=billing2';

const tiers = new Map([['starter', 'Starter'], ['premium', 'Premium']]);
const terms = new Map([[12, 'Tahunan'], [1, 'Bulanan']]);
const labels = new Map([
  ['created', 'Menunggu pembayaran'], ['pending', 'Menunggu pembayaran'],
  ['review', 'Sedang diperiksa'], ['paid', 'Lunas'], ['failed', 'Gagal'], ['expired', 'Kedaluwarsa'],
]);
const pending = order => ['created', 'pending'].includes(order?.status);
const blocking = order => pending(order) || order?.status === 'review';
const owns = (userId, outlet) => !!userId && !!outlet?.id && outlet.merchant_id === userId && outlet.is_deleted === false;
const money = amount => 'Rp' + rupiah(amount);
const validId = id => typeof id === 'string' && /^VORA-[a-f0-9]{32}$/.test(id);
const validPlan = plan => tiers.has(plan?.tier) && terms.has(plan.months) &&
  Number.isSafeInteger(plan.amount_idr) && plan.amount_idr > 0;
const samePlan = (a, b) => a.tier === b.tier && a.amount_idr === b.amount_idr && a.months === b.months;
const eligible = (catalog, order) => catalog.checkout_enabled && !catalog.blocked_reason &&
  catalog.plans.some(plan => plan.available && samePlan(plan, order));
const isTrial = catalog => /^(?:free )?trial$/i.test(String(catalog.subscription_plan || '').trim());
const verify = condition => { if (!condition) throw new Error('invalid'); };
const date = (value, withTime = false) => {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Belum tersedia';
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric', month: 'short', year: 'numeric',
    ...(withTime ? {hour: '2-digit', minute: '2-digit', timeZoneName: 'short'} : {}),
  }).format(new Date(value));
};

// Only navigate to an unmodified hosted Snap URL issued for this environment.
// Never put a Snap token into markup, local storage, logs, or a user-facing error.
export function snapUrl(value, environment) {
  const origin = environment === 'production' ? 'https://app.midtrans.com' :
    environment === 'sandbox' ? 'https://app.sandbox.midtrans.com' : null;
  if (!origin || typeof value !== 'string' || !value.startsWith(origin + '/')) return null;
  const path = value.slice(origin.length);
  return /^\/snap\/v[1-9]\d?\/(?:redirection|vtweb)\/[A-Za-z0-9_-]{12,128}$/.test(path) ? value : null;
}

function billingMessage(error) {
  const messages = new Map([
    ['unauthorized', 'Sesi sudah berakhir. Masuk kembali dengan akun pemilik outlet.'],
    ['forbidden', 'Tagihan tidak tersedia untuk akun ini. Pastikan Anda masuk sebagai pemilik outlet yang benar.'],
    ['not_found', 'Tagihan tidak ditemukan untuk akun ini. Periksa riwayat pembayaran di outlet yang benar.'],
    ['conflict', 'Pilihan paket berubah. Periksa kembali tagihan dan paket yang tersedia.'],
    ['pending', 'Masih ada tagihan terbuka. Muat ulang untuk memeriksa statusnya.'],
    ['disabled', 'Pembayaran online belum tersedia untuk outlet ini. Hubungi admin VORA untuk bantuan.'],
    ['invalid', 'Rincian tagihan belum dapat dipastikan. Periksa kembali sebelum melanjutkan pembayaran.'],
  ]);
  return messages.get(error?.message) || 'Status pembayaran belum dapat diperiksa. Jika sudah membayar, jangan bayar ulang.';
}

async function invoke(client, signal, action, fields) {
  signal?.throwIfAborted();
  const timeout = action === 'create' ? 30000 : action === 'status' ? 25000 : 15000;
  const {data, error} = await client.functions.invoke('midtrans-billing', {body: {action, ...fields}, signal, timeout});
  signal?.throwIfAborted();
  if (error) {
    let code;
    try { code = (await error.context.json()).error; } catch {}
    throw new Error(code || (error.context?.status === 401 ? 'unauthorized' : 'unavailable'));
  }
  if (data?.error) throw new Error(data.error);
  verify(data && typeof data === 'object');
  return data;
}

function checkOrder(order, outletId, orderId) {
  verify(validPlan(order) && labels.has(order.status) && validId(order.order_id) &&
    order.outlet_id === outletId && (!orderId || order.order_id === orderId));
  return order;
}

export async function resolveBillingReturn(client, userId, outlets, orderId, signal) {
  try {
    verify(validId(orderId) && outlets.some(outlet => owns(userId, outlet)));
    const order = await invoke(client, signal, 'status', {order_id: orderId});
    const outlet = outlets.find(o => owns(userId, o) && o.id === order.outlet_id);
    verify(outlet);
    return {order: checkOrder(order, outlet.id, orderId)};
  } catch (error) {
    return {error: billingMessage(error), retryId: validId(orderId) ? orderId : null};
  }
}

function validateCatalog(catalog, outletId) {
  verify((!catalog.outlet_id || catalog.outlet_id === outletId) && typeof catalog.checkout_enabled === 'boolean' &&
    Array.isArray(catalog.plans) && catalog.plans.every(p => validPlan(p) && typeof p.available === 'boolean') &&
    new Set(catalog.plans.map(p => p.tier + '-' + p.months)).size === catalog.plans.length);
  if (catalog.checkout_enabled) verify(['production', 'sandbox'].includes(catalog.environment) && catalog.plans.some(p => p.months === 12));
  for (const plan of catalog.plans) {
    if (!catalog.checkout_enabled || !plan.available) continue;
    verify(typeof plan.prorated === 'boolean' && typeof plan.estimated_expires_at === 'string' &&
      Number.isFinite(Date.parse(plan.estimated_expires_at)));
    if (plan.prorated) {
      verify(plan.tier === 'premium' && catalog.current_tier === 'starter' && !isTrial(catalog) &&
        catalog.plans.some(p => p.tier === 'starter' && p.months === plan.months) &&
        Number.isSafeInteger(plan.prorated_seconds) && plan.prorated_seconds >= 0);
    }
  }
  if (catalog.pending_order) checkOrder(catalog.pending_order, outletId);
  return catalog;
}

const statusTag = order => `<span class="billing-tag billing-${order.status}">${labels.get(order.status)}</span>`;
const planTitle = plan => `VORA ${tiers.get(plan.tier)}`;
const trialNote = 'Starter tidak mencakup komisi staf atau fitur khusus Premium.';

function conversion(plan, catalog) {
  const starter = catalog.plans.find(p => p.tier === 'starter' && p.months === plan.months);
  const wholeDays = Math.floor(plan.prorated_seconds / 86400);
  const extra = wholeDays ? `sekitar ${rupiah(wholeDays)} hari` : 'kurang dari satu hari';
  const earlier = Date.parse(plan.estimated_expires_at) < Date.parse(catalog.expires_at);
  return `Anda mendapat ${plan.months} bulan Premium sejak pembayaran. Sisa waktu Starter dikalikan ${money(starter.amount_idr)} / ${money(plan.amount_idr)}, setara tambahan ${extra}. Perhitungan memakai harga ${terms.get(plan.months).toLowerCase()} yang Anda pilih, meski periode sebelumnya berbeda.${earlier ? ' Masa aktif Premium akan berakhir lebih awal dari masa aktif Starter saat ini.' : ''}`;
}

function termSelector(catalog, months, busy) {
  const available = [...terms].filter(([term]) => catalog.plans.some(p => p.months === term));
  if (available.length < 2) return '';
  return `<div class="billing-choice">
    <div><h2>Pilih periode langganan</h2><p>Harga berlaku untuk satu outlet.</p></div>
    <div class="billing-terms" role="group" aria-label="Periode langganan">
      ${available.map(([term, title]) => `<button type="button" data-billing-months="${term}" aria-pressed="${term === months}" ${busy ? 'disabled' : ''}>${title}</button>`).join('')}
    </div>
  </div>`;
}

function planCard(plan, summary, catalog, disabled) {
  const renew = !summary.trial && summary.state === 'active' && plan.tier === catalog.current_tier;
  const details = plan.tier === 'premium' ? 'Termasuk fitur Starter, komisi staf dan penjualan multi satuan.' :
    'Untuk penjualan harian, pengelolaan produk dan laporan outlet.';
  return `<article class="billing-plan">
    <h3>${icon(plan.tier === 'premium' ? 'spark' : 'store')} ${planTitle(plan)}</h3>
    <div class="billing-price"><strong>${money(plan.amount_idr)}</strong> <span>/ ${plan.months} bulan</span></div>
    <p>${details}</p>
    ${plan.available ? `<div class="billing-estimate">Perkiraan akhir masa aktif <strong>${date(plan.estimated_expires_at)}</strong></div>` : ''}
    ${plan.available && plan.prorated ? `<small>${conversion(plan, catalog)}</small>` : ''}
    ${plan.tier === 'starter' && summary.trial ? `<small>${trialNote}</small>` : ''}
    ${plan.available ? `<button type="button" class="btn btn-primary" data-billing-plan="${plan.tier}" ${disabled ? 'disabled' : ''}>
      ${renew ? 'Perpanjang' : plan.prorated ? 'Beralih ke' : 'Pilih'} ${tiers.get(plan.tier)} · ${plan.months} bulan ${icon('arrow')}</button>` :
      '<small>Paket ini belum tersedia. Periksa langganan aktif agar masa berlangganan tidak tumpang tindih.</small>'}
  </article>`;
}

function orderPanel(order, catalog, busy) {
  const canContinue = pending(order) && eligible(catalog, order) && snapUrl(order.redirect_url, catalog.environment);
  const instructions = order.status === 'review' ? 'Admin sedang memeriksa pembayaran ini. Jangan membuat pembayaran baru.' :
    'Jika sudah membayar, periksa status tagihan ini tanpa membayar ulang.';
  return `<section class="billing-open" aria-label="Tagihan terbuka">
    <div>${statusTag(order)}
      <h3>${planTitle(order)} · ${order.months} bulan · ${money(order.amount_idr)}</h3>
      <p>${instructions}</p><small>${order.order_id}</small>
    </div>
    <div class="billing-actions">
      ${canContinue ? `<button class="btn btn-primary" type="button" data-billing-resume ${busy ? 'disabled' : ''}>Lanjutkan pembayaran ${icon('arrow')}</button>` : ''}
      <button type="button" class="btn btn-secondary" data-billing-check ${busy ? 'disabled' : ''}>${icon('clock')} ${busy ? 'Memeriksa…' : 'Periksa status'}</button>
    </div>
  </section>`;
}

function history(orders, failed) {
  if (failed) return '<p role="alert">Riwayat belum dapat dimuat. Muat ulang sebelum memulai pembayaran baru.</p>';
  if (!orders.length) return '<p>Belum ada tagihan melalui Midtrans untuk outlet ini.</p>';
  return `<ul class="billing-orders">${orders.map(order => `<li>
    <div><strong>${planTitle(order)} · ${order.months} bulan</strong><small>${order.order_id}</small></div>
    <span>${date(order.paid_at || order.created_at, true)}</span>
    <strong>${money(order.amount_idr)}</strong>${statusTag(order)}
  </li>`).join('')}</ul>`;
}

export function renderBilling(outlet, model) {
  const {catalog, order, busy, error, message, historyFailed, orders, months = 12} = model;
  const help = `<a class="btn btn-secondary" href="${h(renewalContactUrl(outlet))}" target="_blank" rel="noopener noreferrer">${icon('help')} Hubungi admin</a>`;
  const reload = `<button type="button" class="btn btn-secondary" data-billing-reload ${busy ? 'disabled' : ''}>Muat ulang</button>`;
  const alert = error ? `<div class="billing-alert" role="alert"><span>${h(error)}</span>${reload}</div>` : '';
  if (model.retryId) return `<div class="billing">${alert}<p>Outlet pada tagihan belum dapat dipastikan. Muat ulang untuk memeriksa tagihan yang sama. Jangan bayar ulang.</p></div>`;
  if (!catalog) return `<div class="billing">${alert}<div>${help}</div></div>`;
  const summary = subscriptionSummary({subscription_plan: isTrial(catalog) ? 'Free Trial' : catalog.subscription_plan, subscription_end_date: catalog.expires_at});
  const tier = summary.trial ? 'Uji coba' : tiers.get(catalog.current_tier) || 'VORA';
  const expiration = summary.state === 'unknown' ? 'Masa aktif belum tersedia' :
    `${summary.state === 'active' ? 'Aktif sampai' : 'Berakhir pada'} ${date(catalog.expires_at, true)}`;
  const locked = !!(busy || historyFailed || error);
  const paused = catalog.blocked_reason === 'google_play_active' ?
    'Langganan Google Play masih berlaku. Periksa langganan di Google Play agar tidak terjadi pembayaran ganda.' :
    catalog.blocked_reason === 'review' ? 'Ada pembayaran yang sedang diperiksa. Tunggu konfirmasi sebelum membayar lagi.' :
    !catalog.checkout_enabled || catalog.blocked_reason ? 'Pembayaran online belum tersedia. Hubungi admin untuk bantuan langganan.' : '';
  return `<div class="billing">
    <section class="billing-current">
      <div><small>OUTLET</small><h2>${h(outletDisplayName(outlet))}</h2></div>
      <div><small>PAKET SAAT INI</small><h3>${tier}</h3><p>${expiration}</p></div>
      ${help}
    </section>
    ${catalog.environment === 'sandbox' ? '<div class="billing-alert" role="note">Mode uji Midtrans. Jangan gunakan dana asli.</div>' : ''}
    ${alert}
    ${message ? `<div class="billing-result" role="status">${icon('info')} ${h(message)}</div>` : ''}
    ${order ? orderPanel(order, catalog, busy) : ''}
    ${paused ? `<div class="billing-alert">${paused}</div>` :
      !order ? `${termSelector(catalog, months, busy)}<section class="billing-options" aria-label="Pilih paket langganan">
        ${catalog.plans.filter(plan => plan.months === months).map(plan => planCard(plan, summary, catalog, locked)).join('')}
        <p>${icon('lock')} Bayar sekali melalui Midtrans tanpa perpanjangan otomatis. Paket outlet diperbarui setelah pembayaran terverifikasi.</p>
      </section>` : ''}
    <section class="billing-history">
      <div class="billing-header"><h2>Riwayat pembayaran Midtrans</h2>${!error ? reload : ''}</div>
      ${history(orders, historyFailed)}
    </section>
  </div>`;
}

function confirmation(outlet, plan, catalog) {
  const warning = plan.tier === 'starter' && isTrial(catalog) ?
    `<div class="billing-alert">${trialNote}</div>` : '';
  const validity = plan.prorated ? conversion(plan, catalog) :
    'Jika paket masih aktif, seluruh sisa masa aktif tetap berlaku.';
  return {
    title: 'Konfirmasi langganan',
    description: 'Periksa outlet tujuan dan nominal pembayaran.',
    content: `<dl class="billing-summary">
      <div><dt>Outlet</dt><dd>${h(outletDisplayName(outlet))}</dd></div>
      <div><dt>Paket</dt><dd>${planTitle(plan)}</dd></div>
      <div><dt>Durasi</dt><dd>${plan.months} bulan</dd></div>
      <div><dt>Perkiraan akhir masa aktif</dt><dd>${date(plan.estimated_expires_at, true)}</dd></div>
      <div><dt>Total pembayaran</dt><dd>${money(plan.amount_idr)}</dd></div>
    </dl>${warning}<p>${validity}</p><p>Bayar sekali melalui Midtrans tanpa perpanjangan otomatis. Estimasi berlaku jika dibayar sekarang.</p>`,
    footer: `<button type="button" class="btn btn-secondary" data-close-modal>Batal</button>
      <button type="button" class="btn btn-primary" data-billing-confirm>Bayar ${money(plan.amount_idr)} ${icon('arrow')}</button>`,
  };
}

// Orders and entitlements are read exclusively from authenticated, owner-scoped services.
// Every async continuation is tied to the original user, outlet, route and abort signal.
export function mountBilling(root, api, returned = null, browser = window) {
  const {user, outlet, signal, client} = api;
  verify(owns(user?.id, outlet));
  let disposed = false, timer, attempts = 0, intent;
  const model = {catalog: null, months: 12, orders: [], order: null, busy: false, error: returned?.error || '', message: '',
    retryId: returned?.error && validId(returned.retryId) ? returned.retryId : null};
  const alive = () => !disposed && root.isConnected && api.isCurrent() && !signal.aborted;
  const draw = () => { if (alive()) root.innerHTML = renderBilling(outlet, model); };
  const call = (action, fields) => invoke(client, signal, action, fields);
  const delays = [5000, 10000, 20000, 30000, 60000];

  function poll() {
    browser.clearTimeout(timer);
    if (!alive() || !pending(model.order) || attempts >= delays.length || browser.document.hidden) return;
    timer = browser.setTimeout(() => {
      if (alive() && !browser.document.hidden) { attempts++; void check(); }
    }, delays[attempts]);
  }

  async function run(work, {quiet = false} = {}) {
    if (!alive() || model.busy) return;
    browser.clearTimeout(timer);
    model.busy = true;
    if (!quiet && model.catalog) draw();
    try { await work(); }
    catch (error) { if (alive()) model.error = billingMessage(error); }
    finally {
      if (alive()) {
        model.busy = false;
        draw();
        poll();
      }
    }
  }

  async function paid(order) {
    intent = null;
    const until = order.expires_at ? ` Masa aktif sampai ${date(order.expires_at)}.` : '';
    api.toast(`Pembayaran ${planTitle(order)} terverifikasi.${until}`);
    // Force a new owner/outlet snapshot. Never grant, extend, or write a tier here.
    await api.refreshSession({userId: user.id, outletId: outlet.id, signal});
  }

  async function load(result) {
    // A failed status lookup does not tell us which of the owner's outlets is being paid.
    if (model.retryId) return;
    attempts = 0;
    model.error = result?.error || '';
    model.message = '';
    if (result?.order) {
      const verified = checkOrder(result.order, outlet.id);
      if (verified.status === 'paid') return paid(verified);
      if (!blocking(verified)) model.message = `Tagihan ${verified.order_id} berstatus ${labels.get(verified.status).toLowerCase()}.`;
    }
    const [catalog, history] = await Promise.allSettled([
      call('catalog', {outlet_id: outlet.id}), call('list', {outlet_id: outlet.id}),
    ]);
    if (!alive()) return;
    if (catalog.status === 'rejected') throw catalog.reason;
    const data = validateCatalog(catalog.value, outlet.id);
    const orders = history.value?.orders;
    model.historyFailed = !Array.isArray(orders);
    if (!model.historyFailed) orders.forEach(order => checkOrder(order, outlet.id));
    model.catalog = data;
    model.orders = model.historyFailed ? [] : orders;
    model.order = [data.pending_order, ...model.orders, result?.order].find(blocking) || null;
    if (model.order) intent = null;
  }

  async function next(order, redirect) {
    if (order.status === 'paid') return paid(order);
    if (!blocking(order)) return load({order});
    model.order = order;
    model.error = '';
    model.message = '';
    if (redirect && pending(order) && eligible(model.catalog, order)) {
      const url = snapUrl(order.redirect_url, model.catalog.environment);
      if (url) browser.location.assign(url);
      else model.error = 'Tautan pembayaran belum tersedia. Periksa status tagihan tanpa membuat pembayaran baru.';
    }
  }

  function check(manual = false, resume = false) {
    return run(async () => {
      const current = model.order;
      verify(blocking(current));
      const value = await call('status', {order_id: current.order_id});
      if (!alive()) return;
      const order = checkOrder(value, outlet.id, current.order_id);
      verify(samePlan(order, current));
      if (manual) attempts = 0;
      await next(order, resume);
    }, {quiet: !manual});
  }

  function choose(tier) {
    const plan = model.catalog?.plans.find(p => p.tier === tier && p.months === model.months && p.available);
    if (!plan || !eligible(model.catalog, plan) || model.historyFailed || model.error || model.order) return;
    const dialog = api.modal(confirmation(outlet, plan, model.catalog));
    dialog.querySelector('[data-billing-confirm]').addEventListener('click', () => {
      if (!alive() || !dialog.isConnected || model.busy || model.order || model.error || plan.months !== model.months) return;
      api.closeModal();
      void run(async () => {
        // Reuse a request identifier after an ambiguous transport failure.
        if (!intent || !samePlan(intent, plan)) intent = {...plan, requestId: browser.crypto.randomUUID()};
        const value = await call('create', {
          outlet_id: outlet.id, tier: plan.tier, request_id: intent.requestId,
          expected_months: plan.months, expected_amount_idr: plan.amount_idr,
        });
        if (!alive()) return;
        const order = checkOrder(value, outlet.id);
        verify(samePlan(order, plan));
        intent = null;
        await next(order, true);
      });
    }, {once: true, signal});
  }

  function click(event) {
    if (!alive() || model.busy) return;
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    if (button.dataset.billingMonths) {
      const months = Number(button.dataset.billingMonths);
      if (model.order || model.months === months || !model.catalog?.plans.some(p => p.months === months)) return;
      model.months = months;
      draw();
      root.querySelector?.(`[data-billing-months="${months}"]`)?.focus({preventScroll: true});
    }
    else if (button.dataset.billingPlan) choose(button.dataset.billingPlan);
    else if (button.hasAttribute('data-billing-reload')) {
      if (model.retryId) browser.location.replace('?vora_billing=' + model.retryId);
      else void run(() => load());
    }
    else if (button.hasAttribute('data-billing-check')) void check(true);
    else if (button.hasAttribute('data-billing-resume')) void check(true, true);
  }
  function restored(event) {
    if (event.persisted) void run(() => load());
  }
  root.addEventListener('click', click);
  browser.addEventListener('pageshow', restored);
  browser.document.addEventListener('visibilitychange', poll);
  void run(() => load(returned));
  return () => {
    disposed = true;
    browser.clearTimeout(timer);
    root.removeEventListener('click', click);
    browser.removeEventListener('pageshow', restored);
    browser.document.removeEventListener('visibilitychange', poll);
  };
}
