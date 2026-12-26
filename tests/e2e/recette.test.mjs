// Tests de recette du bloc 1, dans un vrai navigateur (Chromium), sur la version construite
// (npm run build) servie par « vite preview ». Lancer : npm run e2e
// Tout se passe dans le coffre de DÉMO, avec des valeurs fictives.

import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFileSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const PORT = 4174
const URL_APP = `http://localhost:${PORT}/chiave/`
const MDP_DEMO = 'demo lagune cerise boussole orage 2026'
const NOUVEAU = 'TEST nouvelle phrase maitre tres longue 77'
const CAPTURES = 'test-results/captures'
mkdirSync(CAPTURES, { recursive: true })

let serveur, navigateur, contexte, page
const erreurs = []
let cleSecours = ''

async function attendreServeur() {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(URL_APP)
      if (r.ok) return
    } catch {}
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error('serveur injoignable')
}

function suivreConsole(p) {
  p.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') erreurs.push(`${m.type()}: ${m.text()}`)
  })
  p.on('pageerror', (e) => erreurs.push(`pageerror: ${e.message}`))
}

async function nouveauContexte(options = {}) {
  const c = await navigateur.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true, ...options })
  await c.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: `http://localhost:${PORT}` })
  return c
}

async function deverrouiller(p, mdp = MDP_DEMO) {
  await p.getByLabel('Mot de passe maître', { exact: true }).fill(mdp)
  await p.getByRole('button', { name: 'Déverrouiller' }).click()
  await p.getByRole('button', { name: 'Verrouiller le coffre' }).waitFor({ timeout: 20000 })
}

/** Ouvre le mode démo dans un contexte neuf : crée le coffre de démo s'il n'existe pas encore. */
async function demoPrete(p) {
  await p.getByRole('button', { name: 'Essayer le mode démo' }).click()
  const creer = p.getByRole('button', { name: /Créer le coffre de démo/ })
  const champ = p.getByLabel('Mot de passe maître', { exact: true })
  await Promise.race([creer.waitFor(), p.getByRole('button', { name: 'Déverrouiller' }).waitFor()])
  if (await creer.count()) {
    await creer.click()
    await p.getByRole('checkbox').check()
    await p.getByRole('button', { name: 'Continuer' }).click()
    await p.getByRole('button', { name: 'Verrouiller le coffre' }).waitFor({ timeout: 20000 })
  } else {
    await champ.waitFor()
    await deverrouiller(p)
  }
}

async function aller(p, onglet) {
  await p.getByRole('navigation').getByRole('button', { name: onglet }).click()
}

async function presse(p) {
  return p.evaluate(() => navigator.clipboard.readText())
}

before(async () => {
  serveur = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' })
  await attendreServeur()
  navigateur = await chromium.launch()
  contexte = await nouveauContexte()
  page = await contexte.newPage()
  suivreConsole(page)
})

after(async () => {
  await navigateur?.close()
  serveur?.kill()
})

test('2 · création du coffre de démo, kit de secours, liste de 30 éléments', async () => {
  await page.goto(URL_APP)
  await page.getByRole('button', { name: 'Essayer le mode démo' }).click()
  await page.getByRole('button', { name: /Créer le coffre de démo/ }).click()
  await page.getByText('Kit de secours Chiave').waitFor({ timeout: 30000 })
  const groupes = await page.locator('.cle-secours span').allTextContents()
  assert.equal(groupes.length, 14)
  cleSecours = groupes.join('-')
  await page.screenshot({ path: `${CAPTURES}/kit.png` })
  assert.equal(await page.getByRole('button', { name: 'Continuer' }).isDisabled(), true)
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continuer' }).click()
  await page.getByText('30 éléments').waitFor()
})

test('3 · stockage local : aucun titre, URL ou identifiant lisible en clair', async () => {
  const brut = await page.evaluate(
    () =>
      new Promise((ok) => {
        const r = indexedDB.open('chiave-demo')
        r.onsuccess = () => {
          const db = r.result
          const t = db.transaction(['elements', 'coffre', 'historique', 'meta'])
          const out = []
          let reste = 4
          for (const s of ['elements', 'coffre', 'historique', 'meta']) {
            const g = t.objectStore(s).getAll()
            g.onsuccess = () => {
              out.push(JSON.stringify(g.result))
              if (--reste === 0) ok(out.join('\n'))
            }
          }
        }
      }),
  )
  assert.ok(brut.length > 1000)
  for (const mot of ['Banque Exemple', 'banque.example.com', 'client.demo', 'password123', 'Soleil2019', MDP_DEMO]) {
    assert.ok(!brut.includes(mot), `trouvé en clair : ${mot}`)
  }
  const ls = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))
  assert.ok(!ls.includes('Banque Exemple') && !ls.includes(MDP_DEMO))
})

test('2 · verrouillage manuel, mauvais mot de passe refusé, puis déverrouillage', async () => {
  await page.getByRole('button', { name: 'Verrouiller le coffre' }).click()
  await page.getByText('Coffre de démo verrouillé').waitFor()
  assert.equal(await page.locator('text=Banque Exemple').count(), 0)
  await page.getByLabel('Mot de passe maître', { exact: true }).fill('mauvais mot de passe')
  await page.getByRole('button', { name: 'Déverrouiller' }).click()
  await page.getByRole('alert').filter({ hasText: 'Mot de passe maître incorrect.' }).or(page.locator('#toasts').getByText('Mot de passe maître incorrect.')).first().waitFor({ timeout: 20000 })
  await deverrouiller(page)
})

test('5.3 · recherche instantanée et favoris en tête', async () => {
  const titres = await page.locator('.ligne-titre').allTextContents()
  assert.deepEqual(titres.slice(0, 3), ['Banque Exemple', 'Impôts (démo)', 'Messagerie Démo'])
  await page.getByLabel('Rechercher dans le coffre').fill('cuisine')
  assert.deepEqual(await page.locator('.ligne-titre').allTextContents(), ['Forum Cuisine'])
  await page.getByLabel('Rechercher dans le coffre').fill('voyages hotel')
  assert.deepEqual(await page.locator('.ligne-titre').allTextContents(), ['Hôtel Exemple'])
  await page.getByLabel('Rechercher dans le coffre').fill('')
  await page.getByRole('button', { name: 'Wi-Fi', exact: true }).click()
  assert.equal(await page.locator('.ligne').count(), 2)
  await page.getByRole('button', { name: 'Tous', exact: true }).click()
})

test('7 · copie : presse-papiers vidé après le délai', async () => {
  await page.getByLabel('Rechercher dans le coffre').fill('Forum Cuisine')
  await page.getByRole('button', { name: 'Copier le secret de Forum Cuisine' }).click()
  assert.equal(await presse(page), 'Soleil2019!')
  await page.getByText(/Effacé du presse-papiers dans 30 s/).waitFor()
  await page.waitForTimeout(31000)
  assert.equal(await presse(page), '')
  await page.getByLabel('Rechercher dans le coffre').fill('')
})

test('5.4 · fiche : masqué par défaut, alertes, modification et historique', async () => {
  await page.getByRole('button', { name: /^Forum Cuisine/ }).click()
  await page.getByText('Mot de passe réutilisé dans 2 autres éléments.').waitFor()
  assert.equal(await page.locator('.valeur.secret').first().textContent(), '••••••••••')
  await page.getByRole('button', { name: 'Afficher Mot de passe' }).click()
  assert.equal(await page.locator('.valeur.secret').first().textContent(), 'Soleil2019!')
  await page.getByRole('button', { name: 'Modifier' }).click()
  await page.getByRole('button', { name: 'Générer un mot de passe' }).click()
  await page.getByRole('button', { name: 'Utiliser' }).click()
  const nouveau = await page.getByLabel('Mot de passe', { exact: true }).inputValue()
  assert.equal(nouveau.length, 20)
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await page.getByText('Enregistré.').waitFor()
  assert.equal(await page.getByText('Mot de passe réutilisé').count(), 0)
  await page.getByText('Historique des versions').click()
  await page.locator('.versions li').first().waitFor()
  await page.locator('.versions').getByRole('button', { name: 'Afficher ancien mot de passe' }).click()
  assert.equal(await page.locator('.versions .valeur.secret').textContent(), 'Soleil2019!')
})

test('5.4 · création rapide : 4 champs visibles, le reste replié', async () => {
  await aller(page, 'Coffre')
  await page.getByRole('button', { name: 'Ajouter un élément' }).click()
  assert.equal(await page.getByLabel('Notes').isVisible(), false)
  await page.getByLabel('Titre').fill('TEST Saisie carnet')
  await page.getByLabel("Nom d'utilisateur").fill('test.carnet')
  await page.getByLabel('Mot de passe', { exact: true }).fill('TEST-carnet-123')
  await page.getByRole('textbox', { name: 'URL' }).fill('https://carnet.example.com')
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await page.getByRole('heading', { name: 'TEST Saisie carnet' }).waitFor()
  await aller(page, 'Coffre')
  await page.getByText('31 éléments').waitFor()
})

test('6 · générateur : longueurs, types et phrase de passe', async () => {
  await aller(page, 'Générateur')
  const sortie = page.locator('.sortie-gen')
  assert.equal((await sortie.textContent()).length, 20)
  await page.getByLabel('Longueur').fill('40')
  assert.equal((await sortie.textContent()).length, 40)
  await page.getByText('Symboles (!#$…)').click()
  for (let i = 0; i < 20; i++) {
    await page.getByRole('button', { name: 'Régénérer' }).click()
    const v = await sortie.textContent()
    assert.match(v, /^[A-Za-z0-9]{40}$/)
    assert.doesNotMatch(v, /[Il1O0o]/)
  }
  await page.getByText('Symboles (!#$…)').click()
  await page.getByRole('tab', { name: 'Phrase de passe' }).click()
  await page.getByLabel('Nombre de mots').fill('7')
  await page.getByLabel('Séparateur').selectOption('.')
  const phrase = await sortie.textContent()
  assert.equal(phrase.split('.').length, 7)
  assert.match(phrase, /^[a-z]+(\.[a-z]+){6}$/)
  await page.getByRole('tab', { name: 'Mot de passe' }).click()
})

test('9 · santé du coffre : faibles, réutilisés, anciens, fuites (réponse simulée)', async () => {
  // Le réseau de l'environnement de test n'atteint pas api.pwnedpasswords.com : la réponse est
  // simulée ici, au format exact de l'API (empreinte SHA-1 de « password123 »).
  let demandes = []
  await page.route('https://api.pwnedpasswords.com/range/*', (r) => {
    demandes.push(r.request().url())
    const pref = r.request().url().slice(-5)
    r.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*' },
      body: pref === 'CBFDA' ? 'C6008F9CAB4083784CBD1874F76618D2A97:2254650\r\n0000000000000000000000000000000000A:0' : '0000000000000000000000000000000000A:0',
    })
  })
  await aller(page, 'Santé')
  await page.getByText('Mots de passe faibles').waitFor()
  const chiffres = await page.locator('.bloc-sante .chiffre').allTextContents()
  assert.deepEqual(chiffres.map(Number), [4, 2, 3]) // faibles, réutilisés (après correction de Forum Cuisine), anciens
  assert.equal(demandes.length, 0, 'aucune requête de fuite sans clic')
  await page.getByRole('button', { name: 'Vérifier les fuites connues' }).click()
  await page.getByText('Mots de passe apparus dans des fuites').waitFor({ timeout: 20000 })
  await page.getByText('Location Vacances').last().waitFor()
  assert.ok(demandes.every((u) => /\/range\/[0-9A-F]{5}$/.test(u)), 'seuls 5 caractères sont envoyés')
  await page.unroute('https://api.pwnedpasswords.com/range/*')
})

test('8 · import d’un CSV Chrome fictif de 300 lignes', async () => {
  const lignes = ['name,url,username,password,note']
  for (let i = 0; i < 300; i++) lignes.push(`Site ${i},https://site${i}.example.com,user${i},TEST-mdp-${i},`)
  await aller(page, 'Réglages')
  await page.getByRole('button', { name: 'Importer des mots de passe' }).click()
  await page.getByLabel('Fichier à importer').setInputFiles({ name: 'chrome.csv', mimeType: 'text/csv', buffer: Buffer.from(lignes.join('\n')) })
  await page.getByText('Format reconnu : Chrome').waitFor()
  await page.getByText('300 ligne(s)').waitFor()
  await page.getByRole('button', { name: 'Importer', exact: true }).click()
  await page.getByText('300 élément(s) importé(s).').waitFor({ timeout: 30000 })
  await page.getByText(/supprimez maintenant le fichier/).waitFor()
  await page.getByRole('button', { name: 'Voir le coffre' }).click()
  await page.getByText('331 éléments').waitFor()
})

let exportChiffre = ''

test('8 · export chiffré, export en clair sous double confirmation', async () => {
  await aller(page, 'Réglages')
  await page.getByRole('button', { name: 'Exporter', exact: true }).click()
  // Mot de passe d'export trop faible : refusé.
  await page.getByLabel('Mot de passe d’export').fill('motdepasse12')
  await page.getByLabel('Confirmation').fill('motdepasse12')
  await page.getByRole('button', { name: 'Télécharger l’export chiffré' }).click()
  await page.getByText(/Mot de passe d’export trop faible/).waitFor()
  await page.getByLabel('Mot de passe d’export').fill('TEST export 2026 !')
  await page.getByLabel('Confirmation').fill('TEST export 2026 !')
  await page.getByRole('button', { name: 'Télécharger l’export chiffré' }).click()
  // Le mot de passe maître est demandé avant tout export.
  await page.getByRole('textbox', { name: 'Mot de passe maître' }).fill(MDP_DEMO)
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.getByRole('button', { name: 'Valider' }).click()])
  assert.match(dl.suggestedFilename(), /^chiave_sauvegarde_\d\d\.\d\d\.\d\d\.json$/)
  exportChiffre = readFileSync(await dl.path(), 'utf8')
  assert.ok(exportChiffre.includes('chiave-export') && !exportChiffre.includes('Banque Exemple'))
  // Export en clair : confirmation, mot de passe maître, seconde confirmation.
  await page.getByRole('button', { name: 'Exporter en clair…' }).click()
  await page.getByRole('button', { name: 'Continuer' }).click()
  await page.getByRole('textbox', { name: 'Mot de passe maître' }).fill('faux mot de passe')
  await page.getByRole('button', { name: 'Valider' }).click()
  await page.getByRole('alert').filter({ hasText: 'Mot de passe maître incorrect.' }).or(page.locator('#toasts').getByText('Mot de passe maître incorrect.')).first().waitFor({ timeout: 20000 })
  await page.getByRole('button', { name: 'Exporter en clair…' }).click()
  await page.getByRole('button', { name: 'Continuer' }).click()
  await page.getByRole('textbox', { name: 'Mot de passe maître' }).fill(MDP_DEMO)
  await page.getByRole('button', { name: 'Valider' }).click()
  const [csv] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.getByRole('button', { name: 'Télécharger le CSV' }).click()])
  const texte = readFileSync(await csv.path(), 'utf8')
  assert.equal(texte.trim().split('\r\n').length, 332)
})

test('4 · changement du mot de passe maître : ancien refusé, éléments lisibles', async () => {
  await aller(page, 'Réglages')
  await page.getByRole('button', { name: 'Changer le mot de passe maître' }).click()
  await page.getByLabel('Mot de passe maître actuel').fill(MDP_DEMO)
  await page.getByLabel('Nouveau mot de passe maître').fill('court')
  await page.getByLabel('Confirmation').fill('court')
  await page.getByRole('button', { name: 'Changer', exact: true }).click()
  await page.getByText('Nouveau mot de passe pas assez robuste.').waitFor()
  await page.getByLabel('Nouveau mot de passe maître').fill(NOUVEAU)
  await page.getByLabel('Confirmation').fill(NOUVEAU)
  await page.getByRole('button', { name: 'Changer', exact: true }).click()
  await page.getByText(/Mot de passe maître changé/).waitFor({ timeout: 30000 })
  await page.getByRole('button', { name: 'Verrouiller le coffre' }).click()
  await page.getByLabel('Mot de passe maître', { exact: true }).fill(MDP_DEMO)
  await page.getByRole('button', { name: 'Déverrouiller' }).click()
  // Le message du formulaire (pas un toast resté affiché depuis le test précédent).
  await page.locator('form .erreur').filter({ hasText: 'Mot de passe maître incorrect.' }).waitFor({ timeout: 20000 })
  await deverrouiller(page, NOUVEAU)
  await page.getByText('331 éléments').waitFor()
})

test('5 · kit de secours : récupération, puis régénération (ancien kit refusé)', async () => {
  await page.getByRole('button', { name: 'Verrouiller le coffre' }).click()
  await page.getByRole('button', { name: /Mot de passe oublié/ }).click()
  await page.getByLabel('Clé de secours').fill(cleSecours.toLowerCase().replace(/-/g, ' '))
  await page.getByLabel('Nouveau mot de passe maître').fill(MDP_DEMO)
  await page.getByLabel('Confirmation').fill(MDP_DEMO)
  await page.getByRole('button', { name: 'Rouvrir le coffre' }).click()
  await page.getByText('331 éléments').waitFor({ timeout: 30000 })
  // Régénération
  await aller(page, 'Réglages')
  await page.getByRole('button', { name: 'Générer un nouveau kit de secours' }).click()
  await page.getByRole('button', { name: 'Continuer' }).click()
  await page.getByRole('textbox', { name: 'Mot de passe maître' }).fill(MDP_DEMO)
  await page.getByRole('button', { name: 'Valider' }).click()
  await page.getByText('Kit de secours Chiave').waitFor({ timeout: 30000 })
  const nouveau = (await page.locator('.cle-secours span').allTextContents()).join('-')
  assert.notEqual(nouveau, cleSecours)
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continuer' }).click()
  await page.getByRole('button', { name: 'Verrouiller le coffre' }).click()
  await page.getByRole('button', { name: /Mot de passe oublié/ }).click()
  await page.getByLabel('Clé de secours').fill(cleSecours)
  await page.getByLabel('Nouveau mot de passe maître').fill(NOUVEAU)
  await page.getByLabel('Confirmation').fill(NOUVEAU)
  await page.getByRole('button', { name: 'Rouvrir le coffre' }).click()
  await page.getByText(/Clé de secours refusée/).waitFor({ timeout: 30000 })
  // Une faute de frappe est détectée avant tout calcul.
  await page.getByLabel('Clé de secours').fill(nouveau.replace(/^./, (c) => (c === 'A' ? 'B' : 'A')))
  await page.getByRole('button', { name: 'Rouvrir le coffre' }).click()
  await page.getByText(/mal recopiée/).waitFor()
  await page.getByRole('button', { name: 'Retour' }).click()
  await deverrouiller(page)
})

test('8 · restauration identique de l’export chiffré dans un coffre neuf', async () => {
  await aller(page, 'Réglages')
  await page.getByRole('button', { name: 'Réinitialiser la démo' }).click()
  await page.getByRole('button', { name: 'Réinitialiser', exact: true }).click()
  // Coffre neuf vide (sans les 30 éléments) : création avec le mot de passe de démo.
  await page.getByLabel('Mot de passe maître', { exact: true }).fill(MDP_DEMO)
  await page.getByLabel('Confirmation').fill(MDP_DEMO)
  await page.getByRole('button', { name: 'Créer le coffre', exact: true }).click()
  await page.getByText('Kit de secours Chiave').waitFor({ timeout: 30000 })
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continuer' }).click()
  await page.getByText(/Votre coffre est vide/).waitFor()
  await aller(page, 'Réglages')
  await page.getByRole('button', { name: 'Importer des mots de passe' }).click()
  await page.getByLabel('Fichier à importer').setInputFiles({ name: 'sauvegarde.json', mimeType: 'application/json', buffer: Buffer.from(exportChiffre) })
  await page.getByRole('textbox', { name: 'Mot de passe maître' }).fill(MDP_DEMO)
  await page.getByRole('button', { name: 'Valider' }).click()
  await page.getByLabel('Mot de passe d’export').fill('TEST export 2026 !')
  await page.getByRole('button', { name: 'Valider' }).click()
  await page.getByText(/Restauration terminée : 331 élément/).waitFor({ timeout: 30000 })
  await aller(page, 'Coffre')
  await page.getByText('331 éléments').waitFor()
  await page.getByLabel('Rechercher dans le coffre').fill('TEST Saisie carnet')
  await page.getByRole('button', { name: /^TEST Saisie carnet/ }).click()
  await page.getByRole('button', { name: 'Afficher Mot de passe' }).click()
  assert.equal(await page.locator('.valeur.secret').first().textContent(), 'TEST-carnet-123')
})

test('corbeille : restauration, puis vidage sous double confirmation', async () => {
  await page.getByRole('button', { name: 'Mettre à la corbeille' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Mettre à la corbeille' }).click()
  await page.getByText('Aucun résultat.').waitFor() // la recherche « TEST Saisie carnet » est conservée
  await page.getByLabel('Rechercher dans le coffre').fill('')
  await page.getByText('330 éléments').waitFor()
  await page.getByRole('button', { name: 'Corbeille' }).click()
  await page.getByRole('button', { name: /^TEST Saisie carnet/ }).click()
  await page.getByRole('button', { name: 'Restaurer' }).click()
  await page.getByRole('button', { name: 'Mettre à la corbeille' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Mettre à la corbeille' }).click()
  await aller(page, 'Réglages')
  await page.getByRole('button', { name: 'Vider la corbeille (1)' }).click()
  await page.getByText(/C’est irréversible/).waitFor()
  await page.getByRole('button', { name: 'Continuer' }).click()
  await page.getByLabel('Tapez SUPPRIMER').fill('supprimer')
  await page.getByRole('button', { name: 'Supprimer définitivement' }).click()
  await page.getByText('1 élément(s) supprimé(s) définitivement.').waitFor()
  await page.getByRole('button', { name: 'Vider la corbeille (0)' }).waitFor()
})

test('2 · verrouillage automatique après le délai et en arrière-plan', async () => {
  const c = await nouveauContexte()
  const p = await c.newPage()
  suivreConsole(p)
  await p.clock.install()
  await p.goto(URL_APP)
  await demoPrete(p)
  // Délai par défaut : 5 minutes.
  await p.clock.fastForward(4 * 60 * 1000)
  assert.equal(await p.getByRole('button', { name: 'Verrouiller le coffre' }).count(), 1)
  await p.clock.fastForward(61 * 1000)
  await p.getByText('Coffre de démo verrouillé').waitFor()
  // Passage en arrière-plan : verrouillage immédiat.
  await deverrouiller(p)
  await p.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await p.getByText('Coffre de démo verrouillé').waitFor()
  await c.close()
})

test('10 · hors ligne : l’app s’ouvre et se déverrouille sans réseau', async () => {
  const p = await contexte.newPage()
  suivreConsole(p)
  await p.goto(URL_APP)
  await p.evaluate(() => navigator.serviceWorker.ready)
  await contexte.setOffline(true)
  await p.reload()
  await p.getByRole('button', { name: 'Essayer le mode démo' }).click()
  await deverrouiller(p)
  await p.getByText('330 éléments').waitFor()
  await contexte.setOffline(false)
  await p.close()
})

test('rotation complète : nouveau kit, éléments toujours lisibles', async () => {
  if (!(await page.getByRole('button', { name: 'Verrouiller le coffre' }).count())) await deverrouiller(page)
  await aller(page, 'Réglages')
  await page.getByRole('button', { name: /Renouveler la clé du coffre/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Continuer' }).click()
  await page.getByRole('textbox', { name: 'Mot de passe maître' }).fill(MDP_DEMO)
  await page.getByRole('button', { name: 'Valider' }).click()
  await page.getByText('Kit de secours Chiave').waitFor({ timeout: 60000 })
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continuer' }).click()
  await page.getByRole('button', { name: 'Verrouiller le coffre' }).click()
  await deverrouiller(page)
  await aller(page, 'Coffre')
  await page.getByText('330 éléments').waitFor()
})

test('service worker : un fichier modifié dans le cache n’est jamais servi', async () => {
  // Contexte à part : les erreurs 502 attendues ne doivent pas compter dans le test de la console.
  const c = await nouveauContexte()
  const p = await c.newPage()
  await p.goto(URL_APP)
  await p.evaluate(() => navigator.serviceWorker.ready)
  await p.reload() // page contrôlée par le service worker
  const fichier = await p.evaluate(async () => {
    const nom = (await caches.keys()).find((k) => k.startsWith('chiave-'))
    const cache = await caches.open(nom)
    const req = (await cache.keys()).find((r) => /assets\/index-.*\.js$/.test(r.url))
    const original = await (await cache.match(req)).text()
    await cache.put(req, new Response('alert("piégé")', { headers: { 'Content-Type': 'text/javascript' } }))
    return { url: req.url, nom, longueur: original.length }
  })
  // En ligne : le fichier piégé est détecté, retéléchargé et vérifié.
  const enLigne = await p.evaluate(async (u) => (await fetch(u)).text(), fichier.url)
  assert.equal(enLigne.length, fichier.longueur)
  assert.ok(!enLigne.includes('piégé'))
  // Hors ligne : plutôt une erreur qu'un fichier modifié.
  await p.evaluate(async ({ url, nom }) => {
    const cache = await caches.open(nom)
    await cache.put(url, new Response('alert("piégé")', { headers: { 'Content-Type': 'text/javascript' } }))
  }, fichier)
  await c.setOffline(true)
  const horsLigne = await p.evaluate(async (u) => {
    const r = await fetch(u)
    return { statut: r.status, texte: await r.text() }
  }, fichier.url)
  assert.equal(horsLigne.statut, 502)
  assert.ok(!horsLigne.texte.includes('piégé'))
  await c.close()
})

test('raccourcis de champs et fiches liées réciproques', async () => {
  await page.getByRole('button', { name: 'Ajouter un élément' }).click()
  await page.getByLabel('Titre').fill('TEST Banque liée')
  await page.getByText('Plus d’options').click()
  await page.getByRole('button', { name: 'Question secrète' }).click()
  // Le curseur est dans le nom : on complète la question, puis la réponse (masquée).
  await page.keyboard.type('ville de naissance ?')
  await page.getByLabel('Valeur du champ').last().fill('TEST-reponse')
  assert.equal(await page.getByLabel('Valeur du champ').last().getAttribute('type'), 'password')
  await page.getByRole('button', { name: 'E-mail de récupération' }).click()
  await page.keyboard.type('recup@example.com')
  await page.getByRole('button', { name: 'Numéro client' }).click()
  await page.keyboard.type('TEST-12345')
  await page.getByLabel('Notes').fill('TEST note libre')
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await page.getByRole('heading', { name: 'TEST Banque liée' }).waitFor()
  await page.getByText('Question secrète : ville de naissance ?').waitFor()
  assert.equal(await page.getByText('TEST-reponse').count(), 0)
  await page.getByText('recup@example.com').waitFor()
  await page.getByText('TEST-12345').waitFor()
  // Fiche liée créée depuis la fiche : lien visible des deux côtés.
  await page.getByRole('button', { name: 'Créer une fiche liée' }).click()
  await page.getByText('Fiche liée à « TEST Banque liée ».').waitFor()
  await page.getByLabel('Titre').fill('TEST Mail de secours')
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await page.getByRole('heading', { name: 'TEST Mail de secours' }).waitFor()
  await page.locator('.fiche-liee', { hasText: 'TEST Banque liée' }).click()
  await page.getByRole('heading', { name: 'TEST Banque liée' }).waitFor()
  await page.locator('.fiche-liee', { hasText: 'TEST Mail de secours' }).waitFor()
  // Retrait du lien depuis le formulaire : disparaît des deux côtés.
  await page.getByRole('button', { name: 'Modifier' }).click()
  await page.getByRole('button', { name: 'Retirer le lien avec TEST Mail de secours' }).click()
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await page.getByRole('heading', { name: 'TEST Banque liée' }).waitFor()
  assert.equal(await page.locator('.fiche-liee').count(), 0)
  await aller(page, 'Coffre')
  await page.getByText('332 éléments').waitFor()
})

test('13 · affichage téléphone et ordinateur, thèmes clair et sombre', async () => {
  for (const [nom, vp] of [
    ['telephone', { width: 390, height: 844 }],
    ['ordinateur', { width: 1280, height: 800 }],
  ]) {
    for (const theme of ['light', 'dark']) {
      const c = await nouveauContexte({ viewport: vp, colorScheme: theme })
      const p = await c.newPage()
      suivreConsole(p)
      await p.goto(URL_APP)
      await demoPrete(p)
      const deborde = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
      assert.equal(deborde, false, `débordement horizontal (${nom}, ${theme})`)
      assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), theme === 'dark' ? 'sombre' : 'clair')
      await p.screenshot({ path: `${CAPTURES}/liste_${nom}_${theme}.png` })
      await p.getByRole('button', { name: /^Banque Exemple/ }).click()
      await p.screenshot({ path: `${CAPTURES}/fiche_${nom}_${theme}.png` })
      await c.close()
    }
  }
})

test('5 · CSP active et aucune requête vers un domaine non prévu', async () => {
  const c = await nouveauContexte()
  const p = await c.newPage()
  const domaines = new Set()
  p.on('request', (r) => domaines.add(new URL(r.url()).host))
  await p.goto(URL_APP)
  const csp = await p.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')
  assert.match(csp, /default-src 'none'/)
  assert.match(csp, /script-src 'self' 'wasm-unsafe-eval'/)
  // Un script injecté est bloqué par la CSP.
  assert.match(csp, /require-trusted-types-for 'script'/)
  const bloque = await p.evaluate(() => {
    const essais = {}
    // Trusted Types : insérer du HTML ou un script à partir d'une chaîne est refusé par le navigateur.
    try {
      document.createElement('div').innerHTML = '<img src=x onerror="window.__pirate=1">'
      essais.innerHTML = 'accepté'
    } catch {
      essais.innerHTML = 'refusé'
    }
    try {
      const s = document.createElement('script')
      s.textContent = 'window.__pirate = 1'
      document.body.append(s)
      essais.script = 'accepté'
    } catch {
      essais.script = 'refusé'
    }
    // Une autre politique que « chiave » ne peut pas être créée.
    try {
      window.trustedTypes.createPolicy('pirate', { createHTML: (x) => x })
      essais.politique = 'acceptée'
    } catch {
      essais.politique = 'refusée'
    }
    essais.execute = window.__pirate === 1
    return essais
  })
  assert.deepEqual(bloque, { innerHTML: 'refusé', script: 'refusé', politique: 'refusée', execute: false })
  await demoPrete(p)
  await aller(p, 'Santé')
  await p.getByText('Mots de passe faibles').waitFor()
  assert.deepEqual([...domaines], [`localhost:${PORT}`])
  await c.close()
  erreurs.splice(0, erreurs.length, ...erreurs.filter((e) => !e.includes('Content Security Policy') && !/Trusted|trusted-types/.test(e)))
})

test('13 · aucune erreur ni avertissement dans la console', () => {
  assert.deepEqual(erreurs, [])
})
