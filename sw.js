// Guarda o app no celular para abrir sem internet. Produtos e fotos não passam por aqui.
const CACHE = 'produtos-v7';
const ARQS = ['./', 'style.css', 'zip.js', 'app.js', 'drive.js', 'exemplos.js', 'figtree.woff2', 'manifest.webmanifest', 'icone-180.png', 'icone-192.png', 'icone-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQS.map(a => new Request(a, {cache: 'reload'})))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k.startsWith('produtos-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
// Responde com o que está guardado. Para publicar mudanças, aumente a versão de CACHE: todos os arquivos trocam juntos.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const chave = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then(c => c.match(chave)).then(r => r || fetch(e.request)));
});
