import { escapeHtml as h, validateRange } from '/dashboard-data.js';
import { receiptIdentity } from '/dashboard-lib-importedHistory.js';
import { receiptOrderSource, orderTraceControl, bindOrderPaymentTrace } from '/dashboard-order-payment-trace.js';
import { renderReport, reportPage, digitalInvoice, readSalesFilters } from '/dashboard-reports.js';
import { renderSalesAnalysis } from '/dashboard-sales-analysis.js';

const groups = ['branches', 'days', 'hours', 'orders'];
const views = ['sales', 'overview', 'reports', 'sales-analysis', 'profit', 'product-report', 'payments', 'staff-report', 'refunds', 'expenses'];

function screenState(filters, page) {
  const text = key => typeof filters?.[key] === 'string' ? filters[key].slice(0, 500) : '';
  const state = {
    page, query:text('query').slice(0, 200), filter:text('filter') || 'all',
    cashier:text('cashier'), method:text('method'), order:text('order'),
    metric:text('metric'), daily:text('daily'),
  };
  for (const key of groups) state[key] = text(key);
  return state;
}

function receiptModal(report, outlet, view, id) {
  const sale = ['sales', 'overview', 'refunds'].includes(view)
    && report.sales.find(row => row.id === id && row.outlet_id === outlet.id);
  if (!sale) throw new Error('Struk tidak tersedia untuk outlet dan periode yang dipilih.');
  const source = receiptOrderSource(sale);
  const trace = source ? `<div data-receipt-source="${h(JSON.stringify(source))}">${orderTraceControl}</div>` : '';
  return {
    title:receiptIdentity(sale), description:'Invoice digital',
    content:digitalInvoice(sale, report, outlet) + trace,
    footer:'<button type="button" class="btn btn-secondary" data-close-modal>Tutup</button><button type="button" class="btn btn-primary" data-invoice-print>Cetak / Simpan PDF</button>',
  };
}

// Only the rendered page leaves the server. Keep the exact same aggregations,
// unknown amounts, refund evidence and invoice logic as the legacy dashboard.
export function renderGeneral({ view, report, outlet, range, features, outletCount, filters = {}, page = 0, detail = '' }) {
  validateRange(range);
  if (!views.includes(view) || !outlet?.id || report?.outletId !== outlet.id ||
      report.range?.start !== range.start || report.range?.end !== range.end)
    throw new Error('Laporan tidak sesuai outlet dan periode terpilih.');
  if (!Number.isSafeInteger(page) || page < 0 || !filters || typeof filters !== 'object' ||
      typeof detail !== 'string' || detail.length > 1600)
    throw new TypeError('Pilihan laporan tidak sesuai.');
  if (detail) return { modal:receiptModal(report, outlet, view, detail) };
  const screen = screenState(filters, page);
  const html = view === 'sales-analysis'
    ? renderSalesAnalysis(report, outletCount, (rows, key) => reportPage(rows, screen, key))
    : renderReport(view, { report, outlet, range, screen, commissionPilotEnabled:features?.pilot_enabled === true });
  return { html };
}

function currentFilters(host, api) {
  if (api.view === 'sales') return readSalesFilters(host);
  const search = host.querySelector('[data-report-search]');
  if (!search) return { ...api.filters };
  return { query:search.value, filter:host.querySelector('[data-report-filter]')?.value || 'all' };
}

export function bindGeneral(host, api) {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const cleanup = () => {
    lifetime.abort();
    api.signal?.removeEventListener('abort', cleanup);
  };
  if (api.signal?.aborted) return cleanup;
  api.signal?.addEventListener('abort', cleanup, { once:true });
  const active = () => !signal.aborted && api.isCurrent?.() !== false;
  const refreshFilters = () => {
    if (active()) api.load({ filters:currentFilters(host, api), page:0 });
  };
  host.addEventListener('input', event => {
    if (!event.isComposing && event.target.matches('[data-report-search]')) refreshFilters();
  }, { signal });
  host.addEventListener('change', event => {
    if (event.target.matches('[data-report-filter],[data-report-method],[data-report-order],[data-report-cashier],[data-report-platform]')) refreshFilters();
  }, { signal });
  host.addEventListener('click', async event => {
    const target = event.target.closest('[data-report-route],[data-report-sale],[data-report-page],[data-report-chart-metric],[data-report-daily],[data-report-reset]');
    if (!target || !host.contains(target) || target.disabled || !active()) return;
    const data = target.dataset;
    if (data.reportRoute && (!api.navigate || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
    event.preventDefault();
    event.stopPropagation();
    if (data.reportRoute) { api.navigate(data.reportRoute); return; }
    if (data.reportReset !== undefined) { api.load({ filters:{}, page:0 }); return; }
    if (data.reportPage !== undefined) {
      const group = target.closest('[data-report-group]')?.dataset.reportGroup;
      if (groups.includes(group)) api.load({ filters:{ ...api.filters, [group]:data.reportPage }, page:0 });
      else api.load({ filters:currentFilters(host, api), page:Number(data.reportPage) });
      return;
    }
    if (data.reportDaily !== undefined) {
      const daily = target.parentElement.open ? 'closed' : 'open';
      api.load({ filters:{ ...api.filters, daily }, page:0 });
      return;
    }
    if (data.reportChartMetric) {
      api.load({ filters:{ ...api.filters, metric:data.reportChartMetric }, page:api.page || 0 });
      return;
    }
    if (data.reportSale) {
      target.disabled = true;
      try {
        const panel = await api.detail(data.reportSale);
        if (!panel || !active()) return;
        const source = panel.querySelector('[data-receipt-source]')?.dataset.receiptSource;
        if (source) bindOrderPaymentTrace(panel, { ...api, signal }, JSON.parse(source));
        panel.querySelector('[data-invoice-print]')?.addEventListener('click', () => {
          if (active()) api.print?.();
        }, { signal });
      } catch {
        if (active()) api.toast?.('Rincian struk belum dapat dimuat. Coba lagi.');
      } finally {
        if (active()) target.disabled = false;
      }
    }
  }, { signal });
  return cleanup;
}
