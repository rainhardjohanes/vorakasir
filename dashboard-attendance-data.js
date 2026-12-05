import { collect, validateRange } from '/dashboard-data.js';
import { resolveCashOutTimezone } from '/dashboard-manual-cash-out.js';
import { verifyOwner } from '/dashboard-operations-data.js';

const ATTENDANCE_FIELDS = 'id,outlet_id,staff_name,action_type,created_at,photo_url';
const DAY_MS = 86_400_000;
const SETTINGS_FIELDS = 'id,outlet_id,timezone:profile_data->timezone';

export async function loadAttendanceReport(client, user, outlet, range, signal) {
  const { start, end } = validateRange(range);
  await verifyOwner(client, user, outlet, signal);

  const inOutlet = row => row?.outlet_id === outlet.id;
  const settings = await collect(() => client.from('settings').select(SETTINGS_FIELDS)
    .eq('outlet_id', outlet.id), inOutlet, signal, 1);
  const timeZone = resolveCashOutTimezone(settings[0]?.timezone);
  const dateFormat = new Intl.DateTimeFormat('en-GB', {
    timeZone, calendar: 'gregory', numberingSystem: 'latn',
    year: 'numeric', month: '2-digit', day: '2-digit',
  });

  // Read a bounded UTC window before filtering by outlet calendar dates.
  // This keeps records at midnight even where the UTC offset changes mid-period.
  const earliest = new Date(Date.parse(start) - DAY_MS).toISOString();
  const latest = new Date(Date.parse(end) + 2 * DAY_MS).toISOString();
  const candidates = await collect(() => client.from('attendance_logs').select(ATTENDANCE_FIELDS)
    .eq('outlet_id', outlet.id).gte('created_at', earliest).lt('created_at', latest),
  row => inOutlet(row) && typeof row.created_at === 'string'
    && /(?:Z|[+-]\d{2}:\d{2})$/i.test(row.created_at)
    && Number.isFinite(Date.parse(row.created_at)), signal);
  const rows = candidates.filter(row => {
    const parts = Object.fromEntries(dateFormat.formatToParts(new Date(row.created_at))
      .map(part => [part.type, part.value]));
    const day = `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}`;
    return day >= start && day <= end;
  });
  rows.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id.localeCompare(a.id));
  return { outletId: outlet.id, timeZone, rows, range: { start, end } };
}
