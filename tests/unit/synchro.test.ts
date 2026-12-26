import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { Session, VersionAmbigue } from '../../src/coffre'
import { DistantMemoire } from '../../src/donnees/distant'
import { StockageLocal } from '../../src/donnees/local'
import { contenuVide, type Contenu } from '../../src/donnees/types'

const MDP = 'TEST cheval agrafe sommet lagune 42'
let n = 0

async function appareil(d: DistantMemoire | null) {
  const local = await StockageLocal.ouvrir(`test-${++n}`)
  return new Session(local, d, 'u1')
}

function ident(titre: string, mdp: string): Contenu {
  return { ...contenuVide(), titre, urls: ['https://exemple.test'], valeurs: { utilisateur: 'TEST', motDePasse: mdp } }
}

describe('synchronisation entre deux appareils', () => {
  it('le second appareil reçoit le coffre et les éléments', async () => {
    const d = new DistantMemoire()
    const a = await appareil(d)
    await a.creer(MDP)
    await a.enregistrer({ type: 'identifiant', contenu: ident('TEST Banque fictive', 'x1') })
    await a.synchroniser()
    const b = await appareil(d)
    expect(await b.charger()).not.toBeNull()
    await b.deverrouiller(MDP)
    expect(b.elements.map((e) => e.contenu.titre)).toEqual(['TEST Banque fictive'])
  })

  it('le serveur ne voit aucun titre, URL ou identifiant en clair', async () => {
    const d = new DistantMemoire()
    const a = await appareil(d)
    await a.creer(MDP)
    await a.enregistrer({ type: 'identifiant', contenu: ident('TEST Titre visible', 'TEST-mdp-secret') })
    await a.synchroniser()
    const tout = JSON.stringify([...d.elementsServeur.values(), d.coffre])
    for (const mot of ['Titre visible', 'exemple.test', 'TEST-mdp-secret', MDP]) expect(tout).not.toContain(mot)
  })

  it('hors ligne : modification en file, puis envoyée au retour du réseau', async () => {
    const d = new DistantMemoire()
    const a = await appareil(d)
    await a.creer(MDP)
    await a.synchroniser()
    d.horsLigne = true
    const e = await a.enregistrer({ type: 'identifiant', contenu: ident('TEST hors ligne', 'x') })
    const bilan = await a.synchroniser()
    expect(bilan?.horsLigne).toBe(true)
    expect(await a.enAttente()).toBe(1)
    // Verrouiller puis déverrouiller sans réseau.
    a.verrouiller()
    await a.charger()
    await a.deverrouiller(MDP)
    expect(a.element(e.id)?.contenu.titre).toBe('TEST hors ligne')
    d.horsLigne = false
    await a.synchroniser()
    expect(await a.enAttente()).toBe(0)
    expect(d.elementsServeur.size).toBe(1)
  })

  it('conflit : la version la plus récente gagne, l’autre va dans l’historique', async () => {
    const d = new DistantMemoire()
    const a = await appareil(d)
    await a.creer(MDP)
    const e = await a.enregistrer({ type: 'identifiant', contenu: ident('TEST conflit', 'v0') })
    await a.synchroniser()
    const b = await appareil(d)
    await b.charger()
    await b.deverrouiller(MDP)
    d.horsLigne = true
    await a.enregistrer({ id: e.id, type: 'identifiant', contenu: ident('TEST conflit', 'version-A') })
    await new Promise((r) => setTimeout(r, 5))
    await b.enregistrer({ id: e.id, type: 'identifiant', contenu: ident('TEST conflit', 'version-B') })
    d.horsLigne = false
    await a.synchroniser()
    await b.synchroniser()
    await a.synchroniser()
    expect(a.element(e.id)?.contenu.valeurs.motDePasse).toBe('version-B')
    expect(b.element(e.id)?.contenu.valeurs.motDePasse).toBe('version-B')
    const h = await a.historique(e.id)
    expect(h.map((v) => v.contenu.valeurs.motDePasse)).toContain('version-A')
  })

  it('corbeille vidée : l’élément disparaît partout et son contenu est effacé du serveur', async () => {
    const d = new DistantMemoire()
    const a = await appareil(d)
    await a.creer(MDP)
    const e = await a.enregistrer({ type: 'note', contenu: { ...contenuVide(), titre: 'TEST note' } })
    await a.enregistrer({ id: e.id, type: 'note', contenu: { ...contenuVide(), titre: 'TEST note v2' } })
    await a.synchroniser()
    const b = await appareil(d)
    await b.charger()
    await b.deverrouiller(MDP)
    expect(b.elements).toHaveLength(1)
    await a.mettreALaCorbeille(e.id)
    expect(await a.viderCorbeille()).toBe(1)
    await a.synchroniser()
    await b.synchroniser()
    expect(b.elements).toHaveLength(0)
    expect(d.elementsServeur.get(e.id)?.supprime).toBe(true)
    expect(d.elementsServeur.get(e.id)?.contenu).not.toContain('TEST')
    expect([...d.histo.values()].filter((h) => h.element_id === e.id)).toHaveLength(0)
  })

  it('garde au plus 10 versions dans l’historique', async () => {
    const d = new DistantMemoire()
    const a = await appareil(d)
    await a.creer(MDP)
    let e = await a.enregistrer({ type: 'identifiant', contenu: ident('TEST histo', 'v0') })
    for (let i = 1; i <= 14; i++) {
      e = await a.enregistrer({ id: e.id, type: 'identifiant', contenu: ident('TEST histo', `v${i}`) })
      await a.synchroniser()
    }
    const h = await a.historique(e.id)
    expect(h).toHaveLength(10)
    expect(h[0].contenu.valeurs.motDePasse).toBe('v13')
    expect([...d.histo.values()].filter((x) => x.element_id === e.id).length).toBeLessThanOrEqual(10)
  })

  it('changement de mot de passe maître propagé à l’autre appareil', async () => {
    const d = new DistantMemoire()
    const a = await appareil(d)
    await a.creer(MDP)
    await a.enregistrer({ type: 'note', contenu: { ...contenuVide(), titre: 'TEST' } })
    await a.synchroniser()
    const b = await appareil(d)
    await b.charger()
    await a.changerMotDePasse(MDP, 'TEST autre phrase de passe longue 9')
    await a.synchroniser()
    await b.charger()
    await expect(b.deverrouiller(MDP)).rejects.toThrow()
    await b.deverrouiller('TEST autre phrase de passe longue 9')
    expect(b.elements).toHaveLength(1)
  })

  it('un élément altéré sur le serveur est refusé (compté illisible)', async () => {
    const d = new DistantMemoire()
    const a = await appareil(d)
    await a.creer(MDP)
    const e = await a.enregistrer({ type: 'note', contenu: { ...contenuVide(), titre: 'TEST' } })
    await a.synchroniser()
    const r = d.elementsServeur.get(e.id)!
    const autre = await a.enregistrer({ type: 'note', contenu: { ...contenuVide(), titre: 'TEST 2' } })
    await a.synchroniser()
    // Le serveur recopie le chiffré d'un élément dans un autre.
    const r2 = d.elementsServeur.get(autre.id)!
    d.elementsServeur.set(autre.id, { ...r2, contenu: r.contenu, iv: r.iv, version: r2.version + 1, maj_serveur: '2027-01-01T00:00:00.000Z' })
    const b = await appareil(d)
    await b.charger()
    await b.deverrouiller(MDP)
    expect(b.elements).toHaveLength(1)
    expect(b.illisibles).toBe(1)
  })

  it('refuse un retour en arrière d’un élément imposé par le serveur', async () => {
    const d = new DistantMemoire()
    const a = await appareil(d)
    await a.creer(MDP)
    const e = await a.enregistrer({ type: 'identifiant', contenu: ident('TEST retour', 'ancien') })
    await a.synchroniser()
    const v1 = structuredClone(d.elementsServeur.get(e.id)!)
    const b = await appareil(d)
    await b.charger()
    await b.deverrouiller(MDP)
    await a.enregistrer({ id: e.id, type: 'identifiant', contenu: ident('TEST retour', 'nouveau') })
    await a.synchroniser()
    await b.synchroniser()
    expect(b.element(e.id)?.contenu.valeurs.motDePasse).toBe('nouveau')
    // Le serveur remet l'ancien chiffré, avec son ancienne version ou en annonçant une version plus grande.
    d.elementsServeur.set(e.id, { ...v1, maj_serveur: '2027-01-01T00:00:00.000Z' })
    await b.synchroniser()
    expect(b.element(e.id)?.contenu.valeurs.motDePasse).toBe('nouveau')
    d.elementsServeur.set(e.id, { ...v1, version: 9, maj_serveur: '2027-01-02T00:00:00.000Z' })
    const bilan = await b.synchroniser()
    expect(bilan?.rejetes).toBe(1)
    expect(b.element(e.id)?.contenu.valeurs.motDePasse).toBe('nouveau')
  })

  it('refuse une suppression ou une corbeille imposée par le serveur', async () => {
    const d = new DistantMemoire()
    const a = await appareil(d)
    await a.creer(MDP)
    const e = await a.enregistrer({ type: 'note', contenu: { ...contenuVide(), titre: 'TEST garder' } })
    await a.synchroniser()
    const r = d.elementsServeur.get(e.id)!
    d.elementsServeur.set(e.id, { ...r, supprime: true, version: r.version + 1, maj_serveur: '2027-01-01T00:00:00.000Z' })
    // Coffre verrouillé : la suppression est mise de côté, puis vérifiée à l'ouverture.
    a.verrouiller()
    await a.synchroniser()
    await a.deverrouiller(MDP)
    await a.synchroniser()
    expect(a.element(e.id)?.contenu.titre).toBe('TEST garder')
    expect(a.element(e.id)?.corbeille_le).toBeNull()
  })

  it('enveloppe rejouée ou détruite par le serveur : version valide proposée puis remise en place', async () => {
    const d = new DistantMemoire()
    const a = await appareil(d)
    await a.creer(MDP)
    await a.enregistrer({ type: 'note', contenu: { ...contenuVide(), titre: 'TEST' } })
    await a.synchroniser()
    const ancienne = structuredClone(d.coffre!)
    const NOUVEAU = 'TEST autre phrase de passe longue 9'
    await a.changerMotDePasse(MDP, NOUVEAU)
    await a.synchroniser()
    a.verrouiller()
    // Le serveur remet l'ancienne enveloppe (ancien mot de passe) en annonçant un compteur plus grand.
    d.coffre = { ...ancienne, compteur: 9 }
    await a.charger()
    await expect(a.deverrouiller(MDP)).rejects.toThrow()
    await expect(a.deverrouiller(NOUVEAU)).rejects.toBeInstanceOf(VersionAmbigue)
    await a.restaurerVersionValide(NOUVEAU)
    expect(a.elements).toHaveLength(1)
    await a.synchroniser()
    expect(d.coffre!.compteur).toBe(10)
    // Le serveur ne peut pas redescendre le compteur.
    expect(await d.majCoffre({ ...ancienne }, 10)).toBe('conflit')
  })

  it('changements concurrents de l’enveloppe : le premier arrivé gagne, l’autre appareil est averti', async () => {
    const d = new DistantMemoire()
    const a = await appareil(d)
    await a.creer(MDP)
    await a.synchroniser()
    const b = await appareil(d)
    await b.charger()
    await b.deverrouiller(MDP)
    const evenements: string[] = []
    a.surEvenement((e) => evenements.push(e))
    d.horsLigne = true
    await a.changerMotDePasse(MDP, 'TEST phrase de A tres longue 1')
    d.horsLigne = false
    await b.regenererKit(MDP)
    await b.synchroniser()
    await a.synchroniser()
    expect(evenements).toContain('coffre-conflit')
    expect(a.ligne?.cle_secours).toBe(d.coffre?.cle_secours)
    a.verrouiller()
    await a.deverrouiller(MDP) // le changement de A n'a pas été appliqué : ancien mot de passe
  })

  it('rotation complète propagée : l’autre appareil rouvre avec le même mot de passe', async () => {
    const d = new DistantMemoire()
    const a = await appareil(d)
    const kit = await a.creer(MDP)
    const e = await a.enregistrer({ type: 'identifiant', contenu: ident('TEST rotation', 'x') })
    await a.synchroniser()
    const b = await appareil(d)
    await b.charger()
    await b.deverrouiller(MDP)
    const idCle = d.coffre!.id_cle
    const nouveauKit = await a.rotation(MDP)
    await a.synchroniser()
    expect(d.coffre!.id_cle).not.toBe(idCle)
    expect(d.elementsServeur.get(e.id)!.id_cle).toBe(d.coffre!.id_cle)
    await b.synchroniser()
    expect(b.ouvert).toBe(false) // verrouillé : sa clé est périmée
    await b.charger()
    await b.deverrouiller(MDP)
    expect(b.element(e.id)?.contenu.titre).toBe('TEST rotation')
    await expect(b.recupererParSecours(kit, 'TEST phrase quelconque longue 3')).rejects.toThrow()
    expect(nouveauKit).toHaveLength(32)
  })

  it('une erreur sur un élément n’empêche pas d’envoyer les autres', async () => {
    class DistantCapricieux extends DistantMemoire {
      refuse = ''
      async inserer(l: Parameters<DistantMemoire['inserer']>[0]) {
        if (l.id === this.refuse) throw new Error('Erreur serveur (22P02)')
        return super.inserer(l)
      }
    }
    const d = new DistantCapricieux()
    const a = await appareil(d)
    await a.creer(MDP)
    d.horsLigne = true
    const x = await a.enregistrer({ type: 'note', contenu: { ...contenuVide(), titre: 'TEST x' } })
    await a.enregistrer({ type: 'note', contenu: { ...contenuVide(), titre: 'TEST y' } })
    await a.enregistrer({ type: 'note', contenu: { ...contenuVide(), titre: 'TEST z' } })
    d.refuse = x.id
    d.horsLigne = false
    const bilan = await a.synchroniser()
    expect(bilan?.erreurs).toBe(1)
    expect(d.elementsServeur.size).toBe(2)
  })

  it('restauration d’un export : nouveaux identifiants, pas de doublon', async () => {
    const d = new DistantMemoire()
    const a = await appareil(d)
    await a.creer(MDP)
    const e = await a.enregistrer({ type: 'note', contenu: { ...contenuVide(), titre: 'TEST purge' } })
    await a.synchroniser()
    const exporte = { id: e.id, type: e.type, contenu: e.contenu, archive: false, corbeille_le: null }
    await a.mettreALaCorbeille(e.id)
    await a.viderCorbeille()
    await a.synchroniser()
    expect(await a.restaurerExport([exporte])).toBe(1)
    expect(await a.restaurerExport([exporte])).toBe(0)
    await a.synchroniser()
    expect(a.elements).toHaveLength(1)
    expect(a.elements[0].id).not.toBe(e.id)
    expect(await a.enAttente()).toBe(0)
  })

  it('fiches liées : liens réciproques, retrait, et liens remis en correspondance à la restauration', async () => {
    const d = new DistantMemoire()
    const a = await appareil(d)
    await a.creer(MDP)
    const compte = await a.enregistrer({ type: 'identifiant', contenu: ident('TEST Banque', 'x') })
    const mail = await a.enregistrer({ type: 'identifiant', contenu: { ...ident('TEST Mail de secours', 'y'), liees: [compte.id] } })
    await a.synchroniserLiens(mail.id, [], [compte.id])
    expect(a.element(compte.id)!.contenu.liees).toEqual([mail.id])
    // Le second appareil reçoit les liens, chiffrés avec le reste du contenu.
    await a.synchroniser()
    const b = await appareil(d)
    await b.charger()
    await b.deverrouiller(MDP)
    expect(b.element(mail.id)!.contenu.liees).toEqual([compte.id])
    expect(b.element(compte.id)!.contenu.liees).toEqual([mail.id])
    // Retrait du lien d'un côté : retiré de l'autre aussi.
    await a.enregistrer({ id: mail.id, type: 'identifiant', contenu: { ...a.element(mail.id)!.contenu, liees: undefined } })
    await a.synchroniserLiens(mail.id, [compte.id], [])
    expect(a.element(compte.id)!.contenu.liees).toBeUndefined()
    // Restauration dans un coffre vide : nouveaux identifiants, liens remis en correspondance.
    await a.synchroniserLiens(mail.id, [], [compte.id])
    await a.enregistrer({ id: mail.id, type: 'identifiant', contenu: { ...a.element(mail.id)!.contenu, liees: [compte.id] } })
    const lot = a.elements.map((x) => ({ id: x.id, type: x.type, contenu: x.contenu, archive: false, corbeille_le: null }))
    const c = await appareil(null)
    await c.creer(MDP)
    expect(await c.restaurerExport(lot)).toBe(2)
    const [b2, m2] = ['TEST Banque', 'TEST Mail de secours'].map((t) => c.elements.find((x) => x.contenu.titre === t)!)
    expect(b2.id).not.toBe(compte.id)
    expect(b2.contenu.liees).toEqual([m2.id])
    expect(m2.contenu.liees).toEqual([b2.id])
    expect(await c.restaurerExport(lot)).toBe(0)
  })
})
