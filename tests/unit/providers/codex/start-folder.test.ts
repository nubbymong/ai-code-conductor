// #867: on Windows, Codex is started in the folder's real spelling where the
// configured one differs from it in letter case only. The real path is given by
// the test, so no file system is needed.
import { describe, it, expect, vi } from 'vitest'
import { codexStartFolder, spellCodexTmpdir } from '../../../../src/main/providers/codex/rollout-lookup'

const on = (folder: string, actual: string) => codexStartFolder(folder, 'win32', () => actual)

describe('the folder a Codex run is started in on Windows', () => {
  it('is the real spelling where the folder differs from it in letter case only', () => {
    expect(on('c:\\users\\dev\\proj', 'C:\\Users\\Dev\\Proj')).toBe('C:\\Users\\Dev\\Proj')
    // Windows takes a forward slash and an end slash for the same folder.
    expect(on('C:/Users/Dev/PROJ/', 'C:\\Users\\Dev\\Proj')).toBe('C:\\Users\\Dev\\Proj')
  })

  it('stays as configured where the real path differs in more: a link, a substituted or mapped drive, a short name', () => {
    const kept = [
      ['C:\\link\\proj', 'D:\\real\\proj'],
      ['S:\\proj', 'C:\\Users\\dev\\proj'],
      ['Z:\\proj', '\\\\server\\share\\proj'],
      ['C:\\PROGRA~1\\proj', 'C:\\Program Files\\proj'],
    ]
    for (const [given, actual] of kept) expect(on(given!, actual!)).toBe(given)
  })

  it('never looks at a network path, a path that is not full or another system, and keeps one it cannot read', () => {
    const real = vi.fn((): string => { throw new Error('gone') })
    for (const p of ['\\\\server\\share\\proj', '//server/share/proj', 'proj', '']) expect(codexStartFolder(p, 'win32', real)).toBe(p)
    expect(codexStartFolder('/home/dev/Proj', 'linux', real)).toBe('/home/dev/Proj')
    expect(real).not.toHaveBeenCalled()
    expect(codexStartFolder('C:\\gone', 'win32', real)).toBe('C:\\gone')
  })
})

// Codex's Windows sandbox takes TMPDIR for a folder the run may write in, so it is read as the start folder is.
describe("a Codex run's TMPDIR", () => {
  const actual = 'C:\\Users\\Dev\\Tmp'

  it('on Windows is given its real spelling under whatever letter case its name has, and nothing else changes', () => {
    const env = { TmpDir: actual.toUpperCase(), Path: 'C:\\BIN' }
    spellCodexTmpdir(env, 'win32', () => actual)
    expect(env).toEqual({ TmpDir: actual, Path: 'C:\\BIN' })
  })

  it('on Linux and macOS a variable named tmpdir and a TMPDIR beside it both stay as they are', () => {
    for (const platform of ['linux', 'darwin'] as const) {
      const env = { tmpdir: '/work/mine', TMPDIR: '/tmp' }
      spellCodexTmpdir(env, platform, () => { throw new Error('never read') })
      expect(env).toEqual({ tmpdir: '/work/mine', TMPDIR: '/tmp' })
    }
  })
})
