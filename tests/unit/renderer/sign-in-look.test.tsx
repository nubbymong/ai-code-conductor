// @vitest-environment jsdom
/**
 * The look of the sign-in as the approved "Codex sign-in" drawing has it
 * (2.2.0): the places, sizes and colours jsdom can read, one case each. The
 * pictures of every state are the other check.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import {
  account, mountPage, pa, press, q, setup, show, snap, unmountAll,
} from './sign-in-page-harness'
import type { SignInRun } from '../../../src/renderer/stores/signInRunStore'
import { SignInRunView, type SignInRunViewProps } from '../../../src/renderer/components/accounts/sign-in/SignInRunView'
import { SignInWays, type SignInWaysProps } from '../../../src/renderer/components/accounts/sign-in/SignInWays'
import { SignInGo } from '../../../src/renderer/components/accounts/sign-in/SignInGo'
import { SignInWindow } from '../../../src/renderer/components/accounts/sign-in/SignInWindow'
import { KeyStep } from '../../../src/renderer/components/accounts/sign-in/KeyStep'
import { NamedStep } from '../../../src/renderer/components/accounts/sign-in/NamedStep'
import { DateField } from '../../../src/renderer/components/DateField'
import { RadioRows } from '../../../src/renderer/components/accounts/sign-in/parts'

const none = () => {}
let own: { root: Root; box: HTMLElement } | null = null
function draw(node: React.ReactElement): void {
  if (!own) {
    const box = document.createElement('div')
    document.body.appendChild(box)
    own = { box, root: createRoot(box) }
  }
  act(() => { own!.root.render(node) })
}
afterEach(() => {
  if (own) { act(() => { own!.root.unmount() }); own.box.remove(); own = null }
  unmountAll()
})

const run = (over: Partial<SignInRun> = {}): SignInRun => ({
  id: 'run-look', providerId: 'codex', kind: 'add', accountId: 'acct-1', method: 'browser', state: 'waiting', lines: [], phase: null, why: null,
  keyGone: false, choice: null, notCarriedOver: 0, separate: false, askedFor: null, markFailed: null, takenUp: false, adding: false, ...over,
})
const view = (over: Partial<SignInRun> = {}, props: Partial<SignInRunViewProps> = {}) => draw(
  <SignInRunView
    run={run(over)} providerName="Codex" name="Codex 3" retryOff={null} canTryAgain note={null} named={null}
    onCancel={none} onRetry={none} onOtherWay={none} onKey={none} onField={none} onOpen={none} onClose={none} {...props}
  />,
)
const ways = (props: Partial<SignInWaysProps> = {}) => draw(
  <SignInWays
    providerId="codex" methods={['browser', 'device', 'apiKey']} chosen="browser" onChoose={none}
    experimental={(m) => m === 'device'} none="No way here." {...props}
  />,
)
const cls = (id: string) => q(id)!.className
const css = (el: Element) => (el as HTMLElement).style
const ADDRESS = 'https://auth.example.com/authorize?state=abcdefghijklmnopqrstuvwxyz0123456789'
const open = () => act(() => { q('sign-in-details')!.click() })

describe('1: the waiting block', () => {
  it.each([
    ['starting', { state: 'starting' }, 'sign-in-wait'],
    ['waiting', { lines: [ADDRESS] }, 'sign-in-wait'],
    ['checking', { state: 'checking' }, 'sign-in-wait'],
    ['moving', { state: 'moving' }, 'sign-in-wait'],
    ['stopping', { state: 'stopping' }, 'sign-in-stopping'],
    ['signed in', { state: 'done' }, 'sign-in-done'],
  ] as [string, Partial<SignInRun>, string][])('%s: a 230 px line in the middle and the word under it', (_name, over, id) => {
    view(over)
    // The part's centred form; its measures are the stylesheet's (waiting.test.tsx).
    expect(cls(id).split(' ')).toContain('wt--mid')
  })

  it('failed: the red line is as wide as the waiting line', () => {
    view({ state: 'failed' })
    const line = q('sign-in-failed')!.querySelector('span')!
    expect(line.className).toContain('w-[230px]')
    expect(line.className).toContain('mx-auto')
  })
})

describe('5: the marks after a way', () => {
  it('are one neutral outline pill, 16 px high', () => {
    ways({ recorded: 'browser' })
    const pills = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="sign-in-way-pill"]'))
    expect(pills.map((p) => p.textContent)).toEqual(['Used before', 'Experimental'])
    for (const p of pills) {
      // The wrapper sets the line and weight of the pill in it: 16 px high.
      for (const part of ['[&>span]:leading-3', '[&>span]:font-normal']) expect(p.className, part).toContain(part)
      expect(css(p.firstElementChild!).color).toBe('var(--text-muted)')
    }
  })
})

describe('6: the row chosen', () => {
  it('is the one drawn bright, with a 14 px tick', () => {
    ways()
    const [on, off] = [q('sign-in-way-browser')!, q('sign-in-way-device')!]
    expect(css(on).color).toBe('var(--text-primary)')
    expect(css(off).color).toBe('var(--text-secondary)')
    expect(css(on.firstElementChild!).color).toBe('var(--text-primary)')
    expect(css(off.firstElementChild!).color).toBe('var(--text-muted)')
    const tick = on.querySelector(':scope > svg')!
    expect(tick.getAttribute('width')).toBe('14')
    expect(tick.getAttribute('stroke-width')).toBe('2.2')
  })

  it('and both answers are bright while the question waits for one', () => {
    draw(<RadioRows group="who" label="Which" chosen={null} onChoose={none} rows={[{ key: 'same', title: 'Same' }, { key: 'different', title: 'Other' }]} />)
    expect(css(q('sign-in-who-same')!).color).toBe('var(--text-primary)')
    expect(css(q('sign-in-who-different')!).color).toBe('var(--text-primary)')
  })
})

describe('7: the ways before an account is chosen', () => {
  it('step back in parts, never as one faded box', () => {
    ways({ dimmed: true })
    const row = q('sign-in-way-browser')!
    expect(css(q('sign-in-way')!).opacity).toBe('')
    expect(css(row).color).toBe('var(--text-secondary)')
    expect(css(row.firstElementChild!).opacity).toBe('0.72')
    expect(css(row.querySelector('[data-row-title]')!).opacity).toBe('0.72')
    expect(css(row.querySelector('[data-row-sub]')!).opacity).toBe('0.9')
    expect(row.querySelector(':scope > svg')!.getAttribute('stroke')).toBe('var(--text-muted)')
  })
})

describe('8: the buttons', () => {
  const OUTLINE = 'var(--border-strong)'
  it('in the bar: 32 px, the second one outlined, a way back in words alone', () => {
    view({ lines: [ADDRESS] })
    for (const id of ['sign-in-cancel', 'sign-in-open']) {
      for (const part of ['h-8', 'px-3.5', 'rounded-[7px]', 'font-medium']) expect(cls(id), `${id} ${part}`).toContain(part)
    }
    const quiet = (id: string) => {
      expect(q(id)!.getAttribute('style'), id).not.toContain(OUTLINE)
      expect(css(q(id)!).color, id).toBe('var(--text-secondary)')
    }
    expect(q('sign-in-open')!.getAttribute('style')).toContain(OUTLINE)
    quiet('sign-in-cancel')
    view({ state: 'failed' })
    expect(cls('sign-in-retry')).toContain('h-8')
    expect(q('sign-in-retry')!.getAttribute('style')).not.toContain(OUTLINE)
    quiet('sign-in-other-way')
  })

  it('in the window: the dialog\'s size', async () => {
    mountPage()
    pa.beginSetup.mockResolvedValue({ ok: true, accountId: 'acc-new' })
    pa.signIn.mockImplementation(() => new Promise(() => {}))
    draw(<SignInWindow providerId="codex" open={{ kind: 'add', method: 'browser' }} onClose={none} />)
    await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve() })
    expect(cls('sign-in-cancel')).toContain('h-9')
  })
})

describe('10: Show', () => {
  it('is a link in the brand colour, not a grey button', () => {
    draw(<SignInGo label="Sign in" why="Codex 3 is signing in" onShow={none} onGo={none} />)
    expect(cls('sign-in-show')).toContain('hover:underline')
    expect(cls('sign-in-show')).not.toContain('h-7')
    expect(css(q('sign-in-show')!).color).toBe('var(--brand)')
    view({ state: 'failed' }, { retryOff: { line: 'Codex 3 is signing in', onShow: none } })
    expect(cls('sign-in-show')).toContain('hover:underline')
  })
})

describe('4 and 9: the foot of a form', () => {
  it('says why at the left of its button, in one row', () => {
    draw(<SignInGo label="Sign in" why="Choose an account first" onGo={none} />)
    const row = q('sign-in-continue')!.parentElement!
    expect(row.className).toContain('flex items-center')
    const why = row.firstElementChild!
    expect(why.contains(q('sign-in-why'))).toBe(true)
    expect(why.className).toContain('flex-1')
    expect(why.className).toContain('min-w-0')
    expect(cls('sign-in-continue')).toContain('shrink-0')
  })

  it('and the head and rows are the drawing\'s size', () => {
    view()
    expect(q('sign-in-head')!.querySelector('svg')!.getAttribute('width')).toBe('36')
    ways()
    expect(cls('sign-in-way-browser')).toContain('py-1 ')
    expect(q('sign-in-way-browser')!.querySelector('[data-row-title]')!.className).toContain('leading-[18px]')
  })
})

describe('11: the device code', () => {
  it('sits in a 230 px box with an outlined Copy', () => {
    view({ method: 'device', lines: ['https://auth.example.com/d', 'ABCD-EFGH'] })
    expect(cls('sign-in-code-box')).toContain('w-[230px]')
    expect(cls('sign-in-code-box')).toContain('mx-auto')
    for (const part of ['h-6', 'px-2', 'rounded-[6px]', 'border']) expect(cls('sign-in-copy'), part).toContain(part)
    // One height with and without the code, so nothing under it moves when the code comes.
    expect(cls('sign-in-code-box')).toContain(' h-[58px]')
  })

  it.each([
    ['with the code to type elsewhere, the words over the address stay and a reader is told', { method: 'device', lines: ['https://auth.example.com/d', 'ABCD-EFGH'] }, 'Enter it at', 'Still waiting for you: Enter it at'],
    ['while the code is fetched, they turn late', { method: 'device' }, 'Still waiting for you', 'Still waiting for you'],
    ['in the browser, they turn late', { lines: [ADDRESS] }, 'Still waiting for you', 'Still waiting for you'],
    ['taken up from the list, with no code to show, they turn late', { method: 'device', takenUp: true }, 'Still waiting for you', 'Still waiting for you'],
  ] as [string, Partial<SignInRun>, string, string][])('after a minute: %s', (_name, over, word, read) => {
    vi.useFakeTimers()
    try {
      view(over)
      act(() => { vi.advanceTimersByTime(61_000) })
      const onScreen = q('sign-in-wait')!.querySelectorAll('.wt-w')
      expect(onScreen).toHaveLength(1)
      expect(onScreen[0].textContent).toBe(word)
      // Two elements only where they say different things, and a reader meets one of them.
      expect(onScreen[0].getAttribute('aria-hidden')).toBe(word === read ? null : 'true')
      expect(q('sign-in-wait')!.querySelector('output')!.textContent).toBe(read)
      // The seconds count beside a word that turned late, never in the middle of a sentence.
      expect(q('sign-in-wait')!.querySelector('.wt-sec') !== null).toBe(word !== 'Enter it at')
    } finally { vi.useRealTimers() }
  })
})

describe('the wait for a key being checked', () => {
  it('turns late as any other, and says nothing of the user', () => {
    vi.useFakeTimers()
    try {
      view({ method: 'apiKey', lines: ['checking'] })
      act(() => { vi.advanceTimersByTime(6_000) })
      expect(q('sign-in-wait')!.querySelector('output')!.textContent).toBe('Still checking the key')
      act(() => { vi.advanceTimersByTime(60_000) })
      expect(q('sign-in-wait')!.querySelector('output')!.textContent).toBe('Still checking the key')
    } finally { vi.useRealTimers() }
  })
})

describe('12: the address line', () => {
  it('keeps its place before the code has come', () => {
    view({ method: 'device' })
    expect(cls('sign-in-address')).toContain('min-h-5')
    // Close under the words it ends, not in the middle between them and the buttons.
    expect(cls('sign-in-address')).toContain('-mt-3')
    expect(q('sign-in-address')!.textContent).toBe('')
  })
})

describe('13: the opened Details', () => {
  it('cuts each line, holds Copy address inside the box, and brightens its own name', () => {
    view({ lines: ['Open this link:', ADDRESS] })
    open()
    const lines = Array.from(q('sign-in-output')!.querySelectorAll('span'))
    expect(lines).toHaveLength(2)
    for (const line of lines) expect(line.className).toContain('truncate')
    expect(lines[1].getAttribute('title')).toBe(ADDRESS)
    expect(q('sign-in-output')!.textContent).toBe(`Open this link:\n${ADDRESS}`)
    expect(q('sign-in-output-box')!.contains(q('sign-in-copy-address'))).toBe(true)
    expect(css(q('sign-in-copy-address')!).color).toBe('var(--brand)')
    expect(css(q('sign-in-details')!).color).toBe('var(--text-secondary)')
  })
})

describe('14: no way to sign in', () => {
  it('is said in the list\'s own box', () => {
    ways({ methods: [] })
    for (const part of ['rounded-[9px]', 'border', 'px-3', 'text-balance']) expect(cls('sign-in-no-way'), part).toContain(part)
    expect(css(q('sign-in-no-way')!).color).toBe('var(--text-primary)')
  })
})

describe('15: files left behind', () => {
  it('is said in the secondary colour', () => {
    view({ state: 'left', notCarriedOver: 3 })
    expect(css(q('sign-in-left')!).color).toBe('var(--text-secondary)')
  })
})

describe('16: the buttons under a form', () => {
  it('stand at its right; under a wait they are centred', () => {
    draw(<KeyStep providerName="Codex" sentence={null} keyGone={false} onKey={none} onField={none} onCancel={none} />)
    expect(q('sign-in-cancel')!.parentElement!.className).toContain('justify-end')
    draw(<NamedStep name="Codex 2" onName={none} colourKey="rose" onColour={none} usedBy={new Map()} theme="dark" error={null} onFinish={none} onDiscard={none} />)
    expect(q('sign-in-finish')!.parentElement!.className).toContain('justify-end')
    view({ lines: [ADDRESS] })
    expect(q('sign-in-cancel')!.parentElement!.className).toContain('justify-center')
  })
})

describe('18: another person signed in', () => {
  it('is said under the name, and what stays as it was is its hover', async () => {
    mountPage(snap({ accounts: [account('acc-work', 'id-work', { isProviderDefault: true, lastKnownAuthState: 'signed-out' })] }), { 'acc-work': { status: 'not-signed-in', buckets: [] } } as never)
    pa.signInAgain.mockImplementation(async () => {
      show({ pendingSetups: [setup('acc-sep', { state: 'credentials-written' })] })
      return { ok: true, state: 'signed-in', separateAccountId: 'acc-sep' }
    })
    await press('accounts-context-all')
    await act(async () => { document.querySelector<HTMLElement>('[data-testid="accounts-card-sign-in-now"]')!.click() })
    await press('sign-in-who-same')
    await press('sign-in-continue')
    const said = q('sign-in-another')!
    expect(q('sign-in-head')!.contains(said)).toBe(true)
    expect(said.getAttribute('title')).toBe('Work stays as it is.')
    for (const part of ['text-[13px]', 'font-medium']) expect(said.className, part).toContain(part)
    expect(css(said).color).toBe('var(--text-primary)')
  })
})

describe('19: the window at rest', () => {
  it('says which assistant it signs in, with its mark', () => {
    mountPage()
    draw(<SignInWindow providerId="codex" open={{ kind: 'add' }} onClose={none} />)
    expect(q('sign-in-head-name')!.textContent).toBe('Codex')
    expect(q('sign-in-head')!.querySelector('[data-harness="codex"] svg')).not.toBeNull()
  })
})

describe('20: the throwaway day', () => {
  it('has room for its placeholder', () => {
    draw(<DateField value={undefined} onChange={none} label="The day" />)
    expect(q('date-field-text')!.parentElement!.className).toContain('w-[148px]')
  })
})

describe('21: a failure sentence', () => {
  it('is balanced over its lines', () => {
    view({ state: 'failed' })
    expect(cls('sign-in-failed-why')).toContain('text-balance')
    expect(cls('sign-in-failed')).toContain('gap-3')
  })
})

describe('22: the form and its parts', () => {
  it('the form and its ways are one section, the heading medium, the icons 16 px', async () => {
    mountPage()
    await press('accounts-add')
    await press('accounts-add-provider-codex')
    expect(q('accounts-add-form')!.contains(q('accounts-add-ways'))).toBe(true)
    const heading = q('sign-in-ways')!.firstElementChild!
    expect(heading.className).toContain('font-medium')
    const icon = q('sign-in-way-browser')!.firstElementChild!.querySelector('svg')!
    expect(icon.getAttribute('width')).toBe('16')
    expect(icon.getAttribute('stroke-width')).toBe('1.6')
  })

  it('the line above Details runs to the edges', () => {
    view({ lines: [ADDRESS] })
    const box = q('sign-in-details')!.parentElement!
    expect(box.className).toContain('-mx-4')
    expect(box.className).toContain('px-4')
  })
})

describe('23: the card being added', () => {
  it('says the figure the finished card will say', () => {
    mountPage(snap({ pendingSetups: [setup('acc-a')] }))
    expect(q('accounts-pending-card')!.textContent).toContain('No session')
    expect(q('accounts-pending-card')!.textContent).not.toContain('No reading')
  })
})
