// Session du coffre : déverrouillage, éléments déchiffrés en mémoire, enregistrement.
// La clé du coffre n'existe qu'ici, en mémoire, sous forme de CryptoKey non extractible.

import { AAD, chiffrerJson, dechiffrerJson, type ParametresKdf } from './crypto/crypto'
import {
  CoffreAltere,
  MotDePasseIncorrect,
  changerMotDePasse,
  creerCoffre,
  ouvrirParMotDePasse,
  ouvrirParSecours,
  regenererSecours,
  resigner,
  rotationCoffre,
} from './crypto/cles_coffre'
import type { Distant } from './donnees/distant'
import { StockageLocal } from './donnees/local'
import { MAX_HISTORIQUE, Synchro, type Bilan, type Cryptographe, type Evenement } from './donnees/synchro'
import {
  motDePasseDe,
  type Charge,
  type Contenu,
  type ElementLocal,
  type ElementOuvert,
  type HistoriqueLocal,
  type LigneCoffre,
  type LigneElement,
  type TypeElement,
} from './donnees/types'

export interface VersionPassee {
  date: string
  contenu: Contenu
}

/**
 * Le mot de passe ouvre l'avant-dernière version valide du coffre, pas celle reçue du serveur :
 * soit il a été changé sur un autre appareil, soit la version reçue est fausse. L'interface demande.
 */
export class VersionAmbigue extends Error {
  constructor() {
    super('Version du coffre ambiguë')
  }
}

export class Session {
  ligne: LigneCoffre | null = null
  elements: ElementOuvert[] = []
  illisibles = 0
  private cle: CryptoKey | null = null
  /** Augmente à chaque verrouillage : un déchiffrement commencé avant n'écrit plus rien. */
  private generation = 0
  private ecouteurs = new Set<() => void>()
  private evenements = new Set<(e: Evenement | 'coffre-restaure') => void>()
  readonly synchro: Synchro | null

  constructor(
    readonly local: StockageLocal,
    readonly distant: Distant | null,
    readonly idCoffre: string,
  ) {
    this.synchro = distant ? new Synchro(local, distant) : null
    this.synchro?.ecouter((e) => {
      if (e === 'cle-changee' && this.cle) this.verrouiller() // la clé en mémoire est périmée
      for (const f of this.evenements) f(e)
    })
  }

  get ouvert(): boolean {
    return this.cle !== null
  }

  ecouter(f: () => void): () => void {
    this.ecouteurs.add(f)
    return () => this.ecouteurs.delete(f)
  }

  /** Événements à signaler à l'utilisateur (conflit sur le coffre, rotation faite ailleurs…). */
  surEvenement(f: (e: Evenement | 'coffre-restaure') => void): void {
    this.evenements.add(f)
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
    this.ligne = await this.local.lireCoffre()
    if (this.cle && (b.recus > 0 || b.conflits > 0)) await this.dechiffrerTout()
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

  // Enveloppe du coffre -----------------------------------------------------------------------

  private async enregistrerLigne(l: LigneCoffre): Promise<void> {
    if (this.synchro) await this.synchro.coffreModifie(l)
    else await this.local.ecrireCoffre(l)
    this.ligne = l
    await this.noterValide(l)
  }

  /** Mémorise la dernière ligne ouverte avec succès et le plus grand compteur vu. */
  private async noterValide(l: LigneCoffre): Promise<void> {
    const vu = (await this.local.meta<number>('compteur_vu')) ?? 0
    if (l.compteur > vu) await this.local.ecrireMeta('compteur_vu', l.compteur)
    await this.local.ecrireMeta('coffre_valide', l)
  }

  private async ouvrirSession(l: LigneCoffre, cle: CryptoKey): Promise<void> {
    this.ligne = l
    this.cle = cle
    if (this.synchro) this.synchro.cryptographe = this.cryptographe(cle, l.id_cle)
    await this.noterValide(l)
  }

  async creer(motDePasse: string, kdf?: ParametresKdf): Promise<Uint8Array> {
    const c = await creerCoffre(this.idCoffre, motDePasse, kdf)
    await this.enregistrerLigne(c.ligne)
    await this.ouvrirSession(c.ligne, c.cleCoffre)
    this.elements = []
    this.synchroDiscrete()
    this.signaler()
    return c.cleSecours
  }

  async deverrouiller(motDePasse: string): Promise<void> {
    if (!this.ligne) throw new Error('Aucun coffre')
    const vu = (await this.local.meta<number>('compteur_vu')) ?? 0
    let cle: CryptoKey
    try {
      cle = await ouvrirParMotDePasse(this.ligne, motDePasse, false, vu)
    } catch (e) {
      if (!(e instanceof MotDePasseIncorrect) && !(e instanceof CoffreAltere)) throw e
      // La ligne reçue ne s'ouvre pas : la dernière version valide s'ouvre-t-elle ?
      const valide = await this.local.meta<LigneCoffre>('coffre_valide')
      if (!valide || (valide.compteur === this.ligne.compteur && valide.cle_mm === this.ligne.cle_mm)) throw e
      try {
        await ouvrirParMotDePasse(valide, motDePasse, false, vu)
      } catch {
        throw e
      }
      if (e instanceof CoffreAltere) {
        // Ligne falsifiée ou rejouée : on remet la dernière version valide, sans ambiguïté.
        await this.restaurerVersionValide(motDePasse)
        return
      }
      throw new VersionAmbigue()
    }
    await this.ouvrirSession(this.ligne, cle)
    await this.migrerAnciennesCles(motDePasse)
    await this.dechiffrerTout()
    this.synchroDiscrete()
  }

  /** Remet en place la dernière version valide du coffre (avec un compteur plus grand). */
  async restaurerVersionValide(motDePasse: string): Promise<void> {
    const valide = await this.local.meta<LigneCoffre>('coffre_valide')
    if (!valide || !this.ligne) throw new Error('Aucune version valide')
    const vu = (await this.local.meta<number>('compteur_vu')) ?? 0
    const ext = await ouvrirParMotDePasse(valide, motDePasse, true, vu)
    const l = await resigner(valide, ext, Math.max(this.ligne.compteur, vu) + 1)
    await this.enregistrerLigne(l)
    await this.ouvrirSession(l, await ouvrirParMotDePasse(l, motDePasse))
    for (const f of this.evenements) f('coffre-restaure')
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
    const vu = (await this.local.meta<number>('compteur_vu')) ?? 0
    const ext = await ouvrirParSecours(this.ligne, cleSecours, true, vu)
    const l = await changerMotDePasse(this.ligne, ext, nouveauMotDePasse)
    await this.enregistrerLigne(l)
    await this.ouvrirSession(l, await ouvrirParMotDePasse(l, nouveauMotDePasse))
    await this.migrerAnciennesCles(nouveauMotDePasse)
    await this.dechiffrerTout()
    this.synchroDiscrete()
  }

  async changerMotDePasse(ancien: string, nouveau: string, kdf?: ParametresKdf): Promise<void> {
    if (!this.ligne) throw new Error('Aucun coffre')
    const ext = await ouvrirParMotDePasse(this.ligne, ancien, true)
    const l = await changerMotDePasse(this.ligne, ext, nouveau, kdf ?? this.ligne.kdf)
    await this.enregistrerLigne(l)
    await this.ouvrirSession(l, await ouvrirParMotDePasse(l, nouveau))
    this.synchroDiscrete()
  }

  async durcir(motDePasse: string, kdf: ParametresKdf): Promise<void> {
    await this.changerMotDePasse(motDePasse, motDePasse, kdf)
  }

  async regenererKit(motDePasse: string): Promise<Uint8Array> {
    if (!this.ligne) throw new Error('Aucun coffre')
    const ext = await ouvrirParMotDePasse(this.ligne, motDePasse, true)
    const r = await regenererSecours(this.ligne, ext)
    await this.enregistrerLigne(r.ligne)
    this.synchroDiscrete()
    return r.cleSecours
  }

  /**
   * Rotation complète (en cas de doute sur un ancien kit ou un ancien mot de passe) : nouvelle clé
   * du coffre, tous les éléments rechiffrés, historique effacé, nouveau kit. En ligne seulement
   * quand le coffre est synchronisé, pour qu'aucun appareil ne continue avec l'ancienne clé.
   */
  async rotation(motDePasse: string): Promise<Uint8Array> {
    if (!this.ligne) throw new Error('Aucun coffre')
    await ouvrirParMotDePasse(this.ligne, motDePasse)
    if (this.synchro) await this.synchroniser()
    if (!this.ligne) throw new Error('Aucun coffre')
    const n = await rotationCoffre(this.ligne, motDePasse)
    if (this.synchro) {
      if ((await this.local.meta<boolean>('coffre_en_attente')) === true) throw new Error('Synchronisez avant la rotation.')
      const res = await this.synchro.publierCoffre(n.ligne) // HorsLigne si pas de réseau
      if (res !== 'ok') throw new Error('Le coffre a été modifié ailleurs : réessayez.')
      this.ligne = n.ligne
      await this.noterValide(n.ligne)
    } else {
      await this.enregistrerLigne(n.ligne)
    }
    // Rechiffrement de tous les éléments avec la nouvelle clé (version suivante).
    const ancienne = this.exigerCle()
    const lignes: ElementLocal[] = []
    for (const l of await this.local.elements()) {
      if (l.supprime) continue
      const charge = await this.ouvrirCharge(ancienne, l).catch(() => null)
      if (!charge) continue
      const version = this.synchro ? (l.version_base ?? 0) + 1 : l.version + 1
      const c = await chiffrerJson(n.cleCoffre, charge, AAD.element(l.id, l.type, version))
      lignes.push({ ...l, id_cle: n.ligne.id_cle, contenu: c.ct, iv: c.iv, version, en_attente: this.synchro !== null, jeton: crypto.randomUUID() })
    }
    await this.local.ecrireElements(lignes)
    // L'historique est chiffré avec l'ancienne clé : il est effacé, ici et sur le serveur.
    const purge = (await this.local.meta<string[]>('historique_a_purger')) ?? []
    await this.local.ecrireMeta('historique_a_purger', [...new Set([...purge, ...lignes.map((l) => l.id)])])
    await this.local.viderHistorique()
    await this.ouvrirSession(n.ligne, n.cleCoffre)
    await this.dechiffrerTout()
    this.synchroDiscrete()
    return n.cleSecours
  }

  /**
   * Éléments enregistrés avec une ancienne clé (saisie hors ligne avant une rotation faite
   * ailleurs, ou rotation interrompue) : rechiffrés avec la clé actuelle si une ancienne
   * enveloppe gardée en local s'ouvre avec ce mot de passe.
   */
  private async migrerAnciennesCles(motDePasse: string): Promise<void> {
    const cle = this.exigerCle()
    const actuelle = this.ligne!.id_cle
    const aMigrer = (await this.local.elements()).filter((l) => l.id_cle !== actuelle && !l.supprime)
    if (!aMigrer.length) return
    const anciens = (await this.local.meta<LigneCoffre[]>('coffres_anciens')) ?? []
    const cles = new Map<string, CryptoKey>()
    for (const a of anciens) {
      if (a.id_cle === actuelle || cles.has(a.id_cle)) continue
      try {
        cles.set(a.id_cle, await ouvrirParMotDePasse(a, motDePasse))
      } catch {
        /* autre mot de passe : ces éléments resteront illisibles */
      }
    }
    const lignes: ElementLocal[] = []
    for (const l of aMigrer) {
      const ancienne = cles.get(l.id_cle)
      if (!ancienne) continue
      const charge = await this.ouvrirCharge(ancienne, l).catch(() => null)
      if (!charge) continue
      const version = this.synchro ? (l.version_base ?? 0) + 1 : l.version + 1
      const c = await chiffrerJson(cle, charge, AAD.element(l.id, l.type, version))
      lignes.push({ ...l, id_cle: actuelle, contenu: c.ct, iv: c.iv, version, en_attente: this.synchro !== null, jeton: crypto.randomUUID() })
    }
    if (lignes.length) await this.local.ecrireElements(lignes)
  }

  verrouiller(): void {
    this.generation++
    this.cle = null
    if (this.synchro) this.synchro.cryptographe = null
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

  // Chiffrement des éléments ------------------------------------------------------------------

  private async ouvrirCharge(cle: CryptoKey, l: Pick<LigneElement, 'id' | 'type' | 'version' | 'contenu' | 'iv'>): Promise<Charge> {
    const c = await dechiffrerJson<Charge>(cle, { iv: l.iv, ct: l.contenu }, AAD.element(l.id, l.type, l.version))
    if (!c || typeof c !== 'object' || typeof c.supprime !== 'boolean') throw new Error('Charge invalide')
    return c
  }

  /** Ce que la synchronisation peut faire avec la clé, sans jamais la voir. */
  private cryptographe(cle: CryptoKey, idCle: string): Cryptographe {
    const ouvrir = (l: LigneElement) => this.ouvrirCharge(cle, l)
    return {
      idCle,
      lisible: async (r) => (await ouvrir(r).catch(() => null)) !== null,
      suppressionAuthentique: async (r) => (await ouvrir(r).catch(() => null))?.supprime === true,
      memeContenu: async (a, b) => {
        const [x, y] = await Promise.all([ouvrir(a).catch(() => null), ouvrir(b).catch(() => null)])
        return !!x && !!y && JSON.stringify(x) === JSON.stringify(y)
      },
      rechiffrer: async (l, version) => {
        const c = await chiffrerJson(cle, await ouvrir(l), AAD.element(l.id, l.type, version))
        return { contenu: c.ct, iv: c.iv }
      },
    }
  }

  private async dechiffrerTout(): Promise<void> {
    const cle = this.exigerCle()
    const gen = this.generation
    const locaux = await this.local.elements()
    const ouverts: ElementOuvert[] = []
    let illisibles = 0
    for (const l of locaux) {
      if (l.supprime) continue
      try {
        const c = await this.ouvrirCharge(cle, l)
        if (c.supprime || !c.contenu) continue
        ouverts.push(this.ouvrir(l, c))
      } catch {
        illisibles++
      }
    }
    if (gen !== this.generation) return // verrouillé pendant le déchiffrement
    this.elements = ouverts
    this.illisibles = illisibles
    this.signaler()
  }

  private ouvrir(l: ElementLocal, c: Charge): ElementOuvert {
    return {
      id: l.id,
      type: l.type,
      contenu: c.contenu!,
      version: l.version,
      cree_le: l.cree_le,
      modifie_le: l.modifie_le,
      archive: c.archive,
      corbeille_le: c.corbeille_le,
      en_attente: l.en_attente,
    }
  }

  element(id: string): ElementOuvert | undefined {
    return this.elements.find((e) => e.id === id)
  }

  /** Version que portera la prochaine écriture de cet élément. */
  private versionCible(p: ElementLocal | null): number {
    if (!p) return 1
    return this.synchro ? (p.version_base ?? 0) + 1 : p.version + 1
  }

  /**
   * Écrit un élément (création, modification, changement d'état). L'ancienne version part dans
   * l'historique si `versionner`. Lecture et écriture dans la même transaction.
   */
  private async ecrire(
    id: string,
    type: TypeElement,
    charge: Charge,
    versionner: boolean,
  ): Promise<ElementLocal | null> {
    const cle = this.exigerCle()
    const gen = this.generation
    const idCle = this.ligne!.id_cle
    const maintenant = new Date().toISOString()
    // La version dépend de l'état en base : on la lit d'abord, puis on écrit sous condition.
    for (let essai = 0; essai < 3; essai++) {
      const p = await this.local.element(id)
      if (p && p.type !== type) throw new Error('Type immuable')
      const version = this.versionCible(p)
      const c = await chiffrerJson(cle, charge, AAD.element(id, type, version))
      if (gen !== this.generation) return null
      let l: ElementLocal | null = null
      await this.local.modifierElement(id, (precedent) => {
        if ((precedent?.jeton ?? null) !== (p?.jeton ?? null) || this.versionCible(precedent) !== version) return null
        l = {
          id,
          type,
          id_cle: idCle,
          contenu: c.ct,
          iv: c.iv,
          version,
          cree_le: precedent?.cree_le ?? maintenant,
          modifie_le: maintenant,
          supprime: charge.supprime,
          en_attente: this.synchro !== null,
          version_base: precedent ? precedent.version_base : null,
          jeton: crypto.randomUUID(),
        }
        const h: HistoriqueLocal[] =
          versionner && precedent?.contenu && !precedent.supprime && precedent.id_cle === idCle
            ? [{ id: crypto.randomUUID(), element_id: id, version: precedent.version, contenu: precedent.contenu, iv: precedent.iv, cree_le: precedent.modifie_le, en_attente: this.synchro !== null }]
            : []
        return { e: l, h }
      })
      if (l) return l
    }
    throw new Error('Écriture impossible : réessayez.')
  }

  private miseAJourMemoire(l: ElementLocal, c: Charge) {
    const i = this.elements.findIndex((x) => x.id === l.id)
    if (c.supprime || !c.contenu) {
      if (i >= 0) this.elements.splice(i, 1)
      return
    }
    const ouvert = this.ouvrir(l, c)
    if (i >= 0) this.elements[i] = ouvert
    else this.elements.push(ouvert)
  }

  /** Crée ou modifie un élément. L'ancienne version part dans l'historique (sauf `versionner` faux). */
  async enregistrer(e: { id?: string; type: TypeElement; contenu: Contenu }, versionner = true): Promise<ElementOuvert> {
    const maintenant = new Date().toISOString()
    const id = e.id ?? crypto.randomUUID()
    const ancien = e.id ? this.element(e.id) : undefined
    const contenu: Contenu = structuredClone(e.contenu)
    const mdp = motDePasseDe({ type: e.type, contenu })
    if (mdp && (!ancien || motDePasseDe(ancien) !== mdp)) contenu.mdpChangeLe = maintenant
    else if (ancien?.contenu.mdpChangeLe) contenu.mdpChangeLe = ancien.contenu.mdpChangeLe
    const charge: Charge = { contenu, archive: ancien?.archive ?? false, corbeille_le: ancien?.corbeille_le ?? null, supprime: false }
    const l = await this.ecrire(id, e.type, charge, versionner)
    if (!l) throw new Error('Coffre verrouillé')
    await this.elaguerLocal(id)
    this.miseAJourMemoire(l, charge)
    this.signaler()
    this.synchroDiscrete()
    return this.element(id)!
  }

  /** Import en masse : un seul passage en base, une seule synchronisation. */
  async enregistrerLot(lot: { type: TypeElement; contenu: Contenu }[]): Promise<number> {
    const cle = this.exigerCle()
    const gen = this.generation
    const idCle = this.ligne!.id_cle
    const maintenant = new Date().toISOString()
    const lignes: ElementLocal[] = []
    const ouverts: ElementOuvert[] = []
    for (const e of lot) {
      const id = crypto.randomUUID()
      const contenu = structuredClone(e.contenu)
      if (motDePasseDe({ type: e.type, contenu }) && !contenu.mdpChangeLe) contenu.mdpChangeLe = maintenant
      const charge: Charge = { contenu, archive: false, corbeille_le: null, supprime: false }
      const c = await chiffrerJson(cle, charge, AAD.element(id, e.type, 1))
      const l: ElementLocal = {
        id,
        type: e.type,
        id_cle: idCle,
        contenu: c.ct,
        iv: c.iv,
        version: 1,
        cree_le: maintenant,
        modifie_le: maintenant,
        supprime: false,
        en_attente: this.synchro !== null,
        version_base: null,
        jeton: crypto.randomUUID(),
      }
      lignes.push(l)
      ouverts.push(this.ouvrir(l, charge))
    }
    if (gen !== this.generation) throw new Error('Coffre verrouillé')
    await this.local.ecrireElements(lignes)
    this.elements.push(...ouverts)
    this.signaler()
    this.synchroDiscrete()
    return lignes.length
  }

  /**
   * Restauration d'un export chiffré. Un élément encore présent (même identifiant et même type)
   * est remplacé, son ancienne version allant dans l'historique. Les autres reçoivent un nouvel
   * identifiant : pas de collision avec un élément supprimé ou un autre coffre. Un élément
   * identique à un élément existant n'est pas recréé.
   */
  async restaurerExport(lot: { id: string; type: TypeElement; contenu: Contenu; archive: boolean; corbeille_le: string | null }[]): Promise<number> {
    // Empreinte sans les liens : ils désignent des identifiants de l'export, remis en correspondance plus bas.
    const empreinte = (type: string, c: Contenu) => type + JSON.stringify({ ...c, liees: undefined })
    const parEmpreinte = new Map(this.elements.map((x) => [empreinte(x.type, x.contenu), x.id]))
    const cible = new Map<string, string>()
    for (const e of lot) {
      const ex = this.element(e.id)
      let id = ex && ex.type === e.type ? ex.id : parEmpreinte.get(empreinte(e.type, e.contenu))
      if (!id) {
        id = crypto.randomUUID()
        parEmpreinte.set(empreinte(e.type, e.contenu), id)
      }
      cible.set(e.id, id)
    }
    let n = 0
    const faits = new Set<string>()
    for (const e of lot) {
      const id = cible.get(e.id)!
      if (faits.has(id)) continue
      faits.add(id)
      const contenu = structuredClone(e.contenu)
      const liees = [...new Set((contenu.liees ?? []).map((x) => cible.get(x) ?? x))].filter((x) => x !== id)
      if (liees.length) contenu.liees = liees
      else delete contenu.liees
      const existant = this.element(id)
      const charge: Charge = { contenu, archive: e.archive, corbeille_le: e.corbeille_le, supprime: false }
      if (existant) {
        if (JSON.stringify(existant.contenu) === JSON.stringify(contenu) && existant.archive === e.archive && existant.corbeille_le === e.corbeille_le) continue
        const l = await this.ecrire(id, e.type, charge, true)
        if (l) this.miseAJourMemoire(l, charge)
      } else {
        const l = await this.ecrire(id, e.type, charge, false)
        if (l) this.miseAJourMemoire(l, charge)
      }
      n++
    }
    this.signaler()
    this.synchroDiscrete()
    return n
  }

  /**
   * Garde les liens réciproques : après la modification des fiches liées de `id` (de `avant` à
   * `apres`), `id` est ajouté à la liste de chaque nouvelle fiche liée et retiré des anciennes.
   */
  async synchroniserLiens(id: string, avant: string[], apres: string[]): Promise<void> {
    for (const autre of new Set([...avant, ...apres])) {
      if (autre === id) continue
      const o = this.element(autre)
      if (!o) continue
      const garder = apres.includes(autre)
      const liens = new Set(o.contenu.liees ?? [])
      if (garder === liens.has(id)) continue
      if (garder) liens.add(id)
      else liens.delete(id)
      const contenu: Contenu = { ...o.contenu, liees: [...liens] }
      if (!contenu.liees!.length) delete contenu.liees
      await this.enregistrer({ id: autre, type: o.type, contenu }, false)
    }
  }

  private async modifierEtat(id: string, f: (c: Charge) => Charge): Promise<void> {
    const o = this.element(id)
    if (!o) return
    const charge = f({ contenu: o.contenu, archive: o.archive, corbeille_le: o.corbeille_le, supprime: false })
    const l = await this.ecrire(id, o.type, charge, false)
    if (l) this.miseAJourMemoire(l, charge)
    this.signaler()
    this.synchroDiscrete()
  }

  archiver(id: string, archive = true) {
    return this.modifierEtat(id, (c) => ({ ...c, archive }))
  }

  mettreALaCorbeille(id: string) {
    return this.modifierEtat(id, (c) => ({ ...c, corbeille_le: new Date().toISOString() }))
  }

  restaurer(id: string) {
    return this.modifierEtat(id, (c) => ({ ...c, corbeille_le: null, archive: false }))
  }

  /** Suppression définitive des éléments de la corbeille (double confirmation côté interface). */
  async viderCorbeille(): Promise<number> {
    const cibles = this.elements.filter((e) => e.corbeille_le)
    const purge = (await this.local.meta<string[]>('historique_a_purger')) ?? []
    for (const e of cibles) {
      const l = await this.local.element(e.id)
      if (!l) continue
      if (this.synchro && l.version_base !== null) {
        // Pierre tombale chiffrée : sans contenu, mais authentifiée, pour prévenir les autres appareils.
        await this.ecrire(e.id, e.type, { contenu: null, archive: false, corbeille_le: null, supprime: true }, false)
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
    const vus = new Set<string>()
    const out: VersionPassee[] = []
    for (const h of await this.local.historique(id)) {
      if (vus.has(h.iv)) continue
      vus.add(h.iv)
      try {
        const c = await this.ouvrirCharge(cle, { id, type: e.type, version: h.version, contenu: h.contenu, iv: h.iv })
        if (c.contenu) out.push({ date: h.cree_le, contenu: c.contenu })
      } catch {
        /* version illisible ignorée */
      }
      if (out.length >= MAX_HISTORIQUE) break
    }
    return out
  }

  async enAttente(): Promise<number> {
    return (await this.local.elements()).filter((e) => e.en_attente).length
  }
}
