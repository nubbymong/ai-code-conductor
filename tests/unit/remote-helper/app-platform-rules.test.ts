/**
 * 2.1.3-beta.30 (planning #491, plan step L2.1; plan section 3.2): no rule in
 * src/main/remote-helper keeps the remote sessions preview to the app on
 * Windows. Until beta.29 two did: the route sent every tab of an app on
 * macOS or Linux the usual SSH path (route.ts), and a helper-only tab there
 * started nothing with the platform reason (index.ts). Both are gone.
 *
 * Every line of the folder's source that asks which system the app runs on
 * is listed here, each with why it stays. A new one turns this red until it
 * is listed (or removed); a listed one that is gone does too, so the list
 * never names a rule that is not there.
 *
 * Red before the change: it found route.ts's `if (i.platform !== 'win32')`
 * and index.ts's `process.platform === 'win32'`.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

const ROOT = resolve(__dirname, '..', '..', '..')
const FOLDER = join(ROOT, 'src', 'main', 'remote-helper')

/** A line that asks which system the app runs on. */
const APP_SYSTEM_RULE = [
  /\bprocess\.platform\b/,
  /\bos\.(platform|type)\(\)/,
  /\bplatform\s*[!=]==?\s*['"](win32|darwin|linux)['"]/,
  /['"](win32|darwin|linux)['"]\s*[!=]==?\s*\S*platform\b/,
  /['"]win32['"]/,
]

/** The lines that stay, each with why: none keeps a feature to one system. */
const KEPT: Record<string, string> = {
  // The askpass server's endpoint by system: a named pipe on Windows, a
  // socket in a private folder on macOS and Linux (plan section 3.2). Both
  // serve the same askpass; neither system goes without one.
  "askpass.ts: if (this.d.platform === 'win32') {": 'the askpass endpoint kind, one per system',
}

function sources(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...sources(full))
    else if (/\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(name)) out.push(full)
  }
  return out
}

/** Each code line (comments left out) of the folder that asks for the app's system. */
function found(): string[] {
  const hits: string[] = []
  for (const file of sources(FOLDER)) {
    const rel = relative(FOLDER, file).replace(/\\/g, '/')
    for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const line = raw.trim()
      if (line === '' || line.startsWith('//') || line.startsWith('*') || line.startsWith('/*')) continue
      if (APP_SYSTEM_RULE.some((re) => re.test(line))) hits.push(`${rel}: ${line}`)
    }
  }
  return hits.sort()
}

describe('src/main/remote-helper keeps no rule to the app on Windows', () => {
  it('the folder has source files to read', () => {
    expect(sources(FOLDER).length).toBeGreaterThan(5)
  })

  it('every line that asks which system the app runs on is one listed here, with why it stays', () => {
    expect(found()).toEqual(Object.keys(KEPT).sort())
  })

  it('catches the rules this beta removed, written as they were (verify the verifier)', () => {
    const gone = [
      "if (i.platform !== 'win32') return today('platform')",
      "return process.platform === 'win32'",
    ]
    for (const line of gone) expect(APP_SYSTEM_RULE.some((re) => re.test(line)), line).toBe(true)
  })
})
