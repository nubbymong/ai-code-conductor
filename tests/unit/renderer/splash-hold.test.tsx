// @vitest-environment jsdom
/**
 * A window told of a splash draws nothing that waits for the user until the splash is gone (2.1.3-beta.42, WAIT42 PR 6, #825).
 *
 * Main puts splash=1 in the app window's load address when a splash window exists as the page loads, and says the step
 * splash-gone when the splash's window is destroyed (and again at the end of every page load with none up). Until that word the
 * window draws its ground and its buttons, the app, or the Restoring cover: no waiting block of AppLoadingScreen, no set-up screen, no page,
 * no prompt, no Resume window. Each comes at the word and takes the focus then, so a blind Enter answers no question that cannot be seen.
 * A start with no splash has no such word in its address: its cover shows at once and nothing waits.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React, { act } from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { startKit, type Kit } from './waiting-places-kit'
import { toldOfSplash, useSplashUp, splashStillUp, focusUnlessSplash, shownGate, launchDialogsHeld, SPLASH_HOLD_MAX_MS } from '../../../src/renderer/lib/splash-hold'
import { AppReady } from '../../../src/renderer/components/AppReady'
import { AppLoadingScreen } from '../../../src/renderer/components/AppLoadingScreen'
import { SPLASH_MAX_MS } from '../../../src/main/splash-plan'

/**
 * The clock before this file's imports ran: vi.hoisted runs ahead of every import, so splash-hold's own `loadedAt` (set when its module is
 * first evaluated, by one of the imports below) cannot be earlier than this reading. Nothing is faked yet: the fake clock a test starts later
 * begins at the real time, on the same line of milliseconds.
 */
const beforeTheImports = vi.hoisted(() => Date.now())
/** The same clock once every import has run: splash-hold's `loadedAt` cannot be later than this. */
const afterTheImports = Date.now()

let kit: Kit
let gone: boolean
let onGone: Set<() => void>
const appReady = vi.fn()

function putSplashApi(): void {
  gone = false
  onGone = new Set()
  appReady.mockClear()
  ;(window as unknown as { electronAPI: unknown }).electronAPI = {
    appReady,
    splash: {
      gone: () => gone,
      onGone: (cb: () => void) => { if (gone) cb(); else onGone.add(cb); return () => { onGone.delete(cb) } },
    },
    window: { minimize: () => undefined, maximize: () => undefined, close: () => undefined, isMaximized: () => Promise.resolve(false), onMaximizedChanged: () => () => undefined },
  }
  ;(window as unknown as { electronPlatform?: string }).electronPlatform = 'win32'
}
/** Main says splash-gone: the preload tells every subscriber. */
const splashGone = async (): Promise<void> => {
  gone = true
  await act(async () => { for (const cb of [...onGone]) cb() })
}
const told = (yes: boolean): void => { window.history.replaceState(null, '', yes ? '/?splash=1' : '/') }

/**
 * The fake clock's reading of when this page's script began (the module's own `loadedAt`, set at import, before the fake clock started): found by
 * bisecting where the guard lets go, which is exactly 20 s after it. The clock is put back where it was.
 *
 * The answer is anchored to the real load: it must lie between the two readings taken around this file's imports. A bisection that only trusts the
 * guard would move with it (a guard that let go after 10 s would put `loaded` 10 s early and every case built on it would still agree with itself).
 */
function loadedAtOnTheFakeClock(): number {
  const start = Date.now()
  let lo = start - 3 * SPLASH_HOLD_MAX_MS // the guard is up here: the page had not loaded yet
  let hi = start + SPLASH_HOLD_MAX_MS // and it has let go here
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2)
    vi.setSystemTime(mid)
    if (splashStillUp()) lo = mid
    else hi = mid
  }
  vi.setSystemTime(start)
  const loaded = hi - SPLASH_HOLD_MAX_MS
  expect(loaded, 'the guard lets go 20 s after the page loaded: not before the imports ran').toBeGreaterThanOrEqual(beforeTheImports)
  expect(loaded, 'the guard lets go 20 s after the page loaded: not after the imports were done').toBeLessThanOrEqual(afterTheImports)
  return loaded
}

beforeEach(() => { kit = startKit(); putSplashApi(); told(true) })
afterEach(() => { kit.end(); told(false) })

describe('how the window knows of the splash: its load address', () => {
  it.each([
    ['?splash=1', true],
    ['?a=1&splash=1', true],
    ['?splash=1&a=1', true],
    ['', false],
    ['?splash=0', false],
    ['?splash=', false],
    ['?splash', false],
    ['?splash=11', false],
    ['?Splash=1', false],
    ['?nosplash=1', false],
    ['#splash=1', false],
  ])('%j is told of a splash: %s', (search, yes) => {
    expect(toldOfSplash(search)).toBe(yes)
  })
})

function Probe() { return React.createElement('span', { 'data-testid': 'probe' }, String(useSplashUp())) }
const probe = (): string => kit.q('[data-testid="probe"]')!.textContent ?? ''

describe('useSplashUp', () => {
  it('is up from the first render while told and not gone, and down at the word', async () => {
    await kit.draw(React.createElement(Probe))
    expect(probe()).toBe('true')
    await splashGone()
    expect(probe()).toBe('false')
  })

  it('is down at once when the preload already holds the word (a reload, a splash that ended before the page)', async () => {
    gone = true
    await kit.draw(React.createElement(Probe))
    expect(probe()).toBe('false')
  })

  it('is down at once with no splash in the address, and waits for nothing', async () => {
    told(false)
    await kit.draw(React.createElement(Probe))
    expect(probe()).toBe('false')
    expect(onGone.size).toBe(0)
  })

  it('is down with no door to main at all (a page outside the app)', async () => {
    delete (window as unknown as { electronAPI?: unknown }).electronAPI
    await kit.draw(React.createElement(Probe))
    expect(probe()).toBe('false')
  })

  it('is let go after a backstop of its own, so a word that never comes never holds a screen for good', async () => {
    vi.setSystemTime(loadedAtOnTheFakeClock()) // the page's script has just begun: the hook mounts with the whole backstop in front of it
    await kit.draw(React.createElement(Probe))
    await kit.tick(SPLASH_HOLD_MAX_MS - 1)
    expect(probe()).toBe('true')
    await kit.tick(1)
    expect(probe()).toBe('false')
  })

  it('a hook mounted late lets go at the same moment as the guard, 20 s from the page\'s load, not 20 s from its own mount', async () => {
    vi.setSystemTime(loadedAtOnTheFakeClock())
    // Nothing is drawn for 12 s (a front tab whose terminal mounts late), then the hook is.
    await kit.tick(12_000)
    expect(splashStillUp(), 'the guard at 12 s').toBe(true)
    await kit.draw(React.createElement(Probe))
    expect(probe()).toBe('true')
    // 8 s remain of the page's 20: one millisecond before, both are still up; at the 20th second both have let go, together.
    await kit.tick(SPLASH_HOLD_MAX_MS - 12_000 - 1)
    expect(splashStillUp(), 'the guard 1 ms before 20 s').toBe(true)
    expect(probe(), 'the hook 1 ms before 20 s').toBe('true')
    await kit.tick(1)
    expect(splashStillUp(), 'the guard at 20 s').toBe(false)
    expect(probe(), 'the hook that mounted late is let go with it').toBe('false')
  })

  it('a hook mounted after the backstop has already passed is not up at all, and holds no timer', async () => {
    await kit.tick(SPLASH_HOLD_MAX_MS + 1_000)
    await kit.draw(React.createElement(Probe))
    expect(probe()).toBe('false')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('takes its subscription back when it goes, and no timer is left', async () => {
    await kit.draw(React.createElement(Probe))
    expect(onGone.size).toBe(1)
    await kit.draw(React.createElement('span'))
    expect(onGone.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('splashStillUp and focusUnlessSplash: the same answer for code that is not drawn', () => {
  it('is up while told and not gone, and down at the word', () => {
    expect(splashStillUp()).toBe(true)
    gone = true
    expect(splashStillUp()).toBe(false)
  })

  it('is down with no splash in the address, and with no door to main', () => {
    told(false)
    expect(splashStillUp()).toBe(false)
    told(true)
    delete (window as unknown as { electronAPI?: unknown }).electronAPI
    expect(splashStillUp()).toBe(false)
  })

  it('is down when the door answers with anything but false (a stand-in that answers with a promise)', () => {
    ;(window as unknown as { electronAPI: { splash: { gone: () => unknown } } }).electronAPI.splash.gone = () => Promise.resolve(false)
    expect(splashStillUp()).toBe(false)
  })

  it('is let go at the window\'s own backstop, as the hook is', () => {
    const loaded = loadedAtOnTheFakeClock()
    vi.setSystemTime(loaded + SPLASH_HOLD_MAX_MS - 1)
    expect(splashStillUp()).toBe(true)
    vi.setSystemTime(loaded + SPLASH_HOLD_MAX_MS)
    expect(splashStillUp()).toBe(false)
  })

  it('the window\'s backstop stands past main\'s: a splash that main ends by itself is never still held in the window', () => {
    // Every other case reads the constant, so none of them would notice it lowered to 10 s: below main's 15 s, a slow start would draw the held screens under the splash.
    expect(SPLASH_HOLD_MAX_MS).toBeGreaterThan(SPLASH_MAX_MS)
  })

  it('focuses a terminal when no splash is up, and only then', () => {
    const term = { focus: vi.fn() }
    focusUnlessSplash(term)
    expect(term.focus, 'under a splash').not.toHaveBeenCalled()
    gone = true
    focusUnlessSplash(term)
    expect(term.focus, 'at the word').toHaveBeenCalledTimes(1)
    told(false)
    gone = false
    focusUnlessSplash(term)
    expect(term.focus, 'a start with no splash').toHaveBeenCalledTimes(2)
  })

  it('asks nothing of a terminal that is not there', () => {
    expect(() => focusUnlessSplash(null)).not.toThrow()
    expect(() => focusUnlessSplash(undefined)).not.toThrow()
  })
})

describe('the first window, under a splash and after it', () => {
  it('under a splash: the ground and the window\'s own buttons, and no waiting block', async () => {
    await kit.draw(React.createElement(AppLoadingScreen))
    expect(kit.q('[data-testid="app-loading"]')).not.toBeNull()
    expect(kit.q('[data-testid="app-loading-wait"]'), 'the waiting block').toBeNull()
    expect(kit.host.querySelector('.wt'), 'any waiting part').toBeNull()
    expect(kit.host.querySelector('output'), 'any word').toBeNull()
  })

  it('at the word the block comes, at once, on a cover (nothing waits 300 ms for it)', async () => {
    await kit.draw(React.createElement(AppLoadingScreen))
    await splashGone()
    expect(kit.q('[data-testid="app-loading-wait"]')).not.toBeNull()
  })

  it('a start with no splash shows its cover at once and waits for no word', async () => {
    told(false)
    await kit.draw(React.createElement(AppLoadingScreen))
    expect(kit.q('[data-testid="app-loading-wait"]')).not.toBeNull()
  })
})

describe('what is shown of the turn that stands', () => {
  it.each(['logsWipe', 'onboarding', 'training', 'guidedTour', 'guidedConfig', 'githubOnboarding', 'codexReconfirm', 'loggingConsent', 'resume', 'multiSpawnIntro', 'codexReplace', 'helloCodex'] as const)('%s is not drawn under a splash, and is at the word', (gate) => {
    expect(shownGate(gate, true)).toBeNull()
    expect(shownGate(gate, false)).toBe(gate)
  })

  // 2.1.3-beta.42 (#825): the one turn that is drawn under the splash: its cover has no button and takes no focus, and the splash hands over to it.
  it('restoring is drawn under a splash too, and at the word', () => {
    expect(shownGate('restoring', true)).toBe('restoring')
    expect(shownGate('restoring', false)).toBe('restoring')
  })

  it('no turn is no turn, with or without a splash', () => {
    expect(shownGate(null, true)).toBeNull()
    expect(shownGate(null, false)).toBeNull()
  })

  it('the launch dialogs wait behind a splash, as they wait behind a gate (but not behind the resume offer, as before)', () => {
    expect(launchDialogsHeld(null, true)).toBe(true)
    expect(launchDialogsHeld('onboarding', false)).toBe(true)
    expect(launchDialogsHeld('resume', false)).toBe(false)
    expect(launchDialogsHeld(null, false)).toBe(false)
  })
})

describe('AppReady says the word, when it changes, while a splash is up', () => {
  it('says nothing for no word, then each change once, and a word again is not said again', async () => {
    await kit.draw(React.createElement(AppReady, { word: null }))
    expect(appReady).not.toHaveBeenCalled()
    await kit.draw(React.createElement(AppReady, { word: false }))
    expect(appReady.mock.calls).toEqual([[false]])
    await kit.draw(React.createElement(AppReady, { word: false }))
    expect(appReady.mock.calls).toEqual([[false]])
    await kit.draw(React.createElement(AppReady, { word: true }))
    await kit.draw(React.createElement(AppReady, { word: false }))
    expect(appReady.mock.calls).toEqual([[false], [true], [false]])
  })

  it('a word said again by a screen that was drawn again (the same value, a new mount) is not said twice', async () => {
    await kit.draw(React.createElement(AppReady, { word: false }))
    await kit.draw(React.createElement('span'))
    await kit.draw(React.createElement(AppReady, { word: false }))
    expect(appReady.mock.calls).toEqual([[false]])
  })

  it('says nothing once the splash is gone, and nothing with no splash in the address', async () => {
    await kit.draw(React.createElement(AppReady, { word: false }))
    await splashGone()
    await kit.draw(React.createElement(AppReady, { word: true }))
    expect(appReady.mock.calls).toEqual([[false]])
  })

  // 2.1.3-beta.43 (lane WEBS43): the splash hands over while a restore is still under way, and main waits for the restore's end.
  it('says the end of a restore it said was under way, after the splash is gone too, once', async () => {
    await kit.draw(React.createElement(AppReady, { word: true }))
    await splashGone()
    await kit.draw(React.createElement(AppReady, { word: false }))
    expect(appReady.mock.calls).toEqual([[true], [false]])
    await kit.draw(React.createElement(AppReady, { word: true }))
    await kit.draw(React.createElement(AppReady, { word: false }))
    expect(appReady.mock.calls).toEqual([[true], [false]])
  })

  it('draws nothing of its own', async () => {
    await kit.draw(React.createElement(AppReady, { word: false }))
    expect(kit.host.innerHTML).toBe('')
  })
})

describe('the terminal wires it (source)', () => {
  const read = (p: string): string => readFileSync(join(__dirname, '../../../src/renderer', p), 'utf-8').replace(/\r\n/g, '\n')
  const VIEW = read('components/TerminalView.tsx')
  const HOOK = read('hooks/useActiveTabEffect.ts')

  it('every focus a terminal takes on its own goes through the one guard: the attach, the ssh state, the window taking the keyboard (3 guarded sites)', () => {
    expect((VIEW.match(/focusUnlessSplash\(/g) ?? []).length).toBe(3)
    expect(VIEW).toMatch(/focusUnlessSplash\(term\)/)
    expect((VIEW.match(/focusUnlessSplash\(terminalRef\.current\)/g) ?? []).length).toBe(2)
  })

  it('the command chip\'s hand-off follows the user\'s own press and is not held: it focuses directly, and keeps its modal check at focus time', () => {
    const at = VIEW.indexOf('const onFocusRequest')
    expect(at).toBeGreaterThan(0)
    const handler = VIEW.slice(at, VIEW.indexOf("window.addEventListener('ccc:focus-terminal'", at))
    expect(handler).not.toMatch(/focusUnlessSplash/)
    expect(handler).toMatch(/aria-modal="true"/)
    expect(handler).toMatch(/terminalRef\.current\?\.focus\(\)/)
  })

  it('the active tab\'s own focus goes through it, and the word brings the focus it was kept from', () => {
    expect(HOOK).toMatch(/focusUnlessSplash\(term\)/)
    expect(HOOK).toMatch(/const splashUp = useSplashUp\(\)/)
    expect(HOOK).toMatch(/if \(!wasUp \|\| splashUp \|\| !isActive\) return/)
  })

  it('what the user does with the pointer is not held: a click on the terminal still focuses it', () => {
    expect(VIEW).toMatch(/container\.addEventListener\('mouseup', \(\) => \{\s*\n\s*setTimeout\(\(\) => term\?\.focus\(\), 0\)/)
    expect(VIEW).toMatch(/mouseDownKeepsSelection\(e, term\)\) return\s*\n\s*e\.preventDefault\(\)\s*\n\s*e\.stopPropagation\(\)\s*\n\s*term\.focus\(\)/)
  })
})

describe('App wires it (source)', () => {
  const APP = readFileSync(join(__dirname, '../../../src/renderer/App.tsx'), 'utf-8').replace(/\r\n/g, '\n')
  const nth = (re: RegExp): number => (APP.match(re) ?? []).length

  it('reads the splash once at the top, with the rest of the hooks', () => {
    expect(nth(/const splashUp = useSplashUp\(\)/g)).toBe(1)
    expect(APP.indexOf('const splashUp = useSplashUp()')).toBeLessThan(APP.indexOf('if (setupComplete === null'))
  })

  it('draws no set-up screen under a splash: both early returns hold it', () => {
    expect(APP).toMatch(/if \(!setupComplete\) \{\s*\n\s*if \(splashUp\) return <>\s*<AppLoadingScreen \/>\s*<AppReady word=\{false\} \/>\s*<\/>/)
    expect(APP).toMatch(/if \(needsCliSetup\) \{\s*\n\s*if \(splashUp\) return <>\s*<AppLoadingScreen \/>\s*<AppReady word=\{false\} \/>\s*<\/>/)
  })

  it('draws the turn that stands only when the splash is gone; the launch dialogs and the cards wait too', () => {
    expect(APP).toMatch(/const turnGate = boot\.gate\s*\n\s*const bootGate = shownGate\(turnGate, splashUp\)/)
    expect(nth(/suppressed=\{launchDialogsHeld\(turnGate, splashUp\)\}/g)).toBe(3)
    expect(APP).toMatch(/showTipCard && bootGate === null && !splashUp/)
    expect(APP).toMatch(/newAccountDetected && window\.electronPlatform !== 'darwin' && bootGate === null && !splashUp/)
    expect(APP).toMatch(/gatesClear=\{boot\.helloCodexGatesClear && !splashUp\}/)
    expect(APP).toMatch(/takeoverTurn=\{boot\.helloCodexTurn && !splashUp\}/)
  })

  it('a restore with nothing asked starts under the splash (the turn that stands), and the prompt for saved sessions is drawn only at the word (the turn that is drawn)', () => {
    // 2.1.3-beta.42 (#825): the restore with nothing asked is the restoring turn, which stands (and is drawn: its cover is the splash's
    // hand-over) under the splash, and starts once; the prompt is the resume turn, drawn only at the word.
    expect(APP).toMatch(/\{turnGate === 'resume' && pendingRestore && \(\s*\n\s*bootGate === 'resume' && <ResumeSessionsPrompt/)
    expect(APP).not.toMatch(/\{bootGate === 'resume' && pendingRestore/)
    expect(APP).toMatch(/if \(turnGate !== 'restoring' \|\| restoreStartedRef\.current \|\| !pendingRestore\) return/)
    expect(shownGate('restoring', true), 'the Restoring cover is drawn under the splash').toBe('restoring')
    expect(shownGate('resume', true)).toBeNull()
  })

  it('says the word of scope 6 with the state it has, in the set-up returns and in the app', () => {
    expect(nth(/<AppReady word=\{/g)).toBeGreaterThanOrEqual(3)
    expect(APP).toMatch(/appReadyWord\(\{/)
  })
})
