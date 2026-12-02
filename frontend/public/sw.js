/* SerraPoint — service worker minimo per l'installabilità PWA.
   Nessuna cache dell'app shell: le richieste passano sempre alla rete (così gli aggiornamenti sono immediati). */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(fetch(event.request).catch(() => caches.match(event.request)));
});
