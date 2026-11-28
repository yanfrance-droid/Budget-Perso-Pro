// Service Worker minimal strictement passif : valide l'installabilité PWA Chromium
// sans jamais mettre en cache /api/* ni altérer les en-têtes no-cache de index.html.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.pathname.startsWith('/api/')) {
    return;
  }
  // Pass-through réseau natif sans stockage en cache
});
