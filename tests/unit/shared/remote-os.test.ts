/**
 * 2.1.3-beta.31 (plan step L10.1, planning #543): the remote OS of an SSH
 * target (src/shared/remote-os.ts). A config made in the New Session dialog
 * names no Remote OS; the machine Add recorded as Windows decides it.
 */
import { describe, it, expect } from 'vitest'
import {
  DRIVE_PATH_NEEDS_MACHINE,
  MACHINES_NOT_READ_YET,
  configFolderRefusal,
  machineSystemsOfCards,
  resolveRemoteOs,
  sshTargetOf,
  sshTargetText,
  withResolvedRemoteOs,
  type MachineSystem,
} from '../../../src/shared/remote-os'
import { remoteFolderRefusal } from '../../../src/shared/remote-names'

const WIN: MachineSystem = { target: 'Zoë O\'Neil@winbox.lan:22', windows: true }
const ROCKY: MachineSystem = { target: 'dev@rocky.lan:2222', windows: false }
const MACHINES = [WIN, ROCKY]
/** A config made in the dialog: it names no Remote OS. */
const toWin = { username: 'Zoë O\'Neil', host: 'winbox.lan', port: 22 }
const toRocky = { username: 'dev', host: 'rocky.lan', port: 2222 }

describe('resolveRemoteOs: the config\'s own Windows, else the machine\'s, else the config\'s own value', () => {
  it('a dialog-made config for a Windows machine reads Windows', () => {
    expect(resolveRemoteOs(toWin, MACHINES)).toBe('windows')
  })

  it('a config that says Windows is Windows whatever the machines say', () => {
    expect(resolveRemoteOs({ ...toRocky, remoteOs: 'windows' }, MACHINES)).toBe('windows')
    expect(resolveRemoteOs({ ...toRocky, remoteOs: 'windows' }, [])).toBe('windows')
  })

  it('a POSIX machine, or no machine, leaves the config\'s own value', () => {
    expect(resolveRemoteOs(toRocky, MACHINES)).toBeUndefined()
    expect(resolveRemoteOs({ ...toRocky, remoteOs: 'unix' }, MACHINES)).toBe('unix')
    expect(resolveRemoteOs(toWin, [])).toBeUndefined()
    expect(resolveRemoteOs({ ...toWin, remoteOs: 'auto' }, [])).toBe('auto')
  })

  it('auto and unix on a Windows machine read Windows (the machine\'s record is what Add found there)', () => {
    expect(resolveRemoteOs({ ...toWin, remoteOs: 'auto' }, MACHINES)).toBe('windows')
    expect(resolveRemoteOs({ ...toWin, remoteOs: 'unix' }, MACHINES)).toBe('windows')
  })

  it('matches the whole user@host:port, nothing less', () => {
    expect(resolveRemoteOs({ ...toWin, port: 2222 }, MACHINES)).toBeUndefined()
    expect(resolveRemoteOs({ ...toWin, username: 'other' }, MACHINES)).toBeUndefined()
    expect(resolveRemoteOs({ ...toWin, host: 'winbox' }, MACHINES)).toBeUndefined()
    // The host as written: the machine was added from a config with these very fields.
    expect(resolveRemoteOs({ ...toWin, host: 'WINBOX.lan' }, MACHINES)).toBeUndefined()
  })

  it('a port written as digits, or none (22), matches', () => {
    expect(resolveRemoteOs({ ...toWin, port: '22' }, MACHINES)).toBe('windows')
    expect(resolveRemoteOs({ username: toWin.username, host: toWin.host }, MACHINES)).toBe('windows')
  })

  it('a value that is not one of the three is left as it is (the door refuses it)', () => {
    expect(resolveRemoteOs({ ...toWin, remoteOs: 'linux' }, MACHINES)).toBe('linux')
    expect(resolveRemoteOs({ ...toWin, remoteOs: 7 }, MACHINES)).toBe(7)
  })

  it('fields that are not a saved config\'s shape match no machine', () => {
    for (const bad of [{ ...toWin, port: 22.5 }, { ...toWin, port: '22x' }, { ...toWin, port: null }, { ...toWin, host: ['winbox.lan'] }, { ...toWin, username: '' }, { ...toWin, host: undefined }]) {
      expect(resolveRemoteOs(bad as never, MACHINES)).toBeUndefined()
    }
  })
})

describe('the target text: the one form a machine\'s card and the rule both use', () => {
  it('user@host:port, port 22 when none is named', () => {
    expect(sshTargetText({ username: 'dev', host: 'rocky.lan', port: 2222 })).toBe('dev@rocky.lan:2222')
    expect(sshTargetText({ username: 'dev', host: 'rocky.lan' })).toBe('dev@rocky.lan:22')
    expect(sshTargetOf(toWin)).toBe(WIN.target)
    expect(sshTargetOf({ ...toWin, port: '0022' })).toBe(WIN.target)
  })
})

describe('machineSystemsOfCards: the dialog reads a card as main reads its record (fix round, review NIT)', () => {
  it('a card reads Windows when it names its ssh shell, which only a record of the Windows flavour gives', () => {
    const cards = [
      { target: 'a@win.lan:22', kind: 'windows', shell: 'cmd.exe' },
      // A POSIX record whose system reads MINGW, MSYS or CYGWIN: the windows kind, no shell, not Windows to the door.
      { target: 'b@gitbash.lan:22', kind: 'windows' },
      { target: 'c@rocky.lan:22', kind: 'rocky' },
      { target: 'd@odd.lan:22', kind: 'linux', shell: 'cmd.exe' },
      { target: 'e@win2.lan:22', kind: 'windows', shell: '' },
    ] as const
    expect(machineSystemsOfCards(cards as never)).toEqual([
      { target: 'a@win.lan:22', windows: true },
      { target: 'b@gitbash.lan:22', windows: false },
      { target: 'c@rocky.lan:22', windows: false },
      { target: 'd@odd.lan:22', windows: false },
      { target: 'e@win2.lan:22', windows: false },
    ])
  })
})

describe('withResolvedRemoteOs: lays Windows over a block, and only then', () => {
  it('a copy with remoteOs windows, the block itself untouched', () => {
    const block = { ...toWin, remotePath: 'C:\\Users\\Zoë O\'Neil\\Work' }
    const laid = withResolvedRemoteOs(block, MACHINES)
    expect(laid).toEqual({ ...block, remoteOs: 'windows' })
    expect(laid).not.toBe(block)
    expect('remoteOs' in block).toBe(false)
  })

  it('the same object when nothing changes', () => {
    const rocky = { ...toRocky }
    expect(withResolvedRemoteOs(rocky, MACHINES)).toBe(rocky)
    const marked = { ...toRocky, remoteOs: 'windows' as const }
    expect(withResolvedRemoteOs(marked, MACHINES)).toBe(marked)
    const odd = { ...toWin, remoteOs: 'linux' }
    expect(withResolvedRemoteOs(odd, MACHINES)).toBe(odd)
  })

  it('anything that is not an object is handed back as it is', () => {
    expect(withResolvedRemoteOs(undefined as never, MACHINES)).toBeUndefined()
    expect(withResolvedRemoteOs('x' as never, MACHINES)).toBe('x')
  })
})

describe('configFolderRefusal: the dialog\'s folder rule (plan steps L10.3 and L10.4)', () => {
  // The owner's rule (6 Dec 2026): a Windows user folder with a space, an accent or an apostrophe works.
  const drive = 'C:\\Users\\Zoë O\'Neil\\My Work'

  it('a drive path for a Windows machine is taken, with either slash', () => {
    expect(configFolderRefusal(drive, toWin, MACHINES)).toBeNull()
    expect(configFolderRefusal('C:/Users/Zoë O\'Neil/My Work', toWin, MACHINES)).toBeNull()
    expect(configFolderRefusal('~\\Work', toWin, MACHINES)).toBeNull()
  })

  it('a Windows machine still refuses the narrow set, in the door\'s own sentence', () => {
    for (const folder of ['C:\\Work&x', 'C:\\Work;x', 'C:\\Work|x', 'C:\\Work$x', 'C:\\Work%x', 'C:\\Work"x', 'C:work']) {
      const refused = configFolderRefusal(folder, toWin, MACHINES)
      expect(refused, folder).not.toBeNull()
      expect(refused).toBe(remoteFolderRefusal(folder, true))
    }
  })

  it('a drive path for a machine not added yet says to add it first (D25)', () => {
    const notAdded = { username: 'me', host: 'newbox.lan', port: 22 }
    expect(configFolderRefusal(drive, notAdded, MACHINES)).toBe(DRIVE_PATH_NEEDS_MACHINE)
    expect(configFolderRefusal('D:/src', notAdded, [])).toBe(DRIVE_PATH_NEEDS_MACHINE)
  })

  it('a POSIX machine that is added refuses a drive path in the door\'s sentence, not D25', () => {
    expect(configFolderRefusal(drive, toRocky, MACHINES)).toBe(remoteFolderRefusal(drive, false))
    expect(configFolderRefusal(drive, toRocky, MACHINES)).toMatch(/cannot hold : \(U\+003A\)/)
  })

  it('only a drive path gets D25: other folders keep the door\'s sentence', () => {
    const notAdded = { username: 'me', host: 'newbox.lan', port: 22 }
    // A backslash is no drive path; a drive with no root is refused on Windows too.
    expect(configFolderRefusal('~\\Work', notAdded, [])).toBe(remoteFolderRefusal('~\\Work', false))
    expect(configFolderRefusal('C:work', notAdded, [])).toBe(remoteFolderRefusal('C:work', false))
    expect(configFolderRefusal('C:\\Work&x', notAdded, [])).toBe(remoteFolderRefusal('C:\\Work&x', false))
  })

  it('a folder every system takes is taken everywhere', () => {
    for (const ssh of [toWin, toRocky, { username: 'me', host: 'newbox.lan', port: 22 }]) {
      expect(configFolderRefusal('~/My Work', ssh, MACHINES)).toBeNull()
      expect(configFolderRefusal('~', ssh, MACHINES)).toBeNull()
    }
  })

  it('the machines not read yet (null): a folder only Windows takes waits, never D25 or a refusal the read may prove false (fix round, review MAJOR)', () => {
    // A drive path, and a backslash folder, for a target that may be an added Windows machine.
    expect(configFolderRefusal(drive, toWin, null)).toBe(MACHINES_NOT_READ_YET)
    expect(configFolderRefusal('~\\Work', toWin, null)).toBe(MACHINES_NOT_READ_YET)
    // What the read then says: taken for the Windows machine, D25 when no machine is added.
    expect(configFolderRefusal(drive, toWin, MACHINES)).toBeNull()
    expect(configFolderRefusal(drive, toWin, [])).toBe(DRIVE_PATH_NEEDS_MACHINE)
    // A folder every system refuses, or takes, does not wait for the read.
    expect(configFolderRefusal('C:\\Work&x', toWin, null)).toBe(remoteFolderRefusal('C:\\Work&x', false))
    expect(configFolderRefusal('~/My Work', toWin, null)).toBeNull()
    // A config marked Windows by hand needs no read.
    expect(configFolderRefusal(drive, { ...toRocky, remoteOs: 'windows' }, null)).toBeNull()
    for (const dash of [0x2013, 0x2014]) expect(MACHINES_NOT_READ_YET).not.toContain(String.fromCharCode(dash))
  })

  it('the sentence is one plain sentence that says to add the machine first', () => {
    expect(DRIVE_PATH_NEEDS_MACHINE).toMatch(/^A drive path works once this machine is added on the Machines page/)
    expect(DRIVE_PATH_NEEDS_MACHINE).not.toMatch(/\u2014|\u2013/)
    expect(DRIVE_PATH_NEEDS_MACHINE.endsWith('.')).toBe(true)
  })
})
