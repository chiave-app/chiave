// Service worker de Chiave (modèle : les marqueurs sont remplacés au build).
// Il ne voit passer que les fichiers de l'app et des requêtes chiffrées : il ne met jamais en
// cache les réponses de Supabase ni de Have I Been Pwned.

const VERSION = '__VERSION_SW__'
const CACHE = `chiave-${VERSION}`
const FICHIERS = __FICHIERS__

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS)))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((cles) => Promise.all(cles.filter((k) => k.startsWith('chiave-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('message', (e) => {
  if (e.data === 'activer') self.skipWaiting()
})

// ignoreVary : les scripts de Vite sont chargés en mode « cors » (en-tête Origin) ; un serveur qui
// répond « Vary: Origin » rendrait sinon le cache inutilisable hors ligne.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return
  if (e.request.mode === 'navigate') {
    e.respondWith(caches.match('./', { cacheName: CACHE, ignoreVary: true }).then((r) => r || fetch(e.request)))
    return
  }
  e.respondWith(caches.match(e.request, { cacheName: CACHE, ignoreVary: true }).then((r) => r || fetch(e.request)))
})
