// @vitest-environment jsdom
// The parts a sign-in is drawn with (components/accounts/sign-in/): dumb, so
// each is given a run and asked what it shows and what a press calls. The key
// field is emptied when it goes; no address, or one that is not https, gets no
// button; a device code's output is shown without the lines the box says; the
// lists are one Tab stop with arrow keys; and no line is a sentence but the
// ones allowed by name.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import type { SignInRun } from '../../../src/renderer/stores/signInRunStore'
import { notCarriedOverText, signInPhaseText } from '../../../src/renderer/stores/providerAccountsStore'
import { SignInRunView, type SignInRunViewProps } from '../../../src/renderer/components/accounts/sign-in/SignInRunView'
import { RadioRows } from '../../../src/renderer/components/accounts/sign-in/parts'
import { _resetSignInDetailsForTest } from '../../../src/renderer/components/accounts/sign-in/DetailsBlock'
import { sentencesIn } from './no-sentence-harness'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const KEY = 'sk-proj-' + 'Z'.repeat(40) + '1122'
const writeText = vi.fn(async () => {})
Object.defineProperty(window.navigator, 'clipboard', { value: { writeText }, configurable: true })

const run = (over: Partial<SignInRun> = {}): SignInRun => ({
  id: 'run-1', providerId: 'codex', kind: 'add', accountId: 'acct-1', method: 'browser', state: 'waiting', lines: [], phase: null, why: null,
  keyGone: false, choice: null, notCarriedOver: 0, separate: false, askedFor: null, markFailed: null, takenUp: false, adding: false, ...over,
})

let container: HTMLElement
let root: Root
let mounted = false
const calls = { onCancel: vi.fn(), onRetry: vi.fn(), onOtherWay: vi.fn(), onKey: vi.fn(), onField: vi.fn(), onOpen: vi.fn(), onClose: vi.fn() }

function draw(over: Partial<SignInRun> = {}, props: Partial<SignInRunViewProps> = {}) {
  const all: SignInRunViewProps = {
    run: run(over), providerName: 'Codex', name: 'Codex 3', retryOff: null, canTryAgain: true, note: null, named: null, ...calls, ...props,
  }
  if (!mounted) {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    mounted = true
  }
  act(() => { root.render(<SignInRunView {...all} />) })
}
function unmount() {
  if (!mounted) return
  act(() => { root.unmount() })
  container.remove()
  mounted = false
}
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const click = (id: string) => { const el = q(id); expect(el, id).not.toBeNull(); act(() => { el!.click() }) }
const press = (el: Element, key: string) => act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })) })

beforeEach(() => { _resetSignInDetailsForTest(); for (const fn of Object.values(calls)) fn.mockClear(); writeText.mockClear() })
afterEach(unmount)

describe('the key field', () => {
  it('is a password field that is emptied when it goes, the key in no other place', () => {
    draw({ state: 'key', method: 'apiKey' })
    const field = q('sign-in-key') as HTMLInputElement
    expect(field.type).toBe('password')
    field.value = KEY
    act(() => { field.dispatchEvent(new Event('input', { bubbles: true })) })
    draw({ state: 'checking', method: 'apiKey' })
    expect(field.value).toBe('')
    expect(document.body.innerHTML).not.toContain(KEY)
  })

  it('is handed over as the field itself, and Continue waits for something in it', () => {
    draw({ state: 'key', method: 'apiKey' })
    expect((q('sign-in-key-continue') as HTMLButtonElement).disabled).toBe(true)
    const field = q('sign-in-key') as HTMLInputElement
    field.value = KEY
    act(() => { field.dispatchEvent(new Event('input', { bubbles: true })) })
    press(field, 'Enter')
    expect(calls.onKey).toHaveBeenCalledExactlyOnceWith(field)
    expect(calls.onField).toHaveBeenCalledExactlyOnceWith(field)
  })

  it('says where the key goes, and after a refusal its sentence with the one thing to do', () => {
    draw({ state: 'key', method: 'apiKey' })
    expect(q('sign-in-key-note')!.textContent).toBe('Goes to Codex only')
    draw({ state: 'key', method: 'apiKey', keyGone: true, why: { ok: false, code: 'secret-invalid', message: 'That does not look like an API key.' } })
    expect(q('sign-in-key-note')!.textContent).toBe('That does not look like an API key. Enter the key again.')
    expect(q('sign-in-key-note')!.getAttribute('role')).toBe('alert')
    draw({ state: 'key', method: 'apiKey', keyGone: true, why: { ok: false, code: 'secret-unavailable', message: 'It expired. Enter the key again.' } })
    expect(q('sign-in-key-note')!.textContent).toBe('It expired. Enter the key again.')
  })
})

describe('a running sign-in', () => {
  it('has no button with no address, or with one that is not https; Details holds it', () => {
    draw({ lines: ['Starting local login server on http://localhost:1455'] })
    expect(q('sign-in-open')).toBeNull()
    click('sign-in-details')
    expect(q('sign-in-output')!.textContent).toContain('http://localhost:1455')
    expect(q('sign-in-copy-address')).toBeNull()
  })

  it('opens an https address on its button, says it opens privately, and copies it from Details', () => {
    draw({ lines: ['go to https://auth.example.com/authorize?a=1'] })
    expect(q('sign-in-open')!.title).toBe('Opens auth.example.com in a private window')
    click('sign-in-open')
    expect(calls.onOpen).toHaveBeenCalledExactlyOnceWith('https://auth.example.com/authorize?a=1')
    click('sign-in-details')
    click('sign-in-copy-address')
    expect(writeText).toHaveBeenCalledExactlyOnceWith('https://auth.example.com/authorize?a=1')
  })

  it('of two addresses, names and opens the newest', () => {
    draw({ lines: ['https://auth.example.com/a', 'https://other.example/b'] })
    expect(q('sign-in-open')!.title).toBe('Opens other.example in a private window')
    click('sign-in-open')
    expect(calls.onOpen).toHaveBeenCalledExactlyOnceWith('https://other.example/b')
  })

  it('of a device sign-in, opens the address above its code, whatever is printed after', () => {
    draw({ method: 'device', lines: ['https://auth.example.com/device', 'ABCD-EFGHI', 'WARN https://api.example/x failed'] })
    expect(q('sign-in-address')!.textContent).toBe('auth.example.com/device')
    click('sign-in-open')
    expect(calls.onOpen).toHaveBeenCalledExactlyOnceWith('https://auth.example.com/device')
  })

  it('has no button for an address with a name before its host; Details holds it as it was printed', () => {
    draw({ lines: ['note: https://auth.example.com@elsewhere.example/login'] })
    expect(q('sign-in-open')).toBeNull()
    click('sign-in-details')
    expect(q('sign-in-output')!.textContent).toContain('https://auth.example.com@elsewhere.example/login')
  })

  it('of a device code at an address that is not https, shows its scheme', () => {
    draw({ method: 'device', lines: ['http://auth.example.com/device', 'ABCD-EFGH'] })
    expect(q('sign-in-address')!.textContent).toBe('http://auth.example.com/device')
    expect(q('sign-in-open')).toBeNull()
  })

  it('after a normal window opened, says so with the reason on hover and promises no private window', () => {
    draw({ lines: ['https://auth.example.com/x'] }, { note: 'default browser not known' })
    expect(q('sign-in-window-note')!.textContent).toBe('Opened a normal window')
    expect(q('sign-in-window-note')!.title).toBe('default browser not known')
    expect(q('sign-in-open')!.title).toBe('Opens auth.example.com')
  })

  it('shows Starting until the program prints, and Cancel', () => {
    draw({ lines: [] })
    expect(q('sign-in-wait')!.textContent).toContain('Starting Codex')
    click('sign-in-cancel')
    expect(calls.onCancel).toHaveBeenCalledTimes(1)
  })

  it('taken up from the list has no output to wait for: it says to finish in the browser', () => {
    draw({ lines: [], takenUp: true })
    expect(q('sign-in-wait')!.textContent).toContain('Finish in your browser')
  })

  it('a key check taken up from the list says the key is checked, not to finish in the browser', () => {
    draw({ lines: [], takenUp: true, method: 'apiKey' })
    expect(q('sign-in-wait')!.textContent).toContain('Checking the key')
    expect(q('sign-in-wait')!.textContent).not.toContain('Finish in your browser')
    click('sign-in-cancel')
    expect(calls.onCancel).toHaveBeenCalledTimes(1)
  })

  it('of a device code: the code large and copied, the address without its scheme, and Details without the lines the box says', () => {
    draw({ method: 'device', lines: [] })
    expect(q('sign-in-wait')!.textContent).toContain('Getting a code')
    expect(q('sign-in-open')!.getAttribute('aria-disabled')).toBe('true')
    click('sign-in-open')
    expect(calls.onOpen).not.toHaveBeenCalled()
    draw({ method: 'device', lines: ['Device codes are a common phishing target.', '1. Open this link', '   https://auth.example.com/codex/device', '2. Enter this code', '   ABCD-EFGH', 'Then ABCD-EFGH works once'] })
    expect(q('sign-in-code')!.textContent).toBe('ABCD-EFGH')
    expect(q('sign-in-address')!.textContent).toBe('auth.example.com/codex/device')
    click('sign-in-copy')
    expect(writeText).toHaveBeenLastCalledWith('ABCD-EFGH')
    click('sign-in-details')
    expect(q('sign-in-output')!.textContent).toBe('Device codes are a common phishing target.\nThen  works once')
  })

  it.each([
    ['one empty line where the steps stood, and none at an end', ['', 'Follow these steps:', '', '1. Open this link', '   https://auth.example.com/codex/device', '', '2. Enter this code', '   ABCD-EFGH', '', 'Never share this code.', ''], 'Follow these steps:\n\nNever share this code.'],
    ['nothing but the address to copy where the steps were all it printed', ['1. Open this link', '   https://auth.example.com/codex/device', '', '2. Enter this code', '   ABCD-EFGH'], undefined],
  ])('Details of a device code hold no gaps: %s', (_, lines, said) => {
    draw({ method: 'device', lines })
    click('sign-in-details')
    expect(q('sign-in-output')?.textContent).toBe(said)
    click('sign-in-copy-address')
    expect(writeText).toHaveBeenLastCalledWith('https://auth.example.com/codex/device')
  })

  it('keeps Details open or shut for the run, over a panel that is closed and opened again', () => {
    draw({ lines: ['one https://a.example/x'] })
    click('sign-in-details')
    unmount()
    draw({ lines: ['one https://a.example/x'] })
    expect(q('sign-in-output')).not.toBeNull()
    click('sign-in-details')
    unmount()
    draw({ lines: ['one https://a.example/x'] })
    expect(q('sign-in-output')).toBeNull()
  })

  it('carrying history: its words, the long sentence on hover, no button', () => {
    draw({ state: 'moving', phase: 'carrying-history' })
    expect(q('sign-in-wait')!.textContent).toContain('Bringing your conversations over')
    expect(q('sign-in-wait')!.parentElement!.title).toBe(signInPhaseText('carrying-history'))
    expect(q('sign-in-cancel')).toBeNull()
  })

  it('left files behind: says how many, the whole sentence for a reader and the keyboard, and Close', () => {
    draw({ state: 'left', notCarriedOver: 3 })
    expect(q('sign-in-done')!.textContent).toContain('Signed in')
    expect(q('sign-in-done')!.getAttribute('data-wait-form')).toBe('column')
    const line = q('sign-in-left')!
    expect(line.textContent).toBe('3 files left behind')
    expect(line.tabIndex).toBe(0)
    expect(document.getElementById(line.getAttribute('aria-describedby')!)!.textContent).toBe(notCarriedOverText(3))
    click('sign-in-close')
    expect(calls.onClose).toHaveBeenCalledTimes(1)
  })
})

describe('a failed sign-in', () => {
  const failed = { state: 'failed' as const, why: { ok: false as const, code: 'timed-out' as const, message: 'The Codex CLI did not finish in time.' } }

  it('says why as an alert, with Try again and another way', () => {
    draw(failed)
    expect(q('sign-in-failed-why')!.textContent).toBe('The Codex CLI did not finish in time.')
    expect(q('sign-in-failed-why')!.getAttribute('role')).toBe('alert')
    click('sign-in-retry')
    click('sign-in-other-way')
    expect(calls.onRetry).toHaveBeenCalledTimes(1)
    expect(calls.onOtherWay).toHaveBeenCalledTimes(1)
  })

  it('keeps Try again off, described by why, with Show, while another sign-in runs', () => {
    const onShow = vi.fn()
    draw(failed, { retryOff: { line: 'Codex 4 is signing in', onShow } })
    const retry = q('sign-in-retry')!
    expect(retry.getAttribute('aria-disabled')).toBe('true')
    expect(document.getElementById(retry.getAttribute('aria-describedby')!)!.textContent).toBe('Codex 4 is signing in')
    click('sign-in-retry')
    expect(calls.onRetry).not.toHaveBeenCalled()
    click('sign-in-show')
    expect(onShow).toHaveBeenCalledTimes(1)
  })

  it('whose setup main would not remove says that alone, not who else is signing in', () => {
    draw({ ...failed, removeRefused: true }, { retryOff: { line: 'Codex 4 is signing in' } })
    expect(q('sign-in-failed-why')).not.toBeNull()
    expect(document.body.textContent).not.toContain('Codex 4 is signing in')
  })

  it('opens Details by itself where the sentence says the output says why', () => {
    draw({ ...failed, why: { ok: false, code: 'provider-refused', message: 'Codex did not complete the operation. Its output says why.' }, lines: ['first', 'last https://a.example/x'] })
    expect(q('sign-in-output')!.textContent).toContain('last')
    expect(q('sign-in-copy-address')).toBeNull()
  })

  it('a sign in again with no reason of its own says it is still not signed in', () => {
    draw({ state: 'failed', kind: 'again', why: null })
    expect(q('sign-in-failed-why')!.textContent).toBe('Still not signed in')
  })
})

describe('a list to choose from', () => {
  it('is one Tab stop; the arrow keys move and choose', () => {
    const onChoose = vi.fn()
    function Host() {
      const [chosen, set] = React.useState<string | null>(null)
      return <RadioRows group="way" label="Ways" rows={[{ key: 'a', title: 'A' }, { key: 'b', title: 'B' }]} chosen={chosen} onChoose={(k) => { onChoose(k); set(k) }} />
    }
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    mounted = true
    act(() => { root.render(<Host />) })
    const stops = () => ['sign-in-way-a', 'sign-in-way-b'].map((id) => q(id)!.tabIndex)
    expect(stops()).toEqual([0, -1])
    act(() => { q('sign-in-way-a')!.focus() })
    press(q('sign-in-way-a')!, 'ArrowDown')
    expect(onChoose).toHaveBeenLastCalledWith('b')
    expect(document.activeElement).toBe(q('sign-in-way-b'))
    expect(stops()).toEqual([-1, 0])
    press(q('sign-in-way-b')!, 'ArrowDown')
    expect(onChoose).toHaveBeenLastCalledWith('a')
    expect(q('sign-in-way-a')!.getAttribute('aria-checked')).toBe('true')
  })
})

describe('the page\u2019s rule of at most four words', () => {
  // Allowed beside it: the failure sentences (data-reason), and the late word of a wait.
  it.each([
    ['key', { state: 'key', method: 'apiKey' }],
    ['starting', { state: 'starting' }],
    ['waiting', { lines: ['https://auth.example.com/x'] }],
    ['device', { method: 'device', lines: ['https://auth.example.com/d', 'ABCD-EFGH'] }],
    ['early device', { method: 'device' }],
    ['checking', { state: 'checking' }],
    ['checking a key', { state: 'checking', method: 'apiKey' }],
    ['stopping', { state: 'stopping' }],
    ['moving', { state: 'moving' }],
    ['done', { state: 'done' }],
    ['left', { state: 'left', notCarriedOver: 3 }],
    ['failed', { state: 'failed', why: { ok: false, code: 'timed-out', message: 'The Codex CLI did not finish in time.' } }],
    ['named', { state: 'named' }],
  ] as [string, Partial<SignInRun>][])('%s', (_name, over) => {
    draw(over, { note: 'default browser not known' })
    if (q('sign-in-details')) click('sign-in-details')
    q('sign-in-output')?.setAttribute('data-reason', '')
    q('sign-in-left-full')?.setAttribute('data-reason', '')
    expect(sentencesIn(document.body, ['Codex 3', 'auth.example.com/d', 'ABCD-EFGH'])).toEqual([])
  })
})
