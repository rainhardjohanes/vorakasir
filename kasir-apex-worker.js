// Route only. All POS code, business data, sessions and outbox stay on www.
'use strict';
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || req.mode !== 'navigate' || req.destination !== 'document' ||
      req.headers.has('authorization') || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== 'https://vorakasir.com' ||
      (url.pathname !== '/kasir' && url.pathname !== '/kasir/')) return;
  event.respondWith(Response.redirect('https://www.vorakasir.com' + url.pathname + url.search, 307));
});
