// 2.1.3-beta.42 (WAIT42 PR 5, #823): what the updater tells Setup on Windows.
//
// An update started by the app tells Setup two things, both fixed words and neither one taken from anything a user, a page or a file can
// write: that this is an update (so Setup opens on Installing and skips the pages that ask what this install already knows), and which
// kind of install it replaces (so a machine that has both a per-user and an all-users copy is not asked). The kind is read from where the
// running program is installed, and only when that place is one of the two Setup itself uses by default. In any other place the kind is
// left out, and Setup decides it from its own records, as it did before: it asks only when both kinds are recorded.
import { describe, it, expect } from 'vitest'
import { UPDATED_ARGUMENT, updaterInstallerArguments } from '../../../src/main/installer-arguments'

const env = {
  ProgramFiles: 'C:\\Program Files',
  'ProgramFiles(x86)': 'C:\\Program Files (x86)',
  ProgramW6432: 'C:\\Program Files',
  LOCALAPPDATA: 'C:\\Users\\someone\\AppData\\Local',
}
const win = (exe: string, e: Record<string, string | undefined> = env): string[] => updaterInstallerArguments('win32', exe, e)

describe('updaterInstallerArguments', () => {
  it('names the update with one fixed flag', () => {
    expect(UPDATED_ARGUMENT).toBe('--updated')
  })

  it('an install under Program Files is an all-users install', () => {
    expect(win('C:\\Program Files\\AI Code Conductor\\AI Code Conductor.exe')).toEqual(['--updated', '/allusers'])
    expect(win('C:\\Program Files (x86)\\AI Code Conductor\\AI Code Conductor.exe')).toEqual(['--updated', '/allusers'])
  })

  it('an install under the user\'s own programs folder is a per-user install', () => {
    expect(win('C:\\Users\\someone\\AppData\\Local\\Programs\\AI Code Conductor\\AI Code Conductor.exe')).toEqual(['--updated', '/currentuser'])
  })

  it('reads the place without regard to case, slash direction or a trailing separator in the variable', () => {
    expect(win('c:/program files/AI Code Conductor/AI Code Conductor.exe')).toEqual(['--updated', '/allusers'])
    expect(win('C:\\PROGRAM FILES\\x\\y.exe', { ProgramFiles: 'C:\\Program Files\\' })).toEqual(['--updated', '/allusers'])
    expect(win('c:\\users\\SOMEONE\\appdata\\local\\programs\\x\\y.exe')).toEqual(['--updated', '/currentuser'])
  })

  it('a folder that only starts with the same letters is not that place', () => {
    expect(win('C:\\Program Files Extra\\x\\y.exe')).toEqual(['--updated'])
    expect(win('C:\\Users\\someone\\AppData\\LocalLow\\x\\y.exe')).toEqual(['--updated'])
  })

  it('a place that goes up through .. is read where it lands, not where it starts', () => {
    expect(win('C:\\Program Files\\..\\Users\\someone\\AppData\\Local\\Programs\\x\\y.exe')).toEqual(['--updated', '/currentuser'])
    expect(win('C:\\Users\\someone\\AppData\\Local\\..\\..\\..\\..\\Program Files\\x\\y.exe')).toEqual(['--updated', '/allusers'])
  })

  it('any other place leaves the kind out and says only that it is an update (Setup decides it as it did before)', () => {
    expect(win('D:\\Apps\\AI Code Conductor\\AI Code Conductor.exe')).toEqual(['--updated'])
    expect(win('\\\\server\\share\\x\\y.exe')).toEqual(['--updated'])
    expect(win('x.exe')).toEqual(['--updated'])
    expect(win('')).toEqual(['--updated'])
  })

  it('a folder variable that is missing or empty names no place, and an empty one is never a prefix of everything', () => {
    expect(win('C:\\Program Files\\x\\y.exe', {})).toEqual(['--updated'])
    expect(win('C:\\Program Files\\x\\y.exe', { ProgramFiles: '', LOCALAPPDATA: '' })).toEqual(['--updated'])
    expect(win('C:\\Anything\\y.exe', { ProgramFiles: '', ProgramW6432: '', LOCALAPPDATA: '' })).toEqual(['--updated'])
  })

  it('only fixed words ever come back, whatever the place and the variables say', () => {
    const allowed = [['--updated'], ['--updated', '/allusers'], ['--updated', '/currentuser']]
    for (const exe of ['C:\\Program Files\\--evil /S\\y.exe', 'C:\\Users\\a b\\AppData\\Local\\Programs\\"; calc\\y.exe', 'D:\\--updated\\y.exe', 'C:\\Program Files\\x\\y.exe --force-run']) {
      expect(allowed, exe).toContainEqual(win(exe))
    }
    expect(allowed).toContainEqual(win('C:\\x\\y.exe', { ProgramFiles: '--evil', LOCALAPPDATA: '/S' }))
  })

  it('macOS and Linux get nothing: their updates start as they always did', () => {
    expect(updaterInstallerArguments('darwin', '/Applications/AI Code Conductor.app/Contents/MacOS/AI Code Conductor', env)).toEqual([])
    expect(updaterInstallerArguments('linux', '/opt/AI Code Conductor/ai-code-conductor', env)).toEqual([])
    expect(updaterInstallerArguments('freebsd', 'C:\\Program Files\\x\\y.exe', env)).toEqual([])
  })
})
