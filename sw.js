// Il service worker della pagina del telefono: tiene sul telefono i file della pagina, così si
// apre anche senza rete. I dati (la fotografia e le richieste) non passano da qui: li tiene la
// pagina nella memoria del telefono.
//
// Quando cambia un file della pagina va cambiata VERSIONE: il telefono scarica tutto di nuovo e
// usa i file nuovi dall'apertura dopo.

const VERSIONE = 'oggi-1';
const FILE = ['./', 'index.html', 'telefono.css', 'telefono.js', 'stato.js', 'fonte.js', 'manifest.webmanifest', 'icona-180.png', 'icona-192.png', 'icona-512.png'];
// Sul PC, mentre si prova, prima la rete: le modifiche si vedono subito.
const sulPC = ['localhost', '127.0.0.1', '[::1]'].includes(self.location.hostname);

self.addEventListener('install', (evento) => {
  evento.waitUntil(
    caches
      .open(VERSIONE)
      .then((c) => c.addAll(FILE.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches
      .keys()
      .then((chiavi) => Promise.all(chiavi.filter((k) => k !== VERSIONE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (evento) => {
  const r = evento.request;
  const url = new URL(r.url);
  if (r.method !== 'GET' || url.origin !== self.location.origin || url.pathname.includes('/api/')) return;
  if (/arretrato\.html$/.test(url.pathname)) return;
  const dellaPagina = r.mode === 'navigate' || FILE.some((f) => f !== './' && url.pathname.endsWith(`/${f}`));
  if (!dellaPagina) return; // l'arretrato e il resto: solo dalla rete
  // Aprendo la pagina con un indirizzo qualsiasi (con ?... o #...) si dà la pagina.
  const chiave = r.mode === 'navigate' && !/\.html$/.test(url.pathname) ? './' : r;
  if (sulPC) {
    evento.respondWith(fetch(r).catch(() => caches.match(chiave, { ignoreSearch: true })));
    return;
  }
  evento.respondWith(caches.match(chiave, { ignoreSearch: true }).then((trovato) => trovato || fetch(r)));
});
