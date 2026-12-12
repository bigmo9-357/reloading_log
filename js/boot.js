// boot.js - small startup helpers that must live in a file (not inline) because the server
// sends a content security policy that blocks inline scripts.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('service-worker.js').catch(() => { /* offline install is a bonus */ });
  });
}
