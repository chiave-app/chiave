// Générateur de mots de passe et de phrases de passe. Aléa : crypto.getRandomValues uniquement.

import { MOTS_FR } from '../data/mots_fr'

/** Entier uniforme dans [0, n) par tirage avec rejet (aucun biais de modulo). */
export function entierAleatoire(n: number): number {
  if (!Number.isInteger(n) || n <= 0 || n > 2 ** 32) throw new Error('borne invalide')
  const limite = Math.floor(2 ** 32 / n) * n
  const t = new Uint32Array(1)
  for (;;) {
    crypto.getRandomValues(t)
    if (t[0] < limite) return t[0] % n
  }
}

export interface OptionsMdp {
  longueur: number
  minuscules: boolean
  majuscules: boolean
  chiffres: boolean
  symboles: boolean
  sansAmbigus: boolean
}

export const OPTIONS_MDP_DEFAUT: OptionsMdp = {
  longueur: 20,
  minuscules: true,
  majuscules: true,
  chiffres: true,
  symboles: true,
  sansAmbigus: true,
}

const JEUX = {
  minuscules: 'abcdefghijklmnopqrstuvwxyz',
  majuscules: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  chiffres: '0123456789',
  symboles: '!#$%&*+-=?@^_~.,:;/()[]{}',
}
const AMBIGUS = new Set('Il1O0o|`\'"{}[]()/\\.,:;'.split(''))

export function jeuxActifs(o: OptionsMdp): string[] {
  const jeux: string[] = []
  for (const k of ['minuscules', 'majuscules', 'chiffres', 'symboles'] as const) {
    if (!o[k]) continue
    const j = o.sansAmbigus ? [...JEUX[k]].filter((c) => !AMBIGUS.has(c)).join('') : JEUX[k]
    jeux.push(j)
  }
  return jeux
}

/** Mot de passe aléatoire contenant au moins un caractère de chaque type demandé. */
export function genererMotDePasse(o: OptionsMdp): string {
  const longueur = Math.min(64, Math.max(12, Math.floor(o.longueur)))
  const jeux = jeuxActifs(o)
  if (!jeux.length) throw new Error('Choisissez au moins un type de caractères.')
  const tous = jeux.join('')
  const c: string[] = jeux.map((j) => j[entierAleatoire(j.length)])
  while (c.length < longueur) c.push(tous[entierAleatoire(tous.length)])
  // Mélange de Fisher-Yates pour ne pas laisser les caractères imposés en tête.
  for (let i = c.length - 1; i > 0; i--) {
    const j = entierAleatoire(i + 1)
    ;[c[i], c[j]] = [c[j], c[i]]
  }
  return c.join('')
}

export function entropieMotDePasse(o: OptionsMdp): number {
  const n = jeuxActifs(o).join('').length
  return n ? Math.floor(Math.min(64, Math.max(12, o.longueur)) * Math.log2(n)) : 0
}

export interface OptionsPhrase {
  mots: number
  separateur: string
  majuscule: boolean
  chiffre: boolean
}

export const OPTIONS_PHRASE_DEFAUT: OptionsPhrase = { mots: 6, separateur: '-', majuscule: false, chiffre: false }

export function genererPhrase(o: OptionsPhrase): string {
  const n = Math.min(12, Math.max(4, Math.floor(o.mots)))
  const mots: string[] = []
  for (let i = 0; i < n; i++) {
    let m = MOTS_FR[entierAleatoire(MOTS_FR.length)]
    if (o.majuscule) m = m[0].toUpperCase() + m.slice(1)
    mots.push(m)
  }
  if (o.chiffre) {
    const i = entierAleatoire(n)
    mots[i] += String(entierAleatoire(10))
  }
  return mots.join(o.separateur)
}

export function entropiePhrase(o: OptionsPhrase): number {
  const n = Math.min(12, Math.max(4, o.mots))
  return Math.floor(n * Math.log2(MOTS_FR.length) + (o.chiffre ? Math.log2(10 * n) : 0))
}
