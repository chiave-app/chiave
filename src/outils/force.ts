// Robustesse d'un mot de passe avec zxcvbn-ts (dictionnaires français et communs, embarqués).
// Chargé à la demande pour ne pas alourdir le premier affichage.

export interface Force {
  score: 0 | 1 | 2 | 3 | 4
  log10: number
  conseil: string
}

type Zx = (mdp: string, perso?: string[]) => { score: 0 | 1 | 2 | 3 | 4; guessesLog10: number; feedback: { warning: string | null; suggestions: string[] } }

let moteur: Promise<Zx> | null = null

export function chargerForce(): Promise<Zx> {
  if (!moteur) {
    moteur = (async () => {
      const [{ ZxcvbnFactory }, common, fr] = await Promise.all([
        import('@zxcvbn-ts/core'),
        import('@zxcvbn-ts/language-common'),
        import('@zxcvbn-ts/language-fr'),
      ])
      const z = new ZxcvbnFactory({
        translations: fr.translations,
        graphs: common.adjacencyGraphs,
        dictionary: { ...common.dictionary, ...fr.dictionary },
      })
      return (mdp: string, perso?: string[]) => z.check(mdp, perso) as unknown as ReturnType<Zx>
    })()
  }
  return moteur
}

export async function evaluer(mdp: string, perso: string[] = []): Promise<Force> {
  const zx = await chargerForce()
  const r = zx(mdp.slice(0, 256), perso)
  return {
    score: r.score,
    log10: r.guessesLog10,
    conseil: r.feedback.warning || r.feedback.suggestions[0] || '',
  }
}

/** Seuil du mot de passe maître : au moins 14 caractères et 10^14 essais estimés. */
export const SEUIL_MAITRE_LOG10 = 14
export const LONGUEUR_MIN_MAITRE = 14

export function maitreAcceptable(mdp: string, f: Force): boolean {
  return mdp.length >= LONGUEUR_MIN_MAITRE && f.log10 >= SEUIL_MAITRE_LOG10
}

export const LIBELLES_FORCE = ['Très faible', 'Faible', 'Moyen', 'Bon', 'Excellent'] as const
