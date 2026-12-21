// Verrouillage automatique : après inactivité, et dès que l'app passe en arrière-plan (réglable).
// L'horloge est vérifiée régulièrement plutôt que confiée à un seul minuteur, car les
// navigateurs mobiles suspendent les minuteurs des pages en arrière-plan.

import { lireReglages } from './reglages'

type Rappel = () => void

export class VerrouAuto {
  private derniere = Date.now()
  private intervalle: number | null = null
  private actif = false
  private readonly activite = () => {
    this.derniere = Date.now()
  }
  private readonly visibilite = () => {
    if (!this.actif) return
    if (document.visibilityState === 'hidden') {
      if (lireReglages().verrouArrierePlan) this.verrouiller()
    } else this.verifier()
  }

  constructor(private rappel: Rappel) {}

  demarrer(): void {
    if (this.actif) return
    this.actif = true
    this.derniere = Date.now()
    for (const ev of ['pointerdown', 'keydown', 'touchstart', 'wheel', 'input'] as const) {
      addEventListener(ev, this.activite, { passive: true, capture: true })
    }
    document.addEventListener('visibilitychange', this.visibilite)
    addEventListener('pagehide', this.visibilite)
    this.intervalle = window.setInterval(() => this.verifier(), 1000)
  }

  arreter(): void {
    this.actif = false
    for (const ev of ['pointerdown', 'keydown', 'touchstart', 'wheel', 'input'] as const) {
      removeEventListener(ev, this.activite, { capture: true })
    }
    document.removeEventListener('visibilitychange', this.visibilite)
    removeEventListener('pagehide', this.visibilite)
    if (this.intervalle !== null) clearInterval(this.intervalle)
    this.intervalle = null
  }

  /** Millisecondes restantes avant verrouillage (pour l'affichage et les tests). */
  restant(): number {
    return Math.max(0, this.derniere + lireReglages().delaiVerrouMin * 60000 - Date.now())
  }

  private verifier() {
    if (this.actif && this.restant() === 0) this.verrouiller()
  }

  private verrouiller() {
    this.arreter()
    this.rappel()
  }
}
