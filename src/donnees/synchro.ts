// Synchronisation entre la copie locale et le serveur. Elle ne manipule que du chiffré :
// elle n'a pas besoin de la clé du coffre et peut tourner coffre verrouillé.
//
// Règle de conflit : la modification la plus récente (modifie_le) gagne ; l'autre version
// est versée dans l'historique de l'élément. C'est possible sans déchiffrer parce que
// l'historique utilise les mêmes données associées que l'élément (son id et son type).

import { HorsLigne, type Distant } from './distant'
import type { StockageLocal } from './local'
import type { ElementLocal, HistoriqueLocal, LigneElement } from './types'

export const MAX_HISTORIQUE = 10

export interface Bilan {
  horsLigne: boolean
  envoyes: number
  recus: number
  conflits: number
}

function versLigne(l: ElementLocal): LigneElement {
  const { en_attente: _a, version_base: _b, maj_serveur: _m, jeton: _j, ...ligne } = l
  return ligne
}

function versLocal(r: LigneElement): ElementLocal {
  return { ...r, en_attente: false, version_base: r.version }
}

export class Synchro {
  private enCours: Promise<Bilan> | null = null
  private suivante: Promise<Bilan> | null = null

  constructor(
    private local: StockageLocal,
    private distant: Distant,
  ) {}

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
    const bilan: Bilan = { horsLigne: false, envoyes: 0, recus: 0, conflits: 0 }
    try {
      await this.synchroCoffre()
      for (const e of await this.local.elements()) {
        if (e.en_attente) {
          bilan.conflits += await this.envoyer(e)
          bilan.envoyes++
        }
      }
      await this.envoyerHistorique()
      await this.purgerHistoriqueSupprime()
      bilan.recus = await this.recevoir()
    } catch (e) {
      if (e instanceof HorsLigne) bilan.horsLigne = true
      else throw e
    }
    return bilan
  }

  private async synchroCoffre(): Promise<void> {
    const [l, r] = await Promise.all([this.local.lireCoffre(), this.distant.lireCoffre()])
    if (r && (!l || r.modifie_le > l.modifie_le)) await this.local.ecrireCoffre(r)
    else if (l && (!r || l.modifie_le > r.modifie_le)) await this.distant.ecrireCoffre(l)
  }

  /** Envoie un élément modifié. Rend 1 s'il y a eu conflit, 0 sinon. */
  private async envoyer(e: ElementLocal): Promise<number> {
    let conflit = 0
    let courant = e
    for (let essai = 0; essai < 4; essai++) {
      let res: 'ok' | 'conflit'
      let version: number
      if (courant.version_base === null) {
        version = 1
        res = await this.distant.inserer({ ...versLigne(courant), version })
      } else {
        version = courant.version_base + 1
        res = await this.distant.mettreAJour({ ...versLigne(courant), version }, courant.version_base)
      }
      if (res === 'ok') {
        // L'élément a pu être modifié localement pendant l'envoi : dans ce cas il reste en attente.
        const envoye = courant
        await this.local.modifierElement(e.id, (m) => {
          if (!m) return null
          if (m.jeton !== envoye.jeton) return { ...m, version_base: version }
          return { ...m, version, version_base: version, en_attente: false }
        })
        return conflit
      }
      conflit = 1
      const r = await this.distant.element(e.id)
      if (!r) {
        courant = { ...courant, version_base: null }
        continue
      }
      if (r.supprime) {
        // Supprimé définitivement ailleurs (corbeille vidée) : la suppression l'emporte.
        await this.local.supprimerElement(e.id)
        return conflit
      }
      if (r.modifie_le > courant.modifie_le) {
        // Le serveur gagne ; la version locale part dans l'historique.
        const h = this.versHistorique(courant.id, courant.contenu, courant.iv, courant.modifie_le)
        const perdant = courant
        await this.local.modifierElement(
          e.id,
          (m) => (m && m.jeton !== perdant.jeton ? { ...m, version_base: r.version } : versLocal(r)),
          h ? [h] : [],
        )
        return conflit
      }
      // La version locale gagne ; celle du serveur part dans l'historique.
      const h = this.versHistorique(r.id, r.contenu, r.iv, r.modifie_le)
      if (h) await this.local.ecrireHistorique([h])
      courant = { ...courant, version_base: r.version }
    }
    throw new Error('Synchronisation impossible après plusieurs essais')
  }

  private versHistorique(elementId: string, contenu: string, iv: string, date: string): HistoriqueLocal | null {
    if (!contenu) return null
    return { id: crypto.randomUUID(), element_id: elementId, contenu, iv, cree_le: date, en_attente: true }
  }

  private async envoyerHistorique(): Promise<void> {
    const attente = await this.local.historiqueEnAttente()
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

  private async recevoir(): Promise<number> {
    const depuis = await this.local.meta<string>('dernier_tirage')
    const lignes = await this.distant.elementsDepuis(depuis)
    let recus = 0
    let max = depuis
    for (const r of lignes) {
      if (r.maj_serveur && (!max || r.maj_serveur > max)) max = r.maj_serveur
      const l = await this.local.element(r.id)
      if (l?.en_attente) continue // sera résolu au prochain envoi
      if (l && l.version === r.version && l.modifie_le === r.modifie_le) continue
      if (r.supprime) {
        if (l) {
          await this.local.supprimerElement(r.id)
          recus++
        }
        continue
      }
      await this.local.ecrireElements([versLocal(r)])
      recus++
    }
    if (max && max !== depuis) await this.local.ecrireMeta('dernier_tirage', max)
    return recus
  }

  /** Historique d'un élément : récupère aussi celui du serveur (en ligne seulement). */
  async completerHistorique(elementId: string): Promise<void> {
    try {
      const distant = await this.distant.historique(elementId)
      const local = new Set((await this.local.historique(elementId)).map((h) => h.id))
      const nouveaux = distant.filter((h) => !local.has(h.id)).map((h) => ({ ...h, en_attente: false }))
      if (nouveaux.length) await this.local.ecrireHistorique(nouveaux)
    } catch (e) {
      if (!(e instanceof HorsLigne)) throw e
    }
  }
}
