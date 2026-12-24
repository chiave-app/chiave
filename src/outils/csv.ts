// Lecture et écriture CSV (RFC 4180 : guillemets doublés, retours à la ligne dans les champs).

export function lireCsv(texte: string): string[][] {
  const t = texte.replace(/^\uFEFF/, '')
  const lignes: string[][] = []
  let ligne: string[] = []
  let champ = ''
  let guillemets = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (guillemets) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          champ += '"'
          i++
        } else guillemets = false
      } else champ += c
    } else if (c === '"') guillemets = true
    else if (c === ',') {
      ligne.push(champ)
      champ = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++
      ligne.push(champ)
      champ = ''
      if (ligne.length > 1 || ligne[0] !== '') lignes.push(ligne)
      ligne = []
    } else champ += c
  }
  if (champ !== '' || ligne.length) {
    ligne.push(champ)
    if (ligne.length > 1 || ligne[0] !== '') lignes.push(ligne)
  }
  return lignes
}

// Les valeurs sont écrites telles quelles (un mot de passe commençant par « = » doit rester
// intact pour être réimporté) : l'écran d'export déconseille d'ouvrir le fichier dans un tableur.
function cellule(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
}

export function ecrireCsv(lignes: string[][]): string {
  return lignes.map((l) => l.map(cellule).join(',')).join('\r\n') + '\r\n'
}
