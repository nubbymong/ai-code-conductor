// @vitest-environment jsdom
/**
 * 2.1.3-beta.45, page 2 after an update as a view (src/renderer/setup/look/FinishLook.tsx): this computer and the assistants at the left, the other
 * machines at the right. What each state shows, what each control calls, what a screen reader hears and where the keys go. Plain values in, calls
 * out; exactly one button of the page is the blue one.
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

const { FinishLook, isMany } = await import('../../../src/renderer/setup/look/FinishLook')
const W = await import('../../../src/renderer/setup/update-words')
const U = await import('../../../src/shared/unsupported-machine')
const { MAIN, OTHER } = await import('../../../src/renderer/setup/look/demo')
import { PAGE_NAMES as PROVIDER_NAMES } from '../../helpers/page-names'
const { MAC_FILE_NAME } = await import('../../../src/shared/app-name')
import type { AssistantLook, Blue, MachineLook, MachineState, SessionLook, SubLook } from '../../../src/renderer/setup/look/types'
import '../../helpers/window-providers'

type Props = React.ComponentProps<typeof FinishLook>
const ses = (id: string, name: string, state?: SessionLook['state']): SessionLook => ({ id, name, color: '#9a8cf0', harness: MAIN, machine: '', contextPercent: 40, state })
const READY: MachineState = { kind: 'ready' }
const mach = (id: string, name: string, state: MachineState = READY, sessions: SessionLook[] = [ses('search', 'Search index', 'working'), ses('deploy', 'Deploy scripts', 'idle')]): MachineLook =>
  ({ id, name, user: 'jane', address: `${name}.example.com`, sessions, state })
const build = (state: MachineState = READY, extra: Partial<MachineLook> = {}): MachineLook => ({ ...mach('build', 'build-server', state), ...extra })
/** ssh asks while a step runs: the record is still working, and holds the question. */
const sshAsks = (kind: 'password' | 'passphrase', again = false): MachineLook => build({ kind: 'working', step: W.STEP_CONNECTING }, { question: { kind, again }, canStop: true })
const other: AssistantLook = { id: OTHER, line: 'Staging API uses it.', version: '0.177.1', fact: 'Not signed in', uses: { name: 'Staging API', color: '#74b2f5' }, action: { word: 'Sign in' } }
const FREEBSD = { system: 'FreeBSD', processor: 'x86-64' }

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

describe('this computer has its own system\'s mark', () => {
  it.each([['win32', 'windows'], ['darwin', 'macos'], ['linux', 'linux']])('%s', (platform, kind) => {
    show({ platform, mac: platform === 'darwin', machines: [], assistants: [] })
    expect(need('look-this-computer').querySelector('.lk-mmark [data-testid="machine-glyph"]')!.getAttribute('data-kind')).toBe(kind)
  })
})

const newCalls = () => ({
  onName: vi.fn(), onGo: vi.fn(), onAnswer: vi.fn(), onBrowse: vi.fn(), onStop: vi.fn(), onAskGitHub: vi.fn(), onTranscriptsOk: vi.fn(), onLogsDelete: vi.fn(),
  onScreen: vi.fn(), onComputerName: vi.fn(), onAssistant: vi.fn(), onAssistantStop: vi.fn(), onAssistantWay: vi.fn(), onSetUpAll: vi.fn(), onOpen: vi.fn(), onBack: vi.fn(),
})
interface Opt { machines?: MachineLook[]; assistants?: AssistantLook[]; subs?: SubLook[]; blue?: Blue; lead?: string; askName?: boolean; name?: string; heading?: string; mac?: boolean; platform?: string; back?: boolean }
function show(o: Opt = {}, c = newCalls()) {
  const { onBack, ...rest } = c
  const props: Props = {
    heading: o.heading ?? W.FINISH_HEADING, mac: o.mac, platform: o.platform, dots: { at: 2, of: 2 },
    computer: { name: o.name ?? 'STUDIO-PC', own: 'STUDIO-PC', askName: o.askName ?? true, sample: { name: 'API tests', color: '#6ea8fe' }, subs: o.subs ?? [] },
    machines: o.machines ?? [build()], assistants: o.assistants ?? [other], blue: o.blue ?? { row: 'build' }, lead: o.lead ?? 'build',
    calls: o.back === false ? rest : c,
  }
  act(() => { root.render(<FinishLook {...props} />) })
  return c
}
const $ = (id: string, within: ParentNode = container) => within.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const need = (id: string, within: ParentNode = container): HTMLElement => { const el = $(id, within); if (!el) throw new Error(`no ${id}`); return el }
const card = (id = 'build') => need(`look-machine-${id}`)
const inCard = (testId: string, id = 'build') => need(testId, card(id))
const press = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
const key = (el: Element, k: string) => act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })) })
/** Types into a field the way a person does: React hears the change. */
const type = (el: HTMLElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const blues = () => Array.from(container.querySelectorAll<HTMLElement>('.lk-pri, .lk-cta:not(.lk-second)')).map((b) => b.getAttribute('data-testid') + ':' + b.textContent)
const stops = () => Array.from(container.querySelectorAll<HTMLElement>('button, input, a[href], [tabindex]'))
  .filter((el) => !el.closest('[inert], [aria-hidden="true"]') && el.getAttribute('tabindex') !== '-1')
  .map((el) => (el.closest('[data-row]')?.getAttribute('data-row') ?? 'foot') + '/' + el.getAttribute('data-testid'))
const waiting = (id = 'build') => Array.from(card(id).querySelectorAll<HTMLElement>('.session-card'))

describe('a machine before the press', () => {
  it('shows its name to change, who it is reached as, what Set up adds, and the sessions that wait, asleep', () => {
    show()
    expect((inCard('look-machine-name') as HTMLInputElement).value).toBe('build-server')
    expect(inCard('look-machine-line').textContent).toBe('jane at build-server.example.com')
    expect(inCard('look-machine-act').textContent).toBe(W.SET_UP)
    expect(inCard('look-machine-note').textContent).toBe(W.HELPER_LINE)
    expect(inCard('look-machine-sessions-label').textContent).toBe(W.WAITING_FOR)
    expect(waiting().map((c) => c.getAttribute('data-state'))).toEqual(['sleeping', 'sleeping'])
    expect(waiting().some((c) => c.hasAttribute('data-tick'))).toBe(false)
    expect(card().getAttribute('data-state')).toBe('open')
    expect($('look-machine-done', card())).toBeNull()
    expect($('look-machine-stop', card())).toBeNull()
  })

  it('Set up calls for that machine, and a name typed is handed out', () => {
    const c = show()
    press(inCard('look-machine-act'))
    expect(c.onGo.mock.calls).toEqual([['build']])
    type(inCard('look-machine-name'), 'Build box')
    expect(c.onName.mock.calls).toEqual([['build', 'Build box']])
    expect((inCard('look-machine-name') as HTMLInputElement).maxLength).toBe(W.NAME_MAX)
  })

  it('after a Stop it says that set up goes on from there', () => {
    show({ machines: [build({ kind: 'ready', stopped: true })] })
    expect(inCard('look-machine-note').textContent).toBe(W.STOPPED)
    expect(inCard('look-machine-act').textContent).toBe(W.SET_UP)
  })

  it('the machine has the plain mark until it answered, and then its system\'s own', () => {
    show({ machines: [build(), { ...mach('mini', 'mac-mini'), os: 'macos' as const }] })
    expect(card('build').hasAttribute('data-met')).toBe(false)
    expect(card('mini').hasAttribute('data-met')).toBe(true)
    expect(card('mini').querySelector('.lk-mmark')!.hasAttribute('data-os')).toBe(true)
  })
})

describe('Stop', () => {
  it('stands only where the record says it can hold, never by the state\'s name alone', () => {
    show({ machines: [build({ kind: 'working', step: W.STEP_HELPER }, { canStop: false })] })
    expect($('look-machine-stop', card())).toBeNull()
    show({ machines: [sshAsks('password')] })
    expect(inCard('look-machine-stop').textContent).toBe(W.STOP)
  })
})

describe('a machine\'s name left empty', () => {
  it('goes back to the name it started with', () => {
    const c = show({ machines: [build(READY, { name: '  ', fallback: 'build-server' })] })
    act(() => { inCard('look-machine-name').focus() })
    act(() => { inCard('look-machine-name').blur() })
    expect(c.onName.mock.calls).toEqual([['build', 'build-server']])
  })
})

describe('a machine while it is set up', () => {
  it('shows the step, how far it is and Stop; its button cannot be pressed', () => {
    const c = show({ machines: [build({ kind: 'working', step: W.STEP_CONNECTING }, { progress: 0.5, canStop: true })] })
    expect(inCard('look-machine-line').textContent).toBe(W.STEP_CONNECTING)
    expect(inCard('look-machine-act').textContent).toBe(W.SETTING_UP)
    expect(inCard('look-machine-act').getAttribute('aria-disabled')).toBe('true')
    expect(inCard('look-machine-act').classList.contains('lk-pri')).toBe(false)
    press(inCard('look-machine-act'))
    expect(c.onGo).not.toHaveBeenCalled()
    expect(inCard('look-machine-progress').querySelector('i')!.style.getPropertyValue('--f')).toBe('0.5')
    expect(inCard('look-machine-stop').textContent).toBe(W.STOP)
    press(inCard('look-machine-stop'))
    expect(c.onStop.mock.calls).toEqual([['build']])
    expect(card().getAttribute('data-state')).toBe('setting-up')
    expect(inCard('look-machine-sessions-label').textContent).toBe(W.WAITING_FOR)
  })

  it('the progress never runs outside its line', () => {
    show({ machines: [build({ kind: 'working', step: W.STEP_CONNECTING }, { progress: 7 })] })
    expect(inCard('look-machine-progress').querySelector('i')!.style.getPropertyValue('--f')).toBe('1')
  })
})

describe('a machine that asks', () => {
  it('a password: a secret field with the focus, named for a screen reader; Go on hands out what was typed', () => {
    const c = show({ machines: [build({ kind: 'password' })] })
    const field = inCard('look-machine-secret') as HTMLInputElement
    expect(inCard('look-machine-line').textContent).toBe(W.passwordFor('jane', 'build-server.example.com'))
    expect(field.type).toBe('password')
    expect(field.placeholder).toBe(W.PASSWORD_FIELD)
    expect(field.getAttribute('aria-label')).toBe(W.passwordLabel('jane'))
    expect(field.getAttribute('autocomplete')).toBe('off')
    expect(document.activeElement).toBe(field)
    expect(inCard('look-machine-act').textContent).toBe(W.GO_ON)
    type(field, 'example-secret')
    press(inCard('look-machine-act'))
    expect(c.onAnswer.mock.calls).toEqual([['build', 'example-secret']])
    expect(c.onGo).not.toHaveBeenCalled()
  })

  it('Go on with nothing typed says what is missing, as an alert, and hands out nothing', () => {
    const c = show({ machines: [build({ kind: 'password' })] })
    press(inCard('look-machine-act'))
    expect(c.onAnswer).not.toHaveBeenCalled()
    expect(inCard('look-machine-missing').textContent).toBe(W.PASSWORD_FIRST)
    expect(inCard('look-machine-missing').getAttribute('role')).toBe('alert')
    expect(inCard('look-machine-secret').getAttribute('aria-invalid')).toBe('true')
    type(inCard('look-machine-secret'), 'x')
    expect($('look-machine-missing', card())).toBeNull()
  })

  it('Enter in the field is Go on', () => {
    const c = show({ machines: [build({ kind: 'password' })] })
    type(inCard('look-machine-secret'), 'example-secret')
    key(inCard('look-machine-secret'), 'Enter')
    expect(c.onAnswer.mock.calls).toEqual([['build', 'example-secret']])
  })

  it('a wrong password says so and starts the field empty again', () => {
    const c = newCalls()
    show({ machines: [build({ kind: 'password' })] }, c)
    type(inCard('look-machine-secret'), 'wrong-example')
    show({ machines: [build({ kind: 'password', again: true })] }, c)
    expect(inCard('look-machine-line').textContent).toBe(W.BAD_PASSWORD)
    expect((inCard('look-machine-secret') as HTMLInputElement).value).toBe('')
    expect(card().getAttribute('data-state')).toBe('badpw')
  })

  it('a key\'s passphrase: a secret field with its own words', () => {
    const c = show({ machines: [sshAsks('passphrase')] })
    const field = inCard('look-machine-secret') as HTMLInputElement
    expect(inCard('look-machine-line').textContent).toBe(W.PASSPHRASE_LINE)
    expect(field.type).toBe('password')
    expect(field.placeholder).toBe(W.PASSPHRASE_FIELD)
    expect(field.getAttribute('aria-label')).toBe(W.passphraseLabel('jane'))
    press(inCard('look-machine-act'))
    expect(inCard('look-machine-missing').textContent).toBe(W.PASSPHRASE_FIRST)
    type(field, 'example words')
    press(inCard('look-machine-act'))
    expect(c.onAnswer.mock.calls).toEqual([['build', 'example words']])
    show({ machines: [sshAsks('passphrase', true)] }, c)
    expect(inCard('look-machine-line').textContent).toBe(W.BAD_PASSPHRASE)
  })

  it('a passphrase the machine took no key with: it says so, and the press asks for it again', () => {
    const c = show({ machines: [build({ kind: 'passphrase' })] })
    expect(inCard('look-machine-line').textContent).toBe(W.BAD_PASSPHRASE)
    expect($('look-machine-secret', card())).toBeNull()
    expect($('look-machine-key', card())).toBeNull()
    press(inCard('look-machine-act'))
    expect(c.onGo.mock.calls).toEqual([['build']])
  })

  it('a key file: a plain field with Browse; the file chosen fills it and Go on hands it out', () => {
    const c = newCalls()
    show({ machines: [build({ kind: 'key' })] }, c)
    const field = () => inCard('look-machine-key') as HTMLInputElement
    expect(inCard('look-machine-line').textContent).toBe(W.NO_KEY)
    expect(field().type).toBe('text')
    expect(field().placeholder).toBe(W.KEY_FIELD)
    expect(field().getAttribute('aria-label')).toBe(W.keyLabel('jane'))
    expect(inCard('look-machine-browse').textContent).toBe(W.BROWSE)
    press(inCard('look-machine-act'))
    expect(inCard('look-machine-missing').textContent).toBe(W.KEY_FIRST)
    press(inCard('look-machine-browse'))
    expect(c.onBrowse.mock.calls).toEqual([['build']])
    show({ machines: [build({ kind: 'key' }, { keyFile: 'example-key' })] }, c)
    expect(field().value).toBe('example-key')
    expect($('look-machine-missing', card())).toBeNull()
    press(inCard('look-machine-act'))
    expect(c.onAnswer.mock.calls).toEqual([['build', 'example-key']])
    expect(card().getAttribute('data-state')).toBe('key')
  })
})

describe('a machine that could not be set up', () => {
  it('no answer: says to check it is on, and Try again starts it', () => {
    const c = show({ machines: [build({ kind: 'silent' })] })
    expect(inCard('look-machine-line').textContent).toBe(W.SILENT)
    expect(inCard('look-machine-act').textContent).toBe(W.TRY_AGAIN)
    press(inCard('look-machine-act'))
    expect(c.onGo.mock.calls).toEqual([['build']])
    expect(card().getAttribute('data-state')).toBe('silent')
  })

  it('the helper could not be put there: says what the machine said, and Try again starts it', () => {
    const c = show({ machines: [build({ kind: 'helper', reason: 'No space left on device' })] })
    expect(inCard('look-machine-line').textContent).toBe(W.helperFailed('No space left on device'))
    expect(inCard('look-machine-act').textContent).toBe(W.TRY_AGAIN)
    press(inCard('look-machine-act'))
    expect(c.onGo.mock.calls).toEqual([['build']])
    expect(card().getAttribute('data-state')).toBe('helper')
  })

  it('not supported: its name stands as it is, its sessions stay in Saved, and the quiet button asks on GitHub', () => {
    const c = newCalls()
    show({ machines: [build({ kind: 'unsupported', machine: FREEBSD })], blue: 'open' }, c)
    expect($('look-machine-name', card())).toBeNull()
    expect(inCard('look-machine-name-kept').textContent).toBe('build-server')
    expect(inCard('look-machine-line').textContent).toBe(U.unsupportedLine(FREEBSD))
    expect(inCard('look-machine-act').textContent).toBe(U.ASK_ON_GITHUB)
    expect(inCard('look-machine-act').classList.contains('lk-plain')).toBe(true)
    expect(inCard('look-machine-sent').textContent).toBe(U.GITHUB_NOTE)
    expect(inCard('look-machine-sessions-label').textContent).toBe(W.STAY_SAVED)
    expect(inCard('look-machine-sessions').getAttribute('aria-label')).toBe(W.SESSIONS_STAY)
    press(inCard('look-machine-act'))
    expect(c.onAskGitHub.mock.calls).toEqual([['build']])
    show({ machines: [build({ kind: 'unsupported', machine: FREEBSD }, { asked: true })], blue: 'open' }, c)
    expect(inCard('look-machine-sent').textContent).toBe(U.GITHUB_OPENED)
    expect(card().getAttribute('data-state')).toBe('nobuild')
  })

  it('one session that stays is said in the singular', () => {
    show({ machines: [mach('build', 'build-server', { kind: 'unsupported', machine: FREEBSD }, [ses('search', 'Search index')])], blue: 'open' })
    expect(inCard('look-machine-sessions-label').textContent).toBe(W.STAYS_SAVED)
  })
})

describe('a machine that is set up', () => {
  it('is ticked, has no button, and its sessions come back one by one: "Coming back:" until the last, then "Back:"', () => {
    const c = newCalls()
    show({ machines: [build({ kind: 'done', did: 'm1' }, { coming: ['search', 'deploy'] })], blue: { row: OTHER } }, c)
    expect(inCard('look-machine-done').getAttribute('role')).toBe('img')
    expect(inCard('look-machine-done').getAttribute('aria-label')).toBe(W.DONE)
    expect($('look-machine-act', card())).toBeNull()
    expect(inCard('look-machine-name-kept').textContent).toBe('build-server')
    expect(inCard('look-machine-sessions-label').textContent).toBe(W.COMING_BACK)
    expect(inCard('look-machine-sessions').getAttribute('aria-label')).toBe(W.SESSIONS_COMING)
    expect(waiting().map((x) => x.hasAttribute('data-tick'))).toEqual([false, false])
    show({ machines: [build({ kind: 'done', did: 'm1' }, { coming: ['deploy'] })], blue: { row: OTHER } }, c)
    expect(inCard('look-machine-sessions-label').textContent).toBe(W.COMING_BACK)
    expect(waiting().map((x) => x.hasAttribute('data-tick'))).toEqual([true, false])
    expect(waiting().map((x) => x.getAttribute('data-state'))).toEqual(['working', 'sleeping'])
    show({ machines: [build({ kind: 'done', did: 'm1' })], blue: { row: OTHER } }, c)
    expect(inCard('look-machine-sessions-label').textContent).toBe(W.BACK_LABEL)
    expect(inCard('look-machine-sessions').getAttribute('aria-label')).toBe(W.SESSIONS_BACK)
    expect(waiting().map((x) => x.hasAttribute('data-tick'))).toEqual([true, true])
    expect(waiting().map((x) => x.getAttribute('data-state'))).toEqual(['working', 'idle'])
    expect(card().getAttribute('data-state')).toBe('done')
  })

  it('the line from this computer is drawn through once a machine is joined', () => {
    const c = newCalls()
    show({}, c)
    expect(container.querySelector('.lk-sc')!.hasAttribute('data-any-joined')).toBe(false)
    show({ machines: [build({ kind: 'done', did: 'm1' })], blue: { row: OTHER } }, c)
    expect(container.querySelector('.lk-sc')!.hasAttribute('data-any-joined')).toBe(true)
  })

  it('a machine with no session waiting shows no list', () => {
    show({ machines: [mach('build', 'build-server', READY, [])] })
    expect($('look-machine-sessions', card())).toBeNull()
  })
})

describe('one, two and three machines', () => {
  const two = [build(), mach('mini', 'mac-mini', READY, [ses('mobile', 'Mobile app')])]
  const three = [...two, mach('data', 'data-box', READY, [ses('nightly', 'Nightly reports')])]

  it('each machine has its own card, in the order given; only the first says what Set up adds', () => {
    show({ machines: three, blue: { all: W.setUpAll(3) } })
    expect(Array.from(container.querySelectorAll('[data-kind="machine"]')).map((m) => m.getAttribute('data-row'))).toEqual(['build', 'mini', 'data'])
    expect($('look-machine-note', card('build'))!.textContent).toBe(W.HELPER_LINE)
    expect($('look-machine-note', card('mini'))).toBeNull()
    expect($('look-machine-note', card('data'))).toBeNull()
  })

  it('the cards stand closer from three machines, or more than five rows, on', () => {
    const none = { name: '', own: '', askName: true, subs: [] as SubLook[] }
    expect(isMany({ machines: [build()], assistants: [other], computer: none })).toBe(false)
    expect(isMany({ machines: two, assistants: [other], computer: none })).toBe(false)
    expect(isMany({ machines: three, assistants: [], computer: { ...none, askName: false } })).toBe(true)
    expect(isMany({ machines: two, assistants: [other, { ...other, id: MAIN }], computer: { ...none, subs: [{ kind: 'transcripts', done: false }] } })).toBe(true)
    show({ machines: two })
    expect(need('look-finish').hasAttribute('data-many')).toBe(false)
    show({ machines: three, blue: { all: W.setUpAll(3) } })
    expect(need('look-finish').hasAttribute('data-many')).toBe(true)
  })

  it('with machines left, the foot has one blue button for all of them and the way on is the outlined one', () => {
    const c = show({ machines: three, blue: { all: W.setUpAll(3) } })
    expect(need('look-set-up-all').textContent).toBe(W.setUpAll(3))
    expect(need('look-main').classList.contains('lk-second')).toBe(true)
    press(need('look-set-up-all')); press(need('look-main'))
    expect(c.onSetUpAll).toHaveBeenCalledTimes(1)
    expect(c.onOpen).toHaveBeenCalledTimes(1)
  })
})

describe('exactly one button of the page is blue', () => {
  const two = [build(), mach('mini', 'mac-mini', READY, [ses('mobile', 'Mobile app')])]
  const cases: Array<[string, Opt, string]> = [
    ['the way on', { blue: 'open' }, `look-main:${W.OPEN_SESSIONS}`],
    ['a machine\'s own button', { blue: { row: 'build' } }, `look-machine-act:${W.SET_UP}`],
    ['an assistant\'s own button', { blue: { row: OTHER } }, 'look-assistant-act:Sign in'],
    ['the foot\'s button for every machine', { machines: two, blue: { all: W.SET_UP_BOTH } }, `look-set-up-all:${W.SET_UP_BOTH}`],
  ]
  for (const [name, o, want] of cases) {
    it(name, () => {
      show(o)
      expect(blues()).toEqual([want])
    })
  }

  it('a row that runs is not blue while it runs, and neither is a row another one leads', () => {
    show({ machines: [build({ kind: 'working', step: W.STEP_CONNECTING, progress: 0.2 })], blue: { row: 'build' } })
    expect(blues()).toEqual([])
    show({ machines: [build(), mach('mini', 'mac-mini')], blue: { row: 'mini' } })
    expect(blues()).toEqual([`look-machine-act:${W.SET_UP}`])
    expect(inCard('look-machine-act', 'build').classList.contains('lk-pri')).toBe(false)
  })

  it('the card that leads the page is the one named, and only that one', () => {
    show({ lead: OTHER })
    expect(Array.from(container.querySelectorAll('[data-lead]')).map((x) => x.getAttribute('data-testid'))).toEqual([`look-assistant-${OTHER}`])
    show({ lead: 'name' })
    expect(Array.from(container.querySelectorAll('[data-lead]')).map((x) => x.getAttribute('data-testid'))).toEqual(['look-this-computer'])
    show({ lead: '' })
    expect(container.querySelector('[data-lead]')).toBeNull()
  })
})

describe('this computer', () => {
  it('asks for its name, says why, and a session\'s header shows the name as typed', () => {
    const c = show({ name: 'Studio' })
    const field = need('look-computer-name') as HTMLInputElement
    expect(field.value).toBe('Studio')
    expect(field.getAttribute('aria-label')).toBe(W.COMPUTER_NAME_LABEL)
    expect(document.getElementById(field.getAttribute('aria-describedby')!)!.textContent).toBe(W.NAME_LINE)
    expect(field.maxLength).toBe(W.NAME_MAX)
    expect(need('look-name-shown').getAttribute('aria-hidden')).toBe('true')
    expect(need('session-head-part-machine', need('look-name-shown')).textContent).toContain('Studio')
    type(field, 'Studio 2')
    expect(c.onComputerName.mock.calls).toEqual([['Studio 2']])
  })

  it('left empty, the header shows the name it has, and leaving the field puts that name back', () => {
    const c = show({ name: '' })
    expect(need('session-head-part-machine', need('look-name-shown')).textContent).toContain('STUDIO-PC')
    expect(need('look-this-computer-name').textContent).toBe('STUDIO-PC')
    act(() => { need('look-computer-name').focus() })
    act(() => { need('look-computer-name').blur() })
    expect(c.onComputerName.mock.calls).toEqual([['STUDIO-PC']])
  })

  it('Enter in the name is the way on only where the way on is the blue button', () => {
    const c = newCalls()
    show({ machines: [], assistants: [], blue: 'open', lead: 'name' }, c)
    key(need('look-computer-name'), 'Enter')
    expect(c.onOpen).toHaveBeenCalledTimes(1)
    show({ blue: { row: 'build' } }, c)
    key(need('look-computer-name'), 'Enter')
    expect(c.onOpen).toHaveBeenCalledTimes(1)
  })

  it('only the name: the card stands alone, with no machine and no assistant beside it', () => {
    show({ machines: [], assistants: [], blue: 'open', lead: 'name' })
    expect(container.querySelector('.lk-sc')!.hasAttribute('data-solo')).toBe(true)
    expect(container.querySelector('[data-kind="machine"], [data-kind="assistant"]')).toBeNull()
    expect(blues()).toEqual([`look-main:${W.OPEN_SESSIONS}`])
  })

  it('where the name is not asked for, the card shows it and has no field', () => {
    show({ machines: [], askName: false, blue: { row: OTHER }, lead: OTHER })
    expect($('look-computer-name')).toBeNull()
    expect($('look-name-shown')).toBeNull()
    expect(need('look-this-computer-name').textContent).toBe('STUDIO-PC')
    expect(need('look-this-computer').textContent).toContain(W.THIS_COMPUTER)
  })
})

describe('a screen recording that is blocked, and the name System Settings lists', () => {
  it('a blocked one says so and has nothing to press', () => {
    show({ mac: true, subs: [{ kind: 'screen', state: 'blocked' }] })
    expect(need('look-sub-state', need('look-sub-screen')).textContent).toBe(W.BLOCKED)
    expect($('look-sub-act', need('look-sub-screen'))).toBeNull()
  })

  it('the steps name the app by the file name System Settings lists it under', () => {
    show({ mac: true, subs: [{ kind: 'screen', state: 'how' }] })
    expect(need('look-sub-line', need('look-sub-screen')).textContent).toBe(W.screenHow(MAC_FILE_NAME, false))
  })
})

describe('what an assistant\'s press will run, and what it printed', () => {
  it('says it before the press, with the command, and shows the lines of a run that failed', () => {
    show({ assistants: [{ ...other, notes: ['Update downloads a script from example.com and runs it:'], command: 'example update', lines: ['the download stopped'] }] })
    const row = need(`look-assistant-${OTHER}`)
    expect(need('look-assistant-note', row).textContent).toBe('Update downloads a script from example.com and runs it:')
    expect(need('look-assistant-output', row).textContent).toContain('example update')
    expect(need('look-assistant-output', row).textContent).toContain('the download stopped')
    // What a press printed is marked: the page's place is measured without it, and with the command it ran.
    const printed = need('look-assistant-output', row).querySelector('.lk-ac-lines')!
    expect(printed.textContent).toContain('the download stopped')
    expect(printed.textContent).not.toContain('example update')
  })

  it('a row with nothing of the sort shows none of it, as drawn', () => {
    show()
    const row = need(`look-assistant-${OTHER}`)
    expect($('look-assistant-note', row)).toBeNull()
    expect($('look-assistant-output', row)).toBeNull()
  })

  it('offers the other ways to sign in that the row names', () => {
    const c = show({ assistants: [{ ...other, ways: [{ id: 'apiKey', title: 'Use an API key' }] }] })
    press(need('look-assistant-way-apiKey', need(`look-assistant-${OTHER}`)))
    expect(c.onAssistantWay.mock.calls).toEqual([[OTHER, 'apiKey']])
  })
})

describe('an assistant', () => {
  const row = () => need(`look-assistant-${OTHER}`)
  it('shows its own name and mark, its line, version and state, and the saved config that uses it', () => {
    show()
    expect(need('look-assistant-name', row()).textContent).toBe(PROVIDER_NAMES[OTHER as keyof typeof PROVIDER_NAMES])
    expect(row().querySelector('.lk-pmark')!.getAttribute('data-harness')).toBe(OTHER)
    expect(need('look-assistant-line', row()).textContent).toBe('Staging API uses it.')
    expect(need('look-assistant-version', row()).textContent).toBe('0.177.1')
    expect(need('look-assistant-fact', row()).textContent).toBe('Not signed in')
    expect(need('saved-row-part', row()).getAttribute('aria-label')).toBe(W.savedConfig('Staging API'))
    expect(need('saved-row-part', row()).getAttribute('role')).toBe('img')
    expect(row().getAttribute('data-state')).toBe('open')
  })

  it('its button calls for it; while it runs the button cannot be pressed and the word beside it stops it', () => {
    const c = newCalls()
    show({}, c)
    press(need('look-assistant-act', row()))
    expect(c.onAssistant.mock.calls).toEqual([[OTHER]])
    show({ assistants: [{ ...other, action: { word: 'Signing in', busy: true, stop: 'Cancel' }, progress: 0.25 }], blue: { row: OTHER } }, c)
    expect(need('look-assistant-act', row()).getAttribute('aria-disabled')).toBe('true')
    press(need('look-assistant-act', row()))
    expect(c.onAssistant).toHaveBeenCalledTimes(1)
    expect(need('look-assistant-stop', row()).textContent).toBe('Cancel')
    press(need('look-assistant-stop', row()))
    expect(c.onAssistantStop.mock.calls).toEqual([[OTHER]])
    expect(need('look-assistant-progress', row()).querySelector('i')!.style.getPropertyValue('--f')).toBe('0.25')
    expect(row().getAttribute('data-state')).toBe('running')
    expect(blues()).toEqual([])
  })

  it('while it signs in, with no figure for how far, the app\'s waiting line stands at the foot of the card', () => {
    show({ assistants: [{ ...other, action: { word: 'Signing in', busy: true, stop: 'Cancel' } }] })
    const wait = need('look-assistant-wait', row())
    expect(wait.getAttribute('data-wait-form')).toBe('edge')
    expect(wait.closest('.lk-arow-run')).not.toBeNull()
    expect(wait.querySelector('.wt-edge')).not.toBeNull()
    expect($('look-assistant-progress', row())).toBeNull()
  })

  it('done, it is ticked and has no button', () => {
    show({ assistants: [{ ...other, done: true }], blue: 'open' })
    expect($('look-assistant-act', row())).toBeNull()
    expect(need('look-assistant-done', row()).getAttribute('aria-label')).toBe(W.DONE)
    expect(row().getAttribute('data-state')).toBe('done')
  })

  it('every assistant is drawn the same way: the view reads its mark and name from its own entry', () => {
    show({ assistants: [{ ...other, id: MAIN }, other], blue: 'open' })
    const rows = Array.from(container.querySelectorAll<HTMLElement>('[data-kind="assistant"]'))
    expect(rows.map((r) => r.getAttribute('data-row'))).toEqual([MAIN, OTHER])
    const shape = (r: HTMLElement) => Array.from(r.querySelectorAll('[data-testid]')).map((x) => x.getAttribute('data-testid'))
    expect(shape(rows[0])).toEqual(shape(rows[1]))
    expect(need('look-assistant-name', rows[0]).textContent).toBe(PROVIDER_NAMES[MAIN as keyof typeof PROVIDER_NAMES])
  })
})

describe('the small rows under this computer', () => {
  const sub = (kind: string) => need(`look-sub-${kind}`)
  it('Transcripts: OK calls once, and done it is ticked', () => {
    const c = newCalls()
    show({ subs: [{ kind: 'transcripts', done: false }] }, c)
    expect(sub('transcripts').textContent).toContain(W.TRANSCRIPTS_TITLE)
    expect(need('look-sub-line', sub('transcripts')).textContent).toBe(W.TRANSCRIPTS_LINE)
    expect(need('look-sub-act', sub('transcripts')).textContent).toBe(W.OK)
    press(need('look-sub-act', sub('transcripts')))
    expect(c.onTranscriptsOk).toHaveBeenCalledTimes(1)
    show({ subs: [{ kind: 'transcripts', done: true }] }, c)
    expect($('look-sub-act', sub('transcripts'))).toBeNull()
    expect(need('look-sub-done', sub('transcripts')).getAttribute('aria-label')).toBe(W.DONE)
    expect(need('look-sub-line', sub('transcripts')).textContent).toBe(W.TRANSCRIPTS_DONE)
  })

  it('old logs: Delete asks once more in its place, with the size; nothing is deleted before the second press', () => {
    const c = show({ subs: [{ kind: 'logs', size: '212 MB', state: 'open' }] })
    expect(need('look-sub-fact', sub('logs')).textContent).toBe('212 MB')
    expect(need('look-sub-act', sub('logs')).textContent).toBe(W.DELETE)
    press(need('look-sub-act', sub('logs')))
    expect(c.onLogsDelete).not.toHaveBeenCalled()
    expect(sub('logs').getAttribute('data-state')).toBe('confirm')
    expect(need('look-sub-act', sub('logs')).textContent).toBe(W.deleteSize('212 MB'))
    expect(need('look-sub-cancel', sub('logs')).textContent).toBe(W.CANCEL)
    press(need('look-sub-act', sub('logs')))
    expect(c.onLogsDelete).toHaveBeenCalledTimes(1)
    expect(sub('logs').getAttribute('data-state')).toBe('open')
  })

  it('old logs: Cancel and Escape take the question back, and nothing is deleted', () => {
    const c = show({ subs: [{ kind: 'logs', size: '212 MB', state: 'open' }] })
    press(need('look-sub-act', sub('logs')))
    press(need('look-sub-cancel', sub('logs')))
    expect(need('look-sub-act', sub('logs')).textContent).toBe(W.DELETE)
    press(need('look-sub-act', sub('logs')))
    key(need('look-sub-act', sub('logs')), 'Escape')
    expect(need('look-sub-act', sub('logs')).textContent).toBe(W.DELETE)
    expect($('look-sub-cancel', sub('logs'))).toBeNull()
    expect(c.onLogsDelete).not.toHaveBeenCalled()
  })

  it('old logs: while they are deleted the row says so with how far, and after it says Deleted, ticked', () => {
    const c = newCalls()
    show({ subs: [{ kind: 'logs', size: '212 MB', state: 'deleting', progress: 0.3 }] }, c)
    expect(need('look-sub-line', sub('logs')).textContent).toBe(W.deletingSize('212 MB'))
    expect(need('look-sub-act', sub('logs')).textContent).toBe(W.DELETING)
    expect(need('look-sub-act', sub('logs')).getAttribute('aria-disabled')).toBe('true')
    press(need('look-sub-act', sub('logs')))
    expect(c.onLogsDelete).not.toHaveBeenCalled()
    expect(need('look-sub-progress', sub('logs')).querySelector('i')!.style.getPropertyValue('--f')).toBe('0.3')
    show({ subs: [{ kind: 'logs', size: '212 MB', state: 'done' }] }, c)
    expect(need('look-sub-fact', sub('logs')).textContent).toBe(W.DELETED)
    expect(need('look-sub-line', sub('logs')).textContent).toBe(W.LOGS_DONE)
    expect($('look-sub-act', sub('logs'))).toBeNull()
    expect($('look-sub-done', sub('logs'))).not.toBeNull()
  })

  it('old logs: with no figure for how far, the waiting line stands where the measured one does', () => {
    show({ subs: [{ kind: 'logs', size: '212 MB', state: 'deleting' }] })
    expect(need('look-sub-wait', sub('logs')).closest('.lk-arow-run')).not.toBeNull()
  })

  it('a Mac\'s screen recording: Allow, then Open System Settings, then Quit and reopen, each calling its own step; allowed, it is ticked', () => {
    const c = newCalls()
    const at = (state: 'open' | 'how' | 'reopen' | 'done') => show({ mac: true, subs: [{ kind: 'screen', state }] }, c)
    at('open')
    expect(need('look-sub-line', sub('screen')).textContent).toBe(W.SCREEN_LINE)
    expect(need('look-sub-state', sub('screen')).textContent).toBe(W.NOT_ALLOWED)
    expect(need('look-sub-act', sub('screen')).textContent).toBe(W.ALLOW)
    press(need('look-sub-act', sub('screen')))
    at('how')
    expect(need('look-sub-act', sub('screen')).textContent).toBe(W.OPEN_SETTINGS)
    expect(need('look-sub-state', sub('screen')).textContent).toBe(W.NOT_ALLOWED)
    press(need('look-sub-act', sub('screen')))
    at('reopen')
    expect(need('look-sub-act', sub('screen')).textContent).toBe(W.QUIT_REOPEN)
    press(need('look-sub-act', sub('screen')))
    expect(c.onScreen.mock.calls).toEqual([['allow'], ['settings'], ['reopen']])
    at('done')
    expect($('look-sub-act', sub('screen'))).toBeNull()
    expect($('look-sub-state', sub('screen'))).toBeNull()
    expect($('look-sub-done', sub('screen'))).not.toBeNull()
    expect(need('look-sub-line', sub('screen')).textContent).toBe(W.SCREEN_LINE)
  })
})

describe('page 2 for a screen reader and the keys', () => {
  it('the heading names the list, and every row is an item of it', () => {
    show({ subs: [{ kind: 'transcripts', done: false }] })
    const list = container.querySelector('.lk-sc')!
    expect(need('look-finish-heading').tagName).toBe('H1')
    expect(need('look-finish-heading').textContent).toBe(W.FINISH_HEADING)
    expect(list.getAttribute('role')).toBe('list')
    expect(document.getElementById(list.getAttribute('aria-labelledby')!)).toBe(need('look-finish-heading'))
    expect(Array.from(container.querySelectorAll('.lk-nrow')).every((r) => r.getAttribute('role') === 'listitem')).toBe(true)
    expect(Array.from(container.querySelectorAll('.lk-nrow')).map((r) => r.getAttribute('data-row'))).toEqual(['build', OTHER, 'name', 'transcripts'])
  })

  it('a machine\'s line is a status its button is described by; the helper\'s mark and the waiting sessions have names', () => {
    show()
    const line = inCard('look-machine-line')
    expect(line.getAttribute('role')).toBe('status')
    expect(inCard('look-machine-act').getAttribute('aria-describedby')).toBe(line.id)
    expect(inCard('look-machine-name').getAttribute('aria-describedby')).toBe(line.id)
    expect(inCard('look-machine-name').getAttribute('aria-label')).toBe(W.MACHINE_NAME_LABEL)
    expect(inCard('look-helper-mark').getAttribute('aria-label')).toBe(W.THE_HELPER)
    expect(inCard('look-machine-sessions').getAttribute('role')).toBe('list')
    expect(inCard('look-machine-sessions').getAttribute('aria-label')).toBe(W.SESSIONS_WAIT)
    expect(waiting().map((c) => c.getAttribute('aria-label'))).toEqual([expect.stringContaining('Search index'), expect.stringContaining('Deploy scripts')])
  })

  it('two machines never share a line\'s id', () => {
    show({ machines: [build(), mach('mini', 'mac-mini')] })
    const ids = Array.from(container.querySelectorAll('[id]')).map((x) => x.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('Tab goes through the machines, the assistants, this computer\'s name and rows, then Back and the way on', () => {
    show({ machines: [build({ kind: 'key' }), mach('mini', 'mac-mini')], subs: [{ kind: 'logs', size: '212 MB', state: 'open' }], blue: { all: W.SET_UP_BOTH } })
    expect(stops()).toEqual([
      'build/look-machine-name', 'build/look-machine-key', 'build/look-machine-browse', 'build/look-machine-act',
      'mini/look-machine-name', 'mini/look-machine-act',
      `${OTHER}/look-assistant-act`,
      'name/look-computer-name', 'logs/look-sub-act',
      'foot/look-back', 'foot/look-set-up-all', 'foot/look-main',
    ])
    expect(container.querySelector('[tabindex]:not([tabindex="-1"]):not([tabindex="0"])')).toBeNull()
  })

  it('Back, the dots and the way on are as on page 1; no Back where there is no page before', () => {
    const c = show()
    expect(need('look-back').textContent).toBe(W.BACK)
    press(need('look-back'))
    expect(c.onBack).toHaveBeenCalledTimes(1)
    expect(need('look-dots').getAttribute('aria-label')).toBe(W.pageOf(2, 2))
    expect(need('look-main').textContent).toBe(W.OPEN_SESSIONS)
    show({ back: false })
    expect($('look-back')).toBeNull()
  })

  it('with everything done the heading says so and the way on is the blue button', () => {
    show({ heading: W.ALL_SET, machines: [build({ kind: 'done', did: 'm1' })], assistants: [{ ...other, done: true }], blue: 'open', lead: '' })
    expect(need('look-finish-heading').textContent).toBe(W.ALL_SET)
    expect(blues()).toEqual([`look-main:${W.OPEN_SESSIONS}`])
  })

  it('the view never reaches for the bridge', () => {
    const c = show({ machines: [build({ kind: 'password' }), mach('mini', 'mac-mini', { kind: 'done', did: 'm1' })], subs: [{ kind: 'logs', size: '212 MB', state: 'open' }] })
    press(inCard('look-machine-act')); press(need('look-main')); press(need('look-sub-act'))
    expect(c.onOpen).toHaveBeenCalledTimes(1)
    expect(bridge).toEqual([])
  })
})

describe('a field that appears leaves the keyboard where it is while you type in another one', () => {
  const asking = (id: string, name: string): MachineLook => ({ ...mach(id, name, { kind: 'working', step: W.STEP_CONNECTING }), question: { kind: 'password', again: false }, canStop: true })
  const secret = (id: string) => inCard('look-machine-secret', id) as HTMLInputElement

  it('with two machines asking, the first keeps the keyboard and what was typed, and Enter sends it to that machine only', () => {
    const c = newCalls()
    show({ machines: [asking('build', 'build-server'), mach('mini', 'mac-mini')] }, c)
    type(secret('build'), 'half')
    expect(document.activeElement).toBe(secret('build'))
    show({ machines: [asking('build', 'build-server'), asking('mini', 'mac-mini')] }, c)
    expect(document.activeElement).toBe(secret('build'))
    expect(secret('build').value).toBe('half')
    key(secret('build'), 'Enter')
    expect(c.onAnswer.mock.calls).toEqual([['build', 'half']])
    expect(secret('mini').value).toBe('')
  })

  it('a name being typed keeps the keyboard when a password is asked', () => {
    show({ machines: [build()] })
    const name = inCard('look-machine-name') as HTMLInputElement
    name.focus()
    show({ machines: [asking('build', 'build-server')] })
    expect(document.activeElement).toBe(name)
  })

  it('once the field just sent is gone, the next one that waits takes the keyboard', () => {
    const c = newCalls()
    show({ machines: [asking('build', 'build-server'), asking('mini', 'mac-mini')] }, c)
    expect(document.activeElement).toBe(secret('build'))
    type(secret('build'), 'first')
    key(secret('build'), 'Enter')
    show({ machines: [mach('build', 'build-server', { kind: 'working', step: W.STEP_CONNECTING }), asking('mini', 'mac-mini')] }, c)
    expect(document.activeElement).toBe(secret('mini'))
  })

  it('a field that goes without being sent hands the keyboard to no other field', () => {
    show({ machines: [asking('build', 'build-server'), asking('mini', 'mac-mini')] })
    type(secret('build'), 'hal')
    show({ machines: [mach('build', 'build-server', { kind: 'silent' }), asking('mini', 'mac-mini')] })
    expect(document.activeElement).not.toBe(secret('mini'))
  })
})
