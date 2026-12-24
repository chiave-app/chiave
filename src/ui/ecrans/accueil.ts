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
    pattern: '[0-9 ]{6,7}', // un code collé avec une espace (« 123 456 ») est accepté
    maxlength: '7',
    required: true,
    autofocus: true,
    'aria-label': 'Code à 6 chiffres',
  })
  const erreur = h('p', { class: 'erreur', role: 'alert' })
  let factorId = ''
  const zone = h('div')
  try {
    if (e.inscription) {
      const ins = await inscriptionMfa()
      factorId = ins.id
      zone.append(
        h('p', { text: 'Scannez ce QR code avec votre application d’authentification (Google Authenticator, Microsoft Authenticator, 2FAS…), puis saisissez le code affiché.' }),
        h('img', { class: 'qr', src: ins.qr, alt: 'QR code de la double authentification', width: '200', height: '200' }),
        h('details', {}, h('summary', { text: 'Saisir la clé à la main' }), h('code', { class: 'secret-totp', text: ins.secret })),
        h('p', { class: 'note', text: 'Ce QR code reste valable 15 minutes, même si la page se recharge. Une seule entrée « Chiave » doit exister dans votre application d’authentification.' }),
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
    const saisi = code.value.replace(/\D/g, '')
    // Supabase exige la même adresse IP pour la demande et la vérification du code. Un relais
    // (relais privé iCloud, VPN, passage Wi-Fi / réseau mobile) peut la changer entre les deux :
    // on retente aussitôt, jusqu'à trois fois, avant de conclure.
    let r = await sb().auth.mfa.challengeAndVerify({ factorId, code: saisi })
    for (let i = 0; i < 2 && r.error?.code === 'mfa_ip_address_mismatch'; i++) {
      r = await sb().auth.mfa.challengeAndVerify({ factorId, code: saisi })
    }
    if (r.error) {
      erreur.textContent =
        r.error.code === 'mfa_ip_address_mismatch'
          ? 'Votre connexion change d’adresse entre deux étapes (relais privé iCloud, VPN ou passage Wi-Fi / réseau mobile). Désactivez le relais privé ou le VPN le temps de la validation, puis réessayez.'
          : 'Code refusé. Vérifiez que vous utilisez la bonne entrée « Chiave » et que l’heure du téléphone est automatique, puis attendez le code suivant.'
      code.value = ''
      return
    }
    localStorage.removeItem(CLE_MFA)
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

// Inscription MFA en cours : gardée 15 minutes pour qu'un rechargement de la page (fréquent sur
// iPhone quand on passe dans l'app d'authentification) ne remplace pas le QR code déjà scanné.
// Effacée dès que le code est validé ; ce facteur n'est pas encore actif tant qu'il n'est pas validé.
const CLE_MFA = 'chiave.mfaEnCours'
const DUREE_MFA = 15 * 60 * 1000

interface InscriptionMfa {
  id: string
  qr: string
  secret: string
  le: number
}

async function inscriptionMfa(): Promise<InscriptionMfa> {
  const f = await sb().auth.mfa.listFactors()
  const enAttente = (f.data?.all ?? []).filter((x) => x.status === 'unverified')
  let memo: InscriptionMfa | null = null
  try {
    memo = JSON.parse(localStorage.getItem(CLE_MFA) ?? 'null') as InscriptionMfa | null
  } catch {
    memo = null
  }
  if (memo && Date.now() - memo.le < DUREE_MFA && enAttente.some((x) => x.id === memo!.id)) return memo
  localStorage.removeItem(CLE_MFA)
  for (const x of enAttente) await sb().auth.mfa.unenroll({ factorId: x.id })
  const r = await sb().auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Chiave' })
  if (r.error || !r.data) throw r.error
  const nouveau = { id: r.data.id, qr: r.data.totp.qr_code, secret: r.data.totp.secret, le: Date.now() }
  localStorage.setItem(CLE_MFA, JSON.stringify(nouveau))
  return nouveau
}
