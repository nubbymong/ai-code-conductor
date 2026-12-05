/**
 * 2.1.3-beta.30, plan lane L6 (planning #492, ADR-030 D10): what a tab starts
 * on a Windows machine through the session helper. Pure: the launch specs
 * session.ts builds from a Windows record, read as the holder takes them
 * (session-helper/protocol.ts checkLaunch, on the Windows rules).
 */
import { describe, it, expect } from 'vitest'
import { remoteCwd, remoteHelperCommands, remoteLaunchSpec, remotePlainLaunchSpec } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import { checkLaunch } from '../../../src/main/session-helper/protocol'

const SHA = 'a'.repeat(64)
const POSIX: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
/** A Windows record as L5's provision writes one (machines.ts). */
const WINDOWS: RemoteMachineRecord = {
  ...POSIX, host: 'win.lan', user: 'ops', label: 'Win', os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\ops',
  shell: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', shellIsSh: false, claudePath: 'C:\\Users\\ops\\.local\\bin\\claude.exe',
  path: '', lang: null, helper: { path: 'windows-x64/aicc-helper.exe', version: '0.1.0', sha256: SHA, folder: `0.1.0-${'b'.repeat(12)}`, hashes: [SHA, 'c'.repeat(64), 'd'.repeat(64)] },
  flavour: 'windows', outerShell: 'cmd', systemRoot: 'C:\\Windows', jobReading: 'left',
}
const CLI = { program: 'C:\\Users\\ops\\.local\\bin\\claude.exe', args: ['--model', 'opus'], env: { CLAUDE_CODE_DISABLE_MOUSE: '1' } }
const TERMINAL = { COLORFGBG: '15;0' }
/** The POSIX account's names, and any Path, in any case. */
const NEVER_ON_WINDOWS = ['HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'PATH']

describe('L6.1: a Windows machine\'s folders, by its own rules', () => {
  it('the session\'s folder: the remote path under the home, `/` read as `\\`, a drive path or a share kept, a root path on the home\'s drive', () => {
    const home = 'C:\\Users\\ops'
    const table: Array<[string | undefined, string]> = [
      [undefined, home], ['', home], ['  ', home], ['~', home],
      ['~\\work', 'C:\\Users\\ops\\work'], ['~/work/app', 'C:\\Users\\ops\\work\\app'],
      ['work', 'C:\\Users\\ops\\work'], ['my work\\b\u00e9b\u00e9', 'C:\\Users\\ops\\my work\\b\u00e9b\u00e9'],
      ['D:\\src\\app', 'D:\\src\\app'], ['d:/src/app', 'd:\\src\\app'], ['\\\\server\\share\\x', '\\\\server\\share\\x'],
      ['\\src', 'C:\\src'], ['/src', 'C:\\src'],
    ]
    for (const [path, want] of table) expect(remoteCwd(path, home), String(path)).toBe(want)
    expect(remoteCwd('~\\work', 'C:\\Users\\ops\\')).toBe('C:\\Users\\ops\\work')
    expect(remoteCwd('work', 'D:\\')).toBe('D:\\work')
    // A POSIX home reads as before.
    expect(remoteCwd('~/work', '/home/dev')).toBe('/home/dev/work')
    expect(remoteCwd('work', '/home/dev/')).toBe('/home/dev/work')
  })

  it('the helper\'s commands: the Windows table\'s layout in the profile\'s local application data folder, the helper an .exe', () => {
    const sid = `rm${'1'.repeat(30)}`
    const device = `C:\\Users\\ops\\AppData\\Local\\aicc\\${WINDOWS.did}`
    expect(remoteHelperCommands(WINDOWS, sid)).toEqual({
      helperPath: `${device}\\helper\\${WINDOWS.helper.folder}\\aicc-helper.exe`, store: `${device}\\store`, sid, folder: `${device}\\sessions\\${sid}`,
    })
    expect(remoteHelperCommands({ ...WINDOWS, home: 'C:\\Users\\b\u00e9b\u00e9 o\'k\\' }, sid).store).toBe(`C:\\Users\\b\u00e9b\u00e9 o'k\\AppData\\Local\\aicc\\${WINDOWS.did}\\store`)
    // A POSIX machine's as before.
    expect(remoteHelperCommands(POSIX, sid).helperPath).toBe(`/home/dev/.aicc/${POSIX.did}/helper/${POSIX.helper.folder}/aicc-helper`)
  })
})

describe('L6.1: a launch on a Windows machine is on its holder\'s own environment (plan C11)', () => {
  it('a CLI\'s launch asks for `envBase: own`, carries TERM and its own variables, and no POSIX name or Path', () => {
    const spec = remoteLaunchSpec(WINDOWS, CLI, TERMINAL, '~\\work', 80, 24)
    expect(spec.envBase).toBe('own')
    expect(spec.pathFirst).toBeUndefined()
    expect(spec.env).toMatchObject({ TERM: 'xterm-256color', COLORTERM: 'truecolor', COLORFGBG: '15;0', CLAUDE_CODE_DISABLE_MOUSE: '1' })
    for (const name of Object.keys(spec.env)) expect(NEVER_ON_WINDOWS, name).not.toContain(name.toUpperCase())
    expect(checkLaunch(spec, 'windows')).toBeNull()
    // A POSIX machine's launch is as before: no envBase, its account's names.
    const posix = remoteLaunchSpec(POSIX, { ...CLI, program: '/home/dev/.local/bin/claude' }, TERMINAL, '~/work', 80, 24)
    expect(posix.envBase).toBeUndefined()
    expect(posix.env).toMatchObject({ HOME: '/home/dev', USER: 'dev', LOGNAME: 'dev', SHELL: '/bin/bash', PATH: POSIX.path, LANG: 'C.UTF-8' })
  })

  it('a provider\'s or a terminal\'s variable that names a POSIX account\'s name or Path, in any case, is refused there (it would replace the host\'s own)', () => {
    for (const name of ['Path', 'PATH', 'path', 'HOME', 'Home', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'TERM', 'colorterm', 'COLORFGBG']) {
      expect(() => remoteLaunchSpec(WINDOWS, { ...CLI, env: { [name]: 'x' } }, TERMINAL, undefined, 80, 24), name).toThrow(/sets itself/)
    }
    // On a POSIX machine HOME and PATH are the launch's own too; LANG is.
    expect(() => remoteLaunchSpec(POSIX, { ...CLI, env: { Path: 'x' } }, TERMINAL, undefined, 80, 24)).toThrow(/sets itself/)
  })

  it('a plain terminal\'s launch is on the holder\'s own environment too, with no POSIX name', () => {
    const spec = remotePlainLaunchSpec(WINDOWS, { partner: false }, TERMINAL, undefined, 80, 24)
    expect(spec.envBase).toBe('own')
    for (const name of Object.keys(spec.env)) expect(NEVER_ON_WINDOWS, name).not.toContain(name.toUpperCase())
    expect(remotePlainLaunchSpec(POSIX, { partner: false }, TERMINAL, undefined, 80, 24).envBase).toBeUndefined()
  })
})
