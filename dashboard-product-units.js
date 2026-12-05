import { prepareUnitDraft, unitEditorContext, unitEditorRows, unitConversionChanges } from './dashboard-multi-unit-model.js';
import { buildUnitHierarchy } from './dashboard-multi-unit-core.js';
import { parseQuantity } from './dashboard-lib-inventoryV2.js';
import { productPayload } from './dashboard-operations-data.js';
import { sameOnlineOrderPrices } from './dashboard-online-order-pricing.js';

const h = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const flatDecimal = value => String(value ?? '').replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
const key = value => String(value ?? '').trim().toLowerCase();
const blankTier = () => ({code:'', quantity_in_previous:'', price:'', sku:'', min_qty:'1', step_qty:'1', group_prices:[]});

export function canConfigureProductUnits(data, outlet) {
  return !!outlet?.merchant_id && outlet.is_deleted === false && data?.featureOwnerId === outlet.merchant_id &&
    data.outletId === outlet.id && data.inventorySetup?.outlet_id === outlet.id &&
    data.features?.tier === 'premium' && data.features.subscription_active === true && data.inventorySetup.dashboard_unit_editable === true;
}

function resolveUnit(code, registry, newUnits) {
  const label = String(code || '').trim();
  if (!label || label.length > 20 || /[\x00-\x1F\x7F]/.test(label)) throw new Error('Isi kode satuan, maksimal 20 karakter.');
  const existing = registry.find(unit => key(unit.code) === key(label));
  if (existing) {
    if (!existing.is_active) throw new Error(`Satuan ${label} sedang nonaktif. Pilih satuan aktif.`);
    return existing;
  }
  if (!newUnits.has(key(label))) {
    const precision = ['g','gram','kg','kilogram','mg','miligram','ml','mililiter','l','liter','m','meter'].includes(key(label)) ? 3 : 0;
    newUnits.set(key(label), {id:crypto.randomUUID(), code:label, name:label, precision, is_active:true});
  }
  return newUnits.get(key(label));
}

export function initialProductTiers(data, product) {
  if (!data.multiUnitCatalogs?.some(c => c.product_id === product.id)) return [blankTier()];
  const context = unitEditorContext(data, product, {readOnlyIndex:true});
  return unitEditorRows(context).slice(1).map(row => ({...row, code:context.units.find(u => u.id === row.unit_id).code}));
}

export function prepareProductUnits(data, outlet, draft, existing, tiers, newUnits) {
  if (!canConfigureProductUnits(data, outlet)) throw new Error('Pengaturan multi satuan memerlukan paket Premium aktif.');
  if (!draft.track_stock) throw new Error('Aktifkan Monitor persediaan agar penjualan per kemasan mengurangi saldo satuan dasar.');
  const payload = {...productPayload(draft, outlet.id, existing), id:draft.id, outlet_id:outlet.id};
  const product = {...existing, ...payload};
  const setup = data.inventorySetup;
  const original = setup.items.find(item => item.product_id === product.id);
  if (original && (!original.is_sellable || original.consumption_mode !== 'stock')) throw new Error('Multi satuan tersedia untuk produk jual yang stoknya dipantau langsung.');
  const base = original ? setup.units.find(u => u.id === original.base_unit_id) : resolveUnit(product.unit, setup.units, newUnits);
  if (!base?.is_active || (original && existing.unit !== product.unit)) throw new Error('Satuan dasar produk tersimpan harus dipertahankan.');
  const item = original || {id:product.id, product_id:product.id, version:1, base_unit_id:base.id, purchase_units:[{unit_id:base.id, conversion:'1.000000'}]};
  const previous = data.multiUnitCatalogs.find(c => c.product_id === product.id);
  if (!previous && !tiers.length) throw new Error('Tambahkan satu tingkat kemasan atau nonaktifkan pilihan multi satuan.');
  const catalog = previous || {version:1, product_id:product.id, inventory_item_version:item.version, options:[{unit_id:base.id, min_qty:'1', step_qty:'1', group_prices:(data.unitBaseGroupPrices || []).filter(row => row.product_id === product.id).map(row => ({price_group_id:row.price_group_id, price:Number(row.price)}))}]};
  const baseOption = catalog.options.find(row => row.unit_id === base.id);
  const used = new Map([[base.id, base]]);
  const rows = [{...baseOption, unit_id:base.id, price:product.price, sku:product.sku, quantity_in_previous:'1'}];
  for (const tier of tiers) {
    const unit = resolveUnit(tier.code, setup.units, newUnits);
    used.set(unit.id, unit);
    rows.push({...tier, unit_id:unit.id, quantity_in_previous:tier.quantity_in_previous.trim().replace(',', '.')});
  }
  const created = [...used.values()].filter(unit => !setup.units.some(u => u.id === unit.id));
  const units = [...setup.units, ...created];
  const context = {product, item, units, catalog, priceGroups:data.priceGroups, allCatalogs:data.multiUnitCatalogs, allProducts:data.products, configVersion:setup.config_version, outletId:outlet.id};
  const normalized = prepareUnitDraft(context, rows);
  const changes = previous ? unitConversionChanges(context, normalized).map(change => ({...change, code:units.find(unit => unit.id === change.unit_id).code, base:base.code})) : [];
  const request = {version:1, product_id:product.id, expected_inventory_version:original?.version ?? 0,
    expected_catalog_version:previous?.catalog_version ?? 0, units:created.map(record => ({record, expected_version:0})),
    item:{base_unit_id:base.id, purchase_units:normalized.item.purchase_units, levels:normalized.item.levels},
    catalog:{version:1, product_id:product.id, inventory_item_version:item.version, unit_order:normalized.catalog.unit_order, options:normalized.catalog.options}};
  if (!setup.dashboard_unit_live && setup.capability?.dashboard_unit_opt_in_v1 === true) {
    request.activate_for_checkout = true;
  }
  return {args:{p_outlet_id:outlet.id, p_product:payload, p_expected_updated_at:existing?.updated_at || null, p_request:request}, changes};
}

export function productUnitsSection(data, outlet, product) {
  if (!canConfigureProductUnits(data, outlet)) return '';
  const item = data.inventorySetup.items.find(row => row.product_id === product.id);
  if (item && (!item.is_sellable || item.consumption_mode !== 'stock')) return '';
  const configured = data.multiUnitCatalogs.some(c => c.product_id === product.id);
  const readyToApply = data.inventorySetup.dashboard_unit_live === true && data.preparedUnitProducts?.includes(product.id);
  let scopeNote = 'Pengaturan disimpan di dashboard. Pilihan satuan akan tersedia di kasir setelah multi satuan diaktifkan untuk outlet ini.';
  if (readyToApply) {
    scopeNote = 'Simpan produk untuk menerapkan satuan yang sudah disiapkan, lalu sinkronkan kasir.';
  } else if (data.inventorySetup.dashboard_unit_live === true) {
    scopeNote = 'Pengaturan berlaku di kasir setelah sinkronisasi.';
  } else if (data.inventorySetup.capability?.dashboard_unit_opt_in_v1 === true) {
    scopeNote = 'Simpan produk untuk mengaktifkan multi satuan, lalu sinkronkan kasir agar pilihan kemasan muncul.';
  }
  return `<section class="ops-product-unit-section" data-product-units><label class="ops-unit-choice"><input type="checkbox" data-unit-enabled ${configured ? 'checked disabled' : ''}><span><strong>Multi satuan</strong><small>Jual produk per satuan atau kemasan, hingga 5 tingkat. Stok dihitung dalam satuan dasar.</small><small>${scopeNote}</small></span></label><div data-unit-fields hidden></div></section>`;
}

export function mountProductUnits(panel, {data, outlet, product, existing, client, signal}) {
  const host = panel.querySelector('[data-product-units]');
  if (!host) return null;
  const toggle = host.querySelector('[data-unit-enabled]'), body = host.querySelector('[data-unit-fields]');
  const form = panel.querySelector('[data-ops-product-form]');
  const registry = data.inventorySetup.units, newUnits = new Map();
  const tiers = initialProductTiers(data, product);
  const firstLiveSave = existing && (data.inventorySetup.dashboard_unit_live || data.inventorySetup.capability?.dashboard_unit_opt_in_v1)
    && (!data.multiUnitCatalogs.some(c => c.product_id === product.id) || data.preparedUnitProducts?.includes(product.id));
  let reviewed = '', pending = null;
  const capture = () => {
    for (const input of body.querySelectorAll('[data-unit-field]')) tiers[Number(input.dataset.index)][input.dataset.unitField] = input.value;
  };
  function updateHints() {
    let previous = form.elements.unit.value.trim() || 'satuan dasar';
    let levels = [], units = [];
    try { const base = resolveUnit(previous, registry, newUnits); units.push(base); levels.push({unit_id:base.id, quantity_in_previous:'1'}); } catch {}
    tiers.forEach((row,i) => {
      const label=body.querySelector(`[data-unit-label="${i}"]`), hint=body.querySelector(`[data-unit-hint="${i}"]`);
      if (!label || !hint) return;
      label.textContent = `1 ${row.code.trim() || 'kemasan'} berisi berapa ${previous}?`;
      hint.textContent='';
      try {
        const unit = resolveUnit(row.code, registry, newUnits); units.push(unit);
        levels.push({unit_id:unit.id, quantity_in_previous:parseQuantity(row.quantity_in_previous.replace(',', '.'), {positive:true})});
        if(levels.length===i+2){const chain=buildUnitHierarchy(levels,units);hint.textContent=`1 ${unit.code} = ${flatDecimal(chain.levels.at(-1).conversion)} ${form.elements.unit.value.trim()}`;}
      } catch {}
      previous = row.code.trim() || 'satuan sebelumnya';
    });
  }
  function render() {
    body.hidden = !toggle.checked;
    if (!toggle.checked) {body.replaceChildren(); return;}
    const codes=[...new Set([...registry.filter(u=>u.is_active).map(u=>u.code),'pcs','lusin','box','kardus','g','kg'])];
    body.innerHTML=`<datalist id="ops-sale-unit-codes">${codes.map(code=>`<option value="${h(code)}"></option>`).join('')}</datalist><p class="ops-footnote">Isi konversi berdasarkan tingkat sebelumnya dan tetapkan harga jual tiap kemasan.</p>${tiers.map((row,i)=>`<fieldset class="ops-unit-tier"><legend>Tingkat ${i+2}</legend><div class="ops-form-grid"><label class="field ops-field"><span>Nama atau kode satuan</span><input class="input" data-unit-field="code" data-index="${i}" list="ops-sale-unit-codes" maxlength="20" value="${h(row.code)}" ${row.unit_id?'readonly':''} placeholder="Contoh: kardus"></label><label class="field ops-field"><span data-unit-label="${i}">Isi per kemasan</span><input class="input" data-unit-field="quantity_in_previous" data-index="${i}" inputmode="decimal" value="${h(flatDecimal(row.quantity_in_previous))}"><small data-unit-hint="${i}"></small></label><label class="field ops-field"><span>Harga jual kemasan (Rp)</span><input class="input" data-unit-field="price" data-index="${i}" inputmode="numeric" value="${h(row.price)}"></label><label class="field ops-field"><span>SKU / barcode kemasan (opsional)</span><input class="input" data-unit-field="sku" data-index="${i}" maxlength="80" value="${h(row.sku)}"></label></div>${i===tiers.length-1?'<button type="button" class="ops-text-button" data-unit-remove>Hapus tingkat terakhir</button>':''}</fieldset>`).join('')}<button type="button" class="btn btn-secondary" data-unit-add ${tiers.length>=4?'disabled':''}>Tambah tingkat satuan</button><div data-unit-review></div>`;
    if (firstLiveSave) {
      body.insertAdjacentHTML('afterbegin','<p class="ops-footnote" data-unit-activation-note>Sebelum mengaktifkan satuan produk ini, sinkronkan semua perangkat kasir sampai antreannya kosong dan tutup shift. Penjualan offline baru terlihat di dashboard setelah terkirim.</p>');
    }
    updateHints();
  }
  toggle.addEventListener('change',render,{signal});
  form.addEventListener('input',event=>{if(event.target.dataset.unitField || event.target.name==='unit'){capture();updateHints();}},{signal});
  host.addEventListener('click',event=>{
    if (!event.target.closest('[data-unit-add],[data-unit-remove]')) return;
    capture();
    if(event.target.closest('[data-unit-remove]')) tiers.pop();
    else if(tiers.length<4)tiers.push(blankTier());
    render();
  },{signal});
  render();
  return {async save(draft,singleUnitSave){
    if (!toggle.checked) {
      if (pending) throw new Error('Konfirmasi penyimpanan sebelumnya dengan pengaturan satuan yang sama, atau muat ulang produk.');
      return singleUnitSave();
    }
    capture();
    const {args,changes}=prepareProductUnits(data,outlet,draft,existing,tiers,newUnits);
    if (changes.length) {
      const nextReview=JSON.stringify(changes);
      if(nextReview!==reviewed || !body.querySelector('[data-confirm-conversions]')?.checked){
        reviewed=nextReview;
        body.querySelector('[data-unit-review]').innerHTML=`<p>Periksa perubahan konversi penjualan</p><ul>${changes.map(row=>`<li>1 ${h(row.code)} = ${h(flatDecimal(row.before))} ${h(row.base)} → ${row.after===null?'dihapus':`${h(flatDecimal(row.after))} ${h(row.base)}`}</li>`).join('')}</ul><label class="ops-unit-choice"><input type="checkbox" data-confirm-conversions><span>Konversi penjualan baru sudah sesuai.</span></label>`;
        body.querySelector('[data-confirm-conversions]').focus();
        throw new Error('Periksa dan konfirmasi perubahan konversi sebelum menyimpan.');
      }
    }
    const signature=JSON.stringify(args);
    if (pending && pending.signature !== signature) throw new Error('Penyimpanan sebelumnya belum terkonfirmasi. Coba lagi dengan data yang sama atau muat ulang produk.');
    pending ??= {signature,id:crypto.randomUUID()};
    let response;
    try {
      response = await client.rpc('vora_dashboard_product_units_save',{...args,p_operation_id:pending.id}).abortSignal(signal);
    } catch (error) { if(error?.name==='AbortError')throw error;throw new Error('Jawaban server belum diterima. Coba Simpan produk kembali dengan data yang sama.'); }
    if (response.error) {
      if (/^(22|23|42|PT|40)/.test(response.error.code || '')) pending=null;
      if(response.error.code==='PT409')throw new Error(response.error.message || 'Data produk berubah. Muat ulang sebelum menyimpan.');
      throw response.error;
    }
    const saved=response.data;
    const catalogVersion=saved?.catalog?.catalog_version;
    const promoted=saved?.dashboard_unit_live===true && data.preparedUnitProducts?.includes(product.id);
    const requested=args.p_request.catalog;
    const optionsMatch=saved?.catalog?.options?.length===requested.options.length && requested.options.every(wanted=>{
      const got=saved.catalog.options.find(option=>option.unit_id===wanted.unit_id);
      return got && Number(got.price)===wanted.price && (got.sku||'')===(wanted.sku||'') &&
        flatDecimal(got.min_qty)===flatDecimal(wanted.min_qty) && flatDecimal(got.step_qty)===flatDecimal(wanted.step_qty) &&
        (got.group_prices||[]).length===wanted.group_prices.length && wanted.group_prices.every(g=>
          got.group_prices.some(actual=>actual.price_group_id===g.price_group_id && Number(actual.price)===g.price));
    });
    const productMatches=saved?.product?.id===product.id && saved.product.outlet_id===outlet.id &&
      Number(saved.product.price)===Number(args.p_product.price) && saved.product.track_stock===true &&
      saved.product.unit===args.p_product.unit && saved.product.sku===args.p_product.sku &&
      (!Object.hasOwn(args.p_product,'online_order_prices') || sameOnlineOrderPrices(saved.product.online_order_prices,args.p_product.online_order_prices));
    if (saved?.atomic!==true || saved.outlet_id!==outlet.id || saved.operation_id!==pending.id || !productMatches ||
        (args.p_request.activate_for_checkout && saved.dashboard_unit_live !== true) ||
        saved.catalog?.product_id!==product.id || !Number.isSafeInteger(catalogVersion) || catalogVersion<(promoted?1:args.p_request.expected_catalog_version+1) ||
        !optionsMatch || JSON.stringify(saved.catalog.unit_order)!==JSON.stringify(requested.unit_order)) {
      throw new Error('Bukti penyimpanan satuan belum sesuai. Muat ulang produk untuk memeriksa data tersimpan.');
    }
    pending=null;
    return saved.product;
  }};
}
