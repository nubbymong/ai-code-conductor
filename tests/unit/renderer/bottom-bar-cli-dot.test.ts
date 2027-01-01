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
 * Three states. Checking: from mount until a settled answer; a solid neutral
 * dot that beats, never red or amber (the Machines host-check dot and beat
 * reused, `.rr-host-check`; the app draws "not known yet" as a solid grey dot
 * and "off" as a ring, so Checking is never a ring). Found: green. Not found: red, and the only state in
 * which the press opens the help. A first "not found" is not settled: the bar
 * asks again after CLI_CONFIRM_MS and shows red only when the second answer
 * says the same. A later poll that flips from found to not found is
 * confirmed the same way before it turns red (the dot stays as it was
 * meanwhile). A check that throws is not an answer: Checking before any, the
 * last answer after.
 *
 * Uses React.createElement (not JSX) so the file stays a *.test.ts.
 *
 * Fix round 1 after the independent review: an answer is used only when no
 * ask sent after it has answered already (a confirm still out when a newer
 * poll settles is dropped, in either order); a check that throws in the help's
 * Check again is no answer; the accessible name carries the state in all three;
 * the button says it is busy while Checking and disabled unless red; a settled
 * not-found is said once in a polite status; after two polls with no answer
 * the beat rests (a still grey dot, still Checking).
 *
 * Fix round 2 after the recheck: a confirm's false that came after a true
 * (shown by a later poll or by Check again while the confirm was out or
 * waiting) is not the second of two falses in a row; it is a new first false,
 * the dot stays as it is and the bar waits again.
 * A Check again that a newer poll overtook is dropped whole: its late answer
 * neither shows on the dot nor opens or closes the help (recheck()).
 *
 * Mutants, each shown red: the first false shown as red; the confirm timer
 * left after unmount; the beat taken out of the app's own class; a late
 * confirm applied over a newer answer.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import fs from 'fs'
import path from 'path'
import '../../helpers/window-providers'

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
type Reply = boolean | null | 'throw' | 'never' | 'defer'
let replies: Reply[] = []
/** The asks answered 'defer', in order: each one answers when the test says. */
let deferred: Array<(v: boolean) => void> = []
const cliCheck = vi.fn((): Promise<boolean | null> => {
  const r = replies.length > 1 ? replies.shift()! : replies[0]
  if (r === 'throw') return Promise.reject(new Error('ipc went away'))
  if (r === 'never') return new Promise<boolean | null>(() => { /* main has not answered */ })
  if (r === 'defer') return new Promise<boolean | null>((resolve) => { deferred.push(resolve) })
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
  deferred = []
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

  it('Checking is a solid neutral dot on the app\'s own beat, never a ring (a ring is the app\'s "off"); found and not found are the solid dots as before', async () => {
    replies = ['never']
    await render()
    const d = dot()
    expect(d.classList.contains('rr-host-check'), 'the host-check beat, reused').toBe(true)
    expect(d.getAttribute('style') ?? '', 'a solid fill, the neutral muted colour (as the Machines host-check dot)').toContain('background: var(--text-muted)')
    expect(d.getAttribute('style') ?? '', 'never red, amber or green, no clear fill, no border, and no animation set inline (the window rules cannot stop that)').not.toMatch(/danger|warning|success|red|amber|transparent|border|animation/)
    expect(d.className, 'no ring: no border or ring class').not.toMatch(/border|ring/)
    expect(d.className).toContain('w-1.5')
    expect(d.className).toContain('h-1.5')
    expect(d.className).toContain('rounded-full')
    replies = [true]
    await advance(POLL_MS)
    expect(stateOf()).toBe('found')
    expect(dot().classList.contains('rr-host-check')).toBe(false)
    expect(dot().getAttribute('style')).toContain('--status-success')
    expect(button()!.getAttribute('aria-label')).toBe('Claude CLI available')
  })

  it('the accessible name says the state in all three, and the button says it is busy while Checking and not actionable unless it is red (still focusable)', async () => {
    replies = ['never']
    await render()
    expect(button()!.getAttribute('aria-label')).toBe('Checking CLI')
    expect(button()!.getAttribute('aria-busy')).toBe('true')
    expect(button()!.getAttribute('aria-disabled')).toBe('true')
    expect(button()!.disabled, 'focusable: the tooltip and the name still reach a keyboard').toBe(false)
    replies = [true]
    await advance(POLL_MS)
    expect(stateOf()).toBe('found')
    expect(button()!.getAttribute('aria-label')).toBe('Claude CLI available')
    expect(button()!.getAttribute('aria-busy')).toBeNull()
    expect(button()!.getAttribute('aria-disabled')).toBe('true')
    act(() => { root.unmount() })
    root = createRoot(container)
    replies = [false]
    await render()
    await advance(CONFIRM_MS)
    expect(stateOf()).toBe('missing')
    expect(button()!.getAttribute('aria-label')).toBe('Claude CLI not found')
    expect(button()!.getAttribute('aria-busy')).toBeNull()
    expect(button()!.getAttribute('aria-disabled'), 'red is the one state a press does something').toBe('false')
  })

  it('a settled not-found is said once in a polite status beside the button; Checking, an unsettled first false and found say nothing there', async () => {
    replies = [false, false, true]
    await render()
    const status = (): HTMLElement => container.querySelector('[data-testid="bottom-bar-cli-status"]') as HTMLElement
    expect(status(), 'present from mount, so a change in it is announced').not.toBeNull()
    expect(status().getAttribute('role')).toBe('status')
    expect(status().classList.contains('sr-only'), 'nothing is written on the bar').toBe(true)
    expect(status().textContent, 'Checking, a first false not yet settled').toBe('')
    await advance(CONFIRM_MS)
    expect(stateOf()).toBe('missing')
    expect(status().textContent).toBe('Claude CLI not found')
    await advance(POLL_MS)
    expect(stateOf()).toBe('found')
    expect(status().textContent).toBe('')
  })

  it('after two polls with no answer the beat rests (a still grey dot, still Checking); an answer then ends Checking', async () => {
    replies = ['never']
    await render()
    const beats = (): boolean => dot().classList.contains('rr-host-check')
    expect(beats()).toBe(true)
    await advance(POLL_MS)
    expect(beats(), 'one poll with no answer: still beating').toBe(true)
    await advance(POLL_MS)
    expect(beats(), 'two polls with no answer: the beat rests').toBe(false)
    expect(stateOf()).toBe('checking')
    expect(button()!.getAttribute('title')).toBe('Checking CLI')
    expect(dot().getAttribute('style')).toContain('background: var(--text-muted)')
    replies = [true]
    await advance(POLL_MS)
    expect(stateOf()).toBe('found')
    expect(beats()).toBe(false)
  })

  it('the same for a check that keeps throwing: the beat rests after two polls, and the dot is never red', async () => {
    replies = ['throw']
    const w = watchStates()
    await render()
    expect(dot().classList.contains('rr-host-check')).toBe(true)
    await advance(POLL_MS * 2)
    expect(dot().classList.contains('rr-host-check')).toBe(false)
    expect(w.seen).toEqual(['checking'])
    w.stop()
  })

  // 2.1.3-beta.40: main answers null when it could not tell (the PowerShell profile question got no answer, or a login shell gave
  // none): that is not a false. The dot keeps what it shows and the next poll asks again. Mutant: null read as false (=== true).
  it('a null answer twice at the start is no answer: still Checking, never red, and the next poll asks again', async () => {
    replies = [null]
    const w = watchStates()
    await render()
    expect(stateOf()).toBe('checking')
    await advance(CONFIRM_MS)
    expect(stateOf(), 'null is not a first false: nothing waits to be confirmed').toBe('checking')
    expect(cliCheck, 'no confirm was asked for a null').toHaveBeenCalledTimes(1)
    await advance(POLL_MS)
    expect(cliCheck, 'the next poll asks again').toHaveBeenCalledTimes(2)
    expect(stateOf()).toBe('checking')
    expect(w.seen).toEqual(['checking'])
    replies = [true]
    await advance(POLL_MS)
    expect(stateOf()).toBe('found')
    w.stop()
  })

  it('a first false then a null is not two falses: the dot stays Checking, and a found over a found dot is not undone by a null', async () => {
    replies = [false, null, true, null]
    const w = watchStates()
    await render()
    expect(stateOf()).toBe('checking')
    await advance(CONFIRM_MS)
    expect(stateOf(), 'the confirm heard null, not a second false').toBe('checking')
    await advance(POLL_MS)
    expect(stateOf()).toBe('found')
    await advance(POLL_MS)
    expect(stateOf(), 'a null over a found dot leaves it as it is').toBe('found')
    expect(w.seen).toEqual(['checking', 'found'])
    w.stop()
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

  it('a confirm still out when a newer poll settles true is dropped: its late false never turns the dot red (first false, then found)', async () => {
    // Ask 1 false (a first), ask 2 (the confirm) is sent at 2 s and does not
    // answer, ask 3 (the poll at 30 s) answers true; ask 2 answers false late.
    replies = [false, 'defer', true]
    const w = watchStates()
    await render()
    await advance(CONFIRM_MS)
    expect(deferred, 'the confirm is out').toHaveLength(1)
    await advance(POLL_MS - CONFIRM_MS)
    expect(stateOf()).toBe('found')
    deferred[0](false)
    await advance(0)
    expect(stateOf(), 'the older ask\'s false does not overwrite the newer true').toBe('found')
    expect(w.seen).toEqual(['checking', 'found'])
    await advance(POLL_MS - 1)
    expect(stateOf()).toBe('found')
    w.stop()
  })

  it('the same order from a found dot: a confirm of one poll still out when the next poll says true is dropped, and the dot stays green', async () => {
    replies = [true, false, 'defer', true]
    const w = watchStates()
    await render()
    expect(stateOf()).toBe('found')
    await advance(POLL_MS) // ask 2: false, a first; the dot stays green
    expect(stateOf()).toBe('found')
    await advance(CONFIRM_MS) // ask 3: the confirm, out and unanswered
    expect(deferred).toHaveLength(1)
    await advance(POLL_MS - CONFIRM_MS) // ask 4: the next poll says true
    deferred[0](false)
    await advance(0)
    expect(stateOf()).toBe('found')
    expect(w.seen).toEqual(['checking', 'found'])
    w.stop()
  })

  it('a confirm that answers in its turn still counts: false, false in order, with a poll out behind it, turns red once and a later true turns it green', async () => {
    replies = [false, 'defer', 'defer']
    await render()
    await advance(CONFIRM_MS) // ask 2, the confirm, out
    await advance(POLL_MS - CONFIRM_MS) // ask 3, the poll, out as well
    expect(deferred).toHaveLength(2)
    deferred[0](false) // the older (the confirm) answers first: it is the newest heard so far
    await advance(0)
    expect(stateOf()).toBe('missing')
    deferred[1](true) // the newer one answers after it: it is used
    await advance(0)
    expect(stateOf()).toBe('found')
  })

  it('order C: a confirm sent after a poll that then answers true, answering false, is one false after a true: the dot stays green and a new confirm follows', async () => {
    // Ask 1 (sent at 0 s) answers false at 29 s: a first false, the confirm is
    // due at 31 s. Ask 2 (the poll at 30 s) is still out when the confirm goes
    // (ask 3, at 31 s). Ask 2 answers true at 32 s: green. Ask 3 answers false
    // at 33.5 s. That false came after a true: it is not the second false of
    // two in a row, so it is a new first false (the dot stays as it is and the
    // bar asks once more). Ask 4 says false again: now two in a row, red.
    replies = ['defer', 'defer', 'defer', false]
    const w = watchStates()
    await render()
    await advance(29_000)
    deferred[0](false)
    await advance(0)
    await advance(1000) // 30 s: ask 2, the poll, goes out
    await advance(1000) // 31 s: ask 3, the confirm, goes out
    expect(deferred, 'the poll and the confirm are both out').toHaveLength(3)
    deferred[1](true)
    await advance(1000) // 32 s
    expect(stateOf()).toBe('found')
    await advance(1500) // 33.5 s
    deferred[2](false)
    await advance(0)
    expect(stateOf(), 'one false after a true is not two in a row').toBe('found')
    expect(w.seen).toEqual(['checking', 'found'])
    expect(cliCheck, 'a new confirm is waiting, not asked yet').toHaveBeenCalledTimes(3)
    await advance(CONFIRM_MS)
    expect(cliCheck, 'the new confirm was asked').toHaveBeenCalledTimes(4)
    expect(stateOf(), 'two falses in a row after the last true: red').toBe('missing')
    w.stop()
  })

  it('order G: a Check again that answers true while a first false waits to be confirmed: the confirm\'s false does not turn the dot red', async () => {
    // Asks in order: 1 false and 2 false (red), 3 true (the poll at 30 s,
    // found, the help stays open), 4 false (the poll at 60 s: a first false,
    // the dot stays green, the confirm due at 62 s), 5 true (Check again, at
    // 61 s), 6 false (the confirm, at 62 s). The confirm timer is not cancelled
    // by Check again; its false came after a true.
    replies = [false, false, true, false, true, false]
    await render()
    await advance(CONFIRM_MS)
    expect(stateOf()).toBe('missing')
    await act(async () => { button()!.click(); await vi.advanceTimersByTimeAsync(0) })
    expect(helpOpen()).toBe(true)
    await advance(POLL_MS - CONFIRM_MS) // 30 s: found, the help stays open
    expect(stateOf()).toBe('found')
    await advance(POLL_MS) // 60 s: a first false; the dot stays green
    expect(stateOf()).toBe('found')
    expect(cliCheck).toHaveBeenCalledTimes(4)
    await advance(1000) // 61 s
    const w = watchStates()
    const recheck = document.querySelector('[data-testid="bottombar-cli-recheck"]') as HTMLButtonElement
    await act(async () => { recheck.click(); await vi.advanceTimersByTimeAsync(0) })
    expect(cliCheck, 'Check again asked').toHaveBeenCalledTimes(5)
    expect(stateOf()).toBe('found')
    await advance(1000) // 62 s: the confirm asks and hears false
    expect(cliCheck, 'the confirm asked').toHaveBeenCalledTimes(6)
    expect(stateOf(), 'the confirm\'s false came after Check again\'s true').toBe('found')
    expect(w.seen).toEqual(['found'])
    w.stop()
  })

  it('a Check again that a newer poll overtook is dropped whole: its late not-found neither opens the line in the help nor changes the dot', async () => {
    // Ask 1 false, ask 2 false (red); the help opens; Check again is ask 3 and
    // is slow; the poll at 30 s (ask 4) says true; ask 3 then says false.
    replies = [false, false, 'defer', true]
    await render()
    await advance(CONFIRM_MS)
    expect(stateOf()).toBe('missing')
    await act(async () => { button()!.click(); await vi.advanceTimersByTimeAsync(0) })
    expect(helpOpen()).toBe(true)
    const recheck = (): HTMLButtonElement => document.querySelector('[data-testid="bottombar-cli-recheck"]') as HTMLButtonElement
    await act(async () => { recheck().click(); await vi.advanceTimersByTimeAsync(0) })
    expect(deferred, 'Check again is out').toHaveLength(1)
    await advance(POLL_MS - CONFIRM_MS) // 30 s: the poll says true
    expect(stateOf()).toBe('found')
    const w = watchStates()
    deferred[0](false)
    await advance(0)
    expect(stateOf(), 'the older ask\'s false does not overwrite the newer true').toBe('found')
    expect(w.seen).toEqual(['found'])
    expect(document.querySelector('[data-testid="bottombar-cli-after-install"]'), 'and the help does not say it was still missing').toBeNull()
    expect(helpOpen(), 'the help is as it was').toBe(true)
    expect(recheck().textContent, 'the press ends: the button is Check again once more').toBe('Check again')
    w.stop()
  })

  it('the help\'s Check again that throws is no answer: the dot keeps its last answer', async () => {
    replies = [false]
    await render()
    await advance(CONFIRM_MS)
    expect(stateOf()).toBe('missing')
    await act(async () => { button()!.click(); await vi.advanceTimersByTimeAsync(0) })
    expect(helpOpen()).toBe(true)
    // A poll finds it while the help is open: green. Then Check again throws.
    replies = [true]
    await advance(POLL_MS)
    expect(stateOf()).toBe('found')
    replies = ['throw']
    const w = watchStates()
    const recheck = document.querySelector('[data-testid="bottombar-cli-recheck"]') as HTMLButtonElement
    await act(async () => { recheck.click(); await vi.advanceTimersByTimeAsync(0) })
    expect(stateOf(), 'a throw is not a not-found').toBe('found')
    expect(w.seen).toEqual(['found'])
    expect(document.querySelector('[data-testid="bottombar-cli-after-install"]'), 'and the help does not say it was still missing').toBeNull()
    expect(recheck.textContent, 'the press ends: the button is Check again once more').toBe('Check again')
    w.stop()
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

// The dot's look rides on the app's own parts, so the window rules reach it:
// the host-check beat is on the allow-list of loops (windowMotion.ts), it is
// still under reduced motion, it rests while the window has no focus, and
// every animation pauses while the window is hidden.
describe('the Checking dot\'s motion: reduced motion and a hidden window', () => {
  const css = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const ruleBodies = (selector: string): string[] => {
    const out: string[] = []
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' ')).includes(selector)) out.push(m[2])
    }
    return out
  }

  it('no rule draws a ring for the dot: it is the Machines host-check dot (a solid fill on the app\'s own beat), and the app\'s ring means off', () => {
    expect(ruleBodies('.cli-dot-checking'), 'no .cli-dot-checking rule').toEqual([])
    expect(css).not.toContain('cli-dot-checking')
  })

  it('reduced motion: the beat is off, so the dot is still', () => {
    const reduced = css.match(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.rr-host-check\s*\{\s*animation:\s*none;\s*\}\s*\}/)
    expect(reduced, 'the reduced-motion rule for .rr-host-check').not.toBeNull()
    expect(ruleBodies('.rr-host-check').join('\n')).toMatch(/animation:\s*rr-host-check-beat/)
  })

  it('a hidden window: every animation pauses, and the dot\'s beat is one of them (no exception for it)', () => {
    const hidden = ruleBodies("html[data-window-motion='hidden'] :not(#window-motion-none)")
    expect(hidden.join('\n')).toMatch(/animation-play-state:\s*paused/)
    // The page-wide pause names no class, so nothing exempts the dot.
    expect(css).not.toMatch(/data-window-motion='hidden'\][^{]*\.rr-host-check/)
    // Without focus the beat rests (a still dot).
    expect(ruleBodies("html[data-window-motion='unfocused'] .rr-host-check").join('\n')).toMatch(/animation:\s*none/)
  })
})
