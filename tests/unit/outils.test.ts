import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { genererMotDePasse, genererPhrase, entierAleatoire, OPTIONS_MDP_DEFAUT, jeuxActifs } from '../../src/outils/generateur'
import { MOTS_FR } from '../../src/data/mots_fr'
import { lireCsv, ecrireCsv } from '../../src/outils/csv'
import { detecter, depuisCsv, depuisBitwarden, compterTotpIcloud } from '../../src/outils/importer'
import { exporterChiffre, lireExportChiffre, exporterCsv } from '../../src/outils/exporter'
import { diagnostiquer, fuites, reutilises } from '../../src/outils/sante'
import { evaluer, maitreAcceptable } from '../../src/outils/force'
import { Session } from '../../src/coffre'
import { StockageLocal } from '../../src/donnees/local'
import { elementsDemo, MOT_DE_PASSE_DEMO } from '../../src/outils/demo'

let n = 0
async function coffreDemo() {
  const s = new Session(await StockageLocal.ouvrir(`outils-${++n}`), null, 'demo')
  await s.creer(MOT_DE_PASSE_DEMO)
  return s
}

describe('générateur', () => {
  it('respecte longueurs et types', () => {
    for (const longueur of [12, 20, 37, 64]) {
      for (let i = 0; i < 50; i++) {
        const m = genererMotDePasse({ ...OPTIONS_MDP_DEFAUT, longueur })
        expect(m).toHaveLength(longueur)
        expect(m).toMatch(/[a-z]/)
        expect(m).toMatch(/[A-Z]/)
        expect(m).toMatch(/[0-9]/)
        expect(m).toMatch(/[^a-zA-Z0-9]/)
        expect(m).not.toMatch(/[Il1O0o]/)
      }
    }
    const chiffres = genererMotDePasse({ ...OPTIONS_MDP_DEFAUT, minuscules: false, majuscules: false, symboles: false, longueur: 30 })
    expect(chiffres).toMatch(/^[2-9]{30}$/)
    expect(genererMotDePasse({ ...OPTIONS_MDP_DEFAUT, longueur: 5 })).toHaveLength(12)
    expect(genererMotDePasse({ ...OPTIONS_MDP_DEFAUT, longueur: 99 })).toHaveLength(64)
    expect(() => genererMotDePasse({ ...OPTIONS_MDP_DEFAUT, minuscules: false, majuscules: false, chiffres: false, symboles: false })).toThrow()
    expect(jeuxActifs({ ...OPTIONS_MDP_DEFAUT, sansAmbigus: false }).join('')).toContain('l')
  })

  it('phrase de passe : nombre de mots, séparateur, mots de la liste', () => {
    const p = genererPhrase({ mots: 6, separateur: '.', majuscule: false, chiffre: false })
    const mots = p.split('.')
    expect(mots).toHaveLength(6)
    for (const m of mots) expect(MOTS_FR).toContain(m)
    const q = genererPhrase({ mots: 5, separateur: ' ', majuscule: true, chiffre: true })
    expect(q.split(' ')).toHaveLength(5)
    expect(q).toMatch(/\d/)
    expect(q.split(' ').every((m) => /^[A-Z]/.test(m))).toBe(true)
    expect(new Set(MOTS_FR).size).toBe(2048)
  })

  it('tirage uniforme sans biais grossier', () => {
    const c = new Array(6).fill(0)
    for (let i = 0; i < 60000; i++) c[entierAleatoire(6)]++
    for (const x of c) expect(Math.abs(x - 10000)).toBeLessThan(500)
  })
})

describe('robustesse', () => {
  it('refuse un mot de passe maître faible et accepte une phrase de 6 mots', async () => {
    expect(maitreAcceptable('motdepasse', await evaluer('motdepasse'))).toBe(false)
    expect(maitreAcceptable('Azerty123456!!', await evaluer('Azerty123456!!'))).toBe(false)
    const p = genererPhrase({ mots: 6, separateur: '-', majuscule: false, chiffre: false })
    expect(maitreAcceptable(p, await evaluer(p))).toBe(true)
  })
})

describe('CSV et import', () => {
  it('lit les guillemets, virgules et retours à la ligne', () => {
    const t = ecrireCsv([['a', 'b,c', 'd"e', 'f\ng'], ['=1+1', '', '', '']])
    expect(lireCsv(t)).toEqual([['a', 'b,c', 'd"e', 'f\ng'], ['=1+1', '', '', '']])
  })

  it('importe un CSV Chrome fictif de 300 lignes', async () => {
    const lignes = [['name', 'url', 'username', 'password', 'note']]
    for (let i = 0; i < 300; i++) lignes.push([`Site ${i}`, `https://site${i}.example.com/login`, `user${i}`, `TEST-mdp-${i},"x"`, i % 7 ? '' : 'note\nmultiligne'])
    const d = detecter(ecrireCsv(lignes))
    expect(d.format).toBe('chrome')
    const els = depuisCsv(d.lignes, d.correspondance)
    expect(els).toHaveLength(300)
    expect(els[42].contenu).toMatchObject({ titre: 'Site 42', urls: ['https://site42.example.com/login'], valeurs: { utilisateur: 'user42', motDePasse: 'TEST-mdp-42,"x"' } })
    const s = await coffreDemo()
    expect(await s.enregistrerLot(els)).toBe(300)
    s.verrouiller()
    await s.charger()
    await s.deverrouiller(MOT_DE_PASSE_DEMO)
    expect(s.elements).toHaveLength(300)
  })

  it('reconnaît iCloud et compte les codes TOTP non importés', () => {
    const t = 'Title,URL,Username,Password,Notes,OTPAuth\nSite,https://a.example.com,u,p,,otpauth://totp/x\nB,https://b.example.com,u2,p2,n,\n'
    const d = detecter(t)
    expect(d.format).toBe('icloud')
    expect(depuisCsv(d.lignes, d.correspondance)[1].contenu.notes).toBe('n')
    expect(compterTotpIcloud(d.entetes, d.lignes)).toBe(1)
  })

  it('CSV générique : correspondance devinée puis modifiable', () => {
    const d = detecter('Site;x\nNom,Adresse,Identifiant,Mot de passe\nA,https://a.example.com,ua,pa\n'.split('\n').slice(1).join('\n'))
    expect(d.format).toBe('generique')
    expect(d.correspondance).toMatchObject({ titre: 0, url: 1, utilisateur: 2, motDePasse: 3 })
    const e = depuisCsv(d.lignes, { titre: 2, motDePasse: 3 })
    expect(e[0].contenu.titre).toBe('ua')
    expect(e[0].contenu.urls).toEqual([])
  })

  it('importe un JSON Bitwarden non chiffré et refuse un export chiffré', () => {
    const bw = {
      encrypted: false,
      folders: [{ id: 'f1', name: 'Perso' }],
      items: [
        { type: 1, name: 'Site', folderId: 'f1', favorite: true, login: { username: 'u', password: 'p', uris: [{ uri: 'https://x.example.com' }], totp: 'JBSW' } },
        { type: 2, name: 'Note', notes: 'texte' },
        { type: 3, name: 'Carte', card: { cardholderName: 'A', number: '4111', expMonth: '3', expYear: '2030', code: '123' } },
      ],
    }
    const t = JSON.stringify(bw)
    expect(detecter(t).format).toBe('bitwarden')
    const r = depuisBitwarden(t)
    expect(r.totpIgnores).toBe(1)
    expect(r.elements.map((e) => e.type)).toEqual(['identifiant', 'note', 'carte'])
    expect(r.elements[0].contenu).toMatchObject({ dossier: 'Perso', favori: true, urls: ['https://x.example.com'] })
    expect(r.elements[2].contenu.valeurs.expiration).toBe('03/30')
    expect(() => detecter(JSON.stringify({ encrypted: true, items: [] }))).toThrow(/chiffré/)
  })
})

describe('export', () => {
  it('export chiffré puis restauration identique', async () => {
    const a = await coffreDemo()
    await a.enregistrerLot(elementsDemo())
    const e0 = a.elements[0]
    await a.archiver(a.elements[1].id)
    await a.mettreALaCorbeille(a.elements[2].id)
    const f = await exporterChiffre(a.elements, 'TEST mot de passe export')
    const texte = JSON.stringify(f)
    expect(texte).not.toContain(e0.contenu.titre)
    await expect(lireExportChiffre(texte, 'mauvais')).rejects.toThrow(/incorrect/)
    const lus = await lireExportChiffre(texte, 'TEST mot de passe export')
    const b = await coffreDemo()
    expect(await b.restaurerExport(lus)).toBe(30)
    const trier = (s: Session) =>
      s.elements
        // Les identifiants changent (restauration dans un autre coffre) ; le reste est identique.
        .map((e) => ({ type: e.type, contenu: e.contenu, archive: e.archive, corbeille: !!e.corbeille_le }))
        .sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)))
    expect(trier(b)).toEqual(trier(a))
    // Une seconde restauration ne change rien.
    expect(await b.restaurerExport(lus)).toBe(0)
  })

  it('export CSV en clair', async () => {
    const a = await coffreDemo()
    await a.enregistrerLot(elementsDemo().slice(0, 3))
    const t = exporterCsv(a.elements)
    expect(lireCsv(t)).toHaveLength(4)
    expect(t.split('\r\n')[0]).toBe('name,url,username,password,note,type,folder')
  })
})

describe('santé du coffre', () => {
  it('détecte faibles, réutilisés et anciens', async () => {
    const a = await coffreDemo()
    await a.enregistrerLot(elementsDemo())
    const d = await diagnostiquer(a.elements)
    const titres = (ids: Set<string>) => a.elements.filter((e) => ids.has(e.id)).map((e) => e.contenu.titre).sort()
    expect(titres(d.reutilises)).toEqual(['Boutique Mode', 'Club de sport', 'Forum Cuisine'])
    expect(titres(d.faibles)).toEqual(expect.arrayContaining(['Ancien Blog', 'Bibliothèque', 'Location Vacances', 'Wi-Fi bureau']))
    expect(titres(d.faibles)).not.toContain('Banque Exemple')
    expect(titres(d.anciens)).toEqual(['Ancien Blog', 'Fournisseur Énergie', 'Hébergeur Web'])
    expect(reutilises(a.elements.filter((e) => e.contenu.titre !== 'Club de sport')).size).toBe(2)
  })

  it('fuites : n’envoie que 5 caractères et lit la réponse', async () => {
    // SHA-1("password123") = CBFDAC6008F9CAB4083784CBD1874F76618D2A97
    let demande = ''
    const faux = (async (url: string, init: RequestInit) => {
      demande = url
      expect((init.headers as Record<string, string>)['Add-Padding']).toBe('true')
      return new Response('0000000000000000000000000000000000A:0\r\nC6008F9CAB4083784CBD1874F76618D2A97:2254650\r\n')
    }) as unknown as typeof fetch
    expect(await fuites('password123', faux)).toBe(2254650)
    expect(demande).toBe('https://api.pwnedpasswords.com/range/CBFDA')
    expect(await fuites('autre chose', async () => new Response('AAAA:1'))).toBe(0)
  })
})
