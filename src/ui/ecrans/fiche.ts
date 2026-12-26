// Fiche d'un élément (consultation) et formulaire de création / modification.

import { enregistrerEcran, type App } from '../app'
import { CHAMPS, LIBELLES_TYPES, TYPES, contenuVide, motDePasseDe, type ChampPerso, type Contenu, type TypeElement } from '../../donnees/types'
import { evaluer } from '../../outils/force'
import { estAncien, reutilises } from '../../outils/sante'
import { bouton, boutonIcone, confirmer, dateCourte, dateHeure, h, icone, ouvrirUrl, toast } from '../dom'
import { champSecret, jauge } from '../composants'
import { avatar, copierAvecMessage } from './liste'
import { panneauGenerateur } from './generateur'

function valeurMasquee(valeur: string, libelle: string): HTMLElement {
  const texte = h('span', { class: 'valeur secret', text: '••••••••••' })
  let visible = false
  const bascule = boutonIcone('oeil', `Afficher ${libelle}`, () => {
    visible = !visible
    texte.textContent = visible ? valeur : '••••••••••'
    texte.classList.toggle('visible', visible)
    bascule.replaceChildren(icone(visible ? 'oeilBarre' : 'oeil', 20))
    bascule.setAttribute('aria-label', `${visible ? 'Masquer' : 'Afficher'} ${libelle}`)
  })
  return h('div', { class: 'valeur-ligne' }, texte, bascule, boutonIcone('copier', `Copier ${libelle}`, () => copierAvecMessage(valeur, libelle)))
}

function valeurClaire(valeur: string, libelle: string, multiligne = false): HTMLElement {
  return h(
    'div',
    { class: 'valeur-ligne' },
    h(multiligne ? 'pre' : 'span', { class: 'valeur', text: valeur }),
    boutonIcone('copier', `Copier ${libelle}`, () => copierAvecMessage(valeur, libelle)),
  )
}

function champ(libelle: string, contenu: Node): HTMLElement {
  return h('div', { class: 'champ' }, h('span', { class: 'champ-libelle', text: libelle }), contenu)
}

/** Les fiches liées encore présentes (hors corbeille), triées par titre. */
function fichesLiees(app: App, ids: string[] | undefined) {
  const s = app.session!
  return (ids ?? [])
    .map((i) => s.element(i))
    .filter((x): x is NonNullable<typeof x> => !!x && !x.corbeille_le)
    .sort((a, b) => a.contenu.titre.localeCompare(b.contenu.titre, 'fr'))
}

/** Raccourcis de champs personnalisés courants. */
const RACCOURCIS: { libelle: string; nom: string; masque: boolean; email?: boolean; surNom?: boolean; aide: string }[] = [
  { libelle: 'Question secrète', nom: 'Question secrète : ', masque: true, surNom: true, aide: 'Réponse' },
  { libelle: 'E-mail de récupération', nom: 'E-mail de récupération', masque: false, email: true, aide: 'adresse@exemple.fr' },
  { libelle: 'Numéro client', nom: 'Numéro client', masque: false, aide: 'Numéro' },
]

// Consultation ---------------------------------------------------------------------------

enregistrerEcran('fiche', async (app: App, e) => {
  const s = app.session!
  const el = s.element(e.id)
  if (!el) return app.titre('Élément introuvable', { nom: 'liste' })
  const c = el.contenu
  const corps = h('div', { class: 'fiche' })
  const mdp = motDePasseDe(el)

  // Alertes
  const alertes = h('div', { class: 'alertes' })
  if (mdp) {
    const f = await evaluer(mdp, [c.titre, c.valeurs.utilisateur ?? ''])
    if (f.score < 3) alertes.append(h('p', { class: 'alerte' }, icone('alerte', 18), 'Mot de passe faible.'))
    const re = reutilises(s.elements)
    if (re.has(el.id)) {
      const n = s.elements.filter((x) => !x.corbeille_le && motDePasseDe(x) === mdp).length - 1
      alertes.append(h('p', { class: 'alerte' }, icone('alerte', 18), `Mot de passe réutilisé dans ${n} autre${n > 1 ? 's' : ''} élément${n > 1 ? 's' : ''}.`))
    }
    if (estAncien(el)) alertes.append(h('p', { class: 'alerte' }, icone('alerte', 18), 'Mot de passe inchangé depuis plus d’un an.'))
  }
  if (el.corbeille_le) alertes.append(h('p', { class: 'info' }, icone('corbeille', 18), `Dans la corbeille depuis le ${dateCourte(el.corbeille_le)}.`))
  else if (el.archive) alertes.append(h('p', { class: 'info' }, icone('archive', 18), 'Élément archivé.'))

  for (const d of CHAMPS[el.type]) {
    const v = c.valeurs[d.cle]
    if (!v) continue
    corps.append(champ(d.libelle, d.sorte === 'secret' ? valeurMasquee(v, d.libelle) : valeurClaire(v, d.libelle, d.sorte === 'multiligne')))
  }
  for (const u of c.urls) {
    corps.append(
      champ(
        'Site',
        h(
          'div',
          { class: 'valeur-ligne' },
          h('span', { class: 'valeur', text: u }),
          boutonIcone('ouvrir', 'Ouvrir le site', () => ouvrirUrl(u)),
          boutonIcone('copier', 'Copier l’URL', () => copierAvecMessage(u, 'URL')),
        ),
      ),
    )
  }
  for (const p of c.perso) corps.append(champ(p.nom || 'Champ', p.masque ? valeurMasquee(p.valeur, p.nom) : valeurClaire(p.valeur, p.nom)))
  if (c.notes) corps.append(champ('Notes', valeurClaire(c.notes, 'Notes', true)))
  const liees = fichesLiees(app, c.liees)
  if (!el.corbeille_le || liees.length) {
    corps.append(
      champ(
        'Fiches liées',
        h(
          'div',
          { class: 'liees' },
          ...liees.map((x) =>
            h('button', { type: 'button', class: 'fiche-liee', onclick: () => app.aller({ nom: 'fiche', id: x.id }) }, avatar(x), h('span', { text: x.contenu.titre || 'Sans titre' }), h('span', { class: 'note', text: LIBELLES_TYPES[x.type] })),
          ),
          el.corbeille_le ? null : bouton('Créer une fiche liée', () => app.aller({ nom: 'edition', lieA: el.id }), { class: 'lien' }, 'plus'),
        ),
      ),
    )
  }
  const meta = h('dl', { class: 'meta' })
  meta.replaceChildren(
    ...([
      c.dossier && ['Dossier', c.dossier],
      c.etiquettes.length && ['Étiquettes', c.etiquettes.join(', ')],
      mdp && c.mdpChangeLe && ['Mot de passe changé le', dateCourte(c.mdpChangeLe)],
      ['Créé le', dateHeure(el.cree_le)],
      ['Modifié le', dateHeure(el.modifie_le)],
    ].filter(Boolean) as [string, string][]).flatMap(([t, d]) => [h('dt', { text: t }), h('dd', { text: d })]),
  )

  // Historique
  const histo = h('details', { class: 'historique' }, h('summary', { text: 'Historique des versions' }))
  histo.addEventListener(
    'toggle',
    async () => {
      if (!histo.open || histo.dataset.charge) return
      histo.dataset.charge = '1'
      const versions = await s.historique(el.id)
      if (!versions.length) return histo.append(h('p', { class: 'note', text: 'Aucune version précédente.' }))
      const ul = h('ul', { class: 'versions' })
      for (const v of versions) {
        const ancienMdp = motDePasseDe({ type: el.type, contenu: v.contenu })
        ul.append(
          h(
            'li',
            {},
            h('span', { class: 'version-date', text: dateHeure(v.date) }),
            h('span', { class: 'version-titre', text: v.contenu.titre }),
            ancienMdp && ancienMdp !== mdp ? valeurMasquee(ancienMdp, 'ancien mot de passe') : null,
          ),
        )
      }
      histo.append(ul)
    },
  )

  const actions = h(
    'div',
    { class: 'actions-fiche' },
    el.corbeille_le
      ? bouton('Restaurer', async () => {
          await s.restaurer(el.id)
          toast('Élément restauré.')
          app.aller({ nom: 'fiche', id: el.id })
        }, { class: 'secondaire' }, 'restaurer')
      : [
          bouton(el.archive ? 'Désarchiver' : 'Archiver', async () => {
            await s.archiver(el.id, !el.archive)
            toast(el.archive ? 'Élément archivé.' : 'Élément désarchivé.')
            app.aller({ nom: 'fiche', id: el.id })
          }, { class: 'secondaire' }, 'archive'),
          bouton('Mettre à la corbeille', async () => {
            if (!(await confirmer('Mettre à la corbeille ?', `« ${c.titre} » ira dans la corbeille. Vous pourrez le restaurer.`, 'Mettre à la corbeille'))) return
            await s.mettreALaCorbeille(el.id)
            toast('Élément mis à la corbeille.')
            app.aller({ nom: 'liste' })
          }, { class: 'secondaire' }, 'corbeille'),
        ].reduce((acc, b) => (acc.append(b), acc), document.createDocumentFragment()),
  )

  return h(
    'section',
    {},
    app.titre(
      '',
      { nom: 'liste' },
      boutonIcone('etoile', c.favori ? 'Retirer des favoris' : 'Ajouter aux favoris', async () => {
        await s.enregistrer({ id: el.id, type: el.type, contenu: { ...c, favori: !c.favori } }, false)
        app.aller({ nom: 'fiche', id: el.id })
      }, { class: 'icone-seule' + (c.favori ? ' actif' : ''), 'aria-pressed': c.favori ? 'true' : 'false' }),
      el.corbeille_le ? null : bouton('Modifier', () => app.aller({ nom: 'edition', id: el.id }), { class: 'principal' }, 'crayon'),
    ),
    h('div', { class: 'fiche-entete' }, avatar(el), h('div', {}, h('h1', { text: c.titre || 'Sans titre' }), h('p', { class: 'note', text: LIBELLES_TYPES[el.type] }))),
    alertes,
    corps,
    meta,
    histo,
    actions,
  )
})

// Création / modification ------------------------------------------------------------------

enregistrerEcran('edition', (app: App, e) => {
  const s = app.session!
  const existant = e.id ? s.element(e.id) : undefined
  let type: TypeElement = existant?.type ?? ((TYPES as readonly string[]).includes(e.type ?? '') ? (e.type as TypeElement) : 'identifiant')
  const c: Contenu = existant ? structuredClone(existant.contenu) : contenuVide()
  const parent = !existant && e.lieA ? s.element(e.lieA) : undefined
  if (parent) {
    c.liees = [parent.id]
    c.dossier = parent.contenu.dossier
  }
  const lieesAvant = existant?.contenu.liees ?? []
  let lieesEdit = new Set(c.liees ?? [])
  const retour = existant ? ({ nom: 'fiche', id: existant.id } as const) : parent ? ({ nom: 'fiche', id: parent.id } as const) : ({ nom: 'liste' } as const)

  const form = h('form', { class: 'edition', novalidate: true })
  const titre = h('input', { type: 'text', value: c.titre, required: true, autocomplete: 'off', 'aria-label': 'Titre', autofocus: !existant })
  const entrees = new Map<string, HTMLInputElement | HTMLTextAreaElement>()
  const urls = h('div', { class: 'urls' })
  const persos = h('div', { class: 'persos' })
  const notes = h('textarea', { rows: '4', 'aria-label': 'Notes', text: c.notes })
  const dossier = h('input', { type: 'text', value: c.dossier, list: 'liste-dossiers', autocomplete: 'off', 'aria-label': 'Dossier' })
  const etiquettes = h('input', { type: 'text', value: c.etiquettes.join(', '), autocomplete: 'off', 'aria-label': 'Étiquettes' })
  const favori = h('input', { type: 'checkbox', checked: c.favori })
  const dossiersConnus = [...new Set(s.elements.map((x) => x.contenu.dossier).filter(Boolean))]
  const datalist = h('datalist', { id: 'liste-dossiers' }, ...dossiersConnus.map((d) => h('option', { value: d })))
  const erreur = h('p', { class: 'erreur', role: 'alert' })
  const zoneChamps = h('div')

  function ajouterUrl(v = '') {
    const i = h('input', { type: 'url', inputmode: 'url', value: v, autocomplete: 'off', autocapitalize: 'off', placeholder: 'https://…', 'aria-label': 'URL' })
    const l: HTMLElement = h('div', { class: 'ligne-url' }, i, boutonIcone('fermer', 'Retirer cette URL', (): void => l.remove()))
    urls.append(l)
  }
  function ajouterPerso(p: ChampPerso = { nom: '', valeur: '', masque: false }, o: { aide?: string; email?: boolean; focus?: 'nom' | 'valeur' } = {}) {
    const nom = h('input', { type: 'text', value: p.nom, placeholder: 'Nom', 'aria-label': 'Nom du champ', class: 'perso-nom' })
    const val = h('input', {
      type: p.masque ? 'password' : 'text',
      value: p.valeur,
      placeholder: o.aide ?? 'Valeur',
      'aria-label': 'Valeur du champ',
      class: 'perso-valeur',
      autocomplete: 'off',
      autocapitalize: o.email ? 'off' : undefined,
      inputmode: o.email ? 'email' : undefined,
    })
    const masque = h('input', { type: 'checkbox', checked: p.masque, class: 'perso-masque' })
    masque.addEventListener('change', () => (val.type = masque.checked ? 'password' : 'text'))
    const l: HTMLElement = h(
      'div',
      { class: 'ligne-perso' },
      nom,
      val,
      h('label', { class: 'case petite' }, masque, h('span', { text: 'Masqué' })),
      boutonIcone('fermer', 'Retirer ce champ', (): void => l.remove()),
    )
    persos.append(l)
    if (o.focus) {
      const cible = o.focus === 'nom' ? nom : val
      cible.focus()
      cible.setSelectionRange?.(cible.value.length, cible.value.length)
    }
  }

  // Fiches liées (modifiables ici, liens réciproques gardés à l'enregistrement)
  const zoneLiees = h('div', { class: 'liees' })
  function dessinerLiees() {
    const choix = s.elements
      .filter((x) => !x.corbeille_le && x.id !== existant?.id && !lieesEdit.has(x.id))
      .sort((a, b) => a.contenu.titre.localeCompare(b.contenu.titre, 'fr'))
    const selecteur = h(
      'select',
      {
        'aria-label': 'Lier une fiche existante',
        onchange: (ev: Event) => {
          const v = (ev.target as HTMLSelectElement).value
          if (v) lieesEdit.add(v)
          dessinerLiees()
        },
      },
      h('option', { value: '', text: 'Lier une fiche existante…' }),
      ...choix.map((x) => h('option', { value: x.id, text: `${x.contenu.titre || 'Sans titre'} (${LIBELLES_TYPES[x.type]})` })),
    )
    zoneLiees.replaceChildren(
      ...fichesLiees(app, [...lieesEdit]).map((x) =>
        h(
          'div',
          { class: 'ligne-liee' },
          h('span', { text: `${x.contenu.titre || 'Sans titre'} · ${LIBELLES_TYPES[x.type]}` }),
          boutonIcone('fermer', `Retirer le lien avec ${x.contenu.titre}`, (): void => {
            lieesEdit.delete(x.id)
            dessinerLiees()
          }),
        ),
      ),
      choix.length ? selecteur : '',
    )
  }
  dessinerLiees()

  function dessinerChamps() {
    const anciennes = new Map([...entrees].map(([k, i]) => [k, i.value]))
    entrees.clear()
    zoneChamps.replaceChildren()
    for (const d of CHAMPS[type]) {
      const v = anciennes.get(d.cle) ?? c.valeurs[d.cle] ?? ''
      if (d.sorte === 'secret') {
        const sec = champSecret({ value: v, autocomplete: 'new-password', 'aria-label': d.libelle })
        entrees.set(d.cle, sec.input)
        const bloc = h('label', {}, h('span', { text: d.libelle }), sec.racine)
        zoneChamps.append(bloc)
        if (d.cle === 'motDePasse') {
          const j = jauge(sec.input, false, () => [titre.value])
          void j.maj()
          const gen = h('div', { class: 'gen-integre', hidden: true })
          zoneChamps.append(
            j.racine,
            h('button', {
              type: 'button',
              class: 'lien',
              text: 'Générer un mot de passe',
              onclick: () => {
                gen.hidden = !gen.hidden
                if (!gen.hidden && !gen.childElementCount) {
                  gen.append(
                    panneauGenerateur((valeur) => {
                      sec.input.value = valeur
                      sec.input.type = 'text'
                      void j.maj()
                      gen.hidden = true
                    }),
                  )
                }
              },
            }),
            gen,
          )
        }
      } else if (d.sorte === 'multiligne') {
        const t = h('textarea', { rows: '3', 'aria-label': d.libelle, text: v })
        entrees.set(d.cle, t)
        zoneChamps.append(h('label', {}, h('span', { text: d.libelle }), t))
      } else {
        const i = h('input', { type: 'text', value: v, autocomplete: d.auto ?? 'off', autocapitalize: 'off', 'aria-label': d.libelle })
        entrees.set(d.cle, i)
        zoneChamps.append(h('label', {}, h('span', { text: d.libelle }), i))
      }
    }
    if (type === 'identifiant') {
      if (!urls.childElementCount) ajouterUrl()
      zoneChamps.append(
        h('div', { class: 'bloc-urls' }, h('span', { class: 'champ-libelle', text: 'Site (URL)' }), urls, bouton('Ajouter une URL', () => ajouterUrl(), { class: 'lien' }, 'plus')),
      )
    }
  }

  for (const u of c.urls) ajouterUrl(u)
  for (const p of c.perso) ajouterPerso(p)

  const choixType = existant
    ? null
    : h(
        'label',
        {},
        h('span', { text: 'Type' }),
        h(
          'select',
          {
            onchange: (ev: Event) => {
              type = (ev.target as HTMLSelectElement).value as TypeElement
              dessinerChamps()
            },
          },
          ...TYPES.map((t) => h('option', { value: t, text: LIBELLES_TYPES[t], selected: t === type })),
        ),
      )

  dessinerChamps()

  // Les 4 champs essentiels sont visibles ; le reste est replié (saisie rapide depuis un carnet).
  const plus = h(
    'details',
    { class: 'plus-options', open: !!(c.notes || c.dossier || c.etiquettes.length || c.perso.length || lieesEdit.size || (type !== 'identifiant' && type !== 'wifi')) },
    h('summary', { text: 'Plus d’options' }),
    h('label', {}, h('span', { text: 'Notes' }), notes),
    h('label', {}, h('span', { text: 'Dossier' }), dossier),
    datalist,
    h('label', {}, h('span', { text: 'Étiquettes (séparées par des virgules)' }), etiquettes),
    h('label', { class: 'case' }, favori, h('span', { text: 'Favori (affiché en haut de la liste)' })),
    h(
      'div',
      { class: 'bloc-perso' },
      h('span', { class: 'champ-libelle', text: 'Champs personnalisés' }),
      persos,
      h(
        'div',
        { class: 'raccourcis' },
        ...RACCOURCIS.map((r) =>
          bouton(r.libelle, () => ajouterPerso({ nom: r.nom, valeur: '', masque: r.masque }, { aide: r.aide, email: r.email, focus: r.surNom ? 'nom' : 'valeur' }), { class: 'raccourci' }, 'plus'),
        ),
        bouton('Autre champ', () => ajouterPerso(undefined, { focus: 'nom' }), { class: 'raccourci' }, 'plus'),
      ),
    ),
    h('div', { class: 'bloc-liees' }, h('span', { class: 'champ-libelle', text: 'Fiches liées' }), zoneLiees),
  )

  const enregistrer = h('button', { type: 'submit', class: 'principal large', text: 'Enregistrer' })
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault()
    erreur.textContent = ''
    if (!titre.value.trim()) {
      erreur.textContent = 'Donnez un titre à cet élément.'
      titre.focus()
      return
    }
    const valeurs: Record<string, string> = {}
    for (const [k, i] of entrees) if (i.value) valeurs[k] = i.value
    const contenu: Contenu = {
      ...c,
      titre: titre.value.trim(),
      valeurs,
      urls:
        type === 'identifiant'
          ? [...urls.querySelectorAll('input')].map((i) => (i as HTMLInputElement).value.trim()).filter(Boolean)
          : c.urls,
      notes: notes.value,
      dossier: dossier.value.trim(),
      etiquettes: etiquettes.value
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
      favori: favori.checked,
      perso: [...persos.querySelectorAll('.ligne-perso')].map((l) => ({
        nom: (l.querySelector('.perso-nom') as HTMLInputElement).value.trim(),
        valeur: (l.querySelector('.perso-valeur') as HTMLInputElement).value,
        masque: (l.querySelector('.perso-masque') as HTMLInputElement).checked,
      })).filter((p) => p.nom || p.valeur),
    }
    const apres = [...lieesEdit].filter((i) => s.element(i))
    if (apres.length) contenu.liees = apres
    else delete contenu.liees
    enregistrer.disabled = true
    try {
      const r = await s.enregistrer({ id: existant?.id, type, contenu })
      await s.synchroniserLiens(r.id, lieesAvant, apres)
      toast('Enregistré.')
      app.aller({ nom: 'fiche', id: r.id })
    } catch {
      erreur.textContent = 'Enregistrement impossible.'
      enregistrer.disabled = false
    }
  })

  const infoParent = parent ? h('p', { class: 'info' }, icone('lien', 18), `Fiche liée à « ${parent.contenu.titre || 'Sans titre'} ».`) : ''
  form.append(infoParent, choixType ?? '', h('label', {}, h('span', { text: 'Titre' }), titre), zoneChamps, plus, erreur, enregistrer)
  return h('section', {}, app.titre(existant ? 'Modifier' : 'Nouvel élément', retour), form)
})
