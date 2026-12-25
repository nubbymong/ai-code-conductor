/**
 * Which open tabs the close and update dialog says keep running, and which it
 * asks main about (src/renderer/utils/closeDialogText.ts).
 */
import { describe, it, expect, vi } from 'vitest'
import fs from 'fs'
import path from 'path'

// The shared SSH Persistent rule, as main's route reads it, watched: the
// dialog must go by this function, not by a copy of its rule.
vi.mock('../../../src/shared/ssh-persistent', async (actual) => {
  const real = await actual<typeof import('../../../src/shared/ssh-persistent')>()
  return { persistentTab: vi.fn(real.persistentTab) }
})

import { sshKeepsRunning, updateKeepQuestion, type CloseDialogTab } from '../../../src/renderer/utils/closeDialogText'
import { persistentTab } from '../../../src/shared/ssh-persistent'

const readSrc = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8').replace(/\r\n/g, '\n')

let n = 0
const id = () => `tab-${++n}`
const agent = (extra: Partial<CloseDialogTab> = {}): CloseDialogTab => ({ id: id(), sessionType: 'local', ...extra })
const terminal = (extra: Partial<CloseDialogTab> = {}): CloseDialogTab => ({ id: id(), sessionType: 'local', shellOnly: true, ...extra })
/** An SSH Persistent tab: its config never chose a Connection. */
const sshPersistent = (extra: Partial<CloseDialogTab> = {}): CloseDialogTab => ({ id: id(), sessionType: 'ssh', sshConfig: {}, ...extra })
const signIn = (): CloseDialogTab => ({ id: id(), sessionType: 'local', shellOnly: true, transient: true })
/** An agent tab that started nothing: its provider cannot launch, or its start was refused. */
const idle = (extra: Partial<CloseDialogTab> = {}): CloseDialogTab => agent({ neverStarted: true, ...extra })

describe('sshKeepsRunning: the SSH Persistent rule', () => {
  it('a config that never chose a Connection, or chose SSH Persistent, keeps running', () => {
    expect(sshKeepsRunning(sshPersistent())).toBe(true)
    expect(sshKeepsRunning(sshPersistent({ sshConfig: { detachable: true } }))).toBe(true)
  })
  it('a config set to end with the connection does not', () => {
    expect(sshKeepsRunning(sshPersistent({ sshConfig: { detachable: false } }))).toBe(false)
  })
  it('a Terminal only SSH tab, a local tab, an SSH tab with no config, a sign-in tab do not', () => {
    expect(sshKeepsRunning(sshPersistent({ shellOnly: true }))).toBe(false)
    expect(sshKeepsRunning(agent())).toBe(false)
    expect(sshKeepsRunning({ id: id(), sessionType: 'ssh' })).toBe(false)
    expect(sshKeepsRunning(sshPersistent({ transient: true }))).toBe(false)
  })
  it('what the start said wins: kept by the helper there, not kept, anchored, no tmux', () => {
    expect(sshKeepsRunning(sshPersistent({ sshConfig: { detachable: false }, remoteVia: 'helper' }))).toBe(true)
    expect(sshKeepsRunning(sshPersistent({ remoteVia: 'helper', remoteNotKept: true }))).toBe(false)
    expect(sshKeepsRunning(sshPersistent({ remoteAnchored: true }))).toBe(false)
    expect(sshKeepsRunning(sshPersistent({ sshTmuxPersistent: false }))).toBe(false)
  })
  it('a tab that started nothing (neverStarted: its provider off, its launch refused) runs nothing on its host, and is not counted as keeping running', () => {
    expect(sshKeepsRunning(sshPersistent({ neverStarted: true }))).toBe(false)
    expect(sshKeepsRunning(sshPersistent({ neverStarted: true, remoteVia: 'helper' }))).toBe(false)
  })
  it('nothing probes a restored tab any more (2.1.3-beta.42): no flag of a session found gone changes whether a tab keeps running', () => {
    expect(sshKeepsRunning(sshPersistent({ sshRemoteReattachGone: true } as never))).toBe(true)
  })
  it("the config part is main's own rule (shared/ssh-persistent.ts persistentTab), not a copy of it", () => {
    for (const config of [{}, { detachable: true }, { detachable: false }]) {
      for (const shellOnly of [false, true]) {
        expect(sshKeepsRunning(sshPersistent({ sshConfig: config, shellOnly })), JSON.stringify({ config, shellOnly })).toBe(persistentTab(config, shellOnly))
      }
    }
    // The dialog asks the shared function itself: what it answers, the dialog says.
    const rule = vi.mocked(persistentTab)
    rule.mockClear()
    rule.mockReturnValueOnce(false)
    expect(sshKeepsRunning(sshPersistent({ sshConfig: {} }))).toBe(false)
    expect(rule).toHaveBeenCalledWith({}, false)
    rule.mockReturnValueOnce(true)
    expect(sshKeepsRunning(sshPersistent({ sshConfig: { detachable: false } }))).toBe(true)
    // And main's route has no copy of its own.
    const route = readSrc('src/main/remote-helper/route.ts')
    expect(route).not.toMatch(/function persistentTab[(]/)
    expect(route).toContain("import { persistentTab } from '../../shared/ssh-persistent'")
    expect(readSrc('src/main/remote-helper/index.ts')).toContain("import { persistentTab } from '../../shared/ssh-persistent'")
  })
})

describe('updateKeepQuestion: what the dialog asks main about', () => {
  it('the local saved tabs only, split into agent sessions and Terminal only tabs, ids only', () => {
    const a = agent()
    const t = terminal()
    const q = updateKeepQuestion([a, t, sshPersistent(), signIn(), { id: id(), sessionType: 'ssh', sshConfig: { detachable: false } }])
    expect(q).toEqual({ agents: [a.id], terminals: [t.id] })
  })

  it('a tab that has not started has no session to hold: it is not asked about', () => {
    const a = agent()
    const t = terminal()
    const q = updateKeepQuestion([a, idle(), t, idle()])
    expect(q).toEqual({ agents: [a.id], terminals: [t.id] })
    // A Terminal only tab that started nothing is still a terminal, and is asked about.
    const t2 = terminal({ neverStarted: true })
    expect(updateKeepQuestion([t2]).terminals).toEqual([t2.id])
  })
})
