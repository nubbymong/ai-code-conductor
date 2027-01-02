// @vitest-environment jsdom
/**
 * FOLDERS: the folder rules the old session dialog held, now under the
 * editor's Folder row (2.1.3-beta.39). What they carry over from
 * session-dialog-credentials (the working-directory and SSH remote directory
 * gates) and session-dialog-remote-os (the folder rule reads the machine the
 * form names). A refused folder is a state word under the row, its whole
 * sentence on the hover; Save waits.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act } from 'react'
import { mountEditor, stubBridge, resetStores, savedConfig, makeMachine, type Mounted } from '../../helpers/config-editor'
import { useHostAccountsStore } from '../../../src/renderer/stores/hostAccountsStore'
import { DRIVE_PATH_NEEDS_MACHINE, MACHINES_NOT_READ_YET } from '../../../src/shared/remote-os'
import { remoteFolderRefusal } from '../../../src/shared/remote-names'

const hover = (n: Mounted) => n.ux('state-field-folder')?.getAttribute('title') ?? null
const saveHeld = (n: Mounted) => (n.ux('btn-save') as HTMLButtonElement).disabled

let mounted: Mounted | null = null
const mount = async (...a: Parameters<typeof mountEditor>) => (mounted = await mountEditor(...a))

beforeEach(() => { stubBridge(); resetStores() })
afterEach(() => { mounted?.unmount(); mounted = null; useHostAccountsStore.setState({ machines: [], loaded: false }); delete (window as unknown as Record<string, unknown>).electronAPI })

describe('FOLDERS: this computer', () => {
  const local = (workingDirectory: string) => savedConfig({ workingDirectory })

  it("a '.' typed as the folder is refused: it is not a full path", async () => {
    const n = await mount({ initial: local('C:\\proj') })
    n.type('field-folder', '.')
    expect(n.state('field-folder')).toBe('Full path needed')
    expect(hover(n)).toContain('full path')
    expect(saveHeld(n)).toBe(true)
    await n.save()
    expect(n.onConfirm).not.toHaveBeenCalled()
  })

  it('a shape-only lookalike of a home path (~evil) is refused when newly typed', async () => {
    const n = await mount({ initial: local('C:\\proj') })
    n.type('field-folder', '~evil')
    expect(saveHeld(n)).toBe(true)
    await n.save()
    expect(n.onConfirm).not.toHaveBeenCalled()
  })

  it('a foreign-platform folder, left as it was, does not hold an unrelated edit', async () => {
    const n = await mount({ initial: local('/Users/me/proj') })
    expect(saveHeld(n)).toBe(false)
    await n.save()
    expect(n.onConfirm).toHaveBeenCalledOnce()
  })

  it('a full path saves', async () => {
    const n = await mount({ initial: local('C:\\proj') })
    expect(saveHeld(n)).toBe(false)
    await n.save()
    expect(n.onConfirm).toHaveBeenCalledOnce()
  })
})

describe('FOLDERS: the SSH remote directory', () => {
  const onMachine = (remotePath: string, remoteOs?: 'windows') =>
    savedConfig({ sessionType: 'ssh', workingDirectory: '/srv/my project', sshConfig: { host: '10.0.0.5', port: 22, username: 'root', remotePath, ...(remoteOs ? { remoteOs } : {}) } as never })

  it.each([
    ['/srv/my\nproject', 'a line end (U+000A)', undefined], ['/srv/a&b', '& (U+0026)', undefined], ['~/$HOME', '$ (U+0024)', undefined], ['~/`x`', '` (U+0060)', undefined],
    ['C:/Users/a;b', '; (U+003B)', 'windows'], ['C:/Users/%PATH%', '% (U+0025)', 'windows'], ['/srv/C:/x', ': (U+003A)', undefined], ['/srv/a\\b', '\\ (U+005C)', undefined],
  ] as const)("refuses %j, naming the character in the door's sentence, and holds Save", async (remotePath, words, remoteOs) => {
    const n = await mount({ initial: onMachine(remotePath, remoteOs) })
    await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    expect(n.state('field-folder')).toBe('Folder refused')
    expect(hover(n)).toContain(`The remote directory cannot hold ${words}: it takes letters, digits, spaces, an apostrophe`)
    expect(saveHeld(n)).toBe(true)
    await n.save()
    expect(n.onConfirm).not.toHaveBeenCalled()
  })

  it.each([
    ["/srv/Sean's project", undefined], ["~/Zo\u00eb O'Brien/\u65e5\u672c", undefined], ["C:\\Users\\Sean O'Brien\\My Work", 'windows'], ['C:/Users/aicc sp/My Work', 'windows'],
  ] as const)('takes %j', async (remotePath, remoteOs) => {
    const n = await mount({ initial: onMachine(remotePath, remoteOs) })
    expect(n.state('field-folder')).toBeNull()
    expect(saveHeld(n)).toBe(false)
    await n.save()
    expect((n.onConfirm.mock.calls[0][0] as { sshConfig: { remotePath: string } }).sshConfig.remotePath).toBe(remotePath)
  })

  it.each([[' ~/My Work', '~/My Work'], ['/srv/app ', '/srv/app'], ["  ~/Zo\u00eb O'Brien  ", "~/Zo\u00eb O'Brien"]])('takes %j and saves it trimmed, as %j', async (typed, saved) => {
    const n = await mount({ initial: onMachine(typed) })
    expect(n.state('field-folder')).toBeNull()
    await n.save()
    expect((n.onConfirm.mock.calls[0][0] as { sshConfig: { remotePath: string } }).sshConfig.remotePath).toBe(saved)
  })
})

describe('FOLDERS: the folder rule reads the machine the form names', () => {
  const FOLDER = "C:\\Users\\Zo\u00eb O'Neil\\My Work"
  const win = () => makeMachine({ did: 'winbox', target: 'zoe@winbox.lan:22', kind: 'windows', shell: 'cmd.exe', label: 'Win box', name: 'Win box' } as never)
  const rocky = () => makeMachine({ did: 'rocky', target: 'dev@rocky.lan:22', kind: 'rocky', label: 'Rocky', name: 'Rocky' })
  const sshInitial = (over: Record<string, unknown> = {}) => savedConfig({
    sessionType: 'ssh', label: 'Win work', workingDirectory: '',
    sshConfig: { host: 'winbox.lan', port: 22, username: 'zoe', remotePath: FOLDER, ...over } as never,
  })

  it('a config made for an added Windows machine takes a drive path with a space, an accent and an apostrophe', async () => {
    const n = await mount({ initial: sshInitial(), machines: [win(), rocky()] })
    expect(n.state('field-folder')).toBeNull()
    expect(saveHeld(n)).toBe(false)
    n.type('field-folder', "C:/Users/Zo\u00eb O'Neil/My Work")
    expect(n.state('field-folder')).toBeNull()
  })

  it("still refuses the narrow symbol set, in the door's sentence", async () => {
    const n = await mount({ initial: sshInitial({ remotePath: 'C:\\Work&x' }), machines: [win()] })
    expect(hover(n)).toBe(remoteFolderRefusal('C:\\Work&x', true))
    expect(hover(n)).toContain('& (U+0026)')
    expect(saveHeld(n)).toBe(true)
  })

  it('the machine picked decides: the same drive path is refused on a Linux machine, and taken again on the Windows one', async () => {
    const n = await mount({ initial: sshInitial(), machines: [win(), rocky()] })
    expect(n.state('field-folder')).toBeNull()
    n.press('machine-rocky')
    expect(hover(n)).toBe(remoteFolderRefusal(FOLDER, false))
    n.press('machine-winbox')
    expect(n.state('field-folder')).toBeNull()
  })

  it('a drive path for a machine not added yet gets the one sentence to add it first, and Save is held', async () => {
    const n = await mount({ initial: sshInitial(), machines: [] })
    expect(hover(n)).toBe(DRIVE_PATH_NEEDS_MACHINE)
    expect(saveHeld(n)).toBe(true)
    // The sentence's own way out: a folder under ~ is taken until the machine is added.
    n.type('field-folder', '~/My Work')
    expect(n.state('field-folder')).toBeNull()
  })

  it("an added Linux machine keeps the door's colon sentence, not the add-it-first one", async () => {
    const n = await mount({ initial: sshInitial({ host: 'rocky.lan', username: 'dev' }), machines: [win(), rocky()] })
    expect(hover(n)).toBe(remoteFolderRefusal(FOLDER, false))
    expect(hover(n)).toMatch(/cannot hold : \(U\+003A\)/)
  })

  it('a config marked Windows by hand takes a drive path with no machine added, as before', async () => {
    const n = await mount({ initial: sshInitial({ remoteOs: 'windows' }), machines: [] })
    expect(n.state('field-folder')).toBeNull()
  })

  it('a card of the windows kind with no ssh shell (a POSIX record that reads MINGW) keeps the colon sentence', async () => {
    const n = await mount({ initial: sshInitial(), machines: [makeMachine({ did: 'winbox', target: 'zoe@winbox.lan:22', kind: 'windows' } as never)] })
    expect(hover(n)).toBe(remoteFolderRefusal(FOLDER, false))
    expect(saveHeld(n)).toBe(true)
  })

  describe('the store not read yet', () => {
    const remoteState = (machines: unknown[]) => ({ available: true, bundled: { ok: false, why: 'none' }, machines, candidates: [] })
    const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)) })
    const bridge = (remote: Record<string, unknown>) => { (window as unknown as { electronAPI: Record<string, unknown> }).electronAPI.machines = { remote, saveContainer: undefined } }

    it('reads the machines when it opens, says it is checking, then takes the drive path; Save waits for the read', async () => {
      let answer: (v: unknown) => void = () => undefined
      const state = vi.fn(() => new Promise((r) => { answer = r }))
      bridge({ state, accounts: vi.fn().mockResolvedValue({ machines: [] }) })
      const n = await mount({ initial: sshInitial(), loaded: false })
      expect(state).toHaveBeenCalledTimes(1)
      expect(n.state('field-folder')).toBe('Checking')
      expect(hover(n)).toBe(MACHINES_NOT_READ_YET)
      expect(saveHeld(n)).toBe(true)
      await act(async () => { answer(remoteState([{ did: 'winbox', target: 'zoe@winbox.lan:22', label: 'Win box', kind: 'windows', shell: 'cmd.exe' }])) })
      await settle()
      expect(n.state('field-folder')).toBeNull()
      expect(saveHeld(n)).toBe(false)
    })

    it('the same read finds the machine not added: the add-it-first sentence once it has answered', async () => {
      bridge({ state: vi.fn().mockResolvedValue(remoteState([{ did: 'rocky', target: 'dev@rocky.lan:22', label: 'Rocky', kind: 'rocky' }])), accounts: vi.fn().mockResolvedValue({ machines: [] }) })
      const n = await mount({ initial: sshInitial(), loaded: false })
      await settle()
      expect(hover(n)).toBe(DRIVE_PATH_NEEDS_MACHINE)
    })

    it('a read that fails ends the wait: the rule reads no machine, so the add-it-first sentence, never a wait for ever', async () => {
      bridge({ state: vi.fn().mockRejectedValue(new Error('no answer')), accounts: vi.fn().mockRejectedValue(new Error('no answer')) })
      const n = await mount({ initial: sshInitial(), loaded: false })
      await settle()
      expect(hover(n)).toBe(DRIVE_PATH_NEEDS_MACHINE)
    })

    it('an edit of a folder only a Windows machine takes (a backslash) is not refused while the read is out', async () => {
      let answer: (v: unknown) => void = () => undefined
      bridge({ state: vi.fn(() => new Promise((r) => { answer = r })), accounts: vi.fn().mockResolvedValue({ machines: [] }) })
      const n = await mount({ initial: sshInitial({ remotePath: '~\\Work' }), loaded: false })
      expect(hover(n)).toBe(MACHINES_NOT_READ_YET)
      await act(async () => { answer(remoteState([{ did: 'winbox', target: 'zoe@winbox.lan:22', label: 'Win box', kind: 'windows', shell: 'cmd.exe' }])) })
      await settle()
      expect(n.state('field-folder')).toBeNull()
    })
  })
})
