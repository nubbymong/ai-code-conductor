// The upgrade migration's old-data code outlives the old session code
// (2.1.3-beta.38): beta.39 deletes the old SSH path (ssh-tmux*.ts,
// ssh-args.ts, ssh-liveness.ts, pty-manager.ts's SSH branch,
// providers/claude/ssh-shim.ts), and a user arriving later from 2.1.2 still
// has their old configs read and their left-running tmux sessions ended.
//
// WHAT IS READ: each listed file's import lines (static, type-only and
// dynamic), by their text.
//
// WHAT FAILS: an import that is not on the file's closed list, and any
// import of the code beta.39 deletes. A file of the list that is missing
// fails too, so the list cannot go stale. Widening a list is a deliberate
// act, made here, where this rule is read again.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(__dirname, '..', '..', '..')

/** The code beta.39 deletes: nothing on the lists below may name it. */
const DELETED = [/ssh-tmux/, /ssh-args/, /ssh-liveness/, /pty-manager/, /ssh-shim/, /providers\/claude/]

/** Each file and its closed list of imports, by the specifier as written. */
const LISTS: Record<string, readonly string[]> = {
  // THE READER: pure (no Node module), src/shared modules the helper path keeps.
  'src/shared/upgrade/old-data.ts': ['../container-command', '../remote-machines'],
}

function importsOf(text: string): string[] {
  const out: string[] = []
  const re = /(?:^|\n)\s*(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|(?:^|\n)\s*import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) out.push(m[1] ?? m[2] ?? m[3] ?? m[4])
  return out
}

describe('the old-data code imports only its closed list', () => {
  for (const [file, allowed] of Object.entries(LISTS)) {
    it(file, () => {
      const text = readFileSync(resolve(ROOT, file), 'utf8')
      const got = [...new Set(importsOf(text))].sort()
      expect(got).toEqual([...allowed].sort())
      for (const spec of got) for (const d of DELETED) expect(d.test(spec), `${file} imports ${spec}`).toBe(false)
    })
  }

  it('the scan sees an import it is shown (verify the verifier)', () => {
    const sample = "import { a } from '../a'\nimport type { B } from './b'\nexport { c } from \"../c\"\nimport './side'\nconst d = await import('../d')\n"
    expect(importsOf(sample).sort()).toEqual(['../a', '../c', '../d', './b', './side'])
  })
})
