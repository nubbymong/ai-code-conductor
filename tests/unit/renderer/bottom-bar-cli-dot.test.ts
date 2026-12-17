// @vitest-environment jsdom
/**
 * The bottom bar's CLI dot never starts red (2.1.3-beta.40, lane CLIC40).
 *
 * The owner, 17 Dec 2026: "the bottom left CLI check can take a while to not
 * show red btw when resuming so i would have some sort of animated scanning
 * rather than starting red". At a start with tabs to bring back the dot went
 * grey, then RED with "Claude CLI not found" for up to 30 s, though Claude
 * Code was installed (its tabs were coming back): the first check answered
 * false on a PATH not yet read from the registry, and the bar took it as
 * final.
 *
 * Three states. Checking: from mount until a settled answer; a thin ring that
 * beats, neutral, never red or amber (the Machines host-check beat reused,
 * `.rr-host-check`). Found: green. Not found: red, and the only state in
 * which the press opens the help. A first "not found" is not settled: the bar
 * asks again after CLI_CONFIRM_MS and shows red only when the second answer
 * says the same. A later poll that flips from found to not found is
 * confirmed the same way before it turns red (the dot stays as it was
 * meanwhile). A check that throws is not an answer: Checking before any, the
 * last answer after.
 *
 * Uses React.createElement (not JSX) so the file stays a *.test.ts.
 *
 * Mutants, each shown red: the first false shown as red; the confirm timer
 * left after unmount; the ring's beat taken out of the app's own class.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import fs from 'fs'
import path from 'path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).__APP_VERSION__ = '9.9.9-test'
;(globalThis as any).__BUILD_TIME__ = '2026-05-25T00:00:00.000Z'

const SETTINGS = { updateChannel: 'beta' as const, theme: 'dark' as const, claudeEnabled: undefined as boolean | undefined }
vi.mock('../../../src/renderer/stores/settingsStore', () => {
  const STATE = { settings: SETTINGS }
  const useSettingsStore: any = (selector: (s: typeof STATE) => unknown) => selector(STATE)
  useSettingsStore.getState = () => STATE
  return { useSettingsStore }
})

/** What each ask of cli:check does, in order; the last entry repeats. */
type Reply = boolean | 'throw' | 'never'
let replies: Reply[] = []
const cliCheck = vi.fn((): Promise<boolean> => {
  const r = replies.length > 1 ? replies.shift()! : replies[0]
  if (r === 'throw') return Promise.reject(new Error('ipc went away'))
  if (r === 'never') return new Promise<boolean>(() => { /* main has not answered */ })
  return Promise.resolve(r)
})
const installRecipes = vi.fn(async () => null)
;(globalThis as any).window.electronAPI = {
  cli: { check: cliCheck },
  providerAccounts: { installRecipes, discover: vi.fn(async () => ({ ok: true, installation: {} })) },
  update: { check: () => Promise.resolve({ state: 'none' }), getVersion: () => Promise.resolve(null), onAvailable: () => () => {}, installAndRestart: vi.fn() },
}

const { default: BottomBar } = await import('../../../src/renderer/components/BottomBar')

/** The bar's own wait before a first "not found" is asked again. */
const CONFIRM_MS = 2000
const POLL_MS = 30_000

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.useFakeTimers()
  cliCheck.mockClear()
  installRecipes.mockClear()
  SETTINGS.claudeEnabled = undefined
  replies = [true]
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  try { act(() => { root.unmount() }) } catch { /* already unmounted */ }
  container.remove()
  vi.useRealTimers()
})

async function render(): Promise<void> {
  await act(async () => {
    root.render(React.createElement(BottomBar, { currentView: 'sessions', onViewChange: vi.fn() }))
    await vi.advanceTimersByTimeAsync(0)
  })
}
async function advance(ms: number): Promise<void> {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms) })
}
const button = (): HTMLButtonElement | null => container.querySelector('[data-testid="bottom-bar-cli"]')
const dot = (): HTMLElement => container.querySelector('[data-testid="bottom-bar-cli-dot"]') as HTMLElement
const stateOf = (): string | null => button()?.getAttribute('data-cli-state') ?? null
const helpOpen = (): boolean => document.querySelector('[data-testid="bottombar-cli-help"]') !== null

/** Every state the dot is in, in order, from now on (a red that appears for
 *  one commit is seen). */
function watchStates(): { seen: string[]; stop: () => void } {
  const seen: string[] = []
  const note = (): void => {
    const s = stateOf()
    if (s !== null && seen[seen.length - 1] !== s) seen.push(s)
  }
  note()
  const obs = new MutationObserver(note)
  obs.observe(container, { attributes: true, attributeFilter: ['data-cli-state'], subtree: true, childList: true })
  return { seen, stop: () => obs.disconnect() }
}

describe('the CLI dot never starts red', () => {
  it('mount shows Checking, and no red, for as long as no answer comes', async () => {
    replies = ['never']
    const w = watchStates()
    await render()
    expect(stateOf()).toBe('checking')
    await advance(POLL_MS * 2 + 1) // two polls on, and still nothing from main
    expect(stateOf()).toBe('checking')
    expect(w.seen).not.toContain('missing')
    expect(button()!.getAttribute('title')).toBe('Checking CLI')
    expect(button()!.getAttribute('aria-label')).toBe('Checking CLI')
    w.stop()
  })

  it('Checking is a thin neutral ring on the app\'s own beat; found and not found are the solid dots as before', async () => {
    replies = ['never']
    await render()
    const ring = dot()
    expect(ring.classList.contains('rr-host-check'), 'the host-check beat, reused').toBe(true)
    expect(ring.classList.contains('cli-dot-checking')).toBe(true)
    expect(ring.getAttribute('style') ?? '', 'no colour set inline: the ring\'s own class draws it, never red or amber').not.toMatch(/danger|warning|red|amber/)
    expect(ring.getAttribute('style') ?? '', 'and no animation set inline (the window rules cannot stop that)').not.toMatch(/animation/)
    expect(ring.className).toContain('w-1.5')
    expect(ring.className).toContain('h-1.5')
    replies = [true]
    await advance(POLL_MS)
    expect(stateOf()).toBe('found')
    expect(dot().classList.contains('rr-host-check')).toBe(false)
    expect(dot().classList.contains('cli-dot-checking')).toBe(false)
    expect(dot().getAttribute('style')).toContain('--status-success')
    expect(button()!.getAttribute('aria-label')).toBeNull()
  })

  it('a first false then a true within the confirm shows green and never red', async () => {
    replies = [false, true]
    const w = watchStates()
    await render()
    expect(stateOf(), 'the first false is not settled').toBe('checking')
    expect(cliCheck).toHaveBeenCalledTimes(1)
    await advance(CONFIRM_MS - 1)
    expect(stateOf()).toBe('checking')
    expect(cliCheck).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(cliCheck, 'asked again after the confirm').toHaveBeenCalledTimes(2)
    expect(stateOf()).toBe('found')
    expect(button()!.getAttribute('title')).toBe('Claude CLI available')
    expect(w.seen).toEqual(['checking', 'found'])
    w.stop()
  })

  it('false twice shows red, and the press opens the help', async () => {
    replies = [false]
    await render()
    expect(stateOf()).toBe('checking')
    await advance(CONFIRM_MS)
    expect(stateOf()).toBe('missing')
    expect(button()!.getAttribute('title')).toBe('Claude CLI not found -- click for help')
    expect(dot().getAttribute('style')).toContain('--status-danger')
    expect(dot().classList.contains('rr-host-check')).toBe(false)
    expect(helpOpen()).toBe(false)
    await act(async () => { button()!.click(); await vi.advanceTimersByTimeAsync(0) })
    expect(helpOpen()).toBe(true)
  })

  it('a press while Checking opens nothing (nor with a first false waiting to be confirmed)', async () => {
    replies = ['never']
    await render()
    await act(async () => { button()!.click(); await vi.advanceTimersByTimeAsync(0) })
    expect(helpOpen()).toBe(false)
    // And with the first false in, not yet settled.
    act(() => { root.unmount() })
    root = createRoot(container)
    replies = [false]
    await render()
    expect(stateOf()).toBe('checking')
    await act(async () => { button()!.click(); await vi.advanceTimersByTimeAsync(0) })
    expect(helpOpen()).toBe(false)
  })

  it('found, then one false, then true never shows red, and the dot stays green while it is confirmed', async () => {
    replies = [true, false, true]
    const w = watchStates()
    await render()
    expect(stateOf()).toBe('found')
    await advance(POLL_MS)
    expect(stateOf(), 'one false is not enough to turn a found dot red').toBe('found')
    expect(button()!.getAttribute('title')).toBe('Claude CLI available')
    await advance(CONFIRM_MS)
    expect(stateOf()).toBe('found')
    expect(w.seen).toEqual(['checking', 'found'])
    expect(cliCheck).toHaveBeenCalledTimes(3)
    w.stop()
  })

  it('found, then false twice, turns red once the second says the same', async () => {
    replies = [true, false, false]
    await render()
    expect(stateOf()).toBe('found')
    await advance(POLL_MS)
    expect(stateOf()).toBe('found')
    await advance(CONFIRM_MS - 1)
    expect(stateOf()).toBe('found')
    await advance(1)
    expect(stateOf()).toBe('missing')
  })

  it('red stays red on a false poll with no new confirm, and a true poll turns it green at once', async () => {
    replies = [false, false, false, true]
    await render()
    await advance(CONFIRM_MS)
    expect(stateOf()).toBe('missing')
    await advance(POLL_MS - CONFIRM_MS)
    expect(stateOf()).toBe('missing')
    expect(cliCheck, 'a false poll over a red dot asks nothing more').toHaveBeenCalledTimes(3)
    await advance(POLL_MS)
    expect(stateOf()).toBe('found')
  })

  it('a check that throws is not an answer: Checking before any, then the next poll answers', async () => {
    replies = ['throw', true]
    const w = watchStates()
    await render()
    expect(stateOf()).toBe('checking')
    await advance(POLL_MS)
    expect(stateOf()).toBe('found')
    expect(w.seen).toEqual(['checking', 'found'])
    w.stop()
  })

  it('a check that throws after an answer leaves the last answer; one that throws while a first false is confirmed leaves Checking', async () => {
    replies = [true, 'throw', 'throw']
    await render()
    await advance(POLL_MS)
    expect(stateOf(), 'the last answer stands').toBe('found')
    await advance(POLL_MS)
    expect(stateOf()).toBe('found')
    act(() => { root.unmount() })
    root = createRoot(container)
    replies = [false, 'throw', true]
    await render()
    await advance(CONFIRM_MS)
    expect(stateOf(), 'the confirm threw: no answer, no red').toBe('checking')
    await advance(POLL_MS)
    expect(stateOf()).toBe('found')
  })

  it('Claude Code switched off shows nothing and asks nothing; switched on again it starts at Checking, not at the last answer', async () => {
    SETTINGS.claudeEnabled = false
    replies = [false]
    await render()
    expect(button()).toBeNull()
    expect(cliCheck).not.toHaveBeenCalled()
    SETTINGS.claudeEnabled = undefined
    await render()
    expect(stateOf()).toBe('checking')
    await advance(CONFIRM_MS)
    expect(stateOf()).toBe('missing')
    // Off and on again: the red of before is not shown while the new check is out.
    SETTINGS.claudeEnabled = false
    await render()
    expect(button()).toBeNull()
    SETTINGS.claudeEnabled = undefined
    replies = ['never']
    await render()
    expect(stateOf()).toBe('checking')
  })

  it('unmount leaves no timer: a confirm waiting is cleared, and nothing is asked after', async () => {
    replies = [false]
    await render()
    expect(cliCheck).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount(), 'the confirm timer is waiting').toBeGreaterThan(0)
    act(() => { root.unmount() })
    expect(vi.getTimerCount(), 'no timer of the bar is left').toBe(0)
    await advance(POLL_MS * 3)
    expect(cliCheck).toHaveBeenCalledTimes(1)
  })

  it('an answer that comes after unmount changes nothing and throws nothing', async () => {
    let answer!: (v: boolean) => void
    cliCheck.mockImplementationOnce(() => new Promise<boolean>((resolve) => { answer = resolve }))
    await render()
    act(() => { root.unmount() })
    const errors: unknown[] = []
    const spy = vi.spyOn(console, 'error').mockImplementation((...a) => { errors.push(a) })
    answer(false)
    await advance(CONFIRM_MS * 2)
    spy.mockRestore()
    expect(errors).toEqual([])
    expect(cliCheck).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})

// The ring's look rides on the app's own parts, so the window rules reach it:
// the host-check beat is on the allow-list of loops (windowMotion.ts), it is
// still under reduced motion, it rests while the window has no focus, and
// every animation pauses while the window is hidden.
describe('the ring\'s motion: reduced motion and a hidden window', () => {
  const css = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const ruleBodies = (selector: string): string[] => {
    const out: string[] = []
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' ')).includes(selector)) out.push(m[2])
    }
    return out
  }

  it('the ring is drawn by a rule with no animation of its own: a thin border, a clear fill, a neutral colour', () => {
    const bodies = ruleBodies('.cli-dot-checking')
    expect(bodies).toHaveLength(1)
    expect(bodies[0]).not.toMatch(/animation/)
    expect(bodies[0]).toMatch(/background:\s*transparent/)
    expect(bodies[0]).toMatch(/border:\s*1px solid var\(--text-muted\)/)
    expect(bodies[0]).not.toMatch(/danger|warning|red|amber/)
  })

  it('reduced motion: the beat is off, so the ring is still', () => {
    const reduced = css.match(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.rr-host-check\s*\{\s*animation:\s*none;\s*\}\s*\}/)
    expect(reduced, 'the reduced-motion rule for .rr-host-check').not.toBeNull()
    expect(ruleBodies('.rr-host-check').join('\n')).toMatch(/animation:\s*rr-host-check-beat/)
  })

  it('a hidden window: every animation pauses, and the ring\'s beat is one of them (no exception for it)', () => {
    const hidden = ruleBodies("html[data-window-motion='hidden'] :not(#window-motion-none)")
    expect(hidden.join('\n')).toMatch(/animation-play-state:\s*paused/)
    // The page-wide pause names no class, so nothing exempts the ring.
    expect(css).not.toMatch(/data-window-motion='hidden'\][^{]*\.cli-dot-checking/)
    // Without focus the beat rests (a still ring).
    expect(ruleBodies("html[data-window-motion='unfocused'] .rr-host-check").join('\n')).toMatch(/animation:\s*none/)
  })
})
