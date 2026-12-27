// Inventory documents use the outlet's civil date, never the phone's timezone.
export function inventoryTimezone(profile = {}) {
  const zone = profile.timezone || profile.timeZone || profile.time_zone || 'Asia/Makassar';
  try { new Intl.DateTimeFormat('en', { timeZone: zone }).format(0); return zone; }
  catch { return 'Asia/Makassar'; }
}
const parts = (stamp, timezone) => Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
  timeZone: timezone, calendar: 'gregory', numberingSystem: 'latn', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
}).formatToParts(stamp).filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
export function inventoryBusinessDay(profile = {}, now = Date.now()) {
  const p = parts(now, inventoryTimezone(profile)); return `${p.year}-${p.month}-${p.day}`;
}
export function inventoryEffectiveAt(day, profile = {}, fixedCreatedAt) {
  if (typeof day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(day) || !Number.isFinite(Date.parse(`${day}T12:00:00Z`))
      || new Date(`${day}T12:00:00Z`).toISOString().slice(0, 10) !== day) throw new Error('Tanggal usaha tidak valid. Gunakan YYYY-MM-DD.');
  const timezone = inventoryTimezone(profile), target = Date.parse(`${day}T12:00:00Z`);
  let created=null;
  if(fixedCreatedAt!==undefined){
    const valid=typeof fixedCreatedAt==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(fixedCreatedAt)&&Number.isFinite(Date.parse(fixedCreatedAt));
    if(!valid||Number(fixedCreatedAt.slice(11,13))>23||Number(fixedCreatedAt.slice(14,16))>59||Number(fixedCreatedAt.slice(17,19))>59||new Date(`${fixedCreatedAt.slice(0,10)}T12:00:00Z`).toISOString().slice(0,10)!==fixedCreatedAt.slice(0,10))throw new Error('Waktu awal dokumen tidak valid.');
    created=Date.parse(fixedCreatedAt);
    if(day>inventoryBusinessDay(profile,created))throw new Error('Tanggal usaha tidak boleh berada setelah tanggal awal dokumen.');
  }
  let stamp = target;
  // Resolve noon in the outlet timezone. Validate the result rather than silently
  // moving a nonexistent civil date (some regions have skipped an entire date).
  for (let i = 0; i < 4; i++) {
    const p = parts(stamp, timezone), wall = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);
    const delta = target - wall; if (!delta) return new Date(created!==null&&inventoryBusinessDay(profile,created)===day?Math.min(stamp,created):stamp).toISOString(); stamp += delta;
  }
  throw new Error('Tanggal usaha tidak dapat dipetakan ke zona waktu outlet.');
}

/** Inclusive outlet civil dates -> exclusive UTC envelope, including DST days. */
export function inventoryBusinessRange(from, until, profile = {}) {
  const startNoon=Date.parse(inventoryEffectiveAt(from,profile)),endNoon=Date.parse(inventoryEffectiveAt(until,profile));
  if(from>until||Date.parse(until)-Date.parse(from)>366*86400000)throw new Error('Pilih rentang riwayat yang valid, maksimal 367 hari.');
  const boundary=(day,noon,exclusive)=>{
    let low=noon-72*3600000,high=noon+72*3600000;
    const after=stamp=>exclusive?inventoryBusinessDay(profile,stamp)>day:inventoryBusinessDay(profile,stamp)>=day;
    if(after(low)||!after(high))throw new Error('Batas tanggal usaha tidak dapat dipetakan ke zona waktu outlet.');
    while(high-low>1){const middle=Math.floor((low+high)/2);if(after(middle))high=middle;else low=middle;}
    return new Date(high).toISOString();
  };
  return {from,until,p_from:boundary(from,startNoon,false),p_until:boundary(until,endNoon,true),timeZone:inventoryTimezone(profile)};
}
