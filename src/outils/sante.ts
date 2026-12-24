// Santé du coffre : mots de passe faibles, réutilisés, anciens ; fuites connues (sur demande).

import { evaluer } from './force'
import { motDePasseDe, type ElementOuvert } from '../donnees/types'

export const UN_AN_MS = 365 * 24 * 3600 * 1000

export interface Diagnostic {
  faibles: Set<string>
  reutilises: Set<string>
  anciens: Set<string>
}

function actifs(elements: ElementOuvert[]): ElementOuvert[] {
  return elements.filter((e) => !e.corbeille_le && motDePasseDe(e))
}

export function reutilises(elements: ElementOuvert[]): Set<string> {
  const parMdp = new Map<string, string[]>()
  for (const e of actifs(elements)) {
    const m = motDePasseDe(e)
    parMdp.set(m, [...(parMdp.get(m) ?? []), e.id])
  }
  const out = new Set<string>()
  for (const ids of parMdp.values()) if (ids.length > 1) ids.forEach((i) => out.add(i))
  return out
}

export function estAncien(e: ElementOuvert, maintenant = Date.now()): boolean {
  const d = Date.parse(e.contenu.mdpChangeLe ?? e.cree_le)
  return Number.isFinite(d) && maintenant - d > UN_AN_MS
}

export async function diagnostiquer(elements: ElementOuvert[]): Promise<Diagnostic> {
  const faibles = new Set<string>()
  const anciens = new Set<string>()
  for (const e of actifs(elements)) {
    const m = motDePasseDe(e)
    const perso = [e.contenu.titre, e.contenu.valeurs.utilisateur ?? ''].filter(Boolean)
    if ((await evaluer(m, perso)).score < 3) faibles.add(e.id)
    if (estAncien(e)) anciens.add(e.id)
  }
  return { faibles, reutilises: reutilises(elements), anciens }
}

async function sha1Hex(s: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s)))
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()
}

export const URL_HIBP = 'https://api.pwnedpasswords.com/range/'

/**
 * Have I Been Pwned, API « range » (k-anonymat) : seuls les 5 premiers caractères de l'empreinte
 * SHA-1 sont envoyés. Le service renvoie toutes les empreintes qui commencent ainsi, et la
 * comparaison se fait ici. Rend le nombre de fuites connues (0 si aucune).
 */
export async function fuites(mdp: string, recuperer: typeof fetch = fetch): Promise<number> {
  const h = await sha1Hex(mdp)
  const prefixe = h.slice(0, 5)
  const suffixe = h.slice(5)
  const r = await recuperer(URL_HIBP + prefixe, {
    headers: { 'Add-Padding': 'true' },
    referrerPolicy: 'no-referrer',
    credentials: 'omit',
    cache: 'no-store',
  })
  if (!r.ok) throw new Error(`Service indisponible (${r.status})`)
  for (const ligne of (await r.text()).split('\n')) {
    const [s, n] = ligne.trim().split(':')
    if (s === suffixe) return Number(n) || 0
  }
  return 0
}

/** Vérifie chaque mot de passe distinct une seule fois. */
export async function verifierFuites(
  elements: ElementOuvert[],
  progression?: (fait: number, total: number) => void,
): Promise<Map<string, number>> {
  const parMdp = new Map<string, string[]>()
  for (const e of actifs(elements)) {
    const m = motDePasseDe(e)
    parMdp.set(m, [...(parMdp.get(m) ?? []), e.id])
  }
  const out = new Map<string, number>()
  let fait = 0
  for (const [m, ids] of parMdp) {
    const n = await fuites(m)
    if (n > 0) ids.forEach((i) => out.set(i, n))
    progression?.(++fait, parMdp.size)
  }
  return out
}
