import { escape } from '/dashboard-icons.js';

const platformIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const priceModes = [['normal', 'Harga normal'], ['markup', 'Markup (%)'], ['fixed', 'Harga tetap']];
const money = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });
const rupiah = value => 'Rp ' + money.format(value);
const maxPrice = 1_000_000_000_000;
const maxMarkup = 10_000;

export function validateOnlineOrderPlatforms(platforms) {
  if (!Array.isArray(platforms) || platforms.length > 50) throw new Error('Daftar platform ojek online tidak valid (maksimal 50 platform).');
  const ids = new Set();
  const names = new Set();
  return platforms.map(platform => {
    const name = typeof platform?.name === 'string' ? platform.name.trim() : '';
    const key = name.toLowerCase();
    if (!platform || typeof platform.id !== 'string' || !platformIdPattern.test(platform.id) || ids.has(platform.id)) {
      throw new Error('ID platform ojek online tidak valid.');
    }
    if (!name || [...name].length > 40 || /[\u0000-\u001f\u007f]/u.test(name)) throw new Error('Isi nama platform dengan 1–40 karakter.');
    if (names.has(key)) throw new Error('Nama platform tersebut sudah ada di outlet ini.');
    ids.add(platform.id);
    names.add(key);
    return { id: platform.id, name };
  });
}

export function validateOnlineOrderPrices(prices) {
  if (!prices || typeof prices !== 'object' || Array.isArray(prices) || Object.keys(prices).length > 50) {
    throw new Error('Aturan harga ojek online tidak valid.');
  }
  return Object.fromEntries(Object.entries(prices).sort(([left], [right]) => left.localeCompare(right)).map(([id, rule]) => {
    const value = rule?.amount;
    const valid = Number.isFinite(value) && value >= 0 && (
      rule.mode === 'fixed' && Number.isInteger(value) && value <= maxPrice ||
      rule.mode === 'markup' && value <= maxMarkup && /^\d+(?:\.\d{1,2})?$/.test(String(value))
    );
    if (!platformIdPattern.test(id) || !valid) throw new Error('Harga tetap harus berupa Rupiah bulat dan markup harus 0–10.000% dengan maksimal dua desimal.');
    return [id, { mode: rule.mode, amount: value }];
  }));
}

export function sameOnlineOrderPrices(left, right) {
  return JSON.stringify(validateOnlineOrderPrices(left)) === JSON.stringify(validateOnlineOrderPrices(right));
}

export function onlineOrderUnitPrice(base, rule) {
  if (rule?.mode === 'fixed') return rule.amount;
  if (!Number.isFinite(base) || base < 0 || base > maxPrice) return null;
  if (!rule || rule.mode === 'normal') return base;
  const [coefficient, exponent = '0'] = String(base).split('e');
  const [whole, fraction = ''] = coefficient.split('.');
  const power = Number(exponent) - fraction.length;
  const basisPoints = Math.round(rule.amount * 100);
  const numerator = BigInt(whole + fraction) * BigInt(10_000 + basisPoints) * 10n ** BigInt(Math.max(0, power));
  const denominator = 10_000n * 10n ** BigInt(Math.max(0, -power));
  const price = Number((numerator + denominator / 2n) / denominator);
  return Number.isSafeInteger(price) && price <= maxPrice ? price : null;
}

function parseAmount(mode, raw) {
  const value = raw.trim();
  if (mode === 'fixed') {
    if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(value)) throw new Error('Harga tetap harus berupa Rupiah bulat.');
    const amount = Number(value.replaceAll('.', ''));
    if (amount <= maxPrice) return amount;
    throw new Error('Harga tetap maksimal Rp1.000.000.000.000.');
  }
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(value)) throw new Error('Markup harus berupa persentase dengan maksimal dua desimal.');
  const amount = Number(value.replace(',', '.'));
  if (amount <= maxMarkup) return amount;
  throw new Error('Markup maksimal 10.000%.');
}

function renderPriceRow(platform, rule) {
  const mode = rule?.mode || 'normal';
  const amount = rule?.mode === 'markup' ? String(rule.amount).replace('.', ',') : rule ? money.format(rule.amount) : '';
  return `<div class="ops-online-rule" data-online-rule="${escape(platform.id)}">
    <strong data-online-platform-label>${escape(platform.name)}</strong>
    <select class="input" data-online-mode aria-label="Aturan harga ${escape(platform.name)}">
      ${priceModes.map(([value, label]) => `<option value="${value}" ${value === mode ? 'selected' : ''}>${label}</option>`).join('')}
    </select>
    <label class="ops-online-value">
      <span aria-hidden="true" data-online-unit></span>
      <input class="input" data-online-amount aria-label="Nilai harga ${escape(platform.name)}" value="${escape(amount)}" type="text" maxlength="24">
    </label>
    <output data-online-price aria-live="polite" aria-label="Harga di kasir ${escape(platform.name)}"></output>
  </div>`;
}

function managerMarkup(standalone = false) {
  return `<div class="ops-online-manager" ${standalone ? '' : 'id="ops-online-manager" hidden'} data-online-manager>
      <div class="ops-online-manager-head"><strong>Platform ojek online outlet ini</strong><button type="button" class="btn btn-secondary" data-online-add>Tambah platform</button></div>
      <div data-online-platform-list></div>
      <div class="ops-online-edit" data-online-edit hidden>
        <label class="field ops-field"><span>Nama platform</span><input class="input" data-online-name maxlength="40" placeholder="Contoh: Pesan Antar Lokal" autocomplete="off"></label>
        <div class="ops-online-edit-actions">
          <button type="button" class="btn btn-secondary" data-online-cancel>Batal</button>
          <button type="button" class="btn btn-primary" data-online-save>Simpan platform</button>
        </div>
      </div>
      <p class="ops-inline-error" data-online-platform-error role="alert" hidden></p>
      <p class="ops-footnote" data-online-platform-status role="status" hidden></p>
    </div>`;
}

export function renderOnlineOrderPricing(catalog, product, { managePlatforms = true } = {}) {
  if (!catalog) return '';
  return `<section class="ops-online-prices" aria-label="Harga ojek online" data-online-prices>
    <header class="ops-online-header">
      <div><h3>Harga ojek online</h3><p>Atur harga jual produk untuk tiap platform.</p></div>
      ${managePlatforms ? '<button type="button" class="btn btn-secondary" data-online-manage aria-expanded="false" aria-controls="ops-online-manager">Kelola platform</button>' : ''}
    </header>
    ${managePlatforms ? managerMarkup() : ''}
    <div class="ops-online-rules">
      <div class="ops-online-rule ops-online-labels" data-online-labels aria-hidden="true" ${catalog.platforms.length ? '' : 'hidden'}><span>Platform</span><span>Aturan harga</span><span>Nilai</span><span>Harga di kasir</span></div>
      <div data-online-rules>${catalog.platforms.map(platform => renderPriceRow(platform, product.online_order_prices?.[platform.id])).join('')}</div>
      <p class="ops-online-empty" data-online-empty ${catalog.platforms.length ? 'hidden' : ''}>Tambahkan platform untuk mulai mengatur harga ojek online.</p>
      <p class="ops-online-note">Produk tanpa aturan pada platform yang dipilih memakai harga normal.</p>
    </div>
  </section>`;
}

export function mountOnlineOrderPricing(panel, catalog, { signal, active, saveCatalog, onCatalog }) {
  const section = panel.querySelector('[data-online-prices]');
  if (!section || !catalog) return null;
  const find = selector => section.querySelector(selector);
  const rules = find('[data-online-rules]');
  const price = panel.querySelector('[name="price"]');
  const listening = { signal };
  const rows = () => Array.from(rules.querySelectorAll('[data-online-rule]'));
  const basePrice = () => price.value === '' ? NaN : Number(price.value);

  function rowRule(row) {
    const mode = row.querySelector('[data-online-mode]').value;
    if (mode === 'normal') return { mode };
    const amount = row.querySelector('[data-online-amount]');
    return { mode, amount: parseAmount(mode, amount.value) };
  }

  function updateRow(row, showError = false) {
    const mode = row.querySelector('[data-online-mode]').value;
    const amount = row.querySelector('[data-online-amount]');
    const unit = row.querySelector('[data-online-unit]');
    const preview = row.querySelector('[data-online-price]');
    row.dataset.mode = mode;
    amount.disabled = mode === 'normal';
    amount.inputMode = mode === 'markup' ? 'decimal' : 'numeric';
    amount.placeholder = mode === 'normal' ? '—' : '0';
    unit.textContent = mode === 'markup' ? '%' : mode === 'fixed' ? 'Rp' : '';
    amount.setCustomValidity('');
    try {
      const rule = rowRule(row);
      const calculated = onlineOrderUnitPrice(basePrice(), rule);
      if (calculated === null && mode === 'markup' && Number.isFinite(basePrice())) {
        throw new Error('Harga setelah markup melebihi batas Rupiah.');
      }
      preview.textContent = calculated === null ? '—' : rupiah(calculated);
      return rule;
    } catch (error) {
      preview.textContent = '—';
      amount.setCustomValidity(error.message);
      if (showError) amount.reportValidity();
      return null;
    }
  }

  function updateCatalog(next) {
    const existing = new Map(rows().map(row => [row.dataset.onlineRule, row]));
    for (const platform of next.platforms) {
      const row = existing.get(platform.id);
      if (row) {
        row.querySelector('[data-online-platform-label]').textContent = platform.name;
        row.querySelector('[data-online-mode]').setAttribute('aria-label', 'Aturan harga ' + platform.name);
        row.querySelector('[data-online-amount]').setAttribute('aria-label', 'Nilai harga ' + platform.name);
        row.querySelector('[data-online-price]').setAttribute('aria-label', 'Harga di kasir ' + platform.name);
      } else {
        rules.insertAdjacentHTML('beforeend', renderPriceRow(platform));
        updateRow(rules.lastElementChild);
      }
    }
    find('[data-online-labels]').hidden = next.platforms.length === 0;
    find('[data-online-empty]').hidden = next.platforms.length > 0;
    onCatalog(next);
  }

  price.addEventListener('input', () => rows().forEach(row => updateRow(row)), listening);
  rules.addEventListener('input', event => {
    if (event.target.matches('[data-online-amount]')) updateRow(event.target.closest('[data-online-rule]'));
  }, listening);
  rules.addEventListener('change', event => {
    if (!event.target.matches('[data-online-mode]')) return;
    const row = event.target.closest('[data-online-rule]');
    const amount = row.querySelector('[data-online-amount]');
    amount.value = event.target.value === 'markup' ? '0' : '';
    updateRow(row);
  }, listening);
  const manager = find('[data-online-manager]') ? mountManager(panel, section, catalog, {signal, active, saveCatalog, onCatalog: updateCatalog}) : null;
  rows().forEach(row => updateRow(row));

  return {
    readRules() {
      if (manager?.isSaving()) return null;
      const prices = {};
      for (const row of rows()) {
        const rule = updateRow(row, true);
        if (!rule) return null;
        if (rule.mode !== 'normal') prices[row.dataset.onlineRule] = rule;
      }
      return prices;
    },
  };
}

function mountManager(panel, section, catalog, {signal, active, saveCatalog, onCatalog}) {
  const find = selector => section.querySelector(selector);
  const manager = find('[data-online-manager]');
  const manage = find('[data-online-manage]');
  const list = find('[data-online-platform-list]');
  const editor = find('[data-online-edit]');
  const add = find('[data-online-add]');
  const name = find('[data-online-name]');
  const errorBox = find('[data-online-platform-error]');
  const status = find('[data-online-platform-status]');
  let currentCatalog = catalog;
  let pending = null;
  let saving = false;
  const listening = { signal };
  const current = () => !signal.aborted && panel.isConnected && active();

  function applyCatalog(next) {
    currentCatalog = next;
    renderPlatformList();
    onCatalog(next);
  }
  function renderPlatformList() {
    list.innerHTML = currentCatalog.platforms.map(platform => `<div class="ops-online-platform"><strong>${escape(platform.name)}</strong><button type="button" class="btn btn-secondary" data-online-rename="${escape(platform.id)}" aria-label="Ubah nama ${escape(platform.name)}">Ubah nama</button></div>`).join('');
    add.disabled = currentCatalog.platforms.length >= 50;
  }

  function showEditor(platform) {
    pending = { id: platform?.id || crypto.randomUUID(), name: platform?.name || '' };
    name.value = pending.name;
    errorBox.hidden = true;
    status.hidden = true;
    editor.hidden = false;
    name.focus();
  }

  function closeEditor() {
    pending = null;
    editor.hidden = true;
    errorBox.hidden = true;
  }

  async function submitPlatform() {
    if (!pending || saving || !current()) return;
    saving = true;
    const controls = Array.from(panel.querySelectorAll('button,input,select,textarea'));
    const disabled = controls.map(control => control.disabled);
    controls.forEach(control => { control.disabled = true; });
    section.setAttribute('aria-busy', 'true');
    errorBox.hidden = true;
    status.textContent = 'Menyimpan platform…';
    status.hidden = false;
    let refreshedCatalog;
    try {
      const desired = { ...pending, name: name.value };
      const exists = currentCatalog.platforms.some(platform => platform.id === desired.id);
      const next = validateOnlineOrderPlatforms(exists
        ? currentCatalog.platforms.map(platform => platform.id === desired.id ? desired : platform)
        : [...currentCatalog.platforms, desired]);
      const saved = await saveCatalog(currentCatalog.version, next);
      if (!current()) return;
      refreshedCatalog = saved;
      closeEditor();
      status.textContent = 'Platform tersimpan untuk outlet ini.';
    } catch (error) {
      if (current() && error?.name !== 'AbortError') {
        refreshedCatalog = error.catalog;
        status.hidden = true;
        errorBox.textContent = error?.message || 'Platform belum berhasil disimpan. Periksa koneksi.';
        errorBox.hidden = false;
      }
    } finally {
      saving = false;
      section.removeAttribute('aria-busy');
      controls.forEach((control, index) => { control.disabled = disabled[index]; });
      if (refreshedCatalog && current()) applyCatalog(refreshedCatalog);
      add.disabled = currentCatalog.platforms.length >= 50;
      if (!editor.hidden && current()) name.focus();
      else if (current()) (manage || add).focus({ preventScroll: true });
    }
  }

  manage?.addEventListener('click', () => {
    if (saving) return;
    manager.hidden = !manager.hidden;
    manage.setAttribute('aria-expanded', String(!manager.hidden));
    if (!manager.hidden) renderPlatformList();
  }, listening);
  add.addEventListener('click', () => showEditor(null), listening);
  list.addEventListener('click', event => {
    const id = event.target.closest('[data-online-rename]')?.dataset.onlineRename;
    const platform = currentCatalog.platforms.find(entry => entry.id === id);
    if (platform && !saving) showEditor(platform);
  }, listening);
  find('[data-online-cancel]').addEventListener('click', closeEditor, listening);
  find('[data-online-save]').addEventListener('click', submitPlatform, listening);
  name.addEventListener('input', () => { errorBox.hidden = true; }, listening);
  name.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    void submitPlatform();
  }, listening);
  renderPlatformList();
  return { isSaving: () => saving };
}

export function renderOnlineOrderSettings(catalog) {
  const title = '<header class="ops-settings-title"><h2>Harga ojek online</h2><p>Kelola platform dan harga jual produk untuk outlet ini.</p></header>';
  if (!catalog) return title + '<p class="ops-note" role="status">Daftar platform belum tersedia. Muat ulang dashboard untuk mencoba kembali.</p>';
  return `${title}<section data-online-settings class="ops-online-settings">
    ${managerMarkup(true)}
    <section class="ops-online-catalog">
      <h3>Harga per produk</h3>
      <p class="ops-footnote">Pilih platform untuk melihat harga jualnya. Produk yang belum diatur memakai harga normal. Android 1.0.48 belum menyediakan pilihan platform di kasir.</p>
      <div class="ops-form-grid">
        <label class="field ops-field"><span>Platform</span><select class="input" data-online-filter></select></label>
        <label class="field ops-field"><span>Cari produk</span><input class="input" type="search" data-online-search placeholder="Nama produk atau SKU"></label>
      </div>
      <div data-online-product-list></div>
    </section>
  </section>`;
}

export function mountOnlineOrderSettings(panel, catalog, products, options) {
  const filter = panel.querySelector('[data-online-filter]');
  const search = panel.querySelector('[data-online-search]');
  const list = panel.querySelector('[data-online-product-list]');
  const pageSize = 10;
  let page = 0;
  function renderProducts() {
    const searchText = search.value.trim().toLocaleLowerCase('id');
    const filtered = products.filter(product => [product.name, product.sku].some(value => String(value || '').toLocaleLowerCase('id').includes(searchText)));
    const start = page * pageSize;
    const visible = filtered.slice(start, start + pageSize);
    if (!visible.length) {
      list.innerHTML = '<p class="ops-online-empty">Produk tidak ditemukan.</p>';
      return;
    }
    list.innerHTML = '<div class="table-wrap"><table class="ops-table compact"><thead><tr><th>Produk</th><th>Harga normal</th><th>Harga platform</th><th><span class="sr-only">Tindakan</span></th></tr></thead><tbody>' + visible.map(product => {
      const rule = product.online_order_prices?.[filter.value];
      const value = onlineOrderUnitPrice(Number(product.price), rule);
      const type = !rule ? 'Harga normal' : rule.mode === 'markup' ? 'Markup ' + money.format(rule.amount) + '%' : 'Harga tetap';
      return `<tr><td><strong>${escape(product.name)}</strong><small>${escape(product.sku || '')}</small></td><td>${rupiah(Number(product.price))}</td><td>${value === null ? '—' : rupiah(value)}<small>${type}</small></td><td><button type="button" class="ops-text-button" data-online-edit-price="${escape(product.id)}" aria-label="Atur harga ${escape(product.name)}" ${filter.value ? '' : 'disabled'}>Atur harga</button></td></tr>`;
    }).join('') + '</tbody></table></div>' + (filtered.length > pageSize
      ? `<div class="ops-online-pagination"><button type="button" class="btn btn-secondary" data-online-page="-1" ${page === 0 ? 'disabled' : ''}>Sebelumnya</button><span>${start + 1}–${start + visible.length} dari ${filtered.length}</span><button type="button" class="btn btn-secondary" data-online-page="1" ${start + visible.length >= filtered.length ? 'disabled' : ''}>Berikutnya</button></div>`
      : '');
  }
  function setPlatforms(next) {
    const selected = filter.value;
    filter.innerHTML = next.platforms.length ? next.platforms.map(platform => `<option value="${escape(platform.id)}">${escape(platform.name)}</option>`).join('') : '<option value="">Belum ada platform</option>';
    if (next.platforms.some(platform => platform.id === selected)) filter.value = selected;
    filter.disabled = !next.platforms.length;
    renderProducts();
  }
  const listening = { signal: options.signal };
  mountManager(panel, panel, catalog, { ...options, onCatalog(next) {
    options.onCatalog(next);
    setPlatforms(next);
  } });
  setPlatforms(catalog);
  search.addEventListener('input', () => { page = 0; renderProducts(); }, listening);
  filter.addEventListener('change', renderProducts, listening);
  list.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || button.disabled || !options.active()) return;
    if (button.hasAttribute('data-online-page')) {
      page += Number(button.dataset.onlinePage);
      renderProducts();
    } else if (button.dataset.onlineEditPrice) {
      options.editPrice(button.dataset.onlineEditPrice, filter.value);
    }
  }, listening);
}
