// Cœur de l'interface : état global, navigation entre écrans, verrouillage, synchronisation.

import { Session } from '../coffre'
import { StockageLocal } from '../donnees/local'
import { DistantSupabase, sb, supabaseConfigure } from '../donnees/supabase'
import { effacerMaintenant, initialiserPressePapiers } from '../outils/presse_papiers'
import { appliquerTheme } from '../outils/reglages'
import { VerrouAuto } from '../outils/verrou'
import { bouton, boutonIcone, fermerBoites, h, icone, toast, vider } from './dom'

export type Ecran =
  | { nom: 'accueil' }
  | { nom: 'connexion' }
  | { nom: 'mfa'; inscription: boolean }
  | { nom: 'creation' }
  | { nom: 'kit'; cle: Uint8Array; apres: Ecran }
  | { nom: 'deverrouillage' }
  | { nom: 'secours' }
  | { nom: 'liste' }
  | { nom: 'fiche'; id: string }
  | { nom: 'edition'; id?: string; type?: string; lieA?: string }
  | { nom: 'generateur' }
  | { nom: 'sante' }
  | { nom: 'reglages' }
  | { nom: 'import' }
  | { nom: 'export' }

type Rendu = (app: App, ecran: never) => Node | Promise<Node>

export const ECRANS: Partial<Record<Ecran['nom'], Rendu>> = {}

export function enregistrerEcran<N extends Ecran['nom']>(nom: N, f: (app: App, e: Extract<Ecran, { nom: N }>) => Node | Promise<Node>): void {
  ECRANS[nom] = f as Rendu
}

const ONGLETS: { nom: Ecran['nom']; libelle: string; icone: string }[] = [
  { nom: 'liste', libelle: 'Coffre', icone: 'coffre' },
  { nom: 'generateur', libelle: 'Générateur', icone: 'des' },
  { nom: 'sante', libelle: 'Santé', icone: 'coeur' },
  { nom: 'reglages', libelle: 'Réglages', icone: 'reglages' },
]

const DUREE_SESSION_MS = 30 * 24 * 3600 * 1000

export class App {
  session: Session | null = null
  demo = false
  ecran: Ecran = { nom: 'accueil' }
  private racine: HTMLElement
  private verrou = new VerrouAuto(() => this.verrouiller('auto'))
  private synchroPeriodique: number | null = null
  private etatSynchro: HTMLElement | null = null
  /** Filtres de la liste, conservés pendant la session. */
  filtres = { texte: '', vue: 'tous' as string, dossier: '', etiquette: '' }

  constructor(racine: HTMLElement) {
    this.racine = racine
    initialiserPressePapiers((m) => toast(m, 'alerte'))
    addEventListener('online', () => void this.synchroniser())
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => appliquerTheme())
  }

  // Démarrage --------------------------------------------------------------------------------

  async demarrer(): Promise<void> {
    appliquerTheme()
    if (supabaseConfigure()) {
      const compte = await this.compteConnecte()
      if (compte === 'mfa') return this.aller({ nom: 'mfa', inscription: false })
      if (compte) return this.ouvrirCoffreReel(compte)
    }
    this.aller({ nom: 'accueil' })
  }

  /** Identifiant du compte si la session est valide (MFA faite), 'mfa' s'il manque la MFA. */
  async compteConnecte(): Promise<string | 'mfa' | null> {
    const derniere = Number(localStorage.getItem('chiave.derniereUtilisation') ?? 0)
    if (derniere && Date.now() - derniere > DUREE_SESSION_MS) {
      await sb().auth.signOut({ scope: 'local' }).catch(() => undefined)
      localStorage.removeItem('chiave.derniereUtilisation')
      return null
    }
    const memorise = localStorage.getItem('chiave.compte')
    try {
      const { data } = await sb().auth.getSession()
      const s = data.session
      if (!s) {
        // Hors ligne avec une session expirée : la copie locale reste utilisable (elle est chiffrée).
        return !navigator.onLine && memorise ? memorise : null
      }
      const aal = await sb().auth.mfa.getAuthenticatorAssuranceLevel()
      if (aal.data?.currentLevel !== 'aal2') return 'mfa'
      return s.user.id
    } catch {
      return memorise && !navigator.onLine ? memorise : null
    }
  }

  async ouvrirCoffreReel(userId: string): Promise<void> {
    localStorage.setItem('chiave.compte', userId)
    localStorage.setItem('chiave.derniereUtilisation', String(Date.now()))
    await this.fermerSession()
    this.demo = false
    const local = await StockageLocal.ouvrir(`chiave-${userId}`)
    this.session = new Session(local, new DistantSupabase(userId), userId)
    this.brancherSession()
    const ligne = await this.session.charger()
    this.aller(ligne ? { nom: 'deverrouillage' } : { nom: 'creation' })
  }

  async ouvrirDemo(): Promise<void> {
    await this.fermerSession()
    this.demo = true
    const local = await StockageLocal.ouvrir('chiave-demo')
    this.session = new Session(local, null, 'demo')
    this.brancherSession()
    const ligne = await this.session.charger()
    this.aller(ligne ? { nom: 'deverrouillage' } : { nom: 'creation' })
  }

  async quitterDemo(): Promise<void> {
    await this.fermerSession()
    this.demo = false
    await this.demarrer()
  }

  private brancherSession() {
    this.session?.ecouter(() => this.majEtatSynchro())
    this.session?.surEvenement((e) => {
      if (e === 'coffre-conflit') {
        toast('Le coffre a été modifié sur un autre appareil : votre dernier changement de mot de passe maître ou de kit n’a pas été appliqué. Refaites-le si besoin.', 'alerte', 9000)
      } else if (e === 'cle-changee') {
        this.verrouiller('silencieux')
        vider(this.racine)
        void this.aller({ nom: 'deverrouillage' })
        toast('La clé du coffre a été renouvelée sur un autre appareil : déverrouillez de nouveau.', 'alerte', 9000)
      } else if (e === 'coffre-restaure') {
        toast('La version du coffre reçue du serveur était invalide : la dernière version valide a été remise en place.', 'alerte', 9000)
      }
    })
  }

  /** Verrouillage automatique sans passer par la liste (écran du kit juste après la création). */
  demarrerVerrou(): void {
    this.verrou.demarrer()
  }

  /** Mémorise qu'un kit affiché n'a pas encore été confirmé (verrouillage pendant l'affichage). */
  marquerKit(enCours: boolean): void {
    const cle = `chiave.kitNonConfirme.${this.session?.idCoffre ?? ''}`
    if (enCours) localStorage.setItem(cle, '1')
    else localStorage.removeItem(cle)
  }

  async fermerSession(): Promise<void> {
    this.verrouiller('silencieux')
    this.session?.local.fermer()
    this.session = null
  }

  // Verrouillage ------------------------------------------------------------------------------

  apresDeverrouillage(): void {
    this.verrou.demarrer()
    if (!this.demo) localStorage.setItem('chiave.derniereUtilisation', String(Date.now()))
    if (this.synchroPeriodique === null && this.session?.synchro) {
      this.synchroPeriodique = window.setInterval(() => void this.synchroniser(), 60000)
    }
    this.filtres = { texte: '', vue: 'tous', dossier: '', etiquette: '' }
    this.aller({ nom: 'liste' })
    if (localStorage.getItem(`chiave.kitNonConfirme.${this.session?.idCoffre ?? ''}`)) {
      toast('Votre dernier kit de secours n’a pas été confirmé : Réglages, « Générer un nouveau kit de secours ».', 'alerte', 9000)
    }
  }

  verrouiller(raison: 'manuel' | 'auto' | 'silencieux' = 'manuel'): void {
    this.verrou.arreter()
    if (this.synchroPeriodique !== null) clearInterval(this.synchroPeriodique)
    this.synchroPeriodique = null
    effacerMaintenant()
    fermerBoites()
    const etaitOuvert = this.session?.ouvert
    this.session?.verrouiller()
    this.filtres = { texte: '', vue: 'tous', dossier: '', etiquette: '' }
    if (raison === 'silencieux' || !this.session) return
    if (etaitOuvert || this.ecran.nom !== 'deverrouillage') {
      vider(this.racine) // retire tout contenu déchiffré du DOM avant de redessiner
      this.aller({ nom: 'deverrouillage' })
      if (raison === 'auto' && document.visibilityState === 'visible') toast('Coffre verrouillé automatiquement.')
    }
  }

  // Synchronisation ---------------------------------------------------------------------------

  async synchroniser(): Promise<void> {
    if (!this.session?.synchro) return
    try {
      const b = await this.session.synchroniser()
      if (b?.conflits) toast(`${b.conflits} conflit(s) résolu(s) : l'autre version est dans l'historique.`)
      if (b?.rejetes) toast(`${b.rejetes} modification(s) reçue(s) du serveur refusée(s) : données invalides ou anciennes.`, 'alerte', 9000)
    } catch {
      /* état affiché par l'indicateur */
    }
    this.majEtatSynchro()
  }

  private async majEtatSynchro() {
    const el = this.etatSynchro
    if (!el || !this.session) return
    if (!this.session.synchro) {
      vider(el)
      el.append(h('span', { class: 'pastille demo', text: 'Démo' }))
      return
    }
    const attente = await this.session.enAttente()
    vider(el)
    if (!navigator.onLine) el.append(icone('horsLigne', 16), h('span', { text: attente ? `Hors ligne · ${attente} en attente` : 'Hors ligne' }))
    else if (attente) el.append(icone('sync', 16), h('span', { text: `${attente} en attente` }))
    else el.append(icone('ok', 16), h('span', { text: 'Synchronisé' }))
  }

  // Navigation --------------------------------------------------------------------------------

  async aller(e: Ecran): Promise<void> {
    const ouvert = !!this.session?.ouvert
    const protege = !['accueil', 'connexion', 'mfa', 'creation', 'deverrouillage', 'secours', 'kit'].includes(e.nom)
    if (protege && !ouvert) e = this.session ? { nom: 'deverrouillage' } : { nom: 'accueil' }
    this.ecran = e
    const rendu = ECRANS[e.nom]
    if (!rendu) return
    const contenu = await rendu(this, e as never)
    if (this.ecran !== e) return // un autre écran a été demandé entre-temps
    vider(this.racine)
    this.etatSynchro = null
    if (ouvert && protege) this.racine.append(this.coquille(contenu, e.nom))
    else this.racine.append(h('main', { class: 'seul' }, contenu))
    window.scrollTo(0, 0)
    ;(this.racine.querySelector('[data-autofocus]') as HTMLElement | null)?.focus()
  }

  private coquille(contenu: Node, actif: Ecran['nom']): Node {
    this.etatSynchro = h('div', { class: 'etat-synchro', 'aria-live': 'polite' })
    void this.majEtatSynchro()
    const ongletActif = ['fiche', 'edition', 'import', 'export'].includes(actif) ? (actif === 'fiche' || actif === 'edition' ? 'liste' : 'reglages') : actif
    return h(
      'div',
      { class: 'coquille' },
      h(
        'header',
        { class: 'entete' },
        h('div', { class: 'marque' }, h('span', { class: 'disque', 'aria-hidden': 'true' }), h('span', { text: 'Chiave' })),
        this.etatSynchro,
        bouton('Verrouiller', () => this.verrouiller('manuel'), { class: 'verrouiller', 'aria-label': 'Verrouiller le coffre' }, 'cadenas'),
      ),
      h('main', { class: 'contenu' }, contenu),
      h(
        'nav',
        { class: 'onglets', 'aria-label': 'Navigation principale' },
        ...ONGLETS.map((o) =>
          h(
            'button',
            {
              type: 'button',
              class: o.nom === ongletActif ? 'actif' : '',
              'aria-current': o.nom === ongletActif ? 'page' : undefined,
              onclick: () => this.aller({ nom: o.nom } as Ecran),
            },
            icone(o.icone, 22),
            h('span', { text: o.libelle }),
          ),
        ),
      ),
    )
  }

  /** En-tête d'un sous-écran avec bouton retour. */
  titre(texte: string, retour?: Ecran, ...actions: (Node | null)[]): HTMLElement {
    return h(
      'div',
      { class: 'titre-ecran' },
      retour ? boutonIcone('retour', 'Retour', () => this.aller(retour)) : null,
      texte ? h('h1', { text: texte }) : h('span', { class: 'espace' }),
      h('div', { class: 'actions-titre' }, ...actions),
    )
  }
}
