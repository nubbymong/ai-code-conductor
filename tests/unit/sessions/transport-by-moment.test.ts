/**
 * S2.8 (beta.38): how a tab reaches its session through the session helper,
 * by moment, as today's answers give it. Written by hand from the code at the
 * lane's base, and green there before any source line of the step: the
 * three per-tab facts of src/main/remote-helper/index.ts (the open terminal,
 * the latest start's route mark, how the helper holds it) move into one part
 * of the tab's record, and no answer here may change with the move.
 *
 * Each moment is driven through the real PTY manager (spawnPty, killPty,
 * closeTab) and the real remote helper module, with the route's own rules
 * and a stand-in for the helper's terminal (session.ts RemoteHelperPty: its
 * kill is recorded, its exit is the test's to fire). T1 is the renderer's
 * kill door's own call (ipc/pty-handlers.ts: forgetRemoteHelperTab, after
 * the close or the Restart's kill).
 *
 * The readers, one column each: remoteTabsOn (the tab's machine), remoteTabPaste,
 * remoteTabScreen, runsThroughRemoteHelper (the open terminal); isRemoteHelperTab
 * and remoteHelperFlowState (the route mark, and how the helper holds it); and
 * the three keys of remoteTabStoresForTest (the teardown ledger's names).
 *
 * The kinds: Claude Code, the second provider, a terminal tab, a sign-in tab.
 * The holds, as the route gives them: neither (a machine whose logind keeps a
 * login's processes), anchored (one whose logind ends them: a tab that is not
 * SSH Persistent), noReattach (one whose logind was read with no answer: an
 * SSH Persistent tab), both (SSH Persistent where logind ends them). A
 * terminal tab and a sign-in tab are never SSH Persistent: on the machines
 * that would give noReattach or both they are held as neither or anchored
 * (the rows that say so).
 *
 * This file names no provider by its word (the WP1 gate).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ made: [] as Array<{ appPtyId: string; killed: number; exit: (code?: number) => void }> }))

vi.mock('os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('os')>()
  return { ...actual, platform: vi.fn(() => 'win32') }
})
vi.mock('node-pty', () => ({ spawn: () => { throw new Error('no node-pty process starts in this file') } }))
// The helper's terminal on another machine: a stand-in with the fields the remote helper module reads.
vi.mock('../../../src/main/remote-helper/session', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/main/remote-helper/session')>()
  class StandInTerminal {
    readonly appPtyId: string
    readonly machineDid: string
    readonly sid: string
    readonly profileId: string | undefined
    readonly program: string | null
    readonly programProvider: string | null = null
    readonly untilEnded: boolean
    readonly attachedToKept = false
    readonly replacesKept: boolean
    readonly pasteStandIn = false
    readonly imagePasteKey = undefined
    readonly pasteByPngOnly = false
    readonly pasteNotAvailable = undefined
    readonly pid = 0
    readonly process = 'ssh'
    handleFlowControl = false
    everShown = false
    cols: number
    rows: number
    killed = 0
    private exits: Array<(e: { exitCode: number }) => void> = []
    constructor(o: { appPtyId: string; machine: { did: string }; kind: string; account?: { profileId: string }; replaceKept?: boolean; programName?: string; spec?: { cols?: number; rows?: number } }) {
      this.appPtyId = o.appPtyId
      this.machineDid = o.machine.did
      this.sid = real.remoteSessionId(o.appPtyId)
      this.profileId = o.account?.profileId
      this.untilEnded = o.kind === 'until-ended'
      this.replacesKept = o.replaceKept === true
      this.program = o.programName ? null : 'stand-in program'
      this.cols = o.spec?.cols ?? 100
      this.rows = o.spec?.rows ?? 30
      h.made.push(this)
    }
    screenRead = async (): Promise<unknown> => ({ rows: [] })
    onData(): { dispose(): void } { return { dispose() {} } }
    onExit(l: (e: { exitCode: number }) => void): { dispose(): void } {
      this.exits.push(l)
      return { dispose: () => { this.exits = this.exits.filter((x) => x !== l) } }
    }
    onRunning(): void { /* never attaches here */ }
    write(): void {}
    resize(): void {}
    clear(): void {}
    pause(): void {}
    resume(): void {}
    kill(): void { this.killed++ }
    exit(code = 0): void { for (const l of this.exits.splice(0)) l({ exitCode: code }) }
    endAtRestart(): boolean { return true }
    async end(): Promise<{ ok: true }> { return { ok: true } }
    async putPicture(): Promise<{ name: string; sha256: string }> { return { name: 'p.png', sha256: 'c'.repeat(64) } }
  }
  return { ...real, RemoteHelperPty: StandInTerminal }
})

import { spawnPty, killPty } from '../../../src/main/pty-manager'
import { closeTab } from '../../../src/main/sessions/close-tab'
import { composeProviders } from '../../../src/main/providers/compose'
import { DEFAULT_PROVIDER_ID, PROVIDER_IDS } from '../../../src/shared/providers/ids'
import {
  forgetRemoteHelperTab, isRemoteHelperTab, remoteHelperFlowState, remoteTabPaste, remoteTabScreen, remoteTabStoresForTest,
  remoteTabsOn, runsThroughRemoteHelper, setRemoteHelperDeps,
} from '../../../src/main/remote-helper'
import { resetHelperUpdates } from '../../../src/main/remote-helper/helper-update'
import type { RemoteMachineRecord, RemoteMachines } from '../../../src/main/remote-helper/machines'
import { EXIT_GRACE_MS } from '../../../src/main/sessions/process-gone'
import { currentRun } from '../../../src/main/sessions/session-directory'
import { SSH_THROUGH_HELPER } from '../../../src/shared/remote-machines'
import type { SSHOptions } from '../../../src/main/ssh-options'
import { FakeSsh } from '../remote-helper/fake-ssh'

const SECOND = PROVIDER_IDS.find((p) => p !== DEFAULT_PROVIDER_ID)!
const win = { webContents: { send() {} }, isDestroyed: () => false } as never
const SHA = 'a'.repeat(64)
const OTHER_SHA = 'b'.repeat(64)

type Kind = 'claude' | 'second' | 'terminal' | 'signIn'
type Hold = 'neither' | 'anchored' | 'noReattach' | 'both'
const KINDS: Kind[] = ['claude', 'second', 'terminal', 'signIn']
const HOLDS: Hold[] = ['neither', 'anchored', 'noReattach', 'both']

/** A config that never chose a Connection (SSH Persistent), and one whose Connection is SSH. */
const PERSISTENT: SSHOptions = { host: 'box.lan', port: 22, username: 'dev', remotePath: '~/work' }
const AWAY: SSHOptions = { ...PERSISTENT, detachable: false }
/** Each hold's machine logind, and the config a CLI tab is given for it. */
const LOGIND: Record<Hold, RemoteMachineRecord['logind']> = {
  neither: { kill: 'no', exclude: 'root', linger: 'no' },
  anchored: { kill: 'yes', exclude: 'root', linger: 'no' },
  noReattach: { kill: 'not read', exclude: 'root', linger: 'no' } as unknown as RemoteMachineRecord['logind'],
  both: { kill: 'yes', exclude: 'root', linger: 'no' },
}
const CLI_SSH: Record<Hold, SSHOptions> = { neither: PERSISTENT, anchored: AWAY, noReattach: PERSISTENT, both: PERSISTENT }

let cell = 0
/** A machine of its own for each cell, so remoteTabsOn counts that cell's tabs only. */
function machineFor(hold: Hold): RemoteMachineRecord {
  cell++
  return {
    did: cell.toString(16).padStart(32, '0'), host: 'box.lan', port: 22, user: 'dev', label: 'Box', addedAt: 1,
    os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
    [SECOND]: { path: '/home/dev/.local/bin/agent', version: '0.157.1' },
    path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
    logind: LOGIND[hold],
  } as RemoteMachineRecord
}

/** What the machine list answers now: the machine, or none (not added, or removed). */
let machine: RemoteMachineRecord | undefined
let bundled = SHA
function plugIn(): void {
  setRemoteHelperDeps({
    platform: 'win32',
    settings: () => ({}),
    machines: {
      findByTarget: () => machine, get: (did: string) => (machine?.did === did ? machine : undefined), list: () => (machine ? [machine] : []),
      installId: () => 'f'.repeat(32), updateHelper: async () => ({ ok: true }), noteJobReading: () => {}, sweepEarlier: async () => ({ swept: 0, kept: 0 }),
    } as unknown as RemoteMachines,
    runner: new FakeSsh({ answer: () => ({ code: 255, stderr: 'Connection refused' }) }),
    bundledSha256: () => bundled,
    systemPrefersDark: () => true,
    log: () => {},
  })
}

/** Each kind's own options, beside the machine's config. A terminal tab and a sign-in tab are given the SSH Persistent
 *  config where a CLI tab is: the route never keeps them. */
const OWN_OPTIONS: Record<Kind, Record<string, unknown>> = {
  claude: {},
  second: { provider: SECOND, [`${SECOND}Options`]: { model: 'stand-in-model', permissionsPreset: 'standard' } },
  terminal: { shellOnly: true },
  signIn: { shellOnly: true, remoteAccountSignIn: true, profileId: 'acct-one' },
}
function optionsOf(kind: Kind, hold: Hold): Record<string, unknown> {
  return { cols: 100, rows: 30, ssh: CLI_SSH[hold], ...OWN_OPTIONS[kind] }
}

type Terminal = (typeof h.made)[number]
/** A start of the tab through the PTY manager, on a machine held as `hold`: the stand-in terminal it made, if any. */
function start(id: string, kind: Kind, hold: Hold, how: 'helper' | 'note' | 'wait' = 'helper'): Terminal | undefined {
  machine = how === 'note' ? undefined : machineFor(hold)
  bundled = how === 'wait' ? OTHER_SHA : SHA
  const before = h.made.length
  spawnPty(win, id, optionsOf(kind, hold) as never)
  bundled = SHA
  return h.made.length > before ? h.made[h.made.length - 1] : undefined
}

interface Reading {
  tabsOn: number; paste: boolean; screen: boolean; runs: boolean; helperTab: boolean; flow: unknown
  stores: { openTabs: boolean; startedThroughHelper: boolean; heldAs: boolean }
}
function read(id: string, did: string): Reading {
  const s = remoteTabStoresForTest(id)
  return {
    tabsOn: remoteTabsOn(did),
    paste: remoteTabPaste(id) !== null,
    screen: remoteTabScreen(id) !== undefined,
    runs: runsThroughRemoteHelper(id),
    helperTab: isRemoteHelperTab(id),
    flow: remoteHelperFlowState(id),
    stores: { openTabs: s.openTabs, startedThroughHelper: s.startedThroughHelper, heldAs: s.heldAs },
  }
}

// ---------------------------------------------------------------------------
// Today's answers, by hand.
// ---------------------------------------------------------------------------

const S = SSH_THROUGH_HELPER
/** The flow state of a started tab, by its kind and its machine (the route's `anchored`, `noReattach`, and the
 *  machine that keeps an SSH Persistent tab until it is ended), `KEPT` standing for that machine's id. A terminal tab
 *  and a sign-in tab on a noReattach machine are held as neither, on a both machine as anchored: those combinations
 *  cannot happen. */
const KEPT = 'the machine'
const STARTED_FLOW: Record<Kind, Record<Hold, Record<string, unknown>>> = {
  claude: { neither: { state: S, kept: KEPT }, anchored: { state: S, anchored: true }, noReattach: { state: S, noReattach: true }, both: { state: S, anchored: true, noReattach: true } },
  second: { neither: { state: S, kept: KEPT }, anchored: { state: S, anchored: true }, noReattach: { state: S, noReattach: true }, both: { state: S, anchored: true, noReattach: true } },
  terminal: { neither: { state: S }, anchored: { state: S, anchored: true }, noReattach: { state: S }, both: { state: S, anchored: true } },
  signIn: { neither: { state: S }, anchored: { state: S, anchored: true }, noReattach: { state: S }, both: { state: S, anchored: true } },
}
/** Whether the helper's hold is kept for the tab (heldAs): anchored, noReattach, or both. */
const HELD: Record<Kind, Record<Hold, boolean>> = {
  claude: { neither: false, anchored: true, noReattach: true, both: true },
  second: { neither: false, anchored: true, noReattach: true, both: true },
  terminal: { neither: false, anchored: true, noReattach: false, both: true },
  signIn: { neither: false, anchored: true, noReattach: false, both: true },
}
/** Whether a start keeps its machine as the one that keeps the tab (keptOn): an SSH Persistent CLI tab on a machine
 *  that keeps a login's processes. */
const KEEPS: Record<Kind, Record<Hold, boolean>> = {
  claude: { neither: true, anchored: false, noReattach: false, both: false },
  second: { neither: true, anchored: false, noReattach: false, both: false },
  terminal: { neither: false, anchored: false, noReattach: false, both: false },
  signIn: { neither: false, anchored: false, noReattach: false, both: false },
}

function flowOf(f: Record<string, unknown>, did: string): Record<string, unknown> {
  return f.kept === KEPT ? { ...f, kept: { did } } : f
}
/** The terminal is open: every reader answers it. */
function open(k: Kind, ho: Hold, did: string): Reading {
  return { tabsOn: 1, paste: true, screen: true, runs: true, helperTab: true, flow: flowOf(STARTED_FLOW[k][ho], did), stores: { openTabs: true, startedThroughHelper: true, heldAs: HELD[k][ho] } }
}
/** Its own exit: not open; the route mark and the hold stay to the next start or T1. */
function exited(k: Kind, ho: Hold, did: string): Reading {
  return { tabsOn: 0, paste: false, screen: false, runs: false, helperTab: true, flow: flowOf(STARTED_FLOW[k][ho], did), stores: { openTabs: false, startedThroughHelper: true, heldAs: HELD[k][ho] } }
}
/** Its kill through the wrapper: not open, no route mark (no flow state); the hold stays to T1 or the next start. */
function killed(k: Kind, ho: Hold): Reading {
  return { tabsOn: 0, paste: false, screen: false, runs: false, helperTab: false, flow: null, stores: { openTabs: false, startedThroughHelper: false, heldAs: HELD[k][ho] } }
}
const NONE: Reading = { tabsOn: 0, paste: false, screen: false, runs: false, helperTab: false, flow: null, stores: { openTabs: false, startedThroughHelper: false, heldAs: false } }
/** A start that started nothing (a note) or waits for its machine's helper update: through the helper, nothing open,
 *  `nothing` on its flow state, the machine that keeps it when an earlier start kept it, and the hold an earlier start
 *  left (no note or wait writes it). */
function nothing(keptOn: string | null, held: boolean): Reading {
  return { tabsOn: 0, paste: false, screen: false, runs: false, helperTab: true, flow: { state: S, ...(keptOn ? { kept: { did: keptOn } } : {}), nothing: true }, stores: { openTabs: false, startedThroughHelper: true, heldAs: held } }
}
/** A wait says so beside it (#877): it has started nothing and refused nothing, so the window does not mark the tab refused. */
function waits(keptOn: string | null, held: boolean): Reading {
  const r = nothing(keptOn, held)
  return { ...r, flow: { ...r.flow!, waits: true } }
}

const T1_CLOSE = (id: string): void => { closeTab(id); forgetRemoteHelperTab(id) }
const T1_RESTART = (id: string): void => { killPty(id, { reason: 'restart' }); forgetRemoteHelperTab(id, true) }
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

let n = 0
const idFor = (moment: string, k: Kind, ho: Hold): string => `tbm_${moment}_${k}_${ho}_${++n}`

beforeAll(() => {
  composeProviders()
  plugIn()
})
afterEach(() => { resetHelperUpdates() })
afterAll(() => { setRemoteHelperDeps(null) })

describe('the transport facts by moment (today\'s answers, by hand)', () => {
  for (const k of KINDS) {
    for (const ho of HOLDS) {
      const at = `${k}, ${ho}`

      it(`${at}: a start`, () => {
        const id = idFor('start', k, ho)
        const t = start(id, k, ho)!
        expect(t, 'a helper terminal').toBeDefined()
        expect(read(id, machine!.did)).toEqual(open(k, ho, machine!.did))
        T1_CLOSE(id)
      })

      it(`${at}: the terminal's own exit, then the session's end`, () => {
        const id = idFor('exit', k, ho)
        const t = start(id, k, ho)!
        const did = machine!.did
        t.exit(0)
        expect(currentRun(id), 'its exit ended the session').toBeNull()
        expect(read(id, did)).toEqual(exited(k, ho, did))
        T1_CLOSE(id)
        expect(read(id, did)).toEqual(NONE)
      })

      it(`${at}: a kill through the wrapper, then its exit`, () => {
        const id = idFor('kill', k, ho)
        const t = start(id, k, ho)!
        const did = machine!.did
        killPty(id)
        expect(t.killed, 'the PTY manager\'s kill is the wrapper\'s').toBe(1)
        expect(read(id, did)).toEqual(killed(k, ho))
        t.exit(0)
        expect(read(id, did)).toEqual(killed(k, ho))
        T1_CLOSE(id)
        expect(read(id, did)).toEqual(NONE)
      })

      it(`${at}: T1 as a close, then the late exit`, () => {
        const id = idFor('close', k, ho)
        const t = start(id, k, ho)!
        const did = machine!.did
        T1_CLOSE(id)
        expect(t.killed).toBe(1)
        expect(read(id, did)).toEqual(NONE)
        t.exit(0)
        expect(read(id, did)).toEqual(NONE)
      })

      it(`${at}: T1 as a Restart, then the next start (on a machine held as neither), then the old start's late exit`, () => {
        const id = idFor('restart', k, ho)
        const a = start(id, k, ho)!
        const firstDid = machine!.did
        T1_RESTART(id)
        expect(a.killed).toBe(1)
        expect(read(id, firstDid)).toEqual(NONE)
        const b = start(id, k, 'neither')!
        const did = machine!.did
        expect(b).not.toBe(a)
        expect(read(id, did)).toEqual(open(k, 'neither', did))
        // An old start's late exit after a newer start, and its late kill: nothing of the newer start goes.
        a.exit(0)
        expect(read(id, did)).toEqual(open(k, 'neither', did))
        a.kill()
        expect(read(id, did)).toEqual(open(k, 'neither', did))
        T1_CLOSE(id)
      })

      it(`${at}: a second start on the same tab id while the first terminal still ends, then the first's late exit`, () => {
        const id = idFor('second', k, ho)
        const a = start(id, k, ho)!
        const firstDid = machine!.did
        const b = start(id, k, ho)!
        const did = machine!.did
        expect(a.killed, 'the second start\'s spawn killed the first').toBe(1)
        expect(read(id, did)).toEqual(open(k, ho, did))
        expect(remoteTabsOn(firstDid), 'the first is open nowhere').toBe(0)
        a.exit(0)
        expect(read(id, did)).toEqual(open(k, ho, did))
        b.exit(0)
        expect(read(id, did)).toEqual(exited(k, ho, did))
        T1_CLOSE(id)
      })

      it(`${at}: the app-side run's end by grace (a kill whose exit never comes)`, async () => {
        const id = idFor('grace', k, ho)
        start(id, k, ho)
        const did = machine!.did
        const run = currentRun(id)!
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        try {
          killPty(id)
          expect(read(id, did)).toEqual(killed(k, ho))
          vi.advanceTimersByTime(EXIT_GRACE_MS + 100)
        } finally {
          vi.useRealTimers()
        }
        expect(await run.ended, 'the grace passed first').toBe(false)
        expect(read(id, did)).toEqual(killed(k, ho))
        T1_CLOSE(id)
        expect(read(id, did)).toEqual(NONE)
      })

      it(`${at}: a machine removed while a tab is open`, () => {
        const id = idFor('removed', k, ho)
        const t = start(id, k, ho)!
        const did = machine!.did
        machine = undefined
        // Its count still answers the open tab (Remove's in-use count: Remove waits for none).
        expect(read(id, did)).toEqual(open(k, ho, did))
        t.exit(0)
        expect(read(id, did)).toEqual(exited(k, ho, did))
        T1_CLOSE(id)
        expect(read(id, did)).toEqual(NONE)
      })

      it(`${at}: a next start that started nothing (a note), with no T1 between, then its kill (a note has no wrapper), then T1`, async () => {
        const id = idFor('note-after', k, ho)
        start(id, k, ho)
        const did = machine!.did
        const keptOn = KEEPS[k][ho] ? did : null
        start(id, k, ho, 'note')
        expect(read(id, did)).toEqual(nothing(keptOn, HELD[k][ho]))
        await tick()
        expect(read(id, did), 'the note ended by itself: nothing lets it go').toEqual(nothing(keptOn, HELD[k][ho]))
        killPty(id)
        expect(read(id, did)).toEqual(nothing(keptOn, HELD[k][ho]))
        T1_RESTART(id)
        expect(read(id, did)).toEqual(NONE)
        T1_CLOSE(id)
      })

      it(`${at}: a Restart whose next start started nothing (a note)`, async () => {
        const id = idFor('note-restart', k, ho)
        start(id, k, ho)
        const did = machine!.did
        T1_RESTART(id)
        start(id, k, ho, 'note')
        // A Restart keeps the machine that keeps the tab; it let go of the hold.
        expect(read(id, did)).toEqual(nothing(KEEPS[k][ho] ? did : null, false))
        await tick()
        T1_CLOSE(id)
        expect(read(id, did)).toEqual(NONE)
      })

      it(`${at}: a next start that waits for its machine's helper update, with no T1 between, then its kill through its wrapper`, () => {
        const id = idFor('wait-after', k, ho)
        start(id, k, ho)
        const firstDid = machine!.did
        const keptOn = KEEPS[k][ho] ? firstDid : null
        expect(start(id, k, ho, 'wait'), 'a wait is no helper terminal').toBeUndefined()
        const did = machine!.did
        expect(read(id, did)).toEqual(waits(keptOn, HELD[k][ho]))
        killPty(id)
        expect(read(id, did)).toEqual(killed(k, ho))
        T1_CLOSE(id)
        expect(read(id, did)).toEqual(NONE)
      })
    }

    it(`${k}: a first start that started nothing (a note), then the note's own end, then T1`, async () => {
      const id = idFor('note', k, 'neither')
      expect(start(id, k, 'neither', 'note')).toBeUndefined()
      const did = '0'.repeat(32)
      expect(read(id, did)).toEqual(nothing(null, false))
      await tick()
      expect(read(id, did)).toEqual(nothing(null, false))
      T1_CLOSE(id)
      expect(read(id, did)).toEqual(NONE)
    })

    it(`${k}: a first start that waits for its machine's helper update, then T1 as a close`, () => {
      const id = idFor('wait', k, 'neither')
      start(id, k, 'neither', 'wait')
      const did = machine!.did
      expect(read(id, did)).toEqual(waits(null, false))
      T1_CLOSE(id)
      expect(read(id, did)).toEqual(NONE)
    })
  }
})
