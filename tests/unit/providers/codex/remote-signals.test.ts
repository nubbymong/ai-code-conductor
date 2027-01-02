/**
 * 2.1.3-beta.25 plan phase 3: what a Codex session on
 * another machine sends the app through the session helper there, past its
 * terminal, as the tab's signals take it (src/main/remote-helper/signals.ts
 * with the Codex package's remote launch, providers/codex/remote-status.ts).
 *
 * - A hook event keeps its kind, Codex's conversation id and the turn, tool
 *   and call ids the attention mark pairs an approval with its call by; the
 *   prompt, the transcript path and the folder never come, and a kept field
 *   that is too long, of another type, or a path is dropped.
 * - The attention mark reads those ids: an approval of one turn is over when
 *   an event of a newer turn comes, as for a Codex session here.
 * - The turn's end (Stop) reaches the app as one, for the canvas notes.
 * - A status, the numbers and labels the hook mode read from Codex's session
 *   file, becomes the tab's status line as the local tail shows one; a hostile
 *   status (a field too long, of another type, or a path) shows none of it.
 */
import { describe, it, expect } from 'vitest'
import { RemoteSignals, type RemoteSignalDeps } from '../../../../src/main/remote-helper/signals'
import { codexRemoteLaunch, CODEX_REMOTE_HOOK_KEEP, CODEX_REMOTE_STATUS_KEEP } from '../../../../src/main/providers/codex/remote-launch'
import { codexRemoteStatusLine } from '../../../../src/main/providers/codex/remote-status'
import { computeCodexCostUsd } from '../../../../src/main/providers/codex/pricing'
import { routeAttentionEvent } from '../../../../src/main/attention-source'
import { CODEX_HOOK_EVENTS } from '../../../../src/main/providers/codex/hooks'
import { CodexProvider } from '../../../../src/main/providers/codex'
import type { HolderConnection } from '../../../../src/main/session-helper/connection'
import type { HookEventFrame } from '../../../../src/main/session-helper/protocol'
import type { RemoteStatusLine } from '../../../../src/main/providers/types'
import type { HookEvent } from '../../../../src/shared/hook-types'

const TAB = 'tab-codex-remote-1'
const CONVERSATION = '019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a7b'
/** The reading's time, and a clock a few seconds after it. */
const AT = '2026-12-02T01:00:00.000Z'
const NOW = Date.parse(AT) + 5_000
/** Resets an hour and a day after the reading, in epoch seconds, as Codex writes them. */
const FIVE_HOUR_RESET = Math.floor(Date.parse(AT) / 1000) + 3600
const WEEK_RESET = Math.floor(Date.parse(AT) / 1000) + 86_400

/** A connection that hands its listeners to the test. */
function fakeConnection(): { conn: HolderConnection; emit: (name: string, ...args: unknown[]) => void } {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
  const conn = {
    on: (name: string, fn: (...args: unknown[]) => void) => { listeners.set(name, [...(listeners.get(name) ?? []), fn]) },
    sendMcp: () => 'sent',
    closeMcp: () => {},
  } as unknown as HolderConnection
  return { conn, emit: (name, ...args) => { for (const fn of listeners.get(name) ?? []) fn(...args) } }
}

/** The tab's signals as the remote helper module makes them for a Codex launch. */
function codexSignals(): { emit: (name: string, ...args: unknown[]) => void; events: HookEventFrame[]; lines: RemoteStatusLine[] } {
  const events: HookEventFrame[] = []
  const lines: RemoteStatusLine[] = []
  const deps: RemoteSignalDeps = {
    toolsServed: () => true,
    status: (_id, line) => { lines.push(line) },
    event: (_id, e) => { events.push(e) },
    serve: () => false,
    ended: () => {},
  }
  const launch = { statusKeep: CODEX_REMOTE_STATUS_KEEP, hookKeep: CODEX_REMOTE_HOOK_KEEP, hookKinds: CODEX_HOOK_EVENTS }
  const signals = new RemoteSignals({ appPtyId: TAB, provider: 'codex', via: codexRemoteLaunch, launch, tools: true, deps, log: () => {} })
  const { conn, emit } = fakeConnection()
  signals.connected(conn)
  return { emit, events, lines }
}

/** One of Codex's hook events as its hook mode passes it on, with what the app never keeps. */
function codexEvent(seq: number, kind: string, extra: Record<string, unknown> = {}): HookEventFrame {
  return {
    seq,
    kind,
    payload: {
      hook_event_name: kind,
      session_id: CONVERSATION,
      transcript_path: `/home/dev/.codex/sessions/2026/12/02/rollout-2026-12-02T01-00-00-${CONVERSATION}.jsonl`,
      cwd: '/home/dev/work',
      prompt: 'a prompt the user typed',
      tool_input: { command: ['rm', '-rf', '/tmp/x'] },
      ...extra,
    },
  } as HookEventFrame
}

describe('a Codex hook event from another machine', () => {
  it('keeps the kind, the conversation and the turn, tool and call ids, and nothing else', () => {
    const t = codexSignals()
    t.emit('event', codexEvent(1, 'PermissionRequest', { turn_id: 'turn-7', tool_name: 'shell', tool_use_id: 'call_abc123' }))
    expect(t.events.map((e) => e.payload)).toEqual([
      { hook_event_name: 'PermissionRequest', session_id: CONVERSATION, turn_id: 'turn-7', tool_name: 'shell', tool_use_id: 'call_abc123' },
    ])
  })

  it('drops a kept field that is too long, of another type, or a path', () => {
    const t = codexSignals()
    t.emit('event', codexEvent(1, 'PreToolUse', {
      turn_id: 't'.repeat(129),
      tool_name: '/etc/passwd',
      tool_use_id: { id: 'call_1' },
    }))
    t.emit('event', codexEvent(2, 'Stop', { session_id: '../../.codex/auth.json', turn_id: 42, tool_name: 'C:\\Windows\\cmd.exe' }))
    expect(t.events.map((e) => e.payload)).toEqual([
      { hook_event_name: 'PreToolUse', session_id: CONVERSATION },
      { hook_event_name: 'Stop' },
    ])
  })

  it('the turn\'s end reaches the app as one, for the canvas notes', () => {
    const t = codexSignals()
    t.emit('event', codexEvent(1, 'UserPromptSubmit', { turn_id: 'turn-1' }))
    t.emit('event', codexEvent(2, 'Stop', { turn_id: 'turn-1' }))
    expect(t.events.map((e) => [e.kind, e.payload.hook_event_name])).toEqual([['UserPromptSubmit', 'UserPromptSubmit'], ['Stop', 'Stop']])
  })

  it('the attention mark reads the kept turn id: an approval is over when an event of a newer turn comes', () => {
    const t = codexSignals()
    t.emit('event', codexEvent(1, 'PermissionRequest', { turn_id: 'turn-1', tool_name: 'shell' }))
    t.emit('event', codexEvent(2, 'PreToolUse', { turn_id: 'turn-2', tool_name: 'shell', tool_use_id: 'call_2' }))
    const pushed: Array<[string, boolean]> = []
    for (const [i, e] of t.events.entries()) {
      const event: HookEvent = { sessionId: TAB, event: e.kind as HookEvent['event'], ts: 1_000 + i, payload: e.payload, toolName: typeof e.payload.tool_name === 'string' ? e.payload.tool_name : undefined } as HookEvent
      routeAttentionEvent(event, { assistantOf: () => new CodexProvider(), push: (id, v) => { pushed.push([id, v]) } })
    }
    expect(pushed).toEqual([[TAB, true], [TAB, false]])
  })
})

/** A status as the helper's hook mode posts it (helper/src/codex_status.rs). */
function status(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    model: 'gpt-5.5',
    effort: 'high',
    window: 200_000,
    tokens: { input: 12_000, cached: 4_000, output: 3_000, reasoning: 1_000, total: 15_000 },
    last: { input: 9_000, output: 1_000 },
    limits: { id: 'codex', plan: 'plus', primary: { used: 12.4, minutes: 300, resets: FIVE_HOUR_RESET }, secondary: { used: 40.6, minutes: 10_080, resets: WEEK_RESET } },
    at: AT,
    ...over,
  }
}

describe('a Codex status line from another machine', () => {
  it('shows the model, effort, tokens, context window and limits, as the local tail does', () => {
    expect(codexRemoteStatusLine(status(), NOW)).toEqual({
      model: 'gpt-5.5',
      reasoningEffort: 'high',
      inputTokens: 10_000,
      outputTokens: 3_000,
      // 2.1.3-beta.42 (PARI42 PR 6, D33): the counts at this computer's prices, the local tail's sum.
      costUsd: computeCodexCostUsd('gpt-5.5', { inputTokens: 12_000, cachedInputTokens: 4_000, outputTokens: 3_000 }),
      contextWindowSize: 200_000,
      contextUsedPercent: 5,
      rateLimitCurrent: 12,
      rateLimitCurrentResets: new Date(FIVE_HOUR_RESET * 1000).toISOString(),
      rateLimitWeekly: 41,
      rateLimitWeeklyResets: new Date(WEEK_RESET * 1000).toISOString(),
    })
  })

  // The strip shows "inputTokens / window" beside the share, so
  // inputTokens is the figure the share is measured from, not the cumulative
  // input, which passes the window after a few turns ("600k / 258k" beside 23%).
  it('its tokens are the ones the share is measured from, not the conversation\'s cumulative input', () => {
    const s = codexRemoteStatusLine(status({
      window: 258_400,
      tokens: { input: 600_000, cached: 540_000, output: 30_000, reasoning: 0, total: 630_000 },
      last: { input: 58_000, output: 1_432 },
    }), NOW)!
    expect(s.inputTokens).toBe(59_432)
    expect(s.outputTokens).toBe(30_000)
    expect((s.inputTokens! / s.contextWindowSize!) * 100).toBeCloseTo(s.contextUsedPercent!, 8)
  })

  it('with no last response its tokens are the conversation\'s total, as the share is', () => {
    const s = codexRemoteStatusLine(status({ last: undefined, tokens: { input: 21_805, output: 30, total: 21_835 } }), NOW)!
    expect(s.inputTokens).toBe(21_835)
    expect((s.inputTokens! / s.contextWindowSize!) * 100).toBeCloseTo(s.contextUsedPercent!, 8)
  })

  it('with no window it carries no token count to show beside a share it has none of', () => {
    const s = codexRemoteStatusLine(status({ window: undefined }), NOW)!
    expect(s.inputTokens).toBeUndefined()
    expect(s.contextWindowSize).toBeUndefined()
    expect(s.contextUsedPercent).toBeUndefined()
  })

  it('reaches the tab through its signals, cut to the keep-list first', () => {
    const t = codexSignals()
    t.emit('status', { seq: 1, payload: { ...status(), transcript_path: '/home/dev/.codex/sessions/x.jsonl', text: 'the conversation' } })
    expect(t.lines).toHaveLength(1)
    expect(t.lines[0]).toMatchObject({ model: 'gpt-5.5', inputTokens: 10_000, contextWindowSize: 200_000 })
    expect(JSON.stringify(t.lines[0])).not.toMatch(/sessions|conversation/)
  })

  it('a field too long, of another type, or a path shows none of it', () => {
    const hostile = codexRemoteStatusLine(status({
      model: '/home/dev/.codex/auth.json',
      effort: 'x'.repeat(33),
      window: '200000',
      tokens: { input: -1, output: 1.5, total: Number.MAX_SAFE_INTEGER + 2 },
      limits: { id: '../x', primary: { used: 'all' }, secondary: { used: Infinity } },
    }), NOW)
    expect(hostile).toBeNull()
    expect(codexRemoteStatusLine({}, NOW)).toBeNull()
  })

  // CXF38 part 2 (2.1.3-beta.38): a status whose count arrived with no
  // five-hour or weekly window is the report of none: the strip stops
  // waiting for them (not reported, once), as for a tab on this computer.
  // Its credits never come from the host (the helper posts none; owed).
  it('a count and no limits: the report mark; with a window, none; never credits from the host', () => {
    const noLimits = codexRemoteStatusLine(status({ limits: undefined }), NOW)!
    expect(noLimits.allowanceReported).toBe(true)
    expect(noLimits.rateLimitCurrent).toBeUndefined()
    expect(noLimits.rateLimitWeekly).toBeUndefined()
    // Only a sub-limit's windows: the account-wide ones are not coming either.
    expect(codexRemoteStatusLine(status({ limits: { id: 'codex_spark', primary: { used: 4, minutes: 300 } } }), NOW)!.allowanceReported).toBe(true)
    // A window: the figures, and no mark needed.
    expect(codexRemoteStatusLine(status(), NOW)!.allowanceReported).toBeUndefined()
    expect(codexRemoteStatusLine(status({ limits: { id: 'codex', secondary: { used: 40.6, minutes: 10_080 } } }), NOW)!.allowanceReported).toBeUndefined()
    // No count (nothing reported yet): no mark.
    expect(codexRemoteStatusLine(status({ limits: undefined, tokens: undefined, last: undefined }), NOW)?.allowanceReported).toBeUndefined()
    // One count is enough; a count of the wrong shape is none.
    expect(codexRemoteStatusLine({ tokens: { total: 5 } }, NOW)).toEqual({ allowanceReported: true })
    expect(codexRemoteStatusLine({ tokens: { total: -1 } }, NOW)).toBeNull()
    // The last response's counts alone are not the report (the conversation's are).
    expect(codexRemoteStatusLine({ last: { output: 5 } }, NOW)).toBeNull()
    // The host's credits, under any name, never reach the line.
    const t = codexSignals()
    t.emit('status', { seq: 1, payload: { ...status({ limits: undefined }), credits: { has_credits: true, unlimited: false, balance: '1250' }, allowanceCredits: { hasCredits: true, unlimited: true, balance: 1 } } })
    expect(t.lines).toHaveLength(1)
    expect(t.lines[0].allowanceReported).toBe(true)
    expect(Object.keys(t.lines[0]).filter((k) => /credit/i.test(k))).toEqual([])
    expect(codexRemoteStatusLine({ ...status({ limits: undefined }), allowanceCredits: { hasCredits: true, unlimited: true, balance: 1 } }, NOW)!.allowanceCredits).toBeUndefined()
  })

  it('the launch asks its connections for the status line and keeps only its own fields', () => {
    const l = codexRemoteLaunch.launch({ codexOptions: { permissionsPreset: 'standard' }, cwd: '/home/dev', reconnect: false, settings: null, tools: false } as never, { home: '/home/dev', codex: { path: '/usr/bin/codex', version: '0.157.1' } } as never, { helperPath: '/home/dev/.aicc/helper/x/aicc-helper', store: '/home/dev/.aicc/store', sid: 'rm0123456789abcdef0123456789abcd', folder: '/home/dev/.aicc/sessions/rm0123456789abcdef0123456789abcd' } as never, [])
    expect(l.statusKeep).toEqual(CODEX_REMOTE_STATUS_KEEP)
    expect(l.statusKeep.some((k) => /path|text|cwd|prompt/.test(k))).toBe(false)
    expect(typeof codexRemoteLaunch.statusLine).toBe('function')
  })
})

