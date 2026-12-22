// Copie locale chiffrée du coffre, dans IndexedDB. Rien de déchiffré n'est jamais écrit ici.
// Une base par coffre : « chiave-demo » pour le mode démo, « chiave-<id du compte> » sinon.

import type { ElementLocal, HistoriqueLocal, LigneCoffre } from './types'

const VERSION = 1

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((ok, ko) => {
    r.onsuccess = () => ok(r.result)
    r.onerror = () => ko(r.error)
  })
}

function fin(t: IDBTransaction): Promise<void> {
  return new Promise((ok, ko) => {
    t.oncomplete = () => ok()
    t.onerror = () => ko(t.error)
    t.onabort = () => ko(t.error)
  })
}

export class StockageLocal {
  private constructor(private db: IDBDatabase, readonly nom: string) {}

  static async ouvrir(nom: string): Promise<StockageLocal> {
    const r = indexedDB.open(nom, VERSION)
    r.onupgradeneeded = () => {
      const db = r.result
      db.createObjectStore('coffre')
      db.createObjectStore('elements', { keyPath: 'id' })
      const h = db.createObjectStore('historique', { keyPath: 'id' })
      h.createIndex('element_id', 'element_id')
      db.createObjectStore('meta')
    }
    return new StockageLocal(await req(r), nom)
  }

  static async supprimerBase(nom: string): Promise<void> {
    await req(indexedDB.deleteDatabase(nom))
  }

  fermer(): void {
    this.db.close()
  }

  async lireCoffre(): Promise<LigneCoffre | null> {
    const t = this.db.transaction('coffre')
    return ((await req(t.objectStore('coffre').get('coffre'))) as LigneCoffre | undefined) ?? null
  }

  async ecrireCoffre(l: LigneCoffre): Promise<void> {
    const t = this.db.transaction('coffre', 'readwrite')
    t.objectStore('coffre').put(l, 'coffre')
    await fin(t)
  }

  async elements(): Promise<ElementLocal[]> {
    return req(this.db.transaction('elements').objectStore('elements').getAll()) as Promise<ElementLocal[]>
  }

  async element(id: string): Promise<ElementLocal | null> {
    return ((await req(this.db.transaction('elements').objectStore('elements').get(id))) as ElementLocal | undefined) ?? null
  }

  async ecrireElements(es: ElementLocal[], historique: HistoriqueLocal[] = []): Promise<void> {
    const t = this.db.transaction(['elements', 'historique'], 'readwrite')
    for (const e of es) t.objectStore('elements').put(e)
    for (const h of historique) t.objectStore('historique').put(h)
    await fin(t)
  }

  /**
   * Écriture conditionnelle et atomique (une seule transaction) : `f` reçoit l'élément tel qu'il
   * est en base au moment de l'écriture et rend sa nouvelle valeur (avec d'éventuelles lignes
   * d'historique), ou null pour ne rien changer.
   */
  async modifierElement(
    id: string,
    f: (e: ElementLocal | null) => ElementLocal | { e: ElementLocal; h: HistoriqueLocal[] } | null,
    historique: HistoriqueLocal[] = [],
  ): Promise<void> {
    const t = this.db.transaction(['elements', 'historique'], 'readwrite')
    const store = t.objectStore('elements')
    const r = store.get(id)
    r.onsuccess = () => {
      const n = f((r.result as ElementLocal | undefined) ?? null)
      if (!n) return
      const [e, h] = 'e' in n && 'h' in n ? [n.e, n.h] : [n as ElementLocal, historique]
      store.put(e)
      for (const x of h) t.objectStore('historique').put(x)
    }
    await fin(t)
  }

  async supprimerElement(id: string): Promise<void> {
    const t = this.db.transaction(['elements', 'historique'], 'readwrite')
    t.objectStore('elements').delete(id)
    const histo = t.objectStore('historique')
    const r = histo.index('element_id').getAllKeys(id)
    r.onsuccess = () => {
      for (const k of r.result) histo.delete(k)
    }
    await fin(t)
  }

  async historique(elementId: string): Promise<HistoriqueLocal[]> {
    const idx = this.db.transaction('historique').objectStore('historique').index('element_id')
    const tout = (await req(idx.getAll(elementId))) as HistoriqueLocal[]
    return tout.sort((a, b) => b.cree_le.localeCompare(a.cree_le))
  }

  async historiqueEnAttente(): Promise<HistoriqueLocal[]> {
    const tout = (await req(this.db.transaction('historique').objectStore('historique').getAll())) as HistoriqueLocal[]
    return tout.filter((h) => h.en_attente)
  }

  async ecrireHistorique(hs: HistoriqueLocal[]): Promise<void> {
    const t = this.db.transaction('historique', 'readwrite')
    for (const h of hs) t.objectStore('historique').put(h)
    await fin(t)
  }

  async supprimerHistorique(ids: string[]): Promise<void> {
    const t = this.db.transaction('historique', 'readwrite')
    for (const id of ids) t.objectStore('historique').delete(id)
    await fin(t)
  }

  async viderHistorique(): Promise<void> {
    const t = this.db.transaction('historique', 'readwrite')
    t.objectStore('historique').clear()
    await fin(t)
  }

  async meta<T>(cle: string): Promise<T | null> {
    return ((await req(this.db.transaction('meta').objectStore('meta').get(cle))) as T | undefined) ?? null
  }

  async ecrireMeta(cle: string, v: unknown): Promise<void> {
    const t = this.db.transaction('meta', 'readwrite')
    t.objectStore('meta').put(v, cle)
    await fin(t)
  }
}
