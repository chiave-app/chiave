// Création du coffre, kit de secours, déverrouillage et récupération.

import { enregistrerEcran, type App } from '../app'
import { CoffreAltere, MotDePasseIncorrect } from '../../crypto/cles_coffre'
import { VersionAmbigue } from '../../coffre'
import { effacer } from '../../crypto/encodage'
import { formaterCleSecours, lireCleSecours, CleSecoursInvalide } from '../../crypto/secours'
import { chargerForce } from '../../outils/force'
import { genererPhrase } from '../../outils/generateur'
import { MOT_DE_PASSE_DEMO, elementsDemo } from '../../outils/demo'
import { attenteRestante, enregistrerEchec, reinitialiserEchecs } from '../../outils/temporisation'
import { bouton, confirmer, h, icone, toast } from '../dom'
import { champSecret, jauge } from '../composants'

function attente(message: string): HTMLElement {
  return h('p', { class: 'attente', role: 'status' }, h('span', { class: 'roue', 'aria-hidden': 'true' }), message)
}

// Création --------------------------------------------------------------------------------

enregistrerEcran('creation', (app: App) => {
  void chargerForce()
  const s1 = champSecret({ autocomplete: 'new-password', required: true, autofocus: true, 'aria-label': 'Mot de passe maître' })
  const s2 = champSecret({ autocomplete: 'new-password', required: true, 'aria-label': 'Confirmation' })
  const j = jauge(s1.input, true)
  const erreur = h('p', { class: 'erreur', role: 'alert' })
  const suggestion = h('div', { class: 'suggestion' })
  const proposer = () => {
    const p = genererPhrase({ mots: 6, separateur: '-', majuscule: false, chiffre: false })
    suggestion.replaceChildren(
      h('p', { class: 'note', text: 'Suggestion (6 mots tirés au hasard, 66 bits) : notez-la sur papier avant de l’utiliser.' }),
      h('code', { class: 'phrase', text: p }),
      bouton('Utiliser cette phrase', () => {
        s1.input.value = p
        s2.input.value = ''
        s1.input.type = 'text'
        void j.maj()
        s2.input.focus()
      }, { class: 'secondaire' }),
    )
  }
  const envoyer = h('button', { type: 'submit', class: 'principal large', text: 'Créer le coffre' })
  const zone = h('div')
  const valider = async (e: Event) => {
    e.preventDefault()
    erreur.textContent = ''
    if (!(await j.acceptable())) {
      erreur.textContent = 'Choisissez un mot de passe maître plus robuste (une phrase de 5 ou 6 mots convient).'
      return
    }
    if (s1.input.value !== s2.input.value) {
      erreur.textContent = 'Les deux saisies ne correspondent pas.'
      return
    }
    envoyer.disabled = true
    zone.replaceChildren(attente('Création du coffre…'))
    try {
      const cle = await app.session!.creer(s1.input.value)
      s1.input.value = s2.input.value = ''
      app.aller({ nom: 'kit', cle, apres: { nom: 'liste' } })
    } catch {
      erreur.textContent = 'La création a échoué. Réessayez.'
      envoyer.disabled = false
      zone.replaceChildren()
    }
  }
  const demo = app.demo
    ? h(
        'div',
        { class: 'encart' },
        h('p', { text: 'Mode démo : utilisez ce mot de passe maître fictif.' }),
        h('code', { class: 'phrase', text: MOT_DE_PASSE_DEMO }),
        bouton('Créer le coffre de démo (30 éléments)', async (ev) => {
          ;(ev.currentTarget as HTMLButtonElement).disabled = true
          zone.replaceChildren(attente('Création du coffre de démo…'))
          const cle = await app.session!.creer(MOT_DE_PASSE_DEMO)
          await app.session!.enregistrerLot(elementsDemo())
          app.aller({ nom: 'kit', cle, apres: { nom: 'liste' } })
        }, { class: 'principal' }),
      )
    : null
  return h(
    'section',
    { class: 'carte' },
    h('h1', { text: app.demo ? 'Coffre de démo' : 'Créer votre coffre' }),
    demo,
    h(
      'div',
      { class: 'avertissement' },
      icone('alerte', 20),
      h('p', { text: 'Ce mot de passe n’est stocké nulle part. Sans lui ni kit de secours, le coffre est perdu.' }),
    ),
    h(
      'form',
      { onsubmit: valider },
      h('label', {}, h('span', { text: 'Mot de passe maître' }), s1.racine),
      j.racine,
      h('label', {}, h('span', { text: 'Confirmez-le' }), s2.racine),
      erreur,
      envoyer,
      zone,
    ),
    bouton('Suggérer une phrase de passe', proposer, { class: 'lien' }, 'des'),
    suggestion,
  )
})

// Kit de secours ---------------------------------------------------------------------------

enregistrerEcran('kit', async (app: App, e) => {
  const texte = await formaterCleSecours(e.cle)
  effacer(e.cle)
  // Le coffre est ouvert et la clé de secours affichée : verrouillage automatique actif ici aussi.
  app.demarrerVerrou()
  app.marquerKit(true)
  const groupes = texte.split('-')
  const coche = h('input', { type: 'checkbox' })
  const continuer = h('button', { type: 'button', class: 'principal large', text: 'Continuer', disabled: true })
  coche.addEventListener('change', () => (continuer.disabled = !coche.checked))
  continuer.addEventListener('click', () => {
    app.marquerKit(false)
    if (e.apres.nom === 'liste') app.apresDeverrouillage()
    else app.aller(e.apres)
  })
  const date = new Date().toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' })
  return h(
    'section',
    { class: 'carte kit' },
    h(
      'div',
      { class: 'kit-imprimable' },
      h('h1', { text: 'Kit de secours Chiave' }),
      h('p', { class: 'note', text: `Créé le ${date}${app.demo ? ' · coffre de DÉMO' : ''}` }),
      h('p', { text: 'Cette clé permet de rouvrir le coffre et de choisir un nouveau mot de passe maître si vous l’oubliez.' }),
      h('div', { class: 'cle-secours', 'aria-label': 'Clé de secours' }, ...groupes.map((g) => h('span', { text: g }))),
      h(
        'ol',
        { class: 'consignes' },
        h('li', { text: 'Imprimez cette page ou recopiez la clé à la main.' }),
        h('li', { text: 'Rangez-la hors de l’ordinateur, dans un endroit sûr (pas dans une photo ni dans un fichier).' }),
        h('li', { text: 'En cas d’oubli : écran de déverrouillage, « Mot de passe oublié ? », puis saisissez la clé.' }),
      ),
      h('p', { class: 'note', text: `Adresse de l’app : ${location.origin}${location.pathname}` }),
    ),
    h('p', { class: 'avertissement-texte', text: 'Elle ne sera plus jamais affichée. Un nouveau kit rend celui-ci inutilisable.' }),
    bouton('Imprimer ou enregistrer en PDF', () => window.print(), { class: 'secondaire large' }, 'imprimer'),
    h('label', { class: 'case' }, coche, h('span', { text: 'J’ai imprimé ou recopié ma clé de secours.' })),
    continuer,
  )
})

// Déverrouillage ---------------------------------------------------------------------------

enregistrerEcran('deverrouillage', (app: App) => {
  const id = app.session?.idCoffre ?? 'inconnu'
  const s = champSecret({ autocomplete: 'current-password', required: true, autofocus: true, 'aria-label': 'Mot de passe maître' })
  const erreur = h('p', { class: 'erreur', role: 'alert' })
  const envoyer = h('button', { type: 'submit', class: 'principal large', text: 'Déverrouiller' })
  const zone = h('div')
  let compte: number | null = null
  const majAttente = () => {
    const n = attenteRestante(id)
    envoyer.disabled = n > 0
    if (n > 0) {
      erreur.textContent = `Trop d’essais. Nouvel essai possible dans ${n} s.`
      if (compte === null) compte = window.setInterval(majAttente, 1000)
    } else {
      if (compte !== null) {
        clearInterval(compte)
        compte = null
        erreur.textContent = ''
      }
    }
  }
  majAttente()
  const valider = async (e: Event) => {
    e.preventDefault()
    if (attenteRestante(id) > 0) return majAttente()
    erreur.textContent = ''
    envoyer.disabled = true
    zone.replaceChildren(attente('Ouverture du coffre…'))
    const mdp = s.input.value
    try {
      await app.session!.deverrouiller(mdp)
      s.input.value = ''
      reinitialiserEchecs(id)
      if (app.session!.illisibles) toast(`${app.session!.illisibles} élément(s) illisible(s) ignoré(s) : données modifiées ou corrompues.`, 'alerte')
      app.apresDeverrouillage()
    } catch (err) {
      s.input.value = ''
      zone.replaceChildren()
      if (err instanceof VersionAmbigue) {
        reinitialiserEchecs(id)
        const remettre = await confirmer(
          'Version du coffre inattendue',
          'Ce mot de passe ouvre la version précédente de votre coffre, mais pas celle reçue du serveur. Si vous avez changé le mot de passe maître sur un autre appareil, annulez et utilisez le nouveau. Sinon, la version reçue est suspecte : remettez la version précédente.',
          'Remettre la version précédente',
        )
        if (remettre) {
          try {
            await app.session!.restaurerVersionValide(mdp)
            app.apresDeverrouillage()
            return
          } catch {
            erreur.textContent = 'Remise en place impossible. Réessayez en ligne.'
          }
        } else erreur.textContent = 'Utilisez le mot de passe maître choisi sur l’autre appareil.'
        envoyer.disabled = false
        s.input.focus()
        return
      }
      if (err instanceof CoffreAltere) {
        erreur.textContent = 'La version du coffre reçue est invalide ou ancienne, et aucune version valide n’est connue sur cet appareil. Ne saisissez pas de nouvelles données ; vérifiez votre compte.'
        envoyer.disabled = false
        return
      }
      if (err instanceof MotDePasseIncorrect) {
        const n = enregistrerEchec(id)
        erreur.textContent = 'Mot de passe maître incorrect.' + (n ? ` Attendez ${n} s.` : '')
        majAttente()
      } else erreur.textContent = 'Ouverture impossible : données du coffre invalides.'
      envoyer.disabled = attenteRestante(id) > 0
      s.input.focus()
    }
  }
  return h(
    'section',
    { class: 'carte' },
    h('div', { class: 'grande-marque' }, h('span', { class: 'disque', 'aria-hidden': 'true' }), h('span', { text: 'Chiave' })),
    h('h1', { class: 'centre', text: app.demo ? 'Coffre de démo verrouillé' : 'Coffre verrouillé' }),
    app.demo ? h('div', { class: 'encart' }, h('p', { text: 'Mot de passe maître de démo :' }), h('code', { class: 'phrase', text: MOT_DE_PASSE_DEMO })) : null,
    h('form', { onsubmit: valider }, h('label', {}, h('span', { text: 'Mot de passe maître' }), s.racine), erreur, envoyer, zone),
    bouton('Mot de passe oublié ? Utiliser le kit de secours', () => app.aller({ nom: 'secours' }), { class: 'lien' }),
    app.demo ? bouton('Quitter le mode démo', () => app.quitterDemo(), { class: 'lien' }) : null,
  )
})

// Récupération par le kit ------------------------------------------------------------------

enregistrerEcran('secours', (app: App) => {
  void chargerForce()
  const cle = h('textarea', {
    rows: '3',
    autocapitalize: 'characters',
    autocomplete: 'off',
    spellcheck: 'false',
    autofocus: true,
    'aria-label': 'Clé de secours',
    placeholder: 'XXXX-XXXX-…',
  })
  const s1 = champSecret({ autocomplete: 'new-password', required: true, 'aria-label': 'Nouveau mot de passe maître' })
  const s2 = champSecret({ autocomplete: 'new-password', required: true, 'aria-label': 'Confirmation' })
  const j = jauge(s1.input, true)
  const erreur = h('p', { class: 'erreur', role: 'alert' })
  const envoyer = h('button', { type: 'submit', class: 'principal large', text: 'Rouvrir le coffre' })
  const zone = h('div')
  const valider = async (e: Event) => {
    e.preventDefault()
    erreur.textContent = ''
    let octets: Uint8Array
    try {
      octets = await lireCleSecours(cle.value)
    } catch (err) {
      erreur.textContent = err instanceof CleSecoursInvalide ? err.message : 'Clé de secours invalide.'
      return
    }
    if (!(await j.acceptable())) {
      erreur.textContent = 'Choisissez un mot de passe maître plus robuste.'
      return
    }
    if (s1.input.value !== s2.input.value) {
      erreur.textContent = 'Les deux saisies ne correspondent pas.'
      return
    }
    envoyer.disabled = true
    zone.replaceChildren(attente('Ouverture du coffre…'))
    try {
      await app.session!.recupererParSecours(octets, s1.input.value)
      s1.input.value = s2.input.value = cle.value = ''
      reinitialiserEchecs(app.session!.idCoffre)
      toast('Coffre rouvert. Nouveau mot de passe maître enregistré.')
      app.apresDeverrouillage()
    } catch {
      erreur.textContent = 'Clé de secours refusée (ancien kit ou autre coffre).'
      envoyer.disabled = false
      zone.replaceChildren()
    } finally {
      effacer(octets)
    }
  }
  return h(
    'section',
    { class: 'carte' },
    h('h1', { text: 'Kit de secours' }),
    h('p', { text: 'Saisissez la clé de votre kit de secours, puis choisissez un nouveau mot de passe maître.' }),
    h(
      'form',
      { onsubmit: valider },
      h('label', {}, h('span', { text: 'Clé de secours (56 caractères)' }), cle),
      h('label', {}, h('span', { text: 'Nouveau mot de passe maître' }), s1.racine),
      j.racine,
      h('label', {}, h('span', { text: 'Confirmez-le' }), s2.racine),
      erreur,
      envoyer,
      zone,
    ),
    bouton('Retour', () => app.aller({ nom: 'deverrouillage' }), { class: 'lien' }),
  )
})
