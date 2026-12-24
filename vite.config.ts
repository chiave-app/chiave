import { defineConfig, loadEnv, type Plugin } from 'vite'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }

/**
 * Content-Security-Policy stricte, injectée au build (en développement, Vite a besoin de styles
 * en ligne). Aucune source externe hors Supabase et l'API de Have I Been Pwned.
 * 'wasm-unsafe-eval' autorise seulement la compilation du module WebAssembly d'Argon2id.
 */
function csp(supabaseUrl: string): Plugin {
  const connect = ["'self'", 'https://api.pwnedpasswords.com']
  if (supabaseUrl.startsWith('https://')) {
    const u = new URL(supabaseUrl)
    connect.push(u.origin, `wss://${u.host}`)
  }
  const politique = [
    "default-src 'none'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src ${connect.join(' ')}`,
    "manifest-src 'self'",
    "worker-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
    "require-trusted-types-for 'script'",
    "trusted-types chiave",
  ].join('; ')
  return {
    name: 'chiave-csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) =>
        html.replace(
          '<meta charset="UTF-8" />',
          `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${politique}" />\n    <meta name="referrer" content="no-referrer" />`,
        ),
    },
  }
}

/**
 * Service worker généré après l'écriture des fichiers : liste des fichiers de cette version et
 * empreinte SHA-256 de chacun. Le service worker refuse de servir un fichier dont l'empreinte ne
 * correspond pas (cache modifié par un autre script de la même origine, réponse altérée).
 */
function serviceWorker(): Plugin {
  let sortie = 'dist'
  return {
    name: 'chiave-sw',
    apply: 'build',
    configResolved(c) {
      sortie = resolve(c.root, c.build.outDir)
    },
    closeBundle() {
      const fichiers = lister(sortie).filter((f) => !f.endsWith('.map') && f !== 'sw.js')
      const empreintes: Record<string, string> = {}
      for (const f of fichiers) {
        const h = createHash('sha256').update(readFileSync(join(sortie, f))).digest('base64')
        empreintes[f === 'index.html' ? './' : f] = h
      }
      const version = createHash('sha256').update(JSON.stringify(empreintes) + pkg.version).digest('hex').slice(0, 12)
      const code = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8')
        .replace('__VERSION_SW__', version)
        .replace('__EMPREINTES__', JSON.stringify(empreintes))
      writeFileSync(join(sortie, 'sw.js'), code)
    },
  }
}

function lister(dossier: string, prefixe = ''): string[] {
  return readdirSync(join(dossier, prefixe), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? lister(dossier, join(prefixe, e.name)) : [join(prefixe, e.name).split(sep).join('/')],
  )
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  return {
    base: '/chiave/',
    define: { __VERSION__: JSON.stringify(pkg.version) },
    plugins: [csp(env.VITE_SUPABASE_URL ?? ''), serviceWorker()],
    build: {
      target: 'es2022',
      sourcemap: false,
      assetsInlineLimit: 0,
      chunkSizeWarningLimit: 2000,
    },
  }
})
