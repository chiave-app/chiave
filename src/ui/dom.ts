// Petits outils d'interface. Règle : jamais d'innerHTML. Tout texte passe par textContent.

type Enfant = Node | string | number | null | undefined | false
type Props = Record<string, unknown> & { class?: string; text?: string }

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...enfants: Enfant[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue
    if (k === 'class') el.className = String(v)
    else if (k === 'text') el.textContent = String(v)
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener)
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') (el as unknown as Record<string, unknown>)[k] = v
    else el.setAttribute(k, v === true ? '' : String(v))
  }
  ajouter(el, enfants)
  return el
}

export function ajouter(el: Element, enfants: Enfant[]): void {
  for (const c of enfants) {
    if (c === null || c === undefined || c === false) continue
    el.append(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c)
  }
}

export function vider(el: Element): void {
  el.replaceChildren()
}

// Icônes dessinées ici (tracés statiques, aucune ressource externe).
const TRACES: Record<string, string> = {
  cadenas: 'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z',
  loupe: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  copier: 'M9 9h11v11H9zM5 15H4V4h11v1',
  utilisateur: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  cle: 'M14 10a4 4 0 1 0-1.2 2.8L21 21M17 17l2-2M15 19l2-2',
  ouvrir: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  oeil: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  oeilBarre: 'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3 3.6M6.6 6.6C3.8 8.4 2 12 2 12s4 7 10 7a9.5 9.5 0 0 0 4.4-1.1M9.9 9.9a3 3 0 0 0 4.2 4.2',
  plus: 'M12 5v14M5 12h14',
  lien: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  coffre: 'M4 4h16v16H4zM12 9v6M9 12h6',
  des: 'M5 5h14v14H5zM9 9h.01M15 15h.01M15 9h.01M9 15h.01M12 12h.01',
  coeur: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  reglages: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12h2M3 12h2M12 3v2M12 19v2M17 7l1.4-1.4M5.6 18.4 7 17M17 17l1.4 1.4M5.6 5.6 7 7',
  retour: 'M15 18l-6-6 6-6',
  etoile: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  crayon: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  corbeille: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  archive: 'M3 4h18v4H3zM5 8v12h14V8M10 12h4',
  restaurer: 'M4 12a8 8 0 1 0 2.3-5.7L4 8.6M4 4v4.6h4.6',
  alerte: 'M12 3l10 18H2zM12 10v4M12 17h.01',
  sync: 'M20 11a8 8 0 0 0-14.8-3M4 5v4h4M4 13a8 8 0 0 0 14.8 3M20 19v-4h-4',
  horsLigne: 'M3 3l18 18M8.5 16.4a5 5 0 0 1 7 0M5 12.9a10 10 0 0 1 4.2-2.4M19 12.9a10 10 0 0 0-2.2-1.6M2 9a15 15 0 0 1 4-2.6M22 9a15 15 0 0 0-10.5-4M12 20h.01',
  ok: 'M5 12l5 5 9-10',
  rafraichir: 'M20 12a8 8 0 1 1-2.3-5.7L20 8.6M20 4v4.6h-4.6',
  imprimer: 'M7 9V3h10v6M7 17H4v-8h16v8h-3M7 14h10v7H7z',
  sortir: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  fermer: 'M6 6l12 12M18 6 6 18',
  bouclier: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
}

export function icone(nom: keyof typeof TRACES | string, taille = 20): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const s = document.createElementNS(ns, 'svg')
  s.setAttribute('viewBox', '0 0 24 24')
  s.setAttribute('width', String(taille))
  s.setAttribute('height', String(taille))
  s.setAttribute('aria-hidden', 'true')
  s.setAttribute('class', 'icone')
  const p = document.createElementNS(ns, 'path')
  p.setAttribute('d', TRACES[nom] ?? '')
  s.append(p)
  return s
}

export function bouton(texte: string, action: (e: MouseEvent) => unknown, props: Props = {}, ic?: string): HTMLButtonElement {
  return h('button', { type: 'button', ...props, onclick: action }, ic ? icone(ic, 18) : null, texte ? h('span', { text: texte }) : null)
}

export function boutonIcone(ic: string, libelle: string, action: (e: MouseEvent) => unknown, props: Props = {}): HTMLButtonElement {
  return h('button', { type: 'button', class: 'icone-seule', 'aria-label': libelle, title: libelle, ...props, onclick: action }, icone(ic, 20))
}

// Messages courts ------------------------------------------------------------------------

export function toast(message: string, sorte: 'info' | 'alerte' = 'info', duree = 3500): void {
  let zone = document.getElementById('toasts')
  if (!zone) {
    zone = h('div', { id: 'toasts', role: 'status', 'aria-live': 'polite' })
    document.body.append(zone)
  }
  const t = h('div', { class: `toast ${sorte}`, text: message })
  zone.append(t)
  setTimeout(() => t.remove(), sorte === 'alerte' ? duree * 2 : duree)
}

// Boîtes de dialogue ----------------------------------------------------------------------

function boite(contenu: (fermer: (v: unknown) => void) => Node[], etiquette: string): Promise<unknown> {
  return new Promise((ok) => {
    const d = h('dialog', { class: 'boite', 'aria-label': etiquette })
    let rendu = false
    const fermer = (v: unknown) => {
      if (rendu) return
      rendu = true
      d.close()
      d.remove()
      ok(v)
    }
    d.addEventListener('cancel', (e) => {
      e.preventDefault()
      fermer(null)
    })
    ajouter(d, contenu(fermer))
    document.body.append(d)
    d.showModal()
    ;(d.querySelector('[data-autofocus]') as HTMLElement | null)?.focus()
  })
}

/** Fermeture de toutes les boîtes ouvertes (au verrouillage). */
export function fermerBoites(): void {
  document.querySelectorAll('dialog.boite').forEach((d) => d.dispatchEvent(new Event('cancel', { cancelable: true })))
}

export async function confirmer(titre: string, texte: string, ok = 'Confirmer', danger = false): Promise<boolean> {
  const r = await boite(
    (fermer) => [
      h('h2', { text: titre }),
      h('p', { text: texte }),
      h(
        'div',
        { class: 'actions' },
        bouton('Annuler', () => fermer(false), { class: 'secondaire' }),
        bouton(ok, () => fermer(true), { class: danger ? 'danger' : 'principal', autofocus: true }),
      ),
    ],
    titre,
  )
  return r === true
}

/** Demande un texte (mot de passe maître, confirmation tapée…). Rend null si annulé. */
export async function demander(
  titre: string,
  texte: string,
  options: { secret?: boolean; libelle?: string; ok?: string; danger?: boolean; auto?: string } = {},
): Promise<string | null> {
  const r = await boite((fermer) => {
    const champ = h('input', {
      type: options.secret ? 'password' : 'text',
      autocomplete: options.auto ?? (options.secret ? 'current-password' : 'off'),
      autocapitalize: 'off',
      spellcheck: 'false',
      autofocus: true,
      'aria-label': options.libelle ?? titre,
    })
    const valider = (e: Event) => {
      e.preventDefault()
      fermer(champ.value)
    }
    return [
      h(
        'form',
        { onsubmit: valider },
        h('h2', { text: titre }),
        texte ? h('p', { text: texte }) : null,
        h('label', {}, h('span', { text: options.libelle ?? '' }), champ),
        h(
          'div',
          { class: 'actions' },
          bouton('Annuler', () => fermer(null), { class: 'secondaire' }),
          h('button', { type: 'submit', class: options.danger ? 'danger' : 'principal', text: options.ok ?? 'Valider' }),
        ),
      ),
    ]
  }, titre)
  return typeof r === 'string' ? r : null
}

export function dateCourte(iso: string): string {
  const d = new Date(iso)
  return Number.isFinite(d.getTime()) ? d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' }) : ''
}

export function dateHeure(iso: string): string {
  const d = new Date(iso)
  return Number.isFinite(d.getTime())
    ? d.toLocaleString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : ''
}

/** Ouvre une URL seulement si elle est en http(s) ; ajoute https:// si le schéma manque. */
export function ouvrirUrl(url: string): void {
  let u = url.trim()
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u
  try {
    const p = new URL(u)
    if (p.protocol !== 'https:' && p.protocol !== 'http:') return
    window.open(p.href, '_blank', 'noopener,noreferrer')
  } catch {
    /* URL invalide ignorée */
  }
}
