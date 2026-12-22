// Export chiffré (sauvegarde personnelle, protégée par un mot de passe d'export) et export en clair.

import { AAD, KDF_DEFAUT, TAILLE_SEL, chiffrerJson, dechiffrerJson, deriverCleExport, verifierParametres, type ParametresKdf } from '../crypto/crypto'
import { aleatoire, depuisBase64, versBase64 } from '../crypto/encodage'
import { ecrireCsv } from './csv'
import { LIBELLES_TYPES, TYPES, estContenu, normaliserContenu, type Contenu, type ElementOuvert, type TypeElement } from '../donnees/types'

export interface ElementExporte {
  id: string
  type: TypeElement
  contenu: Contenu
  cree_le: string
  modifie_le: string
  archive: boolean
  corbeille_le: string | null
}

export interface FichierExport {
  format: 'chiave-export'
  version: 1
  cree_le: string
  kdf: ParametresKdf
  sel: string
  iv: string
  donnees: string
}

function versExporte(e: ElementOuvert): ElementExporte {
  return {
    id: e.id,
    type: e.type,
    contenu: e.contenu,
    cree_le: e.cree_le,
    modifie_le: e.modifie_le,
    archive: e.archive,
    corbeille_le: e.corbeille_le,
  }
}

export async function exporterChiffre(elements: ElementOuvert[], motDePasseExport: string): Promise<FichierExport> {
  const sel = aleatoire(TAILLE_SEL)
  const kek = await deriverCleExport(motDePasseExport, sel, KDF_DEFAUT)
  const c = await chiffrerJson(kek, { elements: elements.map(versExporte) }, AAD.export)
  return { format: 'chiave-export', version: 1, cree_le: new Date().toISOString(), kdf: KDF_DEFAUT, sel: versBase64(sel), iv: c.iv, donnees: c.ct }
}

export async function lireExportChiffre(texte: string, motDePasseExport: string): Promise<ElementExporte[]> {
  let f: FichierExport
  try {
    f = JSON.parse(texte) as FichierExport
  } catch {
    throw new Error("Ce fichier n'est pas un export Chiave.")
  }
  if (!f || f.format !== 'chiave-export' || f.version !== 1) throw new Error("Ce fichier n'est pas un export Chiave.")
  verifierParametres(f.kdf)
  const kek = await deriverCleExport(motDePasseExport, depuisBase64(f.sel), f.kdf)
  let d: { elements: ElementExporte[] }
  try {
    d = await dechiffrerJson(kek, { iv: f.iv, ct: f.donnees }, AAD.export)
  } catch {
    throw new Error("Mot de passe d'export incorrect ou fichier modifié.")
  }
  if (!d || !Array.isArray(d.elements)) throw new Error('Export illisible.')
  // Le fichier a pu être fabriqué : on ne garde que des éléments bien formés.
  return d.elements
    .filter((e) => e && (TYPES as readonly string[]).includes(e.type) && estContenu(e.contenu))
    .map((e) => ({
      id: typeof e.id === 'string' ? e.id : '',
      type: e.type,
      contenu: normaliserContenu(e.contenu),
      cree_le: typeof e.cree_le === 'string' ? e.cree_le : new Date().toISOString(),
      modifie_le: typeof e.modifie_le === 'string' ? e.modifie_le : new Date().toISOString(),
      archive: e.archive === true,
      corbeille_le: typeof e.corbeille_le === 'string' ? e.corbeille_le : null,
    }))
}

/** CSV en clair, colonnes compatibles avec l'import de Chrome, plus le type et le dossier. */
export function exporterCsv(elements: ElementOuvert[]): string {
  const lignes = [['name', 'url', 'username', 'password', 'note', 'type', 'folder']]
  for (const e of elements) {
    const v = e.contenu.valeurs
    const secrets = Object.entries(v)
      .filter(([k]) => !['utilisateur', 'motDePasse'].includes(k))
      .map(([k, x]) => `${k}: ${x}`)
    const perso = e.contenu.perso.map((p) => `${p.nom}: ${p.valeur}`)
    const note = [e.contenu.notes, ...secrets, ...perso].filter(Boolean).join('\n')
    lignes.push([
      e.contenu.titre,
      e.contenu.urls[0] ?? '',
      v.utilisateur ?? v.ssid ?? '',
      v.motDePasse ?? v.cle ?? '',
      note,
      LIBELLES_TYPES[e.type],
      e.contenu.dossier,
    ])
  }
  return ecrireCsv(lignes)
}

export function nomFichier(base: string, ext: string): string {
  const d = new Date()
  const jj = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const aa = String(d.getFullYear()).slice(-2)
  return `${base}_${jj}.${mm}.${aa}.${ext}`
}

export function telecharger(nom: string, contenu: string, type: string): void {
  const url = URL.createObjectURL(new Blob([contenu], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = nom
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
