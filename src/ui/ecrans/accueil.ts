// Accueil, connexion au compte Supabase et double authentification (TOTP).

import { enregistrerEcran, type App } from '../app'
import { sb, supabaseConfigure } from '../../donnees/supabase'
import { bouton, h, icone, toast } from '../dom'

function marque(): Node {
  return h('div', { class: 'grande-marque' }, h('span', { class: 'disque', 'aria-hidden': 'true' }), h('span', { text: 'Chiave' }))
}

enregistrerEcran('accueil', (app: App) => {
  const configure = supabaseConfigure()
  return h(
    'section',
    { class: 'carte accueil' },
    marque(),
    h('p', { class: 'chapeau', text: 'Coffre-fort personnel pour vos mots de passe. Tout est chiffré sur cet appareil : personne d’autre que vous ne peut le lire.' }),
    configure
      ? bouton('Se connecter', () => app.aller({ nom: 'connexion' }), { class: 'principal large' }, 'utilisateur')
      : h('p', { class: 'note', text: 'Le serveur n’est pas encore configuré : seul le mode démo est disponible.' }),
    bouton('Essayer le mode démo', () => app.ouvrirDemo(), { class: 'secondaire large' }, 'coffre'),
    h('p', { class: 'note', text: 'Le mode démo utilise un coffre fictif, séparé du vrai, qui reste sur cet appareil.' }),
  )
})

enregistrerEcran('connexion', (app: App) => {
  const email = h('input', { type: 'email', autocomplete: 'username', required: true, autocapitalize: 'off', autofocus: true })
  const mdp = h('input', { type: 'password', autocomplete: 'current-password', required: true })
  const erreur = h('p', { class: 'erreur', role: 'alert' })
  const envoyer = h('button', { type: 'submit', class: 'principal large', text: 'Se connecter' })
  const valider = async (e: Event) => {
    e.preventDefault()
    erreur.textContent = ''
    envoyer.disabled = true
    try {
      const r = await sb().auth.signInWithPassword({ email: email.value.trim(), password: mdp.value })
      mdp.value = ''
      if (r.error) {
        erreur.textContent = r.error.status === 400 ? 'E-mail ou mot de passe du compte incorrect.' : 'Connexion impossible pour le moment.'
        return
      }
      const facteurs = await sb().auth.mfa.listFactors()
      const totp = facteurs.data?.totp ?? []
      app.aller({ nom: 'mfa', inscription: totp.length === 0 })
    } catch {
      erreur.textContent = 'Connexion impossible : vérifiez le réseau.'
    } finally {
      envoyer.disabled = false
    }
  }
  return h(
    'section',
    { class: 'carte' },
    marque(),
    h('h1', { text: 'Connexion au compte' }),
    h('p', { class: 'note', text: 'Ce compte donne accès aux données chiffrées, pas à leur contenu. Le mot de passe maître vous sera demandé ensuite.' }),
    h(
      'form',
      { onsubmit: valider },
      h('label', {}, h('span', { text: 'E-mail' }), email),
      h('label', {}, h('span', { text: 'Mot de passe du compte' }), mdp),
      erreur,
      envoyer,
    ),
    bouton('Retour', () => app.aller({ nom: 'accueil' }), { class: 'lien' }),
  )
})

enregistrerEcran('mfa', async (app: App, e) => {
  const code = h('input', {
    inputmode: 'numeric',
    autocomplete: 'one-time-code',
    pattern: '[0-9]{6}',
    maxlength: '6',
    required: true,
    autofocus: true,
    'aria-label': 'Code à 6 chiffres',
  })
  const erreur = h('p', { class: 'erreur', role: 'alert' })
  let factorId = ''
  const zone = h('div')
  try {
    if (e.inscription) {
      // Supprime une inscription non terminée, puis en crée une nouvelle.
      const f = await sb().auth.mfa.listFactors()
      for (const x of f.data?.all ?? []) if (x.status === 'unverified') await sb().auth.mfa.unenroll({ factorId: x.id })
      const r = await sb().auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Chiave' })
      if (r.error || !r.data) throw r.error
      factorId = r.data.id
      zone.append(
        h('p', { text: 'Scannez ce QR code avec votre application d’authentification (Google Authenticator, Microsoft Authenticator, 2FAS…), puis saisissez le code affiché.' }),
        h('img', { class: 'qr', src: r.data.totp.qr_code, alt: 'QR code de la double authentification', width: '200', height: '200' }),
        h('details', {}, h('summary', { text: 'Saisir la clé à la main' }), h('code', { class: 'secret-totp', text: r.data.totp.secret })),
      )
    } else {
      const f = await sb().auth.mfa.listFactors()
      const totp = f.data?.totp?.[0]
      if (!totp) return app.aller({ nom: 'mfa', inscription: true }).then(() => h('div'))
      factorId = totp.id
      zone.append(h('p', { text: 'Saisissez le code à 6 chiffres de votre application d’authentification.' }))
    }
  } catch {
    zone.append(h('p', { class: 'erreur', text: 'Impossible de préparer la double authentification. Vérifiez le réseau puis réessayez.' }))
  }
  const valider = async (ev: Event) => {
    ev.preventDefault()
    erreur.textContent = ''
    const r = await sb().auth.mfa.challengeAndVerify({ factorId, code: code.value.trim() })
    if (r.error) {
      erreur.textContent = 'Code refusé. Attendez le code suivant et réessayez.'
      code.value = ''
      return
    }
    const { data } = await sb().auth.getUser()
    if (!data.user) return
    toast('Double authentification validée.')
    await app.ouvrirCoffreReel(data.user.id)
  }
  return h(
    'section',
    { class: 'carte' },
    h('div', { class: 'pictogramme' }, icone('bouclier', 40)),
    h('h1', { text: e.inscription ? 'Activer la double authentification' : 'Double authentification' }),
    zone,
    h('form', { onsubmit: valider }, h('label', {}, h('span', { text: 'Code' }), code), erreur, h('button', { type: 'submit', class: 'principal large', text: 'Valider' })),
    bouton(
      'Se déconnecter',
      async () => {
        await sb().auth.signOut({ scope: 'local' })
        app.aller({ nom: 'accueil' })
      },
      { class: 'lien' },
    ),
  )
})
