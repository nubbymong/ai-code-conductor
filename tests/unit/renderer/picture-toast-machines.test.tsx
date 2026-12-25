// @vitest-environment jsdom
//
// 2.1.3-beta.42 (lane MACP41, stage 9, #814): a picture notice whose cause a row on a machine's page can mend offers one action,
// Open Machines. Pressing it shows the Machines page with THAT machine's bar open at Setup and its Image paste row lit once, not
// lit with reduced motion. No button where the machine was removed or cannot be told, or where no row mends the outcome. The notice
// goes as it did before. The approved mockup "Machine setup and Left running" v1: section 4 and the first row of section 5.
//
// PURE: the real notice (TabToast), the real paste answer (applyPasteResult), the real request (useMachineFocus) and the real
// Machines page over a fake window.electronAPI.machines. No IPC, no machine.
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act } from 'react'
import { $, $$, click, flush, install, machine, mount, remoteState, rerender, unmount, visible } from './machines-harness'
import type { PasteKeyResult, PasteNotPastedReason } from '../../../src/shared/clipboard-paste'
import { PICTURE_ROWS } from '../../../src/shared/picture-words'
import { OPEN_MACHINES_EVENT } from '../../../src/renderer/components/machines/useMachineFocus'

vi.mock('../../../src/renderer/stores/paneOcclusionStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/renderer/stores/paneOcclusionStore')>()),
  useMenuOccludesNativePanes: () => {},
}))

const { default: MachinesPage } = await import('../../../src/renderer/components/MachinesPage')
const { useMachineFocus } = await import('../../../src/renderer/components/machines/useMachineFocus')
const { TabToast } = await import('../../../src/renderer/components/TabToast')
const { applyPasteResult } = await import('../../../src/renderer/utils/imagePaste')
const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
const { useSessionStore } = await import('../../../src/renderer/stores/sessionStore')
const { useHostAccountsStore, resetHostAccountsStore } = await import('../../../src/renderer/stores/hostAccountsStore')

const MAC_A = machine({
  did: 'a'.repeat(32), label: 'mac-studio', name: 'mac-studio (dev@mac-studio.lan:22)', target: 'dev@mac-studio.lan:22', kind: 'macos', os: 'macOS 27.2', arch: 'arm64',
  setup: { system: 'mac', desktop: 'missing', sleep: 'fine' },
} as never)
const MAC_B = machine({
  did: 'b'.repeat(32), label: 'mac-mini', name: 'mac-mini (dev@mac-mini.lan:22)', target: 'dev@mac-mini.lan:22', kind: 'macos', os: 'macOS 27.2', arch: 'arm64',
  setup: { system: 'mac', desktop: 'missing', sleep: 'fine' },
} as never)

const tabOn = (id: string, m: { did: string; target: string }) => {
  const [user, rest] = m.target.split('@')
  const [host, port] = rest.split(':')
  return { id, createdAt: 1, sessionType: 'ssh' as const, remoteDid: m.did, sshConfig: { host, port: Number(port), username: user, remotePath: '~' } }
}
const TAB_A = tabOn('tab-a', MAC_A)
const TAB_B = tabOn('tab-b', MAC_B)

let reduced = false
const events: Array<Record<string, unknown>> = []
const onEvent = (e: Event) => { events.push((e as CustomEvent).detail) }

function Host({ sessionId }: { sessionId: string }) {
  const { focus } = useMachineFocus(() => {})
  return (
    <>
      <TabToast sessionId={sessionId} />
      <MachinesPage active focusMachine={focus} />
    </>
  )
}

/** The same, with the page hidden and shown as the app's panes do it; a press of the notice shows it. */
let pageShown: (shown: boolean) => void = () => {}
function Shown({ sessionId }: { sessionId: string }) {
  const [active, setActive] = React.useState(true)
  pageShown = setActive
  const { focus } = useMachineFocus(() => setActive(true))
  return (
    <>
      <TabToast sessionId={sessionId} />
      <MachinesPage active={active} focusMachine={focus} />
    </>
  )
}

/** The paste answer main sends for a picture not pasted, applied as the app applies it. */
async function answer(sessionId: string, reason: PasteNotPastedReason, note: string = PICTURE_ROWS[reason].note): Promise<void> {
  const result: PasteKeyResult = { outcome: 'not-pasted', reason, note }
  await act(async () => { applyPasteResult(sessionId, result, { focused: false, textChord: false }) })
  await flush()
}

const notice = (id: string) => usePasteHintStore.getState().notices[id]
const action = () => $('tab-toast-action') as HTMLButtonElement | null
const barName = () => visible($('machines-bar-title'))
const rows = () => $$('machines-bar-setup-row')
const rowOf = (need: string) => rows().find((r) => r.dataset.need === need)
const lit = () => rows().filter((r) => r.hasAttribute('data-arrived'))
const listed = (machines: Array<ReturnType<typeof machine>>) => act(() => { useHostAccountsStore.getState().setMachines(remoteState(machines)) })
const card = (m: { did: string }) => $$('remote-machine').find((c) => c.dataset.did === m.did) as HTMLElement
const litNeeds = () => lit().map((r) => r.dataset.need)

async function open(sessionId: string, machines = [MAC_A, MAC_B]): Promise<void> {
  install({ remote: remoteState(machines) })
  listed(machines)
  await mount(<Host sessionId={sessionId} />)
}

beforeEach(() => {
  reduced = false
  events.length = 0
  ;(window as any).matchMedia = (query: string) => ({ matches: reduced && query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} })
  resetHostAccountsStore()
  usePasteHintStore.setState({ hints: {}, notices: {}, held: {}, queued: {} })
  useSessionStore.setState({ sessions: [TAB_A, TAB_B] } as never)
  window.addEventListener(OPEN_MACHINES_EVENT, onEvent)
})
afterEach(() => {
  window.removeEventListener(OPEN_MACHINES_EVENT, onEvent)
  unmount()
  useSessionStore.setState({ sessions: [] } as never)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Nobody signed in there: one action, Open Machines', () => {
  it('opens the card of the tab\'s own machine, at Setup, when two machines both need it', async () => {
    await open('tab-b')
    await answer('tab-b', 'signed-out')
    expect(visible($('tab-toast-text'))).toBe('Nobody signed in there')
    expect(visible(action())).toBe('Open Machines')
    await click(action())
    expect(events).toEqual([{ did: MAC_B.did, need: 'mac.image-paste' }])
    expect(barName()).toContain('mac-mini')
    expect(barName()).not.toContain('mac-studio')
    expect(rowOf('mac.image-paste')).toBeTruthy()
    expect(document.activeElement).toBe($('machines-bar-setup-title'))
  })

  it('and the other machine\'s card from the other tab, never the first one listed', async () => {
    await open('tab-a')
    await answer('tab-a', 'signed-out')
    await click(action())
    expect(events).toEqual([{ did: MAC_A.did, need: 'mac.image-paste' }])
    expect(barName()).toContain('mac-studio')
  })

  it('takes the sign in hint\'s place, keeps the sentence as the hover, and keeps the notice\'s own time', async () => {
    await open('tab-a')
    await answer('tab-a', 'signed-out')
    expect($('tab-toast-row')?.textContent).not.toContain('sign in there')
    expect(notice('tab-a').title).toBe(PICTURE_ROWS['signed-out'].note)
    expect(notice('tab-a').ms).toBe(5000)
    expect(notice('tab-a').tone).toBe('info')
  })

  it('the press sends the notice away', async () => {
    await open('tab-a')
    await answer('tab-a', 'signed-out')
    await click(action())
    expect(notice('tab-a')).toBeUndefined()
  })
})

describe('macOS refused the paste (2.1.3-beta.44): Open Machines, at that Mac\'s refused row', () => {
  const refused = [{ ...MAC_A, lastPicture: 'refused' }, { ...MAC_B, lastPicture: 'refused' }] as typeof MAC_A[]

  it('opens the card of the tab\'s own machine with the row lit and the setting in it', async () => {
    await open('tab-b', refused)
    await answer('tab-b', 'mac-refused')
    expect(visible(action())).toBe('Open Machines')
    await click(action())
    expect(events).toEqual([{ did: MAC_B.did, need: 'mac.paste-refused' }])
    expect(barName()).toContain('mac-mini')
    expect(rowOf('mac.paste-refused')?.textContent).toContain('Pasteboard')
  })
})

describe('no button where the machine cannot be told or was removed', () => {
  it('a machine that is not on the list: no action, and the hint stays as it was', async () => {
    await open('tab-b', [MAC_A])
    await answer('tab-b', 'signed-out')
    expect(action()).toBeNull()
    expect($('tab-toast-row')?.textContent).toContain('sign in there')
    expect(events).toEqual([])
  })

  it('a tab with no added machine at all, and a tab on this computer', async () => {
    useSessionStore.setState({ sessions: [{ id: 'local', createdAt: 1, sessionType: 'local' }, TAB_A] } as never)
    install({ remote: remoteState([]) })
    listed([])
    await mount(<Host sessionId="local" />)
    await answer('local', 'signed-out')
    expect(notice('local').action).toBeUndefined()
    await answer('tab-a', 'signed-out')
    expect(notice('tab-a').action).toBeUndefined()
  })

  it('a machine removed while the notice is up: the press opens nothing', async () => {
    await open('tab-b')
    await answer('tab-b', 'signed-out')
    listed([MAC_A])
    await click(action())
    expect(events).toEqual([])
    expect($('machines-bar-remote')).toBeNull()
    expect(notice('tab-b')).toBeUndefined()
  })
})

describe('no button on an outcome no row on a machine\'s page can mend', () => {
  const rest = (Object.keys(PICTURE_ROWS) as PasteNotPastedReason[]).filter((r) => r !== 'signed-out' && r !== 'mac-refused')

  it.each(rest)('%s offers nothing', async (reason) => {
    await open('tab-a')
    await answer('tab-a', reason)
    expect(notice('tab-a')?.action).toBeUndefined()
    expect(action()).toBeNull()
    expect(events).toEqual([])
  })

  it('an earlier version\'s holder says start the tab again and offers nothing', async () => {
    await open('tab-a')
    await answer('tab-a', 'old-holder', 'Image paste is not available in this tab: the session helper holding this tab is from an earlier version of the app: start this tab again to paste pictures into it.')
    expect(visible($('tab-toast-row'))).toContain('restart tab')
    expect(action()).toBeNull()
  })

  it('words alone never make a button: the outcome\'s code decides', async () => {
    await open('tab-a')
    await answer('tab-a', 'not-available', 'Image paste is not available in this tab: the machine\'s session helper is older. Press Check on the Machines page.')
    expect(notice('tab-a')?.action).toBeUndefined()
    expect(action()).toBeNull()
    expect(events).toEqual([])
  })
})

describe('every pressable action is a button, and nothing else looks like one', () => {
  it('the notice holds one button, named Open Machines, and no other thing that takes a press', async () => {
    await open('tab-a')
    await answer('tab-a', 'signed-out')
    const toast = $('tab-toast') as HTMLElement
    const buttons = [...toast.querySelectorAll('button')]
    expect(buttons).toHaveLength(1)
    expect(buttons[0].getAttribute('type')).toBe('button')
    expect(buttons[0].tabIndex).toBe(0)
    expect(buttons[0].textContent).toBe('Open Machines')
    expect(toast.querySelectorAll('a, [role="button"], [tabindex], input, select')).toHaveLength(0)
    expect($('tab-toast-text')?.closest('button')).toBeNull()
  })

  it('the lit row is not a control: the only controls in it are its own buttons', async () => {
    await open('tab-a')
    await answer('tab-a', 'signed-out')
    await click(action())
    const row = rowOf('mac.image-paste') as HTMLElement
    expect(row.hasAttribute('tabindex')).toBe(false)
    expect(row.getAttribute('role')).toBeNull()
    expect([...row.querySelectorAll('a, [role="button"], [tabindex]')]).toHaveLength(0)
    expect(row.querySelectorAll('button')).toHaveLength(1)
  })
})

describe('the Image paste row is lit once', () => {
  it('lit when the press brings you there, and not again after it has faded, nor by a later press on the card', async () => {
    await open('tab-a')
    await answer('tab-a', 'signed-out')
    await click(action())
    expect(lit().map((r) => r.dataset.need)).toEqual(['mac.image-paste'])
    const row = rowOf('mac.image-paste') as HTMLElement
    await act(async () => { row.dispatchEvent(new Event('animationend', { bubbles: true })) })
    await flush()
    expect(lit()).toHaveLength(0)
    await rerender(<Host sessionId="tab-a" />)
    expect(lit()).toHaveLength(0)
    await click($$('remote-machine').find((c) => c.dataset.did === MAC_A.did) as HTMLElement)
    expect(lit()).toHaveLength(0)
  })

  it('closing the bar and opening it from the card does not light it again', async () => {
    await open('tab-a')
    await answer('tab-a', 'signed-out')
    await click(action())
    await click($('machines-bar-close'))
    await click($$('remote-machine').find((c) => c.dataset.did === MAC_A.did) as HTMLElement)
    expect(rowOf('mac.image-paste')).toBeTruthy()
    expect(lit()).toHaveLength(0)
  })

  it('with reduced motion the bar opens at Setup and no row is lit', async () => {
    reduced = true
    await open('tab-a')
    await answer('tab-a', 'signed-out')
    await click(action())
    expect(barName()).toContain('mac-studio')
    expect(rowOf('mac.image-paste')).toBeTruthy()
    expect(lit()).toHaveLength(0)
    expect(document.activeElement).toBe($('machines-bar-setup-title'))
  })

  it('the stylesheet animates a lit row only, once, and not at all with reduced motion', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const css = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/styles.css'), 'utf8')
    expect(css).toMatch(/\.su-need\[data-arrived\]\s*\{\s*animation:\s*su-arrive 1600ms [^;]* 1;/)
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.su-need\[data-arrived\]\s*\{\s*animation:\s*none;/)
  })
})

describe('nothing missing on the page: the bar opens and nothing is lit', () => {
  const fine = machine({ ...MAC_A, setup: { system: 'mac', desktop: 'fine', sleep: 'fine' } } as never)
  const notRead = machine({ ...MAC_A, setup: undefined } as never)
  const other = machine({ ...MAC_A, setup: { system: 'mac', desktop: 'fine', sleep: 'missing', sleepSeconds: 600 } } as never)

  it.each([['the reading is newer (signed in)', fine], ['nothing was read', notRead]])('%s: no Setup section, no row, no claim', async (_why, m) => {
    await open('tab-a', [m])
    await answer('tab-a', 'signed-out')
    await click(action())
    expect(barName()).toContain('mac-studio')
    expect($('machines-bar-setup')).toBeNull()
    expect(lit()).toHaveLength(0)
    expect(($('machines-bar-remote') as HTMLElement).textContent).not.toContain('Nobody signed in')
  })

  it('another need is missing: its row is there and is not the lit one', async () => {
    await open('tab-a', [other])
    await answer('tab-a', 'signed-out')
    await click(action())
    expect(rows().map((r) => r.dataset.need)).toEqual(['mac.stay-awake'])
    expect(lit()).toHaveLength(0)
  })
})

/** The page open on `machines`, with its own reads in hand. */
async function openWithReads(sessionId: string, machines: Array<ReturnType<typeof machine>>, ui: React.ReactElement = <Host sessionId={sessionId} />) {
  const f = install({ remote: remoteState(machines) })
  listed(machines)
  await mount(ui)
  return f
}
/** The page's next read of the list waits until it is landed. */
function held(f: ReturnType<typeof install>): (machines: Array<ReturnType<typeof machine>>) => Promise<void> {
  let land: (v: ReturnType<typeof remoteState>) => void = () => {}
  f.remote.state.mockImplementation(() => new Promise((r) => { land = r }))
  return async (machines) => { await act(async () => { land(remoteState(machines)) }); await flush() }
}

describe('a page whose list is older than the app\'s', () => {
  it('reads the list before the press is spent, and opens the machine that was asked for', async () => {
    const f = await openWithReads('tab-b', [MAC_A])
    await click(card(MAC_A))
    listed([MAC_A, MAC_B])
    f.remote.state.mockImplementation(async () => remoteState([MAC_A, MAC_B]))
    await answer('tab-b', 'signed-out')
    await click(action())
    await flush()
    expect(barName()).toContain('mac-mini')
    expect(litNeeds()).toEqual(['mac.image-paste'])
  })

  it('waits for a read already on its way, and starts no second one', async () => {
    const f = await openWithReads('tab-b', [MAC_A])
    await click(card(MAC_A))
    const land = held(f)
    await click($('machines-refresh'))
    const reads = f.remote.state.mock.calls.length
    listed([MAC_A, MAC_B])
    await answer('tab-b', 'signed-out')
    await click(action())
    expect(barName()).toContain('mac-studio')
    expect(f.remote.state.mock.calls).toHaveLength(reads)
    await land([MAC_A, MAC_B])
    expect(barName()).toContain('mac-mini')
    expect(litNeeds()).toEqual(['mac.image-paste'])
  })

  it('still not there: the bar closes rather than show another machine', async () => {
    await openWithReads('tab-b', [MAC_A])
    await click(card(MAC_A))
    listed([MAC_A, MAC_B])
    await answer('tab-b', 'signed-out')
    await click(action())
    await flush()
    expect($('machines-bar-title')).toBeNull()
  })

  it('the list alone settles the press: the other machine\'s bar closes when it is in, not when the reads after it end', async () => {
    const f = await openWithReads('tab-b', [MAC_A])
    await click(card(MAC_A))
    listed([MAC_A, MAC_B])
    const land = held(f)
    // The kept sessions, which a refresh reads after the list, never answer.
    f.remote.sessions.mockImplementation(() => new Promise(() => {}))
    await answer('tab-b', 'signed-out')
    await click(action())
    expect(barName()).toContain('mac-studio')
    await land([MAC_A])
    expect($('machines-bar-title')).toBeNull()
  })
})

describe('the wish to light a row ends with the arrival', () => {
  const notRead = machine({ ...MAC_A, setup: undefined } as never)

  it('a row that was not there on arrival is not lit by a later read', async () => {
    const f = await openWithReads('tab-a', [notRead])
    await answer('tab-a', 'signed-out')
    await click(action())
    await flush()
    f.remote.state.mockImplementation(async () => remoteState([MAC_A]))
    await click($('machines-refresh'))
    await flush()
    expect(rowOf('mac.image-paste')).toBeTruthy()
    expect(lit()).toHaveLength(0)
  })

  it('the read on its way when you arrive may bring the row, and it is lit', async () => {
    const f = await openWithReads('tab-a', [notRead])
    const land = held(f)
    await click($('machines-refresh'))
    await answer('tab-a', 'signed-out')
    await click(action())
    await land([MAC_A])
    expect(litNeeds()).toEqual(['mac.image-paste'])
  })

  it('with reduced motion it is over at once: a later read lights nothing, whatever the setting is by then', async () => {
    reduced = true
    await open('tab-a')
    await answer('tab-a', 'signed-out')
    await click(action())
    reduced = false
    await click($('machines-refresh'))
    await flush()
    expect(lit()).toHaveLength(0)
  })

  it('an animation that is cancelled ends it too', async () => {
    await open('tab-a')
    await answer('tab-a', 'signed-out')
    await click(action())
    const row = rowOf('mac.image-paste') as HTMLElement
    await act(async () => { row.dispatchEvent(new Event('animationcancel', { bubbles: true })) })
    await flush()
    expect(lit()).toHaveLength(0)
  })

  it('leaving the page ends it: coming back lights nothing', async () => {
    await openWithReads('tab-a', [MAC_A], <Shown sessionId="tab-a" />)
    await answer('tab-a', 'signed-out')
    await click(action())
    expect(litNeeds()).toEqual(['mac.image-paste'])
    await act(async () => { pageShown(false) })
    await act(async () => { pageShown(true) })
    await flush()
    expect(rowOf('mac.image-paste')).toBeTruthy()
    expect(lit()).toHaveLength(0)
  })
})

describe('the focus where there is no Setup section', () => {
  it('goes to the bar\'s close button, not to nowhere', async () => {
    await open('tab-a', [machine({ ...MAC_A, setup: undefined } as never)])
    await answer('tab-a', 'signed-out')
    await click(action())
    await flush()
    expect($('machines-bar-setup')).toBeNull()
    expect(document.activeElement).toBe($('machines-bar-close'))
  })
})

describe('the notice goes as it did before', () => {
  it('after its 5 s, with a button or without', async () => {
    install({ remote: remoteState([MAC_A]) })
    listed([MAC_A])
    await mount(<Host sessionId="tab-a" />)
    vi.useFakeTimers()
    await act(async () => { applyPasteResult('tab-a', { outcome: 'not-pasted', reason: 'signed-out', note: PICTURE_ROWS['signed-out'].note }, { focused: false, textChord: false }) })
    await act(async () => { vi.advanceTimersByTime(4999) })
    expect(notice('tab-a')).toBeTruthy()
    await act(async () => { vi.advanceTimersByTime(1) })
    expect(notice('tab-a')).toBeUndefined()
  })

  it('on a click on the notice beside its button', async () => {
    await open('tab-a')
    await answer('tab-a', 'signed-out')
    await click($('tab-toast'))
    expect(notice('tab-a')).toBeUndefined()
    expect(events).toEqual([])
  })
})
