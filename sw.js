// A+ Estoque: service worker simples.
// Páginas e arquivos do próprio site: tenta a internet primeiro e guarda uma cópia para abrir mesmo se a conexão cair.
// Os dados (Firebase) nunca passam por aqui: continuam sempre ao vivo.
const CACHE = 'a-estoqueshopee-v5-cadastro-garagem';
// Bibliotecas e fontes de CDN (versões fixas): abrem do aparelho e se atualizam em segundo plano.
const CDN = /^(cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com|www\.gstatic\.com)$/;
self.addEventListener('install', (e) => { self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (/firebaseio\.com|identitytoolkit|securetoken|firestore\.googleapis\.com/.test(url.host + url.pathname)) return;
  if (url.origin !== location.origin) {
    if (CDN.test(url.host) && (req.destination === 'script' || req.destination === 'style' || req.destination === 'font')) {
      e.respondWith(caches.open(CACHE).then(c => c.match(req).then(hit => {
        const net = fetch(req).then(res => { if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone()); return res; }).catch(() => hit);
        return hit || net;
      })));
    }
    return;
  }
  e.respondWith(
    fetch(req).then(res => {
      if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then(r => r || (req.mode === 'navigate' ? caches.match('./') : undefined)))
  );
});
