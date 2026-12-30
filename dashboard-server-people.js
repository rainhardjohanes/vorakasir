import { renderCommissionReport } from '/dashboard-commissions.js';
import { renderStaffPerformance, readStaffPerformanceFilters } from '/dashboard-staff-performance.js';
import { validateStaffPerformanceModel } from '/dashboard-staff-performance-model.js';
import { renderTaxReport, readTaxReportFilters } from '/dashboard-tax-report.js';
import { renderAttendanceReport, attendancePhotoModal, showAttendancePhoto } from '/dashboard-attendance.js';
import { validateRange } from '/dashboard-data.js';

function switcher(detail, count) {
  const next = detail ? 'summary' : 'detail';
  const text = detail ? 'Kembali ke rekap' : `Lihat rincian (${count.toLocaleString('id-ID')})`;
  return `<div class="r-toolbar"><button type="button" class="btn btn-secondary" data-people-section="${next}">${text}</button></div>`;
}

function checkScope(report, outlet, range) {
  if (!outlet?.id || report?.outletId !== outlet.id || report.range?.start !== range.start ||
      report.range?.end !== range.end || !Array.isArray(report.rows) || !report.timeZone) {
    throw new TypeError('Periode atau outlet absensi tidak sesuai.');
  }
  const days = new Intl.DateTimeFormat('sv-SE', { timeZone: report.timeZone, calendar: 'gregory', numberingSystem: 'latn' });
  const seen = new Set();
  for (const row of report.rows) {
    const day = days.format(new Date(row.created_at));
    if (row.outlet_id !== outlet.id || !row.id || seen.has(String(row.id)) || day < range.start || day > range.end) {
      throw new TypeError('Catatan absensi ganda atau di luar cakupan.');
    }
    seen.add(String(row.id));
  }
}

// Input ranges refer to the outlet's local calendar. The full model is used for
// totals and validation only, never attached to the result sent to a browser.
export function renderPeople({ view, report, outlet, range, filters = {}, page = 0, detail = '' }) {
  validateRange(range);
  if (!outlet?.id || !Number.isSafeInteger(page) || page < 0 || !filters || typeof filters !== 'object' ||
      typeof detail !== 'string' || detail.length > 1600 || (detail && view !== 'attendance-report')) {
    throw new TypeError('Pilihan laporan tidak sesuai.');
  }
  const sections = view === 'staff-performance' ? ['summary', 'items', 'shared', 'ledger'] : ['summary', 'detail'];
  const remote = { section: sections.includes(filters.section) ? filters.section : 'summary', page, switcher };
  const search = typeof filters.search === 'string' ? filters.search.slice(0, 200) : '';
  switch (view) {
    case 'commission-report':
      if (report?.date_from !== range.start || report.date_until !== range.end) {
        throw new TypeError('Periode komisi tidak sesuai.');
      }
      return { html: renderCommissionReport(report, { outlet, filters: { search }, remote,
        timeZone: outlet.timezone || outlet.time_zone || 'Asia/Makassar' }) };
    case 'staff-performance': {
      validateStaffPerformanceModel(report, outlet, range);
      const staffKey = typeof filters.staffKey === 'string' ? filters.staffKey : '';
      return { html: renderStaffPerformance(report, { filters: { search, staffKey }, remote }) };
    }
    case 'tax-report':
      return { html: renderTaxReport(report, { outlet, range, filters: { search }, remote }) };
    case 'attendance-report': {
      checkScope(report, outlet, range);
      const staff = filters.staff || '', action = filters.action || '';
      if (typeof staff !== 'string' || !['', 'IN', 'OUT'].includes(action)) {
        throw new TypeError('Pilihan absensi tidak sesuai.');
      }
      if (detail) return { modal: attendancePhotoModal(report, { staff, action }, detail) };
      return { html: renderAttendanceReport(report, { filters: { staff, action }, remote }) };
    }
    default:
      throw new TypeError('Laporan tidak didukung.');
  }
}

function readFilters(host, view) {
  switch (view) {
    // Keep trailing spaces while typing names. The model normalizes the query for matching.
    case 'commission-report': return { search: host.querySelector('[data-commission-report-search]').value };
    case 'staff-performance': return readStaffPerformanceFilters(host);
    case 'tax-report': return readTaxReportFilters(host);
    case 'attendance-report': return {
      staff: host.querySelector('[data-attendance-staff]').value,
      action: host.querySelector('[data-attendance-action]').value,
    };
    default: throw new TypeError('Laporan tidak didukung.');
  }
}

export function bindPeople(host, api) {
  const ctrl = new AbortController();
  const current = () => !ctrl.signal.aborted && !api.signal?.aborted && api.isCurrent?.() !== false;
  const stop = () => { ctrl.abort(); api.signal?.removeEventListener('abort', stop); };
  if (!current()) return stop;
  api.signal?.addEventListener('abort', stop, { once: true });
  const active = () => host.querySelector('[data-people-section][aria-pressed="true"]')?.dataset.peopleSection ||
    api.filters?.section || 'summary';
  const load = (page = 0, section = active()) => {
    if (!current() || !Number.isSafeInteger(page) || page < 0) return;
    void api.load({ filters: { ...readFilters(host, api.view), section }, page });
  };
  host.addEventListener('input', event => {
    if (event.isComposing || !current() || !event.target.matches('[data-commission-report-search],[data-sp-search],[data-tax-search]')) return;
    if (event.target.matches('[data-sp-search]')) host.querySelector('[data-sp-select]').value = '';
    load(0, api.view === 'staff-performance' ? 'summary' : active());
  }, { signal: ctrl.signal });
  host.addEventListener('change', event => {
    if (!current()) return;
    if (event.target.matches('[data-sp-select]')) {
      host.querySelector('[data-sp-search]').value = '';
      load(0, event.target.value ? 'items' : 'summary');
    } else if (event.target.matches('[data-attendance-staff],[data-attendance-action]')) load();
  }, { signal: ctrl.signal });
  host.addEventListener('click', async event => {
    const button = event.target.closest?.('button');
    if (!button || button.disabled || !current() || !host.contains(button)) return;
    const d = button.dataset;
    if (button.matches('[data-commission-report-reset],[data-tax-reset],[data-sp-reset]')) {
      const search = host.querySelector('[data-commission-report-search],[data-tax-search],[data-sp-search]');
      search.value = '';
      const staff = host.querySelector('[data-sp-select]');
      if (staff) staff.value = '';
      search.focus();
      load(0, 'summary');
    } else if (d.spStaff) {
      host.querySelector('[data-sp-select]').value = d.spStaff;
      host.querySelector('[data-sp-search]').value = '';
      load(0, 'items');
    } else if (d.peopleSection) load(0, d.peopleSection);
    else if (d.spPage) load(Number(d.spIndex) + Number(d.direction), d.spPage);
    else if (d.taxPage) load(Number(d.taxIndex) + Number(d.taxPage), 'detail');
    else if (d.peoplePage != null || d.attendancePage != null) load(Number(d.peoplePage ?? d.attendancePage));
    else if (d.attendancePhoto && api.view === 'attendance-report') {
      button.disabled = true;
      try {
        const panel = await api.detail(d.attendancePhoto);
        if (panel && current()) await showAttendancePhoto(panel, api.client, api.outlet.id, ctrl.signal);
      } catch {
        if (current()) button.textContent = 'Coba muat foto lagi';
      } finally {
        if (current()) button.disabled = false;
      }
    }
  }, { signal: ctrl.signal });
  return stop;
}
