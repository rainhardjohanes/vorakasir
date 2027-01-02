(() => {
  const base = "/kasir/pancajaya";
  const path = location.pathname;
  if (!window.isSecureContext || !('serviceWorker' in navigator) || location.search || location.hash ||
      !(path === base || path.startsWith(base + '/')) ||
      (base === '/kasir' && /^\/kasir\/pancajaya(?:\/|$)/.test(path))) return;
  const install = scope => navigator.serviceWorker.register(scope + '/offline-worker.js',
    { scope, updateViaCache: 'none' }).catch(() => {});
  install(base);
  if (base !== '/kasir') install('/kasir');
})();
