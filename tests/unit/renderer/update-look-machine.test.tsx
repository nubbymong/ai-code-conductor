// @vitest-environment jsdom
/**
 * 2.1.3-beta.45, one machine's set-up outside the two pages, as views: the small window for a config saved by an older version
 * (src/renderer/setup/look/MachineWindowLook.tsx) and the tab of a session whose machine is not set up (NotSetUpLook.tsx).
 * Both read one wording (machine-says.ts), so the card, the window and the tab never say different things.
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
;(globalThis as any).window.electronPlatform = 'win32'
const bridge: string[] = []
;(globalThis as any).window.electronAPI = new Proxy({}, {
  get: (_t, k) => { bridge.push(String(k)); return new Proxy(function () {}, { get: () => () => () => {}, apply: () => Promise.resolve(undefined) }) },
})

const { MachineWindowLook } = await import('../../../src/renderer/setup/look/MachineWindowLook')
const { NotSetUpLook } = await import('../../../src/renderer/setup/look/NotSetUpLook')
const { machineSays } = await import('../../../src/renderer/setup/look/machine-says')
const W = await import('../../../src/renderer/setup/update-words')
const U = await import('../../../src/shared/unsupported-machine')
const { MAIN } = await import('../../../src/renderer/setup/look/demo')
import type { MachineLook, MachineState } from '../../../src/renderer/setup/look/types'

const FREEBSD = { system: 'FreeBSD', processor: 'x86-64' }
const mach = (state: MachineState = { kind: 'ready' }, sessions = 1, extra: Partial<MachineLook> = {}): MachineLook => ({
  id: 'staging', name: 'staging-box', user: 'jane', address: 'staging-box.example.com', state,
  sessions: [{ id: 'load', name: 'Load tests', color: '#74b2f5', harness: MAIN, machine: '' }, { id: 'soak', name: 'Soak tests', color: '#e8915c', harness: MAIN, machine: '' }].slice(0, sessions),
  ...extra,
})
/** ssh asks while a step runs: the record is still working, and holds the question. */
const ASKS = (kind: 'password' | 'passphrase', again = false): [MachineState, Partial<MachineLook>] => [{ kind: 'working', step: W.STEP_CONNECTING }, { question: { kind, again }, canStop: true }]

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  bridge.length = 0
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const newCalls = () => ({ onName: vi.fn(), onGo: vi.fn(), onAnswer: vi.fn(), onBrowse: vi.fn(), onStop: vi.fn(), onAskGitHub: vi.fn(), onCancel: vi.fn() })
function showWindow(state?: MachineState, c = newCalls(), extra: Partial<MachineLook> = {}) {
  const { onCancel, ...calls } = c
  act(() => { root.render(<MachineWindowLook m={mach(state, 1, extra)} calls={calls} onCancel={onCancel} />) })
  return c
}
function showTab(state?: MachineState, kept = false, c = newCalls(), extra: Partial<MachineLook> = {}) {
  const { onCancel: _unused, ...calls } = c
  act(() => { root.render(<NotSetUpLook m={mach(state, 1, extra)} calls={calls} kept={kept} />) })
  return c
}
const $ = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const need = (id: string): HTMLElement => { const el = $(id); if (!el) throw new Error(`no ${id}`); return el }
const text = (id: string) => need(id).textContent
const press = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
const key = (el: Element, k: string) => act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })) })
const type = (el: HTMLElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const stops = () => Array.from(container.querySelectorAll<HTMLElement>('button, input, a[href], [tabindex]'))
  .filter((el) => !el.closest('[inert], [aria-hidden="true"]') && el.getAttribute('tabindex') !== '-1')
  .map((el) => el.getAttribute('data-testid'))

describe('one wording for the card, the window and the tab', () => {
  const says = (state: MachineState, start = false, extra: Partial<MachineLook> = {}) => machineSays(mach(state, 1, extra), start)
  it('names each state as the drawing does', () => {
    const states: Array<[MachineState, string]> = [
      [{ kind: 'ready' }, 'open'], [{ kind: 'working', step: W.STEP_CONNECTING }, 'setting-up'], [{ kind: 'password' }, 'ask'],
      [{ kind: 'password', again: true }, 'badpw'], [{ kind: 'key' }, 'key'],
      [{ kind: 'silent' }, 'silent'], [{ kind: 'helper', reason: 'x' }, 'helper'], [{ kind: 'unsupported', machine: FREEBSD }, 'nobuild'], [{ kind: 'done', did: 'm1' }, 'done'],
    ]
    for (const [state, name] of states) expect(says(state).state, JSON.stringify(state)).toBe(name)
    // ssh asking while a step runs is what the machine asks, whatever the step.
    expect(says(ASKS('passphrase')[0], false, ASKS('passphrase')[1]).state).toBe('ask')
    expect(says(ASKS('password', true)[0], false, ASKS('password', true)[1]).state).toBe('badpw')
  })

  it('the button starts the session too where there is one to start, and is the same word everywhere else', () => {
    expect(says({ kind: 'ready' }).button).toBe(W.SET_UP)
    expect(says({ kind: 'ready' }, true).button).toBe(W.SET_UP_AND_START)
    for (const start of [false, true]) {
      expect(says({ kind: 'working', step: 's' }, start).button).toBe(W.SETTING_UP)
      expect(says({ kind: 'password' }, start).button).toBe(W.GO_ON)
      expect(says({ kind: 'silent' }, start).button).toBe(W.TRY_AGAIN)
      expect(says({ kind: 'helper', reason: 'x' }, start).button).toBe(W.TRY_AGAIN)
      expect(says({ kind: 'unsupported', machine: FREEBSD }, start).button).toBe(U.ASK_ON_GITHUB)
      expect(says({ kind: 'done', did: 'm1' }, start).button).toBeNull()
    }
  })

  it('only a machine that is being set up is busy, and only the GitHub button is the quiet one', () => {
    expect(says({ kind: 'working', step: 's' }).busy).toBe(true)
    expect(says(ASKS('password')[0], false, ASKS('password')[1]).busy).toBe(false)
    expect(says({ kind: 'unsupported', machine: FREEBSD }).plain).toBe(true)
    for (const state of [{ kind: 'ready' }, { kind: 'key' }, { kind: 'silent' }, { kind: 'done', did: 'm1' }] as MachineState[]) {
      expect(says(state).busy).toBe(false)
      expect(says(state).plain).toBe(false)
    }
  })

  it('a field stands under the line only where the machine asks, secret for a password and a passphrase', () => {
    expect(says({ kind: 'password' }).field).toMatchObject({ secret: true, placeholder: W.PASSWORD_FIELD, missing: W.PASSWORD_FIRST })
    expect(says(ASKS('passphrase')[0], false, ASKS('passphrase')[1]).field).toMatchObject({ secret: true, placeholder: W.PASSPHRASE_FIELD, missing: W.PASSPHRASE_FIRST })
    expect(says({ kind: 'key' }).field).toMatchObject({ secret: false, placeholder: W.KEY_FIELD, missing: W.KEY_FIRST })
    for (const state of [{ kind: 'ready' }, { kind: 'working', step: 's' }, { kind: 'silent' }, { kind: 'helper', reason: 'x' }, { kind: 'done', did: 'm1' }] as MachineState[]) {
      expect(says(state).field).toBeNull()
    }
  })

  it('the sessions are "Waiting for it:" until it is set up, then "Coming back:" and at last "Back:"', () => {
    expect(says({ kind: 'ready' }).waitLabel).toBe(W.WAITING_FOR)
    expect(says({ kind: 'working', step: 's' }).waitLabel).toBe(W.WAITING_FOR)
    // Once the helper is in place the sessions are on their way.
    expect(says({ kind: 'working', step: 's', bringing: true }).waitLabel).toBe(W.COMING_BACK)
    expect(says({ kind: 'working', step: 's', bringing: true }).waitSay).toBe(W.SESSIONS_COMING)
    expect(says({ kind: 'done', did: 'm1' }, false, { coming: ['load'] }).waitLabel).toBe(W.COMING_BACK)
    expect(says({ kind: 'done', did: 'm1' }, false, { coming: [] }).waitLabel).toBe(W.BACK_LABEL)
    expect(says({ kind: 'done', did: 'm1' }).waitLabel).toBe(W.BACK_LABEL)
    expect(W.BACK_LABEL).toBe('Back:')
  })
})

describe('the window that sets up one machine', () => {
  it('is a dialog named by its title, with the machine\'s name, its line, its session and what is added', () => {
    showWindow()
    const dlg = need('look-machine-window')
    expect(dlg.getAttribute('role')).toBe('dialog')
    expect(dlg.getAttribute('aria-modal')).toBe('true')
    expect(document.getElementById(dlg.getAttribute('aria-labelledby')!)).toBe(need('look-window-title'))
    expect(text('look-window-title')).toBe(W.WINDOW_TITLE)
    expect((need('look-machine-name') as HTMLInputElement).value).toBe('staging-box')
    expect(need('look-machine-name').getAttribute('aria-label')).toBe(W.MACHINE_NAME_LABEL)
    expect(text('look-machine-line')).toBe('jane at staging-box.example.com')
    expect(need('look-machine-line').getAttribute('role')).toBe('status')
    expect(text('look-machine-sessions-label')).toBe(W.WAITING_FOR)
    expect(need('look-machine-sessions').querySelectorAll('.session-card').length).toBe(1)
    expect(text('look-window-what')).toBe(W.HELPER_LINE)
    expect(text('look-machine-act')).toBe(W.SET_UP_AND_START)
    expect(need('look-machine-act').classList.contains('lk-pri')).toBe(true)
    expect(text('look-window-cancel')).toBe(W.CANCEL)
  })

  it('opened, the focus is on its one blue button; Tab goes name, Cancel, the button', () => {
    showWindow()
    expect(document.activeElement).toBe(need('look-machine-act'))
    expect(stops()).toEqual(['look-machine-name', 'look-window-cancel', 'look-machine-act'])
    expect(container.querySelectorAll('.lk-pri').length).toBe(1)
  })

  it('the button starts the set-up, a typed name is handed out, and Cancel and Escape close it', () => {
    const c = showWindow()
    press(need('look-machine-act'))
    expect(c.onGo.mock.calls).toEqual([['staging']])
    type(need('look-machine-name'), 'Staging')
    expect(c.onName.mock.calls).toEqual([['staging', 'Staging']])
    press(need('look-window-cancel'))
    expect(c.onCancel).toHaveBeenCalledTimes(1)
  })

  it('while it is set up: the step, how far, and Stop in place of Cancel', () => {
    const c = showWindow({ kind: 'working', step: W.STEP_CONNECTING }, newCalls(), { progress: 0.4, canStop: true })
    expect(text('look-machine-line')).toBe(W.STEP_CONNECTING)
    expect(text('look-machine-act')).toBe(W.SETTING_UP)
    expect(need('look-machine-act').getAttribute('aria-disabled')).toBe('true')
    expect($('look-window-cancel')).toBeNull()
    press(need('look-machine-act'))
    expect(c.onGo).not.toHaveBeenCalled()
    press(need('look-machine-stop'))
    expect(c.onStop.mock.calls).toEqual([['staging']])
    expect(need('look-machine-progress').querySelector('i')!.style.getPropertyValue('--f')).toBe('0.4')
    expect(need('look-machine-window').getAttribute('data-state')).toBe('setting-up')
  })

  it('a password is asked for in the window: the field has the focus, and Go on hands out what was typed', () => {
    const c = showWindow({ kind: 'password' })
    expect(text('look-machine-line')).toBe(W.passwordFor('jane', 'staging-box.example.com'))
    expect(document.activeElement).toBe(need('look-machine-secret'))
    expect(stops()).toEqual(['look-machine-name', 'look-machine-secret', 'look-window-cancel', 'look-machine-act'])
    press(need('look-machine-act'))
    expect(text('look-machine-missing')).toBe(W.PASSWORD_FIRST)
    type(need('look-machine-secret'), 'example-secret')
    key(need('look-machine-secret'), 'Enter')
    expect(c.onAnswer.mock.calls).toEqual([['staging', 'example-secret']])
  })

  it('while a question is open the window has Cancel alone, as Stop stands only where Cancel does not; the tab keeps Stop', () => {
    const [state, extra] = ASKS('password')
    showWindow(state, newCalls(), extra)
    expect($('look-machine-stop')).toBeNull()
    expect(stops()).toEqual(['look-machine-name', 'look-machine-secret', 'look-window-cancel', 'look-machine-act'])
    showTab(state, false, newCalls(), extra)
    expect($('look-machine-stop')).not.toBeNull()
  })

  it('no answer, and a stopped run, say so and offer the same way on', () => {
    const c = newCalls()
    showWindow({ kind: 'silent' }, c)
    expect(text('look-machine-line')).toBe(W.SILENT)
    expect(text('look-machine-act')).toBe(W.TRY_AGAIN)
    press(need('look-machine-act'))
    expect(c.onGo).toHaveBeenCalledTimes(1)
    showWindow({ kind: 'ready', stopped: true }, c)
    expect(text('look-machine-line')).toBe(W.STOPPED)
    expect(text('look-machine-act')).toBe(W.SET_UP_AND_START)
  })

  it('a machine that is not supported: another title, its name as it is, the quiet GitHub button and Close, which has the focus', () => {
    const c = showWindow({ kind: 'unsupported', machine: FREEBSD })
    expect(text('look-window-title')).toBe(W.UNSUPPORTED_TITLE)
    expect($('look-machine-name')).toBeNull()
    expect(text('look-machine-name-kept')).toBe('staging-box')
    expect(text('look-machine-line')).toBe(U.unsupportedLine(FREEBSD))
    expect(text('look-machine-sent')).toBe(U.GITHUB_NOTE)
    expect(text('look-machine-sessions-label')).toBe(W.STAYS_SAVED)
    expect($('look-window-what')).toBeNull()
    expect(text('look-window-cancel')).toBe(W.CLOSE)
    expect(document.activeElement).toBe(need('look-window-cancel'))
    expect(need('look-machine-act').classList.contains('lk-plain')).toBe(true)
    expect(container.querySelectorAll('.lk-pri').length).toBe(0)
    press(need('look-machine-act'))
    expect(c.onAskGitHub.mock.calls).toEqual([['staging']])
    press(need('look-window-cancel'))
    expect(c.onCancel).toHaveBeenCalledTimes(1)
  })

  it('never reaches for the bridge', () => {
    showWindow({ kind: 'key' })
    press(need('look-machine-browse')); press(need('look-machine-act'))
    expect(bridge).toEqual([])
  })
})

describe('the window keeps the focus inside it', () => {
  it('from its last stop Tab goes round to its first', () => {
    showWindow()
    act(() => need('look-machine-act').focus())
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })) })
    expect(document.activeElement).toBe(need('look-machine-name'))
  })
})

describe('the tab of a session whose machine is not set up', () => {
  it('says the machine is not set up, and offers Set up and start', () => {
    const c = showTab()
    expect(text('look-need-title')).toBe(W.notSetUp('staging-box'))
    expect(text('look-machine-line')).toBe('')
    expect(text('look-machine-act')).toBe(W.SET_UP_AND_START)
    press(need('look-machine-act'))
    expect(c.onGo.mock.calls).toEqual([['staging']])
    expect(need('look-not-set-up').getAttribute('data-state')).toBe('open')
    expect(stops()).toEqual(['look-machine-act'])
  })

  it('a session the older version kept running there says it may still be running', () => {
    showTab({ kind: 'ready' }, true)
    expect(text('look-machine-line')).toBe(W.MAY_STILL_RUN)
    expect(need('look-machine-act').getAttribute('aria-describedby')).toBe(need('look-machine-line').id)
    expect(need('look-machine-line').getAttribute('role')).toBe('status')
  })

  it('while its machine is being set up the tab is titled so, with the step, how far and Stop', () => {
    const c = showTab({ kind: 'working', step: W.STEP_CONNECTING }, false, newCalls(), { progress: 0.6, canStop: true })
    expect(text('look-need-title')).toBe(W.setUpWaiting('staging-box'))
    expect(text('look-need-title')).toBe('Setting up staging-box')
    expect(text('look-machine-line')).toBe(W.STEP_CONNECTING)
    expect($('look-machine-act')).toBeNull()
    press(need('look-machine-stop'))
    expect(c.onStop.mock.calls).toEqual([['staging']])
    expect(need('look-machine-progress').querySelector('i')!.style.getPropertyValue('--f')).toBe('0.6')
  })

  it('once it is set up, the title no longer says it is not', () => {
    showTab({ kind: 'done', did: 'm1' })
    expect(text('look-need-title')).toBe('staging-box')
  })

  it('after a Stop it says set up goes on from there', () => {
    showTab({ kind: 'ready', stopped: true }, true)
    expect(text('look-machine-line')).toBe(W.STOPPED)
  })

  it('a password is asked for in the tab itself', () => {
    const c = showTab({ kind: 'password' })
    expect(text('look-need-title')).toBe(W.notSetUp('staging-box'))
    expect(text('look-machine-line')).toBe(W.passwordFor('jane', 'staging-box.example.com'))
    expect(document.activeElement).toBe(need('look-machine-secret'))
    type(need('look-machine-secret'), 'example-secret')
    press(need('look-machine-act'))
    expect(c.onAnswer.mock.calls).toEqual([['staging', 'example-secret']])
    expect(stops()).toEqual(['look-machine-secret', 'look-machine-act'])
  })

  it('no answer and a helper that could not be put there offer Try again', () => {
    const c = newCalls()
    showTab({ kind: 'silent' }, false, c)
    expect(text('look-machine-line')).toBe(W.SILENT)
    press(need('look-machine-act'))
    showTab({ kind: 'helper', reason: 'No space left on device' }, false, c)
    expect(text('look-machine-line')).toBe(W.helperFailed('No space left on device'))
    expect(text('look-machine-act')).toBe(W.TRY_AGAIN)
    press(need('look-machine-act'))
    expect(c.onGo).toHaveBeenCalledTimes(2)
  })

  it('a machine that is not supported: says so in the title, with the quiet GitHub button and what it sends', () => {
    const c = newCalls()
    showTab({ kind: 'unsupported', machine: FREEBSD }, false, c)
    expect(text('look-need-title')).toBe(W.UNSUPPORTED_TITLE)
    expect(text('look-machine-line')).toBe(U.unsupportedLine(FREEBSD))
    expect(need('look-machine-act').classList.contains('lk-plain')).toBe(true)
    expect(text('look-machine-sent')).toBe(U.GITHUB_NOTE)
    press(need('look-machine-act'))
    expect(c.onAskGitHub.mock.calls).toEqual([['staging']])
    showTab({ kind: 'unsupported', machine: FREEBSD }, false, c, { asked: true })
    expect(text('look-machine-sent')).toBe(U.GITHUB_OPENED)
  })

  it('never reaches for the bridge', () => {
    showTab({ kind: 'key' })
    press(need('look-machine-browse')); press(need('look-machine-act'))
    expect(bridge).toEqual([])
  })
})
