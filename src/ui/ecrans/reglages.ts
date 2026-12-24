// Réglages, import et export.

import { enregistrerEcran, type App } from '../app'
import { KDF_MINIMUM, type ParametresKdf } from '../../crypto/crypto'
import { MotDePasseIncorrect } from '../../crypto/cles_coffre'
import { sb } from '../../donnees/supabase'
import { StockageLocal } from '../../donnees/local'
import { chargerForce } from '../../outils/force'
import { ecrireReglages, lireReglages, appliquerTheme, type Reglages } from '../../outils/reglages'
import { CHAMPS_CIBLES, LIBELLES_CIBLES, compterTotpIcloud, depuisBitwarden, depuisCsv, detecter, type Correspondance, type ElementImporte } from '../../outils/importer'
import { exporterChiffre, exporterCsv, lireExportChiffre, nomFichier, telecharger } from '../../outils/exporter'
import { bouton, confirmer, demander, h, toast } from '../dom'
import { champSecret, jauge } from '../composants'
import { rechercherMiseAJour } from '../../sw_client'

function section(titre: string, ...enfants: (Node | null)[]): HTMLElement {
  return h('section', { class: 'groupe-reglages' }, h('h2', { text: titre }), ...enfants)
}

function choix<T extends string | number>(libelle: string, valeurs: [T, string][], courant: T, maj: (v: T) => void): HTMLElement {
  const sel = h(
    'select',
    {
      onchange: (e: Event) => {
        const v = (e.target as HTMLSelectElement).value
        maj((typeof courant === 'number' ? Number(v) : v) as T)
      },
    },
    ...valeurs.map(([v, l]) => h('option', { value: String(v), text: l, selected: v === courant })),
  )
  return h('label', { class: 'reglage' }, h('span', { text: libelle }), sel)
}

async function demanderMaitre(app: App, raison: string): Promise<string | null> {
  const m = await demander('Mot de passe maître', raison, { secret: true, libelle: 'Mot de passe maître' })
  if (m === null) return null
  if (!(await app.session!.verifierMotDePasse(m))) {
    toast('Mot de passe maître incorrect.', 'alerte')
    return null
  }
  return m
}

enregistrerEcran('reglages', (app: App) => {
  const s = app.session!
  const r = lireReglages()
  const maj = (p: Partial<Reglages>) => {
    Object.assign(r, p)
    ecrireReglages(r)
    appliquerTheme(r)
    toast('Réglage enregistré.')
  }
  const arriere = h('input', { type: 'checkbox', checked: r.verrouArrierePlan })
  arriere.addEventListener('change', () => maj({ verrouArrierePlan: arriere.checked }))

  const kdf = s.ligne!.kdf
  const corbeille = s.elements.filter((e) => e.corbeille_le).length

  return h(
    'div',
    { class: 'reglages' },
    app.titre('Réglages'),
    section(
      'Verrouillage',
      choix('Verrouiller après', [1, 2, 5, 10, 15, 30, 60].map((m) => [m, `${m} minute${m > 1 ? 's' : ''} d’inactivité`] as [number, string]), r.delaiVerrouMin, (v) => maj({ delaiVerrouMin: v })),
      h('label', { class: 'case' }, arriere, h('span', { text: 'Verrouiller dès que l’app passe en arrière-plan' })),
      choix('Vider le presse-papiers après', [15, 30, 45, 60, 90, 120].map((x) => [x, `${x} secondes`] as [number, string]), r.delaiPressePapiersS, (v) => maj({ delaiPressePapiersS: v })),
    ),
    section(
      'Apparence',
      choix('Thème', [['auto', 'Comme l’appareil'], ['clair', 'Clair'], ['sombre', 'Sombre']] as [Reglages['theme'], string][], r.theme, (v) => maj({ theme: v })),
    ),
    section(
      'Mot de passe maître et secours',
      bouton('Changer le mot de passe maître', () => changerMaitre(app), { class: 'secondaire large' }, 'cle'),
      bouton('Générer un nouveau kit de secours', async () => {
        if (!(await confirmer('Nouveau kit de secours', 'L’ancien kit deviendra inutilisable. Il faudra imprimer le nouveau.', 'Continuer'))) return
        const m = await demanderMaitre(app, 'Confirmez votre identité pour générer un nouveau kit.')
        if (!m) return
        const cle = await s.regenererKit(m)
        app.aller({ nom: 'kit', cle, apres: { nom: 'reglages' } })
      }, { class: 'secondaire large' }, 'imprimer'),
      bouton('Renouveler la clé du coffre (rotation complète)', async () => {
        if (!navigator.onLine && s.synchro) return toast('La rotation demande une connexion.', 'alerte')
        if (!(await confirmer(
          'Rotation complète',
          'À faire si vous pensez qu’un appareil ou une sauvegarde a pu être compromis. Une nouvelle clé chiffre de nouveau tous les éléments, l’historique est effacé, l’ancien kit de secours ne marche plus et les autres appareils devront être déverrouillés de nouveau. Le mot de passe maître ne change pas.',
          'Continuer',
          true,
        ))) return
        const m = await demanderMaitre(app, 'Confirmez votre identité pour renouveler la clé du coffre.')
        if (!m) return
        toast('Rotation en cours…')
        try {
          const cle = await s.rotation(m)
          app.aller({ nom: 'kit', cle, apres: { nom: 'reglages' } })
        } catch {
          toast('Rotation impossible pour le moment. Rien n’a été modifié ; réessayez en ligne.', 'alerte')
        }
      }, { class: 'secondaire large' }, 'sync'),
      h('details', { class: 'avance' },
        h('summary', { text: 'Paramètres de dérivation (avancé)' }),
        h('p', { class: 'note', text: `Actuels : Argon2id, ${kdf.memoireKio / 1024} Mio, ${kdf.iterations} itérations, parallélisme ${kdf.parallelisme}. Plus de mémoire ou d’itérations rend chaque essai plus coûteux pour un attaquant, mais ralentit aussi le déverrouillage sur téléphone.` }),
        bouton('Durcir les paramètres', () => durcir(app), { class: 'secondaire' }),
      ),
    ),
    section(
      'Données',
      bouton('Importer des mots de passe', () => app.aller({ nom: 'import' }), { class: 'secondaire large' }),
      bouton('Exporter', () => app.aller({ nom: 'export' }), { class: 'secondaire large' }),
      bouton(`Vider la corbeille (${corbeille})`, async () => {
        if (!corbeille) return toast('La corbeille est vide.')
        if (!(await confirmer('Vider la corbeille ?', `${corbeille} élément(s) seront supprimés définitivement, sur tous vos appareils. C’est irréversible.`, 'Continuer', true))) return
        const t = await demander('Confirmation', 'Pour confirmer, tapez SUPPRIMER.', { libelle: 'Tapez SUPPRIMER', ok: 'Supprimer définitivement', danger: true })
        if (t?.trim().toUpperCase() !== 'SUPPRIMER') return toast('Suppression annulée.')
        const n = await s.viderCorbeille()
        toast(`${n} élément(s) supprimé(s) définitivement.`)
        app.aller({ nom: 'reglages' })
      }, { class: 'danger-discret large' }, 'corbeille'),
    ),
    section(
      app.demo ? 'Mode démo' : 'Compte et appareil',
      app.demo
        ? h('div', {},
            h('p', { class: 'note', text: 'Vous êtes dans le coffre de démo, séparé du vrai coffre.' }),
            bouton('Quitter le mode démo', () => app.quitterDemo(), { class: 'secondaire large' }, 'sortir'),
            bouton('Réinitialiser la démo', async () => {
              if (!(await confirmer('Réinitialiser la démo ?', 'Le coffre de démo sera recréé à neuf.', 'Réinitialiser'))) return
              await app.fermerSession()
              await StockageLocal.supprimerBase('chiave-demo')
              await app.ouvrirDemo()
            }, { class: 'lien' }),
          )
        : h('div', {},
            bouton('Ouvrir le mode démo', () => app.ouvrirDemo(), { class: 'secondaire large' }, 'coffre'),
            bouton('Déconnecter cet appareil', async () => {
              if (!(await confirmer('Déconnecter cet appareil ?', 'La copie locale chiffrée sera effacée de cet appareil. Vos données restent sur le serveur. Les modifications non synchronisées seront perdues.', 'Déconnecter', true))) return
              const id = s.idCoffre
              await app.fermerSession()
              await StockageLocal.supprimerBase(`chiave-${id}`)
              await sb().auth.signOut({ scope: 'local' }).catch(() => undefined)
              localStorage.removeItem('chiave.compte')
              localStorage.removeItem('chiave.mfaEnCours')
              localStorage.removeItem('chiave.derniereUtilisation')
              app.aller({ nom: 'accueil' })
            }, { class: 'danger-discret large' }, 'sortir'),
          ),
    ),
    section(
      'Application',
      h('p', { class: 'note', text: `Version ${__VERSION__}` }),
      bouton('Rechercher une mise à jour', () => rechercherMiseAJour(true), { class: 'secondaire' }, 'rafraichir'),
    ),
  )
})

async function changerMaitre(app: App): Promise<void> {
  void chargerForce()
  const ancien = champSecret({ autocomplete: 'current-password', 'aria-label': 'Mot de passe maître actuel' })
  const n1 = champSecret({ autocomplete: 'new-password', 'aria-label': 'Nouveau mot de passe maître' })
  const n2 = champSecret({ autocomplete: 'new-password', 'aria-label': 'Confirmation' })
  const j = jauge(n1.input, true)
  const erreur = h('p', { class: 'erreur', role: 'alert' })
  const d = h('dialog', { class: 'boite' })
  const fermer = () => {
    d.close()
    d.remove()
  }
  d.addEventListener('cancel', fermer)
  const form = h(
    'form',
    {
      onsubmit: async (e: Event) => {
        e.preventDefault()
        erreur.textContent = ''
        if (!(await j.acceptable())) return void (erreur.textContent = 'Nouveau mot de passe pas assez robuste.')
        if (n1.input.value !== n2.input.value) return void (erreur.textContent = 'Les deux saisies ne correspondent pas.')
        try {
          erreur.textContent = 'Changement en cours…'
          await app.session!.changerMotDePasse(ancien.input.value, n1.input.value)
          fermer()
          toast('Mot de passe maître changé. Le kit de secours reste valable.')
        } catch (err) {
          erreur.textContent = err instanceof MotDePasseIncorrect ? 'Mot de passe maître actuel incorrect.' : 'Changement impossible.'
        }
      },
    },
    h('h2', { text: 'Changer le mot de passe maître' }),
    h('label', {}, h('span', { text: 'Mot de passe actuel' }), ancien.racine),
    h('label', {}, h('span', { text: 'Nouveau mot de passe' }), n1.racine),
    j.racine,
    h('label', {}, h('span', { text: 'Confirmez-le' }), n2.racine),
    erreur,
    h('div', { class: 'actions' }, bouton('Annuler', fermer, { class: 'secondaire' }), h('button', { type: 'submit', class: 'principal', text: 'Changer' })),
  )
  d.append(form)
  document.body.append(d)
  d.showModal()
  ancien.input.focus()
}

async function durcir(app: App): Promise<void> {
  const actuels = app.session!.ligne!.kdf
  const options: [string, ParametresKdf][] = [
    ['Standard : 64 Mio, 3 itérations', { ...KDF_MINIMUM }],
    ['Renforcé : 128 Mio, 3 itérations', { ...KDF_MINIMUM, memoireKio: 131072 }],
    ['Fort : 256 Mio, 4 itérations (lent sur téléphone)', { ...KDF_MINIMUM, memoireKio: 262144, iterations: 4 }],
  ]
  const sel = h('select', {}, ...options.map(([l, p], i) => h('option', { value: String(i), text: l, selected: p.memoireKio === actuels.memoireKio && p.iterations === actuels.iterations })))
  const ok = await new Promise<boolean>((res) => {
    const d = h('dialog', { class: 'boite' })
    const fin = (v: boolean) => {
      d.close()
      d.remove()
      res(v)
    }
    d.addEventListener('cancel', () => fin(false))
    d.append(
      h('h2', { text: 'Paramètres de dérivation' }),
      h('p', { class: 'note', text: 'Testez d’abord le déverrouillage sur votre appareil le plus lent.' }),
      h('label', {}, h('span', { text: 'Niveau' }), sel),
      h('div', { class: 'actions' }, bouton('Annuler', () => fin(false), { class: 'secondaire' }), bouton('Appliquer', () => fin(true), { class: 'principal' })),
    )
    document.body.append(d)
    d.showModal()
  })
  if (!ok) return
  const choisi = options[Number(sel.value)][1]
  const m = await demanderMaitre(app, 'Le mot de passe maître est nécessaire pour réenvelopper la clé du coffre.')
  if (!m) return
  const t0 = performance.now()
  await app.session!.durcir(m, choisi)
  toast(`Paramètres appliqués. Un déverrouillage prend environ ${Math.round((performance.now() - t0) / 100) / 10} s sur cet appareil.`)
  app.aller({ nom: 'reglages' })
}

// Import -----------------------------------------------------------------------------------

enregistrerEcran('import', (app: App) => {
  const s = app.session!
  const fichier = h('input', { type: 'file', accept: '.csv,.json,text/csv,application/json', 'aria-label': 'Fichier à importer' })
  const zone = h('div', { class: 'zone-import' })

  const terminer = async (els: ElementImporte[], extra = '') => {
    zone.replaceChildren(h('p', { class: 'attente', text: `Chiffrement de ${els.length} éléments…` }))
    const n = await s.enregistrerLot(els)
    fichier.value = ''
    zone.replaceChildren(
      h('p', { class: 'ok', text: `${n} élément(s) importé(s).${extra}` }),
      h(
        'div',
        { class: 'avertissement' },
        h('p', { text: 'Important : supprimez maintenant le fichier d’export de votre ordinateur, puis videz la corbeille de l’ordinateur. Il contient vos mots de passe en clair.' }),
      ),
      bouton('Voir le coffre', () => app.aller({ nom: 'liste' }), { class: 'principal' }),
    )
  }

  fichier.addEventListener('change', async () => {
    const f = fichier.files?.[0]
    if (!f) return
    if (f.size > 20 * 1024 * 1024) return void zone.replaceChildren(h('p', { class: 'erreur', text: 'Fichier trop volumineux.' }))
    const texte = await f.text()
    let d: ReturnType<typeof detecter>
    try {
      d = detecter(texte)
    } catch {
      return void zone.replaceChildren(h('p', { class: 'erreur', text: 'Fichier non reconnu : choisissez un export CSV ou JSON.' }))
    }
    if (d.format === 'bitwarden') {
      let r: ReturnType<typeof depuisBitwarden>
      try {
        r = depuisBitwarden(texte)
      } catch {
        return void zone.replaceChildren(h('p', { class: 'erreur', text: 'Export Bitwarden illisible ou chiffré : exportez-le au format JSON non chiffré.' }))
      }
      return void zone.replaceChildren(
        h('p', { text: `Export Bitwarden : ${r.elements.length} élément(s).` }),
        bouton('Importer', () => terminer(r.elements, r.totpIgnores ? ` ${r.totpIgnores} code(s) TOTP non importé(s) : ils restent dans votre app d’authentification.` : ''), { class: 'principal' }),
      )
    }
    if (d.format === 'chiave') {
      if (!(await demanderMaitre(app, 'Confirmez votre identité avant de restaurer un export dans ce coffre.'))) return
      const m = await demander('Export Chiave', 'Saisissez le mot de passe de cet export.', { secret: true, libelle: 'Mot de passe d’export' })
      if (m === null) return
      try {
        zone.replaceChildren(h('p', { class: 'attente', text: 'Déchiffrement…' }))
        const lus = await lireExportChiffre(texte, m)
        const n = await s.restaurerExport(lus)
        fichier.value = ''
        zone.replaceChildren(h('p', { class: 'ok', text: `Restauration terminée : ${n} élément(s) ajouté(s) ou mis à jour, ${lus.length - n} déjà identique(s).` }))
      } catch (e) {
        const incorrect = /incorrect/i.test((e as Error).message)
        zone.replaceChildren(h('p', { class: 'erreur', text: incorrect ? 'Mot de passe d’export incorrect ou fichier modifié.' : 'Export Chiave illisible ou modifié.' }))
      }
      return
    }
    // CSV : correspondance des colonnes, modifiable
    const m: Correspondance = { ...d.correspondance }
    const apercu = h('p', { class: 'note' })
    const majApercu = () => {
      const els = depuisCsv(d.lignes.slice(0, 1), m)
      apercu.textContent = els[0] ? `Aperçu de la 1re ligne : « ${els[0].contenu.titre} », utilisateur « ${els[0].contenu.valeurs.utilisateur || '—'} »` : ''
    }
    const selecteurs = CHAMPS_CIBLES.map((cible) =>
      h(
        'label',
        { class: 'reglage' },
        h('span', { text: LIBELLES_CIBLES[cible] }),
        h(
          'select',
          {
            onchange: (e: Event) => {
              const v = (e.target as HTMLSelectElement).value
              if (v === '') delete m[cible]
              else m[cible] = Number(v)
              majApercu()
            },
          },
          h('option', { value: '', text: '(aucune colonne)' }),
          ...d.entetes.map((en, i) => h('option', { value: String(i), text: en || `Colonne ${i + 1}`, selected: m[cible] === i })),
        ),
      ),
    )
    majApercu()
    const totp = d.format === 'icloud' ? compterTotpIcloud(d.entetes, d.lignes) : 0
    const nomFormat = { chrome: 'Chrome / Gestionnaire de mots de passe Google', icloud: 'iCloud Trousseau', generique: 'CSV générique' }[d.format as 'chrome' | 'icloud' | 'generique']
    zone.replaceChildren(
      h('p', { text: `Format reconnu : ${nomFormat}. ${d.lignes.length} ligne(s).` }),
      h('details', { open: d.format === 'generique' }, h('summary', { text: 'Correspondance des colonnes' }), ...selecteurs),
      apercu,
      bouton('Importer', () => {
        if (m.motDePasse === undefined && m.utilisateur === undefined) return toast('Choisissez au moins la colonne du mot de passe ou de l’utilisateur.', 'alerte')
        void terminer(depuisCsv(d.lignes, m), totp ? ` ${totp} code(s) TOTP non importé(s) : ils restent dans votre app d’authentification.` : '')
      }, { class: 'principal' }),
    )
  })

  return h(
    'section',
    {},
    app.titre('Importer', { nom: 'reglages' }),
    h('p', { text: 'Formats acceptés : CSV de Chrome ou du Gestionnaire de mots de passe Google, CSV d’iCloud Trousseau, JSON non chiffré de Bitwarden, CSV générique, export chiffré Chiave.' }),
    h(
      'details',
      { class: 'aide' },
      h('summary', { text: 'Comment exporter depuis Chrome ?' }),
      h('ol', {},
        h('li', { text: 'Dans Chrome, ouvrez le menu ⋮ puis « Mots de passe et saisie automatique », « Gestionnaire de mots de passe Google ».' }),
        h('li', { text: 'Paramètres, « Exporter les mots de passe », puis « Télécharger le fichier ».' }),
        h('li', { text: 'Choisissez ce fichier ci-dessous. Il est lu sur cet appareil, rien n’est envoyé en clair.' }),
      ),
    ),
    h('label', { class: 'fichier' }, h('span', { text: 'Fichier' }), fichier),
    zone,
  )
})

// Export -----------------------------------------------------------------------------------

enregistrerEcran('export', (app: App) => {
  const s = app.session!
  const mdp1 = champSecret({ autocomplete: 'new-password', 'aria-label': 'Mot de passe d’export' })
  const mdp2 = champSecret({ autocomplete: 'new-password', 'aria-label': 'Confirmation' })
  const jx = jauge(mdp1.input)
  const erreur = h('p', { class: 'erreur', role: 'alert' })
  const chiffre = h(
    'form',
    {
      onsubmit: async (e: Event) => {
        e.preventDefault()
        erreur.textContent = ''
        if (mdp1.input.value.length < 12) return void (erreur.textContent = 'Mot de passe d’export : 12 caractères minimum.')
        if (!(await jx.acceptable())) return void (erreur.textContent = 'Mot de passe d’export trop faible : il protège tout le coffre si le fichier circule.')
        if (mdp1.input.value !== mdp2.input.value) return void (erreur.textContent = 'Les deux saisies ne correspondent pas.')
        if (!(await demanderMaitre(app, 'Confirmez votre identité pour exporter le coffre.'))) return
        erreur.textContent = 'Chiffrement…'
        const f = await exporterChiffre(s.elements, mdp1.input.value)
        mdp1.input.value = mdp2.input.value = ''
        telecharger(nomFichier('chiave_sauvegarde', 'json'), JSON.stringify(f), 'application/json')
        erreur.textContent = ''
        toast('Export chiffré téléchargé.')
      },
    },
    h('h2', { text: 'Export chiffré (recommandé)' }),
    h('p', { class: 'note', text: 'Fichier JSON protégé par un mot de passe d’export, pour sauvegarder ou restaurer votre coffre (Réglages, Importer).' }),
    h('label', {}, h('span', { text: 'Mot de passe d’export' }), mdp1.racine),
    jx.racine,
    h('label', {}, h('span', { text: 'Confirmez-le' }), mdp2.racine),
    erreur,
    h('button', { type: 'submit', class: 'principal', text: 'Télécharger l’export chiffré' }),
  )
  const clair = h(
    'div',
    { class: 'export-clair' },
    h('h2', { text: 'Export en clair (CSV)' }),
    h('div', { class: 'avertissement' }, h('p', { text: 'Ce fichier contiendra tous vos mots de passe lisibles par n’importe qui. N’utilisez cette option que pour passer à un autre gestionnaire, puis supprimez le fichier et videz la corbeille de l’ordinateur. Ne l’ouvrez pas dans un tableur.' })),
    bouton('Exporter en clair…', async () => {
      if (!(await confirmer('Export en clair', 'Vos mots de passe seront écrits en clair dans un fichier. Continuer ?', 'Continuer', true))) return
      if (!(await demanderMaitre(app, 'Saisissez votre mot de passe maître pour autoriser l’export en clair.'))) return
      if (!(await confirmer('Dernière confirmation', 'Le fichier CSV en clair va être téléchargé. Pensez à le supprimer après usage.', 'Télécharger le CSV', true))) return
      telecharger(nomFichier('chiave_export_clair', 'csv'), exporterCsv(s.elements.filter((e) => !e.corbeille_le)), 'text/csv')
    }, { class: 'danger-discret' }),
  )
  return h('section', {}, app.titre('Exporter', { nom: 'reglages' }), chiffre, clair)
})
