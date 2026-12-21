// Composants réutilisés : champ secret avec bouton afficher, indicateur de robustesse.

import { evaluer, LIBELLES_FORCE, maitreAcceptable, type Force } from '../outils/force'
import { boutonIcone, h, icone } from './dom'

export function champSecret(props: Record<string, unknown> = {}): { racine: HTMLElement; input: HTMLInputElement } {
  const input = h('input', { type: 'password', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', ...props })
  const bascule = boutonIcone('oeil', 'Afficher', () => {
    const visible = input.type === 'text'
    input.type = visible ? 'password' : 'text'
    bascule.replaceChildren(icone(visible ? 'oeil' : 'oeilBarre', 20))
    bascule.setAttribute('aria-label', visible ? 'Afficher' : 'Masquer')
    bascule.title = visible ? 'Afficher' : 'Masquer'
  })
  return { racine: h('div', { class: 'champ-secret' }, input, bascule), input }
}

/** Indicateur de robustesse branché sur un champ. `maitre` applique le seuil du mot de passe maître. */
export function jauge(input: HTMLInputElement, maitre = false, perso: () => string[] = () => []) {
  const barre = h('div', { class: 'jauge-barre' })
  const texte = h('p', { class: 'jauge-texte', 'aria-live': 'polite' })
  const racine = h('div', { class: 'jauge' }, h('div', { class: 'jauge-fond' }, barre), texte)
  let derniere: Force | null = null
  let tour = 0
  const maj = async () => {
    const v = input.value
    const n = ++tour
    if (!v) {
      barre.style.width = '0'
      barre.dataset.score = ''
      texte.textContent = ''
      derniere = null
      return
    }
    const f = await evaluer(v, perso())
    if (n !== tour) return
    derniere = f
    barre.style.width = `${20 + f.score * 20}%`
    barre.dataset.score = String(f.score)
    const ok = maitre ? maitreAcceptable(v, f) : f.score >= 3
    texte.textContent =
      `${LIBELLES_FORCE[f.score]}` +
      (maitre && !ok ? ' · pas assez robuste pour un mot de passe maître (14 caractères minimum, difficile à deviner)' : '') +
      (f.conseil && !ok ? ` · ${f.conseil}` : '')
  }
  input.addEventListener('input', () => void maj())
  return {
    racine,
    maj,
    /** Vrai si le mot de passe courant passe le seuil (attend l'évaluation). */
    async acceptable(): Promise<boolean> {
      await maj()
      return !!derniere && (maitre ? maitreAcceptable(input.value, derniere) : derniere.score >= 3)
    },
  }
}
