// Accès à Supabase : connexion (e-mail, mot de passe, MFA TOTP) et tables chiffrées.
// Seule la clé publique (anon) est dans le code ; la sécurité repose sur les politiques RLS.

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { HorsLigne, type Distant } from './distant'
import type { LigneCoffre, LigneElement, LigneHistorique } from './types'

export const URL_SUPABASE: string = import.meta.env.VITE_SUPABASE_URL ?? ''
const CLE_PUBLIQUE: string = import.meta.env.VITE_SUPABASE_ANON_KEY ?? ''

export const supabaseConfigure = (): boolean => URL_SUPABASE.startsWith('https://') && CLE_PUBLIQUE.length > 20

let client: SupabaseClient | null = null

export function sb(): SupabaseClient {
  if (!client) {
    client = createClient(URL_SUPABASE, CLE_PUBLIQUE, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'chiave.session' },
    })
  }
  return client
}

const COLONNES_ELEMENT = 'id,type,id_cle,contenu,iv,version,cree_le,modifie_le,supprime,maj_serveur'

function estReseau(e: unknown): boolean {
  const m = String((e as { message?: string })?.message ?? e)
  return !navigator.onLine || /fetch|network|réseau|Load failed/i.test(m)
}

async function appel<T>(f: () => PromiseLike<{ data: T; error: { message: string; code?: string } | null }>): Promise<T> {
  let r
  try {
    r = await f()
  } catch (e) {
    if (estReseau(e)) throw new HorsLigne()
    throw e
  }
  if (r.error) {
    if (estReseau(r.error)) throw new HorsLigne()
    // Message générique : ne jamais remonter de contenu dans les erreurs.
    throw new Error(`Erreur serveur (${r.error.code ?? 'inconnue'})`)
  }
  return r.data
}

export class DistantSupabase implements Distant {
  constructor(private userId: string) {}

  async lireCoffre(): Promise<LigneCoffre | null> {
    const d = await appel(() => sb().from('coffre').select('*').eq('user_id', this.userId).maybeSingle())
    return (d as LigneCoffre | null) ?? null
  }

  private ligneCoffre(l: LigneCoffre) {
    const { maj_serveur: _m, ...reste } = l as LigneCoffre & { maj_serveur?: string }
    return { ...reste, user_id: this.userId }
  }

  async creerCoffre(l: LigneCoffre): Promise<'ok' | 'conflit'> {
    const r = await this.essai(() => sb().from('coffre').insert(this.ligneCoffre(l)))
    return r
  }

  async majCoffre(l: LigneCoffre, compteurAttendu: number): Promise<'ok' | 'conflit'> {
    // Conditionnelle : si un autre appareil a changé le coffre entre-temps, rien n'est écrit.
    const d = await appel(() =>
      sb().from('coffre').update(this.ligneCoffre(l)).eq('user_id', this.userId).eq('compteur', compteurAttendu).select('user_id'),
    )
    return (d as unknown[]).length === 1 ? 'ok' : 'conflit'
  }

  /**
   * Lecture par curseur (maj_serveur, id) et non par décalage : une ligne modifiée pendant la
   * lecture ne fait pas sauter les suivantes.
   */
  async elementsDepuis(depuis: string | null): Promise<LigneElement[]> {
    const tout: LigneElement[] = []
    const page = 500
    let curseur: { m: string; id: string } | null = null
    for (;;) {
      const c = curseur
      const d = await appel(() => {
        let q = sb().from('elements').select(COLONNES_ELEMENT).order('maj_serveur').order('id')
        if (c) q = q.or(`maj_serveur.gt."${c.m}",and(maj_serveur.eq."${c.m}",id.gt.${c.id})`)
        else if (depuis) q = q.gte('maj_serveur', depuis)
        return q.limit(page)
      })
      const lot = (d ?? []) as unknown as LigneElement[]
      tout.push(...lot)
      if (lot.length < page) return tout
      const der = lot[lot.length - 1]
      curseur = { m: der.maj_serveur!, id: der.id }
    }
  }

  async element(id: string): Promise<LigneElement | null> {
    const d = await appel(() => sb().from('elements').select(COLONNES_ELEMENT).eq('id', id).maybeSingle())
    return (d as LigneElement | null) ?? null
  }

  private ligne(l: LigneElement) {
    const { maj_serveur: _ignore, ...reste } = l
    void _ignore
    return { ...reste, user_id: this.userId }
  }

  /** Insertion : 'conflit' si la clé existe déjà (code 23505). */
  private async essai(f: () => PromiseLike<{ error: { message: string; code?: string } | null }>): Promise<'ok' | 'conflit'> {
    try {
      const r = await f()
      if (r.error) {
        if (r.error.code === '23505') return 'conflit'
        if (estReseau(r.error)) throw new HorsLigne()
        throw new Error(`Erreur serveur (${r.error.code ?? 'inconnue'})`)
      }
      return 'ok'
    } catch (e) {
      if (e instanceof HorsLigne || estReseau(e)) throw new HorsLigne()
      throw e
    }
  }

  async inserer(l: LigneElement): Promise<'ok' | 'conflit'> {
    return this.essai(() => sb().from('elements').insert(this.ligne(l)))
  }

  async mettreAJour(l: LigneElement, versionAttendue: number): Promise<'ok' | 'conflit'> {
    const d = await appel(() =>
      sb().from('elements').update(this.ligne(l)).eq('id', l.id).eq('version', versionAttendue).select('id'),
    )
    return (d as unknown[]).length === 1 ? 'ok' : 'conflit'
  }

  async historique(elementId: string): Promise<LigneHistorique[]> {
    const d = await appel(() => sb().from('historique').select('id,element_id,version,contenu,iv,cree_le,maj_serveur').eq('element_id', elementId))
    return (d ?? []) as LigneHistorique[]
  }

  async insererHistorique(hs: LigneHistorique[]): Promise<void> {
    if (!hs.length) return
    const lignes = hs.map(({ maj_serveur: _m, ...h }) => ({ ...h, user_id: this.userId }))
    await appel(() => sb().from('historique').upsert(lignes, { onConflict: 'id', ignoreDuplicates: true }))
  }

  async supprimerHistorique(ids: string[]): Promise<void> {
    if (!ids.length) return
    await appel(() => sb().from('historique').delete().in('id', ids))
  }
}
