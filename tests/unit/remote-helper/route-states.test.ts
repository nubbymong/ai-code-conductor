// @vitest-environment jsdom
/**
 * 2.1.3-beta.38 (the remote cutover, ADR-046): the state on the tab.
 *
 * Every reason a remote tab's route can give has a state (shared/
 * remote-machines.ts REMOTE_ROUTE_STATES, one closed map by KEY) and at most
 * one action of 1 to 3 words. The owner's rule (8 Dec 2026): no explanatory
 * sentences, a state and short actions. The same map feeds the tab's toast,
 * the terminal line of a tab that started nothing, the hand-over notice's
 * states and the Machines page's SSH Persistent row: one state, one wording.
 * The toast reads the KEY main's note leads with (routeNoteOf), never the
 * sentence after it.
 *
 * Mutants this must catch: a state worded as a sentence; an action of more
 * than three words; a key with no state; the toast reading the sentence; a
 * state worded two ways across the surfaces.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import {
  REMOTE_ROUTE_ACTION_WORDS, REMOTE_ROUTE_REASONS, REMOTE_ROUTE_STATES, REMOTE_USUAL_PATH_NOTE_MAX, REMOTE_USUAL_PATH_STATE,
  routeNoteFrom, routeNoteOf, routeStateLine, type RemoteRouteReason,
} from '../../../src/shared/remote-machines'
import { ROUTE_WHY } from '../../../src/main/remote-helper/route'
import { ROUTE_REASON_STATE } from '../../../src/main/update-handover'
import { MACHINE_REASON_WORDS } from '../../../src/shared/machine-reason-words'
import { restoreUsualPaths, takeTheUsualPath } from './old-path-seam'

const KEYS = Object.keys(REMOTE_ROUTE_REASONS) as RemoteRouteReason[]
const wordsOf = (s: string): number => s.trim().split(/\s+/).length

describe('every reason key has a state and at most one action', () => {
  it('the map is closed over the reason keys, both ways', () => {
    expect(Object.keys(REMOTE_ROUTE_STATES).sort()).toEqual([...KEYS].sort())
    expect(Object.keys(ROUTE_WHY).sort()).toEqual([...KEYS].sort())
    console.log(`[route-states] ${KEYS.length} reason keys, ${new Set(KEYS.map((k) => REMOTE_ROUTE_STATES[k].state)).size} states`)
  })

  it('a state is a few words, capitalised, with no full stop and no sentence', () => {
    for (const k of KEYS) {
      const { state } = REMOTE_ROUTE_STATES[k]
      expect(state, k).toMatch(/^[A-Z][A-Za-z -]*[a-z]$/)
      expect(wordsOf(state), k).toBeLessThanOrEqual(4)
      expect(state, k).not.toMatch(/[.:;,]/)
    }
  })

  it('an action is one to three words, or none', () => {
    for (const k of KEYS) {
      const { action } = REMOTE_ROUTE_STATES[k]
      if (action === null) continue
      const words = REMOTE_ROUTE_ACTION_WORDS[action]
      expect(wordsOf(words), k).toBeGreaterThanOrEqual(1)
      expect(wordsOf(words), k).toBeLessThanOrEqual(3)
      expect(words, k).not.toMatch(/[.:;,]/)
    }
  })

  it('the states by class, as the brief names them', () => {
    const want: Record<RemoteRouteReason, [string, string | null]> = {
      notAdded: ['Needs helper', 'Install'],
      notChecked: ['Not checked', 'Check'],
      cleanUpUnknown: ['Not checked', 'Check'],
      oldHelper: ['Helper update failed', 'Retry'],
      noHelper: ['No helper build', null],
      passwordSaved: ['Saved password not usable', 'Edit config'],
      windowsShell: ['Shell not supported', 'Check'],
      launch: ['Launch not made', 'Check'],
      sudoNotByName: ['Sudo asks in terminal', null],
      windowsSudo: ['Sudo asks in terminal', null],
      cleanUpUnread: ['Not kept', null],
      containerUnread: ['Runtime not valid', 'Edit config'],
      containerNotFound: ['Not found', 'Edit config'],
      containerStopped: ['Stopped', 'Retry'],
      containerNotSupported: ['Not supported', null],
      containerNoEngine: ['No engine', 'Check'],
      containerSudo: ['Needs sudo password', 'Edit config'],
      containerCommandFailed: ['Command failed', 'Retry'],
      postCommandOpens: ['Opens a shell', 'Edit config'],
      // 2.1.3-beta.39 (lane LEG39, PR 5): lifted; nothing starts, and the state names the one step.
      password: ['No password sign-in', 'Edit config'],
      oldSsh: ['Update ssh', 'Check'],
      sessionUnderTmux: ['Under tmux', 'End'],
      restoredUnmarked: ['Under tmux', 'End'],
      configUnderTmux: ['Under tmux', 'End'],
    }
    for (const k of KEYS) {
      const { state, action } = REMOTE_ROUTE_STATES[k]
      expect([state, action ? REMOTE_ROUTE_ACTION_WORDS[action] : null], k).toEqual(want[k])
    }
  })

  // 2.1.3-beta.39 (lane LEG39, PR 4 and PR 5): the list is empty, so no key reads Usual SSH path; a NOT-YET key added again would.
  it('every NOT-YET key reads Usual SSH path; no other key does (none does while the list is empty)', () => {
    for (const k of KEYS) {
      expect(REMOTE_ROUTE_STATES[k].state === REMOTE_USUAL_PATH_STATE, k).toBe(REMOTE_ROUTE_REASONS[k].class === 'notYet')
    }
  })

  it('a reason that starts nothing and that one press mends names that press', () => {
    for (const k of KEYS) {
      const c = REMOTE_ROUTE_REASONS[k].class
      // A reason no press mends: no helper build for the system (noHelper), and a container the helper cannot run in (a Windows container, a system with no build).
      if ((c === 'machine' || c === 'refused') && k !== 'noHelper' && k !== 'containerNotSupported') expect(REMOTE_ROUTE_STATES[k].action, k).not.toBeNull()
    }
  })
})

describe('one state, one wording, across the surfaces', () => {
  it('the terminal line is the state, then its action', () => {
    expect(routeStateLine('notAdded')).toBe('Needs helper: Install')
    expect(routeStateLine('noHelper')).toBe('No helper build')
    for (const k of KEYS) expect(routeStateLine(k).startsWith(REMOTE_ROUTE_STATES[k].state), k).toBe(true)
  })

  it('the hand-over notice words a reason it shares with the route as the route does', async () => {
    const { HANDOVER_REASON_WORDS } = await import('../../../src/renderer/lib/update-handover')
    // The hand-over reasons that are the route's own states (the rest name a
    // shape, Post-connect command, In a container, as why it was not kept).
    const same: RemoteRouteReason[] = ['notAdded', 'notChecked', 'cleanUpUnknown', 'noHelper', 'oldHelper']
    for (const k of same) expect(HANDOVER_REASON_WORDS[ROUTE_REASON_STATE[k]], k).toBe(REMOTE_ROUTE_STATES[k].state)
    expect(HANDOVER_REASON_WORDS.notKept).toBe(REMOTE_ROUTE_STATES.cleanUpUnread.state)
  })

  it('the Machines page words its SSH Persistent row and the helper update as the route does', () => {
    expect(MACHINE_REASON_WORDS['persistent-usual-path'].line).toBe(REMOTE_ROUTE_STATES.cleanUpUnread.state)
    expect(MACHINE_REASON_WORDS['persistent-unknown'].line).toBe(REMOTE_ROUTE_STATES.cleanUpUnknown.state)
    expect(MACHINE_REASON_WORDS['persistent-unknown'].action).toBe(REMOTE_ROUTE_ACTION_WORDS.check)
    expect(MACHINE_REASON_WORDS['helper-update-failed'].line).toBe(REMOTE_ROUTE_STATES.oldHelper.state)
    expect(MACHINE_REASON_WORDS['helper-update-failed'].action).toBe(REMOTE_ROUTE_ACTION_WORDS.retry)
  })

  it('no two states differ only by case or spacing', () => {
    const states = [...new Set(KEYS.map((k) => REMOTE_ROUTE_STATES[k].state))]
    const norm = states.map((s) => s.toLowerCase().replace(/\s+/g, ''))
    expect(new Set(norm).size).toBe(states.length)
  })
})

describe('the note leads with the key, and the key is what is read', () => {
  it('a NOT-YET note and a start-nothing note, each with its own sentence', () => {
    // 2.1.3-beta.39 (lane LEG39): the NOT-YET list is empty (PR 2 lifted postCommandShell, PR 4 postCommandOpens, PR 5 password), so every
    // note says it cannot start; the sentence of a NOT-YET one is still built by routeNoteOf until the deletion lane, and a key counted
    // as NOT-YET for this one check (old-path-seam.ts) reads it.
    expect(routeNoteOf('password', ROUTE_WHY.password)).toBe(`password: This tab cannot start through the session helper now: ${ROUTE_WHY.password}.`)
    takeTheUsualPath('password')
    try {
      expect(routeNoteOf('password', ROUTE_WHY.password)).toBe(`password: This tab took the usual SSH path, not the session helper, because ${ROUTE_WHY.password}.`)
    } finally {
      restoreUsualPaths()
    }
    expect(routeNoteOf('postCommandOpens', ROUTE_WHY.postCommandOpens)).toBe(`postCommandOpens: This tab cannot start through the session helper now: ${ROUTE_WHY.postCommandOpens}.`)
    // 2.1.3-beta.39 (lane CPC39): a container config's command that did not succeed on the machine starts nothing in the container: a note of its own key, said as a start-nothing one.
    expect(routeNoteOf('containerCommandFailed', ROUTE_WHY.containerCommandFailed)).toBe(`containerCommandFailed: This tab cannot start through the session helper now: ${ROUTE_WHY.containerCommandFailed}.`)
    expect(KEYS).not.toContain('containerPostCommand')
    // 2.1.3-beta.39 (containers under machines, PR 4): a container on a Windows machine goes through the session helper, so it has no key here.
    expect(KEYS).not.toContain('windowsContainer')
    expect(Object.keys(ROUTE_WHY)).not.toContain('windowsContainer')
    expect(routeNoteOf('notAdded', ROUTE_WHY.notAdded)).toBe(`notAdded: This tab cannot start through the session helper now: ${ROUTE_WHY.notAdded}.`)
  })

  // 2.1.3-beta.39 (lane LEG39, PR 1): a tab under tmux is attached to by the helper: its note is neither the usual SSH path's nor a start-nothing one's.
  it('a note of a tab under tmux says it is attached to its session, never the usual SSH path nor that it cannot start', () => {
    for (const reason of ['sessionUnderTmux', 'restoredUnmarked', 'configUnderTmux'] as const) {
      const note = routeNoteOf(reason, ROUTE_WHY[reason])
      expect(note, reason).toBe(`${reason}: This tab is attached to its session under tmux, because ${ROUTE_WHY[reason]}.`)
      expect(note, reason).not.toMatch(/usual SSH path|cannot start/)
      expect(routeNoteFrom(note)?.reason, reason).toBe(reason)
    }
  })

  it('read back: its key and its sentence; a note with no key reads as none', () => {
    expect(routeNoteFrom(routeNoteOf('oldHelper', ROUTE_WHY.oldHelper))).toEqual({ reason: 'oldHelper', sentence: `This tab cannot start through the session helper now: ${ROUTE_WHY.oldHelper}.` })
    expect(routeNoteFrom('This tab took the usual SSH path, not the session helper, because x.')).toBeNull()
    expect(routeNoteFrom('notAKey: words')).toBeNull()
    expect(routeNoteFrom('toString: words')).toBeNull()
    expect(routeNoteFrom(42)).toBeNull()
  })

  it('bounded, never cut inside a character', () => {
    const long = routeNoteOf('launch', `x${'\u{1F600}'.repeat(2000)}`)
    expect(long.length).toBeLessThanOrEqual(REMOTE_USUAL_PATH_NOTE_MAX)
    expect(long.endsWith('...')).toBe(true)
    const before = long.charCodeAt(long.length - 4)
    expect(before >= 0xd800 && before <= 0xdbff).toBe(false)
    expect(routeNoteFrom(long)?.reason).toBe('launch')
  })
})

describe('the toast: the state and the action by key, the sentence on its title', () => {
  type Notice = { text: string; title?: string; tone: string; ms: number | null; action?: { label: string; run: () => void } }
  let notices: Array<[string, Notice]>
  let calls: string[]
  const deps = () => ({
    getSession: (id: string) => (id === 'tab-1' ? { id: 'tab-1', configId: 'cfgA', sessionType: 'ssh', sshConfig: { host: 'box.example', port: 22, username: 'dev' } } as never : undefined),
    machineOf: () => 'did-1',
    check: async (did: string) => { calls.push(`check ${did}`); return { ok: true, message: '' } },
    restart: (id: string) => { calls.push(`restart ${id}`); return true },
    end: async (id: string) => { calls.push(`end ${id}`) },
    openMachines: (d: { addConfig?: string }) => { calls.push(`machines ${d.addConfig ?? ''}`) },
    editConfig: (id: string) => { calls.push(`edit ${id}`) },
  })

  beforeEach(async () => {
    notices = []
    calls = []
    const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
    usePasteHintStore.setState({ notify: (id: string, n: Notice) => { notices.push([id, n]) }, resolve: () => {} } as never)
  })

  // 2.1.3-beta.39 (lane LEG39, PR 5): `password` is a start-nothing key now (it was the last NOT-YET one, Usual SSH path, no action).
  it('reads the key, not the sentence: a note of the password key whose sentence names a machine not added still reads No password sign-in, with Edit config', async () => {
    const { sayRouteNote } = await import('../../../src/renderer/lib/routeStateToast')
    expect(sayRouteNote('tab-1', `password: This tab cannot start through the session helper now: ${ROUTE_WHY.notAdded}.`, deps())).toBe(true)
    expect(notices[0][1].text).toBe('No password sign-in')
    expect(notices[0][1].action?.label).toBe('Edit config')
    expect(notices[0][1].title).toBe(`This tab cannot start through the session helper now: ${ROUTE_WHY.notAdded}.`)
  })

  it('a note with no key is left to the caller', async () => {
    const { sayRouteNote } = await import('../../../src/renderer/lib/routeStateToast')
    expect(sayRouteNote('tab-1', 'Plan mode is not on: x', deps())).toBe(false)
    expect(notices).toEqual([])
  })

  it('each action is wired: Install, Check, Retry, End, Edit config', async () => {
    const { sayRouteNote } = await import('../../../src/renderer/lib/routeStateToast')
    const press = async (reason: RemoteRouteReason) => {
      notices = []
      sayRouteNote('tab-1', routeNoteOf(reason, ROUTE_WHY[reason]), deps())
      const n = notices[0][1]
      expect(n.text, reason).toBe(REMOTE_ROUTE_STATES[reason].state)
      // The note of a tab that started (a NOT-YET start on the usual path, or one attached under tmux) is an info toast that goes once seen; a start-nothing one stays until a Restart.
      const started = REMOTE_ROUTE_REASONS[reason].class === 'notYet' || ['sessionUnderTmux', 'restoredUnmarked', 'configUnderTmux'].includes(reason)
      expect(n.tone, reason).toBe(started ? 'info' : 'needs')
      if (started) expect(n.ms, reason).toBeGreaterThan(0)
      else expect(n.ms, reason).toBeNull()
      n.action!.run()
      await new Promise((r) => setTimeout(r, 0))
      return n.action!.label
    }
    expect(await press('notAdded')).toBe('Install')
    expect(calls).toEqual(['machines cfgA'])
    calls = []
    expect(await press('notChecked')).toBe('Check')
    expect(calls).toEqual(['check did-1', 'restart tab-1'])
    calls = []
    expect(await press('oldHelper')).toBe('Retry')
    expect(calls).toEqual(['restart tab-1'])
    calls = []
    expect(await press('sessionUnderTmux')).toBe('End')
    expect(calls).toEqual(['end tab-1'])
    calls = []
    expect(await press('containerUnread')).toBe('Edit config')
    expect(calls).toEqual(['edit cfgA'])
    // 2.1.3-beta.39 (containers under machines): a container that is not there is mended in its config, one that is stopped by a Retry, no engine by a Check.
    calls = []
    expect(await press('containerNotFound')).toBe('Edit config')
    expect(calls).toEqual(['edit cfgA'])
    calls = []
    expect(await press('containerStopped')).toBe('Retry')
    expect(calls).toEqual(['restart tab-1'])
    calls = []
    expect(await press('containerNoEngine')).toBe('Check')
    expect(calls).toEqual(['check did-1', 'restart tab-1'])
    // A sudo password the config does not save, or the machine's sudo does not take, is mended in the config.
    calls = []
    expect(await press('containerSudo')).toBe('Edit config')
    expect(calls).toEqual(['edit cfgA'])
    // 2.1.3-beta.39 (lane CPC39): a container config's command that did not succeed on the machine: Command failed, mended by a Retry (the config's command, or the machine, then the tab starts again).
    calls = []
    expect(await press('containerCommandFailed')).toBe('Retry')
    expect(calls).toEqual(['restart tab-1'])
  })
})
