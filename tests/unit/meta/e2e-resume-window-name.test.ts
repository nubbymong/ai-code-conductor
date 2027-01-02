// 2.1.3-beta.43: the window that asks about saved sessions is "Resume sessions". An end-to-end check written against the older
// name finds no window: two did, after a merge of work from before the rename, and it cost a CI run to see. Only the update
// check's judges may name the old card, as an update can start from a version that shows it. It only reads files.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

const ROOT = resolve(__dirname, '..', '..', '..')
const JUDGES = 'tests/e2e/helpers/update-judges.ts'

function typescriptUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const at = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : typescriptUnder(at)
    return entry.name.endsWith('.ts') ? [at] : []
  })
}

describe('the end-to-end checks name the resume window as it is now', () => {
  const files = typescriptUnder(join(ROOT, 'tests', 'e2e'))
    .map((at) => ({ name: relative(ROOT, at).split(sep).join('/'), text: readFileSync(at, 'utf8') }))

  it('reads the checks and their helpers', () => {
    expect(files.some((f) => f.name.endsWith('.spec.ts'))).toBe(true)
    expect(files.map((f) => f.name)).toContain(JUDGES)
  })

  it('none asks for the window by its older name', () => {
    const older = files.filter((f) => f.name !== JUDGES && /resume previous sessions/i.test(f.text))
    expect(older.map((f) => f.name)).toEqual([])
  })
})
