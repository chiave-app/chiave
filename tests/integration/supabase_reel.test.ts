// Tests de recette 3, 10 et 11 sur le VRAI projet Supabase, avec deux comptes de test fictifs.
// Lancer : npm run test:reel (variables VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY,
// CHIAVE_TEST_A_EMAIL, CHIAVE_TEST_A_MDP, CHIAVE_TEST_B_EMAIL, CHIAVE_TEST_B_MDP).
// La MFA TOTP des comptes de test est enrôlée pour le test puis retirée à la fin.
import 'fake-indexeddb/auto'
import { createHmac } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { Session } from '../../src/coffre'
import { DistantSupabase, sb } from '../../src/donnees/supabase'
import { StockageLocal } from '../../src/donnees/local'
import { contenuVide, type Contenu } from '../../src/donnees/types'

Object.defineProperty(globalThis.navigator, 'onLine', { value: true, configurable: true })

const URL = process.env.VITE_SUPABASE_URL ?? ''
const CLE = process.env.VITE_SUPABASE_ANON_KEY ?? ''
const A = { email: process.env.CHIAVE_TEST_A_EMAIL ?? '', mdp: process.env.CHIAVE_TEST_A_MDP ?? '' }
const B = { email: process.env.CHIAVE_TEST_B_EMAIL ?? '', mdp: process.env.CHIAVE_TEST_B_MDP ?? '' }
const MAITRE = 'TEST phrase maitre fictive integration 2026'
const SECRETS = ['TEST Banque Integration', 'integration.exemple.test', 'TEST-utilisateur-integ', 'TEST-mdp-integ-9b2']

function totp(secretBase32: string): string {
  const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const c of secretBase32.replace(/=+$/, '').toUpperCase()) bits += alpha.indexOf(c).toString(2).padStart(5, '0')
  const cle = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))
  const compteur = Buffer.alloc(8)
  compteur.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)))
  const h = createHmac('sha1', cle).update(compteur).digest()
  const o = h[h.length - 1] & 15
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

/** Connexion e-mail + mot de passe, puis MFA TOTP enrôlée pour le test : session aal2. */
async function connecter(c: SupabaseClient, compte: { email: string; mdp: string }, mfa = true): Promise<string> {
  const { data, error } = await c.auth.signInWithPassword({ email: compte.email, password: compte.mdp })
  if (error) throw new Error(`Connexion refusée pour ${compte.email} : ${error.message}`)
  if (!mfa) return data.user.id
  const { data: f } = await c.auth.mfa.listFactors()
  for (const x of f?.all ?? []) if (x.status !== 'verified') await c.auth.mfa.unenroll({ factorId: x.id })
  if ((f?.totp ?? []).length) throw new Error(`Le compte ${compte.email} a déjà un facteur TOTP : le retirer dans Supabase.`)
  const { data: e, error: ee } = await c.auth.mfa.enroll({ factorType: 'totp', friendlyName: `test-${Date.now()}` })
  if (ee) throw ee
  const { error: ev } = await c.auth.mfa.challengeAndVerify({ factorId: e.id, code: totp(e.totp.secret) })
  if (ev) throw ev
  return data.user.id
}

async function retirerMfa(c: SupabaseClient) {
  const { data: f } = await c.auth.mfa.listFactors()
  for (const x of f?.all ?? []) await c.auth.mfa.unenroll({ factorId: x.id })
  await c.auth.signOut({ scope: 'local' })
}

function ident(titre: string, mdp: string): Contenu {
  return { ...contenuVide(), titre, urls: [`https://${SECRETS[1]}`], valeurs: { utilisateur: SECRETS[2], motDePasse: mdp } }
}

const pret = URL.startsWith('https://') && CLE && A.email && B.email
const client = (): SupabaseClient => createClient(URL, CLE, { auth: { persistSession: false, autoRefreshToken: false } })

describe.skipIf(!pret)('recette sur le vrai projet Supabase', () => {
  let idA = ''
  let idB = ''
  let clientB: SupabaseClient
  let n = 0
  const appareil = async () => new Session(await StockageLocal.ouvrir(`reel-${Date.now()}-${++n}`), new DistantSupabase(idA), idA)

  beforeAll(async () => {
    idA = await connecter(sb(), A)
    clientB = client()
    idB = await connecter(clientB, B)
  }, 60000)

  afterAll(async () => {
    await retirerMfa(sb()).catch(() => undefined)
    await retirerMfa(clientB).catch(() => undefined)
  })

  it('3 · coffre créé et synchronisé : rien de lisible en clair sur le serveur', async () => {
    const a = await appareil()
    if (await a.charger()) await a.deverrouiller(MAITRE)
    else await a.creer(MAITRE)
    await a.enregistrer({ type: 'identifiant', contenu: ident(SECRETS[0], SECRETS[3]) })
    const bilan = await a.synchroniser()
    expect(bilan?.erreurs ?? 0).toBe(0)
    expect(await a.enAttente()).toBe(0)
    const tout: unknown[] = []
    for (const t of ['coffre', 'elements', 'historique']) {
      const { data, error } = await sb().from(t).select('*')
      expect(error).toBeNull()
      tout.push(...(data ?? []))
    }
    expect(tout.length).toBeGreaterThan(1)
    const brut = JSON.stringify(tout)
    for (const s of [...SECRETS, MAITRE, 'Banque', 'exemple']) expect(brut).not.toContain(s)
  })

  it('10 · deuxième appareil : modification en attente, puis envoyée et reçue de l’autre côté', async () => {
    const a = await appareil()
    await a.charger()
    await a.deverrouiller(MAITRE)
    const b = await appareil()
    await b.charger()
    await b.deverrouiller(MAITRE)
    const e = b.elements.find((x) => x.contenu.titre === SECRETS[0])!
    expect(e).toBeTruthy()
    // Modification faite sans synchroniser (comme hors ligne) : elle reste en file.
    await b.enregistrer({ ...e, contenu: { ...e.contenu, notes: 'TEST modifiée sur le second appareil' } })
    expect(await b.enAttente()).toBe(1)
    await b.synchroniser()
    expect(await b.enAttente()).toBe(0)
    await a.synchroniser()
    expect(a.element(e.id)?.contenu.notes).toBe('TEST modifiée sur le second appareil')
    expect((await a.historique(e.id)).length).toBeGreaterThan(0)
  })

  it('11 · le compte B ne voit, ne modifie, ne crée et ne supprime rien chez A', async () => {
    for (const t of ['coffre', 'elements', 'historique']) {
      const { data } = await clientB.from(t).select('*').eq('user_id', idA)
      expect(data ?? []).toHaveLength(0)
    }
    const maj = await clientB.from('coffre').update({ compteur: 999 }).eq('user_id', idA).select('user_id')
    expect(maj.data ?? []).toHaveLength(0)
    const majE = await clientB.from('elements').update({ contenu: 'PIRATE' }).eq('user_id', idA).select('id')
    expect(majE.data ?? []).toHaveLength(0)
    const ins = await clientB.from('elements').insert({ id: crypto.randomUUID(), user_id: idA, type: 'note', id_cle: crypto.randomUUID(), contenu: 'X', iv: 'X', version: 1 })
    expect(ins.error).not.toBeNull()
    const sup = await clientB.from('elements').delete().eq('user_id', idA).select('id')
    expect(sup.error).not.toBeNull()
    // Ce que A voit n'a pas changé.
    const { data: coffreA } = await sb().from('coffre').select('compteur').eq('user_id', idA).single()
    expect(coffreA?.compteur).not.toBe(999)
  })

  it('11 · sans MFA validée (aal1), même son propre compte ne lit rien', async () => {
    const c = client()
    await connecter(c, B, false)
    for (const t of ['coffre', 'elements', 'historique']) {
      const { data } = await c.from(t).select('*')
      expect(data ?? []).toHaveLength(0)
    }
    const { data } = await c.from('elements').select('*').eq('user_id', idA)
    expect(data ?? []).toHaveLength(0)
    await c.auth.signOut({ scope: 'local' })
  })

  it('serveur : une version d’élément ou un compteur qui recule est refusé', async () => {
    const { data: el } = await sb().from('elements').select('id,version').eq('user_id', idA).limit(1).single()
    const recul = await sb().from('elements').update({ version: 1 }).eq('user_id', idA).eq('id', el!.id).select('id')
    if (el!.version > 1) expect(recul.error).not.toBeNull()
    const { data: c } = await sb().from('coffre').select('compteur').eq('user_id', idA).single()
    const reculC = await sb().from('coffre').update({ compteur: 0 }).eq('user_id', idA).select('user_id')
    expect(reculC.error).not.toBeNull()
    expect(c!.compteur).toBeGreaterThanOrEqual(1)
  })
})
