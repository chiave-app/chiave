// Session du coffre : déverrouillage, éléments déchiffrés en mémoire, enregistrement.
// La clé du coffre n'existe qu'ici, en mémoire, sous forme de CryptoKey non extractible.

import { AAD, chiffrerJson, dechiffrerJson, type ParametresKdf } from './crypto/crypto'
import {
  changerMotDePasse,
  creerCoffre,
  ouvrirParMotDePasse,
  ouvrirParSecours,
  regenererSecours,
} from './crypto/cles_coffre'
import type { Distant } from './donnees/distant'
import { StockageLocal } from './donnees/local'
import { MAX_HISTORIQUE, Synchro, type Bilan } from './donnees/synchro'
import {
  motDePasseDe,
  type Contenu,
  type ElementLocal,
  type ElementOuvert,
  type HistoriqueLocal,
  type LigneCoffre,
  type TypeElement,
} from './donnees/types'

export interface VersionPassee {
  date: string
  contenu: Contenu
}

export class Session {
  ligne: LigneCoffre | null = null
  elements: ElementOuvert[] = []
  illisibles = 0
  private cle: CryptoKey | null = null
  private ecouteurs = new Set<() => void>()
  readonly synchro: Synchro | null

  constructor(
    readonly local: StockageLocal,
    readonly distant: Distant | null,
    readonly idCoffre: string,
  ) {
    this.synchro = distant ? new Synchro(local, distant) : null
  }

  get ouvert(): boolean {
    return this.cle !== null
  }

  ecouter(f: () => void): () => void {
    this.ecouteurs.add(f)
    return () => this.ecouteurs.delete(f)
  }

  private signaler() {
    for (const f of this.ecouteurs) f()
  }

  /** Charge l'enveloppe : celle du serveur si on est en ligne, sinon la copie locale. */
  async charger(): Promise<LigneCoffre | null> {
    if (this.synchro) await this.synchro.synchroniser().catch(() => undefined)
    this.ligne = await this.local.lireCoffre()
    return this.ligne
  }

  async synchroniser(): Promise<Bilan | null> {
    if (!this.synchro) return null
    const b = await this.synchro.synchroniser()
    const avant = this.ligne?.modifie_le
    this.ligne = await this.local.lireCoffre()
    if (this.cle && (b.recus > 0 || b.conflits > 0 || this.ligne?.modifie_le !== avant)) await this.dechiffrerTout()
    else if (this.cle) {
      // Mettre à jour les drapeaux « en attente » sans tout déchiffrer.
      const locaux = new Map((await this.local.elements()).map((e) => [e.id, e]))
      for (const e of this.elements) {
        const l = locaux.get(e.id)
        if (l) {
          e.en_attente = l.en_attente
          e.version = l.version
        }
      }
      this.signaler()
    }
    return b
  }

  private synchroDiscrete() {
    if (this.synchro) void this.synchronisation()
  }

  private async synchronisation() {
    try {
      await this.synchroniser()
    } catch {
      /* l'état « en attente » reste affiché ; nouvel essai plus tard */
    }
  }

  async creer(motDePasse: string, kdf?: ParametresKdf): Promise<Uint8Array> {
    const c = await creerCoffre(this.idCoffre, motDePasse, kdf)
    await this.local.ecrireCoffre(c.ligne)
    this.ligne = c.ligne
    this.cle = c.cleCoffre
    this.elements = []
    this.synchroDiscrete()
    this.signaler()
    return c.cleSecours
  }

  async deverrouiller(motDePasse: string): Promise<void> {
    if (!this.ligne) throw new Error('Aucun coffre')
    this.cle = await ouvrirParMotDePasse(this.ligne, motDePasse)
    await this.dechiffrerTout()
    this.synchroDiscrete()
  }

  /** Vérifie le mot de passe maître sans changer l'état (avant une action sensible). */
  async verifierMotDePasse(motDePasse: string): Promise<boolean> {
    if (!this.ligne) return false
    try {
      await ouvrirParMotDePasse(this.ligne, motDePasse)
      return true
    } catch {
      return false
    }
  }

  /** Kit de secours : ouvre le coffre et impose un nouveau mot de passe maître. */
  async recupererParSecours(cleSecours: Uint8Array, nouveauMotDePasse: string): Promise<void> {
    if (!this.ligne) throw new Error('Aucun coffre')
    const ext = await ouvrirParSecours(this.ligne, cleSecours, true)
    const l = await changerMotDePasse(this.ligne, ext, nouveauMotDePasse)
    await this.local.ecrireCoffre(l)
    this.ligne = l
    this.cle = await ouvrirParMotDePasse(l, nouveauMotDePasse)
    await this.dechiffrerTout()
    this.synchroDiscrete()
  }

  async changerMotDePasse(ancien: string, nouveau: string, kdf?: ParametresKdf): Promise<void> {
    if (!this.ligne) throw new Error('Aucun coffre')
    const ext = await ouvrirParMotDePasse(this.ligne, ancien, true)
    const l = await changerMotDePasse(this.ligne, ext, nouveau, kdf ?? this.ligne.kdf)
    await this.local.ecrireCoffre(l)
    this.ligne = l
    this.cle = await ouvrirParMotDePasse(l, nouveau)
    this.synchroDiscrete()
  }

  async durcir(motDePasse: string, kdf: ParametresKdf): Promise<void> {
    await this.changerMotDePasse(motDePasse, motDePasse, kdf)
  }

  async regenererKit(motDePasse: string): Promise<Uint8Array> {
    if (!this.ligne) throw new Error('Aucun coffre')
    const ext = await ouvrirParMotDePasse(this.ligne, motDePasse, true)
    const r = await regenererSecours(this.ligne, ext)
    await this.local.ecrireCoffre(r.ligne)
    this.ligne = r.ligne
    this.synchroDiscrete()
    return r.cleSecours
  }

  verrouiller(): void {
    this.cle = null
    for (const e of this.elements) {
      // Meilleur effort : on retire les références ; le ramasse-miettes fera le reste.
      e.contenu = null as unknown as Contenu
    }
    this.elements = []
    this.signaler()
  }

  private exigerCle(): CryptoKey {
    if (!this.cle) throw new Error('Coffre verrouillé')
    return this.cle
  }

  private async dechiffrerTout(): Promise<void> {
    const cle = this.exigerCle()
    const locaux = await this.local.elements()
    const ouverts: ElementOuvert[] = []
    let illisibles = 0
    for (const l of locaux) {
      if (l.supprime) continue
      try {
        const contenu = await dechiffrerJson<Contenu>(cle, { iv: l.iv, ct: l.contenu }, AAD.element(l.id, l.type))
        ouverts.push(this.ouvrir(l, contenu))
      } catch {
        illisibles++
      }
    }
    this.elements = ouverts
    this.illisibles = illisibles
    this.signaler()
  }

  private ouvrir(l: ElementLocal, contenu: Contenu): ElementOuvert {
    return {
      id: l.id,
      type: l.type,
      contenu,
      version: l.version,
      cree_le: l.cree_le,
      modifie_le: l.modifie_le,
      archive: l.archive,
      corbeille_le: l.corbeille_le,
      en_attente: l.en_attente,
    }
  }

  element(id: string): ElementOuvert | undefined {
    return this.elements.find((e) => e.id === id)
  }

  /** Crée ou modifie un élément. L'ancienne version part dans l'historique. */
  async enregistrer(e: { id?: string; type: TypeElement; contenu: Contenu }): Promise<ElementOuvert> {
    const cle = this.exigerCle()
    const maintenant = new Date().toISOString()
    const id = e.id ?? crypto.randomUUID()
    const ancien = e.id ? this.element(e.id) : undefined
    const contenu: Contenu = structuredClone(e.contenu)
    const mdp = motDePasseDe({ type: e.type, contenu })
    if (mdp && (!ancien || motDePasseDe(ancien) !== mdp)) contenu.mdpChangeLe = maintenant
    else if (ancien?.contenu.mdpChangeLe) contenu.mdpChangeLe = ancien.contenu.mdpChangeLe
    const c = await chiffrerJson(cle, contenu, AAD.element(id, e.type))
    const attente = this.synchro !== null
    let l!: ElementLocal
    const histo: HistoriqueLocal[] = []
    // Lecture et écriture dans la même transaction : la synchronisation ne peut pas s'intercaler.
    await this.local.modifierElement(id, (precedent) => {
      l = {
        id,
        type: e.type,
        contenu: c.ct,
        iv: c.iv,
        version: precedent?.version ?? 1,
        cree_le: precedent?.cree_le ?? maintenant,
        modifie_le: maintenant,
        archive: precedent?.archive ?? false,
        corbeille_le: precedent?.corbeille_le ?? null,
        supprime: false,
        en_attente: attente,
        version_base: precedent ? precedent.version_base : null,
        jeton: crypto.randomUUID(),
      }
      if (precedent?.contenu) {
        histo.push({
          id: crypto.randomUUID(),
          element_id: id,
          contenu: precedent.contenu,
          iv: precedent.iv,
          cree_le: precedent.modifie_le,
          en_attente: attente,
        })
      }
      return { e: l, h: histo }
    })
    if (histo.length) await this.elaguerLocal(id)
    const ouvert = this.ouvrir(l, contenu)
    const i = this.elements.findIndex((x) => x.id === id)
    if (i >= 0) this.elements[i] = ouvert
    else this.elements.push(ouvert)
    this.signaler()
    this.synchroDiscrete()
    return ouvert
  }

  /** Import en masse : un seul passage en base, une seule synchronisation. */
  async enregistrerLot(lot: { type: TypeElement; contenu: Contenu }[]): Promise<number> {
    const cle = this.exigerCle()
    const maintenant = new Date().toISOString()
    const lignes: ElementLocal[] = []
    for (const e of lot) {
      const id = crypto.randomUUID()
      const contenu = structuredClone(e.contenu)
      if (motDePasseDe({ type: e.type, contenu }) && !contenu.mdpChangeLe) contenu.mdpChangeLe = maintenant
      const c = await chiffrerJson(cle, contenu, AAD.element(id, e.type))
      lignes.push({
        id,
        type: e.type,
        contenu: c.ct,
        iv: c.iv,
        version: 1,
        cree_le: maintenant,
        modifie_le: maintenant,
        archive: false,
        corbeille_le: null,
        supprime: false,
        en_attente: this.synchro !== null,
        version_base: null,
        jeton: crypto.randomUUID(),
      })
      this.elements.push(this.ouvrir(lignes[lignes.length - 1], contenu))
    }
    await this.local.ecrireElements(lignes)
    this.signaler()
    this.synchroDiscrete()
    return lignes.length
  }

  /**
   * Restauration d'un export chiffré : chaque élément garde son identifiant. Un élément déjà
   * présent est remplacé (son ancienne version part dans l'historique).
   */
  async restaurerExport(lot: { id: string; type: TypeElement; contenu: Contenu; archive: boolean; corbeille_le: string | null }[]): Promise<number> {
    let n = 0
    for (const e of lot) {
      const existant = this.element(e.id)
      if (existant && existant.type !== e.type) continue
      if (existant && JSON.stringify(existant.contenu) === JSON.stringify(e.contenu)) {
        if (existant.archive === e.archive && existant.corbeille_le === e.corbeille_le) continue
      } else {
        await this.enregistrerBrut(e.id, e.type, e.contenu)
      }
      if (e.archive || e.corbeille_le || existant?.archive || existant?.corbeille_le) {
        await this.modifierEtat(e.id, (l) => ({ ...l, archive: e.archive, corbeille_le: e.corbeille_le }))
      }
      n++
    }
    return n
  }

  /** Enregistre un contenu tel quel (sans recalculer la date de changement du mot de passe). */
  private async enregistrerBrut(id: string, type: TypeElement, contenu: Contenu): Promise<void> {
    const cle = this.exigerCle()
    const maintenant = new Date().toISOString()
    const c = await chiffrerJson(cle, contenu, AAD.element(id, type))
    const attente = this.synchro !== null
    let l!: ElementLocal
    await this.local.modifierElement(id, (p) => {
      l = {
        id,
        type,
        contenu: c.ct,
        iv: c.iv,
        version: p?.version ?? 1,
        cree_le: p?.cree_le ?? maintenant,
        modifie_le: maintenant,
        archive: p?.archive ?? false,
        corbeille_le: p?.corbeille_le ?? null,
        supprime: false,
        en_attente: attente,
        version_base: p ? p.version_base : null,
        jeton: crypto.randomUUID(),
      }
      const h: HistoriqueLocal[] = p?.contenu
        ? [{ id: crypto.randomUUID(), element_id: id, contenu: p.contenu, iv: p.iv, cree_le: p.modifie_le, en_attente: attente }]
        : []
      return { e: l, h }
    })
    const ouvert = this.ouvrir(l, structuredClone(contenu))
    const i = this.elements.findIndex((x) => x.id === id)
    if (i >= 0) this.elements[i] = ouvert
    else this.elements.push(ouvert)
    this.signaler()
    this.synchroDiscrete()
  }

  private async modifierEtat(id: string, f: (l: ElementLocal) => ElementLocal): Promise<void> {
    let n: ElementLocal | null = null
    await this.local.modifierElement(id, (l) => {
      if (!l) return null
      n = { ...f(l), modifie_le: new Date().toISOString(), en_attente: this.synchro !== null, jeton: crypto.randomUUID() }
      return n
    })
    const fait = n as ElementLocal | null
    const o = this.element(id)
    if (o && fait) {
      o.archive = fait.archive
      o.corbeille_le = fait.corbeille_le
      o.modifie_le = fait.modifie_le
      o.en_attente = fait.en_attente
    }
    this.signaler()
    this.synchroDiscrete()
  }

  archiver(id: string, archive = true) {
    return this.modifierEtat(id, (l) => ({ ...l, archive }))
  }

  mettreALaCorbeille(id: string) {
    return this.modifierEtat(id, (l) => ({ ...l, corbeille_le: new Date().toISOString() }))
  }

  restaurer(id: string) {
    return this.modifierEtat(id, (l) => ({ ...l, corbeille_le: null, archive: false }))
  }

  /** Suppression définitive des éléments de la corbeille (double confirmation côté interface). */
  async viderCorbeille(): Promise<number> {
    const cibles = this.elements.filter((e) => e.corbeille_le)
    const purge = (await this.local.meta<string[]>('historique_a_purger')) ?? []
    for (const e of cibles) {
      const l = await this.local.element(e.id)
      if (!l) continue
      if (this.synchro && l.version_base !== null) {
        // Pierre tombale : contenu effacé, ligne conservée pour prévenir les autres appareils.
        await this.local.modifierElement(e.id, (m) =>
          m
            ? { ...m, contenu: '', iv: '', supprime: true, modifie_le: new Date().toISOString(), en_attente: true, jeton: crypto.randomUUID() }
            : null,
        )
        const hs = await this.local.historique(e.id)
        await this.local.supprimerHistorique(hs.map((h) => h.id))
        purge.push(e.id)
      } else {
        await this.local.supprimerElement(e.id)
      }
    }
    await this.local.ecrireMeta('historique_a_purger', purge)
    this.elements = this.elements.filter((e) => !e.corbeille_le)
    this.signaler()
    this.synchroDiscrete()
    return cibles.length
  }

  private async elaguerLocal(id: string) {
    const hs = await this.local.historique(id)
    const trop = hs.slice(MAX_HISTORIQUE)
    if (trop.length) await this.local.supprimerHistorique(trop.map((h) => h.id))
  }

  async historique(id: string): Promise<VersionPassee[]> {
    const cle = this.exigerCle()
    const e = this.element(id)
    if (!e) return []
    if (this.synchro) await this.synchro.completerHistorique(id)
    const hs = (await this.local.historique(id)).slice(0, MAX_HISTORIQUE)
    const out: VersionPassee[] = []
    for (const h of hs) {
      try {
        out.push({ date: h.cree_le, contenu: await dechiffrerJson<Contenu>(cle, { iv: h.iv, ct: h.contenu }, AAD.element(id, e.type)) })
      } catch {
        /* version illisible ignorée */
      }
    }
    return out
  }

  async enAttente(): Promise<number> {
    return (await this.local.elements()).filter((e) => e.en_attente).length
  }
}
