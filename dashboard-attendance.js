import { escapeHtml as h } from '/dashboard-data.js';
import { loadAttendancePhoto } from '/dashboard-attendance-photo.js';

const PAGE_SIZE = 25;
const number = new Intl.NumberFormat('id-ID');
const actions = {
  IN: { label: 'Masuk', tone: '' },
  OUT: { label: 'Pulang', tone: 'amber' },
};
const other = { label: 'Status tidak diketahui', tone: 'amber' };

function photoCell(row, remote) {
  if (!row.photo_url) return '<span class="attendance-photo-note">Tanpa foto</span>';
  if (remote) return `<button type="button" class="attendance-photo-button" aria-label="Lihat foto absensi ${h(row.staff_name || 'karyawan')}" data-attendance-photo="${h(row.id)}"><span>Lihat foto</span></button>`;
  return `<button type="button" class="attendance-photo-button" data-attendance-photo="${h(row.id)}" disabled>
    <span>Memuat foto…</span>
  </button>`;
}

function reportResults(rows, page, timeZone, remote) {
  const date = new Intl.DateTimeFormat('id-ID', { timeZone, day: 'numeric', month: 'short', year: 'numeric' });
  const time = new Intl.DateTimeFormat('id-ID', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' });
  const counts = rows.reduce((total, row) => {
    if (row.action_type === 'IN') total.in++;
    if (row.action_type === 'OUT') total.out++;
    return total;
  }, { in: 0, out: 0 });
  const countsByAction = [['Total catatan', rows.length], ['Masuk', counts.in], ['Pulang', counts.out]];
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  page = Math.min(page, pages - 1);
  const first = page * PAGE_SIZE;
  const detail = !remote || remote.section === 'detail';
  const cells = !detail ? '' : rows.slice(first, first + PAGE_SIZE).map(row => {
    const action = Object.hasOwn(actions, row.action_type) ? actions[row.action_type] : other;
    const timestamp = Date.parse(row.created_at);
    return `<tr><td><strong>${h(row.staff_name || 'Nama belum tercatat')}</strong></td><td>${h(date.format(timestamp))}<small>${h(time.format(timestamp))}</small></td><td><span class="r-badge ${action.tone}">${action.label}</span></td><td>${photoCell(row, remote)}</td></tr>`;
  }).join('');
  return `
    <div class="r-summary">${countsByAction.map(([label, count]) => `<div><small>${label}</small><strong>${number.format(count)}</strong></div>`).join('')}</div>
    ${remote ? remote.switcher(detail, rows.length) : ''}
    ${detail ? `<div class="r-table-wrap" tabindex="0" role="region" aria-label="Tabel catatan absensi">
      <table>
        <thead><tr><th scope="col">Nama karyawan</th><th scope="col">Tanggal dan jam</th><th scope="col">Absensi</th><th scope="col">Foto</th></tr></thead>
        <tbody>${cells || '<tr><td colspan="4"><div class="r-empty">Tidak ada catatan absensi untuk periode dan filter ini.</div></td></tr>'}</tbody>
      </table>
    </div>
    <div class="r-table-footer">
      <span role="status">${rows.length ? `${number.format(first + 1)}–${number.format(Math.min(first + PAGE_SIZE, rows.length))} dari ${number.format(rows.length)} catatan` : '0 catatan'}</span>
      ${pages > 1 ? `<div class="r-pagination" aria-label="Halaman tabel">
        <button type="button" data-attendance-page="${page - 1}" aria-label="Halaman sebelumnya" ${page === 0 ? 'disabled' : ''}>‹</button>
        <span>${number.format(page + 1)} / ${number.format(pages)}</span>
        <button type="button" data-attendance-page="${page + 1}" aria-label="Halaman berikutnya" ${page + 1 >= pages ? 'disabled' : ''}>›</button>
      </div>` : ''}
    </div>` : ''}`;
}

function attendanceRows(report, filters) {
  return report.rows.filter(row => (!filters.staff || row.staff_name === filters.staff)
    && (!filters.action || row.action_type === filters.action));
}

export function renderAttendanceReport(report, { filters = {}, remote } = {}) {
  const names = [...new Set(report.rows.map(row => row.staff_name).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'id'));
  return `<div class="reports-surface">
    <section class="r-card" data-attendance-report>
      <header class="r-card-head"><div><h2>Riwayat masuk dan pulang</h2><p>Jam mengikuti zona waktu outlet. Nama mengikuti catatan saat absensi dibuat.</p></div></header>
      <div class="r-toolbar r-sales-toolbar">
        <label class="r-filter">Karyawan<select data-attendance-staff>
          <option value="">Semua karyawan</option>
          ${names.map(name => `<option value="${h(name)}" ${name === filters.staff ? 'selected' : ''}>${h(name)}</option>`).join('')}
        </select></label>
        <label class="r-filter">Jenis absensi<select data-attendance-action>
          <option value="">Semua jenis</option>
          <option value="IN" ${filters.action === 'IN' ? 'selected' : ''}>Masuk</option>
          <option value="OUT" ${filters.action === 'OUT' ? 'selected' : ''}>Pulang</option>
        </select></label>
      </div>
      <div data-attendance-results>${reportResults(attendanceRows(report, filters), remote?.page || 0, report.timeZone, remote)}</div>
    </section>
  </div>`;
}

// Storage downloads are opt-in. Only a selected row can return its photo reference.
export function attendancePhotoModal(report, filters, id) {
  const row = attendanceRows(report, filters).find(item => String(item.id) === id);
  if (!row?.photo_url || row.outlet_id !== report.outletId) throw new TypeError('Foto tidak tersedia.');
  const action = Object.hasOwn(actions, row.action_type) ? actions[row.action_type] : other;
  const when = new Intl.DateTimeFormat('id-ID', {
    timeZone: report.timeZone, dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(row.created_at));
  return {
    title: 'Foto absensi',
    description: `${row.staff_name || 'Nama belum tercatat'} · ${action.label} · ${when}`,
    content: `<div data-attendance-photo-preview data-reference="${h(row.photo_url)}"><span role="status">Memuat foto…</span></div>`,
    footer: '',
  };
}

export async function showAttendancePhoto(panel, client, outletId, signal) {
  const holder = panel?.querySelector('[data-attendance-photo-preview][data-reference]');
  if (!holder) return;
  const reference = holder.dataset.reference;
  holder.removeAttribute('data-reference');
  const current = () => holder.isConnected && !signal.aborted;
  try {
    const blob = await loadAttendancePhoto(client, reference, outletId, signal);
    if (!current()) return;
    if (!blob) throw new Error('Foto tidak tersedia.');
    const image = new Image();
    image.alt = 'Foto absensi karyawan';
    image.src = await readImageData(blob);
    await image.decode();
    if (current()) holder.replaceChildren(image);
  } catch {
    if (current()) holder.textContent = 'Foto tidak tersedia. Tutup lalu coba lagi.';
  }
}

function readImageData(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function bindAttendanceReport(root, { report, client, signal, modal }) {
  const surface = root.querySelector('[data-attendance-report]');
  const staff = surface.querySelector('[data-attendance-staff]');
  const action = surface.querySelector('[data-attendance-action]');
  const results = surface.querySelector('[data-attendance-results]');
  const byId = new Map(report.rows.map(row => [String(row.id), row]));
  let photoView;
  let observer;
  let rows = report.rows;

  function stopPhotos() {
    observer?.disconnect();
    photoView?.abort();
  }

  async function showThumbnail(button, view) {
    const row = byId.get(button.dataset.attendancePhoto);
    const label = button.querySelector('span');
    const isVisible = () => !view.signal.aborted && !signal?.aborted && button.isConnected;
    button.disabled = true;
    label.textContent = 'Memuat foto…';
    try {
      const blob = await loadAttendancePhoto(client, row?.photo_url, report.outletId, view.signal);
      if (!isVisible()) return;
      if (!blob) {
        const note = document.createElement('span');
        note.className = 'attendance-photo-note';
        note.textContent = 'Foto tidak tersedia';
        button.replaceWith(note);
        return;
      }
      const url = await readImageData(blob);
      if (!isVisible()) return;
      const image = new Image();
      image.alt = '';
      image.onload = () => {
        if (!isVisible()) return;
        button.prepend(image);
        button.setAttribute('aria-label', `Lihat foto absensi ${row.staff_name || 'karyawan'}`);
        label.textContent = 'Lihat foto';
        button.disabled = false;
      };
      image.onerror = () => {
        if (!isVisible()) return;
        label.textContent = 'Foto tidak tersedia';
      };
      image.src = url;
    } catch {
      if (!isVisible()) return;
      label.textContent = 'Coba muat foto lagi';
      button.removeAttribute('aria-label');
      button.disabled = false;
    }
  }

  function startPhotos() {
    const view = new AbortController();
    photoView = view;
    const buttons = results.querySelectorAll('[data-attendance-photo]');
    if (typeof IntersectionObserver === 'undefined') {
      buttons.forEach(button => void showThumbnail(button, view));
      return;
    }
    observer = new IntersectionObserver((entries, currentObserver) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting || view.signal.aborted) continue;
        currentObserver.unobserve(target);
        void showThumbnail(target, view);
      }
    }, { rootMargin: '100px 0px' });
    buttons.forEach(button => observer.observe(button));
  }

  function renderPage(page) {
    stopPhotos();
    results.innerHTML = reportResults(rows, page, report.timeZone);
    startPhotos();
  }

  surface.addEventListener('change', event => {
    if (event.target !== staff && event.target !== action) return;
    rows = report.rows.filter(row => (!staff.value || row.staff_name === staff.value)
      && (!action.value || row.action_type === action.value));
    renderPage(0);
  }, { signal });

  results.addEventListener('click', event => {
    const photo = event.target.closest('[data-attendance-photo]');
    if (photo && !photo.disabled) {
      const row = byId.get(photo.dataset.attendancePhoto);
      const url = photo.querySelector('img')?.src;
      if (!url) {
        void showThumbnail(photo, photoView);
        return;
      }
      const action = Object.hasOwn(actions, row.action_type) ? actions[row.action_type] : other;
      const when = new Intl.DateTimeFormat('id-ID', {
        timeZone: report.timeZone, dateStyle: 'medium', timeStyle: 'short',
      }).format(new Date(row.created_at));
      const panel = modal({
        title: 'Foto absensi',
        description: `${row.staff_name || 'Nama belum tercatat'} · ${action.label} · ${when}`,
        content: '<div data-attendance-photo-preview><img alt="Foto absensi karyawan"></div>',
      });
      panel.querySelector('img').src = url;
      return;
    }
    const button = event.target.closest('[data-attendance-page]');
    if (!button || button.disabled) return;
    const page = Number(button.dataset.attendancePage);
    renderPage(page);
    results.querySelector('[data-attendance-page]:not([disabled])')?.focus();
  }, { signal });
  startPhotos();
  signal?.addEventListener('abort', stopPhotos, { once: true });
  return stopPhotos;
}
