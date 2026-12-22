// #867: on Windows, Codex is started in the folder's real spelling where the
// configured one differs from it in letter case only. The real path is given by
// the test, so no file system is needed.
import { describe, it, expect, vi } from 'vitest'
import { codexStartFolder } from '../../../../src/main/providers/codex/rollout-lookup'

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
