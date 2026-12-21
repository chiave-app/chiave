// Import depuis Chrome / Gestionnaire de mots de passe Google, iCloud Trousseau, Bitwarden (JSON
// non chiffré) et CSV générique avec correspondance des colonnes. Tout se passe sur l'appareil.

import { lireCsv } from './csv'
import { contenuVide, type Contenu, type TypeElement } from '../donnees/types'

export interface ElementImporte {
  type: TypeElement
  contenu: Contenu
}

export type Format = 'chrome' | 'icloud' | 'bitwarden' | 'generique' | 'chiave'

export const CHAMPS_CIBLES = ['titre', 'url', 'utilisateur', 'motDePasse', 'notes', 'dossier'] as const
export type ChampCible = (typeof CHAMPS_CIBLES)[number]
export const LIBELLES_CIBLES: Record<ChampCible, string> = {
  titre: 'Titre',
  url: 'URL',
  utilisateur: "Nom d'utilisateur",
  motDePasse: 'Mot de passe',
  notes: 'Notes',
  dossier: 'Dossier',
}

export type Correspondance = Partial<Record<ChampCible, number>>

function norm(s: string): string {
  return s.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

/** Devine le format et la correspondance des colonnes à partir de l'en-tête. */
export function detecter(texte: string): { format: Format; entetes: string[]; lignes: string[][]; correspondance: Correspondance } {
  const t = texte.trim()
  if (t.startsWith('{')) {
    const j = JSON.parse(t)
    if (j && j.format === 'chiave-export') return { format: 'chiave', entetes: [], lignes: [], correspondance: {} }
    if (j && j.encrypted === true) throw new Error('Cet export Bitwarden est chiffré : exportez-le au format « .json » non chiffré.')
    if (j && Array.isArray(j.items)) return { format: 'bitwarden', entetes: [], lignes: [], correspondance: {} }
    throw new Error('Fichier JSON non reconnu.')
  }
  const toutes = lireCsv(texte)
  if (!toutes.length) throw new Error('Fichier vide.')
  const entetes = toutes[0]
  const lignes = toutes.slice(1)
  const e = entetes.map(norm)
  const idx = (...noms: string[]) => {
    const i = e.findIndex((x) => noms.includes(x))
    return i >= 0 ? i : undefined
  }
  const correspondance: Correspondance = {
    titre: idx('name', 'title', 'titre', 'nom'),
    url: idx('url', 'website', 'uri', 'login_uri', 'site', 'adresse'),
    utilisateur: idx('username', 'login', 'login_username', 'user', 'utilisateur', "nom d'utilisateur", 'identifiant', 'email'),
    motDePasse: idx('password', 'login_password', 'mot de passe', 'motdepasse', 'mdp'),
    notes: idx('note', 'notes', 'comment', 'commentaire'),
    dossier: idx('folder', 'dossier', 'group', 'groupe'),
  }
  let format: Format = 'generique'
  const sig = e.join(',')
  if (sig.startsWith('name,url,username,password')) format = 'chrome'
  else if (sig.startsWith('title,url,username,password')) format = 'icloud'
  return { format, entetes, lignes, correspondance }
}

function hote(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function identifiant(titre: string, url: string, utilisateur: string, motDePasse: string, notes: string, dossier = ''): ElementImporte {
  const c = contenuVide()
  c.titre = titre.trim() || hote(url.trim()) || utilisateur.trim() || 'Sans titre'
  c.urls = url.trim() ? [url.trim()] : []
  c.valeurs = { utilisateur, motDePasse }
  c.notes = notes
  c.dossier = dossier.trim()
  return { type: 'identifiant', contenu: c }
}

export function depuisCsv(lignes: string[][], m: Correspondance): ElementImporte[] {
  const v = (l: string[], k: ChampCible) => (m[k] === undefined ? '' : l[m[k]!] ?? '')
  return lignes
    .filter((l) => l.some((x) => x.trim() !== ''))
    .map((l) => identifiant(v(l, 'titre'), v(l, 'url'), v(l, 'utilisateur'), v(l, 'motDePasse'), v(l, 'notes'), v(l, 'dossier')))
}

interface BwItem {
  type: number
  name?: string
  notes?: string | null
  favorite?: boolean
  folderId?: string | null
  login?: { username?: string | null; password?: string | null; uris?: { uri?: string | null }[] | null; totp?: string | null }
  card?: Record<string, string | null>
  identity?: Record<string, string | null>
  fields?: { name?: string | null; value?: string | null; type?: number }[] | null
}

export function depuisBitwarden(texte: string): { elements: ElementImporte[]; totpIgnores: number } {
  const j = JSON.parse(texte) as { items: BwItem[]; folders?: { id: string; name: string }[] }
  const dossiers = new Map((j.folders ?? []).map((f) => [f.id, f.name]))
  let totpIgnores = 0
  const s = (x: unknown) => (typeof x === 'string' ? x : '')
  const elements: ElementImporte[] = []
  for (const it of j.items) {
    const c = contenuVide()
    c.titre = s(it.name) || 'Sans titre'
    c.notes = s(it.notes)
    c.favori = !!it.favorite
    c.dossier = it.folderId ? dossiers.get(it.folderId) ?? '' : ''
    c.perso = (it.fields ?? []).map((f) => ({ nom: s(f.name), valeur: s(f.value), masque: f.type === 1 }))
    let type: TypeElement = 'note'
    if (it.type === 1 && it.login) {
      type = 'identifiant'
      c.valeurs = { utilisateur: s(it.login.username), motDePasse: s(it.login.password) }
      c.urls = (it.login.uris ?? []).map((u) => s(u.uri)).filter(Boolean)
      if (it.login.totp) totpIgnores++
    } else if (it.type === 3 && it.card) {
      type = 'carte'
      const k = it.card
      c.valeurs = {
        titulaire: s(k.cardholderName),
        numero: s(k.number),
        expiration: k.expMonth && k.expYear ? `${String(k.expMonth).padStart(2, '0')}/${String(k.expYear).slice(-2)}` : '',
        cvc: s(k.code),
      }
    } else if (it.type === 4 && it.identity) {
      type = 'identite'
      const k = it.identity
      c.valeurs = {
        nom: [k.title, k.firstName, k.middleName, k.lastName].filter(Boolean).join(' '),
        adresse: [k.address1, k.address2, k.address3, [k.postalCode, k.city].filter(Boolean).join(' '), k.country].filter(Boolean).join('\n'),
        telephone: s(k.phone),
        email: s(k.email),
        document: s(k.passportNumber) || s(k.licenseNumber) || s(k.ssn),
      }
    }
    elements.push({ type, contenu: c })
  }
  return { elements, totpIgnores }
}

/** Nombre de lignes iCloud qui contenaient un code TOTP (non importé : il reste dans l'app d'authentification). */
export function compterTotpIcloud(entetes: string[], lignes: string[][]): number {
  const i = entetes.map(norm).indexOf('otpauth')
  return i < 0 ? 0 : lignes.filter((l) => (l[i] ?? '').trim()).length
}
