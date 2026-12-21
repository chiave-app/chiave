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
import { aleatoire, depuisBase64, effacer, versBase64 } from './encodage'
import { genererCleSecours } from './secours'
import type { LigneCoffre } from '../donnees/types'

export class MotDePasseIncorrect extends Error {
  constructor() {
    super('Mot de passe maître incorrect.')
  }
}

export interface Creation {
  ligne: LigneCoffre
  cleCoffre: CryptoKey // non extractible
  cleSecours: Uint8Array // à afficher une fois puis effacer
}

async function verificateur(cleCoffre: CryptoKey) {
  return chiffrerJson(cleCoffre, { v: TEXTE_VERIFICATEUR }, AAD.verificateur)
}

async function controlerVerificateur(cleCoffre: CryptoKey, l: LigneCoffre): Promise<void> {
  const v = await dechiffrerJson<{ v: string }>(cleCoffre, { iv: l.iv_verif, ct: l.verificateur }, AAD.verificateur)
  if (v.v !== TEXTE_VERIFICATEUR) throw new Error('Vérificateur invalide')
}

export async function creerCoffre(userId: string, motDePasse: string, kdf: ParametresKdf = KDF_DEFAUT): Promise<Creation> {
  const sel = aleatoire(TAILLE_SEL)
  const selSecours = aleatoire(TAILLE_SEL)
  const cleSecours = genererCleSecours()
  const cleExtractible = await genererCleCoffre()
  const kekM = await deriverKekMaitre(motDePasse, sel, kdf)
  const kekS = await deriverKekSecours(cleSecours, selSecours)
  const envM = await envelopper(cleExtractible, kekM, AAD.enveloppeMaitre)
  const envS = await envelopper(cleExtractible, kekS, AAD.enveloppeSecours)
  const verif = await verificateur(cleExtractible)
  // Pour la session, on rouvre l'enveloppe en clé non extractible et on oublie l'extractible.
  const cleCoffre = await ouvrirEnveloppe(envM, kekM, AAD.enveloppeMaitre, false)
  const maintenant = new Date().toISOString()
  return {
    cleCoffre,
    cleSecours,
    ligne: {
      user_id: userId,
      sel: versBase64(sel),
      kdf: { ...kdf },
      cle_mm: envM.ct,
      iv_mm: envM.iv,
      sel_secours: versBase64(selSecours),
      cle_secours: envS.ct,
      iv_secours: envS.iv,
      verificateur: verif.ct,
      iv_verif: verif.iv,
      cree_le: maintenant,
      modifie_le: maintenant,
    },
  }
}

async function kekMaitre(l: LigneCoffre, motDePasse: string): Promise<CryptoKey> {
  verifierParametres(l.kdf)
  return deriverKekMaitre(motDePasse, depuisBase64(l.sel), l.kdf)
}

/** Ouvre le coffre avec le mot de passe maître. Lève MotDePasseIncorrect si faux. */
export async function ouvrirParMotDePasse(l: LigneCoffre, motDePasse: string, extractible = false): Promise<CryptoKey> {
  const kek = await kekMaitre(l, motDePasse)
  let cle: CryptoKey
  try {
    cle = await ouvrirEnveloppe({ iv: l.iv_mm, ct: l.cle_mm }, kek, AAD.enveloppeMaitre, extractible)
  } catch {
    throw new MotDePasseIncorrect()
  }
  await controlerVerificateur(cle, l)
  return cle
}

export async function ouvrirParSecours(l: LigneCoffre, cleSecours: Uint8Array, extractible = false): Promise<CryptoKey> {
  const kek = await deriverKekSecours(cleSecours, depuisBase64(l.sel_secours))
  let cle: CryptoKey
  try {
    cle = await ouvrirEnveloppe({ iv: l.iv_secours, ct: l.cle_secours }, kek, AAD.enveloppeSecours, extractible)
  } catch {
    throw new Error('Clé de secours refusée.')
  }
  await controlerVerificateur(cle, l)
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
  return { ...l, sel: versBase64(sel), kdf: { ...kdf }, cle_mm: env.ct, iv_mm: env.iv, modifie_le: new Date().toISOString() }
}

/** Nouveau kit de secours : l'ancienne enveloppe de secours est remplacée, donc l'ancien kit ne marche plus. */
export async function regenererSecours(l: LigneCoffre, cleExtractible: CryptoKey): Promise<{ ligne: LigneCoffre; cleSecours: Uint8Array }> {
  const cleSecours = genererCleSecours()
  const selSecours = aleatoire(TAILLE_SEL)
  const kek = await deriverKekSecours(cleSecours, selSecours)
  const env = await envelopper(cleExtractible, kek, AAD.enveloppeSecours)
  return {
    cleSecours,
    ligne: {
      ...l,
      sel_secours: versBase64(selSecours),
      cle_secours: env.ct,
      iv_secours: env.iv,
      modifie_le: new Date().toISOString(),
    },
  }
}

export { effacer }
