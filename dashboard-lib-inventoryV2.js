/** Inventory v2 only. Decimal values on the wire are strings; legacy paths never call this module. */
export const INVENTORY_V2_VERSION = 2;
export const INVENTORY_SCALE = 1000000n;
export const INVENTORY_MAX = 1000000000000n * INVENTORY_SCALE;
const fail = message => { throw new Error(message); };
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const plain = value => {
  if (value === null || typeof value !== 'object' || Object.prototype.toString.call(value) !== '[object Object]') return false;
  const proto = Object.getPrototypeOf(value);
  if (proto === null) return true;
  const constructor = Object.getOwnPropertyDescriptor(proto, 'constructor')?.value;
  return typeof constructor === 'function' && Function.prototype.toString.call(constructor) === Function.prototype.toString.call(Object);
};
function object(value, label) { if (!plain(value)) fail(`${label} tidak valid.`); return value; }
function id(value, label = 'ID') {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value)) fail(`${label} tidak valid.`);
  return value;
}
function text(value, label, max = 120) {
  if (typeof value !== 'string' || !value.trim() || value !== value.trim() || value.length > max || /[\u0000-\u001f\u007f]/.test(value)) fail(`${label} tidak valid.`);
  return value;
}
function integer(value, label, minimum = 1) {
  if (!Number.isSafeInteger(value) || value < minimum || value > 1000000000) fail(`${label} tidak valid.`);
  return value;
}
function bounded(value, label = 'Nilai') {
  if (value > INVENTORY_MAX || value < -INVENTORY_MAX) fail(`${label} melebihi batas 1000000000000.`);
  return value;
}

/** No coercion, locale separator, exponent, whitespace, float, or silent precision loss. */
export function parseInventoryDecimal(value, { signed = true, positive = false, label = 'Jumlah' } = {}) {
  if (typeof value !== 'string' || value.length > 32 || !/^-?(?:0|[1-9]\d*)(?:\.\d{1,6})?$/.test(value)) fail(`${label} harus berupa desimal maksimal 6 angka.`);
  const negative = value[0] === '-';
  const [whole, fraction = ''] = (negative ? value.slice(1) : value).split('.');
  const result = bounded((negative ? -1n : 1n) * (BigInt(whole) * INVENTORY_SCALE + BigInt(fraction.padEnd(6, '0'))), label);
  if ((!signed && result < 0n) || (positive && result <= 0n)) fail(`${label} harus ${positive ? 'lebih dari nol' : 'tidak negatif'}.`);
  return result;
}
export function formatInventoryDecimal(value) {
  if (typeof value !== 'bigint') fail('Nilai internal harus BigInt.');
  bounded(value);
  const magnitude = value < 0n ? -value : value;
  return `${value < 0n ? '-' : ''}${magnitude / INVENTORY_SCALE}.${String(magnitude % INVENTORY_SCALE).padStart(6, '0')}`;
}
export function normalizeInventoryDecimal(value, options) { return formatInventoryDecimal(parseInventoryDecimal(value, options)); }
/** UI input only: comma OR dot decimal separator; grouping and mixed separators rejected. */
export function parseQuantity(input, options = {}) {
  if (typeof input !== 'string' || (input.includes(',') && input.includes('.'))) fail('Jumlah harus menggunakan satu pemisah desimal.');
  return normalizeInventoryDecimal(input.trim().replace(',', '.'), options);
}
export const parseCost = (input, options = {}) => parseQuantity(input, { signed: false, ...options });
export const quantityToString = formatInventoryDecimal;
/** Half away from zero, shared with SQL round(numeric, 6). */
export function roundInventoryRatio(numerator, denominator) {
  if (typeof numerator !== 'bigint' || typeof denominator !== 'bigint' || denominator <= 0n) fail('Rasio tidak valid.');
  const sign = numerator < 0n ? -1n : 1n;
  const magnitude = numerator < 0n ? -numerator : numerator;
  return sign * (magnitude / denominator + (magnitude % denominator * 2n >= denominator ? 1n : 0n));
}
export function addInventoryDecimals(...values) { return formatInventoryDecimal(values.reduce((sum, value) => bounded(sum + parseInventoryDecimal(value)), 0n)); }
export function multiplyInventoryDecimals(left, right) {
  return formatInventoryDecimal(roundInventoryRatio(parseInventoryDecimal(left) * parseInventoryDecimal(right), INVENTORY_SCALE));
}
export function divideInventoryDecimals(left, right) {
  const denominator = parseInventoryDecimal(right, { positive: true });
  return formatInventoryDecimal(roundInventoryRatio(parseInventoryDecimal(left) * INVENTORY_SCALE, denominator));
}
export function normalizeInventoryMoney(value) {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0 || value > 1000000000000) fail('Nominal harus rupiah bulat maksimal 1000000000000.');
    return value;
  }
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d*)$/.test(value) || value.length > 13 || BigInt(value) > 1000000000000n) fail('Nominal harus rupiah bulat maksimal 1000000000000.');
  return Number(value);
}

/** Allocate cost6 exactly. Stable IDs break remainder ties, independent of caller order. */
export function allocateInventoryCost(total, rows) {
  const amount = parseInventoryDecimal(total);
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 1000) fail('Alokasi kosong atau terlalu banyak.');
  const seen = new Set();
  const weights = rows.map(row => {
    object(row, 'Alokasi'); const key = id(row.id);
    if (seen.has(key)) fail('ID alokasi duplikat.'); seen.add(key);
    return { id: key, weight: parseInventoryDecimal(row.weight, { signed: false }), amount: 0n, remainder: 0n };
  });
  const sum = weights.reduce((value, row) => value + row.weight, 0n);
  if (sum <= 0n) fail('Bobot alokasi harus lebih dari nol.');
  const magnitude = amount < 0n ? -amount : amount;
  let remaining = magnitude;
  for (const row of weights) { const n = magnitude * row.weight; row.amount = n / sum; row.remainder = n % sum; remaining -= row.amount; }
  const ranking = [...weights].sort((a, b) => a.remainder === b.remainder ? a.id < b.id ? -1 : a.id > b.id ? 1 : 0 : a.remainder > b.remainder ? -1 : 1);
  for (let index = 0; remaining > 0n; index++, remaining--) ranking[index].amount++;
  return weights.map(row => ({ id: row.id, cost: formatInventoryDecimal(row.amount * (amount < 0n ? -1n : 1n)) }));
}

/** Canonical JSON is a payload signature, not a cryptographic digest/authentication token. */
export function inventorySignature(value) {
  const walk = (node, depth) => {
    if (depth > 40) fail('Dokumen terlalu dalam.');
    if (node === null || typeof node === 'boolean' || typeof node === 'string') return JSON.stringify(node);
    if (typeof node === 'number' && Number.isSafeInteger(node)) return String(node);
    if (Array.isArray(node)) return `[${Array.from({ length: node.length }, (_, index) => {
      const descriptor = Object.getOwnPropertyDescriptor(node, String(index));
      if (!descriptor || !own(descriptor, 'value')) fail('Array dokumen tidak boleh renggang atau memiliki getter.');
      return walk(descriptor.value, depth + 1);
    }).join(',')}]`;
    object(node, 'Dokumen');
    return `{${Object.keys(node).sort().map(key => {
      if (['__proto__', 'prototype', 'constructor'].includes(key)) fail('Kunci dokumen tidak valid.');
      const descriptor = Object.getOwnPropertyDescriptor(node, key);
      if (!descriptor || !own(descriptor, 'value')) fail('Dokumen tidak boleh memiliki getter.');
      return `${JSON.stringify(key)}:${walk(descriptor.value, depth + 1)}`;
    }).join(',')}}`;
  };
  return `inventory-v2:${walk(value, 0)}`;
}
export function freezeInventoryValue(value) {
  inventorySignature(value);
  const clone = JSON.parse(JSON.stringify(value));
  const freeze = node => { if (node && typeof node === 'object') { Object.values(node).forEach(freeze); Object.freeze(node); } return node; };
  return freeze(clone);
}

/** Client preview only. The server replays dated events and appends valuation adjustments. */
export function previewInventoryReceipt({ opening_qty, opening_unit_cost, received_qty, received_unit_cost }) {
  const opening = parseInventoryDecimal(opening_qty);
  const openingCost = parseInventoryDecimal(opening_unit_cost, { signed: false });
  const received = parseInventoryDecimal(received_qty, { positive: true });
  const receivedCost = parseInventoryDecimal(received_unit_cost, { signed: false });
  const closing = bounded(opening + received);
  const costStock = opening > 0n ? opening : 0n;
  const cost = roundInventoryRatio(costStock * openingCost + received * receivedCost, costStock + received);
  return freezeInventoryValue({ qty: formatInventoryDecimal(closing), unit_cost: formatInventoryDecimal(cost),
    provisional: opening < 0n || closing < 0n, valuation_status: opening < 0n || closing < 0n ? 'pending_reconciliation' : 'preview', authoritative: false });
}

/** Corrections are new immutable ledger entries, never edits of historical document cost. */
export function inventoryValuationAdjustment({ id: entryId, outlet_id, source_event_id, revision, previous_cost, corrected_cost }) {
  const before = parseInventoryDecimal(previous_cost, { signed: false });
  const after = parseInventoryDecimal(corrected_cost, { signed: false });
  return freezeInventoryValue({ version: 2, id: id(entryId), outlet_id: id(outlet_id), source_event_id: id(source_event_id),
    revision: integer(revision, 'Revisi'), kind: 'valuation_adjustment', previous_cost: formatInventoryDecimal(before),
    corrected_cost: formatInventoryDecimal(after), delta_cost: formatInventoryDecimal(after - before) });
}

export const STANDARD_INVENTORY_UNITS = freezeInventoryValue([
  { code: 'pcs', name: 'Buah', precision: 0 },
  { code: 'porsi', name: 'Porsi', precision: 0 },
  { code: 'g', name: 'Gram', precision: 6 },
  { code: 'kg', name: 'Kilogram', precision: 6 },
  { code: 'ml', name: 'Mililiter', precision: 6 },
  { code: 'L', name: 'Liter', precision: 6 },
]);
export function normalizeUnitRegistry(units) {
  if (!Array.isArray(units) || units.length > 1000) fail('Daftar satuan tidak valid.');
  const ids = new Set(), codes = new Set();
  return freezeInventoryValue(units.map(row => {
    object(row, 'Satuan');
    if (row.is_active != null && typeof row.is_active !== 'boolean') fail('Status satuan tidak valid.');
    const unit = { id: id(row.id), code: text(row.code, 'Kode satuan', 20), name: text(row.name, 'Nama satuan', 80), precision: integer(row.precision, 'Presisi satuan', 0),
      ...(row.version !== undefined ? { version: integer(row.version, 'Versi satuan') } : {}), is_active: row.is_active !== false };
    if (unit.precision > 6 || ids.has(unit.id) || codes.has(unit.code.toLowerCase())) fail('Satuan duplikat atau presisi melebihi 6.');
    ids.add(unit.id); codes.add(unit.code.toLowerCase());
    return unit;
  }));
}
/** Factors are per item: the word "box" never implies the same size for another item. */
export function normalizeItemConversions(item, units, previousItem) {
  object(item, 'Barang');
  const registry = new Map(normalizeUnitRegistry(units).map(unit => [unit.id, unit]));
  const base = id(item.base_unit_id, 'Satuan dasar');
  if (!registry.has(base)) fail('Satuan dasar tidak ditemukan.');
  if (previousItem && previousItem.base_unit_id !== base) fail('Satuan dasar barang tersimpan tidak dapat diubah.');
  if (previousItem?.product_id != null && item.product_id !== previousItem.product_id) fail('Konversi berasal dari barang berbeda.');
  const rows = item.purchase_units ?? [];
  if (!Array.isArray(rows) || rows.length > 100) fail('Konversi satuan tidak valid.');
  const seen = new Set();
  const conversions = rows.map(row => {
    object(row, 'Konversi'); const unitId = id(row.unit_id, 'Satuan');
    if (!registry.has(unitId) || seen.has(unitId)) fail('Satuan konversi tidak ditemukan atau duplikat.');
    seen.add(unitId);
    const factor = normalizeInventoryDecimal(row.conversion, { positive: true, label: 'Faktor konversi' });
    if (unitId === base && factor !== '1.000000') fail('Faktor satuan dasar harus 1.');
    return { unit_id: unitId, conversion: factor };
  });
  if (!seen.has(base)) conversions.push({ unit_id: base, conversion: '1.000000' });
  return freezeInventoryValue(conversions.sort((a, b) => a.unit_id < b.unit_id ? -1 : a.unit_id > b.unit_id ? 1 : 0));
}
export function convertInventoryQuantity(qty, unitId, item, units) {
  const quantity = parseInventoryDecimal(qty);
  const registry = new Map(normalizeUnitRegistry(units).map(unit => [unit.id, unit]));
  const unit = registry.get(id(unitId, 'Satuan'));
  if (!unit) fail('Satuan tidak ditemukan.');
  if (!unit.is_active) fail('Satuan tidak aktif untuk dokumen baru.');
  const precisionScale = 10n ** BigInt(6 - unit.precision);
  if (quantity % precisionScale !== 0n) fail('Jumlah melampaui presisi satuan.');
  const conversion = normalizeItemConversions(item, units).find(row => row.unit_id === unitId);
  if (!conversion) fail('Konversi satuan untuk barang ini belum ditentukan.');
  const baseQuantity = bounded(roundInventoryRatio(quantity * parseInventoryDecimal(conversion.conversion), INVENTORY_SCALE));
  if (quantity !== 0n && baseQuantity === 0n) fail('Jumlah dasar terlalu kecil untuk presisi 6.');
  return freezeInventoryValue({ qty: formatInventoryDecimal(quantity), unit_id: unitId,
    conversion: conversion.conversion, base_unit_id: item.base_unit_id, base_qty: formatInventoryDecimal(baseQuantity) });
}

function list(value, label, maximum = 500) {
  if (!Array.isArray(value) || value.length > maximum) fail(`${label} tidak valid.`);
  return value;
}
function sameOutlet(row, outletId) { if (row.outlet_id != null && row.outlet_id !== outletId) fail('Data berasal dari outlet berbeda.'); }
function uniqueRows(rows, field, label) {
  const seen = new Set();
  for (const row of rows) { const key = id(row[field], label); if (seen.has(key)) fail(`${label} duplikat.`); seen.add(key); }
}
export function normalizeInventorySetup(input) {
  object(input, 'Konfigurasi inventori');
  if (input.version !== 2 || input.capability?.inventory_v2 !== true) fail('Inventori v2 belum didukung server.');
  const outletId = id(input.outlet_id, 'Outlet');
  if (typeof input.enabled !== 'boolean' || typeof input.recipes_enabled !== 'boolean' || input.recipes_enabled && !input.enabled) fail('Status inventori tidak valid.');
  const units = normalizeUnitRegistry(input.units);
  input.units.forEach(row => sameOutlet(row, outletId));
  const items = list(input.items, 'Barang', 10000).map(row => {
    object(row, 'Barang'); sameOutlet(row, outletId);
    const productId = id(row.product_id, 'Produk');
    if (row.id !== productId || !['raw', 'intermediate', 'finished'].includes(row.kind) || !['stock', 'direct'].includes(row.consumption_mode) || row.kind === 'raw' && row.consumption_mode !== 'stock' || typeof row.is_sellable !== 'boolean') fail('Konfigurasi barang tidak valid.');
    return { id: productId, product_id: productId, version: integer(row.version, 'Versi barang'),
      ...(row.name != null ? { name: text(row.name, 'Nama barang', 150) } : {}), kind: row.kind, is_sellable: row.is_sellable,
      base_unit_id: row.base_unit_id, purchase_units: normalizeItemConversions(row, units),
      low_stock: normalizeInventoryDecimal(row.low_stock, { signed: false }), consumption_mode: row.consumption_mode };
  });
  uniqueRows(items, 'product_id', 'Produk');
  const balances = list(input.balances ?? [], 'Saldo', 10000).map(row => {
    object(row, 'Saldo'); sameOutlet(row, outletId);
    if (!items.some(item => item.product_id === row.product_id)) fail('Saldo barang tidak ditemukan.');
    const value = row.value ?? 0;
    if (!Number.isSafeInteger(value) || Math.abs(value) > 1000000000000) fail('Nilai saldo tidak valid.');
    if (row.provisional != null && typeof row.provisional !== 'boolean') fail('Status valuasi tidak valid.');
    return { product_id: row.product_id, qty: normalizeInventoryDecimal(row.qty), value,
      unit_cost: normalizeInventoryDecimal(row.unit_cost, { signed: false }), provisional: row.provisional === true,
      revision: integer(row.revision ?? 0, 'Revisi saldo', 0) };
  });
  uniqueRows(balances, 'product_id', 'Saldo produk');
  const result = { version: 2, outlet_id: outletId, enabled: input.enabled, recipes_enabled: input.recipes_enabled,
    config_version: integer(input.config_version, 'Versi konfigurasi', 0), snapshot_id: input.snapshot_id == null ? null : id(input.snapshot_id),
    issued_at: input.issued_at ?? null, create_until: input.create_until ?? null,
    ...(input.actor_id != null ? { actor_id: id(input.actor_id, 'Pelaku') } : {}),
    ...(input.session_ref != null ? { session_ref: id(input.session_ref, 'Sesi') } : {}), capability: { inventory_v2: true,
      ...(own(input.capability, 'product_save') ? { product_save: input.capability.product_save === true } : {}) }, units, items,
    suppliers: list(input.suppliers ?? [], 'Supplier', 10000).map(row => {
      object(row, 'Supplier'); sameOutlet(row, outletId);
      if (row.is_active != null && typeof row.is_active !== 'boolean' || row.code != null && (typeof row.code !== 'string' || row.code.length > 50 || /[\u0000-\u001f\u007f]/.test(row.code))) fail('Data supplier tidak valid.');
      return { id: id(row.id), version: integer(row.version, 'Versi supplier'), name: text(row.name, 'Nama supplier', 150), code: row.code ?? '', is_active: row.is_active !== false };
    }),
    recipes: list(input.recipes ?? [], 'Resep', 10000), recipe_versions: list(input.recipe_versions ?? [], 'Versi resep', 50000), balances };
  uniqueRows(result.suppliers, 'id', 'Supplier');
  return freezeInventoryValue(result);
}
function iso(value, label) {
  if (typeof value === 'number' && Number.isSafeInteger(value) && Number.isFinite(value)) value = new Date(value).toISOString();
  const match = typeof value === 'string' && /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d):(\d\d)(?:\.(\d{1,6}))?(Z|[+-]\d\d:\d\d)$/.exec(value);
  if (!match || !Number.isFinite(Date.parse(value))) fail(`${label} harus waktu ISO8601 yang valid.`);
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number);
  const calendar = new Date(0); calendar.setUTCFullYear(year, month - 1, day);
  if (!year || month < 1 || month > 12 || day < 1 || calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59) fail(`${label} tidak valid.`);
  const micros = (match[7] ?? '').padEnd(6, '0');
  return `${new Date(value).toISOString().slice(0, -1)}${micros.slice(3)}Z`;
}
function uuid(value, label = 'ID dokumen') { if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) fail(`${label} harus UUID.`); return value.toLowerCase(); }
export function validateInventorySetup(input, { outletId, actorId, sessionRef, now, allowDisabled = false, historical = false } = {}) {
  const setup = normalizeInventorySetup(input);
  if (outletId != null && setup.outlet_id !== outletId) fail('Konfigurasi berasal dari outlet berbeda.');
  if (!allowDisabled && !setup.enabled) fail('Inventori v2 belum diaktifkan.');
  if (setup.enabled) {
    if (!setup.snapshot_id) fail('Snapshot inventori belum tersedia.');
    if (actorId != null && setup.actor_id !== actorId) fail('Pelaku snapshot inventori tidak sesuai.');
    if (sessionRef != null && setup.session_ref !== sessionRef) fail('Sesi snapshot inventori tidak sesuai.');
    const issued = iso(setup.issued_at, 'Waktu snapshot'), until = iso(setup.create_until, 'Masa berlaku snapshot');
    if (until < issued || !historical && now != null && iso(now, 'Waktu sekarang') > until) fail('Snapshot inventori kedaluwarsa. Hubungkan internet dan muat ulang.');
  }
  recipeCatalog(setup);
  return setup;
}

/** Canonical immutable wire document. Never read live catalog again when retrying this result. */
export function normalizeDoc(input, setupInput, options = {}) {
  object(input, 'Dokumen inventori');
  const setup = validateInventorySetup(setupInput, { ...options, outletId: input.outlet_id });
  if (input.version !== 2 || input.snapshot_id !== setup.snapshot_id || input.config_version !== setup.config_version) fail('Versi snapshot inventori tidak sesuai.');
  const kinds = ['purchase', 'receive', 'opening', 'count', 'return', 'correction', 'payment', 'production', 'sale', 'refund', 'reversal'];
  if (!kinds.includes(input.kind)) fail('Jenis dokumen inventori tidak valid.');
  const created = iso(input.created_at, 'Waktu pembuatan'), effective = iso(input.effective_at, 'Waktu efektif');
  if (!options.historical && (created < iso(setup.issued_at, 'Waktu snapshot') || created > iso(setup.create_until, 'Masa berlaku snapshot'))) fail('Waktu dokumen di luar snapshot.');
  const kind = input.kind;
  const result = { version: 2, outlet_id: setup.outlet_id, document_id: uuid(input.document_id), kind,
    snapshot_id: setup.snapshot_id, config_version: setup.config_version, created_at: created, effective_at: effective };
  for (const key of ['reference_id', 'supplier_id']) if (input[key] != null) result[key] = uuid(input[key], key);
  for (const key of ['sale_id', 'order_id']) if (input[key] != null) result[key] = id(input[key], key);
  if (['receive', 'return', 'correction', 'payment', 'reversal', 'refund'].includes(kind) && !result.reference_id) fail('Referensi dokumen sumber diperlukan.');
  if (input.invoice_number != null) result.invoice_number = text(input.invoice_number, 'Nomor faktur', 100);
  if (['purchase', 'correction'].includes(kind) && !result.invoice_number) fail('Nomor faktur diperlukan.');
  if (input.supplier_id != null && !setup.suppliers.some(row => row.id === input.supplier_id && row.is_active)) fail('Supplier aktif tidak ditemukan.');
  if (input.due_date != null) {
    if (typeof input.due_date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(input.due_date)) fail('Tanggal jatuh tempo tidak valid.');
    iso(`${input.due_date}T00:00:00Z`, 'Tanggal jatuh tempo'); result.due_date = input.due_date;
  }
  if (input.reason != null) result.reason = text(input.reason, 'Alasan', 1000);
  if (['opening', 'count', 'return', 'correction', 'reversal'].includes(kind) && !result.reason) fail('Alasan dokumen diperlukan.');
  const items = new Map(setup.items.map(item => [item.product_id, item]));
  result.lines = list(input.lines ?? [], 'Baris dokumen').map(row => {
    object(row, 'Baris dokumen'); sameOutlet(row, setup.outlet_id);
    const item = items.get(id(row.product_id, 'Produk'));
    if (!item) fail('Barang inventori tidak ditemukan.');
    const fromSource = ['receive', 'return', 'refund'].includes(kind);
    let converted;
    if (fromSource) {
      if (!setup.units.some(unit => unit.id === row.unit_id) && !options.sourceDocument) fail('Satuan sumber tidak ditemukan.');
      const quantity = normalizeInventoryDecimal(row.qty, { signed: false });
      const conversion = normalizeInventoryDecimal(row.conversion, { positive: true });
      const baseQty = bounded(roundInventoryRatio(parseInventoryDecimal(quantity) * parseInventoryDecimal(conversion), INVENTORY_SCALE));
      if (parseInventoryDecimal(quantity) > 0n && baseQty <= 0n) fail('Jumlah dasar terlalu kecil untuk presisi 6.');
      converted = { qty: quantity, unit_id: row.unit_id, conversion, base_unit_id: item.base_unit_id, base_qty: formatInventoryDecimal(baseQty) };
      if (options.sourceDocument) {
        sameOutlet(options.sourceDocument, setup.outlet_id);
        if (options.sourceDocument.document_id !== result.reference_id) fail('Dokumen sumber tidak sesuai.');
        const original = options.sourceDocument.lines?.find(entry => entry.id === row.source_line_id);
        if (!original || original.product_id !== row.product_id || original.unit_id !== row.unit_id || normalizeInventoryDecimal(original.conversion, { positive: true }) !== conversion) fail('Konversi/baris sumber tidak cocok.');
      }
    } else converted = convertInventoryQuantity(row.qty, row.unit_id, item, setup.units);
    const quantity = parseInventoryDecimal(converted.qty, { signed: false });
    if (!['opening', 'count', 'production'].includes(kind) && quantity <= 0n) fail('Jumlah baris harus lebih dari nol.');
    if (normalizeInventoryDecimal(row.conversion, { positive: true }) !== converted.conversion) fail('Konversi dokumen berbeda dari snapshot.');
    const line = { id: uuid(row.id, 'ID baris'), product_id: item.product_id, qty: converted.qty, unit_id: row.unit_id, conversion: converted.conversion };
    if (row.source_line_id != null) line.source_line_id = uuid(row.source_line_id, 'Baris sumber');
    if (['receive', 'return'].includes(kind) && !line.source_line_id) fail('Baris sumber diperlukan.');
    if (['purchase', 'opening', 'correction'].includes(kind)) line.unit_cost = normalizeInventoryDecimal(row.unit_cost, { signed: false });
    else if (own(row, 'unit_cost')) fail('Dokumen ini tidak boleh mengubah HPP.');
    if (['opening', 'count'].includes(kind)) line.expected_qty = normalizeInventoryDecimal(row.expected_qty);
    else if (own(row, 'expected_qty')) fail('Baseline tidak berlaku untuk dokumen ini.');
    if (own(row, 'received_qty')) {
      if (!['purchase', 'correction'].includes(kind)) fail('Jumlah diterima hanya untuk faktur.');
      line.received_qty = normalizeInventoryDecimal(row.received_qty, { signed: false });
      if (parseInventoryDecimal(line.received_qty) > quantity) fail('Jumlah diterima melebihi pesanan.');
      convertInventoryQuantity(line.received_qty, row.unit_id, item, setup.units);
    }
    if (own(row, 'role')) {
      if (kind !== 'production' || !['item', 'input', 'output', 'waste'].includes(row.role)) fail('Peran baris tidak valid.');
      line.role = row.role;
    }
    if (row.selected_extras != null) line.selected_extras = list(row.selected_extras, 'Ekstra terpilih', 100).map(extra => ({ extra_group_id: id(extra.extra_group_id), option_name: text(extra.option_name, 'Pilihan ekstra', 120) }));
    return line;
  }).sort((a, b) => a.id < b.id ? -1 : 1);
  uniqueRows(result.lines, 'id', 'Baris dokumen');
  if (!['payment', 'reversal', 'production'].includes(kind) && !result.lines.length) fail('Baris dokumen kosong.');
  if (['payment', 'reversal'].includes(kind) && result.lines.length) fail('Dokumen ini tidak menerima baris stok.');
  if (['opening', 'count'].includes(kind)) uniqueRows(result.lines, 'product_id', 'Produk hitungan');
  for (const key of ['discount', 'tax', 'freight']) result[key] = normalizeInventoryMoney(input[key] ?? 0);
  if (input.tax_recoverable != null && typeof input.tax_recoverable !== 'boolean') fail('Status pajak tidak valid.');
  result.tax_recoverable = input.tax_recoverable === true;
  if (!['purchase', 'correction'].includes(kind) && (result.discount || result.tax || result.freight || result.tax_recoverable)) fail('Penyesuaian faktur tidak berlaku untuk dokumen ini.');
  if (input.payment != null) {
    object(input.payment, 'Pembayaran');
    if (!['purchase', 'correction', 'payment'].includes(kind) || !['cash', 'bank', 'card', 'other'].includes(input.payment.method)) fail('Pembayaran tidak valid.');
    const amount = normalizeInventoryMoney(input.payment.amount); if (!amount) fail('Nominal pembayaran harus lebih dari nol.');
    const reference = input.payment.reference ?? '';
    if (typeof reference !== 'string' || reference.length > 100 || /[\u0000-\u001f\u007f]/.test(reference)) fail('Referensi pembayaran tidak valid.');
    result.payment = { amount, method: input.payment.method, reference };
    if (own(input.payment, 'direction')) {
      if (!['in', 'out'].includes(input.payment.direction) || input.payment.direction === 'in' && (kind !== 'payment' || input.payment.method === 'cash')) fail('Refund pemasok masuk harus berupa pembayaran rekening/kartu/sumber lain yang dikonfirmasi server.');
      result.payment.direction = input.payment.direction;
    }
    if (input.payment.shift_id != null) result.payment.shift_id = uuid(input.payment.shift_id, 'Shift kasir');
    if (result.payment.method === 'cash' && !result.payment.shift_id) fail('Shift kasir diperlukan untuk pembayaran tunai.');
  }
  if (kind === 'payment' && !result.payment) fail('Pembayaran diperlukan.');
  if (input.recipe != null) {
    object(input.recipe, 'Snapshot resep');
    const catalog = recipeCatalog(setup), key = `${id(input.recipe.id)}:${integer(input.recipe.version, 'Versi resep')}`;
    const recipe = catalog.byVersion.get(key);
    const submitted = recipeCatalog({ ...setup, recipes: [input.recipe.snapshot], recipe_versions: [] }).byVersion.get(key);
    if (!setup.recipes_enabled || !recipe || !submitted || inventorySignature(recipe) !== inventorySignature(submitted)) fail('Snapshot resep tidak sesuai versi tersimpan.');
    result.recipe = { id: recipe.id, version: recipe.version, snapshot: recipe };
  }
  if (input.consumption != null) result.consumption = list(input.consumption, 'Konsumsi resep').map(row => {
    const item = items.get(id(row.product_id)); if (!item || item.consumption_mode !== 'stock') fail('Konsumsi harus barang stok.');
    const recipeId = row.recipe_id == null ? null : id(row.recipe_id), version = row.recipe_version == null ? null : integer(row.recipe_version, 'Versi resep');
    if ((recipeId === null) !== (version === null) || recipeId !== null && !recipeCatalog(setup).byVersion.has(`${recipeId}:${version}`)) fail('Versi konsumsi resep tidak ditemukan.');
    return { product_id: item.product_id, qty: normalizeInventoryDecimal(row.qty, { positive: true }), recipe_id: recipeId, recipe_version: version };
  });
  if (input.production != null) {
    if (kind !== 'production') fail('Data produksi tidak berlaku.');
    result.production = { planned_qty: normalizeInventoryDecimal(input.production.planned_qty, { positive: true }), actual_qty: normalizeInventoryDecimal(input.production.actual_qty, { signed: false }), waste_qty: normalizeInventoryDecimal(input.production.waste_qty, { signed: false }) };
  }
  if (kind === 'production' && (!result.production || !result.recipe)) fail('Produksi memerlukan resep dan hasil aktual.');
  if (kind === 'refund') {
    if (!['return_stock', 'prepared_waste', 'no_return'].includes(input.disposition)) fail('Perlakuan persediaan refund harus dipilih.');
    result.disposition = input.disposition;
  }
  if (['purchase', 'correction'].includes(kind)) {
    const allocation = inventoryInvoiceAllocation(result);
    if (result.payment && result.payment.amount > allocation.invoice_total) fail('Pembayaran melebihi total faktur.');
  }
  if (kind === 'sale') {
    const planned = buildInventorySalePlan(result.lines, setup).consumption;
    if (result.consumption && inventorySignature([...result.consumption].sort((a, b) => `${a.product_id}:${a.recipe_id}` < `${b.product_id}:${b.recipe_id}` ? -1 : 1)) !== inventorySignature(planned)) fail('Konsumsi penjualan berbeda dari resep tersimpan.');
    result.consumption = planned;
  }
  return freezeInventoryValue(result);
}
export const normalizeInventoryDocument = normalizeDoc;

export function inventoryInvoiceAllocation(doc) {
  const weighted = doc.lines.map(line => ({ id: line.id }));
  // Gross is rounded once, not once per line. Weights retain exact qty6*cost6 below.
  const exact = doc.lines.map(line => ({ id: line.id, value: parseInventoryDecimal(line.qty) * parseInventoryDecimal(line.unit_cost, { signed: false }) }));
  const grossBig = roundInventoryRatio(exact.reduce((sum, row) => sum + row.value, 0n), INVENTORY_SCALE * INVENTORY_SCALE);
  if (grossBig > 1000000000000n) fail('Total faktur melebihi batas.');
  const gross = Number(grossBig), discount = normalizeInventoryMoney(doc.discount ?? 0), tax = normalizeInventoryMoney(doc.tax ?? 0), freight = normalizeInventoryMoney(doc.freight ?? 0);
  if (discount > gross) fail('Diskon melebihi nilai barang.');
  const invoice = normalizeInventoryMoney(gross - discount + tax + freight);
  const capital = normalizeInventoryMoney(gross - discount + (doc.tax_recoverable ? 0 : tax) + freight);
  // Exact integer weights can exceed cost6 range, so use the shared BigInt allocator directly.
  const weights = exact.some(row => row.value > 0n) ? exact : doc.lines.map(line => ({ id: line.id, value: parseInventoryDecimal(line.qty) * parseInventoryDecimal(line.conversion) }));
  const allocate = amount => {
    const sum = weights.reduce((value, row) => value + row.value, 0n); if (!sum && amount) fail('Bobot faktur kosong.');
    const rows = weights.map(row => ({ id: row.id, amount: sum ? BigInt(amount) * row.value / sum : 0n, remainder: sum ? BigInt(amount) * row.value % sum : 0n }));
    let left = BigInt(amount) - rows.reduce((value, row) => value + row.amount, 0n);
    const sorted = [...rows].sort((a, b) => a.remainder === b.remainder ? a.id < b.id ? -1 : 1 : a.remainder > b.remainder ? -1 : 1);
    for (let i = 0; left > 0n; i++, left--) sorted[i].amount++;
    return new Map(rows.map(row => [row.id, Number(row.amount)]));
  };
  const grossRows = allocate(gross), invoiceRows = allocate(invoice), capitalRows = allocate(capital);
  return freezeInventoryValue({ gross, invoice_total: invoice, capitalized_total: capital,
    lines: weighted.map(row => ({ id: row.id, gross: grossRows.get(row.id), invoice_value: invoiceRows.get(row.id), capitalized_value: capitalRows.get(row.id) })) });
}

/** Integer-Rupiah allocation with cost6 weights; totals remain exact. */
export function allocateInventoryMoney(total, rows) {
  const amount = BigInt(normalizeInventoryMoney(total));
  list(rows, 'Alokasi', 1000); if (!rows.length) fail('Alokasi kosong.'); uniqueRows(rows, 'id', 'Alokasi');
  const prepared = rows.map(row => ({ id: row.id, weight: parseInventoryDecimal(row.weight, { signed: false }), amount: 0n, remainder: 0n }));
  const sum = prepared.reduce((value, row) => value + row.weight, 0n);
  if (!sum) { if (amount) fail('Bobot alokasi harus lebih dari nol.'); return prepared.map(row => ({ id: row.id, amount: 0 })); }
  let remaining = amount;
  for (const row of prepared) { row.amount = amount * row.weight / sum; row.remainder = amount * row.weight % sum; remaining -= row.amount; }
  const ranked = [...prepared].sort((a, b) => a.remainder === b.remainder ? a.id < b.id ? -1 : a.id > b.id ? 1 : 0 : a.remainder > b.remainder ? -1 : 1);
  for (let i = 0; remaining > 0n; i++, remaining--) ranked[i].amount++;
  return prepared.map(row => ({ id: row.id, amount: Number(row.amount) }));
}

function recipeCatalog(setup) {
  const items = new Map(setup.items.map(item => [item.product_id, item]));
  const active = new Map(), byVersion = new Map();
  for (const row of [...setup.recipes, ...setup.recipe_versions]) {
    object(row, 'Resep'); sameOutlet(row, setup.outlet_id);
    const productId = id(row.product_id, 'Produk resep'), recipeId = id(row.id, 'Resep');
    const version = integer(row.version, 'Versi resep');
    if (typeof row.is_active !== 'boolean') fail('Status resep tidak valid.');
    if (!items.has(productId)) fail('Produk resep tidak ditemukan.');
    const components = rows => list(rows, 'Komponen resep').map(component => {
        object(component, 'Komponen resep');
        const item = items.get(id(component.product_id, 'Komponen'));
        if (!item) fail('Komponen resep tidak ditemukan.');
        if (!setup.units.some(unit => unit.id === component.unit_id)) fail('Satuan komponen resep tidak ditemukan.');
        // Recipe versions freeze their factors. A later pack-size edit cannot
        // rebase old recipe consumption or invalidate archived history.
        const conversion = { qty: normalizeInventoryDecimal(component.qty, { positive: true }),
          conversion: normalizeInventoryDecimal(component.conversion, { positive: true }) };
        const waste = parseInventoryDecimal(component.waste_percent, { signed: false });
        if (waste > 100n * INVENTORY_SCALE) fail('Susut resep harus 0–100%.');
        return { product_id: item.product_id, qty: conversion.qty, unit_id: component.unit_id, conversion: conversion.conversion, waste_percent: formatInventoryDecimal(waste) };
      });
    const recipe = { id: recipeId, version, product_id: productId, name: text(row.name, 'Nama resep', 150),
      yield_qty: normalizeInventoryDecimal(row.yield_qty, { positive: true }), is_active: row.is_active === true,
      components: components(row.components), modifiers: list(row.modifiers ?? [], 'Modifier resep', 100).map(modifier => ({
        extra_group_id: id(modifier.extra_group_id, 'Grup ekstra'), option_name: text(modifier.option_name, 'Pilihan ekstra', 120), components: components(modifier.components),
      })) };
    const modifierKeys = new Set();
    for (const modifier of recipe.modifiers) {
      const key = `${modifier.extra_group_id}:${modifier.option_name}`;
      if (modifierKeys.has(key) || !modifier.components.length) fail('Modifier resep duplikat atau kosong.');
      modifierKeys.add(key);
    }
    if (!recipe.components.length) fail('Komponen resep kosong.');
    const key = `${recipeId}:${version}`;
    if (byVersion.has(key) && inventorySignature(byVersion.get(key)) !== inventorySignature(recipe)) fail('Versi resep memiliki isi berbeda.');
    byVersion.set(key, recipe);
    if (setup.recipes.includes(row) && recipe.is_active) {
      if (active.has(productId)) fail('Produk memiliki lebih dari satu resep aktif.');
      active.set(productId, recipe);
    }
  }
  const visit = (productId, path) => {
    if (path.has(productId)) fail('Siklus resep tidak diizinkan.');
    const recipe = active.get(productId); if (!recipe) return;
    if (path.size >= 30) fail('Resep terlalu dalam.');
    const next = new Set(path); next.add(productId);
    for (const component of [...recipe.components, ...recipe.modifiers.flatMap(modifier => modifier.components)]) visit(component.product_id, next);
  };
  for (const productId of active.keys()) visit(productId, new Set());
  return { items, active, byVersion };
}
export function validateInventoryRecipes(input) {
  const setup = normalizeInventorySetup(input), catalog = recipeCatalog(setup);
  return freezeInventoryValue([...catalog.active.values()].sort((a, b) => a.id < b.id ? -1 : 1));
}
function gcd(a, b) { while (b) { const t = a % b; a = b; b = t; } return a; }
function fraction(n, d) { const divisor = gcd(n < 0n ? -n : n, d); return { n: n / divisor, d: d / divisor }; }
function addFraction(a, b) { return fraction(a.n * b.d + b.n * a.d, a.d * b.d); }

/** Frozen leaf quantities; direct premix expands, stocked premix stops and is consumed once. */
export function buildInventorySalePlan(lines, input) {
  const setup = normalizeInventorySetup(input);
  if (!setup.enabled) fail('Inventori belum diaktifkan.');
  const catalog = recipeCatalog(setup);
  list(lines, 'Baris penjualan'); if (!lines.length) fail('Baris penjualan kosong.'); uniqueRows(lines, 'id', 'Baris penjualan');
  let nodes = 0;
  const groups = lines.map(line => {
    object(line, 'Baris penjualan'); sameOutlet(line, setup.outlet_id);
    const item = catalog.items.get(id(line.product_id, 'Produk'));
    if (!item || !item.is_sellable) fail('Produk tidak dapat dijual.');
    const converted = convertInventoryQuantity(line.qty, line.unit_id ?? item.base_unit_id, item, setup.units);
    if (parseInventoryDecimal(converted.base_qty) <= 0n) fail('Jumlah penjualan harus lebih dari nol.');
    const leaves = new Map(), refs = new Map();
    const selectedExtras = list(line.selected_extras ?? [], 'Ekstra terpilih', 100).map(extra => ({ extra_group_id: id(extra.extra_group_id), option_name: text(extra.option_name, 'Pilihan ekstra', 120) }));
    if (new Set(selectedExtras.map(extra => `${extra.extra_group_id}:${extra.option_name}`)).size !== selectedExtras.length) fail('Ekstra terpilih duplikat.');
    const rootRecipe = catalog.active.get(item.product_id);
    const expand = (productId, amount, path, forceRecipe = false) => {
      if (++nodes > 10000 || path.size > 30) fail('Rencana resep terlalu besar.');
      if (path.has(productId)) fail('Siklus resep tidak diizinkan.');
      const target = catalog.items.get(productId);
      if (!target) fail('Komponen resep tidak ditemukan.');
      if (target.consumption_mode === 'stock' && !forceRecipe) {
        leaves.set(productId, addFraction(leaves.get(productId) ?? { n: 0n, d: 1n }, amount)); return;
      }
      if (!setup.recipes_enabled) fail('Resep inventori belum diaktifkan.');
      const recipe = catalog.active.get(productId);
      if (!recipe) fail('Resep aktif belum tersedia.');
      if (line.recipe_versions?.[recipe.id] != null && line.recipe_versions[recipe.id] !== recipe.version) fail('Versi resep berubah.');
      refs.set(recipe.id, { id: recipe.id, version: recipe.version, snapshot: recipe });
      const next = new Set(path); next.add(productId);
      const modifiers = productId === item.product_id ? selectedExtras.flatMap(extra => {
        const modifier = recipe.modifiers.find(row => row.extra_group_id === extra.extra_group_id && row.option_name === extra.option_name);
        return modifier?.components ?? [];
      }) : [];
      for (const component of [...recipe.components, ...modifiers]) {
        const n = amount.n * parseInventoryDecimal(component.qty) * parseInventoryDecimal(component.conversion) * (100n * INVENTORY_SCALE + parseInventoryDecimal(component.waste_percent));
        const d = amount.d * parseInventoryDecimal(recipe.yield_qty) * INVENTORY_SCALE * 100n * INVENTORY_SCALE;
        expand(component.product_id, fraction(n, d), next);
      }
    };
    expand(item.product_id, { n: parseInventoryDecimal(converted.base_qty), d: 1n }, new Set());
    const consumption = [...leaves].sort(([a], [b]) => a < b ? -1 : 1).map(([productId, amount]) => {
      const qty = bounded(roundInventoryRatio(amount.n, amount.d));
      if (qty <= 0n) fail('Konsumsi resep terlalu kecil untuk presisi 6.');
      return { product_id: productId, qty: formatInventoryDecimal(qty), recipe_id: item.consumption_mode === 'direct' ? rootRecipe?.id ?? null : null, recipe_version: item.consumption_mode === 'direct' ? rootRecipe?.version ?? null : null };
    });
    return { line_id: line.id, product_id: item.product_id, qty: converted.base_qty, unit_id: item.base_unit_id,
      consumption, recipes: [...refs.values()].sort((a, b) => a.id < b.id ? -1 : 1), selected_extras: selectedExtras };
  });
  const totals = new Map();
  for (const group of groups) for (const row of group.consumption) {
    const key = `${row.product_id}:${row.recipe_id ?? ''}:${row.recipe_version ?? ''}`;
    const previous = totals.get(key); totals.set(key, { ...row, qty: bounded((previous?.qty ?? 0n) + parseInventoryDecimal(row.qty)) });
  }
  return freezeInventoryValue({ version: 2, outlet_id: setup.outlet_id, snapshot_id: setup.snapshot_id, config_version: setup.config_version,
    groups, consumption: [...totals].sort(([a], [b]) => a < b ? -1 : 1).map(([, row]) => ({ ...row, qty: formatInventoryDecimal(row.qty) })) });
}

/** Prepared product waste never returns ingredients to stock. Refunding money is separate. */
export function buildInventoryRefundPlan(group, { qty, disposition, previously_refunded_qty = '0' }) {
  object(group, 'Snapshot penjualan');
  if (!['return_stock', 'prepared_waste', 'no_return'].includes(disposition)) fail('Perlakuan persediaan refund harus dipilih.');
  const original = parseInventoryDecimal(group.qty, { positive: true });
  const refundQty = parseInventoryDecimal(qty, { positive: true });
  const previous = parseInventoryDecimal(previously_refunded_qty, { signed: false });
  if (previous + refundQty > original) fail('Jumlah refund melebihi penjualan.');
  const rows = list(group.consumption, 'Konsumsi tersimpan').map(row => {
    const consumed = parseInventoryDecimal(row.qty, { positive: true });
    // Cumulative rounding means many partial refunds exactly equal one full return.
    const returned = roundInventoryRatio(consumed * (previous + refundQty), original) - roundInventoryRatio(consumed * previous, original);
    return { product_id: id(row.product_id), qty: formatInventoryDecimal(returned) };
  });
  return freezeInventoryValue({ version: 2, line_id: id(group.line_id), qty: formatInventoryDecimal(refundQty), disposition,
    stock_returns: disposition === 'return_stock' ? rows : [], waste: disposition === 'prepared_waste' ? rows : [], recipes: group.recipes ?? [] });
}

export function buildInventoryProductionPlan(input, setupInput) {
  object(input, 'Produksi');
  const setup = normalizeInventorySetup(setupInput), catalog = recipeCatalog(setup);
  const item = catalog.items.get(id(input.product_id)), recipe = catalog.active.get(input.product_id);
  if (!item || !recipe || !setup.enabled || !setup.recipes_enabled) fail('Resep produksi aktif tidak ditemukan.');
  if (input.recipe_id != null && input.recipe_id !== recipe.id || input.recipe_version != null && input.recipe_version !== recipe.version) fail('Versi resep produksi berubah.');
  const planned = normalizeInventoryDecimal(input.planned_qty, { positive: true }), actual = normalizeInventoryDecimal(input.actual_qty, { signed: false }), waste = normalizeInventoryDecimal(input.waste_qty, { signed: false });
  const expanded = buildInventorySalePlan([{ id: 'production', product_id: item.product_id, qty: planned, unit_id: item.base_unit_id }],
    { ...setup, items: setup.items.map(row => row.product_id === item.product_id ? { ...row, is_sellable: true, consumption_mode: 'direct' } : row) });
  const balances = new Map(setup.balances.map(row => [row.product_id, row]));
  const inputs = expanded.consumption.map(row => {
    const cost = balances.get(row.product_id)?.unit_cost ?? '0.000000';
    return { ...row, unit_cost: cost, value: roundedValue(parseInventoryDecimal(row.qty), parseInventoryDecimal(cost)) };
  });
  const total = inputs.reduce((value, row) => value + row.value, 0); normalizeInventoryMoney(total);
  const allocation = parseInventoryDecimal(actual) + parseInventoryDecimal(waste) > 0n
    ? allocateInventoryMoney(total, [{ id: 'output', weight: actual }, { id: 'waste', weight: waste }])
    : [{ id: 'output', amount: 0 }, { id: 'waste', amount: total }];
  const outputValue = allocation.find(row => row.id === 'output').amount, wasteValue = allocation.find(row => row.id === 'waste').amount;
  const unitCost = parseInventoryDecimal(actual) ? formatInventoryDecimal(roundInventoryRatio(BigInt(outputValue) * INVENTORY_SCALE * INVENTORY_SCALE, parseInventoryDecimal(actual))) : '0.000000';
  return freezeInventoryValue({ version: 2, outlet_id: setup.outlet_id, product_id: item.product_id,
    planned_qty: planned, actual_qty: actual, waste_qty: waste, yield_variance: addInventoryDecimals(actual, waste, formatInventoryDecimal(-parseInventoryDecimal(planned))), recipe: { id: recipe.id, version: recipe.version, snapshot: recipe },
    consumption: expanded.consumption, recipes: expanded.groups[0].recipes, inputs,
    output: { product_id: item.product_id, qty: actual, unit_id: item.base_unit_id, unit_cost: unitCost, value: outputValue }, waste_value: wasteValue,
    total_input_value: total });
}

/** Frozen consumed ingredient cost; missing/negative inventory remains explicitly provisional. */
export function inventorySaleCost(group, setupInput) {
  object(group, 'Grup penjualan');
  const setup = normalizeInventorySetup(setupInput), balances = new Map(setup.balances.map(row => [row.product_id, row]));
  const quantity = parseInventoryDecimal(group.qty, { positive: true });
  let total = 0n, exactCost = 0n, provisional = false;
  for (const row of list(group.consumption, 'Konsumsi penjualan')) {
    const qty = parseInventoryDecimal(row.qty, { positive: true }), balance = balances.get(id(row.product_id));
    const known = balance?.unit_cost != null;
    const cost = known ? parseInventoryDecimal(balance.unit_cost, { signed: false }) : 0n;
    provisional ||= !known || balance.provisional === true || parseInventoryDecimal(balance.qty) < qty;
    total += BigInt(roundedValue(qty, cost));
    exactCost += qty * cost;
  }
  if (total > 1000000000000n) fail('HPP penjualan melebihi batas.');
  return freezeInventoryValue({ unit_cost: formatInventoryDecimal(roundInventoryRatio(exactCost, quantity)), total_cost: Number(total), provisional });
}

const roundedValue = (qty, unitCost) => {
  const value = roundInventoryRatio(qty * unitCost, INVENTORY_SCALE * INVENTORY_SCALE);
  if (value > 1000000000000n || value < -1000000000000n) fail('Nilai mutasi melebihi batas.');
  return Number(value);
};

/** Pure local preview. The caller MUST serialize this with its durable queue write. */
export function projectInventoryDocument(cache, input, setupInput, options = {}) {
  object(cache, 'Cache');
  const sourceDocument = cache.inventoryDocumentData?.find(row => row.document_id === input.reference_id);
  const doc = normalizeDoc(input, setupInput, { historical: true, sourceDocument });
  if (doc.payment?.direction === 'in') fail('Refund pemasok masuk perlu konfirmasi server; tidak dapat dicatat melalui antrean offline.');
  const setup = normalizeInventorySetup(setupInput);
  const next = JSON.parse(JSON.stringify(cache));
  if (next.inventoryV2?.outlet_id && next.inventoryV2.outlet_id !== doc.outlet_id) fail('Cache inventori berasal dari outlet berbeda.');
  const documents = next.inventoryDocumentData ?? [];
  list(documents, 'Dokumen cache', 100000); documents.forEach(row => sameOutlet(row, doc.outlet_id));
  const signature = inventorySignature(doc);
  const existing = documents.find(row => row.document_id === doc.document_id);
  if (existing) {
    if (existing.signature !== signature) fail('ID dokumen sudah dipakai dengan isi berbeda.');
    return next;
  }
  const starting = next.inventoryV2?.balances ?? setup.balances;
  uniqueRows(starting, 'product_id', 'Saldo cache');
  const balances = new Map(starting.map(row => {
    sameOutlet(row, doc.outlet_id);
    if (!setup.items.some(item => item.product_id === row.product_id) || !Number.isSafeInteger(row.value) || Math.abs(row.value) > 1000000000000) fail('Saldo cache tidak valid.');
    return [row.product_id, { ...row, qty: normalizeInventoryDecimal(row.qty), unit_cost: normalizeInventoryDecimal(row.unit_cost, { signed: false }), revision: integer(row.revision ?? 0, 'Revisi saldo', 0) }];
  }));
  const balanceFor = productId => {
    if (!balances.has(productId)) balances.set(productId, { product_id: productId, qty: '0.000000', value: 0, unit_cost: '0.000000', provisional: false, revision: 0 });
    return balances.get(productId);
  };
  const ledger = [], itemById = new Map(setup.items.map(row => [row.product_id, row]));
  const move = (productId, qty, value, lineId, receiptCost) => {
    const before = balanceFor(productId), oldQty = parseInventoryDecimal(before.qty), afterQty = bounded(oldQty + qty);
    const afterValue = before.value + value;
    if (!Number.isSafeInteger(afterValue) || Math.abs(afterValue) > 1000000000000) fail('Nilai saldo melebihi batas.');
    const unitCost = receiptCost == null ? before.unit_cost : previewInventoryReceipt({ opening_qty: before.qty, opening_unit_cost: before.unit_cost,
      received_qty: formatInventoryDecimal(qty), received_unit_cost: receiptCost }).unit_cost;
    const provisional = before.provisional || oldQty < 0n || afterQty < 0n || afterQty === 0n && afterValue !== 0;
    balances.set(productId, { ...before, qty: formatInventoryDecimal(afterQty), value: afterValue, unit_cost: unitCost, provisional, revision: before.revision + 1 });
    ledger.push({ id: `${doc.document_id}:${lineId}`, document_id: doc.document_id, line_id: lineId, product_id: productId,
      qty: formatInventoryDecimal(qty), value, unit_cost: receiptCost ?? before.unit_cost, provisional,
      effective_at: doc.effective_at, created_at: doc.created_at, pending: true, kind: doc.kind });
  };
  const record = { ...doc, signature, invoice_total: 0, paid_total: 0, outstanding: 0, received_by_line: {}, returned_by_line: {}, status: 'posted', pending: true };
  const source = doc.reference_id ? documents.find(row => row.document_id === doc.reference_id) : null;
  if (doc.reference_id && !source) fail('Dokumen sumber belum tersedia di perangkat. Muat dokumen saat online.');
  if (source?.status === 'reversed') fail('Dokumen sumber sudah dibalik.');
  if (source && ['purchase', 'correction'].includes(source.kind)) {
    const total = inventoryInvoiceAllocation(source).invoice_total;
    source.invoice_total = total;
    source.paid_total = normalizeInventoryMoney(source.paid_total ?? source.payment?.amount ?? 0);
    if (source.paid_total > total) fail('Nilai pembayaran faktur sumber tidak valid.');
    const outstanding = total - source.paid_total;
    if (source.outstanding != null && source.outstanding !== outstanding) fail('Sisa faktur sumber tidak konsisten.');
    source.outstanding = outstanding;
  }
  if (['purchase', 'correction'].includes(doc.kind)) {
    if (doc.kind === 'correction') {
      if (!['purchase', 'correction'].includes(source.kind)) fail('Sumber koreksi harus faktur pembelian.');
      if (documents.some(row => row.reference_id === source.document_id)) fail('Faktur mempunyai dokumen turunan; muat rekonsiliasi server sebelum koreksi.');
      const previous = (next.inventoryLedgerData ?? []).filter(row => row.document_id === source.document_id);
      if (!previous.length && Object.values(source.received_by_line ?? {}).some(qty => parseInventoryDecimal(qty) > 0n)) fail('Mutasi faktur sumber belum tersedia.');
      for (const row of previous) {
        move(row.product_id, -parseInventoryDecimal(row.qty), -row.value, `reverse:${row.line_id}`);
        balances.get(row.product_id).provisional = true;
      }
      if (source.paid_total) fail('Koreksi faktur dibayar memerlukan hasil server otoritatif.');
      source.status = 'reversed';
    }
    const allocation = inventoryInvoiceAllocation(doc);
    record.invoice_total = allocation.invoice_total; record.paid_total = doc.payment?.amount ?? 0;
    record.outstanding = record.invoice_total - record.paid_total;
    for (const line of doc.lines) {
      const received = parseInventoryDecimal(line.received_qty ?? line.qty), ordered = parseInventoryDecimal(line.qty);
      record.received_by_line[line.id] = formatInventoryDecimal(received);
      if (!received) continue;
      const qty = roundInventoryRatio(received * parseInventoryDecimal(line.conversion), INVENTORY_SCALE);
      const capital = allocation.lines.find(row => row.id === line.id).capitalized_value;
      const value = Number(roundInventoryRatio(BigInt(capital) * received, ordered));
      const cost = formatInventoryDecimal(roundInventoryRatio(BigInt(capital) * INVENTORY_SCALE * INVENTORY_SCALE,
        roundInventoryRatio(ordered * parseInventoryDecimal(line.conversion), INVENTORY_SCALE)));
      move(line.product_id, qty, value, line.id, cost);
    }
    record.status = record.paid_total === record.invoice_total ? 'paid' : record.paid_total ? 'partial' : 'unpaid';
  } else if (doc.kind === 'receive' || doc.kind === 'return') {
    if (!['purchase', 'correction'].includes(source.kind)) fail('Sumber penerimaan/retur harus faktur pembelian.');
    const allocation = inventoryInvoiceAllocation(source);
    for (const line of doc.lines) {
      const original = source.lines.find(row => row.id === line.source_line_id);
      if (!original || original.product_id !== line.product_id || original.unit_id !== line.unit_id || original.conversion !== line.conversion) fail('Baris sumber tidak cocok.');
      const qty = parseInventoryDecimal(line.qty), ordered = parseInventoryDecimal(original.qty);
      source.received_by_line ??= {}; source.returned_by_line ??= {};
      const received = parseInventoryDecimal(source.received_by_line[original.id] ?? original.received_qty ?? original.qty, { signed: false });
      const returned = parseInventoryDecimal(source.returned_by_line[original.id] ?? '0', { signed: false });
      if (received > ordered || returned > received) fail('Jumlah dokumen sumber tidak konsisten.');
      const previous = doc.kind === 'receive' ? received : returned;
      if (doc.kind === 'receive' && previous + qty > ordered || doc.kind === 'return' && previous + qty > received) fail('Jumlah melebihi sisa baris sumber.');
      const capital = BigInt(allocation.lines.find(row => row.id === original.id).capitalized_value);
      const value = Number(roundInventoryRatio(capital * (previous + qty), ordered) - roundInventoryRatio(capital * previous, ordered));
      const baseQty = roundInventoryRatio(qty * parseInventoryDecimal(line.conversion), INVENTORY_SCALE);
      const cost = formatInventoryDecimal(roundInventoryRatio(capital * INVENTORY_SCALE * INVENTORY_SCALE,
        roundInventoryRatio(ordered * parseInventoryDecimal(line.conversion), INVENTORY_SCALE)));
      move(line.product_id, doc.kind === 'receive' ? baseQty : -baseQty, doc.kind === 'receive' ? value : -value, line.id, doc.kind === 'receive' ? cost : undefined);
      (doc.kind === 'receive' ? source.received_by_line : source.returned_by_line)[original.id] = formatInventoryDecimal(previous + qty);
    }
  } else if (doc.kind === 'opening' || doc.kind === 'count') {
    for (const line of doc.lines) {
      const before = balanceFor(line.product_id);
      if (before.qty !== line.expected_qty) fail('Stok sistem berubah selama penghitungan.');
      const qty = parseInventoryDecimal(convertInventoryQuantity(line.qty, line.unit_id, itemById.get(line.product_id), setup.units).base_qty);
      const delta = qty - parseInventoryDecimal(before.qty), cost = doc.kind === 'opening' ? line.unit_cost : before.unit_cost;
      const value = doc.kind === 'opening' ? roundedValue(qty, parseInventoryDecimal(cost)) - before.value : roundedValue(delta, parseInventoryDecimal(cost));
      move(line.product_id, delta, value, line.id);
      if (doc.kind === 'opening') balances.get(line.product_id).unit_cost = cost;
      if (doc.kind === 'count' && parseInventoryDecimal(before.unit_cost) === 0n && parseInventoryDecimal(before.qty) <= 0n && qty > 0n) balances.get(line.product_id).provisional = true;
    }
  } else if (doc.kind === 'payment') {
    if (!['purchase', 'correction'].includes(source.kind) || doc.payment.amount > source.outstanding) fail('Pembayaran melebihi sisa faktur.');
    source.paid_total += doc.payment.amount; source.outstanding -= doc.payment.amount;
    source.status = source.outstanding === 0 ? 'paid' : 'partial';
  } else if (doc.kind === 'sale') {
    const salePlan = buildInventorySalePlan(doc.lines, setupInput);
    record.sale_groups = salePlan.groups.map(group => ({ ...group, valuation: [] }));
    for (const row of doc.consumption ?? []) {
      const qty = parseInventoryDecimal(row.qty), before = balanceFor(row.product_id);
      const value = roundedValue(qty, parseInventoryDecimal(before.unit_cost));
      const affected = record.sale_groups.flatMap(group => group.consumption.filter(leaf => leaf.product_id === row.product_id && leaf.recipe_id === row.recipe_id && leaf.recipe_version === row.recipe_version).map(leaf => ({ id: group.line_id, weight: leaf.qty })));
      const allocated = allocateInventoryMoney(value, affected);
      for (const group of record.sale_groups) {
        const allocation = allocated.find(entry => entry.id === group.line_id);
        const leaf = group.consumption.find(entry => entry.product_id === row.product_id && entry.recipe_id === row.recipe_id && entry.recipe_version === row.recipe_version);
        if (allocation && leaf) group.valuation.push({ ...leaf, unit_cost: before.unit_cost, value: allocation.amount });
      }
      move(row.product_id, -qty, -value, `${row.product_id}:${row.recipe_id ?? 'stock'}`);
    }
  } else if (doc.kind === 'refund') {
    if (source.kind !== 'sale') fail('Sumber refund harus penjualan inventori.');
    const archived = next.inventorySnapshots?.[source.snapshot_id];
    if (!archived) fail('Snapshot penjualan sumber belum tersedia.');
    const sourcePlan = source.sale_groups ? { groups: source.sale_groups } : buildInventorySalePlan(source.lines, archived);
    source.refunded_by_line ??= {};
    for (const line of doc.lines) {
      const group = sourcePlan.groups.find(row => row.line_id === line.source_line_id || row.line_id === line.id);
      if (!group || group.product_id !== line.product_id) fail('Baris penjualan sumber tidak cocok.');
      const previous = source.refunded_by_line[group.line_id] ?? '0';
      const tranche = options.refundTranches?.[line.id];
      const refundQty = formatInventoryDecimal(roundInventoryRatio(parseInventoryDecimal(line.qty) * parseInventoryDecimal(line.conversion), INVENTORY_SCALE));
      if (parseInventoryDecimal(previous) + parseInventoryDecimal(refundQty) > parseInventoryDecimal(group.qty)) fail('Jumlah refund melebihi penjualan.');
      const allocationPrevious = tranche ? addInventoryDecimals(tranche.start_qty, tranche.previous_qty) : previous;
      if (tranche && parseInventoryDecimal(tranche.previous_qty) + parseInventoryDecimal(refundQty) > parseInventoryDecimal(tranche.receipt_qty)) fail('Jumlah refund melebihi bagian struk.');
      const plan = buildInventoryRefundPlan(group, { qty: formatInventoryDecimal(roundInventoryRatio(parseInventoryDecimal(line.qty) * parseInventoryDecimal(line.conversion), INVENTORY_SCALE)),
        disposition: doc.disposition, previously_refunded_qty: allocationPrevious });
      for (const row of plan.stock_returns) {
        const qty = parseInventoryDecimal(row.qty);
        const valuation = group.valuation?.find(entry => entry.product_id === row.product_id);
        if (!valuation || !Number.isSafeInteger(valuation.value) || valuation.value < 0) fail('Nilai konsumsi penjualan sumber belum tersedia.');
        const denominator = parseInventoryDecimal(group.qty, { positive: true });
        const returnedValue = Number(roundInventoryRatio(BigInt(valuation.value) * (parseInventoryDecimal(allocationPrevious) + parseInventoryDecimal(plan.qty)), denominator) -
          roundInventoryRatio(BigInt(valuation.value) * parseInventoryDecimal(allocationPrevious), denominator));
        move(row.product_id, qty, returnedValue, `${line.id}:${row.product_id}`);
      }
      source.refunded_by_line[group.line_id] = addInventoryDecimals(previous, plan.qty);
      record.waste = [...(record.waste ?? []), ...plan.waste];
    }
  } else if (doc.kind === 'production') {
    const recipe = doc.recipe;
    const plan = buildInventoryProductionPlan({ product_id: recipe.snapshot.product_id, ...doc.production,
      recipe_id: recipe.id, recipe_version: recipe.version }, { ...setup, balances: [...balances.values()] });
    if (doc.consumption && inventorySignature(doc.consumption) !== inventorySignature(plan.consumption)) fail('Konsumsi produksi berbeda dari resep tersimpan.');
    const outputLines = doc.lines.filter(line => line.role === 'output');
    if (outputLines.length > 1 || outputLines.length === 1 && (outputLines[0].product_id !== plan.product_id ||
      convertInventoryQuantity(outputLines[0].qty, outputLines[0].unit_id, itemById.get(plan.product_id), setup.units).base_qty !== plan.actual_qty)) fail('Hasil produksi tidak cocok dengan jumlah aktual.');
    const inputLines = doc.lines.filter(line => line.role === 'input');
    if (inputLines.length) {
      const submitted = inputLines.map(line => ({ product_id: line.product_id, qty: convertInventoryQuantity(line.qty, line.unit_id, itemById.get(line.product_id), setup.units).base_qty })).sort((a, b) => a.product_id < b.product_id ? -1 : 1);
      const expected = plan.inputs.map(row => ({ product_id: row.product_id, qty: row.qty })).sort((a, b) => a.product_id < b.product_id ? -1 : 1);
      if (inventorySignature(submitted) !== inventorySignature(expected)) fail('Input produksi berbeda dari resep tersimpan.');
    }
    for (const row of plan.inputs) move(row.product_id, -parseInventoryDecimal(row.qty), -row.value, `input:${row.product_id}`);
    if (parseInventoryDecimal(plan.actual_qty) > 0n) move(plan.product_id, parseInventoryDecimal(plan.actual_qty), plan.output.value, outputLines[0]?.id ?? 'output', plan.output.unit_cost);
    record.waste_value = plan.waste_value; record.yield_variance = plan.yield_variance; record.consumption = plan.consumption; record.recipe_groups = plan.recipes;
  } else if (doc.kind === 'reversal') {
    if (documents.some(row => row.reference_id === source.document_id)) fail('Dokumen mempunyai turunan; muat rekonsiliasi server sebelum pembalikan.');
    if (source.payment?.amount || source.kind === 'payment') fail('Pembalikan pembayaran memerlukan hasil server otoritatif.');
    const original = (next.inventoryLedgerData ?? []).filter(row => row.document_id === source.document_id);
    if (!original.length) fail('Mutasi dokumen sumber belum tersedia.');
    for (const row of original) {
      move(row.product_id, -parseInventoryDecimal(row.qty), -row.value, `reverse:${row.line_id}`);
      balances.get(row.product_id).provisional = true;
    }
    source.status = 'reversed';
  } else {
    fail('Jenis dokumen tidak didukung.');
  }
  if (doc.payment?.method === 'cash') next.cashFlowData = [...(next.cashFlowData ?? []), { id: doc.document_id, outlet_id: doc.outlet_id,
    shift_id: doc.payment.shift_id, type: 'OUT', amount: doc.payment.amount, description: `Pembayaran persediaan (${doc.reference_id ?? doc.document_id})`, created_at: doc.created_at, inventory_document_id: doc.document_id }];
  next.inventoryV2 = { ...(next.inventoryV2 ?? setup), balances: [...balances.values()], local_preview: true };
  next.inventorySnapshots = { ...(next.inventorySnapshots ?? {}), [setup.snapshot_id]: setup };
  next.inventoryDocumentData = [...documents, record]; next.inventoryLedgerData = [...(next.inventoryLedgerData ?? []), ...ledger];
  const touched = new Set(ledger.map(row => row.product_id));
  next.prodData = (next.prodData ?? []).map(product => touched.has(product.id) ? { ...product,
    stock: Number(balances.get(product.id).qty), buy_price: Number(balances.get(product.id).unit_cost),
    inventory_qty: balances.get(product.id).qty, inventory_unit_cost: balances.get(product.id).unit_cost,
    inventory_provisional: balances.get(product.id).provisional } : product);
  return next;
}

/** MD5 is used only for deterministic SQL-compatible identifiers, never authentication. */
function inventoryIdDigest(ascii) {
  if (!/^[\x00-\x7f]*$/.test(ascii) || ascii.length > 1024) fail('Bahan ID tidak valid.');
  const bytes = [...ascii].map(char => char.charCodeAt(0)), bitLength = bytes.length * 8;
  bytes.push(128); while (bytes.length % 64 !== 56) bytes.push(0);
  for (let i = 0; i < 8; i++) bytes.push(i < 4 ? bitLength >>> (8 * i) & 255 : 0);
  const shifts = [7,12,17,22, 5,9,14,20, 4,11,16,23, 6,10,15,21];
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let offset = 0; offset < bytes.length; offset += 64) {
    const words = Array.from({ length: 16 }, (_, i) => bytes[offset+i*4] | bytes[offset+i*4+1]<<8 | bytes[offset+i*4+2]<<16 | bytes[offset+i*4+3]<<24);
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++) {
      let f, g;
      if (i < 16) { f = b & c | ~b & d; g = i; }
      else if (i < 32) { f = d & b | ~d & c; g = (5*i+1)%16; }
      else if (i < 48) { f = b ^ c ^ d; g = (3*i+5)%16; }
      else { f = c ^ (b | ~d); g = 7*i%16; }
      const sum = (a + f + words[g] + Math.floor(Math.abs(Math.sin(i+1))*4294967296)) >>> 0;
      const shift = shifts[Math.floor(i/16)*4+i%4], rotated = (sum << shift | sum >>> (32-shift)) >>> 0;
      a = d; d = c; c = b; b = (b + rotated) >>> 0;
    }
    a0 = (a0+a)>>>0; b0 = (b0+b)>>>0; c0 = (c0+c)>>>0; d0 = (d0+d)>>>0;
  }
  return [a0,b0,c0,d0].flatMap(word => [0,8,16,24].map(shift => (word>>>shift&255).toString(16).padStart(2,'0'))).join('');
}
export function inventoryRefundDocumentId(refundId, cartIndex) {
  id(refundId, 'Refund'); integer(cartIndex, 'Indeks baris', 0);
  const hex = inventoryIdDigest(`inventory-refund:${refundId}:${cartIndex}`);
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}

/** Mirrors server REFUND_APPLY derivation; never creates another financial refund/task. */
export function projectInventoryRefund(cache, payload, sale) {
  object(cache, 'Cache'); object(payload, 'Refund'); object(sale, 'Penjualan sumber');
  const cart = sale.cart_data ?? sale.cartData;
  if (!Array.isArray(cart)) fail('Baris penjualan sumber tidak tersedia.');
  const selected = list(payload.lines, 'Baris refund');
  const marked = selected.filter(row => cart[row.index]?._voraInventory?.version === 2);
  if (!marked.length) return cache;
  if (payload.sale_id !== sale.id || payload.outlet_id != null && payload.outlet_id !== sale.outlet_id || cache.inventoryV2?.outlet_id && cache.inventoryV2.outlet_id !== sale.outlet_id) fail('Outlet/penjualan refund tidak sesuai.');
  const disposition = payload.inventory_disposition ?? (payload.return_stock ? 'return_stock' : 'no_return');
  if (!['return_stock','prepared_waste','no_return'].includes(disposition)) fail('Perlakuan persediaan refund tidak valid.');
  const indices = new Set(); let next = JSON.parse(JSON.stringify(cache));
  const refundSignature = inventorySignature({ ...payload, lines: payload.lines.map(row => cart[row.index]?._voraUnit
    ? { ...row, qty: normalizeInventoryDecimal(String(row.qty), { positive: true }) } : row) });
  const previousProof = (next.inventoryRefundProofs ?? []).find(entry => entry.refund_id === payload.id);
  if (previousProof) {
    if (previousProof.signature !== refundSignature) fail('ID refund sudah dipakai dengan isi berbeda.');
    return next;
  }
  for (const row of marked) {
    integer(row.index, 'Indeks baris', 0);
    if (indices.has(row.index)) fail('Baris refund duplikat.'); indices.add(row.index);
    const item = cart[row.index], marker = item._voraInventory;
    if (item._voraUnit) parseInventoryDecimal(String(row.qty), { positive: true });
    else integer(row.qty, 'Jumlah refund');
    const inBase = qty => {
      const decimal = normalizeInventoryDecimal(String(qty), { signed: false });
      return item._voraUnit ? multiplyInventoryDecimals(decimal, item._voraUnit.conversion) : decimal;
    };
    const documentId = inventoryRefundDocumentId(payload.id, row.index);
    if ((next.inventoryDocumentData ?? []).some(doc => doc.document_id === documentId)) continue;
    const source = (next.inventoryDocumentData ?? []).find(doc => doc.document_id === marker.document_id);
    const snapshot = source && next.inventorySnapshots?.[source.snapshot_id];
    const original = source?.lines?.find(line => line.id === marker.line_id);
    if (!source || !snapshot || !original || !source.sale_groups) {
      const key = `${payload.id}:${row.index}`;
      next.inventoryReconciliationPending ??= [];
      if (!next.inventoryReconciliationPending.some(entry => entry.key === key)) next.inventoryReconciliationPending.push({ key, refund_id: payload.id,
        sale_id: sale.id, cart_index: row.index, document_id: documentId, disposition, reason: 'source_missing', pending: true });
      const touched = new Set([item.id, ...(marker.group?.consumption ?? []).map(entry => entry.product_id)]);
      if (next.inventoryV2) next.inventoryV2.balances = (next.inventoryV2.balances ?? []).map(balance => touched.has(balance.product_id) ? { ...balance, provisional: true } : balance);
      continue;
    }
    const refund = { version: 2, outlet_id: sale.outlet_id, document_id: documentId, kind: 'refund',
      snapshot_id: source.snapshot_id, config_version: source.config_version, created_at: payload.occurred_at,
      effective_at: payload.occurred_at, reference_id: source.document_id, sale_id: sale.id, disposition,
      lines: [{ id: marker.line_id, source_line_id: marker.line_id, product_id: original.product_id,
        qty: inBase(row.qty), unit_id: original.unit_id, conversion: original.conversion }] };
    const allocation = item._voraInventoryCostAllocation;
    let refundTranches;
    if (allocation != null) {
      object(allocation, 'Alokasi HPP struk');
      const group = source.sale_groups.find(entry => entry.line_id === marker.line_id);
      const sourceQty = parseInventoryDecimal(allocation.source_qty, { positive: true });
      const start = parseInventoryDecimal(allocation.start_qty, { signed: false });
      const receiptQty = parseInventoryDecimal(allocation.qty, { positive: true });
      const sourceCost = normalizeInventoryMoney(allocation.source_cost), amount = normalizeInventoryMoney(allocation.amount);
      const storedCost = group?.valuation?.reduce((sum, entry) => sum + normalizeInventoryMoney(entry.value), 0);
      if (allocation.version !== 1 || !group || sourceQty !== parseInventoryDecimal(group.qty) || receiptQty !== parseInventoryDecimal(inBase(item.qty)) ||
        start + receiptQty > sourceQty || sourceCost !== storedCost || amount !== Number(roundInventoryRatio(BigInt(sourceCost) * (start + receiptQty), sourceQty) - roundInventoryRatio(BigInt(sourceCost) * start, sourceQty))) fail('Alokasi HPP struk tidak sesuai sumber tersimpan.');
      const previousQty = inBase(sale.refunded_quantities?.[row.index] ?? '0');
      if (parseInventoryDecimal(previousQty) + parseInventoryDecimal(inBase(row.qty)) > receiptQty) fail('Jumlah refund melebihi bagian struk.');
      refundTranches = { [marker.line_id]: { start_qty: formatInventoryDecimal(start), previous_qty: previousQty, receipt_qty: formatInventoryDecimal(receiptQty) } };
    }
    next = projectInventoryDocument(next, refund, snapshot, { refundTranches });
  }
  next.inventoryRefundProofs = [...(next.inventoryRefundProofs ?? []), { refund_id: payload.id, signature: refundSignature }];
  return next;
}
