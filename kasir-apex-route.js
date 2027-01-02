(() => {
  'use strict';
  if (location.origin !== 'https://vorakasir.com' ||
      !['/kasir','/kasir/'].includes(location.pathname)) return;
  const target = 'https://www.vorakasir.com' + location.pathname + location.search + location.hash;
  const link = document.querySelector('a');
  if (link) link.href = target;
  let navigated = false;
  function openCashier() {
    if (navigated) return;
    navigated = true;
    location.replace(target);
  }
  // Do not block a cashier online when the browser disallows offline setup.
  setTimeout(openCashier, 6500);
  (async () => {
    if (!window.isSecureContext || !('serviceWorker' in navigator)) return;
    const reg = await navigator.serviceWorker.register('/kasir/apex-worker.js',
      {scope:'/kasir',updateViaCache:'none'});
    if (!reg.active) await navigator.serviceWorker.ready;
  })().then(openCashier, openCashier);
})();
