const BUCKET = 'attendance_photos';
const OBJECT_PREFIX = `storage://${BUCKET}/`;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_PHOTO_SIZE = 5 * 1024 * 1024;
const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const FLAT_SCOPE = new RegExp(`^(?:ATT-${UUID}-|${UUID}$)`, 'i');

function photoPath(reference, outletId, publicBase) {
  const isObject = reference.startsWith(OBJECT_PREFIX);
  const isLegacy = !isObject && typeof publicBase === 'string' && publicBase.startsWith('https://')
    && publicBase.endsWith(`/object/public/${BUCKET}/`) && reference.startsWith(publicBase);
  if (!isObject && !isLegacy) return null;
  let path = reference.slice((isObject ? OBJECT_PREFIX : publicBase).length);
  if (isLegacy) {
    try { path = decodeURIComponent(path.split(/[?#]/, 1)[0]); }
    catch { return null; }
  }
  if (path.length > 1024 || /[\\%?#\u0000-\u001f\u007f]/u.test(path)) return null;
  const segments = path.split('/');
  if (segments.some(segment => !segment || segment === '.' || segment === '..')) return null;
  if (segments.length > 1) return segments[0] === outletId ? path : null;
  if (path.startsWith(`ATT-${outletId}-`)) return path;
  // One historical flat object has an exact ownership exception in Storage RLS.
  // Only same-project public references can use it, and access still requires auth.
  return isLegacy && !FLAT_SCOPE.test(path) ? path : null;
}

export async function loadAttendancePhoto(client, reference, outletId, signal) {
  if (typeof reference !== 'string' || !reference || typeof outletId !== 'string' || !outletId) return null;
  signal?.throwIfAborted();
  const bucket = client.storage.from(BUCKET);
  const base = bucket.getPublicUrl('').data.publicUrl;
  const path = photoPath(reference, outletId, base);
  if (!path) return null;

  const request = new AbortController();
  const abort = () => request.abort(signal.reason);
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(() => request.abort(), 12_000);
  try {
    // Download through the authenticated endpoint. The stored legacy URL is
    // used only to identify the object and is never opened by the browser.
    const { data, error } = await bucket.download(path, {}, { cache: 'no-store', signal: request.signal });
    request.signal.throwIfAborted();
    if (error || !data || data.size <= 0 || data.size > MAX_PHOTO_SIZE || !IMAGE_TYPES.has(data.type)) {
      throw new Error('Foto absensi tidak dapat ditampilkan.');
    }
    return data;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}
