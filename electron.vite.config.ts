import { defineConfig } from 'electron-vite'
import tailwindcss from '@tailwindcss/vite'
import { resolve } from 'path'
import { readFileSync } from 'fs'
import { canvasBridgePlugin } from './scripts/vite-plugin-canvas-bridge.mjs'
import { resolveBuildSha, resolveBuildTime } from './scripts/build-identity.mjs'

const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf-8'))

// Build identity (#384): the short git sha of the built commit (GITHUB_SHA in
// CI, `git rev-parse` locally, "dev" outside git) and one build timestamp.
// Resolved ONCE here so main and renderer carry identical values — the splash
// (main) and Settings → About (renderer) print the same line from them.
const buildSha = resolveBuildSha({ cwd: __dirname })
const buildTime = resolveBuildTime()

export default defineConfig({
  // Main and preload keep package.json's dependencies external: that is
  // electron-vite's own build.externalizeDeps, on by default since electron-vite
  // 5, which replaced the deprecated externalizeDepsPlugin(). Vite 8 builds with
  // Rolldown, so the entries sit under build.rolldownOptions (rollupOptions is
  // its deprecated name).
  main: {
    // canvasBridgePlugin resolves virtual:canvas-bridge / virtual:canvas-analysis
    // to the esbuild-bundled in-page scripts ccc-ux:// serves.
    plugins: [canvasBridgePlugin()],
    // Bake the full package version (incl. any -beta.N suffix) into the main
    // process so the updater knows its exact prerelease build (numbered-beta
    // detection). Mirrors the renderer define below.
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
      __APP_NAME__: JSON.stringify(pkg.build.productName),
      __BUILD_SHA__: JSON.stringify(buildSha),
      __BUILD_TIME__: JSON.stringify(buildTime),
    },
    build: {
      outDir: 'out/main',
      rolldownOptions: {
        input: {
          index: resolve(__dirname, 'src/main/index.ts'),
          'hooks-host': resolve(__dirname, 'src/main/services/hooks-host.ts'),
          // Logs v2 transcript-indexing worker (forked by fork-transcripts-worker.ts).
          'transcripts-worker': resolve(__dirname, 'src/main/logging/transcripts-worker.ts'),
          // Tokenomics rebuild: better-sqlite3 indexing worker (forked by fork-tokenomics-worker.ts).
          'tokenomics-worker': resolve(__dirname, 'src/main/tokenomics/tokenomics-worker.ts')
        }
      }
    }
  },
  preload: {
    define: {
      __APP_NAME__: JSON.stringify(pkg.build.productName)
    },
    build: {
      outDir: 'out/preload',
      rolldownOptions: {
        input: {
          index: resolve(__dirname, 'src/preload/index.ts'),
          // Snap's own overlay (src/main/snap/overlay.ts). Sandboxed, so it must
          // build to one file: it imports nothing from src/ that index.ts also
          // imports, or the shared code would become a chunk it cannot load.
          'snap-overlay': resolve(__dirname, 'src/preload/snap-overlay.ts'),
        }
      }
    }
  },
  renderer: {
    plugins: [tailwindcss()],
    root: resolve(__dirname, 'src/renderer'),
    define: {
      __BUILD_TIME__: JSON.stringify(buildTime),
      __BUILD_SHA__: JSON.stringify(buildSha),
      __APP_VERSION__: JSON.stringify(pkg.version),
      __APP_NAME__: JSON.stringify(pkg.build.productName)
    },
    build: {
      outDir: resolve(__dirname, 'out/renderer'),
      rolldownOptions: {
        input: {
          index: resolve(__dirname, 'src/renderer/index.html'),
          // Snap's own overlay page, one window per display (src/main/snap/overlay.ts).
          'snap-overlay': resolve(__dirname, 'src/renderer/snap-overlay.html')
        }
      }
    }
  }
})
