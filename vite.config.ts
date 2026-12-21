import { defineConfig, loadEnv, type Plugin } from 'vite'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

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

/** Service worker généré au build : met en cache les fichiers de cette version (hors ligne). */
function serviceWorker(): Plugin {
  return {
    name: 'chiave-sw',
    apply: 'build',
    generateBundle(_, bundle) {
      const fichiers = Object.keys(bundle).filter((f) => !f.endsWith('.map'))
      const statiques = ['manifest.webmanifest', 'icone.svg', 'icone-192.png', 'icone-512.png', 'apple-touch-icon.png']
      const liste = ['./', ...fichiers.filter((f) => f !== 'index.html'), ...statiques]
      const version = createHash('sha256').update(fichiers.sort().join('|') + pkg.version).digest('hex').slice(0, 12)
      const code = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8')
        .replace('__VERSION_SW__', version)
        .replace('__FICHIERS__', JSON.stringify(liste))
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: code })
    },
  }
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
