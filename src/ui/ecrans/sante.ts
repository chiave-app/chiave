// Santé du coffre : tableau de bord et vérification des fuites (uniquement sur clic).

import { enregistrerEcran, type App } from '../app'
import { diagnostiquer, verifierFuites } from '../../outils/sante'
import { motDePasseDe, type ElementOuvert } from '../../donnees/types'
import { bouton, h, icone } from '../dom'
import { avatar } from './liste'

function liste(app: App, titre: string, aide: string, elements: ElementOuvert[], detail?: (e: ElementOuvert) => string): HTMLElement {
  return h(
    'details',
    { class: 'bloc-sante', open: elements.length > 0 && elements.length <= 5 },
    h('summary', {}, h('span', { class: 'chiffre', text: String(elements.length) }), h('span', { text: titre })),
    h('p', { class: 'note', text: aide }),
    elements.length
      ? h(
          'ul',
          { class: 'liste compacte' },
          ...elements.map((e) =>
            h(
              'li',
              { class: 'ligne' },
              h(
                'button',
                { type: 'button', class: 'ligne-principale', onclick: () => app.aller({ nom: 'fiche', id: e.id }) },
                avatar(e),
                h('span', { class: 'ligne-textes' }, h('span', { class: 'ligne-titre', text: e.contenu.titre }), detail ? h('span', { class: 'ligne-sous', text: detail(e) }) : null),
              ),
            ),
          ),
        )
      : h('p', { class: 'ok' }, icone('ok', 16), 'Rien à signaler.'),
  )
}

enregistrerEcran('sante', async (app: App) => {
  const s = app.session!
  const actifs = s.elements.filter((e) => !e.corbeille_le)
  const d = await diagnostiquer(actifs)
  const par = (ids: Set<string>) => actifs.filter((e) => ids.has(e.id)).sort((a, b) => a.contenu.titre.localeCompare(b.contenu.titre, 'fr'))
  const avecMdp = actifs.filter((e) => motDePasseDe(e)).length
  const zoneFuites = h('div', { class: 'zone-fuites' })
  const lancer = bouton('Vérifier les fuites connues', async () => {
    lancer.disabled = true
    const prog = h('p', { class: 'attente', role: 'status', text: 'Vérification…' })
    zoneFuites.replaceChildren(prog)
    try {
      const r = await verifierFuites(actifs, (f, t) => (prog.textContent = `Vérification… ${f} / ${t}`))
      const touches = actifs.filter((e) => r.has(e.id))
      zoneFuites.replaceChildren(
        liste(app, 'Mots de passe apparus dans des fuites', 'Changez-les en priorité : ils figurent dans des listes utilisées par les pirates.', touches, (e) => `Vu ${r.get(e.id)!.toLocaleString('fr-FR')} fois dans des fuites`),
      )
    } catch {
      zoneFuites.replaceChildren(h('p', { class: 'erreur', text: 'Vérification impossible : service injoignable ou hors ligne.' }))
    } finally {
      lancer.disabled = false
    }
  }, { class: 'secondaire large' }, 'bouclier')
  return h(
    'section',
    { class: 'sante' },
    app.titre('Santé du coffre'),
    h('p', { class: 'note', text: `${avecMdp} mot${avecMdp > 1 ? 's' : ''} de passe analysé${avecMdp > 1 ? 's' : ''}, sur cet appareil.` }),
    liste(app, 'Mots de passe faibles', 'Faciles à deviner : remplacez-les par un mot de passe généré.', par(d.faibles)),
    liste(app, 'Mots de passe réutilisés', 'Une fuite sur un site ouvrirait aussi les autres comptes.', par(d.reutilises)),
    liste(app, 'Mots de passe anciens', 'Inchangés depuis plus d’un an.', par(d.anciens)),
    h('h2', { text: 'Fuites connues' }),
    h('p', {
      class: 'note',
      text: 'Interroge le service Have I Been Pwned. Seuls les 5 premiers caractères de l’empreinte SHA-1 de chaque mot de passe sont envoyés : ni le mot de passe, ni son empreinte complète ne quittent l’appareil.',
    }),
    lancer,
    zoneFuites,
  )
})
