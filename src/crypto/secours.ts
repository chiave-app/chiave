// Clé de secours : 32 octets aléatoires, affichés en Base32 de Crockford par groupes de 4,
// suivis d'un groupe de contrôle (4 caractères tirés de SHA-256) qui détecte les fautes de frappe.

import { aleatoire, depuisBase32, versBase32 } from './encodage'

export const TAILLE_CLE_SECOURS = 32

export function genererCleSecours(): Uint8Array {
  return aleatoire(TAILLE_CLE_SECOURS)
}

async function controle(cle: Uint8Array): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', cle as BufferSource))
  return versBase32(h.subarray(0, 3)).slice(0, 4)
}

function grouper(s: string): string {
  return s.match(/.{1,4}/g)!.join('-')
}

/** Rend la clé lisible : 13 groupes de données + 1 groupe de contrôle. */
export async function formaterCleSecours(cle: Uint8Array): Promise<string> {
  return grouper(versBase32(cle) + (await controle(cle)))
}

export class CleSecoursInvalide extends Error {}

/** Lit une clé saisie (espaces, tirets et minuscules tolérés). */
export async function lireCleSecours(saisie: string): Promise<Uint8Array> {
  const propre = saisie.toUpperCase().replace(/[\s-]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0')
  if (propre.length !== 56) throw new CleSecoursInvalide('La clé de secours doit compter 56 caractères.')
  let cle: Uint8Array
  try {
    cle = depuisBase32(propre.slice(0, 52), TAILLE_CLE_SECOURS)
  } catch {
    throw new CleSecoursInvalide('Caractère non valide dans la clé de secours.')
  }
  if ((await controle(cle)) !== propre.slice(52)) {
    throw new CleSecoursInvalide('Clé de secours mal recopiée : vérifiez chaque groupe.')
  }
  return cle
}
