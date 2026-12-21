// Formes des données, côté serveur (chiffré) et côté appareil (déchiffré, en mémoire seulement).

import type { ParametresKdf } from '../crypto/crypto'

/** Ligne de la table `coffre` : ne contient que du chiffré, des sels et des paramètres publics. */
export interface LigneCoffre {
  user_id: string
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
  contenu: string
  iv: string
  version: number
  cree_le: string
  modifie_le: string
  archive: boolean
  corbeille_le: string | null
  supprime: boolean
  maj_serveur?: string
}

/** Ligne de la table `historique` : une ancienne version chiffrée d'un élément. */
export interface LigneHistorique {
  id: string
  element_id: string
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
