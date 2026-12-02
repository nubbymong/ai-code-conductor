// @vitest-environment jsdom
/**
 * planning #508: the context meter shows ONE reading of the session, with ONE
 * window. The strip's "N / window" text, its bar and percentage, and the
 * sidebar card's percentage all read the session record, and a status line
 * update sets the share, the tokens and the window together or not at all
 * (statusContextReading). An update whose window is missing keeps the last
 * good reading; nothing guesses a window.
 *
 * The shapes are the bridge's (providers/claude/statusline.ts; the SSH shim
 * and the helper path map the same): contextUsedPercent is Claude Code's
 * context_window.used_percentage, contextWindowSize its context_window_size,
 * inputTokens the current_usage input + cache creation + cache read (sent as
 * nothing when that count is 0). Claude Code computes used_percentage from
 * that count against that window (rounded, clamped to 0-100), so one update
 * is one reading.
 *
 * Real hook, real router, real session store; the strip's and the card's
 * other stores are mocked as their own tests mock them.
 */
import React, { createElement } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { mergeRegistry, type ModelRegistry } from '../../../src/shared/model-registry'
import baselineJson from '../../../resources/model-registry.json'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const settingsState: any = {
  settings: {
    statusLine: { showTokens: true, showContextBar: true, font: 'sans', fontSize: 11 },
    statusLineEnabled: true,
    theme: 'dark',
    accountAliases: {},
    accountColourOverrides: {},
    githubAiUsageEnabled: false,
    codexEnabled: false,
  },
}
const registryState: any = { registry: mergeRegistry(baselineJson as unknown as ModelRegistry, { models: [] }) }

vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const useSettingsStore: any = (sel: any) => sel(settingsState)
  useSettingsStore.getState = () => settingsState
  return { useSettingsStore, DEFAULT_STATUS_LINE: { font: 'sans', fontSize: 11 } }
})
vi.mock('../../../src/renderer/stores/registryStore', () => ({
  useRegistryStore: (sel: any) => sel(registryState),
}))
vi.mock('../../../src/renderer/stores/accountProfilesStore', () => ({
  useAccountProfilesStore: (sel: any) => sel({ profiles: [] }),
}))
vi.mock('../../../src/renderer/stores/githubStore', () => ({
  useGitHubStore: (sel: any) => sel({ aiUsage: null, aiUsageStatus: 'ok' }),
}))
vi.mock('../../../src/renderer/hooks/useCodexReviewUsage', () => ({ useCodexReviewUsage: () => null }))
vi.mock('../../../src/renderer/hooks/useRestartSession', () => ({ useRestartSession: () => ({ restart: () => {} }) }))
vi.mock('../../../src/renderer/hooks/useSwitchAccount', () => ({ useSwitchAccount: () => () => {} }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

const { statusContextReading } = await import('../../../src/renderer/components/terminal/contextPercent')
const { useStatuslineSubscription } = await import('../../../src/renderer/hooks/useStatuslineSubscription')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { default: SessionStatusStrip } = await import('../../../src/renderer/components/SessionStatusStrip')
const { default: SessionRow } = await import('../../../src/renderer/components/sidebar/SessionRow')
// Codex's two producers, for the shapes its status line really has: its local
// rollout tail and the status a session helper posts from another machine.
const { mapTokenCountToStatusline } = await import('../../../src/main/providers/codex/telemetry')
const { codexRemoteStatusLine } = await import('../../../src/main/providers/codex/remote-status')

/** The owner's moment: Claude Code's status line for 194k of a 1.0m window
 *  (used_percentage 19), through the bridge. */
const mainTick = {
  sessionId: 's1', model: 'Opus 4.8', modelId: 'claude-opus-4-8[1m]',
  contextUsedPercent: 19, contextRemainingPercent: 81, contextWindowSize: 1_000_000,
  inputTokens: 194_000, outputTokens: 2_100, costUsd: 4.12,
}

describe('statusContextReading: one update, one reading', () => {
  it('the share, the tokens and the window come from the one update', () => {
    expect(statusContextReading(mainTick)).toEqual({ contextPercent: 19, inputTokens: 194_000, contextWindowSize: 1_000_000 })
  })

  it('a share whose window is missing is no reading: the last good one stays', () => {
    expect(statusContextReading({ contextUsedPercent: 100, inputTokens: 199_500 })).toBeNull()
  })

  it('a share of 0 needs no window (Codex lets a conversation go): the last window stays beside it', () => {
    const r = statusContextReading({ contextUsedPercent: 0, inputTokens: 0 })
    expect(r).toEqual({ contextPercent: 0, inputTokens: 0 })
    expect(r && 'contextWindowSize' in r).toBe(false)
  })

  // A context that really is full is a reading, shown as full. Hiding 100
  // would hide the one moment the meter exists for (planning #508 fixes the
  // jump to 100 by taking ONE reading, not by refusing or capping 100).
  it('a share of 100 against its own window is a reading: a context that really is full', () => {
    expect(statusContextReading({ contextUsedPercent: 100, contextWindowSize: 200_000, inputTokens: 200_000 }))
      .toEqual({ contextPercent: 100, inputTokens: 200_000, contextWindowSize: 200_000 })
  })

  it('a window of 0 is not a window', () => {
    expect(statusContextReading({ contextUsedPercent: 50, contextWindowSize: 0, inputTokens: 100 })).toBeNull()
    const r = statusContextReading({ contextUsedPercent: 0, contextWindowSize: 0, inputTokens: 0 })
    expect(r).toEqual({ contextPercent: 0, inputTokens: 0 })
    expect(r && 'contextWindowSize' in r).toBe(false)
  })

  it('a share outside 0-100 is no reading', () => {
    expect(statusContextReading({ contextUsedPercent: 140, contextWindowSize: 200_000, inputTokens: 280_000 })).toBeNull()
  })

  it('no share is no reading, whatever else the update carries', () => {
    expect(statusContextReading({ contextWindowSize: 1_000_000, inputTokens: 5_000 })).toBeNull()
  })
})

// The hook's router binds to this bridge; every hook is unmounted after its
// test (the router keeps the bridge it bound while any hook is mounted).
let cb: ((d: any) => void) | null = null
const mounted: Array<() => void> = []
let container: HTMLDivElement
let root: Root

function mountHook(): void {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const hookRoot = createRoot(host)
  const Host: React.FC = () => { useStatuslineSubscription('s1'); return null }
  act(() => { hookRoot.render(createElement(Host)) })
  mounted.push(() => { act(() => { hookRoot.unmount() }); host.remove() })
}
const tick = (d: Record<string, unknown>) => act(() => { cb!(d) })
const session = () => useSessionStore.getState().sessions.find((s) => s.id === 's1')!

/** The strip's and the card's context figures, rendered from the record. */
function shown(): { stripTokens: string | null; stripPercent: string | null; cardPercent: string | null } {
  act(() => {
    root.render(createElement('div', null,
      createElement(SessionStatusStrip, { sessionId: 's1' }),
      createElement(SessionRow as any, {
        session: session(), isActive: false, needsAttention: false, isRenaming: false, renameValue: '',
        renameRef: { current: null }, onRenameChange: () => {}, onRenameFinish: () => {},
        onRenameCancel: () => {}, onClick: () => {}, onContextMenu: () => {},
      }),
    ))
  })
  const tokenSpan = [...container.querySelectorAll('span.tabular-nums')].find((el) => / \/ /.test(el.textContent ?? ''))
  const strip = container.querySelector('[data-testid="strip-context"]')
  const line2 = container.querySelector('[data-testid="card-line2"]')
  return {
    stripTokens: tokenSpan?.textContent ?? null,
    stripPercent: strip?.textContent ?? null,
    cardPercent: line2?.lastElementChild?.textContent ?? null,
  }
}

beforeEach(() => {
  cb = null
  ;(globalThis as any).window.electronAPI = {
    statusline: { onUpdate: (fn: any) => { cb = fn; return () => { cb = null } } },
    pty: { write: vi.fn() },
  }
  useSessionStore.setState({
    sessions: [{ id: 's1', label: 'accounts', workingDirectory: '/', model: 'opus[1m]', color: '#fff', status: 'working', createdAt: 0, sessionType: 'local', provider: 'claude' } as any],
    activeSessionId: 's1',
  })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  while (mounted.length) mounted.pop()!()
})

/** Codex's rollout at a few turns in: the cumulative usage (630k) is far past
 *  its 258k window, the last request (prompt + output) occupies 59,432 of it,
 *  23%. Its CLI footer would read 77% left. */
const codexUsage = {
  total_token_usage: { input_tokens: 600_000, cached_input_tokens: 540_000, output_tokens: 30_000, reasoning_output_tokens: 0, total_tokens: 630_000 },
  last_token_usage: { input_tokens: 58_000, cached_input_tokens: 50_000, output_tokens: 1_432 },
}

describe('the session record, the strip and the card (planning #508)', () => {
  it('the owner\'s moment: "194k / 1.0m", 19%, in the strip and the card alike', () => {
    mountHook()
    tick(mainTick)
    expect(shown()).toEqual({ stripTokens: '194k / 1.0m', stripPercent: '19%', cardPercent: '19%' })
  })

  it('a window missing for one update keeps the last good reading: no 100% beside "194k / 1.0m"', () => {
    mountHook()
    tick(mainTick)
    tick({ sessionId: 's1', contextUsedPercent: 100, inputTokens: 199_500 })
    expect(session()).toMatchObject({ contextPercent: 19, inputTokens: 194_000, contextWindowSize: 1_000_000 })
    expect(shown()).toEqual({ stripTokens: '194k / 1.0m', stripPercent: '19%', cardPercent: '19%' })
  })

  it('a reading that carries no count leaves no older count beside its share', () => {
    mountHook()
    tick(mainTick)
    // The bridge sends no count for a count of 0 (`it || undefined`).
    tick({ sessionId: 's1', contextUsedPercent: 0, contextRemainingPercent: 100, contextWindowSize: 1_000_000 })
    expect(session().inputTokens).toBeUndefined()
    expect(shown()).toEqual({ stripTokens: null, stripPercent: '0%', cardPercent: '0%' })
  })

  it('a context that really is full is shown as full: "200k / 200k" and 100%, in the strip and the card alike', () => {
    mountHook()
    tick({ sessionId: 's1', model: 'Opus 4.8', contextUsedPercent: 100, contextRemainingPercent: 0, contextWindowSize: 200_000, inputTokens: 200_000 })
    expect(session()).toMatchObject({ contextPercent: 100, inputTokens: 200_000, contextWindowSize: 200_000 })
    expect(shown()).toEqual({ stripTokens: '200k / 200k', stripPercent: '100%', cardPercent: '100%' })
  })

  it("Codex's release update (a share of 0, no window) clears the figure and keeps the earlier window", () => {
    mountHook()
    tick(mainTick)
    // providers/codex/telemetry.ts, when a conversation is let go.
    tick({ sessionId: 's1', inputTokens: 0, outputTokens: 0, costUsd: 0, contextUsedPercent: 0, linesAdded: 0, linesRemoved: 0, totalDurationMs: 0 })
    expect(session()).toMatchObject({ contextPercent: 0, inputTokens: 0, contextWindowSize: 1_000_000 })
    expect(shown()).toEqual({ stripTokens: '0 / 1.0m', stripPercent: '0%', cardPercent: '0%' })
  })

  // The strip's "N / window" is inputTokens; the bar and the card are the
  // share. Codex's cumulative input (600k) over its 258k window beside 23%
  // was the same kind of mismatch as the ticket's.
  it("a Codex session's rollout: the tokens in the window beside the share, not its cumulative input", () => {
    useSessionStore.getState().updateSession('s1', { provider: 'codex', model: 'gpt-5.5' })
    mountHook()
    tick(mapTokenCountToStatusline(codexUsage, { id: 'r', cwd: '/', model: 'gpt-5.5', cli_version: '0.157.1', timestamp: '' }, 's1', 258_400))
    expect(shown()).toEqual({ stripTokens: '59k / 258k', stripPercent: '23%', cardPercent: '23%' })
  })

  it("a Codex session through its session helper on another machine: the same reading", () => {
    useSessionStore.getState().updateSession('s1', { provider: 'codex', model: 'gpt-5.5' })
    mountHook()
    tick({
      sessionId: 's1',
      ...codexRemoteStatusLine({
        model: 'gpt-5.5', window: 258_400,
        tokens: { input: 600_000, cached: 540_000, output: 30_000, reasoning: 0, total: 630_000 },
        last: { input: 58_000, output: 1_432 },
      }),
    })
    expect(shown()).toEqual({ stripTokens: '59k / 258k', stripPercent: '23%', cardPercent: '23%' })
  })
})
