import { baseQuantityFromUnitSnapshot } from './dashboard-multi-unit-core.js';
import { parseInventoryDecimal, roundInventoryRatio } from './dashboard-lib-inventoryV2.js';

const validAmount = value => Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000_000_000;
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasInventory = item => item._voraInventory != null || item._voraUnit != null || item._voraInventoryCostAllocation != null;

// Match the frozen receipt signature emitted by Android; JSONB may reorder object keys.
function signature(items) {
  return JSON.stringify(items.map(item => {
    const row = [item.id, item.qty, item.price, item.buyPrice ?? null, !!item.isPayment];
    if (item._voraInventory) {
      const frozen = { inventory: item._voraInventory, allocation: item._voraInventoryCostAllocation ?? null };
      row.push(JSON.stringify(frozen, (_, value) => isRecord(value)
        ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
        : value));
    }
    return row;
  }));
}

function parseBaseQuantity(item, sold) {
  if (!item._voraUnit && !Number.isSafeInteger(Number(sold))) throw new Error('Jumlah satuan dasar tidak valid.');
  const quantity = item._voraUnit ? baseQuantityFromUnitSnapshot(item._voraUnit, String(sold)) : String(sold);
  return parseInventoryDecimal(quantity, { signed: false });
}

function proratedCost(cost, sourceQty, start, qty) {
  const cumulative = end => roundInventoryRatio(BigInt(cost) * end, sourceQty);
  return Number(cumulative(start + qty) - cumulative(start));
}

// Quantities and the cost of the original inventory movement are immutable.
// Split receipts store a slice and its original offset so rounding balances.
function inventoryCostSource(item) {
  const marker = item?._voraInventory;
  if (marker?.version !== 2 || !isRecord(marker.group) || !isRecord(marker.cost) ||
      typeof marker.cost.provisional !== 'boolean' || !validAmount(marker.cost.total_cost)) return null;
  if (item._voraUnit && (item._voraUnit.product_id !== item.id || marker.group.product_id !== item.id ||
      marker.group.unit_id !== item._voraUnit.base_unit_id)) return null;
  try {
    const cost = marker.cost.total_cost;
    const sourceQty = parseInventoryDecimal(marker.group.qty, { positive: true });
    if (item._voraUnit && parseInventoryDecimal(item._voraUnit.base_qty, { positive: true }) !== sourceQty) return null;
    parseInventoryDecimal(marker.cost.unit_cost, { signed: false });
    const qty = parseBaseQuantity(item, item.qty);
    const slice = item._voraInventoryCostAllocation;
    const start = slice == null ? 0n : parseInventoryDecimal(slice.start_qty, { signed: false });
    if (qty <= 0n || start + qty > sourceQty) return null;
    if (slice == null) {
      if (qty !== sourceQty) return null;
    } else if (slice.version !== 1 || slice.source_cost !== cost ||
        parseInventoryDecimal(slice.source_qty, { positive: true }) !== sourceQty ||
        parseInventoryDecimal(slice.qty, { positive: true }) !== qty ||
        slice.amount !== proratedCost(cost, sourceQty, start, qty)) return null;
    return { cost, sourceQty, start, qty, provisional: marker.cost.provisional };
  } catch {
    return null;
  }
}

export function readInventoryItemCost(item) {
  const source = inventoryCostSource(item);
  return source ? { amount: proratedCost(source.cost, source.sourceQty, source.start, source.qty),
    provisional: source.provisional } : null;
}

const number = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));

export function cartCost(items) {
  let total = 0;
  for (const item of items.filter(i => !i.isPayment)) {
    if (hasInventory(item)) {
      const frozen = readInventoryItemCost(item);
      if (!frozen) return null;
      total += frozen.amount;
      continue;
    }
    if (!number(item.buyPrice) || Number(item.buyPrice) < 0 || !Number.isInteger(Number(item.qty)) || Number(item.qty) <= 0) return null;
    total += Math.round(Number(item.buyPrice) * Number(item.qty));
  }
  return Number.isSafeInteger(total) ? total : null;
}

export function paidCartCost(items) {
  let total = 0;
  for (const marker of items.filter(i => i.isPayment && Number(i.price) < 0)) {
    const saved = marker._voraPaidCost;
    if (saved?.version !== 1 || !Number.isSafeInteger(saved.amount) || saved.amount < 0 || saved.principal !== -Number(marker.price) * Number(marker.qty)) return null;
    total += saved.amount;
  }
  return Number.isSafeInteger(total) ? total : null;
}

export function remainingCartCost(items) {
  const gross = cartCost(items), paid = paidCartCost(items);
  // A later authorised item void can reduce total cost below cost recognised in
  // prior payments. The final allocation then reverses that excess (negative HPP).
  return gross === null || paid === null ? null : gross - paid;
}

export function allocatePaymentCost(items, principal, outstanding) {
  const remaining = remainingCartCost(items), paid = paidCartCost(items);
  if (remaining === null || paid === null) return { amount: null, cumulative: null };
  if (!number(principal) || !number(outstanding) || principal <= 0 || outstanding <= 0 || principal > outstanding) throw new Error('Alokasi HPP pembayaran tidak valid.');
  const amount = principal === outstanding ? remaining : Math.round(remaining * principal / outstanding);
  return { amount, cumulative: paid + amount };
}

export function stampReceiptCost(items, amount) {
  const clean = items.map(({ _voraReceiptCost: _old, ...item }) => item);
  if (!clean.length || amount === null || !Number.isSafeInteger(amount)) return clean;
  clean[0]._voraReceiptCost = { version: 1, amount, signature: signature(clean) };
  return clean;
}

export function readReceiptCost(items) {
  const invalid = { kind: 'invalid', amount: null };
  if (items != null && (!Array.isArray(items) || items.some(item => !isRecord(item)))) return invalid;
  const saved = items?.[0]?._voraReceiptCost;
  if (saved == null) {
    if (items?.some(item => hasInventory(item) || item._voraInventorySettlement != null)) return invalid;
    return { kind: 'legacy', amount: null };
  }
  if (saved.version !== 1 || !Number.isSafeInteger(saved.amount) || saved.signature !== signature(items)) return invalid;
  for (const [index, line] of items.entries()) {
    if (hasInventory(line) && !inventoryCostSource(line)) return invalid;
    const settlement = line._voraInventorySettlement;
    // Android stamps the same allocated cost on the first line for all three
    // payment modes. The final adjustment after a VOID can be negative.
    if (settlement != null && (index !== 0 || settlement.version !== 2 ||
        !['full', 'item', 'nominal'].includes(settlement.mode) || settlement.cost !== saved.amount)) return invalid;
  }
  return { kind: 'snapshot', amount: saved.amount };
}

export function readCostReturn(items, quantities = {}) {
  if (!Array.isArray(items) || !isRecord(quantities)) return null;
  let returned = 0;
  for (const [key, value] of Object.entries(quantities)) {
    if (!/^(0|[1-9]\d*)$/.test(key) || !['string', 'number'].includes(typeof value) || String(value).trim() === '') return null;
    const line = items[Number(key)], qty = Number(value);
    if (!line || line.isPayment || !Number.isFinite(qty) || qty < 0 || qty > Number(line.qty)) return null;
    if (hasInventory(line)) {
      const source = inventoryCostSource(line);
      if (!source) return null;
      try {
        const returnedBase = parseBaseQuantity(line, value);
        if (returnedBase > source.qty) return null;
        returned += proratedCost(source.cost, source.sourceQty, source.start, returnedBase);
      } catch {
        return null;
      }
    } else {
      if (!Number.isInteger(Number(line.qty)) || Number(line.qty) <= 0 || !Number.isInteger(qty) ||
          line.buyPrice == null || line.buyPrice === '' || !Number.isFinite(Number(line.buyPrice)) || Number(line.buyPrice) < 0) return null;
      returned += Math.round(Math.round(Number(line.buyPrice) * Number(line.qty)) * qty / Number(line.qty));
    }
  }
  return Number.isSafeInteger(returned) ? returned : null;
}
