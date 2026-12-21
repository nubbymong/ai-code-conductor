/**
 * 2.1.3-beta.42 (lane PARI42, PR 6, D35): a tab of the second assistant on a machine is told that no limits are coming, after the
 * same 30 seconds a local one is (the local tail gives up on a rollout it has not claimed: providers/codex/telemetry.ts). The rule
 * is asked of the provider package (ProviderRemoteLaunch.noReadingAfterMs: how long after a start, with no status line at all, the
 * tab is told), never of a name; the wait is a one-shot timer of the tab's signals (RemoteSignals), cancelled by the first status
 * line that shows anything or the first hook event that names the conversation (a claimed rollout, locally), by the tab's end, and never armed for a tab that waits for the user to pick a conversation or whose
 * launch keeps no status line. The word is the one main sends a local tab: no-reading, once.
 *
 * Time is a fake clock.
 */
import { EventEmitter } from 'events'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { RemoteSignals, type RemoteSignalDeps, type RemoteSignalsOptions } from '../../../src/main/remote-helper/signals'
import { codexRemoteLaunch, } from '../../../src/main/providers/codex/remote-launch'
import { claudeRemoteLaunch } from '../../../src/main/providers/claude/remote-launch'
import { CODEX_REMOTE_HOOK_KEEP, CODEX_REMOTE_STATUS_KEEP } from '../../../src/main/providers/codex/remote-status'
import { CODEX_NO_CLAIM_DEADLINE_MS } from '../../../src/main/providers/codex/no-reading-deadline'
import type { HolderConnection } from '../../../src/main/session-helper/connection'
import type { ProviderRemoteLaunch } from '../../../src/main/providers/types'

class FakeConn extends EventEmitter {
  sendMcp(): 'sent' { return 'sent' }
  closeMcp(): void {}
  status(seq: number, payload: Record<string, unknown>): void { this.emit('status', { seq, payload }) }
  event(seq: number, payload: Record<string, unknown>): void { this.emit('event', { seq, payload }) }
}

const KEEPS = { statusKeep: CODEX_REMOTE_STATUS_KEEP, hookKeep: [] as string[] }
/** What the launch keeps of a hook event (the conversation's id among it), as the real launch does. */
const WITH_HOOKS = { statusKeep: CODEX_REMOTE_STATUS_KEEP, hookKeep: [...CODEX_REMOTE_HOOK_KEEP] }
/** A conversation id of Codex's own shape. */
const CONVERSATION = '0198d6a1-2b3c-7d4e-8f50-1a2b3c4d5e6f'

function build(over: { via?: ProviderRemoteLaunch; launch?: RemoteSignalsOptions['launch']; waitsForUser?: boolean; noReading?: boolean | 'throws' } = {}) {
  const told: string[] = []
  const logs: string[] = []
  const deps = {
    toolsServed: () => false,
    status: () => {},
    event: () => {},
    serve: () => true,
    ended: () => {},
    started: () => {},
    ...(over.noReading === false ? {} : { noReading: (id: string) => { told.push(id); if (over.noReading === 'throws') throw new Error('the sink broke') } }),
  } as RemoteSignalDeps
  const o = { appPtyId: 'tab-1', provider: 'codex', via: over.via ?? codexRemoteLaunch, launch: over.launch ?? KEEPS, tools: false, machineId: 'd'.repeat(32), deps, log: (m: string) => logs.push(m), ...(over.waitsForUser !== undefined ? { waitsForUser: over.waitsForUser } : {}) } as RemoteSignalsOptions
  const signals = new RemoteSignals(o)
  const connect = (): FakeConn => { const c = new FakeConn(); signals.connected(c as unknown as HolderConnection); return c }
  return { signals, told, logs, connect }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('D35: the word that no limits are coming, on a tab on a machine', () => {
  it('the package says how long (the local tail\'s 30 seconds); a package that says nothing is never asked', () => {
    expect(codexRemoteLaunch.noReadingAfterMs).toBe(30_000)
    expect(claudeRemoteLaunch.noReadingAfterMs).toBeUndefined()
  })

  it('a start with no status line at all is told once, at 30 seconds and not before, and never again', () => {
    const t = build()
    t.signals.started('launch')
    vi.advanceTimersByTime(29_999)
    expect(t.told).toEqual([])
    vi.advanceTimersByTime(1)
    expect(t.told).toEqual(['tab-1'])
    vi.advanceTimersByTime(600_000)
    expect(t.told).toEqual(['tab-1'])
  })

  it('a start that attached is the same', () => {
    const t = build()
    t.signals.started('attach')
    vi.advanceTimersByTime(30_000)
    expect(t.told).toEqual(['tab-1'])
  })

  it('a status line that shows anything cancels it, also one that comes on the first connection of an attach', () => {
    const t = build()
    t.signals.started('attach')
    const c = t.connect()
    vi.advanceTimersByTime(10_000)
    c.status(1, { model: 'gpt-5.5' })
    vi.advanceTimersByTime(120_000)
    expect(t.told).toEqual([])
  })

  it('a status that maps to nothing does not: the wait goes on', () => {
    const t = build()
    t.signals.started('launch')
    const c = t.connect()
    c.status(1, { not_a_kept_field: 1 })
    vi.advanceTimersByTime(30_000)
    expect(t.told).toEqual(['tab-1'])
  })

  // The review of the pull request: locally a tab is told only when no rollout is claimed by 30 seconds, and a claim is made by the
  // rollout's file appearing or by the session's own hook naming it. The helper sends a status line at a hook event only once the
  // rollout holds a line worth reading (a turn's context, a token count), so an idle tab after its launch has no status line for
  // as long as it is idle: the one thing its CLI says in that time is the hook event that names its conversation.
  it('an idle tab after its launch: a hook event that names its conversation cancels the wait, as a claimed rollout does locally', () => {
    const t = build({ launch: WITH_HOOKS })
    t.signals.started('launch')
    const c = t.connect()
    vi.advanceTimersByTime(8_000)
    c.event(1, { hook_event_name: 'SessionStart', session_id: CONVERSATION })
    vi.advanceTimersByTime(600_000)
    expect(t.told).toEqual([])
  })

  it('the same on a start that attached: the first connection\'s events cancel it', () => {
    const t = build({ launch: WITH_HOOKS })
    t.signals.started('attach')
    const c = t.connect()
    c.event(1, { hook_event_name: 'UserPromptSubmit', session_id: CONVERSATION })
    vi.advanceTimersByTime(600_000)
    expect(t.told).toEqual([])
  })

  it('a hook event that names no conversation does not cancel it: none, or a name that is no conversation id', () => {
    for (const payload of [{ hook_event_name: 'SessionStart' }, { hook_event_name: 'SessionStart', session_id: 'x' }, { hook_event_name: 'SessionStart', session_id: '../etc' }, { hook_event_name: 'SessionStart', session_id: 7 }]) {
      const t = build({ launch: WITH_HOOKS })
      t.signals.started('launch')
      t.connect().event(1, payload)
      vi.advanceTimersByTime(30_000)
      expect(t.told, JSON.stringify(payload)).toEqual(['tab-1'])
    }
  })

  it('a launch that keeps no field of a hook event cannot be cancelled by one: the wait goes on as for any silence', () => {
    const t = build()
    t.signals.started('launch')
    t.connect().event(1, { hook_event_name: 'SessionStart', session_id: CONVERSATION })
    vi.advanceTimersByTime(30_000)
    expect(t.told).toEqual(['tab-1'])
  })

  it('a hook event that came before the start was told cancels the wait the start would arm', () => {
    const t = build({ launch: WITH_HOOKS })
    t.connect().event(1, { hook_event_name: 'SessionStart', session_id: CONVERSATION })
    t.signals.started('launch')
    vi.advanceTimersByTime(600_000)
    expect(t.told).toEqual([])
  })

  it('the tab\'s end cancels it', () => {
    const t = build()
    t.signals.started('launch')
    vi.advanceTimersByTime(20_000)
    t.signals.stop()
    vi.advanceTimersByTime(60_000)
    expect(t.told).toEqual([])
  })

  it('a later start of the same tab starts the wait again, unless a line was shown; it never says it twice at once', () => {
    const t = build()
    t.signals.started('launch')
    vi.advanceTimersByTime(20_000)
    t.signals.started('attach')
    vi.advanceTimersByTime(29_999)
    expect(t.told).toEqual([])
    vi.advanceTimersByTime(1)
    expect(t.told).toEqual(['tab-1'])
    const u = build()
    u.signals.started('launch')
    u.connect().status(1, { model: 'gpt-5.5' })
    u.signals.started('attach')
    vi.advanceTimersByTime(60_000)
    expect(u.told).toEqual([])
  })

  it('a tab that waits for the user to pick a conversation is never told: the list is the user\'s to answer', () => {
    const t = build({ waitsForUser: true })
    t.signals.started('launch')
    vi.advanceTimersByTime(600_000)
    expect(t.told).toEqual([])
  })

  it('a launch that keeps no status line is never told', () => {
    const t = build({ launch: { statusKeep: [], hookKeep: [] } })
    t.signals.started('launch')
    vi.advanceTimersByTime(600_000)
    expect(t.told).toEqual([])
  })

  it('a package with no wait (the first assistant\'s) is never told', () => {
    const t = build({ via: { ...claudeRemoteLaunch }, launch: { statusKeep: ['model.id'], hookKeep: [] } })
    t.signals.started('launch')
    vi.advanceTimersByTime(600_000)
    expect(t.told).toEqual([])
  })

  it('an app side that does not take the word is no error, and one that throws is logged and goes on', () => {
    const none = build({ noReading: false })
    none.signals.started('launch')
    vi.advanceTimersByTime(60_000)
    expect(none.told).toEqual([])
    const bad = build({ noReading: 'throws' })
    bad.signals.started('launch')
    expect(() => vi.advanceTimersByTime(60_000)).not.toThrow()
    expect(bad.told).toEqual(['tab-1'])
    expect(bad.logs.some((l) => l.includes('tab-1'))).toBe(true)
  })

  // Mutation to prove these can fail: give the local tail its own 30_000 again (telemetry.ts), or take the stop out of one of the driver's
  // ends (session.ts): the first says the numbers are two, the second leaves a wait running after the tab's end.
  it('one rule: the wait is the local tail\'s own constant, the package names it, and the tail uses no number of its own', () => {
    expect(CODEX_NO_CLAIM_DEADLINE_MS).toBe(30_000)
    expect(codexRemoteLaunch.noReadingAfterMs).toBe(CODEX_NO_CLAIM_DEADLINE_MS)
    const tail = readFileSync(resolve(__dirname, '../../../src/main/providers/codex/telemetry.ts'), 'utf8')
    expect(tail.includes('CODEX_NO_CLAIM_DEADLINE_MS')).toBe(true)
    expect(/\}, 30_000\)/.test(tail)).toBe(false)
  })

  it('each place the driver tells the app that the tab ended stops the wait first', () => {
    const driver = readFileSync(resolve(__dirname, '../../../src/main/remote-helper/session.ts'), 'utf8')
    const tells = driver.split('this.o.signals?.ended(')
    expect(tells.length - 1).toBe(2)
    for (const before of tells.slice(0, -1)) expect(before.slice(-120).includes('this.signals?.stop()'), before.slice(-120)).toBe(true)
  })

  it('the timer never holds the app up: it does not keep the process alive', () => {
    const t = build()
    const spy = vi.spyOn(globalThis, 'setTimeout')
    t.signals.started('launch')
    const handle = spy.mock.results.at(-1)?.value as { hasRef?: () => boolean } | undefined
    // Under fake timers the handle may be a plain object; where it can tell, it is not referenced.
    if (handle && typeof handle.hasRef === 'function') expect(handle.hasRef()).toBe(false)
    spy.mockRestore()
    t.signals.stop()
  })
})
