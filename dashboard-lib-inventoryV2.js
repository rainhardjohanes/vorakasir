/** Inventory setup and decimal functions shared with the multi-unit editor. */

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

export function parseQuantity(input, options = {}) {
  if (typeof input !== 'string' || (input.includes(',') && input.includes('.'))) fail('Jumlah harus menggunakan satu pemisah desimal.');
  return normalizeInventoryDecimal(input.trim().replace(',', '.'), options);
}

export function roundInventoryRatio(numerator, denominator) {
  if (typeof numerator !== 'bigint' || typeof denominator !== 'bigint' || denominator <= 0n) fail('Rasio tidak valid.');
  const sign = numerator < 0n ? -1n : 1n;
  const magnitude = numerator < 0n ? -numerator : numerator;
  return sign * (magnitude / denominator + (magnitude % denominator * 2n >= denominator ? 1n : 0n));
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
