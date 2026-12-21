// Conversions entre octets, texte et Base64. Aucune dépendance.

const enc = new TextEncoder()
const dec = new TextDecoder('utf-8', { fatal: true })

export function texteVersOctets(s: string): Uint8Array {
  return enc.encode(s)
}

export function octetsVersTexte(o: Uint8Array): string {
  return dec.decode(o)
}

export function versBase64(o: Uint8Array): string {
  let s = ''
  for (let i = 0; i < o.length; i += 0x8000) {
    s += String.fromCharCode(...o.subarray(i, i + 0x8000))
  }
  return btoa(s)
}

export function depuisBase64(b: string): Uint8Array {
  const s = atob(b)
  const o = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i)
  return o
}

export function aleatoire(n: number): Uint8Array {
  const o = new Uint8Array(n)
  crypto.getRandomValues(o)
  return o
}

/** Écrase un tableau d'octets (meilleur effort : le moteur JS peut garder des copies). */
export function effacer(o: Uint8Array | null | undefined): void {
  if (o) o.fill(0)
}

// Base32 de Crockford : pas de I, L, O, U ; lecture tolérante (i/l → 1, o → 0).
const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

export function versBase32(o: Uint8Array): string {
  let bits = 0
  let val = 0
  let out = ''
  for (const b of o) {
    val = (val << 8) | b
    bits += 8
    while (bits >= 5) {
      out += B32[(val >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31]
  return out
}

export function depuisBase32(s: string, longueur: number): Uint8Array {
  const propre = s
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0')
  const o = new Uint8Array(longueur)
  let bits = 0
  let val = 0
  let i = 0
  for (const c of propre) {
    const v = B32.indexOf(c)
    if (v < 0) throw new Error('caractere')
    val = ((val << 5) | v) & 0xffff
    bits += 5
    if (bits >= 8) {
      if (i >= longueur) throw new Error('longueur')
      o[i++] = (val >>> (bits - 8)) & 0xff
      bits -= 8
    }
  }
  if (i !== longueur) throw new Error('longueur')
  return o
}
