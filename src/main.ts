// Point d'entrée.

import './styles.css'
import { App } from './ui/app'
import './ui/ecrans/accueil'
import './ui/ecrans/coffre_acces'
import './ui/ecrans/liste'
import './ui/ecrans/fiche'
import './ui/ecrans/generateur'
import './ui/ecrans/sante'
import './ui/ecrans/reglages'
import { enregistrerSw } from './sw_client'

// Refus d'être affiché dans le cadre d'un autre site (protection contre le « clickjacking »).
// GitHub Pages ne permet pas l'en-tête frame-ancestors : on le compense ici.
if (window.top !== window.self) {
  document.documentElement.replaceChildren()
  throw new Error('Affichage dans un cadre refusé')
}

const racine = document.getElementById('app')!
const app = new App(racine)
void app.demarrer()
void enregistrerSw().catch(() => undefined)

// Accès pour les tests automatisés uniquement en développement.
if (import.meta.env.DEV) (window as unknown as { chiave: App }).chiave = app
