// Opérations sur l'enveloppe de clés du coffre : création, ouverture par mot de passe maître
// ou par clé de secours, changement du mot de passe maître, régénération du kit, durcissement.

import {
  AAD,
  KDF_DEFAUT,
  TAILLE_SEL,
  TEXTE_VERIFICATEUR,
  chiffrerJson,
  dechiffrerJson,
  deriverKekMaitre,
  deriverKekSecours,
  envelopper,
  genererCleCoffre,
  ouvrirEnveloppe,
  verifierParametres,
  type ParametresKdf,
} from './crypto'
import { aleatoire, depuisBase64, effacer, texteVersOctets, versBase64 } from './encodage'
import { genererCleSecours } from './secours'
import type { LigneCoffre } from '../donnees/types'

export class MotDePasseIncorrect extends Error {
  constructor() {
    super('Mot de passe maître incorrect.')
  }
}

/** L'enveloppe s'ouvre mais ne correspond pas à ce qu'elle annonce : données modifiées ou rejouées. */
export class CoffreAltere extends Error {
  constructor() {
    super('Version du coffre invalide ou ancienne.')
  }
}

export interface Creation {
  ligne: LigneCoffre
  cleCoffre: CryptoKey // non extractible
  cleSecours: Uint8Array // à afficher une fois puis effacer
}

interface Manifeste {
  v: string
  compteur: number
  id_cle: string
  empreinte: string
}

/** Empreinte de tout ce que la ligne annonce (sels, paramètres, enveloppes, compteur). */
async function empreinte(l: LigneCoffre): Promise<string> {
  const k = l.kdf
  const t = JSON.stringify([l.id_cle, l.compteur, l.sel, k.algo, k.memoireKio, k.iterations, k.parallelisme, l.cle_mm, l.iv_mm, l.sel_secours, l.cle_secours, l.iv_secours])
  const h = await crypto.subtle.digest('SHA-256', texteVersOctets(t) as BufferSource)
  return versBase64(new Uint8Array(h))
}

/**
 * Le vérificateur, chiffré par la clé du coffre, sert de « manifeste » : il authentifie le
 * compteur et le reste de la ligne. Un serveur ne peut donc ni rejouer une ancienne enveloppe
 * avec un compteur plus grand, ni modifier sel ou paramètres sans que l'app s'en aperçoive.
 */
async function signer(l: LigneCoffre, cleCoffre: CryptoKey): Promise<LigneCoffre> {
  const m: Manifeste = { v: TEXTE_VERIFICATEUR, compteur: l.compteur, id_cle: l.id_cle, empreinte: await empreinte(l) }
  const c = await chiffrerJson(cleCoffre, m, AAD.verificateur)
  return { ...l, verificateur: c.ct, iv_verif: c.iv }
}

async function controlerVerificateur(cleCoffre: CryptoKey, l: LigneCoffre): Promise<void> {
  let m: Manifeste
  try {
    m = await dechiffrerJson<Manifeste>(cleCoffre, { iv: l.iv_verif, ct: l.verificateur }, AAD.verificateur)
  } catch {
    throw new CoffreAltere()
  }
  if (m.v !== TEXTE_VERIFICATEUR || m.compteur !== l.compteur || m.id_cle !== l.id_cle || m.empreinte !== (await empreinte(l))) {
    throw new CoffreAltere()
  }
}

async function nouvellesEnveloppes(motDePasse: string, kdf: ParametresKdf, cleExtractible: CryptoKey) {
  const sel = aleatoire(TAILLE_SEL)
  const selSecours = aleatoire(TAILLE_SEL)
  const cleSecours = genererCleSecours()
  const kekM = await deriverKekMaitre(motDePasse, sel, kdf)
  const kekS = await deriverKekSecours(cleSecours, selSecours)
  const envM = await envelopper(cleExtractible, kekM, AAD.enveloppeMaitre)
  const envS = await envelopper(cleExtractible, kekS, AAD.enveloppeSecours)
  // Pour la session, on rouvre l'enveloppe en clé non extractible.
  const cleCoffre = await ouvrirEnveloppe(envM, kekM, AAD.enveloppeMaitre, false)
  return {
    cleCoffre,
    cleSecours,
    champs: {
      sel: versBase64(sel),
      kdf: { ...kdf },
      cle_mm: envM.ct,
      iv_mm: envM.iv,
      sel_secours: versBase64(selSecours),
      cle_secours: envS.ct,
      iv_secours: envS.iv,
    },
  }
}

export async function creerCoffre(userId: string, motDePasse: string, kdf: ParametresKdf = KDF_DEFAUT): Promise<Creation> {
  verifierParametres(kdf)
  const cleExtractible = await genererCleCoffre()
  const n = await nouvellesEnveloppes(motDePasse, kdf, cleExtractible)
  const maintenant = new Date().toISOString()
  const ligne = await signer(
    { user_id: userId, compteur: 1, id_cle: crypto.randomUUID(), ...n.champs, verificateur: '', iv_verif: '', cree_le: maintenant, modifie_le: maintenant },
    cleExtractible,
  )
  return { cleCoffre: n.cleCoffre, cleSecours: n.cleSecours, ligne }
}

/**
 * Rotation complète : nouvelle clé du coffre, nouvelles enveloppes et nouveau kit. L'appelant
 * rechiffre ensuite tous les éléments. Après une rotation, un ancien kit ou une ancienne
 * enveloppe (sauvegarde, vieil appareil) n'ouvre plus les données actuelles.
 */
export async function rotationCoffre(l: LigneCoffre, motDePasse: string, kdf: ParametresKdf = l.kdf): Promise<Creation> {
  verifierParametres(kdf)
  const cleExtractible = await genererCleCoffre()
  const n = await nouvellesEnveloppes(motDePasse, kdf, cleExtractible)
  const ligne = await signer(
    { ...l, compteur: l.compteur + 1, id_cle: crypto.randomUUID(), ...n.champs, modifie_le: new Date().toISOString() },
    cleExtractible,
  )
  return { cleCoffre: n.cleCoffre, cleSecours: n.cleSecours, ligne }
}

async function kekMaitre(l: LigneCoffre, motDePasse: string): Promise<CryptoKey> {
  verifierParametres(l.kdf)
  return deriverKekMaitre(motDePasse, depuisBase64(l.sel), l.kdf)
}

/**
 * Ouvre le coffre avec le mot de passe maître. Lève MotDePasseIncorrect si faux, CoffreAltere si
 * la ligne a été modifiée ou rejouée (compteur inférieur à `compteurMin`, le plus grand déjà vu).
 */
export async function ouvrirParMotDePasse(l: LigneCoffre, motDePasse: string, extractible = false, compteurMin = 0): Promise<CryptoKey> {
  const kek = await kekMaitre(l, motDePasse)
  let cle: CryptoKey
  try {
    cle = await ouvrirEnveloppe({ iv: l.iv_mm, ct: l.cle_mm }, kek, AAD.enveloppeMaitre, extractible)
  } catch {
    throw new MotDePasseIncorrect()
  }
  await controlerVerificateur(cle, l)
  if (l.compteur < compteurMin) throw new CoffreAltere()
  return cle
}

export async function ouvrirParSecours(l: LigneCoffre, cleSecours: Uint8Array, extractible = false, compteurMin = 0): Promise<CryptoKey> {
  const kek = await deriverKekSecours(cleSecours, depuisBase64(l.sel_secours))
  let cle: CryptoKey
  try {
    cle = await ouvrirEnveloppe({ iv: l.iv_secours, ct: l.cle_secours }, kek, AAD.enveloppeSecours, extractible)
  } catch {
    throw new Error('Clé de secours refusée.')
  }
  await controlerVerificateur(cle, l)
  if (l.compteur < compteurMin) throw new CoffreAltere()
  return cle
}

/**
 * Nouveau mot de passe maître (et éventuellement nouveaux paramètres Argon2id).
 * `cleExtractible` vient d'une ouverture faite avec extractible = true, juste avant.
 * Seule l'enveloppe maître change : les éléments ne sont pas rechiffrés.
 */
export async function changerMotDePasse(
  l: LigneCoffre,
  cleExtractible: CryptoKey,
  nouveau: string,
  kdf: ParametresKdf = l.kdf,
): Promise<LigneCoffre> {
  verifierParametres(kdf)
  const sel = aleatoire(TAILLE_SEL)
  const kek = await deriverKekMaitre(nouveau, sel, kdf)
  const env = await envelopper(cleExtractible, kek, AAD.enveloppeMaitre)
  return signer(
    { ...l, compteur: l.compteur + 1, sel: versBase64(sel), kdf: { ...kdf }, cle_mm: env.ct, iv_mm: env.iv, modifie_le: new Date().toISOString() },
    cleExtractible,
  )
}

/** Nouveau kit de secours : l'ancienne enveloppe de secours est remplacée, donc l'ancien kit ne marche plus. */
export async function regenererSecours(l: LigneCoffre, cleExtractible: CryptoKey): Promise<{ ligne: LigneCoffre; cleSecours: Uint8Array }> {
  const cleSecours = genererCleSecours()
  const selSecours = aleatoire(TAILLE_SEL)
  const kek = await deriverKekSecours(cleSecours, selSecours)
  const env = await envelopper(cleExtractible, kek, AAD.enveloppeSecours)
  const ligne = await signer(
    { ...l, compteur: l.compteur + 1, sel_secours: versBase64(selSecours), cle_secours: env.ct, iv_secours: env.iv, modifie_le: new Date().toISOString() },
    cleExtractible,
  )
  return { cleSecours, ligne }
}

/** Ré-signe une ancienne ligne valide avec un compteur plus grand (pour la remettre en place). */
export async function resigner(l: LigneCoffre, cleExtractible: CryptoKey, compteur: number): Promise<LigneCoffre> {
  return signer({ ...l, compteur, modifie_le: new Date().toISOString() }, cleExtractible)
}

export { effacer }
