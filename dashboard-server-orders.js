import { escape as h } from '/dashboard-icons.js';
import { buildShiftReportModel } from '/dashboard-shift-report-model.js';
import { readShiftReportFilters, renderShiftScreen, renderShiftReportDetail, saleCard, shiftModalFooter, shiftUnassigned } from '/dashboard-shift-report.js';
import { filteredUnpaidOrders } from '/dashboard-unpaid-orders-model.js';
import { renderUnpaidOrders, unpaidOrderDetail } from '/dashboard-unpaid-orders.js';
import { bindOrderPaymentTrace, orderTraceControl } from '/dashboard-order-payment-trace.js';

const LIMIT = 25;
const SHIFT = 'shift-report', SAVED = 'saved-orders';
const close = '<button type="button" class="btn btn-primary" data-close-modal>Tutup rincian</button>';
const shiftLists = ['payments', 'sales', 'cashFlows', 'refunds', 'voids'];
const orderLists = ['items', 'adjustments'];
const unmatched = ['unassignedSales', 'unassignedRefunds'];
const validPage = value => Number.isSafeInteger(value) && value >= 0 && value <= 1000000;
const validId = value => typeof value === 'string' && value.length > 0 && value.length <= 250;
const token = (id, section, page, receipt = '') => '~shift:' + JSON.stringify([id, section, page, receipt]);
function invalid() {
  throw new TypeError('Rincian tidak tersedia untuk outlet dan filter yang dipilih.');
}

// Use identifiers rather than positions for receipts, even when a newer sale
// pushes a receipt to a different page between two clicks.
function parseDetail(value, view) {
  if (typeof value !== 'string' || value.length > 1600) invalid();
  if (!value.startsWith('~shift:')) {
    if (!validId(value)) invalid();
    return { id:value, section:'', page:0 };
  }
  let parts;
  try { parts = JSON.parse(value.slice(7)); } catch { invalid(); }
  if (!Array.isArray(parts) || parts.length !== 4) invalid();
  const [id, section, page, receipt] = parts;
  const standalone = view === SHIFT && unmatched.includes(section);
  if (!(standalone ? id === '' : validId(id)) || !validPage(page)) invalid();
  if (section === 'receipt') {
    if (view !== SHIFT || !validId(receipt)) invalid();
  } else if (receipt !== '' || !(standalone || (view === SHIFT ? shiftLists : orderLists).includes(section))) invalid();
  return { id, section, page, receipt };
}

function slicePage(rows, id, section, position) {
  const page = position.section === section ? position.page : 0;
  const start = page * LIMIT, end = Math.min(rows.length, start + LIMIT);
  if (page > 0 && start >= rows.length) invalid();
  const button = (next, label, disabled) =>
    `<button type="button" class="btn btn-secondary" data-sr-subdetail="${h(token(id,section,next))}" ${disabled ? 'disabled' : ''}>${label}</button>`;
  const navigation = rows.length <= LIMIT ? '' :
    `<nav class="sr-pagination" data-sr-section="${h(section)}"><span>${start+1}–${end} dari ${rows.length}</span><div>${button(Math.max(0,page-1),'Sebelumnya',page===0)}${button(page+1,'Berikutnya',end===rows.length)}</div></nav>`;
  return { rows:rows.slice(start,end), navigation };
}

function pageDetail(source, names, position) {
  const row = { ...source }, navigation = {};
  for (const name of names) {
    const slice = slicePage(source[name] || [], source.id, name, position);
    row[name] = slice.rows;
    navigation[name] = slice.navigation;
  }
  return { row, navigation };
}

function unmatchedControls(model) {
  return unmatched.map((section,index) => model[section].length ?
    `<div class="sr-unassigned"><button type="button" class="btn btn-secondary" data-sr-detail="${h(token('',section,0))}">Lihat ${model[section].length} ${index ? 'refund' : 'transaksi'} yang belum dapat dicocokkan ke satu shift</button></div>` : '').join('');
}

function renderShift({ report, outlet, range, filters, page, detail }) {
  if (range && (range.start !== report.range?.start || range.end !== report.range?.end)) invalid();
  const { search, staffId, status } = filters;
  const model = buildShiftReportModel(report, { search, staffId, status, page:page+1, pageSize:LIMIT });
  if (!detail) {
    // Retain trailing whitespace while the operator is still typing a name.
    model.filters.search = typeof search === 'string' ? search.slice(0,200) : '';
    return { html:renderShiftScreen(model, outlet, unmatchedControls) };
  }
  const position = parseDetail(detail, SHIFT);
  const { id, section, receipt } = position;
  if (unmatched.includes(section)) {
    if (!model[section].length) invalid();
    const { rows, navigation } = slicePage(model[section], '', section, position);
    const sales = section === 'unassignedSales';
    return { modal:{ title:sales ? 'Transaksi belum terpetakan' : 'Refund belum terpetakan', description:model.outletName,
      content:navigation + shiftUnassigned(sales ? rows : [], sales ? [] : rows,true), footer:close } };
  }
  const source = model.filteredRows.find(row => row.id === id);
  if (!source) invalid();
  const description = [source.reference,source.staffName].filter(Boolean).join(' · ');
  if (section === 'receipt') {
    const index = source.sales.findIndex(row => row.id === receipt);
    if (index < 0) invalid();
    const back = token(id, 'sales', Math.floor(index / LIMIT));
    return { modal:{ title:'Rincian struk', description,
      content:`<div class="sr-detail">${saleCard(source.sales[index],null,true)}</div>`,
      footer:`<button type="button" class="btn btn-secondary" data-sr-subdetail="${h(back)}">Kembali ke shift</button>${close}` } };
  }
  const { row, navigation } = pageDetail(source, shiftLists, position);
  const receiptAction = sale => token(id, 'receipt', 0, sale.id);
  return { modal:{ title:'Rincian tutup kasir', description, content:renderShiftReportDetail(row,{ navigation, receiptAction }),
    footer:shiftModalFooter(row,model.complete === true) } };
}

export function renderOrders({ view, report, outlet, range, filters = {}, page = 0, detail = '' }) {
  if (!validId(outlet?.id) || report?.outletId !== outlet.id || !validPage(page)) invalid();
  if (view === SHIFT) return renderShift({ report, outlet, range, filters, page, detail });
  if (view !== SAVED) invalid();
  if (!detail) return { html:renderUnpaidOrders(report,{ ...filters, page:page+1, pageSize:LIMIT }) };
  const position = parseDetail(detail, view);
  const source = filteredUnpaidOrders(report, filters).find(row => row.id === position.id);
  if (!source) invalid();
  const { row, navigation } = pageDetail(source, orderLists, position);
  const reference = row.referenceKind === 'number' ? row.reference : '';
  return { modal:{ title:'Rincian pesanan tersimpan', description:row.reference,
    content:unpaidOrderDetail(row,{ navigation }) + `<div data-unpaid-reference="${h(reference)}">${orderTraceControl}</div>`, footer:close } };
}

export function bindOrders(host, api) {
  const controller = new AbortController(), signal = controller.signal;
  const shift = api.view === SHIFT, outletId = api.outlet.id;
  let currentDetail, sequence = 0;
  const current = () => !signal.aborted && !api.signal?.aborted && api.outlet.id === outletId && api.isCurrent?.() !== false;
  const stop = () => { controller.abort(); currentDetail?.abort(); };
  api.signal?.addEventListener('abort',stop,{ once:true });
  const cleanup = () => { stop(); api.signal?.removeEventListener('abort',stop); };
  const selector = shift ? '[data-sr-filter]' : '[data-unpaid-filter]';
  const fields = () => Array.from(host.querySelectorAll(selector));
  const read = () => {
    if (shift) return readShiftReportFilters(host);
    const filters = Object.fromEntries(fields().map(input => [input.dataset.unpaidFilter,input.value]));
    filters.dateOpen = !!host.querySelector('.up-date-filter')?.open;
    const error = host.querySelector('[data-unpaid-filter-error]');
    const invalidDates = !!(filters.dateFrom && filters.dateUntil && filters.dateFrom > filters.dateUntil);
    if (error) {
      error.textContent = invalidDates ? 'Periksa tanggal filter. Tanggal akhir harus sama atau setelah tanggal awal.' : '';
      error.hidden = !invalidDates;
    }
    return invalidDates ? null : filters;
  };
  const load = page => {
    if (!current() || !validPage(page)) return;
    const filters = read();
    if (filters) api.load({ filters, page });
  };
  const detail = async key => {
    if (!current()) return;
    const ticket = ++sequence;
    const position = parseDetail(key,api.view);
    const panel = await api.detail(key);
    if (!panel || !current() || sequence !== ticket || !panel.isConnected) return;
    currentDetail?.abort();
    currentDetail = new AbortController();
    const detailSignal = currentDetail.signal;
    if (shift) panel.classList.add('sr-detail-panel');
    else bindOrderPaymentTrace(panel, { ...api, signal:detailSignal }, {
      outletId, orderId:position.id, reference:panel.querySelector('[data-unpaid-reference]')?.dataset.unpaidReference || null
    });
    if (position.section) panel.querySelector(`[data-sr-section="${position.section}"]`)?.scrollIntoView?.({ block:'start' });
    panel.addEventListener('click',async event => {
      const target = event.target.closest?.('[data-sr-export],[data-sr-subdetail]');
      if (!target || target.disabled || !panel.contains(target) || !panel.isConnected || !current()) return;
      if (target.hasAttribute('data-sr-subdetail')) {
        event.preventDefault();
        return show(target.dataset.srSubdetail);
      }
      const kind = target.dataset.srExport;
      if (!shift || !position.id || typeof api.exportShift !== 'function' || !['excel','pdf'].includes(kind)) return;
      target.disabled = true;
      try { await api.exportShift(position.id,kind); }
      catch { if (current()) api.toast?.('Ekspor shift belum dapat disiapkan. Muat ulang laporan lalu coba kembali.'); }
      finally { if (!detailSignal.aborted && current() && panel.isConnected) target.disabled = false; }
    }, { signal:detailSignal });
  };
  const show = key => detail(key).catch(() => { if (current()) api.toast?.('Rincian belum dapat dimuat. Silakan coba lagi.'); });
  host.addEventListener('input',event => {
    if (event.target.matches?.(selector) && event.target.type === 'search') load(0);
  },{ signal });
  host.addEventListener('change',event => {
    if (event.target.matches?.(selector) && event.target.type !== 'search') load(0);
  },{ signal });
  host.addEventListener('click',event => {
    if (!current()) return;
    const button = event.target.closest?.('[data-sr-page],[data-sr-reset],[data-sr-detail],[data-unpaid-page],[data-unpaid-reset],[data-unpaid-detail]');
    if (!button || button.disabled || !host.contains(button)) return;
    const data = button.dataset;
    if (data.srDetail || data.unpaidDetail) return show(data.srDetail || data.unpaidDetail);
    if (data.srReset !== undefined || data.unpaidReset !== undefined) {
      for (const field of fields()) {
        if (field.tagName === 'SELECT') field.selectedIndex = 0;
        else field.value = '';
      }
      const calendar = host.querySelector('.up-date-filter');
      if (calendar) calendar.open = false;
      host.querySelector('input[type="search"]')?.focus();
      return load(0);
    }
    load(Number(data.srPage || data.unpaidPage)-1);
  },{ signal });
  return cleanup;
}
