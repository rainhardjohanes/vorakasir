import { escapeHtml as h } from '/dashboard-data.js';

const PAGE_SIZE = 25;
const number = new Intl.NumberFormat('id-ID');
const actions = {
  IN: { label: 'Masuk', tone: '' },
  OUT: { label: 'Pulang', tone: 'amber' },
};
const other = { label: 'Status tidak diketahui', tone: 'amber' };

function reportResults(rows, page, timeZone) {
  const date = new Intl.DateTimeFormat('id-ID', { timeZone, day: 'numeric', month: 'short', year: 'numeric' });
  const time = new Intl.DateTimeFormat('id-ID', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' });
  const counts = rows.reduce((total, row) => {
    if (row.action_type === 'IN') total.in++;
    if (row.action_type === 'OUT') total.out++;
    return total;
  }, { in: 0, out: 0 });
  const countsByAction = [['Total catatan', rows.length], ['Masuk', counts.in], ['Pulang', counts.out]];
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const first = page * PAGE_SIZE;
  const cells = rows.slice(first, first + PAGE_SIZE).map(row => {
    const action = Object.hasOwn(actions, row.action_type) ? actions[row.action_type] : other;
    const timestamp = Date.parse(row.created_at);
    return `<tr><td><strong>${h(row.staff_name || 'Nama belum tercatat')}</strong></td><td>${h(date.format(timestamp))}<small>${h(time.format(timestamp))}</small></td><td><span class="r-badge ${action.tone}">${action.label}</span></td></tr>`;
  }).join('');
  return `
    <div class="r-summary">${countsByAction.map(([label, count]) => `<div><small>${label}</small><strong>${number.format(count)}</strong></div>`).join('')}</div>
    <div class="r-table-wrap" tabindex="0" role="region" aria-label="Tabel catatan absensi">
      <table>
        <thead><tr><th scope="col">Nama karyawan</th><th scope="col">Tanggal dan jam</th><th scope="col">Absensi</th></tr></thead>
        <tbody>${cells || '<tr><td colspan="3"><div class="r-empty">Tidak ada catatan absensi untuk periode dan filter ini.</div></td></tr>'}</tbody>
      </table>
    </div>
    <div class="r-table-footer">
      <span role="status">${rows.length ? `${number.format(first + 1)}–${number.format(Math.min(first + PAGE_SIZE, rows.length))} dari ${number.format(rows.length)} catatan` : '0 catatan'}</span>
      ${pages > 1 ? `<div class="r-pagination" aria-label="Halaman tabel">
        <button type="button" data-attendance-page="${page - 1}" aria-label="Halaman sebelumnya" ${page === 0 ? 'disabled' : ''}>‹</button>
        <span>${number.format(page + 1)} / ${number.format(pages)}</span>
        <button type="button" data-attendance-page="${page + 1}" aria-label="Halaman berikutnya" ${page + 1 >= pages ? 'disabled' : ''}>›</button>
      </div>` : ''}
    </div>`;
}

export function renderAttendanceReport(report) {
  const names = [...new Set(report.rows.map(row => row.staff_name).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id'));
  return `<div class="reports-surface">
    <section class="r-card" data-attendance-report>
      <header class="r-card-head"><div><h2>Riwayat masuk dan pulang</h2><p>Jam mengikuti zona waktu outlet. Nama mengikuti catatan saat absensi dibuat.</p></div></header>
      <div class="r-toolbar r-sales-toolbar">
        <label class="r-filter">Karyawan<select data-attendance-staff>
          <option value="">Semua karyawan</option>
          ${names.map(name => `<option value="${h(name)}">${h(name)}</option>`).join('')}
        </select></label>
        <label class="r-filter">Jenis absensi<select data-attendance-action>
          <option value="">Semua jenis</option>
          <option value="IN">Masuk</option>
          <option value="OUT">Pulang</option>
        </select></label>
      </div>
      <div data-attendance-results>${reportResults(report.rows, 0, report.timeZone)}</div>
    </section>
  </div>`;
}

export function bindAttendanceReport(root, { report, signal }) {
  const surface = root.querySelector('[data-attendance-report]');
  const staff = surface.querySelector('[data-attendance-staff]');
  const action = surface.querySelector('[data-attendance-action]');
  const results = surface.querySelector('[data-attendance-results]');
  let rows = report.rows;

  surface.addEventListener('change', event => {
    if (event.target !== staff && event.target !== action) return;
    rows = report.rows.filter(row => (!staff.value || row.staff_name === staff.value)
      && (!action.value || row.action_type === action.value));
    results.innerHTML = reportResults(rows, 0, report.timeZone);
  }, { signal });

  results.addEventListener('click', event => {
    const button = event.target.closest('[data-attendance-page]');
    if (!button || button.disabled) return;
    const page = Number(button.dataset.attendancePage);
    results.innerHTML = reportResults(rows, page, report.timeZone);
    results.querySelector('[data-attendance-page]:not([disabled])')?.focus();
  }, { signal });
}
