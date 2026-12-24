// Interface du serveur. Il ne reçoit et ne rend que des lignes chiffrées.

import type { LigneCoffre, LigneElement, LigneHistorique } from './types'

export class HorsLigne extends Error {
  constructor() {
    super('Hors ligne')
  }
}

export interface Distant {
  lireCoffre(): Promise<LigneCoffre | null>
  /** Première écriture du coffre : 'conflit' s'il existe déjà. */
  creerCoffre(l: LigneCoffre): Promise<'ok' | 'conflit'>
  /** Remplacement conditionnel : seulement si le compteur serveur vaut `compteurAttendu`. */
  majCoffre(l: LigneCoffre, compteurAttendu: number): Promise<'ok' | 'conflit'>
  /** Lignes modifiées sur le serveur depuis `depuis` (inclus), triées par maj_serveur puis id. */
  elementsDepuis(depuis: string | null): Promise<LigneElement[]>
  element(id: string): Promise<LigneElement | null>
  /** Création : échoue en 'conflit' si l'identifiant existe déjà. */
  inserer(l: LigneElement): Promise<'ok' | 'conflit'>
  /** Mise à jour conditionnelle : seulement si la version serveur vaut `versionAttendue`. */
  mettreAJour(l: LigneElement, versionAttendue: number): Promise<'ok' | 'conflit'>
  historique(elementId: string): Promise<LigneHistorique[]>
  insererHistorique(h: LigneHistorique[]): Promise<void>
  supprimerHistorique(ids: string[]): Promise<void>
}

/** Serveur en mémoire, utilisé par les tests ; reproduit le versionnage de Supabase. */
export class DistantMemoire implements Distant {
  coffre: LigneCoffre | null = null
  elementsServeur = new Map<string, LigneElement>()
  histo = new Map<string, LigneHistorique>()
  horsLigne = false
  private horloge = Date.parse('2026-01-01T00:00:00Z')

  private tick(): string {
    this.horloge += 1000
    return new Date(this.horloge).toISOString()
  }

  private verifier() {
    if (this.horsLigne) throw new HorsLigne()
  }

  async lireCoffre() {
    this.verifier()
    return this.coffre ? structuredClone(this.coffre) : null
  }
  async creerCoffre(l: LigneCoffre) {
    this.verifier()
    if (this.coffre) return 'conflit' as const
    this.coffre = structuredClone(l)
    return 'ok' as const
  }
  async majCoffre(l: LigneCoffre, compteurAttendu: number) {
    this.verifier()
    // Comme le déclencheur SQL : le compteur ne peut qu'augmenter.
    if (!this.coffre || this.coffre.compteur !== compteurAttendu || l.compteur <= compteurAttendu) return 'conflit' as const
    this.coffre = structuredClone(l)
    return 'ok' as const
  }
  async elementsDepuis(depuis: string | null) {
    this.verifier()
    return [...this.elementsServeur.values()]
      .filter((e) => !depuis || e.maj_serveur! >= depuis)
      .sort((a, b) => a.maj_serveur!.localeCompare(b.maj_serveur!) || a.id.localeCompare(b.id))
      .map((e) => structuredClone(e))
  }
  async element(id: string) {
    this.verifier()
    const e = this.elementsServeur.get(id)
    return e ? structuredClone(e) : null
  }
  async inserer(l: LigneElement) {
    this.verifier()
    if (this.elementsServeur.has(l.id)) return 'conflit' as const
    this.elementsServeur.set(l.id, { ...structuredClone(l), maj_serveur: this.tick() })
    return 'ok' as const
  }
  async mettreAJour(l: LigneElement, versionAttendue: number) {
    this.verifier()
    const e = this.elementsServeur.get(l.id)
    if (!e || e.version !== versionAttendue) return 'conflit' as const
    this.elementsServeur.set(l.id, { ...structuredClone(l), maj_serveur: this.tick() })
    return 'ok' as const
  }
  async historique(elementId: string) {
    this.verifier()
    return [...this.histo.values()].filter((h) => h.element_id === elementId).map((h) => structuredClone(h))
  }
  async insererHistorique(hs: LigneHistorique[]) {
    this.verifier()
    for (const h of hs) if (!this.histo.has(h.id)) this.histo.set(h.id, { ...structuredClone(h), maj_serveur: this.tick() })
  }
  async supprimerHistorique(ids: string[]) {
    this.verifier()
    for (const id of ids) this.histo.delete(id)
  }
}
