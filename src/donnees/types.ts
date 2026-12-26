// Formes des données, côté serveur (chiffré) et côté appareil (déchiffré, en mémoire seulement).

import type { ParametresKdf } from '../crypto/crypto'

/** Ligne de la table `coffre` : ne contient que du chiffré, des sels et des paramètres publics. */
export interface LigneCoffre {
  user_id: string
  /** Numéro de version de l'enveloppe : augmente à chaque changement (authentifié par le vérificateur). */
  compteur: number
  /** Identifiant public de la clé du coffre : change seulement lors d'une rotation complète. */
  id_cle: string
  sel: string
  kdf: ParametresKdf
  cle_mm: string
  iv_mm: string
  sel_secours: string
  cle_secours: string
  iv_secours: string
  verificateur: string
  iv_verif: string
  cree_le: string
  modifie_le: string
}

export const TYPES = ['identifiant', 'note', 'carte', 'identite', 'wifi', 'cle_api'] as const
export type TypeElement = (typeof TYPES)[number]

/** Ligne de la table `elements`. Le contenu (titre compris) est chiffré. */
export interface LigneElement {
  id: string
  type: TypeElement
  /** Clé du coffre utilisée (voir LigneCoffre.id_cle). */
  id_cle: string
  contenu: string
  iv: string
  /** Version : fait partie des données associées du chiffré, donc impossible à falsifier. */
  version: number
  cree_le: string
  modifie_le: string
  supprime: boolean
  maj_serveur?: string
}

/**
 * Ce qui est chiffré dans chaque ligne d'élément. L'état (archivé, corbeille, supprimé) est
 * chiffré lui aussi : le serveur ne peut ni l'imposer ni le lire.
 */
export interface Charge {
  contenu: Contenu | null
  archive: boolean
  corbeille_le: string | null
  supprime: boolean
}

/** Ligne de la table `historique` : une ancienne version chiffrée d'un élément. */
export interface LigneHistorique {
  id: string
  element_id: string
  version: number
  contenu: string
  iv: string
  cree_le: string
  maj_serveur?: string
}

/** Copie locale d'un élément, avec son état de synchronisation. */
export interface ElementLocal extends LigneElement {
  en_attente: boolean
  version_base: number | null
  /** Change à chaque écriture locale : sert à savoir si l'élément a bougé pendant un envoi. */
  jeton?: string
}

export interface HistoriqueLocal extends LigneHistorique {
  en_attente: boolean
}

export interface ChampPerso {
  nom: string
  valeur: string
  masque: boolean
}

/** Contenu déchiffré d'un élément. Mêmes clés pour tous les types ; `valeurs` dépend du type. */
export interface Contenu {
  titre: string
  favori: boolean
  dossier: string
  etiquettes: string[]
  notes: string
  urls: string[]
  valeurs: Record<string, string>
  perso: ChampPerso[]
  mdpChangeLe?: string
  /** Identifiants des fiches liées (liens réciproques, absents si aucun). */
  liees?: string[]
}

/** Élément ouvert en mémoire pendant que le coffre est déverrouillé. */
export interface ElementOuvert {
  id: string
  type: TypeElement
  contenu: Contenu
  version: number
  cree_le: string
  modifie_le: string
  archive: boolean
  corbeille_le: string | null
  en_attente: boolean
}

export interface DefChamp {
  cle: string
  libelle: string
  sorte: 'texte' | 'secret' | 'multiligne'
  auto?: string
}

export const LIBELLES_TYPES: Record<TypeElement, string> = {
  identifiant: 'Identifiant',
  note: 'Note sécurisée',
  carte: 'Carte',
  identite: 'Identité',
  wifi: 'Wi-Fi',
  cle_api: "Clé d'API",
}

export const CHAMPS: Record<TypeElement, DefChamp[]> = {
  identifiant: [
    { cle: 'utilisateur', libelle: "Nom d'utilisateur", sorte: 'texte', auto: 'username' },
    { cle: 'motDePasse', libelle: 'Mot de passe', sorte: 'secret' },
  ],
  note: [],
  carte: [
    { cle: 'titulaire', libelle: 'Titulaire', sorte: 'texte' },
    { cle: 'numero', libelle: 'Numéro', sorte: 'secret' },
    { cle: 'expiration', libelle: 'Expiration (MM/AA)', sorte: 'texte' },
    { cle: 'cvc', libelle: 'Code de sécurité', sorte: 'secret' },
    { cle: 'code', libelle: 'Code confidentiel', sorte: 'secret' },
  ],
  identite: [
    { cle: 'nom', libelle: 'Nom complet', sorte: 'texte' },
    { cle: 'naissance', libelle: 'Date de naissance', sorte: 'texte' },
    { cle: 'adresse', libelle: 'Adresse', sorte: 'multiligne' },
    { cle: 'telephone', libelle: 'Téléphone', sorte: 'texte' },
    { cle: 'email', libelle: 'E-mail', sorte: 'texte' },
    { cle: 'document', libelle: "Numéro de pièce d'identité", sorte: 'secret' },
  ],
  wifi: [
    { cle: 'ssid', libelle: 'Nom du réseau (SSID)', sorte: 'texte' },
    { cle: 'motDePasse', libelle: 'Mot de passe', sorte: 'secret' },
    { cle: 'securite', libelle: 'Sécurité (WPA2, WPA3…)', sorte: 'texte' },
  ],
  cle_api: [
    { cle: 'service', libelle: 'Service', sorte: 'texte' },
    { cle: 'cle', libelle: 'Clé', sorte: 'secret' },
  ],
}

export function contenuVide(): Contenu {
  return { titre: '', favori: false, dossier: '', etiquettes: [], notes: '', urls: [], valeurs: {}, perso: [] }
}

/** Le mot de passe d'un élément, s'il en a un (identifiant et Wi-Fi). */
export function motDePasseDe(e: { type: TypeElement; contenu: Contenu }): string {
  return e.type === 'identifiant' || e.type === 'wifi' ? e.contenu.valeurs.motDePasse ?? '' : ''
}

/** Vrai si `c` a la forme d'un contenu (données importées ou restaurées, donc non fiables). */
export function estContenu(c: unknown): c is Contenu {
  if (!c || typeof c !== 'object') return false
  const x = c as Record<string, unknown>
  return typeof x.titre === 'string' && (x.valeurs === undefined || (typeof x.valeurs === 'object' && x.valeurs !== null))
}

/** Remet un contenu non fiable dans une forme sûre (types attendus, chaînes seulement). */
export function normaliserContenu(c: Contenu): Contenu {
  const texte = (v: unknown) => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v))
  const liste = (v: unknown) => (Array.isArray(v) ? v.map(texte).filter(Boolean) : [])
  const valeurs: Record<string, string> = {}
  for (const [k, v] of Object.entries((c.valeurs ?? {}) as Record<string, unknown>)) valeurs[texte(k)] = texte(v)
  const perso = Array.isArray(c.perso)
    ? c.perso.filter((p) => p && typeof p === 'object').map((p) => ({ nom: texte(p.nom), valeur: texte(p.valeur), masque: p.masque === true }))
    : []
  const r: Contenu = {
    titre: texte(c.titre),
    favori: c.favori === true,
    dossier: texte(c.dossier),
    etiquettes: liste(c.etiquettes),
    notes: texte(c.notes),
    urls: liste(c.urls),
    valeurs,
    perso,
  }
  if (typeof c.mdpChangeLe === 'string') r.mdpChangeLe = c.mdpChangeLe
  const liees = liste(c.liees).filter((i) => /^[0-9a-f-]{36}$/i.test(i))
  if (liees.length) r.liees = [...new Set(liees)]
  return r
}
