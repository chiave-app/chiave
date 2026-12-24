// Générateur : écran seul et panneau intégré au formulaire d'un élément.

import { enregistrerEcran, type App } from '../app'
import {
  OPTIONS_MDP_DEFAUT,
  OPTIONS_PHRASE_DEFAUT,
  entropieMotDePasse,
  entropiePhrase,
  genererMotDePasse,
  genererPhrase,
  type OptionsMdp,
  type OptionsPhrase,
} from '../../outils/generateur'
import { bouton, h } from '../dom'
import { copierAvecMessage } from './liste'

const CLE = 'chiave.generateur'

function lireOptions(): { mode: 'mdp' | 'phrase'; mdp: OptionsMdp; phrase: OptionsPhrase } {
  try {
    const o = JSON.parse(localStorage.getItem(CLE) ?? '{}')
    return { mode: o.mode === 'phrase' ? 'phrase' : 'mdp', mdp: { ...OPTIONS_MDP_DEFAUT, ...o.mdp }, phrase: { ...OPTIONS_PHRASE_DEFAUT, ...o.phrase } }
  } catch {
    return { mode: 'mdp', mdp: { ...OPTIONS_MDP_DEFAUT }, phrase: { ...OPTIONS_PHRASE_DEFAUT } }
  }
}

/** Panneau du générateur. `utiliser` reçoit la valeur choisie (formulaire) ; sinon bouton Copier. */
export function panneauGenerateur(utiliser?: (v: string) => void): HTMLElement {
  const o = lireOptions()
  const sortie = h('output', { class: 'sortie-gen', 'aria-live': 'polite' })
  const entropie = h('p', { class: 'note' })
  const options = h('div', { class: 'options-gen' })
  let valeur = ''

  const sauver = () => localStorage.setItem(CLE, JSON.stringify(o))
  const generer = () => {
    try {
      valeur = o.mode === 'mdp' ? genererMotDePasse(o.mdp) : genererPhrase(o.phrase)
      sortie.textContent = valeur
      entropie.textContent = `Environ ${o.mode === 'mdp' ? entropieMotDePasse(o.mdp) : entropiePhrase(o.phrase)} bits d’aléa.`
    } catch (e) {
      valeur = ''
      sortie.textContent = ''
      entropie.textContent = (e as Error).message
    }
  }

  const caseOpt = (libelle: string, cle: keyof Pick<OptionsMdp, 'minuscules' | 'majuscules' | 'chiffres' | 'symboles' | 'sansAmbigus'>) => {
    const c = h('input', { type: 'checkbox', checked: o.mdp[cle] })
    c.addEventListener('change', () => {
      o.mdp[cle] = c.checked
      sauver()
      generer()
    })
    return h('label', { class: 'case' }, c, h('span', { text: libelle }))
  }

  const dessinerOptions = () => {
    options.replaceChildren()
    if (o.mode === 'mdp') {
      const val = h('span', { class: 'valeur-curseur', text: String(o.mdp.longueur) })
      const curseur = h('input', { type: 'range', min: '12', max: '64', value: String(o.mdp.longueur), 'aria-label': 'Longueur' })
      curseur.addEventListener('input', () => {
        o.mdp.longueur = Number(curseur.value)
        val.textContent = curseur.value
        sauver()
        generer()
      })
      options.append(
        h('label', { class: 'curseur' }, h('span', {}, 'Longueur : ', val), curseur),
        caseOpt('Minuscules (a-z)', 'minuscules'),
        caseOpt('Majuscules (A-Z)', 'majuscules'),
        caseOpt('Chiffres (0-9)', 'chiffres'),
        caseOpt('Symboles (!#$…)', 'symboles'),
        caseOpt('Exclure les caractères ambigus (l, 1, O, 0…)', 'sansAmbigus'),
      )
    } else {
      const val = h('span', { class: 'valeur-curseur', text: String(o.phrase.mots) })
      const curseur = h('input', { type: 'range', min: '4', max: '12', value: String(o.phrase.mots), 'aria-label': 'Nombre de mots' })
      curseur.addEventListener('input', () => {
        o.phrase.mots = Number(curseur.value)
        val.textContent = curseur.value
        sauver()
        generer()
      })
      const sep = h(
        'select',
        {
          'aria-label': 'Séparateur',
          onchange: (e: Event) => {
            o.phrase.separateur = (e.target as HTMLSelectElement).value
            sauver()
            generer()
          },
        },
        ...[
          ['-', 'Tiret (-)'],
          [' ', 'Espace'],
          ['.', 'Point (.)'],
          ['_', 'Tiret bas (_)'],
          ['', 'Aucun'],
        ].map(([v, l]) => h('option', { value: v, text: l, selected: v === o.phrase.separateur })),
      )
      const maj = h('input', { type: 'checkbox', checked: o.phrase.majuscule })
      maj.addEventListener('change', () => {
        o.phrase.majuscule = maj.checked
        sauver()
        generer()
      })
      const chif = h('input', { type: 'checkbox', checked: o.phrase.chiffre })
      chif.addEventListener('change', () => {
        o.phrase.chiffre = chif.checked
        sauver()
        generer()
      })
      options.append(
        h('label', { class: 'curseur' }, h('span', {}, 'Nombre de mots : ', val), curseur),
        h('label', {}, h('span', { text: 'Séparateur' }), sep),
        h('label', { class: 'case' }, maj, h('span', { text: 'Majuscule à chaque mot' })),
        h('label', { class: 'case' }, chif, h('span', { text: 'Ajouter un chiffre' })),
      )
    }
  }

  const onglets = h('div', { class: 'bascule', role: 'tablist' })
  const dessinerOnglets = () => {
    onglets.replaceChildren(
      ...(
        [
          ['mdp', 'Mot de passe'],
          ['phrase', 'Phrase de passe'],
        ] as const
      ).map(([m, l]) =>
        h('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': o.mode === m ? 'true' : 'false',
          class: o.mode === m ? 'actif' : '',
          text: l,
          onclick: () => {
            o.mode = m
            sauver()
            dessinerOnglets()
            dessinerOptions()
            generer()
          },
        }),
      ),
    )
  }
  dessinerOnglets()
  dessinerOptions()
  generer()

  return h(
    'div',
    { class: 'generateur' },
    onglets,
    sortie,
    entropie,
    h(
      'div',
      { class: 'actions' },
      bouton('Régénérer', generer, { class: 'secondaire' }, 'rafraichir'),
      utiliser
        ? bouton('Utiliser', () => valeur && utiliser(valeur), { class: 'principal' }, 'ok')
        : bouton('Copier', () => copierAvecMessage(valeur, 'Mot de passe'), { class: 'principal' }, 'copier'),
    ),
    options,
  )
}

enregistrerEcran('generateur', (app: App) => h('section', {}, app.titre('Générateur'), panneauGenerateur()))
