// Liste des éléments : recherche instantanée, favoris en tête, filtres, actions rapides.

import { enregistrerEcran, type App } from '../app'
import { copier, delaiPressePapiers } from '../../outils/presse_papiers'
import { LIBELLES_TYPES, TYPES, motDePasseDe, type ElementOuvert } from '../../donnees/types'
import { boutonIcone, h, icone, ouvrirUrl, toast, vider } from '../dom'

function normaliser(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}

function texteRecherche(e: ElementOuvert): string {
  const c = e.contenu
  return normaliser(
    [c.titre, c.valeurs.utilisateur, c.valeurs.ssid, c.valeurs.service, c.valeurs.titulaire, c.valeurs.nom, c.dossier, ...c.etiquettes, ...c.urls, c.notes]
      .filter(Boolean)
      .join(' '),
  )
}

export function sousTitre(e: ElementOuvert): string {
  const v = e.contenu.valeurs
  switch (e.type) {
    case 'identifiant':
      return v.utilisateur || e.contenu.urls[0] || ''
    case 'carte':
      return v.numero ? `•••• ${v.numero.replace(/\s/g, '').slice(-4)}` : v.titulaire || ''
    case 'wifi':
      return v.ssid || ''
    case 'cle_api':
      return v.service || ''
    case 'identite':
      return v.nom || ''
    default:
      return e.contenu.notes.split('\n')[0].slice(0, 60)
  }
}

export async function copierAvecMessage(valeur: string, quoi: string): Promise<void> {
  if (!valeur) {
    toast(`${quoi} vide.`)
    return
  }
  try {
    await copier(valeur)
    toast(`${quoi} copié. Effacé du presse-papiers dans ${delaiPressePapiers()} s.`)
  } catch {
    toast('Copie refusée par le navigateur.', 'alerte')
  }
}

export function avatar(e: ElementOuvert): HTMLElement {
  const lettre = (e.contenu.titre.trim()[0] ?? '?').toUpperCase()
  return h('span', { class: `avatar type-${e.type}`, 'aria-hidden': 'true', text: lettre })
}

enregistrerEcran('liste', (app: App) => {
  const s = app.session!
  const f = app.filtres
  const recherche = h('input', {
    type: 'search',
    placeholder: 'Rechercher',
    'aria-label': 'Rechercher dans le coffre',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    value: f.texte,
    enterkeyhint: 'search',
  })
  const liste = h('ul', { class: 'liste', 'aria-label': 'Éléments' })
  const compteur = h('p', { class: 'compteur', 'aria-live': 'polite' })

  const actifs = () => s.elements.filter((e) => !e.corbeille_le && !e.archive)
  const dossiers = [...new Set(actifs().map((e) => e.contenu.dossier).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'))
  const etiquettes = [...new Set(actifs().flatMap((e) => e.contenu.etiquettes))].sort((a, b) => a.localeCompare(b, 'fr'))

  const vues: [string, string][] = [
    ['tous', 'Tous'],
    ['favoris', 'Favoris'],
    ...TYPES.filter((t) => s.elements.some((e) => e.type === t && !e.corbeille_le)).map((t) => [t, LIBELLES_TYPES[t]] as [string, string]),
    ['archives', 'Archivés'],
    ['corbeille', 'Corbeille'],
  ]
  const puces = h(
    'div',
    { class: 'puces', role: 'group', 'aria-label': 'Filtrer par type' },
    ...vues.map(([v, libelle]) =>
      h('button', {
        type: 'button',
        class: 'puce' + (f.vue === v ? ' active' : ''),
        'aria-pressed': f.vue === v ? 'true' : 'false',
        text: libelle,
        onclick: () => {
          f.vue = v
          app.aller({ nom: 'liste' })
        },
      }),
    ),
  )
  const choix = (valeurs: string[], courant: string, vide: string, libelle: string, maj: (v: string) => void) =>
    valeurs.length
      ? h(
          'select',
          { 'aria-label': libelle, onchange: (e: Event) => maj((e.target as HTMLSelectElement).value) },
          h('option', { value: '', text: vide }),
          ...valeurs.map((v) => h('option', { value: v, text: v, selected: v === courant })),
        )
      : null
  const filtresSup = h(
    'div',
    { class: 'filtres' },
    choix(dossiers, f.dossier, 'Tous les dossiers', 'Dossier', (v) => {
      f.dossier = v
      dessiner()
    }),
    choix(etiquettes, f.etiquette, 'Toutes les étiquettes', 'Étiquette', (v) => {
      f.etiquette = v
      dessiner()
    }),
  )

  function filtrer(): ElementOuvert[] {
    const q = normaliser(f.texte.trim())
    const mots = q.split(/\s+/).filter(Boolean)
    return s.elements
      .filter((e) => {
        if (f.vue === 'corbeille') return !!e.corbeille_le
        if (e.corbeille_le) return false
        if (f.vue === 'archives') return e.archive
        if (e.archive) return false
        if (f.vue === 'favoris') return e.contenu.favori
        if (f.vue !== 'tous') return e.type === f.vue
        return true
      })
      .filter((e) => !f.dossier || e.contenu.dossier === f.dossier)
      .filter((e) => !f.etiquette || e.contenu.etiquettes.includes(f.etiquette))
      .filter((e) => {
        if (!mots.length) return true
        const t = texteRecherche(e)
        return mots.every((m) => t.includes(m))
      })
      .sort((a, b) => Number(b.contenu.favori) - Number(a.contenu.favori) || a.contenu.titre.localeCompare(b.contenu.titre, 'fr', { sensitivity: 'base' }))
  }

  function ligne(e: ElementOuvert): HTMLElement {
    const mdp = motDePasseDe(e)
    const util = e.contenu.valeurs.utilisateur ?? e.contenu.valeurs.ssid ?? ''
    const url = e.contenu.urls[0]
    const secret = e.type === 'cle_api' ? e.contenu.valeurs.cle : e.type === 'carte' ? e.contenu.valeurs.numero : mdp
    return h(
      'li',
      { class: 'ligne' },
      h(
        'button',
        { type: 'button', class: 'ligne-principale', onclick: () => app.aller({ nom: 'fiche', id: e.id }) },
        avatar(e),
        h(
          'span',
          { class: 'ligne-textes' },
          h('span', { class: 'ligne-titre' }, e.contenu.favori ? icone('etoile', 14) : null, h('span', { text: e.contenu.titre || 'Sans titre' })),
          h('span', { class: 'ligne-sous', text: sousTitre(e) }),
        ),
      ),
      h(
        'span',
        { class: 'ligne-actions' },
        util ? boutonIcone('utilisateur', `Copier l’identifiant de ${e.contenu.titre}`, () => copierAvecMessage(util, 'Identifiant')) : null,
        secret ? boutonIcone('cle', `Copier le secret de ${e.contenu.titre}`, () => copierAvecMessage(secret, e.type === 'carte' ? 'Numéro' : e.type === 'cle_api' ? 'Clé' : 'Mot de passe')) : null,
        url ? boutonIcone('ouvrir', `Ouvrir le site de ${e.contenu.titre}`, () => ouvrirUrl(url)) : null,
      ),
    )
  }

  function dessiner() {
    const r = filtrer()
    vider(liste)
    for (const e of r) liste.append(ligne(e))
    compteur.textContent = r.length ? `${r.length} élément${r.length > 1 ? 's' : ''}` : ''
    if (!r.length) {
      liste.append(
        h('li', { class: 'vide' }, s.elements.length ? 'Aucun résultat.' : 'Votre coffre est vide. Ajoutez un élément ou importez vos mots de passe depuis les Réglages.'),
      )
    }
  }

  recherche.addEventListener('input', () => {
    f.texte = recherche.value
    dessiner()
  })
  dessiner()

  const corbeille =
    f.vue === 'corbeille' && s.elements.some((e) => e.corbeille_le)
      ? h('p', { class: 'note', text: 'Les éléments de la corbeille se restaurent depuis leur fiche. Pour les supprimer définitivement : Réglages, « Vider la corbeille ».' })
      : null

  return h(
    'section',
    { class: 'ecran-liste' },
    h('div', { class: 'barre-recherche' }, icone('loupe', 18), recherche),
    puces,
    filtresSup,
    corbeille,
    compteur,
    liste,
    h(
      'button',
      { type: 'button', class: 'ajouter', 'aria-label': 'Ajouter un élément', onclick: () => app.aller({ nom: 'edition' }) },
      icone('plus', 26),
    ),
  )
})
