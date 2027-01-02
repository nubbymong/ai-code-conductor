// How the GitHub CLI is started (src/main/github/gh-program.ts), for the one
// place that still starts it: the GitHub panel's sign-in (gh-cli-delegate.ts).
// The update check used to start it too (a token, a release list, and
// `gh release download`); that went in 2.1.3-beta.40, and these cases moved
// here from github-update-gh-lookup.test.ts so the rule is still held.
//
// On Windows gh.exe is found in the folders PATH names in full and started by
// the full path found, never by name, with the child's own program lookup kept
// to those folders; with none there it refuses and nothing starts. Elsewhere gh
// by name. The REAL PATH walk (windows-programs.ts) runs over a PATH this test
// sets: relative entries hold a gh.exe that must never be chosen. The file test
// is injected (no real file is read) and no process starts.
import { describe, it, expect, beforeEach, vi } from 'vitest'

const h = vi.hoisted(() => ({
  present: new Set<string>(),
  asked: [] as string[],
}))

function isFile(p: string): boolean {
  h.asked.push(p)
  return h.present.has(p.toLowerCase())
}

vi.mock('../../../src/main/windows-programs', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/windows-programs')>()
  return {
    ...real,
    findOnWindowsPathAsync: async (names: string[], env: NodeJS.ProcessEnv, _stat?: unknown, order?: 'folder' | 'name') => real.findOnWindowsPath(names, env, isFile, order),
  }
})

const { ghStartCommand, GH_NOT_ON_PATH } = await import('../../../src/main/github/gh-program')

/** Relative entries first (each holds a gh.exe), then folders named in full. */
const RELATIVE = '.;..\\stubs;rel\\bin'
const IN_RELATIVE_ENTRIES = ['.\\gh.exe', '..\\stubs\\gh.exe', 'rel\\bin\\gh.exe', 'gh.exe', 'gh']

function have(...files: string[]): void {
  h.present = new Set([...IN_RELATIVE_ENTRIES, ...files].map((f) => f.toLowerCase()))
}

/** Every candidate the walk asked for was in a folder named in full. */
function onlyAbsoluteAsked(): void {
  expect(h.asked.length).toBeGreaterThan(0)
  for (const p of h.asked) expect(p, p).toMatch(/^[A-Za-z]:\\/)
}

beforeEach(() => {
  h.asked.length = 0
  have()
})

describe('the gh start itself', () => {
  const ENV = Object.freeze({ PATH: `${RELATIVE};C:\\Tools`, SystemRoot: 'C:\\Windows' })

  it('on Windows: the full path, no shell, PATH kept to its folders named in full; none there: refused, with the one message', async () => {
    have('C:\\Tools\\gh.exe')
    expect(await ghStartCommand(['auth', 'token'], ENV, 'win32')).toEqual({
      file: 'C:\\Tools\\gh.exe',
      args: ['auth', 'token'],
      windowsVerbatimArguments: false,
      env: { PATH: 'C:\\Tools', SystemRoot: 'C:\\Windows', NoDefaultCurrentDirectoryInExePath: '1' },
    })
    have()
    expect(await ghStartCommand(['auth', 'token'], ENV, 'win32')).toEqual({ refused: GH_NOT_ON_PATH })
    expect(GH_NOT_ON_PATH).toBe('gh was not found in a folder PATH names (gh.exe)')
    onlyAbsoluteAsked()
  })

  it('a gh.exe only in the working folder or a folder PATH names relative to it is never chosen', async () => {
    have()
    const only = Object.freeze({ PATH: RELATIVE, SystemRoot: 'C:\\Windows' })
    expect(await ghStartCommand(['auth', 'status'], only, 'win32')).toEqual({ refused: GH_NOT_ON_PATH })
  })

  it('elsewhere: gh by name with this process\'s environment, as before, and no lookup', async () => {
    expect(await ghStartCommand(['auth', 'token'], ENV, 'linux')).toEqual({ file: 'gh', args: ['auth', 'token'], windowsVerbatimArguments: false })
    expect(h.asked).toEqual([])
  })
})
