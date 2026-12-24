// Synchronisation entre la copie locale et le serveur.
//
// Elle peut tourner coffre verrouillé : elle ne manipule alors que du chiffré. Quand le coffre est
// ouvert, la session lui prête un « cryptographe » qui lui permet de vérifier ce que le serveur
// envoie (un chiffré invalide ne remplace jamais une copie locale lisible, une suppression doit être
// authentifiée) et de rechiffrer un élément pour résoudre un conflit.
//
// Règles :
// - chaque élément a un numéro de version, lié au chiffré (données associées) : une version reçue
//   n'est acceptée que si elle est plus grande que la version locale (pas de retour en arrière) ;
// - conflit : la modification la plus récente gagne, l'autre version va dans l'historique ;
// - l'enveloppe du coffre a un compteur : le serveur n'accepte qu'un compteur plus grand, et une
//   modification concurrente faite ailleurs l'emporte (l'utilisateur en est averti).

import { HorsLigne, type Distant } from './distant'
import type { StockageLocal } from './local'
import type { ElementLocal, HistoriqueLocal, LigneCoffre, LigneElement } from './types'

export const MAX_HISTORIQUE = 10
/** Recouvrement à chaque lecture : rattrape une écriture validée tard sur le serveur. */
const MARGE_TIRAGE_MS = 5 * 60 * 1000
/** Anciennes enveloppes gardées en local (pour reprendre une rotation ou migrer une saisie hors ligne). */
const ANCIENS_COFFRES = 3

export interface Bilan {
  horsLigne: boolean
  envoyes: number
  recus: number
  conflits: number
  /** Lignes du serveur refusées (chiffré invalide ou suppression non authentifiée). */
  rejetes: number
  /** Éléments qui n'ont pas pu être envoyés (erreur serveur) : nouvel essai plus tard. */
  erreurs: number
}

export interface Cryptographe {
  idCle: string
  /** Vrai si la ligne se déchiffre avec la clé du coffre. */
  lisible(r: LigneElement): Promise<boolean>
  /** Vrai si la ligne est une suppression authentique (chiffrée avec la clé du coffre). */
  suppressionAuthentique(r: LigneElement): Promise<boolean>
  /** Vrai si les deux lignes ont le même contenu déchiffré. */
  memeContenu(a: LigneElement, b: LigneElement): Promise<boolean>
  /** Rechiffre l'élément local pour une nouvelle version. */
  rechiffrer(l: ElementLocal, version: number): Promise<{ contenu: string; iv: string }>
}

export type Evenement = 'coffre-conflit' | 'cle-changee'

function versLigne(l: ElementLocal): LigneElement {
  const { en_attente: _a, version_base: _b, maj_serveur: _m, jeton: _j, ...ligne } = l
  return ligne
}

function versLocal(r: LigneElement): ElementLocal {
  const { maj_serveur: _m, ...l } = r
  return { ...l, en_attente: false, version_base: r.version }
}

export class Synchro {
  private enCours: Promise<Bilan> | null = null
  private suivante: Promise<Bilan> | null = null
  cryptographe: Cryptographe | null = null
  private ecouteurs = new Set<(e: Evenement) => void>()

  constructor(
    private local: StockageLocal,
    private distant: Distant,
  ) {}

  ecouter(f: (e: Evenement) => void): void {
    this.ecouteurs.add(f)
  }

  private emettre(e: Evenement) {
    for (const f of this.ecouteurs) f(e)
  }

  /**
   * Une seule synchronisation à la fois. Un appel qui arrive pendant une synchronisation
   * en programme une nouvelle juste après (l'état a pu changer entre-temps).
   */
  synchroniser(): Promise<Bilan> {
    if (!this.enCours) {
      this.enCours = this.executer().finally(() => {
        this.enCours = null
      })
      return this.enCours
    }
    if (!this.suivante) {
      this.suivante = this.enCours
        .catch(() => undefined)
        .then(() => {
          this.suivante = null
          return this.synchroniser()
        })
    }
    return this.suivante
  }

  private async executer(): Promise<Bilan> {
    const bilan: Bilan = { horsLigne: false, envoyes: 0, recus: 0, conflits: 0, rejetes: 0, erreurs: 0 }
    try {
      await this.synchroCoffre()
      const coffre = await this.local.lireCoffre()
      for (const e of await this.local.elements()) {
        if (!e.en_attente || !coffre || e.id_cle !== coffre.id_cle) continue
        try {
          bilan.conflits += await this.envoyer(e, bilan)
          bilan.envoyes++
        } catch (err) {
          // Une erreur sur un élément n'arrête pas les autres.
          if (err instanceof HorsLigne) throw err
          bilan.erreurs++
        }
      }
      await this.envoyerHistorique()
      await this.purgerHistoriqueSupprime()
      bilan.recus = await this.recevoir(bilan, coffre)
      await this.verifierSuppressionsEnAttente(bilan)
    } catch (e) {
      if (e instanceof HorsLigne) bilan.horsLigne = true
      else throw e
    }
    return bilan
  }

  // Enveloppe du coffre -------------------------------------------------------------------------

  /** Marque la ligne locale comme modifiée (changement de mot de passe, nouveau kit, rotation…). */
  async coffreModifie(l: LigneCoffre): Promise<void> {
    await this.local.ecrireCoffre(l)
    await this.local.ecrireMeta('coffre_en_attente', true)
  }

  /** Envoie tout de suite la ligne du coffre (rotation) : 'ok', 'conflit' ou HorsLigne. */
  async publierCoffre(l: LigneCoffre): Promise<'ok' | 'conflit'> {
    const r = await this.distant.lireCoffre()
    const base = await this.local.meta<number>('coffre_base')
    const res = !r ? await this.distant.creerCoffre(l) : r.compteur === base ? await this.distant.majCoffre(l, r.compteur) : 'conflit'
    if (res === 'ok') {
      const ancien = await this.local.lireCoffre()
      if (ancien) await this.archiverCoffre(ancien)
      await this.local.ecrireCoffre(l)
      await this.local.ecrireMeta('coffre_base', l.compteur)
      await this.local.ecrireMeta('coffre_en_attente', false)
    }
    return res
  }

  async archiverCoffre(l: LigneCoffre): Promise<void> {
    const anciens = (await this.local.meta<LigneCoffre[]>('coffres_anciens')) ?? []
    if (anciens.some((a) => a.compteur === l.compteur && a.id_cle === l.id_cle)) return
    await this.local.ecrireMeta('coffres_anciens', [l, ...anciens].slice(0, ANCIENS_COFFRES))
  }

  private async adopterCoffre(r: LigneCoffre, l: LigneCoffre | null) {
    if (l) await this.archiverCoffre(l)
    await this.local.ecrireCoffre(r)
    await this.local.ecrireMeta('coffre_base', r.compteur)
    await this.local.ecrireMeta('coffre_en_attente', false)
    if (l && l.id_cle !== r.id_cle) {
      // Rotation faite ailleurs : l'historique local est chiffré avec l'ancienne clé.
      await this.local.viderHistorique()
      this.emettre('cle-changee')
    }
  }

  private async synchroCoffre(): Promise<void> {
    const [l, r] = await Promise.all([this.local.lireCoffre(), this.distant.lireCoffre()])
    const enAttente = (await this.local.meta<boolean>('coffre_en_attente')) ?? false
    const base = await this.local.meta<number>('coffre_base')
    if (l && enAttente) {
      const res = !r ? await this.distant.creerCoffre(l) : r.compteur === base ? await this.distant.majCoffre(l, r.compteur) : 'conflit'
      if (res === 'ok') {
        await this.local.ecrireMeta('coffre_base', l.compteur)
        await this.local.ecrireMeta('coffre_en_attente', false)
        return
      }
      // Modifié ailleurs entre-temps : la version du serveur l'emporte, l'utilisateur est averti.
      const actuel = r ?? (await this.distant.lireCoffre())
      if (actuel) {
        await this.adopterCoffre(actuel, l)
        this.emettre('coffre-conflit')
      }
      return
    }
    // Une ligne plus ancienne (compteur inférieur) est ignorée : pas de retour en arrière.
    if (r && (!l || r.compteur > l.compteur)) await this.adopterCoffre(r, l)
  }

  // Éléments ------------------------------------------------------------------------------------

  /** Envoie un élément modifié. Rend 1 s'il y a eu conflit, 0 sinon. */
  private async envoyer(e: ElementLocal, bilan: Bilan): Promise<number> {
    let conflit = 0
    let courant = e
    if (courant.version_base !== null && courant.version <= courant.version_base) {
      // Modifié localement pendant un envoi précédent : il faut le rechiffrer pour la version suivante.
      const suivant = await this.preparer(courant, courant.version_base)
      if (!suivant) return 0
      courant = suivant
    }
    for (let essai = 0; essai < 4; essai++) {
      const res =
        courant.version_base === null
          ? await this.distant.inserer(versLigne(courant))
          : await this.distant.mettreAJour(versLigne(courant), courant.version_base)
      if (res === 'ok') {
        // L'élément a pu être modifié localement pendant l'envoi : dans ce cas il reste en attente.
        const envoye = courant
        await this.local.modifierElement(e.id, (m) => {
          if (!m) return null
          if (m.jeton !== envoye.jeton) return { ...m, version_base: envoye.version }
          return { ...m, version_base: envoye.version, en_attente: false }
        })
        return conflit
      }
      conflit = 1
      const c = this.cryptographe
      if (!c) return conflit // résolu au prochain passage, coffre ouvert
      const r = await this.distant.element(e.id)
      if (!r) throw new Error('Identifiant inutilisable')
      if (r.supprime) {
        if (await c.suppressionAuthentique(r)) {
          // Supprimé définitivement ailleurs (corbeille vidée) : la suppression l'emporte.
          await this.local.supprimerElement(e.id)
          return conflit
        }
        bilan.rejetes++
      } else if (r.id_cle === c.idCle && (await c.lisible(r))) {
        if (await c.memeContenu(r, courant)) {
          await this.local.modifierElement(e.id, (m) => (m && m.jeton !== courant.jeton ? { ...m, version_base: r.version } : versLocal(r)))
          return conflit
        }
        if (r.modifie_le > courant.modifie_le) {
          // Le serveur gagne ; la version locale part dans l'historique.
          const perdant = courant
          await this.local.modifierElement(
            e.id,
            (m) => (m && m.jeton !== perdant.jeton ? { ...m, version_base: r.version } : versLocal(r)),
            [this.versHistorique(perdant, true)],
          )
          return conflit
        }
        // La version locale gagne ; celle du serveur part dans l'historique.
        await this.local.ecrireHistorique([this.versHistorique(r, true)])
      } else {
        bilan.rejetes++
      }
      // Rechiffrement pour la version qui suit celle du serveur.
      const suivant = await this.preparer(courant, r.version)
      if (!suivant) return conflit // modifié pendant ce temps, ou coffre fermé : prochain passage
      courant = suivant
    }
    throw new Error('Synchronisation impossible après plusieurs essais')
  }

  /** Rechiffre l'élément pour la version base + 1 et l'enregistre, s'il n'a pas bougé entre-temps. */
  private async preparer(courant: ElementLocal, base: number): Promise<ElementLocal | null> {
    const c = this.cryptographe
    if (!c) return null
    const version = base + 1
    const n = await c.rechiffrer(courant, version)
    const suivant: ElementLocal = { ...courant, ...n, version, version_base: base }
    let garde = false
    await this.local.modifierElement(courant.id, (m) => {
      if (!m || m.jeton !== courant.jeton) return null
      garde = true
      return suivant
    })
    return garde ? suivant : null
  }

  private versHistorique(l: LigneElement, enAttente: boolean): HistoriqueLocal {
    return { id: crypto.randomUUID(), element_id: l.id, version: l.version, contenu: l.contenu, iv: l.iv, cree_le: l.modifie_le, en_attente: enAttente }
  }

  private async envoyerHistorique(): Promise<void> {
    const attente = (await this.local.historiqueEnAttente()).filter((h) => h.contenu)
    if (!attente.length) return
    await this.distant.insererHistorique(attente.map(({ en_attente: _e, ...h }) => h))
    await this.local.ecrireHistorique(attente.map((h) => ({ ...h, en_attente: false })))
    for (const id of new Set(attente.map((h) => h.element_id))) await this.elaguer(id)
  }

  /** Garde les 10 versions les plus récentes, sur le serveur comme en local. */
  async elaguer(elementId: string): Promise<void> {
    const distant = await this.distant.historique(elementId)
    const trop = distant.sort((a, b) => b.cree_le.localeCompare(a.cree_le)).slice(MAX_HISTORIQUE)
    if (trop.length) await this.distant.supprimerHistorique(trop.map((h) => h.id))
    const local = await this.local.historique(elementId)
    const tropLocal = local.slice(MAX_HISTORIQUE)
    if (tropLocal.length) await this.local.supprimerHistorique(tropLocal.map((h) => h.id))
  }

  private async purgerHistoriqueSupprime(): Promise<void> {
    const ids = (await this.local.meta<string[]>('historique_a_purger')) ?? []
    if (!ids.length) return
    for (const id of ids) {
      const hs = await this.distant.historique(id)
      await this.distant.supprimerHistorique(hs.map((h) => h.id))
    }
    await this.local.ecrireMeta('historique_a_purger', [])
  }

  private async recevoir(bilan: Bilan, coffre: LigneCoffre | null): Promise<number> {
    const depuis = await this.local.meta<string>('dernier_tirage')
    const marge = depuis ? new Date(Date.parse(depuis) - MARGE_TIRAGE_MS).toISOString() : null
    const lignes = await this.distant.elementsDepuis(marge)
    const c = this.cryptographe
    const aVerifier = new Set((await this.local.meta<string[]>('suppressions_a_verifier')) ?? [])
    let recus = 0
    let max = depuis
    for (const r of lignes) {
      if (r.maj_serveur && (!max || r.maj_serveur > max)) max = r.maj_serveur
      const l = await this.local.element(r.id)
      if (l?.en_attente) continue // résolu au prochain envoi
      if (l && r.version <= l.version) continue // déjà connue, ou retour en arrière refusé
      if (coffre && r.id_cle !== coffre.id_cle) continue // ancienne clé : une version récente suivra
      if (r.supprime) {
        if (!l) continue
        if (!c) {
          aVerifier.add(r.id) // vérifiée au prochain passage, coffre ouvert
          continue
        }
        if (await c.suppressionAuthentique(r)) {
          await this.local.supprimerElement(r.id)
          recus++
        } else bilan.rejetes++
        continue
      }
      if (c && !(await c.lisible(r))) {
        bilan.rejetes++
        continue
      }
      // La version remplacée reste disponible dans l'historique local.
      const h = l && l.contenu && !l.supprime ? [this.versHistorique(l, false)] : []
      await this.local.ecrireElements([versLocal(r)], h)
      recus++
    }
    await this.local.ecrireMeta('suppressions_a_verifier', [...aVerifier])
    if (max && max !== depuis) await this.local.ecrireMeta('dernier_tirage', max)
    return recus
  }

  private async verifierSuppressionsEnAttente(bilan: Bilan): Promise<void> {
    const c = this.cryptographe
    const ids = (await this.local.meta<string[]>('suppressions_a_verifier')) ?? []
    if (!c || !ids.length) return
    for (const id of ids) {
      const r = await this.distant.element(id)
      const l = await this.local.element(id)
      if (!r?.supprime || !l || l.en_attente || r.version <= l.version) continue
      if (await c.suppressionAuthentique(r)) {
        await this.local.supprimerElement(id)
        bilan.recus++
      } else bilan.rejetes++
    }
    await this.local.ecrireMeta('suppressions_a_verifier', [])
  }

  /** Historique d'un élément : récupère aussi celui du serveur (en ligne seulement). */
  async completerHistorique(elementId: string): Promise<void> {
    try {
      const distant = await this.distant.historique(elementId)
      const local = await this.local.historique(elementId)
      const connus = new Set(local.map((h) => h.id))
      const ivs = new Set(local.map((h) => h.iv))
      const nouveaux = distant.filter((h) => !connus.has(h.id) && !ivs.has(h.iv)).map(({ maj_serveur: _m, ...h }) => ({ ...h, en_attente: false }))
      if (nouveaux.length) await this.local.ecrireHistorique(nouveaux)
    } catch (e) {
      if (!(e instanceof HorsLigne)) throw e
    }
  }
}
