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
  const reg = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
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
