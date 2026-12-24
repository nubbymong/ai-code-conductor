/**
 * 2.1.3-beta.43: the panes that open on a press (the Agent Canvas, the browser) and the drawing library are loaded when they are first opened,
 * not with the window's start file. This walks what the renderer's entry imports outright, as the compiler leaves it (an import only of types
 * is gone; an import on demand is not followed), and holds that none of them is reached.
 *
 * esbuild does the leaving out, as it does in the build. The built file itself is held by tests/e2e/start-measure.spec.ts in CI.
 */
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { transformSync } from 'esbuild'

const ROOT = resolve(__dirname, '../../..')
const ENTRY = join(ROOT, 'src/renderer/main.tsx')

/** The statements of the emitted module that import outright. */
const STATIC_IMPORT = /^(?:import|export)\s(?:[^'";]*?\sfrom\s)?["']([^"']+)["']/gm

function resolveLocal(from: string, spec: string): string | null {
  const base = resolve(dirname(from), spec)
  for (const file of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    if (existsSync(file) && statSync(file).isFile()) return file
  }
  return null
}

function reachedFromEntry(): { files: string[]; packages: Set<string> } {
  const files = [ENTRY]
  const packages = new Set<string>()
  for (let i = 0; i < files.length; i++) {
    const out = transformSync(readFileSync(files[i], 'utf8'), { loader: files[i].endsWith('x') ? 'tsx' : 'ts', format: 'esm', jsx: 'automatic' }).code
    for (const found of out.matchAll(STATIC_IMPORT)) {
      const spec = found[1]
      if (!spec.startsWith('.')) { packages.add(spec); continue }
      const next = resolveLocal(files[i], spec)
      if (next && /\.tsx?$/.test(next) && !files.includes(next)) files.push(next)
    }
  }
  return { files: files.map((f) => relative(ROOT, f).replace(/\\/g, '/')), packages }
}

describe('what the window loads at its start', () => {
  const reached = reachedFromEntry()

  it('the walk goes through the app (so it can fail)', () => {
    expect(reached.files.length).toBeGreaterThan(150)
    expect(reached.files).toContain('src/renderer/App.tsx')
    expect([...reached.packages]).toContain('zustand')
  })

  it('holds no pane that opens on a press', () => {
    expect(reached.files).not.toContain('src/renderer/components/AgentCanvasPane.tsx')
    expect(reached.files).not.toContain('src/renderer/components/WebviewPane.tsx')
  })

  it('holds no part of the drawing library', () => {
    expect([...reached.packages].filter((p) => p.startsWith('@excalidraw/'))).toEqual([])
  })
})
