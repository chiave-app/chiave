// Copie dans le presse-papiers avec effacement automatique.
// Les navigateurs n'autorisent l'écriture que page au premier plan : si l'effacement échoue
// (page en arrière-plan, Safari iOS…), on réessaie au retour et on prévient l'utilisateur.

import { lireReglages } from './reglages'

type Avertir = (message: string) => void

let minuteur: number | null = null
let aEffacer = false
let echeance = 0
let avertir: Avertir = () => undefined

export function initialiserPressePapiers(f: Avertir): void {
  avertir = f
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && aEffacer && Date.now() >= echeance) void effacer()
  })
}

async function effacer(): Promise<boolean> {
  if (!aEffacer) return true
  try {
    await navigator.clipboard.writeText('')
    aEffacer = false
    return true
  } catch {
    if (document.visibilityState === 'visible') {
      aEffacer = false
      avertir("Le presse-papiers n'a pas pu être vidé automatiquement : copiez autre chose pour effacer le mot de passe.")
    }
    return false
  }
}

export async function copier(texte: string): Promise<void> {
  await navigator.clipboard.writeText(texte)
  const delai = lireReglages().delaiPressePapiersS * 1000
  aEffacer = true
  echeance = Date.now() + delai
  if (minuteur !== null) clearTimeout(minuteur)
  minuteur = window.setTimeout(() => {
    minuteur = null
    void effacer()
  }, delai)
}

/** Au verrouillage : tentative immédiate d'effacement si une copie est en cours. */
export function effacerMaintenant(): void {
  if (aEffacer && document.visibilityState === 'visible') void effacer()
}

export function delaiPressePapiers(): number {
  return lireReglages().delaiPressePapiersS
}
