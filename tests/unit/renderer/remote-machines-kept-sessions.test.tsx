// @vitest-environment jsdom
//
// The sessions a machine's helper keeps (plan 2.1.3-beta.19 section 1.2;
// aicc_planning#437; planning #518), on the Machines page as 2.1.3-beta.32
// lane L6 draws them (the approved mockup "Accounts and Machines" v3): a
// count and a chip each on the machine's card, and a row each in its bar's
// Running section, with the session's word as its chip's label ("In a tab",
// "No tab", "No tab, ends soon", "In a tab, detached", "No tab, ended") and
// its actions in the row's menu. One with a config the app holds offers
// Re-attach and End, one with none End only, one an attached tab shows Go
// to tab and no End, one an open tab is not attached to Go to tab and End.
// With remote sessions off a kept session is still listed and can be ended,
// and Re-attach is not offered (the list says the switch is off, with Turn
// on). End asks "End <name>?" first, sends the machine and the helper's
// session id, and drops a left-running entry once it is ended. A machine
// whose sessions did not list says so in its bar's Connection section; its
// notes (no CLI build, no Claude Code) are rows of its Software section.
//
// PURE: the real page, a fake window.electronAPI.machines, no IPC.
import React from 'react'
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import type { RemoteSessionsState } from '../../../src/shared/remote-machines'
import { $, $$, click, install, machine, mount, pick, remoteState, unmount, visible } from './machines-harness'

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { useDetachedRemotesStore } = await import('../../../src/renderer/stores/detachedRemotesStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')

const DID = 'd'.repeat(32)
const SID_A = `rm${'a'.repeat(30)}`
const SID_B = `rm${'b'.repeat(30)}`
const SID_C = `rm${'c'.repeat(30)}`
const PI = machine({ did: DID, label: 'Pi', name: 'Pi (dev@pi.lan:22)', target: 'dev@pi.lan:22', kind: 'pi', os: 'Raspberry Pi OS 12', arch: 'arm64' })
const rows = [
  { sid: SID_A, appSessionId: 'left-1', untilEnded: true, attached: false, running: true },
  { sid: SID_B, appSessionId: 'orphan-1', untilEnded: true, attached: false, running: true },
  { sid: SID_C, appSessionId: 'open-1', untilEnded: true, attached: true, running: true },
]
const listed = (sessions = rows): RemoteSessionsState => ({ machines: [{ did: DID, ok: true, sessions }] })
const page = () => <MachinesPage active />

function setUp(opts: { switchOn?: boolean; sessions?: RemoteSessionsState; machines?: ReturnType<typeof machine>[] } = {}) {
  const f = install({ remote: remoteState(opts.machines ?? [PI], { switchOn: opts.switchOn ?? true }), sessions: opts.sessions ?? listed() })
  ;(window as any).electronAPI.session = { save: vi.fn(async () => true) }
  return f
}
const rowOf = (sid: string) => $$('machines-bar-running-row').find((r) => r.dataset.key === `kept:${DID}:${sid}`) as HTMLElement | undefined
const wordOf = (sid: string) => rowOf(sid)?.querySelector('[data-testid="machines-bar-running-chip"]')?.getAttribute('aria-label')
const menuOf = (sid: string) => rowOf(sid)?.querySelector('[data-testid="machines-bar-running-menu"]') as HTMLElement
/** The keys of a row's menu items, the menu closed again after. */
async function itemsOf(sid: string): Promise<string[]> {
  await click(menuOf(sid))
  const menu = $('machines-bar-running-menu-menu')
  const keys = [...(menu?.querySelectorAll('[data-testid^="machines-bar-running-menu-"]') ?? [])]
    .map((b) => (b as HTMLElement).dataset.testid!.slice('machines-bar-running-menu-'.length))
    .filter((k) => !k.endsWith('-why'))
  await click(menuOf(sid))
  return keys
}
const openBar = () => click($('remote-machine'))

beforeEach(() => {
  useDetachedRemotesStore.setState({ entries: [{ sessionId: 'left-1', configId: 'cfg-pi', host: 'pi.lan', username: 'dev', remotePath: '~/work', port: 22, mux: 'helper', did: DID, label: 'Pi work', detachedAt: 1 }] })
  useConfigStore.setState({ configs: [{ id: 'cfg-pi', label: 'Pi', sessionType: 'ssh', sshConfig: { host: 'pi.lan', port: 22, username: 'dev', remotePath: '~/work' } }] as never })
  useSessionStore.setState({ sessions: [{ id: 'open-1', label: 'Open tab', sessionType: 'ssh', status: 'idle', createdAt: 1 }] as never, activeSessionId: null })
})
afterEach(() => {
  unmount()
  useSessionStore.setState({ sessions: [], activeSessionId: null })
  useDetachedRemotesStore.setState({ entries: [] })
})

describe('a machine\'s kept sessions', () => {
  it('one on no account carries its connection as the mockup\'s pill: the link mark and SSH, in green, named SSH Persistent', async () => {
    setUp()
    await mount(page())
    await openBar()
    const pill = rowOf(SID_B)?.querySelector('[data-testid="machines-bar-running-connection"]') as HTMLElement
    expect(pill.getAttribute('role')).toBe('img')
    expect(pill.getAttribute('aria-label')).toBe('SSH Persistent')
    expect(pill.getAttribute('title')).toBe('SSH Persistent')
    expect(pill.dataset.conn).toBe('pssh')
    expect(pill.querySelector('svg')).toBeTruthy()
    expect(pill.textContent).toBe('SSH')
    expect(pill.style.color).toBe('var(--color-green)')
    expect(pill.className).toContain('rounded-full')
  })

  it('a plain SSH one: SSH in blue, no link mark; a terminal\'s words stand as they are', async () => {
    const { ConnectionPill } = await import('../../../src/renderer/components/machines/BarParts')
    await mount(<div><ConnectionPill words="SSH" testId="plain" /><ConnectionPill words="Terminal" testId="term" /></div>)
    const plain = $('plain') as HTMLElement
    expect(plain.getAttribute('aria-label')).toBe('SSH')
    expect(plain.dataset.conn).toBe('ssh')
    expect(plain.querySelector('svg')).toBeNull()
    expect(plain.style.color).toBe('var(--color-blue)')
    expect($('term')?.textContent).toBe('Terminal')
    expect($('term')?.getAttribute('role')).toBeNull()
  })

  it('on its card: a count and a chip each; solid for one a tab shows, an outline without', async () => {
    setUp()
    await mount(page())
    expect(visible($('remote-machine-sessions-pill'))).toBe('3 sessions')
    const chips = [...($('remote-machine-sessions-chips')?.querySelectorAll('i') ?? [])] as HTMLElement[]
    expect(chips.map((c) => [c.getAttribute('title'), c.dataset.inTab])).toEqual([['Pi work', 'false'], ['Session orphan-1', 'false'], ['Open tab', 'true']])
  })

  it('in its bar, a row each: Re-attach and End with a config, End only without, Go to tab and no End for one an attached tab shows', async () => {
    setUp()
    await mount(page())
    await openBar()
    expect(visible(rowOf(SID_A)?.querySelector('[data-testid="machines-bar-running-name"]'))).toBe('Pi work')
    expect(wordOf(SID_A)).toBe('No tab')
    expect(await itemsOf(SID_A)).toEqual(['reattach', 'end'])
    expect(wordOf(SID_B)).toBe('No tab')
    expect(await itemsOf(SID_B)).toEqual(['end'])
    expect(visible(rowOf(SID_C)?.querySelector('[data-testid="machines-bar-running-name"]'))).toBe('Open tab')
    expect(wordOf(SID_C)).toBe('In a tab')
    expect(await itemsOf(SID_C)).toEqual(['go-to-tab'])
  })

  it('one its away clock ends reads No tab, ends soon; one whose program ended, No tab, ended', async () => {
    const SID_E = `rm${'f'.repeat(30)}`
    const SID_F = `rm${'9'.repeat(30)}`
    setUp({ sessions: listed([
      { sid: SID_E, appSessionId: null, untilEnded: false, attached: false, running: true },
      { sid: SID_F, appSessionId: null, untilEnded: true, attached: false, running: false },
    ] as never) })
    await mount(page())
    await openBar()
    expect(wordOf(SID_E)).toBe('No tab, ends soon')
    expect(wordOf(SID_F)).toBe('No tab, ended')
  })

  // Fix round 2 (beta.19): a tab open on a kept session it is not attached to
  // (a restored marked tab with the switch off, a start that failed, a link
  // that stayed down) is told to End it on this page, so its row offers End.
  it('a row whose open tab is not attached to it: In a tab, detached; Go to tab and End, no Re-attach; End sends the machine and the session', async () => {
    const SID_D = `rm${'e'.repeat(30)}`
    useSessionStore.setState({ sessions: [{ id: 'open-1', label: 'Open tab', sessionType: 'ssh', status: 'idle', createdAt: 1 }, { id: 'open-2', label: 'Unattached tab', sessionType: 'ssh', status: 'idle', createdAt: 2 }] as never, activeSessionId: null })
    const f = setUp({ sessions: listed([...rows, { sid: SID_D, appSessionId: 'open-2', untilEnded: true, attached: false, running: true }]) })
    await mount(page())
    await openBar()
    expect(wordOf(SID_D)).toBe('In a tab, detached')
    expect(await itemsOf(SID_D)).toEqual(['go-to-tab', 'end'])
    await click(await pick(menuOf(SID_D), 'end'))
    expect(visible($('machines-bar-running-question'))).toBe('End Unattached tab? End Keep it')
    await click($('machines-bar-running-question-confirm'))
    expect(f.remote.endSession).toHaveBeenCalledWith(DID, SID_D)
    expect(visible($('machines-toast'))).toBe('Unattached tab ended')
  })

  it('End on a kept row asks first, Keep it focused: nothing ends until you confirm; Keep it backs out to the row\'s menu', async () => {
    const f = setUp()
    await mount(page())
    await openBar()
    await click(await pick(menuOf(SID_A), 'end'))
    expect(visible($('machines-bar-running-question-text'))).toBe('End Pi work?')
    expect(document.activeElement).toBe($('machines-bar-running-question-keep'))
    expect(f.remote.endSession).not.toHaveBeenCalled()
    await click($('machines-bar-running-question-keep'))
    expect($('machines-bar-running-question')).toBeNull()
    expect(document.activeElement).toBe(menuOf(SID_A))
    expect(f.remote.endSession).not.toHaveBeenCalled()
  })

  it('with remote sessions off: still listed and ended from here; Re-attach is not offered; the list says it is off, with Turn on', async () => {
    const f = setUp({ switchOn: false })
    await mount(page())
    expect(visible($('remote-off'))).toBe('Remote sessions off Turn on')
    await openBar()
    expect(rowOf(SID_A)).toBeTruthy()
    expect(await itemsOf(SID_A)).toEqual(['end'])
    await click(await pick(menuOf(SID_A), 'end'))
    await click($('machines-bar-running-question-confirm'))
    expect(f.remote.endSession).toHaveBeenCalledWith(DID, SID_A)
    // Ended: its left-running entry goes, so it is not offered again.
    expect(useDetachedRemotesStore.getState().entries).toEqual([])
    expect(useSessionStore.getState().sessions.map((s) => s.id)).toEqual(['open-1'])
  })

  it('Re-attach with remote sessions on opens it in a tab, marked as kept on its machine, with its own session id', async () => {
    setUp()
    await mount(page())
    await openBar()
    await click(await pick(menuOf(SID_A), 'reattach'))
    const opened = useSessionStore.getState().sessions.find((s) => s.id === 'left-1') as { remoteVia?: string; remoteDid?: string } | undefined
    expect(opened).toMatchObject({ remoteVia: 'helper', remoteDid: DID })
    expect(useDetachedRemotesStore.getState().entries).toEqual([])
  })

  it('a machine whose sessions did not list: Sessions, Not listed, in its bar\'s Connection, the reason its hover', async () => {
    setUp({ sessions: { machines: [{ did: DID, ok: false, why: 'pi.lan could not be reached', whyCode: 'sessions-not-listed' }] } })
    await mount(page())
    await openBar()
    expect(visible($('machines-bar-connection-sessions-not-listed'))).toBe('Sessions Not listed')
    expect($('machines-bar-connection-sessions-not-listed')?.querySelector('[title]')?.getAttribute('title')).toBe('pi.lan could not be reached')
    expect(visible($('machines-bar-running-empty'))).toBe('No sessions')
  })

  it('SSH Persistent on a machine whose logind ends your processes: SSH Persistent, Usual path, the note its hover; only while remote sessions are on', async () => {
    const note = 'SSH Persistent tabs keep the usual SSH path here: its logind ends your processes when you log out (KillUserProcesses yes, Linger no).'
    const pi = { ...PI, persistentCode: 'persistent-usual-path' as const, persistentNote: note, persistentTone: 'warn' as const }
    setUp({ machines: [pi] })
    await mount(page())
    await openBar()
    expect(visible($('machines-bar-connection-persistent-usual-path'))).toBe('SSH Persistent Usual path')
    expect($('machines-bar-connection-persistent-usual-path')?.querySelector('[title]')?.getAttribute('title')).toBe(note)
    unmount()
    setUp({ machines: [pi], switchOn: false })
    await mount(page())
    await openBar()
    expect($('machines-bar-connection')).toBeNull()
  })

  // 2.1.3-beta.29 (plan D7) and 2.1.3-beta.30 (L5.8, #531): a machine with no
  // vendor CLI build, or whose Check found no Claude Code, says so in its
  // Software rows, one word each; a machine without either note shows the
  // version its Check read.
  it('the no-CLI and no-Claude-Code notes: Software rows, No build and Not found; none on a machine without them', async () => {
    setUp({ machines: [
      { ...PI, noCliNote: 'x', claudeVersion: undefined },
      { ...PI, did: 'e'.repeat(32), label: 'Other', noClaudeNote: 'x', claudeVersion: undefined },
      { ...PI, did: 'f'.repeat(32), label: 'Third', claudeVersion: '2.1.332' },
    ] })
    await mount(page())
    const open = async (name: string) => click($$('remote-machine').find((c) => c.querySelector('[data-testid="remote-machine-name"]')?.textContent === name))
    await open('Pi')
    expect(visible($('machines-bar-harness-claude'))).toBe('No build')
    await open('Other')
    expect(visible($('machines-bar-harness-claude'))).toBe('Not found')
    await open('Third')
    expect(visible($('machines-bar-harness-claude'))).toBe('2.1.332')
    expect(document.body.textContent).not.toMatch(/PATH|login shell/)
  })
})
