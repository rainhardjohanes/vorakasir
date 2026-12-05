(() => {
  const path = location.pathname;
  if (!window.isSecureContext || !('serviceWorker' in navigator) || location.search || location.hash ||
      !(path === '/kasir' || path.startsWith('/kasir/')) || /^\/kasir\/pancajaya(?:\/|$)/.test(path)) return;
  navigator.serviceWorker.register('/kasir/offline-worker.js', { scope: '/kasir', updateViaCache: 'none' }).catch(() => {});
})();
