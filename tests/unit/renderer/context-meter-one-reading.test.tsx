// @vitest-environment jsdom
/**
 * The context meter shows ONE reading of the session, with ONE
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
 * nothing when that count is 0).
 *
 * The share is of the FULL window, the same reading as
 * "N / window": the tokens over the window whenever the update carries both.
 * Up to Claude Code 2.1.335, used_percentage was that count against that
 * window, rounded and clamped to 0-100. From 2.1.336 it is the count against
 * the auto-compact window, which can be smaller (Fable 5.2: 400k of 1.0m
 * under an experiment), so it came as 64 beside "258k / 1.0m". It is read
 * only when an update carries no tokens.
 *
 * The owner's approved design, 4 Dec 2026: where the session
 * has an auto-compact level below its window, the share is of that level, so
 * 100% is where Claude Code compacts. The strip reads "258k / 400k (1.0m)"
 * (tokens / level (window)) and 64%, and the card 64%, its meter and the
 * colour on that share. The level is worked out from the shares and tokens
 * the updates send (autoCompactLevel.ts, its own tests in
 * auto-compact-level.test.ts). With no level (Claude Code 2.1.335 and older,
 * auto-compact off, Codex) the meter reads "tokens / window" as #524 left it.
 *
 * Real hook, real router, real session store; the strip's and the card's
 * other stores are mocked as their own tests mock them.
 */
import React, { createElement } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import '../../helpers/window-providers'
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
// The hook only; the session row reads the module's isClaudeCodeTab too
// (its extra CLI arguments mark).
vi.mock('../../../src/renderer/hooks/useSwitchAccount', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/renderer/hooks/useSwitchAccount')>()),
  useSwitchAccount: () => () => {},
}))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

const { statusContextReading } = await import('../../../src/renderer/components/terminal/contextPercent')
const { useStatuslineSubscription } = await import('../../../src/renderer/hooks/useStatuslineSubscription')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { default: SessionStatusStrip } = await import('../../../src/renderer/components/SessionStatusStrip')
const { default: SessionRow } = await import('../../../src/renderer/components/sidebar/SessionRow')
// Codex's two producers, for the shapes its status line really has: its local
// rollout tail and the status a session helper posts from another machine.
const { mapTokenCountToStatusline, withAllowance } = await import('../../../src/main/providers/codex/telemetry')
const { normaliseCodexRateLimits, CODEX_DEFAULT_LIMIT_ID } = await import('../../../src/main/providers/codex/rate-limits')
const { codexRemoteStatusLine } = await import('../../../src/main/providers/codex/remote-status')
// Claude Code's status line as the session helper maps it, for the shape
// Claude Code 2.1.336 really sends.
const { claudeRemoteStatusLine } = await import('../../../src/main/providers/claude/remote-launch')

/** The owner's moment: Claude Code's status line for 194k of a 1.0m window
 *  (used_percentage 19), through the bridge. */
const mainTick = {
  sessionId: 's1', model: 'Opus 4.8', modelId: 'claude-opus-4-8[1m]',
  contextUsedPercent: 19, contextRemainingPercent: 81, contextWindowSize: 1_000_000,
  inputTokens: 194_000, outputTokens: 2_100, costUsd: 4.12,
}

/** The owner's moment on Claude Code 2.1.336: 257,958 tokens
 *  of Fable 5.2's 1.0m window. used_percentage is 64, the share of its 400k
 *  auto-compact window (Math.round(257958 / 400000 * 100)); the full window's
 *  share is 25.8. */
const fableTick = {
  sessionId: 's1', model: 'Fable 5.2', modelId: 'claude-fable-5-2',
  contextUsedPercent: 64, contextRemainingPercent: 36, contextWindowSize: 1_000_000,
  inputTokens: 257_958, outputTokens: 1_200, costUsd: 3.4,
}

describe('statusContextReading: one update, one reading', () => {
  it('the share, the tokens and the window come from the one update', () => {
    const r = statusContextReading(mainTick)
    expect(r).toMatchObject({ inputTokens: 194_000, contextWindowSize: 1_000_000 })
    expect(r!.contextPercent).toBeCloseTo(19.4, 9)
  })

  // The share is of the window only where no auto-compact
  // level is known; the level comes in from the session's updates so far.
  it('with no auto-compact level the share is of the FULL window, as "N / window" is: 257,958 of 1.0m is 25.8, not the 64 sent', () => {
    const r = statusContextReading({ contextUsedPercent: 64, contextWindowSize: 1_000_000, inputTokens: 257_958 })
    expect(r).toMatchObject({ inputTokens: 257_958, contextWindowSize: 1_000_000 })
    expect(r!.contextPercent).toBeCloseTo(25.7958, 9)
    expect(r!.autoCompactLevel).toBeUndefined()
  })

  it('with an auto-compact level the share is of the level, and the level is part of the reading: 257,958 of 400k is 64.5', () => {
    const r = statusContextReading({ contextUsedPercent: 64, contextWindowSize: 1_000_000, inputTokens: 257_958 }, 400_000)
    expect(r).toMatchObject({ inputTokens: 257_958, contextWindowSize: 1_000_000, autoCompactLevel: 400_000 })
    expect(r!.contextPercent).toBeCloseTo(64.4895, 9)
    // Tokens past the level (Claude Code has not compacted yet) cap at 100.
    expect(statusContextReading({ contextUsedPercent: 100, contextWindowSize: 1_000_000, inputTokens: 420_000 }, 400_000)!.contextPercent).toBe(100)
    // A level that is not below the window is no level.
    for (const level of [1_000_000, 1_200_000, 0, Number.NaN]) {
      const w = statusContextReading({ contextUsedPercent: 26, contextWindowSize: 1_000_000, inputTokens: 257_958 }, level)
      expect(w!.autoCompactLevel, String(level)).toBeUndefined()
      expect(w!.contextPercent, String(level)).toBeCloseTo(25.7958, 9)
    }
  })

  it('an update with no tokens still reads the share it sent', () => {
    expect(statusContextReading({ contextUsedPercent: 64, contextWindowSize: 1_000_000 }))
      .toEqual({ contextPercent: 64, inputTokens: undefined, contextWindowSize: 1_000_000 })
  })

  it('tokens past the window cap at 100, whatever share was sent', () => {
    expect(statusContextReading({ contextUsedPercent: 140, contextWindowSize: 200_000, inputTokens: 280_000 }))
      .toEqual({ contextPercent: 100, inputTokens: 280_000, contextWindowSize: 200_000 })
    expect(statusContextReading({ contextUsedPercent: 70, contextWindowSize: 200_000, inputTokens: 280_000 }))
      .toEqual({ contextPercent: 100, inputTokens: 280_000, contextWindowSize: 200_000 })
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
  // would hide the one moment the meter exists for (fixes the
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

  it('with no tokens, a share outside 0-100 is no reading', () => {
    expect(statusContextReading({ contextUsedPercent: 140, contextWindowSize: 200_000 })).toBeNull()
    expect(statusContextReading({ contextUsedPercent: -1, contextWindowSize: 200_000 })).toBeNull()
  })

  it('no share and no tokens is no reading (Claude Code before its first message)', () => {
    expect(statusContextReading({ contextWindowSize: 1_000_000 })).toBeNull()
    expect(statusContextReading({ contextWindowSize: 1_000_000, inputTokens: 0 })).toBeNull()
  })

  // The tokens and the window are the reading; the share sent is not read
  // beside them, so its absence changes nothing.
  it('tokens and a window with no share sent: the tokens over the window', () => {
    const r = statusContextReading({ contextWindowSize: 1_000_000, inputTokens: 5_000 })
    expect(r).toMatchObject({ inputTokens: 5_000, contextWindowSize: 1_000_000 })
    expect(r!.contextPercent).toBeCloseTo(0.5, 9)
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
  // The figure, and the window in brackets where the strip draws it as its
  // own element in the meter's give box: the two
  // read as one figure, "258k / 400k (1.0m)".
  const figure = container.querySelector('[data-testid="strip-context-figure"]')
  const windowInBrackets = container.querySelector('[data-testid="strip-context-window"]')
  const pct = container.querySelector('[data-testid="strip-context"] [data-testid="strip-context-pct"]')
  const line2 = container.querySelector('[data-testid="card-line2"]')
  return {
    stripTokens: figure ? `${figure.textContent ?? ''}${windowInBrackets?.textContent ?? ''}` : null,
    stripPercent: pct?.textContent ?? null,
    cardPercent: line2?.lastElementChild?.textContent ?? null,
  }
}

/** The colours of what shown() rendered: the strip bar's and the card meter's. */
function shownColours(): { stripBar: string | null; cardMeter: string | null } {
  const bar = container.querySelector('[data-testid="strip-context-track"] > span') as HTMLElement | null
  const fill = container.querySelector('[data-testid="context-meter-fill"]')
  return {
    stripBar: bar?.style.background ?? null,
    cardMeter: (fill?.className.match(/\bmeter-(?:neutral|warn|danger)\b/) ?? [null])[0],
  }
}

/** The fill widths of what shown() rendered, in percent: the strip bar's and the card meter's. */
function shownWidths(): { stripBar: number; cardMeter: number } {
  const bar = container.querySelector('[data-testid="strip-context-track"] > span') as HTMLElement
  const fill = container.querySelector('[data-testid="context-meter-fill"]') as HTMLElement
  return { stripBar: parseFloat(bar.style.width), cardMeter: parseFloat(fill.style.width) }
}

/** The fill widths of what shown() rendered, as the style says them: the strip bar's and the card meter's. */
function shownWidthTexts(): { stripBar: string; cardMeter: string } {
  const bar = container.querySelector('[data-testid="strip-context-track"] > span') as HTMLElement
  const fill = container.querySelector('[data-testid="context-meter-fill"]') as HTMLElement
  return { stripBar: bar.style.width, cardMeter: fill.style.width }
}

/** A Claude Code status line through the bridge, its share as Claude Code
 *  2.1.336 sends it: Math.round(tokens / level * 100), held to 0-100, against
 *  its auto-compact level (`level`, the window when it has none). */
function claudeTick(model: string, modelId: string, window: number, tokens: number, level: number = window) {
  const used = Math.min(100, Math.max(0, Math.round((tokens / level) * 100)))
  return { sessionId: 's1', model, modelId, contextUsedPercent: used, contextRemainingPercent: 100 - used, contextWindowSize: window, inputTokens: tokens, outputTokens: 1_000 }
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

describe('the session record, the strip and the card', () => {
  it('the owner\'s moment: "194k / 1.0m", 19%, in the strip and the card alike', () => {
    mountHook()
    tick(mainTick)
    expect(shown()).toEqual({ stripTokens: '194k / 1.0m', stripPercent: '19%', cardPercent: '19%' })
  })

  // The old reading showed this moment as "258k / 1.0m" and 26%; the owner's
  // approved design shows the share of the auto-compact level.
  it('the owner\'s moment on Claude Code 2.1.336: "258k / 400k (1.0m)" and 64%, the card 64% with its meter at 64%', () => {
    mountHook()
    tick(fableTick)
    expect(session().autoCompactLevel).toBe(400_000)
    expect(session().contextPercent).toBeCloseTo(64.4895, 9)
    expect(shown()).toEqual({ stripTokens: '258k / 400k (1.0m)', stripPercent: '64%', cardPercent: '64%' })
    const widths = shownWidths()
    expect(widths.stripBar).toBe(64)
    expect(widths.cardMeter).toBe(64)
    expect(shownColours()).toEqual({ stripBar: 'var(--text-muted)', cardMeter: 'meter-neutral' })
  })

  // The bars move by the whole percent the figure shows. The card's meter has a 500 ms width transition and the strip's bar sits
  // in the same window: a width set from the exact share (64.025, 64.25, 64.4895 across three status lines) restarts the
  // transition on each line, so a working session made the window lay out and paint the sidebar on every frame. A new share
  // that shows the same percent leaves the width text as it was, and the page has nothing to animate.
  it('the strip bar and the card meter move by the whole percent the figure shows: 256,100, 257,000 and 257,958 of 400k all stay at 64%, 262,000 is 66%', () => {
    mountHook()
    tick(claudeTick('Fable 5.2', 'claude-fable-5-2', 1_000_000, 256_100, 400_000))
    expect(session().autoCompactLevel).toBe(400_000)
    expect(shown()).toEqual({ stripTokens: '256k / 400k (1.0m)', stripPercent: '64%', cardPercent: '64%' })
    expect(shownWidthTexts()).toEqual({ stripBar: '64%', cardMeter: '64%' })
    for (const tokens of [257_000, 257_958]) {
      tick(claudeTick('Fable 5.2', 'claude-fable-5-2', 1_000_000, tokens, 400_000))
      expect(session().contextPercent, String(tokens)).not.toBe(64)
      expect(shown().stripPercent, String(tokens)).toBe('64%')
      expect(shown().cardPercent, String(tokens)).toBe('64%')
      expect(shownWidthTexts(), String(tokens)).toEqual({ stripBar: '64%', cardMeter: '64%' })
    }
    tick(claudeTick('Fable 5.2', 'claude-fable-5-2', 1_000_000, 262_000, 400_000))
    expect(shown().stripPercent).toBe('66%')
    expect(shown().cardPercent).toBe('66%')
    expect(shownWidthTexts()).toEqual({ stripBar: '66%', cardMeter: '66%' })
  })

  // Fix round 2 (the lead's call under the owner's rule of 11
  // Nov 2026): at 1280x768 on a helper tab the whole figure cut the row's
  // right end. The window in brackets is now its own element, the last item
  // of the meter's give box, after the track in that box's order: the track
  // gives way first, down to its 24 px floor, then the window drops whole
  // (session-strip-layout.ts says how; tests/e2e/session-strip-1280.spec.ts
  // measures it). jsdom lays nothing out, so this pins the elements and the
  // classes, and the figure's title, which names the window when it drops.
  it('the window in brackets is its own element in the meter\'s give box, after the track in its order; the figure\'s title keeps "258k / 400k (1.0m)"', () => {
    mountHook()
    tick(fableTick)
    expect(shown().stripTokens).toBe('258k / 400k (1.0m)')
    const figure = container.querySelector('[data-testid="strip-context-figure"]') as HTMLElement
    expect(figure.textContent).toBe('258k / 400k')
    expect(figure.getAttribute('title')).toBe('258k / 400k (1.0m)')
    expect(figure.classList.contains('shrink-0')).toBe(true)
    const wrap = container.querySelector('[data-testid="strip-context"] > [data-testid="strip-context-give-wrap"]') as HTMLElement
    const give = wrap.querySelector(':scope > [data-testid="strip-context-give"]') as HTMLElement
    expect(give).not.toBeNull()
    // Renewed for #922: the figure can give way too, so it sits in a give box
    // of its own, one line high behind an empty first item, inside a wrap that
    // counts nothing in the row's least width. That wrap is the item right
    // before the meter, so the window, drawn where the meter's give box starts,
    // still follows the figure.
    const figureGive = figure.parentElement as HTMLElement
    const figureWrap = figureGive.parentElement as HTMLElement
    expect(figureGive.getAttribute('data-testid')).toBe('strip-context-figure-give')
    expect(figureGive.children).toHaveLength(2)
    expect(figureGive.firstElementChild?.getAttribute('aria-hidden')).toBe('true')
    for (const c of ['flex', 'flex-wrap', 'content-start', 'h-4', 'overflow-y-clip', 'min-w-0']) expect(figureGive.classList.contains(c), `figure's give box: ${c}`).toBe(true)
    for (const c of ['grid', 'grid-cols-[minmax(0,max-content)]', '-mr-2', 'min-w-0']) expect(figureWrap.classList.contains(c), `figure's wrap: ${c}`).toBe(true)
    expect(figure.classList.contains('mr-2'), 'the figure carries the row gap after it').toBe(true)
    expect(figureWrap.nextElementSibling?.getAttribute('data-testid')).toBe('strip-context')
    const [win, track] = [...give.children] as HTMLElement[]
    expect(give.children).toHaveLength(2)
    expect(win.getAttribute('data-testid')).toBe('strip-context-window')
    expect(win.textContent).toBe(' (1.0m)')
    expect(track.getAttribute('data-testid')).toBe('strip-context-track')
    for (const c of ['flex', 'flex-row-reverse', 'flex-wrap', 'justify-end', 'content-start', 'h-4', 'overflow-y-clip', 'min-w-0']) expect(give.classList.contains(c), `give box: ${c}`).toBe(true)
    // In the row the box's wrap counts its 32 px floor and grows with the
    // room left, up to its whole content, so it gives way before the row's
    // last figures do (#922: the wrap, so the box's widest item is not the
    // least width of what holds the row).
    for (const c of ['grid', '-ml-2', 'min-w-8', 'basis-8', 'grow', 'max-w-max']) expect(wrap.classList.contains(c), `give box's wrap: ${c}`).toBe(true)
    expect(wrap.classList.contains('shrink-0'), 'the give box is not held at its width').toBe(false)
    for (const c of ['whitespace-pre', 'shrink-0']) expect(win.classList.contains(c), `window: ${c}`).toBe(true)
    // The track first in the box's order, its line holding the 24 px floor.
    for (const c of ['order-first', 'basis-6', 'grow', 'w-16', 'max-w-16', 'min-w-6', 'ml-2', 'my-1.25']) expect(track.classList.contains(c), `track: ${c}`).toBe(true)
    expect(track.classList.contains('min-w-12'), 'the 48 px floor is gone').toBe(false)
  })

  // #922: a figure that has given way is still a hover away, on the context
  // meter; with no meter, on the row. Its text stays in the page.
  it('the figure is in the title of the context meter, and of the row where there is no meter', () => {
    mountHook()
    tick(fableTick)
    shown()
    const title = (sel: string) => container.querySelector(sel)!.getAttribute('title')
    const row = () => container.querySelector('[data-testid="strip-context-figure"]')!.parentElement!.parentElement!.parentElement as HTMLElement
    // Renewed for #922: the figure's box has the same title, so the blank a
    // figure that has given way leaves can be hovered too.
    expect(title('[data-testid="strip-context-figure-give"]')).toBe('258k / 400k (1.0m)')
    expect(title('[data-testid="strip-context"]')).toBe('258k / 400k (1.0m)')
    expect(row().hasAttribute('title')).toBe(false)
    const statusLine = settingsState.settings.statusLine
    settingsState.settings.statusLine = { ...statusLine, showContextBar: false }
    try {
      shown()
      expect(container.querySelector('[data-testid="strip-context"]')).toBeNull()
      expect(row().getAttribute('title')).toBe('258k / 400k (1.0m)')
    } finally {
      settingsState.settings.statusLine = statusLine
    }
  })

  it('with no level nothing can drop from the figure: "150k / 1.0m" whole, no title of its own, the give box holds the track alone', () => {
    mountHook()
    tick(claudeTick('Opus 5.5', 'claude-opus-5-5[1m]', 1_000_000, 150_000))
    expect(shown().stripTokens).toBe('150k / 1.0m')
    const figure = container.querySelector('[data-testid="strip-context-figure"]') as HTMLElement
    expect(figure.textContent).toBe('150k / 1.0m')
    expect(figure.hasAttribute('title')).toBe(false)
    expect(container.querySelector('[data-testid="strip-context-window"]')).toBeNull()
    const give = container.querySelector('[data-testid="strip-context-give"]') as HTMLElement
    expect([...give.children].map((el) => el.getAttribute('data-testid'))).toEqual(['strip-context-track'])
  })

  it('with the context bar turned off the figure keeps its window in its own text: "258k / 400k (1.0m)", no title', () => {
    mountHook()
    tick(fableTick)
    const statusLine = settingsState.settings.statusLine
    settingsState.settings.statusLine = { ...statusLine, showContextBar: false }
    try {
      expect(shown()).toEqual({ stripTokens: '258k / 400k (1.0m)', stripPercent: null, cardPercent: '64%' })
      const figure = container.querySelector('[data-testid="strip-context-figure"]') as HTMLElement
      expect(figure.textContent).toBe('258k / 400k (1.0m)')
      expect(figure.hasAttribute('title')).toBe(false)
      expect(container.querySelector('[data-testid="strip-context-window"]')).toBeNull()
    } finally {
      settingsState.settings.statusLine = statusLine
    }
  })

  it('a session with no level of its own shows "150k / 1.0m" and 15%, the card 15% with its meter at 15%', () => {
    mountHook()
    // Opus 5.5's 1.0m window, with its share of the full window (Claude Code
    // 2.1.335 and older, or auto-compact off): its range holds the window.
    tick(claudeTick('Opus 5.5', 'claude-opus-5-5[1m]', 1_000_000, 150_000))
    expect(session().autoCompactLevel).toBeUndefined()
    expect(shown()).toEqual({ stripTokens: '150k / 1.0m', stripPercent: '15%', cardPercent: '15%' })
    expect(shownWidths()).toEqual({ stripBar: 15, cardMeter: 15 })
  })

  // 150,000 tokens at 15 put the level from 967,742 to 1,034,483, which does
  // not meet Fable's 399,935 to 406,233: the empty overlap alone starts the
  // level again, whatever the model.
  it('an update outside the level\'s range starts it again: from "258k / 400k (1.0m)" to "150k / 1.0m"', () => {
    mountHook()
    tick(fableTick)
    expect(shown().stripTokens).toBe('258k / 400k (1.0m)')
    tick(claudeTick('Opus 5.5', 'claude-opus-5-5[1m]', 1_000_000, 150_000))
    expect(session().autoCompactLevel).toBeUndefined()
    expect(shown()).toEqual({ stripTokens: '150k / 1.0m', stripPercent: '15%', cardPercent: '15%' })
  })

  // Another model whose level is 500k: its first update, 8,000 tokens at 2,
  // puts the level from 320,000 to 533,333, which meets Fable's 399,935 to
  // 406,233. Kept, that overlap would name Fable's 400k (8k at 2%). The model
  // rule starts the level again from the update's own range, which is too
  // wide to name one (400k and 500k both fit), so the meter reads against the
  // window until a later update narrows it to 500k.
  it('another model starts the level again even where its range meets the old one: "8k / 1.0m" and 1%, then "300k / 500k (1.0m)" and 60%', () => {
    mountHook()
    tick(fableTick)
    expect(shown().stripTokens).toBe('258k / 400k (1.0m)')
    tick(claudeTick('Opus 5.5', 'claude-opus-5-5[1m]', 1_000_000, 8_000, 500_000))
    expect(session().autoCompactLevel).toBeUndefined()
    expect(shown()).toEqual({ stripTokens: '8k / 1.0m', stripPercent: '1%', cardPercent: '1%' })
    tick(claudeTick('Opus 5.5', 'claude-opus-5-5[1m]', 1_000_000, 300_000, 500_000))
    expect(session().autoCompactLevel).toBe(500_000)
    expect(shown()).toEqual({ stripTokens: '300k / 500k (1.0m)', stripPercent: '60%', cardPercent: '60%' })
  })

  it('the colour steps on the share of the level: 290k of 400k is 73% in the 70% colour, 345k is 86% in the 85% colour', () => {
    mountHook()
    tick(claudeTick('Fable 5.2', 'claude-fable-5-2', 1_000_000, 290_000, 400_000))
    expect(session().autoCompactLevel).toBe(400_000)
    expect(shown()).toEqual({ stripTokens: '290k / 400k (1.0m)', stripPercent: '73%', cardPercent: '73%' })
    expect(shownColours()).toEqual({ stripBar: 'var(--status-warning)', cardMeter: 'meter-warn' })
    expect(shownWidths().cardMeter).toBe(73)
    tick(claudeTick('Fable 5.2', 'claude-fable-5-2', 1_000_000, 345_000, 400_000))
    expect(shown()).toEqual({ stripTokens: '345k / 400k (1.0m)', stripPercent: '86%', cardPercent: '86%' })
    expect(shownColours()).toEqual({ stripBar: 'var(--status-danger)', cardMeter: 'meter-danger' })
    expect(shownWidths().cardMeter).toBe(86)
  })

  it('tokens past the level, before Claude Code compacts, read as a full meter: "420k / 400k (1.0m)" and 100%', () => {
    mountHook()
    tick(fableTick)
    tick(claudeTick('Fable 5.2', 'claude-fable-5-2', 1_000_000, 420_000, 400_000))
    expect(session().autoCompactLevel).toBe(400_000)
    expect(shown()).toEqual({ stripTokens: '420k / 400k (1.0m)', stripPercent: '100%', cardPercent: '100%' })
    expect(shownColours()).toEqual({ stripBar: 'var(--status-danger)', cardMeter: 'meter-danger' })
  })

  it('Claude Code 2.1.336\'s own status line, through the session helper: the same 64% of 400k', () => {
    mountHook()
    // The context_window Claude Code 2.1.336 sends: context_window_size is the
    // full window; used_percentage is the share of its 400k auto-compact
    // window; current_usage is what occupies the window.
    const line = claudeRemoteStatusLine({
      model: { id: 'claude-fable-5-2', display_name: 'Fable 5.2' },
      context_window: {
        total_input_tokens: 257_958, total_output_tokens: 1_200, context_window_size: 1_000_000,
        current_usage: { input_tokens: 12, cache_creation_input_tokens: 1_946, cache_read_input_tokens: 256_000, output_tokens: 1_200 },
        used_percentage: 64, remaining_percentage: 36,
      },
    })
    expect(line).toMatchObject({ contextUsedPercent: 64, contextWindowSize: 1_000_000, inputTokens: 257_958 })
    tick({ sessionId: 's1', ...line })
    expect(shown()).toEqual({ stripTokens: '258k / 400k (1.0m)', stripPercent: '64%', cardPercent: '64%' })
  })

  // The share is unrounded now (the tokens over the window); the views show
  // it as a whole percent, and the colour is the shown figure's, as it was
  // when Claude Code sent whole percents. (A share of 100 alone names no
  // auto-compact level, so these read against the window.)
  it('the colour is the shown figure\'s: 69.6 shows as 70% in the 70% colour, 85.3 as 85% in the 85% colour', () => {
    mountHook()
    tick({ sessionId: 's1', model: 'Fable 5.2', contextUsedPercent: 100, contextWindowSize: 1_000_000, inputTokens: 696_000 })
    expect(shown()).toEqual({ stripTokens: '696k / 1.0m', stripPercent: '70%', cardPercent: '70%' })
    expect(shownColours()).toEqual({ stripBar: 'var(--status-warning)', cardMeter: 'meter-warn' })
    tick({ sessionId: 's1', model: 'Fable 5.2', contextUsedPercent: 100, contextWindowSize: 1_000_000, inputTokens: 853_000 })
    expect(shown()).toEqual({ stripTokens: '853k / 1.0m', stripPercent: '85%', cardPercent: '85%' })
    expect(shownColours()).toEqual({ stripBar: 'var(--status-warning)', cardMeter: 'meter-warn' })
    tick({ sessionId: 's1', model: 'Fable 5.2', contextUsedPercent: 100, contextWindowSize: 1_000_000, inputTokens: 856_000 })
    expect(shown()).toEqual({ stripTokens: '856k / 1.0m', stripPercent: '86%', cardPercent: '86%' })
    expect(shownColours()).toEqual({ stripBar: 'var(--status-danger)', cardMeter: 'meter-danger' })
  })

  it('a window missing for one update keeps the last good reading: no 100% beside "194k / 1.0m"', () => {
    mountHook()
    tick(mainTick)
    tick({ sessionId: 's1', contextUsedPercent: 100, inputTokens: 199_500 })
    expect(session()).toMatchObject({ inputTokens: 194_000, contextWindowSize: 1_000_000 })
    expect(session().contextPercent).toBeCloseTo(19.4, 9)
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

  // The share is read as the tokens over the window. Codex's two
  // producers already send exactly that, so its share is the one it sent, to
  // the last digit (24.187..., not a rounded or re-measured figure).
  it("a Codex session's share is the one its producer sent, to the last digit, local and remote alike", () => {
    useSessionStore.getState().updateSession('s1', { provider: 'codex', model: 'gpt-5.5' })
    mountHook()
    const local = mapTokenCountToStatusline(
      { ...codexUsage, last_token_usage: { input_tokens: 61_000, cached_input_tokens: 50_000, output_tokens: 1_500 } },
      { id: 'r', cwd: '/', model: 'gpt-5.5', cli_version: '0.157.1', timestamp: '' }, 's1', 258_400,
    )
    expect(local.contextUsedPercent).not.toBe(Math.round(local.contextUsedPercent!))
    tick(local)
    expect(session().contextPercent).toBe(local.contextUsedPercent)
    expect(shown()).toEqual({ stripTokens: '63k / 258k', stripPercent: '24%', cardPercent: '24%' })
    const remote = codexRemoteStatusLine({
      model: 'gpt-5.5', window: 258_400,
      tokens: { input: 600_000, cached: 540_000, output: 30_000, reasoning: 0, total: 630_000 },
      last: { input: 61_000, output: 1_500 },
    })!
    // Its release update first, so the remote reading is seen to land.
    tick({ sessionId: 's1', inputTokens: 0, contextUsedPercent: 0 })
    expect(session().contextPercent).toBe(0)
    tick({ sessionId: 's1', ...remote })
    expect(session().contextPercent).toBe(remote.contextUsedPercent)
    expect(remote.contextUsedPercent).toBe(local.contextUsedPercent)
  })

  // A Codex share is the tokens over the window, so it never
  // names an auto-compact level: a share that is not a whole number says
  // nothing of one, and one that is (5, 23, 25, 50, or 100 past the window)
  // puts it in a range that holds the window, local and remote alike. At 5
  // that range also holds 250k, a round value well under the window.
  it("a Codex session never shows an auto-compact level, even when its share is a whole number", () => {
    useSessionStore.getState().updateSession('s1', { provider: 'codex', model: 'gpt-5.5' })
    mountHook()
    const meta = { id: 'r', cwd: '/', model: 'gpt-5.5', cli_version: '0.157.1', timestamp: '' }
    const at = (input: number, output: number) => ({ ...codexUsage, last_token_usage: { input_tokens: input, cached_input_tokens: 50_000, output_tokens: output } })
    const ticks = [
      mapTokenCountToStatusline(at(11_320, 1_600), meta, 's1', 258_400),
      mapTokenCountToStatusline(at(61_000, 1_500), meta, 's1', 258_400),
      mapTokenCountToStatusline(codexUsage, meta, 's1', 258_400),
      mapTokenCountToStatusline(at(63_000, 1_600), meta, 's1', 258_400),
      { sessionId: 's1', ...codexRemoteStatusLine({ model: 'gpt-5.5', window: 258_400, tokens: { input: 600_000, cached: 540_000, output: 30_000, reasoning: 0, total: 630_000 }, last: { input: 127_600, output: 1_600 } })! },
      mapTokenCountToStatusline(at(268_000, 2_000), meta, 's1', 258_400),
    ]
    const shares = ticks.map((t) => t.contextUsedPercent!)
    expect(shares[0]).toBe(5)
    expect(Number.isInteger(shares[1])).toBe(false)
    expect(shares.slice(2)).toEqual([23, 25, 50, 100])
    const figures: string[] = []
    for (const t of ticks) {
      tick(t)
      expect(session().autoCompactLevel, String(t.contextUsedPercent)).toBeUndefined()
      figures.push(shown().stripTokens!)
    }
    expect(figures).toEqual(['13k / 258k', '63k / 258k', '59k / 258k', '65k / 258k', '129k / 258k', '270k / 258k'])
  })
})

// CXF38 part 2 (2.1.3-beta.38): a Codex session's credits and the mark that
// its account's report arrived, from main's own update through the one
// subscription to the record and the strip. The record takes the credits
// only as the three fields of the right types: a malformed value never
// reaches the render, and null (the report gives none) clears a figure.
describe('a Codex session\'s credits and report mark, through the subscription (CXF38 part 2)', () => {
  const meta = { id: 'r', cwd: '/', model: 'gpt-5.5', cli_version: '0.177.4', timestamp: '' }
  const FIGURE = { hasCredits: true, unlimited: false, balance: 1250 }
  const meters = () => container.querySelector('[data-testid="strip-credits"]')?.textContent ?? null
  beforeEach(() => {
    settingsState.settings.statusLine = { ...settingsState.settings.statusLine, showRateLimits: true }
    useSessionStore.getState().updateSession('s1', { provider: 'codex', model: 'gpt-5.5' })
  })
  afterEach(() => {
    settingsState.settings.statusLine = { showTokens: true, showContextBar: true, font: 'sans', fontSize: 11 }
  })

  it('main\'s update for a credits-only report: the record and the strip show the credits alone', () => {
    mountHook()
    const reading = normaliseCodexRateLimits({ limit_id: CODEX_DEFAULT_LIMIT_ID, credits: { has_credits: true, unlimited: false, balance: '1250.0000000000' } }, 'rollout', Date.now())
    tick(withAllowance(mapTokenCountToStatusline(codexUsage, meta, 's1', 258_400), reading, true))
    expect(session().allowanceReported).toBe(true)
    expect(session().allowanceCredits).toEqual(FIGURE)
    shown()
    expect(meters()).toBe('credits: 1,250')
    expect(container.querySelectorAll('[data-testid="rate-limit-pending"]').length).toBe(0)
  })

  it('a malformed credits value is never taken; null clears a figure; the mark is taken only as true', () => {
    mountHook()
    tick({ sessionId: 's1', allowanceReported: true, allowanceCredits: FIGURE })
    expect(session().allowanceCredits).toEqual(FIGURE)
    for (const bad of [{ hasCredits: 'yes', unlimited: false, balance: 5 }, { hasCredits: true, unlimited: false, balance: Number.POSITIVE_INFINITY }, { hasCredits: true, unlimited: 1, balance: null }, 'credits', [FIGURE]]) {
      tick({ sessionId: 's1', allowanceCredits: bad })
      expect(session().allowanceCredits, JSON.stringify(bad)).toEqual(FIGURE)
    }
    // Only the three fields are kept, never anything else the object carries.
    tick({ sessionId: 's1', allowanceCredits: { ...FIGURE, balance: 7, label: 'x'.repeat(100) } })
    expect(session().allowanceCredits).toEqual({ ...FIGURE, balance: 7 })
    tick({ sessionId: 's1', allowanceCredits: null })
    expect(session().allowanceCredits).toBeUndefined()
    useSessionStore.getState().updateSession('s1', { allowanceReported: undefined })
    tick({ sessionId: 's1', allowanceReported: 'yes' as unknown as boolean })
    expect(session().allowanceReported).toBeUndefined()
  })

  it('a status from another machine with a count and no limits ends the waiting meters', () => {
    mountHook()
    shown()
    expect(container.querySelectorAll('[data-testid="rate-limit-pending"]').length).toBe(2)
    tick({ sessionId: 's1', ...codexRemoteStatusLine({ model: 'gpt-5.5', window: 258_400, tokens: { input: 600_000, output: 30_000, total: 630_000 } })! })
    expect(session().allowanceReported).toBe(true)
    shown()
    expect(container.querySelectorAll('[data-testid="rate-limit-pending"]').length).toBe(0)
    expect(container.querySelector('[data-testid="rate-limit-not-reported"]')?.textContent).toBe('Limits:not reported')
  })
})
