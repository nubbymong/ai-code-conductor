/**
 * aicc_planning#514: what the close and update dialogs say each choice does
 * to the tabs open now (src/renderer/utils/closeDialogText.ts). A line per
 * kind of tab open, with its count; a kind with none open has no line; the
 * update dialog's kept count is main's answer, never the renderer's guess.
 */
import { describe, it, expect } from 'vitest'
import { closeDialogCounts, closeDialogText, sshKeepsRunning, updateKeepQuestion, type CloseDialogTab } from '../../../src/renderer/utils/closeDialogText'

let n = 0
const id = () => `tab-${++n}`
const agent = (extra: Partial<CloseDialogTab> = {}): CloseDialogTab => ({ id: id(), sessionType: 'local', ...extra })
const terminal = (extra: Partial<CloseDialogTab> = {}): CloseDialogTab => ({ id: id(), sessionType: 'local', shellOnly: true, ...extra })
/** An SSH Persistent tab: its config never chose a Connection. */
const sshPersistent = (extra: Partial<CloseDialogTab> = {}): CloseDialogTab => ({ id: id(), sessionType: 'ssh', sshConfig: {}, ...extra })
const signIn = (): CloseDialogTab => ({ id: id(), sessionType: 'local', shellOnly: true, transient: true })
const many = <T,>(count: number, make: () => T): T[] => Array.from({ length: count }, make)
const none = { agents: 0, terminals: 0 }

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
})

describe('updateKeepQuestion: what the dialog asks main about', () => {
  it('the local saved tabs only, split into agent sessions and Terminal only tabs, ids only', () => {
    const a = agent()
    const t = terminal()
    const q = updateKeepQuestion([a, t, sshPersistent(), signIn(), { id: id(), sessionType: 'ssh', sshConfig: { detachable: false } }])
    expect(q).toEqual({ agents: [a.id], terminals: [t.id] })
  })
})

describe('the update dialog', () => {
  it('the example: 4 kept, 3 SSH Persistent, 2 restart, each kind its own line, in that order', () => {
    const tabs = [...many(6, () => agent()), ...many(3, () => sshPersistent())]
    const text = closeDialogText('update', tabs, { agents: 4, terminals: 0 })
    expect(text.lines).toEqual([
      '4 keep running through the update and are back in their tabs straight away.',
      '3 SSH sessions keep running on their hosts and reconnect.',
      '2 restart and pick up their conversations.',
    ])
  })

  it('kept counts both kinds; the Terminal only tabs not kept start again', () => {
    const tabs = [...many(2, () => agent()), ...many(5, () => terminal())]
    expect(closeDialogText('update', tabs, { agents: 2, terminals: 3 }).lines).toEqual([
      '5 keep running through the update and are back in their tabs straight away.',
      '2 terminals start again.',
    ])
  })

  it('one of a kind reads in the singular', () => {
    const tabs = [agent(), agent(), terminal(), sshPersistent(), signIn()]
    expect(closeDialogText('update', tabs, { agents: 1, terminals: 0 }).lines).toEqual([
      '1 keeps running through the update and is back in its tab straight away.',
      '1 SSH session keeps running on its host and reconnects.',
      '1 restarts and picks up its conversation.',
      '1 terminal starts again.',
      '1 sign-in or install tab ends.',
    ])
  })

  it('a kind with none open has no line (nothing kept: no kept line, no SSH: no SSH line)', () => {
    const text = closeDialogText('update', [agent(), agent(), agent()], none)
    expect(text.lines).toEqual(['3 restart and pick up their conversations.'])
    expect(text.lines.join(' ')).not.toMatch(/\b0\b/)
  })

  it('every agent kept leaves no restart line', () => {
    expect(closeDialogText('update', [agent(), agent()], { agents: 2, terminals: 0 }).lines).toEqual([
      '2 keep running through the update and are back in their tabs straight away.',
    ])
  })

  it("main's answer above the tabs asked about counts as all of them, never more", () => {
    const c = closeDialogCounts('update', [agent(), terminal()], { agents: 9, terminals: 9 })
    expect(c).toMatchObject({ total: 2, kept: 2, resume: 0, fresh: 0 })
  })

  it('sign-in and install tabs, plural', () => {
    expect(closeDialogText('update', [signIn(), signIn()], none).lines).toEqual(['2 sign-in or install tabs end.'])
  })
})

describe('the quit dialog', () => {
  it('held sessions end at a quit: nothing is kept, whatever is passed', () => {
    const tabs = [agent(), agent(), terminal()]
    const c = closeDialogCounts('close', tabs, { agents: 2, terminals: 1 })
    expect(c.kept).toBe(0)
    expect(closeDialogText('close', tabs, { agents: 2, terminals: 1 }).lines).toEqual([
      '2 end and pick up their conversations at the next launch.',
      '1 terminal ends and starts again at the next launch.',
    ])
  })

  it('SSH Persistent sessions keep running on their hosts; singular forms', () => {
    expect(closeDialogText('close', [agent(), sshPersistent(), terminal(), signIn()], none).lines).toEqual([
      '1 ends and picks up its conversation at the next launch.',
      '1 SSH session keeps running on its host and reconnects at the next launch.',
      '1 terminal ends and starts again at the next launch.',
      '1 sign-in or install tab ends.',
    ])
    expect(closeDialogText('close', [sshPersistent(), sshPersistent()], none).lines).toEqual([
      '2 SSH sessions keep running on their hosts and reconnect at the next launch.',
    ])
  })

  it('never says the update line', () => {
    const text = closeDialogText('close', [agent(), terminal()], { agents: 1, terminals: 1 })
    expect(text.lines.join(' ')).not.toContain('through the update')
  })
})

describe('the Close sessions line', () => {
  it('ends all of them when no SSH session keeps running', () => {
    expect(closeDialogText('update', [...many(4, () => agent()), ...many(3, () => terminal())], { agents: 4, terminals: 0 }).close).toBe('Close sessions ends all 7.')
    expect(closeDialogText('close', [agent()], none).close).toBe('Close sessions ends it.')
  })

  it('says the SSH Persistent sessions keep running: their tabs close, the hosts keep them', () => {
    expect(closeDialogText('update', [agent(), agent(), sshPersistent(), sshPersistent(), sshPersistent()], none).close)
      .toBe('Close sessions ends 2 and closes every tab; the 3 SSH sessions keep running on their hosts.')
    expect(closeDialogText('close', [agent(), sshPersistent()], none).close)
      .toBe('Close sessions ends 1 and closes every tab; the SSH session keeps running on its host.')
  })

  it('only SSH Persistent tabs: it closes the tabs and ends nothing', () => {
    expect(closeDialogText('close', [sshPersistent(), sshPersistent()], none).close).toBe('Close sessions closes every tab; the 2 SSH sessions keep running on their hosts.')
    expect(closeDialogText('close', [sshPersistent()], none).close).toBe('Close sessions closes its tab; the SSH session keeps running on its host.')
  })
})

describe('plain text', () => {
  it('no em dash, no curly quotes, every line a sentence', () => {
    const tabs = [agent(), agent(), terminal(), terminal(), sshPersistent(), sshPersistent(), signIn(), signIn()]
    for (const mode of ['close', 'update'] as const) {
      const text = closeDialogText(mode, tabs, { agents: 1, terminals: 1 })
      for (const line of [...text.lines, text.close]) {
        expect(line).not.toMatch(/[—‘’“”]/)
        expect(line).toMatch(/^[0-9A-Z].*\.$/)
      }
    }
  })
})
