// @vitest-environment jsdom
/**
 * The command dialog KNOWS THE SESSION (ADR-018 D12) and carries the upgrade
 * review (D13).
 *
 * Why these tests exist: until 2.1.0-beta.16 the dialog's only fact about the
 * session was one boolean, so a Codex session was told "Claude", an SSH
 * session was never told where its partner shell runs, and a secret
 * argument could be offered for a destination that can never receive it. The
 * dialog now reads `SessionCapabilities` and nothing else; every string below
 * is derived from it, and every "where" is machine-explicit. The review banner
 * is the other half: on upgrade nothing is changed silently -- the banner lists
 * what clashed and each fix is one click the user makes.
 *
 * Same mock pattern as command-dialog-type-first: the store is replaced by a
 * hand-rolled object whose functions can be asserted; ids are fixed; the Ask
 * Conductor launcher (loaded by dynamic import) is a spy.
 *
 * 2.1.3-beta.31 (aicc_planning#539): the dialog's words name no harness: the
 * main pane of an agent session is "the agent", whichever runs there, and an
 * SSH session's still names its host. Red on b522f332f ("to Codex",
 * "Submitted to Codex", "to Claude on build-box", "Claude terminal").
 *
 * Command buttons v1 (approved 2026-12-11, canvas b02fbd20; ADR-040, PR 2):
 * the short dialog. Where a command runs is the session's machine, named as
 * the sidebar names it, or This computer; a secret reaches a shell on this
 * computer only; the Ask Conductor chip and the sentences under the fields
 * are gone; the review is one line of words.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

type Section = { id: string; name: string; scope: 'global' | 'config'; configId?: string }

// Hoisted so the vi.mock factories (which vitest lifts above the imports) can
// reach them, and so each test can set the sections / read the spies.
const store = vi.hoisted(() => ({
  sections: [] as Array<{ id: string; name: string; scope: 'global' | 'config'; configId?: string }>,
  addSection: vi.fn(),
  clearReview: vi.fn(),
}))
const ask = vi.hoisted(() => ({ launchAskConductor: vi.fn(() => Promise.resolve('ask-1')) }))

vi.mock('../../../src/renderer/stores/commandStore', () => ({
  useCommandStore: () => ({ sections: store.sections, addSection: store.addSection, clearReview: store.clearReview }),
}))
vi.mock('../../../src/renderer/utils/id', () => ({ generateId: () => 'test-id' }))
vi.mock('../../../src/renderer/lib/askConductor', () => ({ launchAskConductor: ask.launchAskConductor }))

const { default: CommandDialog } = await import('../../../src/renderer/components/CommandDialog')
const { sessionCapabilities } = await import('../../../src/renderer/lib/session-capabilities')
const { describeReviewReason } = await import('../../../src/renderer/lib/command-upgrade')
const { useCommandBarStore, coerceCommandBarUi } = await import('../../../src/renderer/stores/commandBarStore')
/** The kind picked last in a new button's switch (2.1.3-beta.38: a new button opens on it; none: Prompt). */
const pickedLast = (kind?: 'prompt' | 'shell' | 'page') => useCommandBarStore.setState({ state: coerceCommandBarUi(kind ? { lastButtonKind: kind } : {}) })

// The sessions these tests speak of. Every one is built by the real
// `sessionCapabilities`, so a test here also pins what THAT derives.
const local = sessionCapabilities({ provider: 'claude', sessionType: 'local', configId: 'cfg' } as never)
const localNoConfig = sessionCapabilities({ provider: 'claude', sessionType: 'local' } as never)
const localShell = sessionCapabilities({ provider: 'claude', sessionType: 'local', configId: 'cfg', shellOnly: true } as never)
const codex = sessionCapabilities({ provider: 'codex', sessionType: 'local', configId: 'cfg' } as never)
// The bar passes the machine's name as the sidebar shows it (tabMachine).
const sshClaude = sessionCapabilities({ provider: 'claude', sessionType: 'ssh', configId: 'cfg', sshConfig: { host: '192.0.2.7' } } as never, 'build-box')
const sshShell = sessionCapabilities({ provider: 'claude', sessionType: 'ssh', configId: 'cfg', shellOnly: true, sshConfig: { host: '192.0.2.7' } } as never, 'build-box')
const askSession = sessionCapabilities({ provider: 'claude', sessionType: 'local', kind: 'ask' } as never)

const TOKEN = 'ghp_abcdefghijklmnopqrstuvwxyz'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  store.sections = []
  store.addSection.mockReset()
  // The real store appends; mirroring that here is what lets the select show
  // the section the dialog just created (it re-reads the store on render).
  store.addSection.mockImplementation((s: Section) => { store.sections = [...store.sections, s] })
  store.clearReview.mockReset()
  ask.launchAskConductor.mockClear()
  // These cases speak of a user whose last pick in a new button was Command.
  pickedLast('shell')
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

const q = <T extends Element = HTMLElement>(sel: string) => container.querySelector(sel) as T | null
const byTest = <T extends Element = HTMLElement>(id: string) => q<T>(`[data-testid="${id}"]`)
const within = <T extends Element = HTMLElement>(scopeId: string, sel: string) => q<T>(`[data-testid="${scopeId}"] ${sel}`)

function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}
function choose(el: HTMLSelectElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('change', { bubbles: true }))
}
function render(props: Record<string, unknown>) {
  const onConfirm = vi.fn()
  const onCancel = vi.fn()
  act(() => {
    root.render(React.createElement(CommandDialog, { onConfirm, onCancel, ...props } as never))
  })
  return { onConfirm, onCancel }
}
const pick = (kind: 'prompt' | 'shell' | 'page') => act(() => { byTest(`command-kind-${kind}`)!.click() })
const click = (id: string) => act(() => { byTest(id)!.click() })
const fill = (label: string, text: string) => act(() => {
  type(byTest<HTMLInputElement>('command-label')!, label)
  type(byTest<HTMLTextAreaElement>('command-text')!, text)
})
const submit = () => act(() => { byTest<HTMLButtonElement>('command-submit')!.click() })
const optionValues = () => Array.from(byTest<HTMLSelectElement>('command-section')!.options).map((o) => o.value)
const optionTexts = () => Array.from(byTest<HTMLSelectElement>('command-section')!.options).map((o) => o.textContent)
const argChip = (arg: string) => q(`button[aria-label="Remove argument ${arg}"]`)
const rowNames = () => Array.from(container.querySelectorAll('[data-testid="command-runs-in"] [role="radio"]:not([data-folded])')).map((r) => r.querySelector('.nd-row-n')!.textContent)
const checkedRow = () => q('[data-testid="command-runs-in"] [aria-checked="true"]')?.getAttribute('data-choice') ?? null
const secretToggle = () => byTest<HTMLInputElement>('command-secret-toggle')!
/** A row's words: its name and note, without its (decorative) mark. */
const rowWords = (id: string) => {
  const row = byTest(id)!.cloneNode(true) as HTMLElement
  row.querySelectorAll('[aria-hidden="true"], [aria-hidden=""], [role="img"]').forEach((m) => m.remove())
  return row.textContent
}

describe('a. the agent is "the agent", never a harness (#539)', () => {
  it('Prompt, then Agent as its one place (so Where it runs is not drawn), the same on any agent session, and names no harness', () => {
    const { onConfirm } = render({ capabilities: codex, configId: 'cfg' })
    expect(byTest('command-kind-prompt')!.textContent).toBe('Prompt')
    expect(container.textContent).not.toMatch(/claude|codex/i)
    pick('prompt')
    expect(byTest('command-field-runs')).toBeNull()
    expect(container.textContent).not.toMatch(/claude|codex/i)
    fill('Fix', 'fix it'); submit()
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ kind: 'prompt', target: 'claude' })
  })
})

describe('b. a session on another machine names it, and offers this computer', () => {
  it('a prompt runs on the agent; its place is not a choice, so Where it runs is not drawn', () => {
    render({ capabilities: sshClaude, configId: 'cfg' })
    pick('prompt')
    expect(byTest('command-field-runs')).toBeNull()
  })

  // The partner shell of an SSH session runs on the host. Command
  // buttons v1: a command can run there, or in a partner on this computer.
  it('a command: the machine by its name with its connection mark, then This computer with the here mark; the machine is chosen', () => {
    const { onConfirm } = render({ capabilities: sshClaude, configId: 'cfg' })
    expect(rowNames()).toEqual(['build-box', 'This computer'])
    expect(checkedRow()).toBe('session')
    expect(within('command-where-session', '[data-testid="place-mark-ssh"]')).not.toBeNull()
    // Review fix round: both rows end in the sidebar card's own connection
    // mark (PlaceMark), as the Partner menu's rows do: the machine's, and
    // this computer's (the approved cbMark('local')).
    expect(within('command-where-here', '[data-testid="place-mark-local"]')).not.toBeNull()
    expect(within('command-where-here', '[data-testid="command-here-mark"]')).toBeNull()
    // Never the address, nor a sentence.
    expect(container.innerHTML).not.toContain('192.0.2.7')
    expect(rowWords('command-where-session')).toBe('build-box')
    fill('Deploy', './deploy.ps1')
    submit()
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ target: 'partner', kind: 'shell' })
    expect('place' in onConfirm.mock.calls[0][0]).toBe(true)
    expect(onConfirm.mock.calls[0][0].place).toBeUndefined()
    click('command-where-here')
    submit()
    expect(onConfirm.mock.calls[1][0]).toMatchObject({ target: 'partner', kind: 'shell', place: 'here' })
  })

  it('a Global button notes that the machine is the session\'s, whichever tab it shows on', () => {
    render({ capabilities: sshClaude, configId: 'cfg', presetScope: 'global' })
    expect(rowWords('command-where-session')).toBe("build-boxsession's machine")
    click('command-scope-config')
    expect(rowWords('command-where-session')).toBe('build-box')
  })

  it('the machine\'s mark is its connection, as the sidebar draws it', () => {
    render({ capabilities: sshClaude, configId: 'cfg', machineConn: 'helper' })
    expect(within('command-where-session', '[data-testid="place-mark-helper"]')).not.toBeNull()
  })

  it('the preview chip ends in the here mark while the command runs on this computer', () => {
    render({ capabilities: sshClaude, configId: 'cfg' })
    const mark = () => within('command-preview', '[data-testid="command-here-mark"]')!
    expect(mark().hasAttribute('data-gone')).toBe(true)
    click('command-where-here')
    expect(mark().hasAttribute('data-gone')).toBe(false)
    pick('prompt')
    expect(mark().hasAttribute('data-gone')).toBe(true)
  })
})

describe('c. a secret is offered only where its value can arrive: a shell on this computer', () => {
  it('a terminal-only session on another machine: its own terminal and the machine say this computer only; this computer\'s partner takes it', () => {
    render({ capabilities: sshShell, configId: 'cfg' })
    expect(rowNames()).toEqual(['This terminal', 'build-box', 'This computer'])
    expect(checkedRow()).toBe('terminal')
    expect(secretToggle().disabled).toBe(true)
    expect(byTest('command-secret-unavailable')!.textContent).toBe('this computer only')
    click('command-where-session')
    expect(secretToggle().disabled).toBe(true)
    expect(byTest('command-secret-unavailable')!.textContent).toBe('this computer only')
    click('command-where-here')
    expect(secretToggle().disabled).toBe(false)
    expect(byTest('command-secret-unavailable')).toBeNull()
  })

  it('choosing the machine turns a secret off', () => {
    render({ capabilities: sshClaude, configId: 'cfg' })
    click('command-where-here')
    act(() => { secretToggle().click() })
    expect(secretToggle().checked).toBe(true)
    click('command-where-session')
    expect(secretToggle().checked).toBe(false)
    expect(secretToggle().disabled).toBe(true)
  })

  it('a session on this computer offers it for a command', () => {
    render({ capabilities: local, configId: 'cfg' })
    expect(secretToggle().disabled).toBe(false)
    expect(byTest('command-secret-unavailable')).toBeNull()
  })

  it('never for a prompt -- a reference typed into an agent is just text: the row is there, off, Command only', () => {
    render({ capabilities: local, configId: 'cfg' })
    pick('prompt')
    expect(secretToggle().disabled).toBe(true)
    expect(secretToggle().checked).toBe(false)
    expect(byTest('command-secret-unavailable')!.textContent).toBe('Command only')
  })
})

describe('d. a legacy SSH main-shell button that already carries a secret', () => {
  it('says this computer only, keeps the switch on so it can be turned off, and saving untouched keeps it -- nothing is deleted silently', () => {
    const { onConfirm } = render({
      capabilities: sshShell, configId: 'cfg',
      initial: { id: 'legacy1', label: 'Deploy', prompt: './deploy.ps1', scope: 'config', configId: 'cfg', target: 'claude', hasSecretArg: true, defaultArgs: ['-T {secret}'] },
    })
    expect(byTest('command-kind-shell')!.getAttribute('aria-checked')).toBe('true')
    expect(checkedRow()).toBe('terminal')
    expect(secretToggle().checked).toBe(true)
    expect(secretToggle().disabled).toBe(false)
    expect(byTest('command-secret-unavailable')!.textContent).toBe('this computer only')
    expect(byTest<HTMLButtonElement>('command-submit')!.disabled).toBe(false)
    submit()
    const [record, secret] = onConfirm.mock.calls[0]
    expect(record.hasSecretArg).toBe(true)
    expect(secret).toBeUndefined()
  })
})

describe('e. a page button opens the browser pane', () => {
  it('no Where it runs, and More holds what files it, with Secret and Send to all off', () => {
    render({ capabilities: local, configId: 'cfg' })
    pick('page')
    expect(byTest('command-field-runs')).toBeNull()
    for (const id of ['command-field-args', 'command-field-watch']) expect(byTest(id), id).toBeNull()
    for (const id of ['command-field-icon', 'command-field-colour', 'command-field-section', 'command-field-scope']) expect(byTest(id), id).not.toBeNull()
    expect(secretToggle().disabled).toBe(true)
    expect(byTest<HTMLInputElement>('command-broadcast-toggle')!.disabled).toBe(true)
    act(() => { type(byTest<HTMLInputElement>('command-page-url')!, 'https://docs.example.com') })
    expect(within('command-preview', '[data-testid="command-page-glyph"]')).not.toBeNull()
  })
})

describe('f. Shows in -- the band, in the words of shows-in-words (All configs, This config only)', () => {
  it('with a config both are enabled', () => {
    render({ capabilities: local, configId: 'cfg' })
    pick('prompt')
    expect(byTest<HTMLButtonElement>('command-scope-global')!.disabled).toBe(false)
    expect(byTest<HTMLButtonElement>('command-scope-config')!.disabled).toBe(false)
    expect(byTest('command-field-scope')!.textContent).toBe('Shows inAll configsThis config onlySelected configs')
  })

  it('without a config This config only is off, names why on a rest of the pointer, and the button saves as All configs', () => {
    const { onConfirm } = render({ capabilities: localNoConfig })
    pick('prompt')
    expect(byTest<HTMLButtonElement>('command-scope-config')!.disabled).toBe(true)
    expect(byTest('command-scope-config')!.getAttribute('title')).toBe('No saved config')
    expect(byTest('command-scope-global')!.getAttribute('aria-checked')).toBe('true')
    fill('Fix', 'fix lint')
    submit()
    expect(onConfirm.mock.calls[0][0].scope).toBe('global')
    expect(onConfirm.mock.calls[0][0].configId).toBeUndefined()
  })

  it('presetScope global starts on All configs even with a config; presetScope config starts on This config only', () => {
    render({ capabilities: local, configId: 'cfg', presetScope: 'global' })
    pick('prompt')
    expect(byTest('command-scope-global')!.getAttribute('aria-checked')).toBe('true')
    expect(byTest('command-scope-config')!.getAttribute('aria-checked')).toBe('false')
    act(() => { root.unmount() })
    root = createRoot(container)
    render({ capabilities: local, configId: 'cfg', presetScope: 'config' })
    pick('prompt')
    expect(byTest('command-scope-config')!.getAttribute('aria-checked')).toBe('true')
  })
})

describe('g. the Section field follows the band and is re-validated on a scope flip', () => {
  const seed = () => { store.sections = [{ id: 'g1', name: 'Ops', scope: 'global' }, { id: 'c1', name: 'Mine', scope: 'config', configId: 'cfg' }] }

  it('lists only this band\'s sections; a chosen section that is not in the new band is cleared', () => {
    seed()
    render({ capabilities: local, configId: 'cfg' })
    pick('prompt')
    expect(byTest('command-scope-config')!.getAttribute('aria-checked')).toBe('true')
    expect(optionTexts()).toContain('Mine')
    expect(optionTexts()).not.toContain('Ops')
    act(() => { choose(byTest<HTMLSelectElement>('command-section')!, 'c1') })
    expect(byTest<HTMLSelectElement>('command-section')!.value).toBe('c1')
    click('command-scope-global')
    expect(optionTexts()).toContain('Ops')
    expect(optionTexts()).not.toContain('Mine')
    expect(byTest<HTMLSelectElement>('command-section')!.value).toBe('')
    click('command-scope-config')
    expect(byTest<HTMLSelectElement>('command-section')!.value).toBe('')
  })

  it('"New section…" creates in the Global band when Global is chosen, and selects it', () => {
    seed()
    const { onConfirm } = render({ capabilities: local, configId: 'cfg' })
    pick('prompt')
    click('command-scope-global')
    expect(optionValues()).toContain('__new__')
    act(() => { choose(byTest<HTMLSelectElement>('command-section')!, '__new__') })
    expect(byTest('command-new-section-name')).not.toBeNull()
    act(() => { type(byTest<HTMLInputElement>('command-new-section-name')!, 'Fresh') })
    click('command-new-section-create')
    expect(store.addSection).toHaveBeenCalledTimes(1)
    expect(store.addSection.mock.calls[0][0]).toEqual({ id: 'test-id', name: 'Fresh', scope: 'global', configId: undefined })
    expect(byTest<HTMLSelectElement>('command-section')!.value).toBe('test-id')
    fill('Fix', 'fix lint')
    submit()
    expect(onConfirm.mock.calls[0][0].sectionId).toBe('test-id')
    expect(onConfirm.mock.calls[0][0].scope).toBe('global')
  })

  it('"New section…" creates in the Session band, bound to this config, when Session is chosen', () => {
    seed()
    render({ capabilities: local, configId: 'cfg' })
    pick('prompt')
    expect(byTest('command-scope-config')!.getAttribute('aria-checked')).toBe('true')
    act(() => { choose(byTest<HTMLSelectElement>('command-section')!, '__new__') })
    act(() => { type(byTest<HTMLInputElement>('command-new-section-name')!, 'Deploys') })
    click('command-new-section-create')
    expect(store.addSection.mock.calls[0][0]).toEqual({ id: 'test-id', name: 'Deploys', scope: 'config', configId: 'cfg' })
    expect(byTest<HTMLSelectElement>('command-section')!.value).toBe('test-id')
  })
})

describe('h. the record carries kind, icon and colour', () => {
  it('prompt -> kind prompt / target claude; shell -> kind shell; page -> kind page', () => {
    const { onConfirm } = render({ capabilities: local, configId: 'cfg' })
    pick('prompt'); fill('Fix', 'fix lint'); submit()
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ kind: 'prompt', target: 'claude' })
    pick('shell'); submit()
    expect(onConfirm.mock.calls[1][0]).toMatchObject({ kind: 'shell', target: 'partner' })
    pick('page')
    act(() => { type(byTest<HTMLInputElement>('command-page-url')!, 'https://docs.example.com') })
    submit()
    expect(onConfirm.mock.calls[2][0]).toMatchObject({ kind: 'page', target: 'claude' })
  })

  it('a new button\'s icon and colour follow its kind until one is picked', () => {
    const { onConfirm } = render({ capabilities: local, configId: 'cfg' })
    fill('Ship', 'ship it'); submit()
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ icon: 'play', color: '#A6E3A1' })
    pick('prompt'); submit()
    expect(onConfirm.mock.calls[1][0]).toMatchObject({ icon: 'chat', color: '#89B4FA' })
    pick('page')
    act(() => { type(byTest<HTMLInputElement>('command-page-url')!, 'https://docs.example.com') })
    submit()
    expect(onConfirm.mock.calls[2][0]).toMatchObject({ icon: 'globe', color: '#94E2D5' })
    act(() => { within('command-colours', '[aria-label="Mauve"]')!.click() })
    pick('prompt'); submit()
    expect(onConfirm.mock.calls[3][0]).toMatchObject({ icon: 'globe', color: '#CBA6F7' })
  })

  it('an edit keeps its icon and colour whatever its kind becomes', () => {
    const { onConfirm } = render({ capabilities: local, configId: 'cfg', initial: { id: 'e1', label: 'Old', prompt: 'fix', scope: 'global', target: 'claude', kind: 'prompt', icon: 'rocket', color: '#F38BA8' } })
    pick('shell'); submit()
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ icon: 'rocket', color: '#F38BA8' })
  })

  it('a picked glyph is saved by key; the monogram saves no icon', () => {
    const { onConfirm } = render({ capabilities: local, configId: 'cfg' })
    pick('prompt'); fill('Ship', 'ship it')
    click('command-icon-pick')
    act(() => { within('command-icon-picks', '[data-testid="icon-pick-rocket"]')!.click() })
    submit()
    expect(onConfirm.mock.calls[0][0].icon).toBe('rocket')
    act(() => { within('command-icon-picks', '[data-testid="icon-pick-monogram"]')!.click() })
    submit()
    expect(onConfirm.mock.calls[1][0].icon).toBeUndefined()
  })

  it('eleven named colour dots, one chosen; the one clicked is saved', () => {
    const { onConfirm } = render({ capabilities: local, configId: 'cfg' })
    const dots = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-testid="command-colours"] [role="radio"]'))
    expect(dots).toHaveLength(11)
    expect(dots.map((d) => d.getAttribute('aria-label'))).toEqual(['Blue', 'Green', 'Yellow', 'Red', 'Mauve', 'Teal', 'Peach', 'Sapphire', 'Pink', 'Lavender', 'Grey'])
    expect(dots.filter((d) => d.getAttribute('aria-checked') === 'true').map((d) => d.getAttribute('aria-label'))).toEqual(['Green'])
    fill('Ship', 'ship it')
    act(() => { within('command-colours', '[aria-label="Blue"]')!.click() })
    submit()
    expect(onConfirm.mock.calls[0][0].color).toBe('#89B4FA')
  })
})

describe('i. an existing colour outside the pastels is kept', () => {
  it('shows as a twelfth dot, chosen, named Kept colour', () => {
    render({
      capabilities: local, configId: 'cfg',
      initial: { id: 'old1', label: 'Old', prompt: 'fix', scope: 'global', target: 'claude', kind: 'prompt', color: '#FF5C8A' },
    })
    const dots = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-testid="command-colours"] [role="radio"]'))
    expect(dots).toHaveLength(12)
    const kept = dots[11]
    expect(kept.getAttribute('aria-label')).toBe('Kept colour')
    expect(kept.getAttribute('aria-checked')).toBe('true')
    expect(kept.getAttribute('data-colour')).toBe('#FF5C8A')
  })
})

describe('j. the preview draws the REAL chip, and nothing else', () => {
  const chip = () => within('command-preview', '[data-testid="command-chip"]')!
  const PIN_PATH = 'M12 17v5M5 8l7-5 7 5v9H5z'

  it('the kind\'s glyph first; the monogram once it is picked, with the label\'s letter', () => {
    render({ capabilities: local, configId: 'cfg' })
    expect(chip().querySelector('[data-testid="command-icon-glyph"]')!.getAttribute('data-icon')).toBe('play')
    click('command-icon-pick')
    act(() => { within('command-icon-picks', '[data-testid="icon-pick-monogram"]')!.click() })
    expect(chip().querySelector('[data-testid="command-icon-monogram"]')!.textContent).toBe('B')
    act(() => { type(byTest<HTMLInputElement>('command-label')!, 'Deploy') })
    expect(chip().querySelector('[data-testid="command-icon-monogram"]')!.textContent).toBe('D')
    act(() => { within('command-icon-picks', '[data-testid="icon-pick-rocket"]')!.click() })
    expect(chip().querySelector('[data-testid="command-icon-monogram"]')).toBeNull()
    expect(chip().querySelector('[data-testid="command-icon-glyph"]')!.getAttribute('data-icon')).toBe('rocket')
  })

  it('a pinned button shows its pin in the preview', () => {
    render({
      capabilities: local, configId: 'cfg',
      initial: { id: 'p1', label: 'Pinned', prompt: 'dir', scope: 'global', target: 'partner', kind: 'shell', pinned: true },
    })
    expect(chip().querySelector(`path[d="${PIN_PATH}"]`)).not.toBeNull()
    act(() => { root.unmount() })
    root = createRoot(container)
    render({
      capabilities: local, configId: 'cfg',
      initial: { id: 'p2', label: 'Loose', prompt: 'dir', scope: 'global', target: 'partner', kind: 'shell' },
    })
    expect(chip().querySelector(`path[d="${PIN_PATH}"]`)).toBeNull()
  })

  // The bar retired its GLOBAL/SESSION wordmarks (05394840).
  it('is WORDLESS: no band, kind, place or section in words, whatever is chosen', () => {
    store.sections = [{ id: 'g1', name: 'Ops', scope: 'global' }]
    render({ capabilities: local, configId: 'cfg' })
    expect(byTest('command-preview')!.textContent).toBe('Button')
    click('command-scope-global')
    act(() => { choose(byTest<HTMLSelectElement>('command-section')!, 'g1') })
    pick('prompt')
    expect(byTest('command-preview')!.textContent).toBe('Button')
    expect(byTest('command-preview-band')).toBeNull()
    expect(byTest('command-preview-section')).toBeNull()
    // The line a button types is drawn under its field, never in the head.
    expect(within('command-preview', '[data-testid="command-preview-line"]')).toBeNull()
  })

  it('draws NO cluster mark beside the chip, for any kind, nor a machine badge', () => {
    render({ capabilities: sshClaude, configId: 'cfg' })
    for (const k of ['shell', 'prompt', 'page'] as const) {
      pick(k)
      expect(within('command-preview', '[data-testid^="command-cluster-"]'), k).toBeNull()
      expect(within('command-preview', '[data-testid="command-machine-badge"]'), k).toBeNull()
    }
  })
})

describe('k. Ask Conductor leaves the dialog (Command buttons v1, question 6)', () => {
  it('no chip on any session, and nothing launches', () => {
    for (const caps of [local, askSession, sshClaude]) {
      render({ capabilities: caps, configId: 'cfg' })
      expect(byTest('command-ask-conductor')).toBeNull()
      expect(container.textContent).not.toContain('Ask Conductor')
      act(() => { root.unmount() })
      root = createRoot(container)
    }
    expect(ask.launchAskConductor).not.toHaveBeenCalled()
  })
})

describe('l. the upgrade review line (D13)', () => {
  const secretInitial = (over: Record<string, unknown> = {}) => ({
    id: 'r1', label: 'Deploy', prompt: './deploy.ps1', scope: 'global', target: 'partner', kind: 'shell',
    needsReview: ['secret-like-arg'], defaultArgs: ['-Token', TOKEN], ...over,
  })

  it('names the reason in a few words (in full on a rest of the pointer) with a one-click fix; the fix moves the value to the secret and {secret} into the line', () => {
    const { onConfirm } = render({ capabilities: local, configId: 'cfg', initial: secretInitial() })
    expect(byTest('command-review-banner')).not.toBeNull()
    const reason = byTest('command-review-reason-secret-like-arg')!
    expect(reason.textContent).toBe('Secret in argumentMake secret')
    expect(reason.getAttribute('title')).toBe(describeReviewReason('secret-like-arg'))
    expect(argChip(TOKEN)).not.toBeNull()
    click('command-review-fix-secret')
    expect(secretToggle().checked).toBe(true)
    expect(byTest<HTMLInputElement>('command-secret-value')!.value).toBe(TOKEN)
    expect(argChip('-Token')).not.toBeNull()
    expect(argChip('{secret}')).not.toBeNull()
    expect(argChip(TOKEN)).toBeNull()
    expect(container.textContent).not.toContain(TOKEN)
    expect(byTest('command-review-reason-secret-like-arg')).toBeNull()
    submit()
    const [record, secret] = onConfirm.mock.calls[0]
    expect(record.hasSecretArg).toBe(true)
    expect(record.defaultArgs).toEqual(['-Token', '{secret}'])
    expect(secret).toBe(TOKEN)
    expect(JSON.stringify(record)).not.toContain(TOKEN)
  })

  it('a flag and value in ONE chip becomes "-Token {secret}"', () => {
    const { onConfirm } = render({ capabilities: local, configId: 'cfg', initial: secretInitial({ defaultArgs: [`-Token ${TOKEN}`] }) })
    click('command-review-fix-secret')
    expect(argChip('-Token {secret}')).not.toBeNull()
    expect(byTest<HTMLInputElement>('command-secret-value')!.value).toBe(TOKEN)
    submit()
    const [record, secret] = onConfirm.mock.calls[0]
    expect(record.defaultArgs).toEqual(['-Token {secret}'])
    expect(secret).toBe(TOKEN)
    expect(JSON.stringify(record)).not.toContain(TOKEN)
  })

  it('an All configs prompt inert on shell configs offers This config only, which flips the scope', () => {
    render({
      capabilities: local, configId: 'cfg',
      initial: { id: 'p1', label: 'Fix', prompt: 'fix lint', scope: 'global', target: 'claude', kind: 'prompt', needsReview: ['prompt-inert-on-shell-configs'] },
    })
    const reason = byTest('command-review-reason-prompt-inert-on-shell-configs')!
    expect(reason.textContent).toBe('Greyed on terminalsThis config only')
    expect(reason.getAttribute('title')).toBe(describeReviewReason('prompt-inert-on-shell-configs'))
    expect(byTest('command-scope-global')!.getAttribute('aria-checked')).toBe('true')
    click('command-review-fix-session')
    expect(byTest('command-scope-config')!.getAttribute('aria-checked')).toBe('true')
    expect(byTest('command-review-reason-prompt-inert-on-shell-configs')).toBeNull()
    expect(byTest('command-review-banner')).toBeNull()
  })

  it('"section dissolved" and "SSH partner is local" are words only -- nothing to fix, just to know', () => {
    render({
      capabilities: local, configId: 'cfg',
      initial: { id: 's1', label: 'X', prompt: 'dir', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell', needsReview: ['section-dissolved', 'ssh-partner-is-local'] },
    })
    expect(byTest('command-review-reason-section-dissolved')!.textContent).toBe('Section merged')
    expect(byTest('command-review-reason-section-dissolved')!.getAttribute('title')).toBe(describeReviewReason('section-dissolved'))
    expect(byTest('command-review-reason-ssh-partner-is-local')!.textContent).toBe('Check its place')
    expect(byTest('command-review-reason-ssh-partner-is-local')!.getAttribute('title')).toBe(describeReviewReason('ssh-partner-is-local'))
    expect(byTest('command-review-fix-secret')).toBeNull()
    expect(byTest('command-review-fix-session')).toBeNull()
  })

  it('Keep clears the tag in the store and hides the line', () => {
    render({
      capabilities: local, configId: 'cfg',
      initial: { id: 's1', label: 'X', prompt: 'dir', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell', needsReview: ['section-dissolved'] },
    })
    expect(byTest('command-review-dismiss')!.textContent).toBe('Keep')
    click('command-review-dismiss')
    expect(store.clearReview).toHaveBeenCalledWith('s1')
    expect(byTest('command-review-banner')).toBeNull()
  })

  it('no line on a new command, nor on an edit with nothing to review', () => {
    render({ capabilities: local, configId: 'cfg' })
    expect(byTest('command-review-banner')).toBeNull()
    act(() => { root.unmount() })
    root = createRoot(container)
    render({
      capabilities: local, configId: 'cfg',
      initial: { id: 'ok1', label: 'Fine', prompt: 'dir', scope: 'global', target: 'partner', kind: 'shell', needsReview: [] },
    })
    expect(byTest('command-review-banner')).toBeNull()
  })

  it('the secret fix is withheld where a secret cannot be delivered (SSH main shell) -- the reason still shows', () => {
    render({
      capabilities: sshShell, configId: 'cfg',
      initial: secretInitial({ id: 'm1', scope: 'config', configId: 'cfg', target: 'claude' }),
    })
    expect(byTest('command-review-reason-secret-like-arg')).not.toBeNull()
    expect(byTest('command-review-fix-secret')).toBeNull()
    expect(byTest('command-secret-unavailable')!.textContent).toBe('this computer only')
  })
})

describe('m. Escape', () => {
  const esc = (id: string) => act(() => { byTest(id)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })

  it('cancels the dialog', () => {
    const { onCancel } = render({ capabilities: local, configId: 'cfg' })
    pick('prompt')
    esc('command-label')
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('closes only the open control first: the new section name, the argument field, the icon picks', () => {
    const { onCancel } = render({ capabilities: local, configId: 'cfg' })
    act(() => { choose(byTest<HTMLSelectElement>('command-section')!, '__new__') })
    expect(byTest('command-new-section-name')).not.toBeNull()
    esc('command-new-section-name')
    expect(byTest('command-new-section-name')).toBeNull()
    expect(byTest('command-section')).not.toBeNull()
    click('command-arg-add')
    esc('command-arg-input')
    expect(byTest('command-arg-input')).toBeNull()
    click('command-icon-pick')
    expect(byTest('command-icon-picks')!.hidden).toBe(false)
    esc('command-icon-pick')
    expect(byTest('command-icon-picks')!.hidden).toBe(true)
    expect(onCancel).not.toHaveBeenCalled()
    esc('command-label')
    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})
