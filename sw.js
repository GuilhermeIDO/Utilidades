// Guarda o app no celular para abrir sem internet. Produtos e fotos não passam por aqui.
const CACHE = 'produtos-v1';
const ARQS = ['./', 'style.css', 'zip.js', 'app.js', 'figtree.woff2', 'manifest.webmanifest', 'icone-180.png', 'icone-192.png', 'icone-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQS)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k.startsWith('produtos-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
// Responde com o que está guardado e atualiza por trás; a versão nova vale na próxima abertura.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const chave = e.request.mode === 'navigate' ? './' : e.request;
  const rede = fetch(e.request).then(async r => { if (r.ok) { const copia = r.clone(); await (await caches.open(CACHE)).put(chave, copia); } return r; });
  e.waitUntil(rede.catch(() => {}));
  e.respondWith(caches.open(CACHE).then(c => c.match(chave)).then(r => r || rede));
});
