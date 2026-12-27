/**
 * [host] What a recording of the Feature Guide is made of
 * (scripts/guide-walks/lib/made-of.cjs): every file but a short, named list, so
 * a new folder counts by itself, and the key of the built app changes with each
 * file on the list and with no other.
 *
 * Pure functions over rows written here; runs no git and builds nothing.
 */
import { describe, it, expect } from 'vitest'
import { join, resolve } from 'path'
import { createRequire } from 'module'

const LIB = resolve(__dirname, '..', '..', '..', 'scripts', 'guide-walks', 'lib')
const req = createRequire(join(LIB, 'made-of.cjs'))
const { LEFT_OUT, RECORDED, madeOf, parseStage, buildKey } = req('./made-of.cjs') as {
  LEFT_OUT: [RegExp, string][]
  RECORDED: string
  madeOf: (file: string) => boolean
  parseStage: (text: string) => { id: string; file: string }[]
  buildKey: (rows: { id: string; file: string }[]) => string
}

const MADE_OF = [
  'src/renderer/App.tsx', 'src/shared/app-knowledge.ts', 'src/renderer/changelog.ts', 'src/shared/guide/walks/canvas.json',
  'resources/models.json', 'helper/src/main.rs', 'build/installer.nsh', 'package.json', 'package-lock.json',
  'electron.vite.config.ts', 'tsconfig.web.json', 'NOTICE', 'scripts/guide-walks/record.cjs', 'scripts/readme-shots/stage/seed.js',
  '.github/workflows/guide-walks.yml', 'a-folder-nobody-has-made-yet/part.js',
]
const NOT = [
  'docs/USER_GUIDE.md', 'README.md', 'CHANGELOG.md', 'AGENTS.md', 'LICENSE', 'CONTEXT.d/2026-01-01-x.md',
  'architecture/decisions/x.md', 'tests/unit/x.test.ts', '.github/workflows/ci.yml', '.github/dependabot.yml', '.claude/settings.json', '.husky/commit-msg',
]

describe('what the app and its recording are made of', () => {
  it('everything but the named list, and a new folder by itself', () => {
    for (const file of MADE_OF) expect(madeOf(file), file).toBe(true)
    for (const file of NOT) expect(madeOf(file), file).toBe(false)
  })

  it('each thing left out says why', () => {
    for (const [re, why] of LEFT_OUT) {
      expect(why, String(re)).toBeTruthy()
      expect(NOT.some((f) => re.test(f)), String(re)).toBe(true)
    }
  })

  const rows = [...MADE_OF, ...NOT].map((file, i) => ({ file, id: String(i).padStart(40, '0') }))
  const changed = (file: string) => rows.map((r) => (r.file === file ? { ...r, id: 'f'.repeat(40) } : r))

  it('the key of the built app changes with a file it is made of', () => {
    for (const file of ['src/renderer/App.tsx', 'package-lock.json', 'helper/src/main.rs', 'a-folder-nobody-has-made-yet/part.js']) {
      expect(buildKey(changed(file)), file).not.toBe(buildKey(rows))
    }
    expect(buildKey([...rows, { file: 'new/file', id: '1'.repeat(40) }])).not.toBe(buildKey(rows))
  })

  it('and not with a walk, the recorded list, or a file left out', () => {
    for (const file of ['src/shared/guide/walks/canvas.json', 'README.md', 'tests/unit/x.test.ts']) {
      expect(buildKey(changed(file)), file).toBe(buildKey(rows))
    }
    expect(buildKey([...rows, { file: RECORDED, id: '2'.repeat(40) }])).toBe(buildKey(rows))
    expect(buildKey([...rows].reverse())).toBe(buildKey(rows))
  })

  it('reads the rows git lists, a path with spaces or a line break as it is', () => {
    expect(parseStage(`100644 ${'a'.repeat(40)} 0\ta b/c\nd.txt\u0000100755 ${'b'.repeat(40)} 0\te\u0000`)).toEqual([
      { id: 'a'.repeat(40), file: 'a b/c\nd.txt' },
      { id: 'b'.repeat(40), file: 'e' },
    ])
    expect(() => parseStage('nonsense\u0000')).toThrow(/another shape/)
  })
})
