// Couche cryptographique de Chiave.
//
// Schéma (voir LECONS.md et SECURITE.md) :
// - mot de passe maître --Argon2id--> clé dérivée (KEK maître)
// - clé de secours (256 bits) --HKDF-SHA256--> clé dérivée (KEK secours)
// - clé de coffre (AES-256, aléatoire) chiffrée (« enveloppée ») par chacune des deux KEK
// - chaque élément est chiffré par la clé de coffre en AES-256-GCM, IV aléatoire de 12 octets,
//   avec des « données associées » (AAD) qui lient le chiffré à son identifiant.
//
// Rien ici n'écrit sur disque ni ne journalise : les fonctions reçoivent et rendent des valeurs.

import { argon2id } from 'hash-wasm'
import { aleatoire, depuisBase64, effacer, octetsVersTexte, texteVersOctets, versBase64 } from './encodage'

export interface ParametresKdf {
  algo: 'argon2id'
  memoireKio: number
  iterations: number
  parallelisme: number
}

/** Minimum imposé par le cahier des charges : 64 Mio, 3 itérations, parallélisme 1. */
export const KDF_MINIMUM: ParametresKdf = { algo: 'argon2id', memoireKio: 65536, iterations: 3, parallelisme: 1 }
export const KDF_DEFAUT: ParametresKdf = { ...KDF_MINIMUM }
export const TAILLE_SEL = 16
export const TAILLE_IV = 12

export interface Chiffre {
  iv: string // Base64, 12 octets
  ct: string // Base64, chiffré + tag GCM de 16 octets
}

export function verifierParametres(p: ParametresKdf): void {
  if (
    p.algo !== 'argon2id' ||
    !Number.isInteger(p.memoireKio) ||
    !Number.isInteger(p.iterations) ||
    !Number.isInteger(p.parallelisme) ||
    p.memoireKio < KDF_MINIMUM.memoireKio ||
    p.iterations < KDF_MINIMUM.iterations ||
    p.parallelisme < 1 ||
    // Plafonds : au-delà, un serveur malveillant pourrait faire planter l'onglet à chaque essai.
    p.memoireKio > 524288 ||
    p.iterations > 10 ||
    p.parallelisme > 4
  ) {
    // Refuse aussi des paramètres affaiblis par un serveur malveillant.
    throw new Error('Paramètres de dérivation invalides')
  }
}

/** Normalise le mot de passe (NFC) pour qu'un « é » tapé sur iPhone ou sur PC donne les mêmes octets. */
export function normaliserMotDePasse(mdp: string): string {
  return mdp.normalize('NFC')
}

async function importerKek(brut: Uint8Array, usages: KeyUsage[]): Promise<CryptoKey> {
  try {
    return await crypto.subtle.importKey('raw', brut as BufferSource, { name: 'AES-GCM' }, false, usages)
  } finally {
    effacer(brut)
  }
}

async function argon(motDePasse: string, sel: Uint8Array, p: ParametresKdf, usages: KeyUsage[]): Promise<CryptoKey> {
  verifierParametres(p)
  if (sel.length !== TAILLE_SEL) throw new Error('Sel invalide')
  const mdp = texteVersOctets(normaliserMotDePasse(motDePasse))
  try {
    const brut = await argon2id({
      password: mdp,
      salt: sel,
      parallelism: p.parallelisme,
      iterations: p.iterations,
      memorySize: p.memoireKio,
      hashLength: 32,
      outputType: 'binary',
    })
    return await importerKek(brut, usages)
  } finally {
    effacer(mdp)
  }
}

/** Dérive la KEK maître (non extractible). Elle ne sert qu'à envelopper la clé du coffre. */
export function deriverKekMaitre(motDePasse: string, sel: Uint8Array, p: ParametresKdf): Promise<CryptoKey> {
  return argon(motDePasse, sel, p, ['wrapKey', 'unwrapKey'])
}

/** Dérive la clé d'un export chiffré (non extractible), à partir du mot de passe d'export. */
export function deriverCleExport(motDePasse: string, sel: Uint8Array, p: ParametresKdf): Promise<CryptoKey> {
  return argon(motDePasse, sel, p, ['encrypt', 'decrypt'])
}

/** Dérive la KEK de secours depuis la clé de secours (déjà 256 bits d'aléa : HKDF suffit). */
export async function deriverKekSecours(cleSecours: Uint8Array, sel: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', cleSecours as BufferSource, 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: sel as BufferSource, info: texteVersOctets('chiave/secours/v1') as BufferSource },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey'],
  )
}

/** Nouvelle clé de coffre. Extractible uniquement pour pouvoir être enveloppée. */
export async function genererCleCoffre(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'])
}

export async function envelopper(cleCoffre: CryptoKey, kek: CryptoKey, aad: string): Promise<Chiffre> {
  const iv = aleatoire(TAILLE_IV)
  const ct = await crypto.subtle.wrapKey('raw', cleCoffre, kek, {
    name: 'AES-GCM',
    iv: iv as BufferSource,
    additionalData: texteVersOctets(aad) as BufferSource,
  })
  return { iv: versBase64(iv), ct: versBase64(new Uint8Array(ct)) }
}

/**
 * Ouvre l'enveloppe. Échoue (exception) si la KEK est fausse ou si l'enveloppe a été modifiée :
 * le tag GCM est vérifié par WebCrypto.
 * Par défaut la clé rendue n'est pas extractible ; `extractible` sert seulement à la ré-envelopper.
 */
export async function ouvrirEnveloppe(env: Chiffre, kek: CryptoKey, aad: string, extractible = false): Promise<CryptoKey> {
  const iv = depuisBase64(env.iv)
  if (iv.length !== TAILLE_IV) throw new Error('IV invalide')
  return crypto.subtle.unwrapKey(
    'raw',
    depuisBase64(env.ct) as BufferSource,
    kek,
    { name: 'AES-GCM', iv: iv as BufferSource, additionalData: texteVersOctets(aad) as BufferSource },
    { name: 'AES-GCM', length: 256 },
    extractible,
    ['encrypt', 'decrypt'],
  )
}

export async function chiffrerOctets(cle: CryptoKey, clair: Uint8Array, aad: string): Promise<Chiffre> {
  const iv = aleatoire(TAILLE_IV)
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, additionalData: texteVersOctets(aad) as BufferSource },
    cle,
    clair as BufferSource,
  )
  return { iv: versBase64(iv), ct: versBase64(new Uint8Array(ct)) }
}

export async function dechiffrerOctets(cle: CryptoKey, c: Chiffre, aad: string): Promise<Uint8Array> {
  const iv = depuisBase64(c.iv)
  if (iv.length !== TAILLE_IV) throw new Error('IV invalide')
  const clair = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, additionalData: texteVersOctets(aad) as BufferSource },
    cle,
    depuisBase64(c.ct) as BufferSource,
  )
  return new Uint8Array(clair)
}

/** Taille des paliers de remplissage : la longueur du chiffré ne révèle que l'ordre de grandeur. */
export const PALIER = 256

export async function chiffrerJson(cle: CryptoKey, valeur: unknown, aad: string): Promise<Chiffre> {
  const json = JSON.stringify(valeur)
  // Remplissage par des espaces jusqu'au palier suivant (JSON.parse les ignore).
  const o = texteVersOctets(json.padEnd(json.length + ((PALIER - (texteVersOctets(json).length % PALIER)) % PALIER), ' '))
  try {
    return await chiffrerOctets(cle, o, aad)
  } finally {
    effacer(o)
  }
}

export async function dechiffrerJson<T>(cle: CryptoKey, c: Chiffre, aad: string): Promise<T> {
  const o = await dechiffrerOctets(cle, c, aad)
  try {
    return JSON.parse(octetsVersTexte(o)) as T
  } finally {
    effacer(o)
  }
}

// Données associées : elles lient chaque chiffré à sa place. Un serveur qui intervertirait
// deux contenus, ou une enveloppe et un vérificateur, provoquerait un échec de déchiffrement.
export const AAD = {
  enveloppeMaitre: 'chiave/v1/enveloppe/maitre',
  enveloppeSecours: 'chiave/v1/enveloppe/secours',
  verificateur: 'chiave/v1/verificateur',
  element: (id: string, type: string, version: number) => `chiave/v2/element/${id}/${type}/${version}`,
  export: 'chiave/v1/export',
}

export const TEXTE_VERIFICATEUR = 'chiave-verificateur-v1'
