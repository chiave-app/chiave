// Temporisation progressive après des échecs de déverrouillage répétés.
// C'est un frein d'usage : la vraie protection contre les essais en masse reste Argon2id.

const CLE = (id: string) => `chiave.echecs.${id}`

interface Etat {
  n: number
  jusqua: number
}

function lire(id: string): Etat {
  try {
    const e = JSON.parse(localStorage.getItem(CLE(id)) ?? '') as Etat
    return { n: Number(e.n) || 0, jusqua: Number(e.jusqua) || 0 }
  } catch {
    return { n: 0, jusqua: 0 }
  }
}

/** Secondes d'attente restantes avant un nouvel essai (0 si aucun). */
export function attenteRestante(id: string): number {
  return Math.max(0, Math.ceil((lire(id).jusqua - Date.now()) / 1000))
}

/** Après 3 échecs : 5 s, puis 10, 20, 40… jusqu'à 5 minutes. */
export function enregistrerEchec(id: string): number {
  const e = lire(id)
  const n = e.n + 1
  const attente = n < 3 ? 0 : Math.min(300, 5 * 2 ** (n - 3))
  localStorage.setItem(CLE(id), JSON.stringify({ n, jusqua: Date.now() + attente * 1000 }))
  return attente
}

export function reinitialiserEchecs(id: string): void {
  localStorage.removeItem(CLE(id))
}
