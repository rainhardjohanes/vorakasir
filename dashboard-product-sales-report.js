import { baseQuantityFromUnitSnapshot } from '/dashboard-multi-unit-core.js';
import { readCostReturn, readInventoryItemCost, readReceiptCost } from '/dashboard-lib-paymentCost.js';
import { verifiedSaleRefund } from '/dashboard-sales-refund-amount.js';
import { categoryTaxBalance } from '/dashboard-lib-refundReports.js';
import { receiptLineTotal, isImportedHistory } from '/dashboard-lib-importedHistory.js';

const numeric = value => (typeof value === 'number' || typeof value === 'string' && value.trim()) && Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : null;
const clean = value => typeof value === 'string' ? value.trim() : '';
const add = (a, b) => a === null || b === null ? null : a + b;
const quantity = value => value === null ? null : Number(value.toFixed(6));
const qtyText = value => value === null ? '—' : value.toLocaleString('id-ID', { maximumFractionDigits: 6 });
const lineId = line => clean(line.id) || clean(line.sku) || JSON.stringify([line.name, line.category]);

function saleUnit(sale, line, sold, returned) {
  const snapshot = line._voraUnit;
  const ordinary = clean(line._voraMigrationLine?.unit) || clean(line.unit);
  if (snapshot == null) return { label: ordinary, base: ordinary, sku: clean(line.sku), sold, returned };
  try {
    if (snapshot.outlet_id !== sale.outlet_id || snapshot.product_id !== line.id || sold === null ||
        sold > Number(snapshot.qty)) throw Error();
    return { label: snapshot.unit_code, base: snapshot.base_unit_code, sku: clean(snapshot.sku) || clean(line.sku),
      sold: Number(baseQuantityFromUnitSnapshot(snapshot, String(sold))),
      returned: returned === null ? null : Number(baseQuantityFromUnitSnapshot(snapshot, String(returned))) };
  } catch {
    return { label: ordinary, base: '', sku: clean(line.sku), sold: null, returned: null, invalid: true };
  }
}

function lineRefund(sale, index, sold, refunded) {
  if (sold === null || refunded === null) return null;
  if (!Number(sale.refund_revision) && sale.status === 'REFUNDED') return sold;
  const quantities = sale.refunded_quantities;
  if ((refunded > 0 || sale.status === 'PARTIAL_REFUND') && (!quantities || !Object.keys(quantities).length)) return null;
  const value = numeric(quantities?.[index] ?? 0);
  return value !== null && value <= sold ? value : null;
}

function itemCosts(items, sale) {
  const receipt = readReceiptCost(items);
  if (receipt.kind === 'invalid' || items.some(line => line.isPayment) ||
      !Number(sale.refund_revision) && ['REFUNDED', 'PARTIAL_REFUND'].includes(sale.status)) return null;
  const costs = items.map(line => {
    if (line._voraInventory) return readInventoryItemCost(line)?.amount ?? null;
    const unitCost = numeric(line.buyPrice), qty = numeric(line.qty);
    if (unitCost === null || qty === null) return null;
    return receipt.kind === 'snapshot' ? Math.round(unitCost * qty) : unitCost * qty;
  });
  if (receipt.kind === 'snapshot' && costs.reduce(add, 0) !== receipt.amount) return null;
  return costs.map((cost, index) => {
    if (cost === null) return null;
    const returned = numeric(sale.refunded_stock_quantities?.[index] ?? 0), line = items[index];
    if (returned === null || returned > Number(line.qty)) return null;
    if (!returned) return cost;
    const restored = readCostReturn([line], { 0: returned });
    return restored === null ? null : cost - restored;
  });
}

function readLines(sale, logs) {
  const cart = sale.cart_data ?? sale.cartData ?? [];
  // Preserve indexes used by refunds even if an old line is unreadable.
  const unknown = { name: 'Rincian produk belum terverifikasi' };
  const items = Array.isArray(cart)
    ? cart.map(line => line && typeof line === 'object' && !Array.isArray(line) ? line : unknown)
    : [unknown];
  const refunded = verifiedSaleRefund(sale, logs);
  const costs = refunded === null ? null : itemCosts(items, sale);
  const lines = [];
  for (const [index, line] of items.entries()) {
    if (line.isPayment) continue;
    const sold = numeric(line.qty), returned = lineRefund(sale, index, sold, refunded);
    const net = returned === null || sold === null ? null : quantity(sold - returned);
    const unit = saleUnit(sale, line, sold, returned);
    const recordedAmount = isImportedHistory(sale) ? receiptLineTotal(sale, line)
      : sold === null || numeric(line.price) === null ? null : Math.round(sold * Number(line.price));
    const amount = net === null || recordedAmount === null ? null
      : returned === 0 ? recordedAmount : sold > 0 ? recordedAmount - Math.round(recordedAmount * returned / sold) : 0;
    lines.push({ line, sold, returned, net, unit, amount, recordedAmount, cost: costs?.[index] ?? null, revenue: null,
      key: JSON.stringify([lineId(line), unit.base.toLowerCase(), !!unit.invalid]) });
  }
  // Only attribute receipt-wide discounts, fees and refunds when the frozen
  // receipt identifies their product or the undiscounted lines reconcile.
  // In particular, category promos cannot be reconstructed from today's catalog.
  const components = ['total', 'subtotal', 'discount', 'service', 'tax', 'payment_surcharge'];
  if (!lines.length || lines.length < items.length || refunded === null || components.some(key => numeric(sale[key]) === null)) return lines;
  const total = Number(sale.total), remaining = total - refunded;
  const balance = categoryTaxBalance(sale, refunded);
  if (balance?.tax === null) return lines;
  const share = balance?.kept ?? (total > 0 ? remaining / total : 1);
  const tax = balance?.tax ?? Math.round(Number(sale.tax) * share);
  const revenue = remaining - tax - Math.round(Number(sale.service) * share) - Math.round(Number(sale.payment_surcharge) * share);
  const recorded = lines.reduce((sum, row) => add(sum, row.recordedAmount), 0);
  if (recorded !== Number(sale.subtotal) || lines.some(row => row.amount === null)) return lines;
  if (new Set(lines.map(row => row.key)).size === 1) {
    for (const row of lines) row.revenue = 0;
    lines[0].revenue = revenue;
  } else if (Number(sale.discount) === 0 && lines.reduce((sum, row) => add(sum, row.amount), 0) === revenue) {
    for (const row of lines) row.revenue = row.amount;
  }
  return lines;
}

export function summarizeProducts(sales, logs) {
  const products = new Map(), saleLogs = new Map();
  for (const log of logs) {
    if (!saleLogs.has(log.sale_id)) saleLogs.set(log.sale_id, []);
    saleLogs.get(log.sale_id).push(log);
  }
  for (const sale of sales) {
    for (const entry of readLines(sale, saleLogs.get(sale.id) || [])) {
      const { key, unit, line } = entry;
      let row = products.get(key);
      if (!row) {
        row = { name: clean(line.name) || 'Produk', category: clean(line.category) || 'Tanpa kategori', baseUnit: unit.base,
          recordedQty: 0, refundQty: 0, qty: 0, amount: 0, recordedAmount: 0, revenue: 0, cost: 0,
          provisional: false, units: new Map(), skus: new Set() };
        products.set(key, row);
      }
      row.recordedQty = quantity(add(row.recordedQty, unit.sold));
      row.refundQty = quantity(add(row.refundQty, unit.returned));
      row.qty = row.recordedQty === null || row.refundQty === null ? null : quantity(row.recordedQty - row.refundQty);
      row.amount = add(row.amount, entry.amount);
      row.recordedAmount = add(row.recordedAmount, entry.recordedAmount);
      row.revenue = add(row.revenue, entry.revenue);
      row.cost = add(row.cost, entry.cost);
      row.provisional ||= line._voraInventory?.cost?.provisional === true;
      if (unit.sku) row.skus.add(unit.sku);
      const breakdown = row.units.get(unit.label) ?? { label: unit.label, sold: 0, net: 0 };
      breakdown.sold = quantity(add(breakdown.sold, entry.sold));
      breakdown.net = quantity(add(breakdown.net, entry.net));
      row.units.set(unit.label, breakdown);
    }
  }
  return [...products.values()].map(({ units, skus, ...row }) => ({
    ...row, skus: [...skus].sort().join(', '), units: [...units.values()],
    profit: row.cost === null || row.revenue === null ? null : row.revenue - row.cost,
  })).sort((a, b) => (b.amount ?? b.recordedAmount ?? 0) - (a.amount ?? a.recordedAmount ?? 0) || a.name.localeCompare(b.name));
}

export function productUnitBreakdown(row, recorded = false) {
  return row.units.map(unit => [qtyText(recorded ? unit.sold : unit.net), unit.label].filter(Boolean).join(' ')).join(' + ');
}

export function formatProductQuantity(value, unit) {
  return value === null ? '—' : [qtyText(value), unit].filter(Boolean).join(' ');
}
