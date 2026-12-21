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
import { toldOfSplash, useSplashUp, shownGate, launchDialogsHeld, SPLASH_HOLD_MAX_MS } from '../../../src/renderer/lib/splash-hold'
import { AppReady } from '../../../src/renderer/components/AppReady'
import { AppLoadingScreen } from '../../../src/renderer/components/AppLoadingScreen'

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
    await kit.draw(React.createElement(Probe))
    await kit.tick(SPLASH_HOLD_MAX_MS - 1)
    expect(probe()).toBe('true')
    await kit.tick(1)
    expect(probe()).toBe('false')
  })

  it('takes its subscription back when it goes, and no timer is left', async () => {
    await kit.draw(React.createElement(Probe))
    expect(onGone.size).toBe(1)
    await kit.draw(React.createElement('span'))
    expect(onGone.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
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

  it('draws nothing of its own', async () => {
    await kit.draw(React.createElement(AppReady, { word: false }))
    expect(kit.host.innerHTML).toBe('')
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
    expect(APP).toMatch(/\{turnGate === 'resume' && pendingRestore && \(restoreAtOnce \? \(/)
    expect(APP).toMatch(/\) : bootGate === 'resume' && \(\s*\n\s*<ResumeSessionsPrompt/)
    expect(APP).not.toMatch(/\{bootGate === 'resume' && pendingRestore/)
  })

  it('says the word of scope 6 with the state it has, in the set-up returns and in the app', () => {
    expect(nth(/<AppReady word=\{/g)).toBeGreaterThanOrEqual(3)
    expect(APP).toMatch(/appReadyWord\(\{/)
  })
})
