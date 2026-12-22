import { describe, expect, it } from 'vitest'
import {
  AAD,
  KDF_MINIMUM,
  chiffrerJson,
  dechiffrerJson,
  deriverCleExport,
  deriverKekMaitre,
  verifierParametres,
} from '../../src/crypto/crypto'
import { depuisBase64, versBase64, aleatoire, versBase32, depuisBase32 } from '../../src/crypto/encodage'
import {
  CoffreAltere,
  MotDePasseIncorrect,
  rotationCoffre,
  changerMotDePasse,
  creerCoffre,
  ouvrirParMotDePasse,
  ouvrirParSecours,
  regenererSecours,
} from '../../src/crypto/cles_coffre'
import { formaterCleSecours, lireCleSecours } from '../../src/crypto/secours'

const MDP = 'TEST cheval agrafe sommet lagune 42'

describe('chiffrement authentifié', () => {
  it('chiffre puis déchiffre', async () => {
    const { cleCoffre } = await creerCoffre('u1', MDP)
    const c = await chiffrerJson(cleCoffre, { titre: 'TEST', n: 1 }, AAD.element('a', 'note', 1))
    expect(await dechiffrerJson(cleCoffre, c, AAD.element('a', 'note', 1))).toEqual({ titre: 'TEST', n: 1 })
    expect(c.ct).not.toContain('TEST')
  })

  it('utilise un IV différent à chaque chiffrement', async () => {
    const { cleCoffre } = await creerCoffre('u1', MDP)
    const ivs = new Set<string>()
    for (let i = 0; i < 200; i++) {
      const c = await chiffrerJson(cleCoffre, 'meme contenu', 'x')
      expect(depuisBase64(c.iv).length).toBe(12)
      ivs.add(c.iv)
    }
    expect(ivs.size).toBe(200)
  })

  it('refuse une donnée altérée (tag GCM)', async () => {
    const { cleCoffre } = await creerCoffre('u1', MDP)
    const c = await chiffrerJson(cleCoffre, { s: 'secret' }, 'x')
    const o = depuisBase64(c.ct)
    o[3] ^= 1
    await expect(dechiffrerJson(cleCoffre, { iv: c.iv, ct: versBase64(o) }, 'x')).rejects.toThrow()
    const iv = depuisBase64(c.iv)
    iv[0] ^= 1
    await expect(dechiffrerJson(cleCoffre, { iv: versBase64(iv), ct: c.ct }, 'x')).rejects.toThrow()
  })

  it('refuse un chiffré déplacé vers un autre élément (AAD)', async () => {
    const { cleCoffre } = await creerCoffre('u1', MDP)
    const c = await chiffrerJson(cleCoffre, 'x', AAD.element('a', 'identifiant', 2))
    await expect(dechiffrerJson(cleCoffre, c, AAD.element('b', 'identifiant', 2))).rejects.toThrow()
    await expect(dechiffrerJson(cleCoffre, c, AAD.element('a', 'note', 2))).rejects.toThrow()
    // Une ancienne version ne peut pas être présentée comme une version plus récente.
    await expect(dechiffrerJson(cleCoffre, c, AAD.element('a', 'identifiant', 3))).rejects.toThrow()
  })

  it('complète les chiffrés par paliers de 256 octets', async () => {
    const { cleCoffre } = await creerCoffre('u1', MDP)
    const court = await chiffrerJson(cleCoffre, { s: 'a' }, 'x')
    const long = await chiffrerJson(cleCoffre, { s: 'a'.repeat(200) }, 'x')
    expect(depuisBase64(court.ct).length).toBe(256 + 16)
    expect(depuisBase64(long.ct).length).toBe(256 + 16)
    expect(await dechiffrerJson(cleCoffre, long, 'x')).toEqual({ s: 'a'.repeat(200) })
  })

  it('ne rend pas la clé de session extractible', async () => {
    const { cleCoffre } = await creerCoffre('u1', MDP)
    expect(cleCoffre.extractable).toBe(false)
    await expect(crypto.subtle.exportKey('raw', cleCoffre)).rejects.toThrow()
  })
})

describe('Argon2id', () => {
  it('refuse des paramètres inférieurs au minimum', () => {
    expect(() => verifierParametres({ ...KDF_MINIMUM, memoireKio: 1024 })).toThrow()
    expect(() => verifierParametres({ ...KDF_MINIMUM, iterations: 1 })).toThrow()
    expect(() => verifierParametres(KDF_MINIMUM)).not.toThrow()
  })

  it('est déterministe et sensible au sel et à la normalisation NFC', async () => {
    const sel = aleatoire(16)
    const k1 = await deriverCleExport('café', sel, KDF_MINIMUM)
    const k2 = await deriverCleExport('cafe\u0301', sel, KDF_MINIMUM) // é décomposé
    const c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: new Uint8Array(12) }, k1, new Uint8Array([1, 2, 3]))
    const d = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(12) }, k2, c)
    expect(new Uint8Array(d)).toEqual(new Uint8Array([1, 2, 3]))
    const k3 = await deriverCleExport('café', aleatoire(16), KDF_MINIMUM)
    await expect(crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(12) }, k3, c)).rejects.toThrow()
  })

  it('limite la KEK maître à l’enveloppement et plafonne les paramètres', async () => {
    const k = await deriverKekMaitre('café', aleatoire(16), KDF_MINIMUM)
    expect(k.usages.sort()).toEqual(['unwrapKey', 'wrapKey'])
    expect(() => verifierParametres({ ...KDF_MINIMUM, memoireKio: 1048576 })).toThrow()
    expect(() => verifierParametres({ ...KDF_MINIMUM, iterations: 11 })).toThrow()
  })

  it('stocke les paramètres avec le coffre', async () => {
    const { ligne } = await creerCoffre('u1', MDP)
    expect(ligne.kdf).toEqual({ algo: 'argon2id', memoireKio: 65536, iterations: 3, parallelisme: 1 })
    expect(depuisBase64(ligne.sel).length).toBe(16)
  })
})

describe('enveloppe de clés', () => {
  it('ouvre avec le bon mot de passe et refuse le mauvais', async () => {
    const { ligne, cleCoffre } = await creerCoffre('u1', MDP)
    const c = await chiffrerJson(cleCoffre, 'donnée', 'x')
    const k = await ouvrirParMotDePasse(ligne, MDP)
    expect(await dechiffrerJson(k, c, 'x')).toBe('donnée')
    await expect(ouvrirParMotDePasse(ligne, MDP + '!')).rejects.toBeInstanceOf(MotDePasseIncorrect)
  })

  it('refuse des paramètres affaiblis par le serveur', async () => {
    const { ligne } = await creerCoffre('u1', MDP)
    await expect(ouvrirParMotDePasse({ ...ligne, kdf: { ...ligne.kdf, memoireKio: 8 } }, MDP)).rejects.toThrow()
  })

  it('change le mot de passe sans rechiffrer les éléments', async () => {
    const { ligne, cleCoffre } = await creerCoffre('u1', MDP)
    const c = await chiffrerJson(cleCoffre, 'donnée', 'x')
    const ext = await ouvrirParMotDePasse(ligne, MDP, true)
    const l2 = await changerMotDePasse(ligne, ext, 'TEST nouveau mot de passe tres long 7')
    await expect(ouvrirParMotDePasse(l2, MDP)).rejects.toBeInstanceOf(MotDePasseIncorrect)
    const k = await ouvrirParMotDePasse(l2, 'TEST nouveau mot de passe tres long 7')
    expect(await dechiffrerJson(k, c, 'x')).toBe('donnée')
    // Le kit de secours reste valable.
    expect(l2.cle_secours).toBe(ligne.cle_secours)
  })

  it('ouvre avec la clé de secours, puis refuse l’ancien kit après régénération', async () => {
    const { ligne, cleCoffre, cleSecours } = await creerCoffre('u1', MDP)
    const c = await chiffrerJson(cleCoffre, 'donnée', 'x')
    const texte = await formaterCleSecours(cleSecours)
    const relue = await lireCleSecours(texte.toLowerCase().replace(/-/g, ' '))
    const k = await ouvrirParSecours(ligne, relue)
    expect(await dechiffrerJson(k, c, 'x')).toBe('donnée')
    const ext = await ouvrirParMotDePasse(ligne, MDP, true)
    const { ligne: l2, cleSecours: nouvelle } = await regenererSecours(ligne, ext)
    await expect(ouvrirParSecours(l2, relue)).rejects.toThrow()
    const k2 = await ouvrirParSecours(l2, nouvelle)
    expect(await dechiffrerJson(k2, c, 'x')).toBe('donnée')
  })

  it('authentifie le compteur et refuse une enveloppe rejouée ou modifiée', async () => {
    const { ligne } = await creerCoffre('u1', MDP)
    const ext = await ouvrirParMotDePasse(ligne, MDP, true)
    const l2 = await changerMotDePasse(ligne, ext, 'TEST nouveau mot de passe tres long 7')
    expect(l2.compteur).toBe(2)
    // Ancienne ligne présentée avec un compteur plus grand : le vérificateur ne correspond plus.
    await expect(ouvrirParMotDePasse({ ...ligne, compteur: 5 }, MDP)).rejects.toBeInstanceOf(CoffreAltere)
    // Ancienne ligne intacte, mais compteur inférieur au plus grand déjà vu : refusée.
    await expect(ouvrirParMotDePasse(ligne, MDP, false, 2)).rejects.toBeInstanceOf(CoffreAltere)
    // Paramètres changés (même valides) : refusés.
    await expect(ouvrirParMotDePasse({ ...ligne, kdf: { ...ligne.kdf, iterations: 4 } }, MDP)).rejects.toThrow()
    // Enveloppe de secours d'une autre version : refusée.
    const { ligne: l3 } = await regenererSecours(l2, await ouvrirParMotDePasse(l2, 'TEST nouveau mot de passe tres long 7', true))
    await expect(ouvrirParMotDePasse({ ...l3, cle_secours: ligne.cle_secours, iv_secours: ligne.iv_secours, sel_secours: ligne.sel_secours }, 'TEST nouveau mot de passe tres long 7')).rejects.toBeInstanceOf(CoffreAltere)
  })

  it('rotation : nouvelle clé, l’ancien kit et l’ancienne enveloppe n’ouvrent plus les nouvelles données', async () => {
    const { ligne, cleSecours } = await creerCoffre('u1', MDP)
    const r = await rotationCoffre(ligne, MDP)
    expect(r.ligne.id_cle).not.toBe(ligne.id_cle)
    expect(r.ligne.compteur).toBe(2)
    const c = await chiffrerJson(r.cleCoffre, 'nouvelle donnée', 'x')
    const ancienne = await ouvrirParSecours(ligne, cleSecours)
    await expect(dechiffrerJson(ancienne, c, 'x')).rejects.toThrow()
    await expect(ouvrirParSecours(r.ligne, cleSecours)).rejects.toThrow()
    const k = await ouvrirParMotDePasse(r.ligne, MDP)
    expect(await dechiffrerJson(k, c, 'x')).toBe('nouvelle donnée')
  })

  it('refuse une enveloppe échangée avec une autre', async () => {
    const { ligne } = await creerCoffre('u1', MDP)
    const melange = { ...ligne, cle_mm: ligne.cle_secours, iv_mm: ligne.iv_secours }
    await expect(ouvrirParMotDePasse(melange, MDP)).rejects.toThrow()
  })
})

describe('clé de secours', () => {
  it('se formate en 14 groupes de 4 et détecte une faute de frappe', async () => {
    const cle = aleatoire(32)
    const t = await formaterCleSecours(cle)
    expect(t.split('-')).toHaveLength(14)
    expect(await lireCleSecours(t)).toEqual(cle)
    const faux = (t[0] === 'A' ? 'B' : 'A') + t.slice(1)
    await expect(lireCleSecours(faux)).rejects.toThrow()
  })

  it('base32 aller-retour', () => {
    for (let i = 0; i < 50; i++) {
      const o = aleatoire(32)
      expect(depuisBase32(versBase32(o), 32)).toEqual(o)
    }
  })
})
