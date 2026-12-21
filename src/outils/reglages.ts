// Réglages de l'appareil (non sensibles), gardés dans localStorage.

export interface Reglages {
  delaiVerrouMin: number
  verrouArrierePlan: boolean
  delaiPressePapiersS: number
  theme: 'auto' | 'clair' | 'sombre'
}

export const REGLAGES_DEFAUT: Reglages = {
  delaiVerrouMin: 5,
  verrouArrierePlan: true,
  delaiPressePapiersS: 30,
  theme: 'auto',
}

const CLE = 'chiave.reglages'

export function lireReglages(): Reglages {
  try {
    const r = JSON.parse(localStorage.getItem(CLE) ?? '{}') as Partial<Reglages>
    const v = { ...REGLAGES_DEFAUT, ...r }
    // Garde-fous : des valeurs absurdes ne doivent pas désactiver le verrouillage.
    if (!(v.delaiVerrouMin >= 1 && v.delaiVerrouMin <= 60)) v.delaiVerrouMin = REGLAGES_DEFAUT.delaiVerrouMin
    if (!(v.delaiPressePapiersS >= 10 && v.delaiPressePapiersS <= 300)) v.delaiPressePapiersS = REGLAGES_DEFAUT.delaiPressePapiersS
    if (!['auto', 'clair', 'sombre'].includes(v.theme)) v.theme = 'auto'
    v.verrouArrierePlan = v.verrouArrierePlan !== false
    return v
  } catch {
    return { ...REGLAGES_DEFAUT }
  }
}

export function ecrireReglages(r: Reglages): void {
  localStorage.setItem(CLE, JSON.stringify(r))
}

export function appliquerTheme(r: Reglages = lireReglages()): void {
  const sombre = r.theme === 'sombre' || (r.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = sombre ? 'sombre' : 'clair'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', sombre ? '#161412' : '#ffffff')
}
