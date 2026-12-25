// @vitest-environment jsdom
//
// 2.1.3-beta.42 (lane MACP41, stage 8, #814): the Machines page shows what each machine is missing, as the approved mockup "Machine
// setup and Left running" v1 draws it (its section 3): in the bar of a machine that has something missing, one section, Setup, with
// one row for each missing setting (what it is for, its state, one action, then the exact place on that machine as a path); one quiet
// line, Works, for what works; and on that machine's card one count, "N to set up", that opens the bar at Setup. A machine with
// nothing missing has none of it. Rows come from the readings stage 7 keeps and the table of needs (shared/machine-setup-rows.ts).
//
// PURE: the real page over a fake window.electronAPI.machines, no IPC. The bar's width (352 px) and the one-column page (under
// 600 px) are what the page sets; jsdom has no layout, so "nothing clips" is shown by what draws the text: no truncating or hidden
// overflow on a state or a path, which wrap.
import React, { act } from 'react'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { EMPTY_REACH_VIEW, type ReachView } from '../../../src/shared/reach-view'
import { $, $$, click, fakeWidth, flush, install, machine, mount, remoteState, unmount, visible } from './machines-harness'

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { resetHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')
const { applyReachView, _resetReachForTest } = await import('../../../src/renderer/stores/reachStore')

const MAC = machine({
  did: 'm'.repeat(32), label: 'mac-studio', name: 'mac-studio (dev@mac-studio.lan:22)', target: 'dev@mac-studio.lan:22', kind: 'macos', os: 'macOS 27.2.1', arch: 'arm64',
  claudeVersion: '2.1.353', setup: { system: 'mac', desktop: 'missing', sleep: 'missing', sleepSeconds: 600 },
} as never)
const WIN = machine({
  did: 'w'.repeat(32), label: 'office-pc', target: 'dev@office-pc.lan:22', kind: 'windows', os: 'Windows 11', arch: 'x86-64',
  setup: { system: 'windows', sshStart: 'fine', sleep: 'fine' },
} as never)
const LIN = machine({ did: 'l'.repeat(32), label: 'build-box', setup: { system: 'linux', sleep: 'not-read' } } as never)
const page = () => <MachinesPage active />
const cardOf = (name: string) => $$('remote-machine').find((c) => c.querySelector('[data-testid="remote-machine-name"]')?.textContent === name) as HTMLElement
const within = (el: Element | null, id: string) => el?.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
const rows = () => $$('machines-bar-setup-row')
const rowOf = (need: string) => rows().find((r) => r.dataset.need === need) as HTMLElement

beforeEach(() => { resetHostAccountsStore(); _resetReachForTest() })
afterEach(() => { unmount(); vi.restoreAllMocks(); _resetReachForTest() })

describe('a machine with something missing: its card says how many, its bar says what', () => {
  it('the Mac: "2 to set up" on its card, and a Setup section of two rows leading its bar', async () => {
    install({ remote: remoteState([MAC, WIN]) })
    await mount(page())
    expect(visible(within(cardOf('mac-studio'), 'remote-machine-setup'))).toBe('2 to set up')
    await click(cardOf('mac-studio'))
    const bar = $('machines-bar-remote') as HTMLElement
    const section = within(bar, 'machines-bar-setup') as HTMLElement
    expect(section).toBeTruthy()
    expect(visible(within(section, 'machines-bar-setup-title'))).toBe('Setup 2')
    // It leads the bar: the first section there is, before the name and address.
    expect(bar.querySelector('section')).toBe(section)
    expect(rows().map((r) => r.dataset.need)).toEqual(['mac.image-paste', 'mac.stay-awake'])
  })

  it('a row is what it is for, its state, its action, then the place as a path with its last step strong', async () => {
    install({ remote: remoteState([MAC]) })
    await mount(page())
    await click(cardOf('mac-studio'))
    const paste = rowOf('mac.image-paste')
    expect(visible(within(paste, 'machines-bar-setup-name'))).toBe('Image paste')
    expect(within(paste, 'machines-bar-setup-name')?.getAttribute('title')).toBe('Image paste and Snap')
    expect(visible(within(paste, 'machines-bar-setup-state'))).toBe('Nobody signed in')
    expect(visible(within(paste, 'machines-bar-setup-check'))).toBe('Check again')
    const places = [...paste.querySelectorAll('[data-testid="machines-bar-setup-path"]')]
    expect(places.map((p) => visible(p))).toEqual(["Mac's own screen Sign in", 'System Settings Users & Groups Automatically log in as'])
    expect(places[1].getAttribute('title')).toBe('Not with FileVault on, on a managed Mac, or with an Apple Account password')
    expect(visible(within(paste, 'machines-bar-setup-lead'))).toBe('After a restart')
    // The last step is the strong one.
    const last = places[0].querySelectorAll('[data-testid="machines-bar-setup-step"]')
    expect(last).toHaveLength(2)
    expect((last[1] as HTMLElement).dataset.last).toBe('true')
    expect((last[0] as HTMLElement).dataset.last).toBe('false')
    const awake = rowOf('mac.stay-awake')
    // The Check kept 10 minutes for this Mac and the row does not say them: that timer is not when a Mac sleeps (review of stage 8, MINOR 1).
    expect(visible(within(awake, 'machines-bar-setup-state'))).toBe('Sleeps when idle')
    // Both routes are drawn (review of stage 8, MINOR 3): the desktop's, and a laptop's with its own lead; the laptop's switch is named in
    // its hover, and the desktop's path carries no hover about a laptop.
    const awakePaths = [...awake.querySelectorAll('[data-testid="machines-bar-setup-path"]')]
    expect(awakePaths.map((p) => visible(p))).toEqual(['System Settings Energy Prevent automatic sleeping when the display is off', 'System Settings Battery Options'])
    expect(awakePaths[0].getAttribute('title')).toBeNull()
    expect(awakePaths[1].getAttribute('title')).toBe('Prevent automatic sleeping on power adapter when the display is off')
    expect(visible(within(awake, 'machines-bar-setup-lead'))).toBe('On a laptop')
    expect(awake.querySelectorAll('[data-testid="machines-bar-setup-lead"]')).toHaveLength(1)
  })

  it('a Mac whose sleep reads fine names No idle sleep in Works, and its hover says it is the plugged-in value', async () => {
    install({ remote: remoteState([machine({ ...MAC, did: 'p'.repeat(32), label: 'plugged-mac', setup: { system: 'mac', desktop: 'missing', sleep: 'fine' } } as never)]) })
    await mount(page())
    await click(cardOf('plugged-mac'))
    const item = $$('machines-bar-setup-works-item').find((i) => i.textContent === 'No idle sleep')
    expect(item?.getAttribute('title')).toBe('The value for when it is plugged in')
  })

  it('a state that stops the ability is in the warning tone, one that only narrows it is plain', async () => {
    install({ remote: remoteState([MAC]) })
    await mount(page())
    await click(cardOf('mac-studio'))
    expect(within(rowOf('mac.image-paste'), 'machines-bar-setup-state')?.dataset.tone).toBe('warn')
    expect(within(rowOf('mac.stay-awake'), 'machines-bar-setup-state')?.dataset.tone).toBe('plain')
    expect(within(rowOf('mac.image-paste'), 'machines-bar-setup-state')?.style.color).toBe('var(--status-warning)')
    expect(within(rowOf('mac.stay-awake'), 'machines-bar-setup-state')?.style.color).not.toBe('var(--status-warning)')
  })

  it('what works shares one quiet line, Works, naming it', async () => {
    install({ remote: remoteState([MAC]) })
    await mount(page())
    await click(cardOf('mac-studio'))
    expect(visible($('machines-bar-setup-works'))).toBe('Works Connect Status line and hooks')
    expect(rows()).toHaveLength(2)
  })

  it('the count is the number of rows, and a machine that reads one thing missing says "1 to set up"', async () => {
    const one = machine({ ...MAC, did: 'o'.repeat(32), label: 'one-mac', setup: { system: 'mac', desktop: 'fine', sleep: 'missing' } } as never)
    install({ remote: remoteState([one]) })
    await mount(page())
    expect(visible(within(cardOf('one-mac'), 'remote-machine-setup'))).toBe('1 to set up')
    await click(cardOf('one-mac'))
    expect(rows()).toHaveLength(1)
    expect(visible(within($('machines-bar-setup'), 'machines-bar-setup-title'))).toBe('Setup 1')
    expect(visible($('machines-bar-setup-works'))).toBe('Works Connect Image paste Status line and hooks')
  })
})

// 2.1.3-beta.44: what a Mac may ask before a paste, and a paste it refused.
describe('what a Mac will ask before a paste, said beforehand', () => {
  const quiet = (lastPicture?: string) => ({ ...MAC, setup: { system: 'mac', desktop: 'fine', sleep: 'fine', asksFirst: true }, ...(lastPicture ? { lastPicture } : {}) }) as typeof MAC

  it('before the first paste: the Image paste row says it, with no count on the card or the heading and no Check again', async () => {
    install({ remote: remoteState([quiet()]) })
    await mount(page())
    expect(within(cardOf('mac-studio'), 'remote-machine-setup')).toBeNull()
    await click(cardOf('mac-studio'))
    expect(visible(within($('machines-bar-setup'), 'machines-bar-setup-title'))).toBe('Setup')
    const row = rowOf('mac.paste-asks')
    expect(visible(within(row, 'machines-bar-setup-state'))).toBe('macOS may ask')
    expect(row.textContent).toContain('Screen Sharing')
    expect(within(row, 'machines-bar-setup-check')).toBeNull()
    expect(within(row, 'machines-bar-setup-copy')).toBeNull()
  })

  it('after a refusal: counted, in the warning tone, with the setting', async () => {
    install({ remote: remoteState([quiet('refused')]) })
    await mount(page())
    expect(visible(within(cardOf('mac-studio'), 'remote-machine-setup'))).toBe('1 to set up')
    await click(cardOf('mac-studio'))
    const row = rowOf('mac.paste-refused')
    expect(within(row, 'machines-bar-setup-state')?.dataset.tone).toBe('warn')
    expect(row.textContent).toContain('Pasteboard')
    expect(within(row, 'machines-bar-setup-check')).toBeNull()
  })
})

describe('a machine with nothing missing, or nothing read: nothing extra is drawn', () => {
  it('no count on its card, no Setup section in its bar', async () => {
    install({ remote: remoteState([WIN, LIN]) })
    await mount(page())
    expect($('remote-machine-setup')).toBeNull()
    await click(cardOf('office-pc'))
    expect($('machines-bar-setup')).toBeNull()
    expect($('machines-bar-setup-works')).toBeNull()
    await click(cardOf('build-box'))
    expect($('machines-bar-setup')).toBeNull()
  })

  it('a machine with no setup in its view (from before this build) draws none', async () => {
    install({ remote: remoteState([machine({ did: 'n'.repeat(32), label: 'older-box' })]) })
    await mount(page())
    expect($('remote-machine-setup')).toBeNull()
    await click(cardOf('older-box'))
    expect($('machines-bar-setup')).toBeNull()
  })

  it('This computer\'s card and bar draw none', async () => {
    install({ remote: remoteState([MAC]) })
    await mount(page())
    expect(within($('machines-this-card'), 'remote-machine-setup')).toBeNull()
    expect(within($('machines-bar-this'), 'machines-bar-setup')).toBeNull()
  })
})

// The page's state comes from the owner of the tries too (REACH41), and that reading never changes the record of the last Check. So a
// machine the record holds as checked and reachable can read Unreachable or Needs Check: Works must say nothing that needs an answer then.
describe('a machine the owner of the tries holds as out or stopped: its rows stay, and Works names nothing that needs it to answer', () => {
  const SLEEPY = machine({ ...MAC, setup: { system: 'mac', desktop: 'fine', sleep: 'missing' } } as never)
  const KEYED = machine({ ...WIN, signIn: 'key', persistentCode: 'persistent-kept', setup: { system: 'windows', sshStart: 'fine', sleep: 'missing' } } as never)
  const say = (machines: ReachView['machines']): Promise<void> => act(async () => { applyReachView({ ...EMPTY_REACH_VIEW, machines }) })
  const reading = (did: string, state: string, how?: string) => ({ did, state, since: 1, ...(how ? { how } : {}) }) as ReachView['machines'][number]
  const WORKS = {
    mac: { record: SLEEPY, card: 'mac-studio', need: 'mac.stay-awake', up: 'Works Connect Image paste Status line and hooks' },
    windows: { record: KEYED, card: 'office-pc', need: 'windows.stay-awake', up: 'Works Connect Connect with a key Session kept Status line and hooks' },
  }
  const OUT: ReadonlyArray<readonly [string, string, string]> = [
    ['unreachable', 'no-answer', 'down'],
    ['reconnecting', 'lost', 'down'],
    ['needs-check', 'sign-in', 'check'],
    ['checking', 'silent', 'checking'],
  ]

  for (const [system, { record, card, need, up }] of Object.entries(WORKS)) {
    it.each(OUT)(`${system}: %s (%s) drops them, and they come back when the owner lets go`, async (state, how, shown) => {
      install({ remote: remoteState([record]) })
      await mount(page())
      await click(cardOf(card))
      expect(visible($('machines-bar-setup-works'))).toBe(up)
      await say([reading(record.did, state, how)])
      expect(cardOf(card).getAttribute('data-state')).toBe(shown)
      expect(rows().map((r) => r.dataset.need)).toEqual([need])
      expect(visible(within($('machines-bar-setup'), 'machines-bar-setup-title'))).toBe('Setup 1')
      expect($('machines-bar-setup-works')).toBeNull()
      await say([])
      expect(visible($('machines-bar-setup-works'))).toBe(up)
    })

    it(`${system}: a look that runs on a machine that answers (Checking with no how) leaves Works as the record has it`, async () => {
      install({ remote: remoteState([record]) })
      await mount(page())
      await click(cardOf(card))
      await say([reading(record.did, 'checking')])
      expect(cardOf(card).getAttribute('data-state')).toBe('checking')
      expect(visible($('machines-bar-setup-works'))).toBe(up)
    })
  }
})

describe('the count opens the bar at Setup', () => {
  it('a press on "2 to set up" opens that machine\'s bar and puts the focus on its Setup heading, and opens only the bar', async () => {
    const f = install({ remote: remoteState([WIN, MAC]) })
    await mount(page())
    expect($('machines-bar-this')).toBeTruthy()
    await click(within(cardOf('mac-studio'), 'remote-machine-setup'))
    expect($('machines-bar-this')).toBeNull()
    expect($('machines-bar-remote')).toBeTruthy()
    expect($('machines-bar-title')?.textContent).toBe('mac-studio')
    expect(document.activeElement).toBe(within($('machines-bar-setup'), 'machines-bar-setup-title'))
    for (const k of ['check', 'remove', 'rename', 'endSession', 'accountSignOut', 'connect', 'add']) expect(f.remote[k], k).not.toHaveBeenCalled()
  })

  it('a second press with the bar already open on that machine puts the focus there again', async () => {
    install({ remote: remoteState([MAC]) })
    await mount(page())
    await click(within(cardOf('mac-studio'), 'remote-machine-setup'))
    ;(document.activeElement as HTMLElement).blur()
    expect(document.activeElement).not.toBe(within($('machines-bar-setup'), 'machines-bar-setup-title'))
    await click(within(cardOf('mac-studio'), 'remote-machine-setup'))
    expect(document.activeElement).toBe(within($('machines-bar-setup'), 'machines-bar-setup-title'))
  })

  it('the card itself still opens the bar, and the count is a button of its own that does not also press the card', async () => {
    install({ remote: remoteState([MAC]) })
    await mount(page())
    const count = within(cardOf('mac-studio'), 'remote-machine-setup') as HTMLButtonElement
    expect(count.tagName).toBe('BUTTON')
    expect(count.getAttribute('type')).toBe('button')
    // The approved mockup names it with its section first: "Setup: 2 to set up, mac-studio" (review of stage 8, NIT 7).
    expect(count.getAttribute('aria-label')).toBe('Setup: 2 to set up, mac-studio')
    expect(cardOf('mac-studio').getAttribute('role')).toBe('button')
  })
})

describe('Check again calls the existing Check once and changes nothing', () => {
  it('one press: one Check of that machine, no other action, nothing on the clipboard', async () => {
    const write = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true })
    const f = install({ remote: remoteState([MAC]) })
    await mount(page())
    await click(cardOf('mac-studio'))
    await click(within(rowOf('mac.image-paste'), 'machines-bar-setup-check'))
    expect(f.remote.check).toHaveBeenCalledTimes(1)
    expect(f.remote.check).toHaveBeenCalledWith(MAC.did)
    for (const k of ['remove', 'rename', 'endSession', 'accountSignOut', 'connect', 'add']) expect(f.remote[k], k).not.toHaveBeenCalled()
    expect(write).not.toHaveBeenCalled()
  })

  it('the row goes after a Check that finds it fixed, and the count and the section with the last one', async () => {
    let fixed = 0
    const f = install({ remote: remoteState([MAC]) })
    const asRead = () => remoteState([{ ...MAC, setup: { system: 'mac', desktop: fixed >= 1 ? 'fine' : 'missing', sleep: fixed >= 2 ? 'fine' : 'missing', sleepSeconds: 600 } } as never])
    f.remote.state.mockImplementation(async () => asRead())
    f.remote.check.mockImplementation(async () => { fixed += 1; return { ok: true, message: '' } })
    await mount(page())
    await click(cardOf('mac-studio'))
    expect(rows()).toHaveLength(2)
    await click(within(rowOf('mac.image-paste'), 'machines-bar-setup-check'))
    expect(rows().map((r) => r.dataset.need)).toEqual(['mac.stay-awake'])
    expect(visible(within(cardOf('mac-studio'), 'remote-machine-setup'))).toBe('1 to set up')
    expect(visible($('machines-bar-setup-works'))).toContain('Image paste')
    await click(within(rowOf('mac.stay-awake'), 'machines-bar-setup-check'))
    expect(rows()).toHaveLength(0)
    expect($('machines-bar-setup')).toBeNull()
    expect(within(cardOf('mac-studio'), 'remote-machine-setup')).toBeNull()
    expect(f.remote.check).toHaveBeenCalledTimes(2)
  })

  it('a Check that finds it still missing leaves the row, and says so as the page\'s toast does', async () => {
    const f = install({ remote: remoteState([MAC]) })
    await mount(page())
    await click(cardOf('mac-studio'))
    await click(within(rowOf('mac.stay-awake'), 'machines-bar-setup-check'))
    expect(rows()).toHaveLength(2)
    expect($('machines-toast')?.textContent).toBe('Checked')
    expect(f.remote.check).toHaveBeenCalledTimes(1)
  })

  it('while it runs the row\'s button reads Checking and cannot be pressed again; the other row\'s too', async () => {
    let done: (() => void) | undefined
    const f = install({ remote: remoteState([MAC]) })
    f.remote.check.mockImplementation(() => new Promise((res) => { done = () => res({ ok: true, message: '' }) }))
    await mount(page())
    await click(cardOf('mac-studio'))
    await click(within(rowOf('mac.image-paste'), 'machines-bar-setup-check'))
    for (const r of rows()) {
      const b = within(r, 'machines-bar-setup-check') as HTMLButtonElement
      expect(visible(b)).toBe('Checking')
      expect(b.disabled).toBe(true)
    }
    await click(within(rowOf('mac.image-paste'), 'machines-bar-setup-check'))
    expect(f.remote.check).toHaveBeenCalledTimes(1)
    done?.()
    await flush()
    expect(visible(within(rowOf('mac.image-paste'), 'machines-bar-setup-check'))).toBe('Check again')
  })
})

describe('Copy command hands the table\'s text, and only that, to the page', () => {
  // Through the page itself (the clipboard, the toast): machines-setup-copy.test.tsx.
  it('a row whose place is a command offers Copy command in place of Check again, and gives that text and nothing else', async () => {
    const { SetupSection } = await import('../../../src/renderer/components/machines/SetupParts')
    const onCopy = vi.fn()
    const onCheck = vi.fn()
    const model = { count: 1, rows: [{ id: 'linux.stay-awake', name: 'Stay awake', state: 'Idle action on', tone: 'plain', places: [{ command: 'sudo systemctl mask sleep.target suspend.target' }] }], works: [] } as never
    await mount(<SetupSection model={model} name="build-box" busy={false} checking={false} onCheck={onCheck} onCopy={onCopy} />)
    const row = rows()[0]
    expect(within(row, 'machines-bar-setup-check')).toBeNull()
    expect(visible(within(row, 'machines-bar-setup-copy'))).toBe('Copy command')
    expect(visible(within(row, 'machines-bar-setup-command'))).toBe('sudo systemctl mask sleep.target suspend.target')
    await click(within(row, 'machines-bar-setup-copy'))
    expect(onCopy).toHaveBeenCalledTimes(1)
    expect(onCopy).toHaveBeenCalledWith('sudo systemctl mask sleep.target suspend.target')
    expect(onCheck).not.toHaveBeenCalled()
  })
})

describe('the screen: the bar\'s 352 px, the one-column page under 600 px, both themes', () => {
  it('the bar is 352 px wide and its words wrap: no state, path or name is cut or hidden', async () => {
    install({ remote: remoteState([MAC]) })
    await mount(page())
    await click(cardOf('mac-studio'))
    const bar = $('machines-bar') as HTMLElement
    expect(bar.style.width).toBe('352px')
    for (const id of ['machines-bar-setup-state', 'machines-bar-setup-path', 'machines-bar-setup-lead']) {
      for (const el of $$(id)) {
        expect(el.className, id).not.toMatch(/\b(truncate|overflow-hidden|text-ellipsis|whitespace-nowrap)\b/)
        // Nothing between the words and their section cuts them off.
        for (let up: Element | null = el; up && up !== $('machines-bar-setup'); up = up.parentElement) expect(up.className, id).not.toMatch(/overflow-hidden|\btruncate\b/)
      }
    }
    // A row's value column may shrink (min-w-0), so a long word wraps in it and never pushes the button out.
    for (const r of rows()) expect(within(r, 'machines-bar-setup-value')?.className).toMatch(/\bmin-w-0\b/)
  })

  it('under 600 px the card stands in one column and still has its count, where the foot of the card is', async () => {
    const w = fakeWidth(560)
    try {
      install({ remote: remoteState([MAC]) })
      await mount(page())
      const card = cardOf('mac-studio')
      expect(card.dataset.layout).toBe('row')
      expect(visible(within(card, 'remote-machine-setup'))).toBe('2 to set up')
      await w.set(900)
      expect(cardOf('mac-studio').dataset.layout).toBe('tile')
      expect(visible(within(cardOf('mac-studio'), 'remote-machine-setup'))).toBe('2 to set up')
    } finally { w.restore() }
  })

  it('every action is a button the keyboard reaches, and the count is the only other', async () => {
    install({ remote: remoteState([MAC]) })
    await mount(page())
    await click(cardOf('mac-studio'))
    const acts = [...($('machines-bar-setup') as HTMLElement).querySelectorAll('button, a, [role="button"], [tabindex]')]
    for (const a of acts) {
      if (a === within($('machines-bar-setup'), 'machines-bar-setup-title')) continue
      expect(a.tagName, a.outerHTML).toBe('BUTTON')
      expect(a.getAttribute('type')).toBe('button')
      expect(Number(a.getAttribute('tabindex') ?? 0)).toBeGreaterThanOrEqual(0)
      expect((a as HTMLButtonElement).disabled).toBe(false)
      expect(a.getAttribute('aria-label') ?? a.textContent).toBeTruthy()
    }
    expect(acts.filter((a) => a.getAttribute('data-testid') === 'machines-bar-setup-check')).toHaveLength(2)
    expect(within($('machines-bar-setup'), 'machines-bar-setup-title')?.getAttribute('tabindex')).toBe('-1')
  })

  // Review of stage 8, NIT 7: the approved mockup keeps every step but the last on one line (white-space: nowrap), so a long path wraps
  // between steps and the last step, the strong one, wraps as it needs.
  it('a step before the last never wraps inside itself, and the last may', async () => {
    install({ remote: remoteState([MAC]) })
    await mount(page())
    await click(cardOf('mac-studio'))
    const paths = $$('machines-bar-setup-path')
    expect(paths.length).toBeGreaterThanOrEqual(4)
    for (const p of paths) {
      const steps = [...p.querySelectorAll('[data-testid="machines-bar-setup-step"]')] as HTMLElement[]
      steps.forEach((s, i) => {
        if (i < steps.length - 1) expect(s.className, s.textContent ?? '').toMatch(/\bwhitespace-nowrap\b/)
        else expect(s.className, s.textContent ?? '').not.toMatch(/whitespace-nowrap/)
      })
    }
  })

  // Review of stage 8, NIT 7: the two words a screen reader hears between steps and between names in Works come from the page's words
  // table, not inline in the section.
  it('the words a screen reader hears between steps and names are the page\'s words, not strings in the section', async () => {
    const W = await import('../../../src/renderer/components/machines/words')
    expect(W.MACHINES_PAGE_WORDS.afterStep).toBe(', then ')
    expect(W.MACHINES_PAGE_WORDS.betweenNames).toBe(', ')
    install({ remote: remoteState([MAC]) })
    await mount(page())
    await click(cardOf('mac-studio'))
    const p = rowOf('mac.image-paste').querySelector('[data-testid="machines-bar-setup-path"]') as HTMLElement
    expect(p.textContent).toBe(["Mac's own screen", 'Sign in'].join(W.MACHINES_PAGE_WORDS.afterStep))
    expect($('machines-bar-setup-works')?.textContent).toBe(['Works', ['Connect', 'Status line and hooks'].join(W.MACHINES_PAGE_WORDS.betweenNames)].join(''))
    const src = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/components/machines/SetupParts.tsx'), 'utf8').replace(/^\s*\/\/.*$/gm, '')
    expect(src).not.toMatch(/sr-only">,/)
    expect(src).toMatch(/MACHINES_PAGE_WORDS\.afterStep|W\.afterStep/)
    expect(src).toMatch(/W\.betweenNames/)
  })

  it('each Check again names its row for a screen reader, and a path reads its steps in order', async () => {
    install({ remote: remoteState([MAC]) })
    await mount(page())
    await click(cardOf('mac-studio'))
    expect(within(rowOf('mac.image-paste'), 'machines-bar-setup-check')?.getAttribute('aria-label')).toBe('Check again: Image paste')
    expect(within(rowOf('mac.stay-awake'), 'machines-bar-setup-check')?.getAttribute('aria-label')).toBe('Check again: Stay awake')
    const p = rowOf('mac.image-paste').querySelector('[data-testid="machines-bar-setup-path"]') as HTMLElement
    expect(p.textContent).toBe("Mac's own screen, then Sign in")
  })

  it('both themes draw the same section: the colours are theme tokens, none is written in', async () => {
    for (const theme of ['dark', 'light']) {
      document.documentElement.setAttribute('data-theme', theme)
      install({ remote: remoteState([MAC]) })
      await mount(page())
      await click(cardOf('mac-studio'))
      expect(rows(), theme).toHaveLength(2)
      expect(visible($('machines-bar-setup-works')), theme).toBe('Works Connect Status line and hooks')
      unmount()
    }
    document.documentElement.removeAttribute('data-theme')
    const src = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/components/machines/SetupParts.tsx'), 'utf8')
    // Its comments name tickets (#814): only the code is looked at.
    expect(src.replace(/^\s*\/\/.*$/gm, '')).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/)
  })

  it('every colour the new words use clears 4.5:1 on the bar and on the card, in the dark theme and the light', () => {
    const CSS = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8')
    const src = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/components/machines/SetupParts.tsx'), 'utf8')
    const token = (name: string, occurrence: number): string => {
      const all = [...CSS.matchAll(new RegExp(`--${name}\\s*:\\s*(#[0-9a-fA-F]{6})\\b`, 'g'))].map((m) => m[1])
      if (all.length < 2) throw new Error(`--${name} is not defined once for each theme`)
      return all[occurrence]
    }
    const lum = (hex: string): number => {
      const c = (i: number) => { const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
      return 0.2126 * c(0) + 0.7152 * c(1) + 0.0722 * c(2)
    }
    const ratio = (a: string, b: string) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05) }
    const used = [...new Set([...src.matchAll(/var\(--((?:text|status)-[a-z]+)\)/g)].map((m) => m[1]))]
    expect(used.sort()).toEqual(expect.arrayContaining(['status-warning', 'text-muted', 'text-primary', 'text-secondary']))
    for (const theme of [0, 1]) {
      for (const fg of used) {
        for (const bg of ['surface-raised', 'surface-panel']) {
          expect(ratio(token(fg, theme), token(bg, theme)), `--${fg} on --${bg}, ${theme === 0 ? 'dark' : 'light'}`).toBeGreaterThanOrEqual(4.5)
        }
      }
    }
  })
})
