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

const COLONNES_ELEMENT = 'id,type,contenu,iv,version,cree_le,modifie_le,archive,corbeille_le,supprime,maj_serveur'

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

  async ecrireCoffre(l: LigneCoffre): Promise<void> {
    await appel(() => sb().from('coffre').upsert({ ...l, user_id: this.userId }))
  }

  async elementsDepuis(depuis: string | null): Promise<LigneElement[]> {
    const tout: LigneElement[] = []
    const page = 500
    for (let debut = 0; ; debut += page) {
      const d = await appel(() => {
        let q = sb().from('elements').select(COLONNES_ELEMENT).order('maj_serveur').order('id')
        if (depuis) q = q.gte('maj_serveur', depuis)
        return q.range(debut, debut + page - 1)
      })
      const lot = (d ?? []) as LigneElement[]
      tout.push(...lot)
      if (lot.length < page) return tout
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

  async inserer(l: LigneElement): Promise<'ok' | 'conflit'> {
    try {
      const r = await sb().from('elements').insert(this.ligne(l))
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

  async mettreAJour(l: LigneElement, versionAttendue: number): Promise<'ok' | 'conflit'> {
    const d = await appel(() =>
      sb().from('elements').update(this.ligne(l)).eq('id', l.id).eq('version', versionAttendue).select('id'),
    )
    return (d as unknown[]).length === 1 ? 'ok' : 'conflit'
  }

  async historique(elementId: string): Promise<LigneHistorique[]> {
    const d = await appel(() => sb().from('historique').select('id,element_id,contenu,iv,cree_le,maj_serveur').eq('element_id', elementId))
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
