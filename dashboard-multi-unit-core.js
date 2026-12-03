/** Multi-unit pilot only. Conversion authority is inventoryV2, never a price/barcode record. */
import {
  INVENTORY_SCALE, parseInventoryDecimal, formatInventoryDecimal, normalizeInventoryDecimal,
  normalizeInventoryMoney, normalizeUnitRegistry, normalizeItemConversions, convertInventoryQuantity,
  roundInventoryRatio, inventorySignature, freezeInventoryValue,
} from './dashboard-lib-inventoryV2.js';

const fail = message => { throw new Error(message); };
const plain = value => {
  if (value === null || typeof value !== 'object' || Object.prototype.toString.call(value) !== '[object Object]') return false;
  const proto = Object.getPrototypeOf(value);
  if (proto === null) return true;
  const constructor = Object.getOwnPropertyDescriptor(proto, 'constructor')?.value;
  return typeof constructor === 'function' && Function.prototype.toString.call(constructor) === Function.prototype.toString.call(Object);
};
const object = (value, label) => { if (!plain(value)) fail(`${label} tidak valid.`); return value; };
const id = (value, label = 'ID') => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value)) fail(`${label} tidak valid.`);
  return value;
};
const version = (value, label) => {
  if (!Number.isSafeInteger(value) || value < 1 || value > 1000000000) fail(`${label} tidak valid.`);
  return value;
};
const code = value => {
  if (typeof value !== 'string' || !value.trim() || value !== value.trim() || value.length > 80 || /[\u0000-\u001f\u007f]/.test(value)) fail('Kode satuan/SKU tidak valid.');
  return value;
};
const only = (value, keys, label) => {
  if (Object.keys(value).some(key => !keys.includes(key))) fail(`${label} berisi kolom yang tidak dikenali.`);
};
const productId = product => id(product.id ?? product.product_id, 'Produk');
const unitStep = precision => formatInventoryDecimal(10n ** BigInt(6 - precision));
const trimDecimal = value => normalizeInventoryDecimal(value).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
/** V1 never silently rounds a stock quantum. Choose a valid step or refund in base units. */
const exactBaseQuantity = (quantity, factor, precision) => {
  const numerator = parseInventoryDecimal(quantity) * parseInventoryDecimal(factor, { positive: true });
  const quantum = INVENTORY_SCALE * (10n ** BigInt(6 - precision));
  if (numerator % quantum !== 0n) fail('Konversi tidak tepat pada presisi satuan dasar; gunakan kelipatan yang sesuai atau satuan dasar.');
  return formatInventoryDecimal(numerator / INVENTORY_SCALE);
};

// Only recognized physical units have global meaning. A custom carton/tray/pack
// always keeps its product-specific owner conversion.
const STANDARD_UNITS = new Map([
  ...['g', 'gram'].map(key => [key, { dimension: 'mass', scale: 1000000n }]),
  ...['kg', 'kilogram'].map(key => [key, { dimension: 'mass', scale: 1000000000n }]),
  ...['mg', 'miligram', 'milligram'].map(key => [key, { dimension: 'mass', scale: 1000n }]),
  ...['ml', 'mililiter', 'milliliter'].map(key => [key, { dimension: 'volume', scale: 1000000n }]),
  ...['l', 'liter', 'litre'].map(key => [key, { dimension: 'volume', scale: 1000000000n }]),
  ...['pcs', 'buah', 'item'].map(key => [key, { dimension: 'count', scale: 1000000n }]),
]);

/** Reject a mislabeled kg=2000g and mass/volume mixing; never infer carton size. */
export function validateStandardUnitConversions(item, units) {
  const registry = normalizeUnitRegistry(units), conversions = normalizeItemConversions(item, registry);
  const byId = new Map(registry.map(row => [row.id, row]));
  const base = STANDARD_UNITS.get(byId.get(item.base_unit_id).code.toLowerCase());
  if (!base) return true;
  for (const conversion of conversions) {
    const standard = STANDARD_UNITS.get(byId.get(conversion.unit_id).code.toLowerCase());
    if (!standard) continue;
    if (base.dimension !== standard.dimension) fail('Satuan standar berbeda dimensi; gram, volume, dan jumlah tidak dapat saling dikonversi.');
    const expected = standard.scale * INVENTORY_SCALE / base.scale;
    if (parseInventoryDecimal(conversion.conversion, { positive: true }) !== expected) fail('Faktor satuan standar tidak sesuai; 1 kilogram = 1000 gram dan 1 liter = 1000 mililiter.');
  }
  return true;
}

/** Owner-facing chain; persisted stock factors remain canonical product purchase_units. */
export function buildUnitHierarchy(levels, units) {
  if (!Array.isArray(levels) || levels.length < 1 || levels.length > 5) fail('Hierarki satuan harus berisi 1 sampai 5 tingkat termasuk satuan dasar.');
  const registry = normalizeUnitRegistry(units), byId = new Map(registry.map(unit => [unit.id, unit]));
  const seen = new Set(); let factor = INVENTORY_SCALE;
  const normalized = levels.map((row, index) => {
    object(row, 'Tingkat satuan'); only(row, ['unit_id', 'quantity_in_previous'], 'Tingkat satuan');
    const key = id(row.unit_id, 'Satuan'), unit = byId.get(key);
    if (!unit?.is_active || seen.has(key)) fail('Tingkat satuan tidak aktif atau duplikat.');
    seen.add(key);
    const ratio = normalizeInventoryDecimal(row.quantity_in_previous ?? (index === 0 ? '1' : undefined), { positive: true });
    if (index === 0 && parseInventoryDecimal(ratio) !== INVENTORY_SCALE) fail('Faktor tingkat dasar harus 1.');
    if (index > 0) {
      const previous = byId.get(levels[index - 1].unit_id), amount = parseInventoryDecimal(ratio, { positive: true });
      if (amount % (10n ** BigInt(6 - previous.precision)) !== 0n) fail('Jumlah dalam tingkat sebelumnya melampaui presisi satuannya.');
      const numerator = factor * amount;
      if (numerator % INVENTORY_SCALE !== 0n) fail('Konversi bertingkat melebihi presisi 6 angka; jangan membulatkan stok.');
      factor = numerator / INVENTORY_SCALE;
    }
    return { unit_id: key, quantity_in_previous: ratio, conversion: formatInventoryDecimal(factor) };
  });
  const purchaseUnits = normalized.map(row => ({ unit_id: row.unit_id, conversion: row.conversion }));
  validateStandardUnitConversions({ id: 'hierarchy', product_id: 'hierarchy', base_unit_id: normalized[0].unit_id, purchase_units: purchaseUnits }, registry);
  return freezeInventoryValue({ base_unit_id: normalized[0].unit_id, purchase_units: purchaseUnits,
    unit_order: normalized.map(row => row.unit_id), levels: normalized });
}

/** OFF unless both an inventory-enabled cohort and the exact multi-unit protocol were granted. */
export function multiUnitEnabled(setup) {
  return setup?.enabled === true && setup.capability?.inventory_v2 === true &&
    setup.capability?.multi_unit_v1 === true && setup.multi_unit_enabled === true && setup.multi_unit_version === 1;
}

/** Prices are per selected selling unit; no price or fee is multiplied by a stock factor. */
export function normalizeMultiUnitCatalog(metadata, { product, item, units, priceGroups, baseGroupPrices = [], previous } = {}) {
  object(product, 'Produk'); object(item, 'Barang inventori');
  const key = productId(product);
  if (item.product_id !== key || item.id !== key) fail('Satuan berasal dari produk berbeda.');
  const registry = normalizeUnitRegistry(units), unitById = new Map(registry.map(row => [row.id, row]));
  const factors = normalizeItemConversions(item, registry);
  validateStandardUnitConversions(item, registry);
  const base = unitById.get(item.base_unit_id);
  if (!base?.is_active) fail('Satuan dasar tidak aktif.');
  const itemVersion = version(item.version, 'Versi barang');
  if (previous && (previous.product_id !== key || previous.base_unit_id && previous.base_unit_id !== item.base_unit_id)) fail('Satuan dasar/produk tersimpan tidak dapat diganti.');
  const source = metadata ?? { version: 1, product_id: key, inventory_item_version: itemVersion, options: [] };
  object(source, 'Harga satuan');
  only(source, ['version', 'catalog_version', 'product_id', 'inventory_item_version', 'options', 'unit_order'], 'Harga satuan');
  if (source.version !== 1 || source.product_id !== key || source.inventory_item_version !== itemVersion) fail('Versi harga/satuan berubah; muat ulang katalog.');
  if (!Array.isArray(source.options) || source.options.length > 5) fail('Maksimal 5 tingkat satuan termasuk satuan dasar.');
  const seen = new Set(), skuSeen = new Set();
  const activeGroups = priceGroups == null ? null : new Set(priceGroups.filter(row => row.is_active !== false && row.deleted_at == null).map(row => row.id));
  const options = source.options.map(row => {
    object(row, 'Harga satuan');
    only(row, ['unit_id', 'price', 'sku', 'min_qty', 'step_qty', 'group_prices'], 'Harga satuan');
    const unitId = id(row.unit_id, 'Satuan'), unit = unitById.get(unitId);
    if (!unit?.is_active || !factors.some(factor => factor.unit_id === unitId) || seen.has(unitId)) fail('Satuan tidak aktif, belum dikonversi, atau duplikat.');
    seen.add(unitId);
    const min = normalizeInventoryDecimal(row.min_qty ?? unitStep(unit.precision), { positive: true });
    const step = normalizeInventoryDecimal(row.step_qty ?? unitStep(unit.precision), { positive: true });
    convertInventoryQuantity(min, unitId, item, registry); convertInventoryQuantity(step, unitId, item, registry);
    const factor = factors.find(value => value.unit_id === unitId).conversion;
    exactBaseQuantity(min, factor, base.precision); exactBaseQuantity(step, factor, base.precision);
    if (parseInventoryDecimal(min) % parseInventoryDecimal(step) !== 0n) fail('Jumlah minimum harus kelipatan langkah jumlah.');
    const sku = row.sku == null || row.sku === '' ? null : code(row.sku);
    if (sku && unitId !== item.base_unit_id && product.sku && sku.toLowerCase() === product.sku.toLowerCase()) fail('SKU satuan lain sama dengan SKU produk dasar.');
    if (sku && skuSeen.has(sku.toLowerCase())) fail('SKU/barcode satuan duplikat.');
    if (sku) skuSeen.add(sku.toLowerCase());
    const groups = row.group_prices ?? [];
    if (!Array.isArray(groups) || groups.length > 1000) fail('Harga grup tidak valid.');
    const groupSeen = new Set();
    const groupPrices = groups.map(group => {
      object(group, 'Harga grup'); only(group, ['price_group_id', 'price'], 'Harga grup');
      const groupId = id(group.price_group_id, 'Grup harga');
      if (groupSeen.has(groupId) || activeGroups && !activeGroups.has(groupId)) fail('Grup harga tidak aktif atau duplikat.');
      groupSeen.add(groupId);
      return { price_group_id: groupId, price: normalizeInventoryMoney(group.price) };
    }).sort((a, b) => a.price_group_id.localeCompare(b.price_group_id));
    return { unit_id: unitId, price: normalizeInventoryMoney(row.price), ...(sku ? { sku } : {}), min_qty: min, step_qty: step, group_prices: groupPrices };
  });
  if (!seen.has(item.base_unit_id)) {
    const sku = product.sku ? code(product.sku) : null;
    if (sku && skuSeen.has(sku.toLowerCase())) fail('SKU satuan sama dengan SKU dasar.');
    if (!Array.isArray(baseGroupPrices) || baseGroupPrices.length > 1000) fail('Harga grup satuan dasar tidak valid.');
    const groups = new Set();
    const groupPrices = baseGroupPrices.map(row => {
      object(row, 'Harga grup dasar'); const groupId = id(row.price_group_id, 'Grup harga');
      if (row.product_id != null && row.product_id !== key || groups.has(groupId) || activeGroups && !activeGroups.has(groupId)) fail('Harga grup satuan dasar berbeda produk/tidak aktif/duplikat.');
      groups.add(groupId); return { price_group_id: groupId, price: normalizeInventoryMoney(row.price) };
    }).sort((a, b) => a.price_group_id.localeCompare(b.price_group_id));
    options.push({ unit_id: item.base_unit_id, price: normalizeInventoryMoney(product.price), ...(sku ? { sku } : {}),
      min_qty: unitStep(base.precision), step_qty: unitStep(base.precision), group_prices: groupPrices });
  }
  if (options.length > 5) fail('Maksimal 5 tingkat satuan termasuk satuan dasar.');
  const order = source.unit_order ?? [item.base_unit_id, ...source.options.map(row => row.unit_id).filter(key => key !== item.base_unit_id)];
  if (!Array.isArray(order) || order.length !== options.length || order[0] !== item.base_unit_id || new Set(order).size !== order.length ||
    order.some(key => typeof key !== 'string' || !options.some(row => row.unit_id === key))) fail('Urutan satuan harus memuat tepat seluruh pilihan, dimulai satuan dasar.');
  return freezeInventoryValue({ version: 1, catalog_version: version(source.catalog_version ?? 1, 'Versi katalog'),
    product_id: key, inventory_item_version: itemVersion, unit_order: [...order], options: order.map(key => options.find(row => row.unit_id === key)) });
}

/** Check barcode uniqueness across the whole outlet, including legacy base SKUs. */
export function validateMultiUnitSkus(catalogs) {
  if (!Array.isArray(catalogs) || catalogs.length > 10000) fail('Katalog outlet tidak valid.');
  const seen = new Map();
  for (const catalog of catalogs) for (const option of catalog.options) {
    if (!option.sku) continue;
    const key = code(option.sku).toLowerCase(), identity = `${id(catalog.product_id)}:${id(option.unit_id)}`;
    if (seen.has(key) && seen.get(key) !== identity) fail(`SKU/barcode ${option.sku} digunakan oleh satuan produk lain.`);
    seen.set(key, identity);
  }
  return true;
}

export function resolveUnitPrice({ product, item, units, catalog, unitId, priceGroupId = null, priceGroups, baseGroupPrices, quantity = '1' }) {
  const normalized = normalizeMultiUnitCatalog(catalog, { product, item, units, priceGroups, baseGroupPrices });
  const selectedId = unitId ?? item.base_unit_id;
  const option = normalized.options.find(row => row.unit_id === selectedId);
  if (!option) fail('Harga untuk satuan ini belum ditentukan.');
  const converted = convertInventoryQuantity(quantity, selectedId, item, units);
  const qty = parseInventoryDecimal(converted.qty, { positive: true });
  if (qty < parseInventoryDecimal(option.min_qty) || qty % parseInventoryDecimal(option.step_qty) !== 0n) fail('Jumlah tidak memenuhi minimum/kelipatan satuan.');
  if (priceGroupId != null) id(priceGroupId, 'Grup harga');
  const group = option.group_prices.find(row => row.price_group_id === priceGroupId);
  const unit = normalizeUnitRegistry(units).find(row => row.id === selectedId);
  const base = normalizeUnitRegistry(units).find(row => row.id === item.base_unit_id);
  exactBaseQuantity(converted.qty, converted.conversion, base.precision);
  return freezeInventoryValue({ ...converted, product_id: normalized.product_id, inventory_item_version: item.version,
    catalog_version: normalized.catalog_version, unit_code: unit.code, unit_precision: unit.precision,
    base_unit_code: base.code, base_precision: base.precision, normal_price: option.price,
    price: group?.price ?? option.price, price_group_id: group?.price_group_id ?? null,
    requested_price_group_id: priceGroupId, price_source: group ? 'group' : 'normal',
    min_qty: option.min_qty, step_qty: option.step_qty, ...(option.sku ? { sku: option.sku } : {}) });
}

export function freezeUnitSale(input) {
  if (!multiUnitEnabled(input.setup)) fail('Multi satuan belum diaktifkan untuk outlet pengujian ini.');
  if (input.setup.outlet_id !== input.outletId) fail('Katalog satuan berasal dari outlet berbeda.');
  if (input.product.outlet_id != null && input.product.outlet_id !== input.outletId) fail('Produk berasal dari outlet berbeda.');
  if (Array.isArray(input.setup.items)) {
    const authority = input.setup.items.find(row => row.product_id === productId(input.product));
    if (!authority || authority.version !== input.item.version || authority.base_unit_id !== input.item.base_unit_id ||
      inventorySignature(normalizeItemConversions(authority, input.setup.units)) !== inventorySignature(normalizeItemConversions(input.item, input.units))) fail('Konversi tidak cocok dengan katalog inventori outlet.');
  }
  const policy = input.setup.multi_unit_price_policy_id ?? null;
  if (policy != null) id(policy, 'Kebijakan harga');
  const snapshot = { version: 1, outlet_id: input.outletId, ...resolveUnitPrice(input), price_policy_id: policy };
  return freezeInventoryValue(snapshot);
}

/** Validate saved arithmetic without consulting today's conversions/prices. */
export function validateUnitSnapshot(input) {
  object(input, 'Snapshot satuan');
  if (input.version !== 1) fail('Versi snapshot satuan tidak didukung.');
  for (const key of ['product_id', 'unit_id', 'base_unit_id', 'outlet_id']) id(input[key], key);
  for (const key of ['inventory_item_version', 'catalog_version']) version(input[key], key);
  for (const key of ['unit_code', 'base_unit_code']) code(input[key]);
  for (const key of ['unit_precision', 'base_precision']) if (!Number.isInteger(input[key]) || input[key] < 0 || input[key] > 6) fail('Presisi snapshot tidak valid.');
  const qty = parseInventoryDecimal(input.qty, { positive: true }), factor = parseInventoryDecimal(input.conversion, { positive: true });
  const base = parseInventoryDecimal(input.base_qty, { positive: true });
  if (qty % (10n ** BigInt(6 - input.unit_precision)) !== 0n || base !== roundInventoryRatio(qty * factor, INVENTORY_SCALE)) fail('Jumlah snapshot tidak cocok dengan konversi asli.');
  exactBaseQuantity(input.qty, input.conversion, input.base_precision);
  if (input.unit_id === input.base_unit_id && factor !== INVENTORY_SCALE) fail('Faktor satuan dasar harus 1.');
  const min = parseInventoryDecimal(input.min_qty, { positive: true }), step = parseInventoryDecimal(input.step_qty, { positive: true });
  if (qty < min || qty % step !== 0n) fail('Jumlah snapshot tidak sesuai minimum/kelipatan.');
  normalizeInventoryMoney(input.price); normalizeInventoryMoney(input.normal_price);
  if (input.price_group_id != null) id(input.price_group_id);
  if (input.price_policy_id != null) id(input.price_policy_id, 'Kebijakan harga');
  return freezeInventoryValue({ ...input });
}

/** Unit+catalog+price identity prevents merging e.g one carton and one piece. Quantity intentionally omitted. */
export function unitLineSignature(input) {
  const snap = validateUnitSnapshot(input);
  const { qty, base_qty, ...identity } = snap;
  return inventorySignature(identity);
}

export function baseQuantityFromUnitSnapshot(input, quantity = input.qty) {
  const snap = validateUnitSnapshot(input), qty = parseInventoryDecimal(quantity, { signed: false });
  if (qty % (10n ** BigInt(6 - snap.unit_precision)) !== 0n) fail('Jumlah melampaui presisi satuan tersimpan.');
  return exactBaseQuantity(formatInventoryDecimal(qty), snap.conversion, snap.base_precision);
}

/** Fractional returns use the ORIGINAL conversion and cumulative money rounding, never today's price. */
export function buildUnitRefund(input, { qty, unit_id = input.unit_id, previous_base_qty = '0', original_paid_amount, previous_refunded_amount = 0 }) {
  const snap = validateUnitSnapshot(input), quantity = parseInventoryDecimal(qty, { positive: true });
  if (unit_id !== snap.unit_id && unit_id !== snap.base_unit_id) fail('Refund hanya memakai satuan penjualan asli atau satuan dasar.');
  const precision = unit_id === snap.base_unit_id ? snap.base_precision : snap.unit_precision;
  if (quantity % (10n ** BigInt(6 - precision)) !== 0n) fail('Jumlah refund melampaui presisi satuan.');
  const base = unit_id === snap.base_unit_id ? quantity : parseInventoryDecimal(exactBaseQuantity(qty, snap.conversion, snap.base_precision));
  if (base <= 0n) fail('Jumlah dasar refund terlalu kecil.');
  const previous = parseInventoryDecimal(previous_base_qty, { signed: false }), original = parseInventoryDecimal(snap.base_qty, { positive: true });
  if (previous + base > original) fail('Jumlah refund melebihi penjualan asli.');
  const paid = BigInt(normalizeInventoryMoney(original_paid_amount));
  const before = roundInventoryRatio(paid * previous, original);
  if (normalizeInventoryMoney(previous_refunded_amount) !== Number(before)) fail('Nilai refund terdahulu tidak cocok; muat ulang rincian.');
  const cumulative = roundInventoryRatio(paid * (previous + base), original);
  return freezeInventoryValue({ version: 1, product_id: snap.product_id, qty: formatInventoryDecimal(quantity), unit_id,
    base_qty: formatInventoryDecimal(base), cumulative_base_qty: formatInventoryDecimal(previous + base),
    amount: Number(cumulative - before), cumulative_amount: Number(cumulative), conversion: unit_id === snap.base_unit_id ? '1.000000' : snap.conversion });
}

/** "Setara" is an equivalent quantity, not a claim about sealed packs. Negative stock stays unambiguous. */
export function formatUnitStock(quantity, item, units, { mode = 'base', unitId, unitOrder } = {}) {
  const registry = normalizeUnitRegistry(units), base = registry.find(row => row.id === item.base_unit_id);
  const factors = normalizeItemConversions(item, registry);
  const qty = parseInventoryDecimal(quantity), baseText = `${trimDecimal(quantity)} ${base.code}`;
  if (mode !== 'mixed' || qty <= 0n) return baseText;
  if (unitOrder && (!Array.isArray(unitOrder) || unitOrder.length < 1 || unitOrder.length > 5 || unitOrder[0] !== item.base_unit_id ||
    new Set(unitOrder).size !== unitOrder.length || unitOrder.some(key => !factors.some(row => row.unit_id === key)))) fail('Urutan tampilan satuan tidak valid.');
  const candidates = factors.map(row => ({ ...row, unit: registry.find(unit => unit.id === row.unit_id), n: parseInventoryDecimal(row.conversion) }))
    .filter(row => row.unit_id !== item.base_unit_id && row.unit.is_active && row.n >= INVENTORY_SCALE &&
      (!unitId || row.unit_id === unitId) && (!unitOrder || unitOrder.includes(row.unit_id)))
    .sort((a, b) => unitOrder ? unitOrder.indexOf(b.unit_id) - unitOrder.indexOf(a.unit_id) : a.n > b.n ? -1 : a.n < b.n ? 1 : a.unit_id.localeCompare(b.unit_id));
  let remaining = qty; const parts = [];
  for (const candidate of candidates) {
    const whole = remaining / candidate.n;
    if (whole > 0n) { parts.push(`${whole} ${candidate.unit.code}`); remaining %= candidate.n; }
  }
  if (!parts.length) return baseText;
  if (remaining) parts.push(`${trimDecimal(formatInventoryDecimal(remaining))} ${base.code}`);
  return `Setara ${parts.join(' + ')}`;
}
