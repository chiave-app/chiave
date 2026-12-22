// Service worker de Chiave (modèle : les marqueurs sont remplacés au build).
// Il ne voit passer que les fichiers de l'app et des requêtes chiffrées : il ne met jamais en
// cache les réponses de Supabase ni de Have I Been Pwned.

const VERSION = '__VERSION_SW__'
const CACHE = `chiave-${VERSION}`
// Chemin (relatif à la portée) -> empreinte SHA-256 en base64 du fichier de cette version.
const EMPREINTES = __EMPREINTES__
const PORTEE = new URL('./', self.location).href

async function empreinte(reponse) {
  const octets = await reponse.clone().arrayBuffer()
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', octets))
  let b = ''
  for (const x of h) b += String.fromCharCode(x)
  return btoa(b)
}

function chemin(url) {
  const u = new URL(url)
  u.search = ''
  u.hash = ''
  if (!u.href.startsWith(PORTEE)) return null
  const c = u.href.slice(PORTEE.length)
  return c === '' || c === 'index.html' ? './' : c
}

// Installation : chaque fichier est téléchargé et vérifié ; une seule empreinte fausse annule
// l'installation (l'ancienne version reste en place).
self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const c = await caches.open(CACHE)
      for (const [f, attendue] of Object.entries(EMPREINTES)) {
        const r = await fetch(new Request(f, { cache: 'no-store' }))
        if (!r.ok || (await empreinte(r)) !== attendue) throw new Error(`Fichier refusé : ${f}`)
        await c.put(f, r)
      }
    })(),
  )
})

// Sert un fichier de l'app seulement si son empreinte est la bonne ; sinon, le retélécharge et
// le vérifie ; en dernier recours, une erreur plutôt qu'un fichier modifié.
async function servir(f) {
  const attendue = EMPREINTES[f]
  const c = await caches.open(CACHE)
  const enCache = await c.match(f, { ignoreVary: true })
  if (enCache && (await empreinte(enCache)) === attendue) return enCache
  try {
    const r = await fetch(new Request(f, { cache: 'no-store' }))
    if (r.ok && (await empreinte(r)) === attendue) {
      await c.put(f, r.clone())
      return r
    }
  } catch {
    /* hors ligne : rien de vérifiable à servir */
  }
  return new Response('Fichier de l’app refusé : contenu inattendu. Rechargez la page plus tard.', {
    status: 502,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  })
}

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
    e.respondWith(servir('./'))
    return
  }
  const f = chemin(e.request.url)
  if (f && f in EMPREINTES) e.respondWith(servir(f))
})
