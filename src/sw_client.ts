// Enregistrement du service worker (fonctionnement hors ligne) et mises à jour.
// Une nouvelle version n'est jamais activée en silence : un bandeau propose « Mettre à jour ».

import { bouton, h, toast } from './ui/dom'

let attente: ServiceWorker | null = null

function bandeau(sw: ServiceWorker) {
  attente = sw
  if (document.getElementById('bandeau-maj')) return
  const b = h(
    'div',
    { id: 'bandeau-maj', role: 'status' },
    h('span', { text: 'Une nouvelle version de Chiave est disponible.' }),
    bouton('Mettre à jour', () => {
      attente?.postMessage('activer')
    }, { class: 'principal' }),
  )
  document.body.append(b)
}

export async function enregistrerSw(): Promise<void> {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return
  const reg = await navigator.serviceWorker.register(urlServiceWorker() as unknown as string, { scope: import.meta.env.BASE_URL })
  if (reg.waiting && navigator.serviceWorker.controller) bandeau(reg.waiting)
  reg.addEventListener('updatefound', () => {
    const n = reg.installing
    n?.addEventListener('statechange', () => {
      if (n.state === 'installed' && navigator.serviceWorker.controller) bandeau(n)
    })
  })
  // Recharger seulement quand une version déjà en place est remplacée (après « Mettre à jour »),
  // pas lors de la toute première installation, qui prend la main sans changer le code affiché.
  let premiere = !navigator.serviceWorker.controller
  let recharge = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (premiere) {
      premiere = false
      return
    }
    if (recharge) return
    recharge = true
    location.reload()
  })
  setInterval(() => void reg.update().catch(() => undefined), 60 * 60 * 1000)
}

export async function rechercherMiseAJour(signaler = false): Promise<void> {
  const reg = await navigator.serviceWorker?.getRegistration()
  if (!reg) {
    if (signaler) toast('Mises à jour indisponibles dans ce mode.')
    return
  }
  try {
    await reg.update()
  } catch {
    if (signaler) toast('Recherche impossible : hors ligne ?')
    return
  }
  if (reg.waiting || reg.installing) bandeau((reg.waiting ?? reg.installing)!)
  else if (signaler) toast('Chiave est à jour.')
}

/**
 * Trusted Types : la CSP n'accepte qu'une politique, « chiave », qui ne laisse passer qu'une seule
 * adresse de script, celle du service worker de l'app. Toute autre insertion de script ou de HTML
 * à partir d'une chaîne est bloquée par le navigateur.
 */
function urlServiceWorker(): unknown {
  const attendue = `${import.meta.env.BASE_URL}sw.js`
  const tt = (globalThis as unknown as { trustedTypes?: { createPolicy(n: string, r: { createScriptURL(u: string): string }): { createScriptURL(u: string): unknown } } }).trustedTypes
  if (!tt) return attendue
  const politique = tt.createPolicy('chiave', {
    createScriptURL: (u: string) => {
      if (u !== attendue) throw new TypeError('Adresse de script refusée')
      return u
    },
  })
  return politique.createScriptURL(attendue)
}
