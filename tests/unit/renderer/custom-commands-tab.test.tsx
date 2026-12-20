// @vitest-environment jsdom
/**
 * Settings → Custom Commands (ADR-018 D11, M4) -- kept deliberately SMALL.
 *
 * WHY these tests exist: the owner cut this page down to four cards -- Command
 * bar, Core tools, Snap, Commands -- and explicitly fenced out Density, Default
 * icon, a Sections panel, Command secrets and Export/Import (the canvas design
 * still shows them; the built page must not). A later "helpful" addition is the
 * regression this file guards against, alongside the behaviour the four cards
 * DO have:
 *   - Command bar: the overflow radio and "Show the command bar" really write
 *     the shared commandBarStore (the bar's own menu reads the same state);
 *   - Core tools: every hidden tool comes back from here -- per-session hides
 *     name the live session, a dead session is "a closed session", and the
 *     Logs row points at the General privacy toggle;
 *   - Snap: while the folder holds pictures an earlier build kept, one line
 *     with their count and size and Clear (2.1.3-beta.32:
 *     auto-delete went, the app keeps none now); the card is drawn on every
 *     system, with a state where it has nothing else ("No pictures" on macOS and Linux;
 *     "Not readable" on every system when the folder cannot be read); and there is no Button
 *     colour (2.1.3-beta.22: nothing drew the Snap button in it, so the
 *     control did nothing);
 *   - Commands: a plain searchable list -- the chip, then its kind and place
 *     in words, then where it shows, no sentence (Command buttons v1,
 *     question 7) -- with Edit (re-uses CommandDialog, the secret goes to the
 *     keychain) and Delete (a ConfirmCard that says what Global costs); and
 *     (#333) what prompt buttons do, Send the prompt or Type it only, saved
 *     to the settings main reads at each press.
 * Stores the page mutates (commandBarStore, magicButtonStore) are REAL; the
 * rest are mocked so the tab renders on its own without the whole app.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// --- commands: mutable so a test can change what exists BEFORE rendering; the
// store mock reads them at call time rather than closing over a snapshot.
const G1 = { id: 'g1', label: 'Fix lint', prompt: 'fix the lint errors', scope: 'global' as const, target: 'claude' as const }
const C1 = { id: 'c1', label: 'Deploy', prompt: 'npm run deploy', scope: 'config' as const, configId: 'cfg', target: 'partner' as const, defaultArgs: ['--token', 'abc123'], needsReview: ['secret-like-arg'], sectionId: 'sec-1' }
const P1 = { id: 'p1', label: 'Docs', prompt: '', scope: 'global' as const, kind: 'page' as const, pageUrl: 'https://x' }
const S1 = { id: 's1', label: 'Remote build', prompt: 'make', scope: 'config' as const, configId: 'ssh1', target: 'partner' as const }
const ORPHAN = { id: 'd1', label: 'Orphan', prompt: 'echo', scope: 'config' as const, configId: 'gone', target: 'claude' as const }
const ALL = [G1, C1, P1, S1]
let COMMANDS: Array<Record<string, unknown>> = ALL
let SECTIONS: Array<Record<string, unknown>> = [{ id: 'sec-1', name: 'Release', scope: 'config', configId: 'cfg' }]
const removeCommand = vi.fn()
const updateCommand = vi.fn()
vi.mock('../../../src/renderer/stores/commandStore', () => ({
  useCommandStore: () => ({
    get commands() { return COMMANDS },
    get sections() { return SECTIONS },
    removeCommand,
    updateCommand,
  }),
}))

// --- two live sessions; 's-9' in a hide entry is a session that no longer exists.
vi.mock('../../../src/renderer/stores/sessionStore', () => ({
  useSessionStore: (sel: any) => sel({ sessions: [{ id: 's-1', label: 'Alpha' }, { id: 's-2', label: 'Beta' }], activeSessionId: 's-2' }),
}))

// --- a local Claude config and an SSH config (its partner shell is on THIS PC).
vi.mock('../../../src/renderer/stores/configStore', () => ({
  useConfigStore: (sel: any) => sel({
    configs: [
      { id: 'cfg', label: 'My project', sessionType: 'local', provider: 'claude' },
      { id: 'ssh1', label: 'Box', sessionType: 'ssh', provider: 'claude', sshConfig: { host: 'box' } },
    ],
  }),
}))

// --- the General → Transcripts → Indexing switch the Logs row points at,
// and (#333) what prompt buttons do; a choice saves through updateSettings.
let SETTINGS: Record<string, unknown> = { loggingEnabled: true }
const updateSettings = vi.fn(async (updates: Record<string, unknown>) => { SETTINGS = { ...SETTINGS, ...updates } })
vi.mock('../../../src/renderer/stores/settingsStore', () => ({
  useSettingsStore: (sel: any) => sel({ settings: SETTINGS, updateSettings }),
}))


// --- Toggle from SettingsPage, as a real button so aria-pressed and the click are observable.
vi.mock('../../../src/renderer/components/SettingsPage', () => ({
  Toggle: ({ on, onClick, label }: { on: boolean; onClick: () => void; label?: string }) =>
    React.createElement('button', { type: 'button', 'aria-pressed': on, 'aria-label': label, onClick }),
}))

// --- CommandDialog as a marker: the props it was opened with are visible on the
// marker, and the onConfirm it was given is parked on a global for a test to call.
vi.mock('../../../src/renderer/components/CommandDialog', () => ({
  default: (p: any) => {
    ;(globalThis as any).__cccDialogProps = p
    return React.createElement('div', {
      'data-testid': 'dialog-mock',
      'data-initial': p.initial?.id,
      'data-config': p.configId ?? '',
      'data-agent': p.capabilities?.agentName,
      'data-remote': p.capabilities?.remoteHost ?? '',
    })
  },
}))

// The REAL commandBarStore and magicButtonStore; their persistence goes through this mock.
vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(), saveConfigDebounced: vi.fn() }))

// --- the Snap card's pictures line (2.1.3-beta.32): what main's summary
// answers, mutable per test; Clear is counted.
let PICTURES: Record<string, unknown> = { ok: true, count: 0, bytes: 0 }
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window?.electronAPI,
  credentials: { save: vi.fn(), delete: vi.fn() },
  pictures: { summary: vi.fn(async () => PICTURES), clear: vi.fn(async () => ({ ok: true, removed: 0, bytes: 0, left: 0 })) },
}

const { CustomCommandsTab } = await import('../../../src/renderer/components/settings/CustomCommandsTab')
const { useCommandBarStore, coerceCommandBarUi, CORE_TOOL_IDS } = await import('../../../src/renderer/stores/commandBarStore')
const { useMagicButtonStore } = await import('../../../src/renderer/stores/magicButtonStore')

let container: HTMLDivElement
let root: Root

const render = () => { act(() => { root.render(React.createElement(CustomCommandsTab)) }) }
/** Render, then let the pictures line's summary arrive. */
const renderReady = async () => { render(); await act(async () => {}) }
/** The page opened afresh (Settings left and opened again): it reads the folder again. */
const reopen = async () => { act(() => { root.unmount() }); root = createRoot(container); await renderReady() }
const setPlatform = (p: string | undefined) => { (window as unknown as { electronPlatform?: string }).electronPlatform = p }
const pictures = () => (globalThis as any).window.electronAPI.pictures as { summary: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn> }
const byTestId = (id: string, within: ParentNode = container) => within.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const allByTestId = (id: string, within: ParentNode = container) => Array.from(within.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`))
const must = (id: string, within: ParentNode = container): HTMLElement => {
  const el = byTestId(id, within)
  if (!el) throw new Error(`expected [data-testid="${id}"] on screen`)
  return el
}
const click = (el: Element | null | undefined) => {
  if (!el) throw new Error('expected an element to click')
  act(() => { (el as HTMLElement).click() })
}
/** Type into a controlled input the way a user would: the native setter (so
 *  React's value tracker sees a change) then an `input` event. */
const typeInto = (el: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  act(() => {
    setter.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const toggleLabelled = (label: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
const rowFor = (id: string) => allByTestId('settings-command-row').find((r) => r.getAttribute('data-command-id') === id)
const rowIds = () => allByTestId('settings-command-row').map((r) => r.getAttribute('data-command-id'))
const credentials = () => (globalThis as any).window.electronAPI.credentials as { save: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> }
const dialogProps = () => (globalThis as any).__cccDialogProps
const cancelButton = (card: Element) => Array.from(card.querySelectorAll('button')).find((b) => b.textContent === 'Cancel')

beforeEach(() => {
  updateSettings.mockClear()
  COMMANDS = ALL
  SECTIONS = [{ id: 'sec-1', name: 'Release', scope: 'config', configId: 'cfg' }]
  SETTINGS = { loggingEnabled: true }
  removeCommand.mockClear()
  updateCommand.mockClear()
  credentials().save.mockClear()
  credentials().delete.mockClear()
  delete (globalThis as any).__cccDialogProps
  useCommandBarStore.setState({ state: coerceCommandBarUi({}), isLoaded: true })
  useMagicButtonStore.setState({ settings: {}, isLoaded: true })
  // Windows, so the Snap card is drawn with no pictures in the folder too.
  setPlatform('win32')
  PICTURES = { ok: true, count: 0, bytes: 0 }
  pictures().summary.mockClear()
  pictures().clear.mockClear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  setPlatform(undefined)
})

describe('the page is the four cards the owner kept, and nothing the owner cut', () => {
  it('renders exactly Command bar, Core tools, Snap and Commands -- no Density, Default icon, Sections, Command secrets, Export or Import', () => {
    render()
    // Exactly four cards, by identity and by count.
    expect(byTestId('settings-command-bar')).not.toBeNull()
    expect(byTestId('settings-core-tools')).not.toBeNull()
    expect(byTestId('settings-snap')).not.toBeNull()
    expect(byTestId('settings-commands')).not.toBeNull()
    expect(container.querySelectorAll('.settings-card')).toHaveLength(4)
    expect(Array.from(container.querySelectorAll('h3')).map((h) => h.textContent)).toEqual(['Command bar', 'Core tools', 'Snap', 'Commands'])
    // The "keep it small" fence: the canvas design still draws these; the page must not.
    const text = container.textContent ?? ''
    expect(text).not.toContain('Density')
    expect(text).not.toContain('Default icon')
    expect(text).not.toContain('Command secrets')
    expect(text).not.toContain('Export')
    expect(text).not.toContain('Import')
    expect(Array.from(container.querySelectorAll('h3')).map((h) => h.textContent)).not.toContain('Sections')
  })
})

describe('Command bar card -- writes the shared commandBarStore', () => {
  it('offers no row choice (2.1.3-beta.38): the bar is one row, so the card has no radio and no line about rows', () => {
    render()
    const card = must('settings-command-bar')
    expect(byTestId('settings-overflow-fold')).toBeNull()
    expect(byTestId('settings-overflow-wrap2')).toBeNull()
    expect(card.querySelector('[role="radiogroup"], input[type="radio"]')).toBeNull()
    expect(card.querySelector('h3 + p'), 'the card\'s hint line under its title').toBeNull()
    expect(card.textContent).not.toMatch(/one row|two rows/i)
  })

  it('"Show the command bar" is on while barCollapsed is false; clicking it collapses the bar, and again restores it', () => {
    render()
    const toggle = toggleLabelled('Show the command bar')
    expect(toggle).not.toBeNull()
    expect(toggle!.getAttribute('aria-pressed')).toBe('true')
    expect(useCommandBarStore.getState().state.barCollapsed).toBe(false)
    click(toggle)
    expect(useCommandBarStore.getState().state.barCollapsed).toBe(true)
    expect(toggleLabelled('Show the command bar')!.getAttribute('aria-pressed')).toBe('false')
    click(toggleLabelled('Show the command bar'))
    expect(useCommandBarStore.getState().state.barCollapsed).toBe(false)
    expect(toggleLabelled('Show the command bar')!.getAttribute('aria-pressed')).toBe('true')
  })
})

describe('Core tools card -- where hidden tools come back', () => {
  it('lists one row per Core tool, each "Shown" by default; Snap and Transcripts carry their caveats', () => {
    render()
    expect(CORE_TOOL_IDS).toEqual(['snap', 'canvas', 'logs', 'browser', 'artifacts', 'partner', 'notes'])
    for (const tool of CORE_TOOL_IDS) {
      expect(byTestId(`settings-core-${tool}`), `row for ${tool}`).not.toBeNull()
      expect(must(`settings-core-${tool}-status`).textContent?.startsWith('Shown'), `${tool} status`).toBe(true)
      // Nothing to restore: no "Show everywhere" on a shown tool.
      expect(byTestId(`settings-core-${tool}-show`), `${tool} show link`).toBeNull()
    }
    expect(must('settings-core-snap-status').textContent).toContain('not in terminal-only sessions')
    expect(must('settings-core-logs-status').textContent).toContain('General → Transcripts → Indexing')
    // A plain tool carries no caveat.
    expect(must('settings-core-canvas-status').textContent).toBe('Shown')
  })

  it('Transcripts says it is off when General → Transcripts → Indexing is off', () => {
    SETTINGS = { loggingEnabled: false }
    render()
    const status = must('settings-core-logs-status').textContent ?? ''
    expect(status).toMatch(/\boff\b/)
    expect(status).toContain('General → Transcripts → Indexing')
    // Still a row that starts with its visibility -- the caveat is appended, not a replacement.
    expect(status.startsWith('Shown')).toBe(true)
  })

  it('a tool hidden everywhere reads "Hidden everywhere" and "Show everywhere" clears it in the store', () => {
    useCommandBarStore.setState({ state: coerceCommandBarUi({ hiddenCoreTools: { everywhere: ['partner'], bySession: {} } }) })
    render()
    expect(must('settings-core-partner-status').textContent).toContain('Hidden everywhere')
    const show = must('settings-core-partner-show')
    expect(show.textContent).toBe('Show everywhere')
    // The other tools are untouched.
    expect(must('settings-core-snap-status').textContent?.startsWith('Shown')).toBe(true)
    click(show)
    expect(useCommandBarStore.getState().state.hiddenCoreTools.everywhere).toEqual([])
    expect(must('settings-core-partner-status').textContent?.startsWith('Shown')).toBe(true)
    expect(byTestId('settings-core-partner-show')).toBeNull()
  })

  it('a tool hidden in sessions names the live one and calls a dead one "a closed session"; "Show everywhere" clears every session', () => {
    useCommandBarStore.setState({ state: coerceCommandBarUi({ hiddenCoreTools: { everywhere: [], bySession: { 's-1': ['canvas'], 's-9': ['canvas'] } } }) })
    render()
    expect(must('settings-core-canvas-status').textContent).toContain('Hidden in 2 sessions (Alpha, a closed session)')
    click(must('settings-core-canvas-show'))
    expect(useCommandBarStore.getState().state.hiddenCoreTools.bySession).toEqual({})
    expect(must('settings-core-canvas-status').textContent?.startsWith('Shown')).toBe(true)
    expect(byTestId('settings-core-canvas-show')).toBeNull()
  })

  it('a bar saved with the page button hidden comes back under its new name, Transcripts (2.1.3-beta.42), and shows it again from there', () => {
    useCommandBarStore.setState({ state: coerceCommandBarUi({ hiddenCoreTools: { everywhere: ['logs'], bySession: { 's-2': ['logs'] } } }) })
    render()
    expect(must('settings-core-logs').textContent).toContain('Transcripts')
    expect(must('settings-core-logs').textContent).not.toMatch(/\bLogs\b/)
    expect(must('settings-core-logs-status').textContent).toContain('Hidden everywhere')
    click(must('settings-core-logs-show'))
    expect(useCommandBarStore.getState().state.hiddenCoreTools.everywhere).toEqual([])
    expect(useCommandBarStore.getState().state.hiddenCoreTools.bySession).toEqual({})
  })

  it('one session is singular: "Hidden in 1 session (Beta)"', () => {
    useCommandBarStore.setState({ state: coerceCommandBarUi({ hiddenCoreTools: { everywhere: [], bySession: { 's-2': ['logs'] } } }) })
    render()
    expect(must('settings-core-logs-status').textContent).toContain('Hidden in 1 session (Beta)')
  })
})

describe('Snap card -- the pictures an earlier build kept, and no auto-delete (2.1.3-beta.32)', () => {
  // Mutation to prove this can fail: put the Button colour swatches back in
  // the Snap card. Nothing draws the Snap button in that colour (the button's
  // only read of it went with the path route, and it was
  // ignored there), so the control would do nothing.
  it('has no Button colour: nothing draws the Snap button in one', async () => {
    await renderReady()
    const card = must('settings-snap')
    expect(card.querySelector('[data-testid="settings-snap-colours"]')).toBeNull()
    expect(card.textContent).not.toMatch(/colour/i)
    expect(card.querySelectorAll('button[aria-label^="Colour "]')).toHaveLength(0)
  })

  // Plan D17: auto-delete went (the app keeps no picture). Mutant: the
  // toggle or the days field put back.
  it('has no auto-delete: no toggle, no days field, and no sentence under the title', async () => {
    await renderReady()
    const card = must('settings-snap')
    expect(toggleLabelled('Delete screenshots automatically')).toBeNull()
    expect(byTestId('settings-snap-days')).toBeNull()
    expect(card.textContent).not.toMatch(/delete|days|right-click/i)
    expect(card.querySelector('h3 + p')).toBeNull()
  })

  // Plan D18, L2.5: one line while the folder holds pictures: the state (a
  // count and a size) and one action, Clear. No sentence. Mutants: a
  // sentence on the line; the line shown with none.
  it('while the folder holds pictures: one line, the count and the size, and Clear; nothing else', async () => {
    PICTURES = { ok: true, count: 3255, bytes: 160 * 1024 * 1024, oldest: 1 }
    await renderReady()
    const line = must('settings-snap-pictures')
    expect(must('settings-snap-pictures-state').textContent).toBe('3,255 pictures · 160 MB')
    expect(must('settings-snap-pictures-clear').textContent).toBe('Clear')
    expect(line.textContent).toBe('3,255 pictures · 160 MBClear')
    expect(pictures().summary).toHaveBeenCalledTimes(1)
    expect(pictures().clear).not.toHaveBeenCalled()
  })

  it('Clear asks main once, then reads the folder again: the line goes when none are left', async () => {
    PICTURES = { ok: true, count: 1, bytes: 2048, oldest: 1 }
    await renderReady()
    expect(must('settings-snap-pictures-state').textContent).toBe('1 picture · 2 KB')
    PICTURES = { ok: true, count: 0, bytes: 0 }
    click(must('settings-snap-pictures-clear'))
    await act(async () => {})
    expect(pictures().clear).toHaveBeenCalledTimes(1)
    expect(pictures().summary).toHaveBeenCalledTimes(2)
    expect(byTestId('settings-snap-pictures')).toBeNull()
  })

  it('on Windows with no pictures there is no line and no state: the card holds the engine choice alone', async () => {
    PICTURES = { ok: true, count: 0, bytes: 0 }
    await reopen()
    expect(byTestId('settings-snap-pictures')).toBeNull()
    expect(byTestId('settings-snap-pictures-none')).toBeNull()
    expect(byTestId('settings-snap-engine')).not.toBeNull()
    expect(byTestId('settings-snap')).not.toBeNull()
  })

  // A folder that cannot be read is said on every system, Windows included:
  // the engine choice stays, with the state beside it. Mutant: the state
  // limited to macOS and Linux (the Windows card says nothing).
  it('on Windows a folder that could not be read shows "Not readable" beside the engine choice', async () => {
    PICTURES = { ok: false, why: 'the folder could not be read (EACCES)' }
    await reopen()
    expect(byTestId('settings-snap-pictures')).toBeNull()
    expect(must('settings-snap-pictures-none').textContent).toBe('Not readable')
    expect(byTestId('settings-snap-engine')).not.toBeNull()
    expect(must('settings-snap').textContent).toContain('Not readable')
  })

  // The Snap button's menu has "Screenshot settings…" on every system and opens
  // this page. macOS and Linux have no other Snap setting, so with nothing to
  // clear the card says so, in a state and no sentence. Mutants: the card not
  // drawn with nothing to clear (the menu opens a page with nothing about Snap);
  // a sentence in place of the state.
  it('on macOS and Linux the card is always drawn: the pictures line while there are some, else a state', async () => {
    for (const p of ['darwin', 'linux']) {
      setPlatform(p)
      PICTURES = { ok: true, count: 0, bytes: 0 }
      await reopen()
      expect(byTestId('settings-snap'), p).not.toBeNull()
      expect(byTestId('settings-snap-engine'), p).toBeNull()
      expect(byTestId('settings-snap-pictures'), p).toBeNull()
      expect(must('settings-snap-pictures-none').textContent, p).toBe('No pictures')
      expect(must('settings-snap').textContent, p).toBe('SnapNo pictures')

      PICTURES = { ok: false, why: 'the folder could not be read (EACCES)' }
      await reopen()
      expect(must('settings-snap-pictures-none').textContent, p).toBe('Not readable')

      PICTURES = { ok: true, count: 2, bytes: 4096, oldest: 1 }
      await reopen()
      expect(must('settings-snap-pictures-state').textContent, p).toBe('2 pictures · 4 KB')
      expect(byTestId('settings-snap-pictures-none'), p).toBeNull()
    }
  })

  it('before the folder has been read the card has no state yet: nothing flashes', async () => {
    setPlatform('darwin')
    render()
    expect(byTestId('settings-snap')).not.toBeNull()
    expect(byTestId('settings-snap-pictures-none')).toBeNull()
    await act(async () => {})
    expect(must('settings-snap-pictures-none').textContent).toBe('No pictures')
  })
})

describe('Commands card -- what prompt buttons do (#333)', () => {
  it('"Send the prompt" is the default; "Type it only" saves type, and back again saves send; the line says where it applies', () => {
    render()
    const card = must('settings-commands')
    const choice = must('settings-prompt-buttons', card)
    expect(choice.textContent).toContain('Prompt buttons:')
    expect(choice.textContent).toContain('Applies to every session, on this computer and over SSH. Shell line buttons always run.')
    const send = must('settings-prompt-buttons-send') as HTMLInputElement
    const type = must('settings-prompt-buttons-type') as HTMLInputElement
    expect(send.closest('label')?.textContent).toBe('Send the prompt')
    expect(type.closest('label')?.textContent).toBe('Type it only')
    expect(send.checked).toBe(true)
    expect(type.checked).toBe(false)
    click(type)
    expect(updateSettings).toHaveBeenCalledTimes(1)
    expect(updateSettings).toHaveBeenLastCalledWith({ commandPromptButtons: 'type' })
    render()
    expect((must('settings-prompt-buttons-type') as HTMLInputElement).checked).toBe(true)
    click(must('settings-prompt-buttons-send'))
    expect(updateSettings).toHaveBeenLastCalledWith({ commandPromptButtons: 'send' })
  })

  it('a saved value that is not exactly type shows Send the prompt', () => {
    SETTINGS = { loggingEnabled: true, commandPromptButtons: 'Type' }
    render()
    expect((must('settings-prompt-buttons-send') as HTMLInputElement).checked).toBe(true)
  })
})

describe('Commands card -- a plain searchable list', () => {
  it('lists one row per command with its chip, then its kind and place in words, where it shows and its section, no sentence', () => {
    render()
    expect(rowIds()).toEqual(['g1', 'c1', 'p1', 's1'])
    for (const id of ['g1', 'c1', 'p1', 's1']) {
      const row = rowFor(id)!
      const chip = byTestId('command-chip', row)
      expect(chip, `chip in row ${id}`).not.toBeNull()
      expect(chip!.getAttribute('data-command-id')).toBe(id)
    }
    const words = (id: string) => byTestId('settings-command-words', rowFor(id)!)?.textContent
    // g1: an All configs prompt to the agent; no harness named (2.1.3-beta.31).
    expect(words('g1')).toBe('Prompt · Agent · All configs')
    // c1: a Session command in the partner on this computer, in a section.
    expect(words('c1')).toBe('Command · This computer · My project · Release')
    // p1: a page button has no place.
    expect(words('p1')).toBe('Page · All configs')
    // s1: on an SSH config the partner runs on its machine, named as
    // the sidebar names it.
    expect(words('s1')).toBe('Command · box · Box')
    for (const id of ['g1', 'c1', 'p1', 's1']) expect(rowFor(id)!.textContent).not.toMatch(/this PC|runs in|shows in/)
  })

  it('a button set to this computer on an SSH config says This computer', () => {
    COMMANDS = [{ ...S1, place: 'here' }]
    render()
    expect(byTestId('settings-command-words', rowFor('s1')!)?.textContent).toBe('Command · This computer · Box')
  })

  it('a command scoped to a config that no longer exists shows in "Deleted config"', () => {
    COMMANDS = [...ALL, ORPHAN]
    render()
    expect(rowFor('d1')!.textContent).toContain('Deleted config')
  })

  it('search narrows the list by label; nothing matching says so; no commands at all points at the bar\'s Add button', () => {
    render()
    expect(byTestId('settings-commands-empty')).toBeNull()
    typeInto(must('settings-commands-search') as HTMLInputElement, 'lint')
    expect(rowIds()).toEqual(['g1'])
    typeInto(must('settings-commands-search') as HTMLInputElement, 'zzz-nothing')
    expect(rowIds()).toEqual([])
    expect(must('settings-commands-empty').textContent).toBe('Nothing matches.')
    // Clearing the search brings everything back.
    typeInto(must('settings-commands-search') as HTMLInputElement, '')
    expect(rowIds()).toEqual(['g1', 'c1', 'p1', 's1'])
    // With no commands at all the empty text is an instruction, not a shrug.
    act(() => { root.unmount() })
    container.remove()
    COMMANDS = []
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    render()
    expect(rowIds()).toEqual([])
    expect(must('settings-commands-empty').textContent).toContain('Add button')
  })

  it('"Needs review" shows the count and, checked, leaves only the commands that need it', () => {
    render()
    const filter = must('settings-commands-review-filter') as HTMLInputElement
    expect(filter.checked).toBe(false)
    expect(filter.parentElement?.textContent).toContain('Needs review (1)')
    click(filter)
    expect((byTestId('settings-commands-review-filter') as HTMLInputElement).checked).toBe(true)
    expect(rowIds()).toEqual(['c1'])
    click(byTestId('settings-commands-review-filter'))
    expect(rowIds()).toEqual(['g1', 'c1', 'p1', 's1'])
  })

  it('with nothing to review the label has no count', () => {
    COMMANDS = [G1, P1]
    render()
    expect(must('settings-commands-review-filter').parentElement?.textContent?.trim()).toBe('Needs review')
  })
})

describe('Commands card -- Edit re-uses CommandDialog with the command\'s own config and capabilities', () => {
  it('Edit on a config command opens the dialog with that command, its config, and the config\'s agent', () => {
    render()
    expect(byTestId('dialog-mock')).toBeNull()
    click(byTestId('settings-command-edit', rowFor('c1')!))
    const dlg = must('dialog-mock')
    expect(dlg.getAttribute('data-initial')).toBe('c1')
    expect(dlg.getAttribute('data-config')).toBe('cfg')
    expect(dlg.getAttribute('data-agent')).toBe('Claude')
    expect(dlg.getAttribute('data-remote')).toBe('')
    expect(dialogProps().configName).toBe('My project')
    expect(dialogProps().capabilities.panesOnDifferentMachines).toBe(false)
  })

  it('Edit on an SSH-config command passes capabilities with the remote host', () => {
    render()
    click(byTestId('settings-command-edit', rowFor('s1')!))
    const dlg = must('dialog-mock')
    expect(dlg.getAttribute('data-initial')).toBe('s1')
    expect(dlg.getAttribute('data-config')).toBe('ssh1')
    expect(dlg.getAttribute('data-agent')).toBe('Claude')
    expect(dlg.getAttribute('data-remote')).toBe('box')
    expect(dialogProps().capabilities.remoteHost).toBe('box')
    // #86: the partner runs on the host with the session: one machine
    expect(dialogProps().capabilities.partnerRunsOn).toBe('remote')
    expect(dialogProps().capabilities.panesOnDifferentMachines).toBe(false)
    expect(dialogProps().configName).toBe('Box')
  })

  it('Edit on a Global command opens the dialog with no config and the generic local-Claude capabilities', () => {
    render()
    click(byTestId('settings-command-edit', rowFor('g1')!))
    const dlg = must('dialog-mock')
    expect(dlg.getAttribute('data-initial')).toBe('g1')
    expect(dlg.getAttribute('data-config')).toBe('')
    expect(dlg.getAttribute('data-agent')).toBe('Claude')
    expect(dialogProps().configName).toBeUndefined()
  })

  it('confirming with a secret updates the command (review cleared) and saves the secret under the command\'s key; the dialog closes', () => {
    render()
    click(byTestId('settings-command-edit', rowFor('c1')!))
    const onConfirm = dialogProps().onConfirm
    act(() => {
      onConfirm({ label: 'New', prompt: 'x', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell', hasSecretArg: true }, 'sekret')
    })
    expect(updateCommand).toHaveBeenCalledTimes(1)
    expect(updateCommand).toHaveBeenCalledWith('c1', expect.objectContaining({ label: 'New', needsReview: undefined }))
    expect(credentials().save).toHaveBeenCalledTimes(1)
    const [key, value] = credentials().save.mock.calls[0]
    expect(key).toContain('c1')
    expect(value).toBe('sekret')
    expect(credentials().delete).not.toHaveBeenCalled()
    expect(byTestId('dialog-mock')).toBeNull()
  })

  it('confirming without a secret argument deletes any stored secret for the command', () => {
    render()
    click(byTestId('settings-command-edit', rowFor('c1')!))
    act(() => {
      dialogProps().onConfirm({ label: 'Plain', prompt: 'x', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell', hasSecretArg: undefined })
    })
    expect(updateCommand).toHaveBeenCalledWith('c1', expect.objectContaining({ label: 'Plain' }))
    expect(credentials().save).not.toHaveBeenCalled()
    expect(credentials().delete).toHaveBeenCalledTimes(1)
    expect(credentials().delete.mock.calls[0][0]).toContain('c1')
    expect(byTestId('dialog-mock')).toBeNull()
  })

  it('Cancel on the dialog closes it and changes nothing', () => {
    render()
    click(byTestId('settings-command-edit', rowFor('c1')!))
    act(() => { dialogProps().onCancel() })
    expect(byTestId('dialog-mock')).toBeNull()
    expect(updateCommand).not.toHaveBeenCalled()
    expect(credentials().save).not.toHaveBeenCalled()
    expect(credentials().delete).not.toHaveBeenCalled()
  })
})

describe('Commands card -- Delete asks first and says what All configs costs', () => {
  it('Delete on an All configs command asks, naming All configs and every config; Cancel does nothing', () => {
    render()
    expect(byTestId('confirm-delete')).toBeNull()
    click(byTestId('settings-command-delete', rowFor('g1')!))
    const card = must('confirm-delete')
    expect(card.querySelector('h3')?.textContent).toBe('Delete "Fix lint"?')
    expect(card.textContent).toContain('This button shows in All configs')
    expect(card.textContent).toContain('every config')
    expect(card.textContent).not.toContain('Global')
    click(cancelButton(card))
    expect(byTestId('confirm-delete')).toBeNull()
    expect(removeCommand).not.toHaveBeenCalled()
    expect(credentials().delete).not.toHaveBeenCalled()
    // The row is still there.
    expect(rowFor('g1')).toBeDefined()
  })

  it('confirming removes the command and its keychain entry, and closes the confirm', () => {
    render()
    click(byTestId('settings-command-delete', rowFor('g1')!))
    click(must('confirm-delete-ok', must('confirm-delete')))
    expect(removeCommand).toHaveBeenCalledTimes(1)
    expect(removeCommand).toHaveBeenCalledWith('g1')
    expect(credentials().delete).toHaveBeenCalledTimes(1)
    expect(credentials().delete.mock.calls[0][0]).toContain('g1')
    expect(byTestId('confirm-delete')).toBeNull()
  })

  it('Delete on a config command says it disappears from its config, not from everywhere', () => {
    render()
    click(byTestId('settings-command-delete', rowFor('c1')!))
    const card = must('confirm-delete')
    expect(card.querySelector('h3')?.textContent).toBe('Delete "Deploy"?')
    expect(card.textContent).toContain('its config')
    expect(card.textContent).not.toContain('every config')
  })
})

describe('Commands card -- Selected configs (2.1.3-beta.38)', () => {
  // A button listed in two configs: one on this computer, one over SSH.
  const L1 = { id: 'l1', label: 'E2E', prompt: 'npm run e2e', scope: 'config' as const, configId: 'cfg', configIds: ['cfg', 'ssh1'], target: 'partner' as const, kind: 'shell' as const }
  const shows = (id: string) => byTestId('settings-command-shows-in', rowFor(id)!)

  it('a list button says N configs, its configs named in its hover, and its place as an All configs button\'s', () => {
    COMMANDS = [G1, C1, L1]
    render()
    expect(byTestId('settings-command-words', rowFor('l1')!)?.textContent).toBe("Command · Session's machine · 2 configs")
    expect(shows('l1')!.textContent).toBe('2 configs')
    expect(shows('l1')!.getAttribute('title')).toBe('My project, Box')
    // The other rows' words do not move; only a list has a hover.
    expect(byTestId('settings-command-words', rowFor('c1')!)?.textContent).toBe('Command · This computer · My project · Release')
    expect(shows('c1')!.hasAttribute('title')).toBe(false)
    expect(shows('g1')!.hasAttribute('title')).toBe(false)
  })

  it('a listed config that is gone is named Deleted config in the hover', () => {
    COMMANDS = [{ ...L1, configIds: ['cfg', 'gone', 'ssh1'] }]
    render()
    expect(shows('l1')!.textContent).toBe('3 configs')
    expect(shows('l1')!.getAttribute('title')).toBe('My project, Deleted config, Box')
  })

  it('a list of one entry (hand-edited) is its one config: that config\'s name, no hover, never "1 configs"', () => {
    COMMANDS = [{ ...L1, configIds: ['cfg'] }]
    render()
    expect(shows('l1')!.textContent).toBe('My project')
    expect(shows('l1')!.hasAttribute('title')).toBe(false)
  })

  it('a list an older build left behind (its first entry is not configId) is its configId\'s one config', () => {
    // Dragged by a build that does not know the list into Box's band: configId
    // ssh1, the list it was given still naming cfg and ssh1.
    COMMANDS = [{ ...L1, configId: 'ssh1', configIds: ['cfg', 'ssh1'] }]
    render()
    expect(shows('l1')!.textContent).toBe('Box')
    expect(shows('l1')!.hasAttribute('title')).toBe(false)
  })

  it('Edit hands the dialog the saved configs (id and label, their order) and, for a list button, an All configs button\'s capabilities', () => {
    COMMANDS = [C1, L1]
    render()
    click(byTestId('settings-command-edit', rowFor('c1')!))
    expect(dialogProps().configs).toEqual([{ id: 'cfg', label: 'My project' }, { id: 'ssh1', label: 'Box' }])
    act(() => { dialogProps().onCancel() })
    click(byTestId('settings-command-edit', rowFor('l1')!))
    const dlg = must('dialog-mock')
    expect(dlg.getAttribute('data-initial')).toBe('l1')
    expect(dlg.getAttribute('data-remote')).toBe('')
    expect(dialogProps().configs).toEqual([{ id: 'cfg', label: 'My project' }, { id: 'ssh1', label: 'Box' }])
    expect(dialogProps().machineConn).toBeUndefined()
  })

  it('Delete on a list button says it disappears from its N configs', () => {
    COMMANDS = [L1]
    render()
    click(byTestId('settings-command-delete', rowFor('l1')!))
    const card = must('confirm-delete')
    expect(card.textContent).toContain('It disappears from its 2 configs.')
    expect(card.textContent).not.toContain('every config')
  })
})

describe('SettingsPage registration (source-level smoke check)', () => {
  // Importing the real SettingsPage drags the whole app into a unit test, so
  // this reads the SOURCE instead: the tab id is in SETTINGS_TAB_IDS, its label
  // is "Custom Commands", and the page renders <CustomCommandsTab />. It is a
  // text check, not a render -- enough to catch the tab being unregistered.
  it('SettingsPage.tsx registers the "commands" tab, labelled "Custom Commands", rendering <CustomCommandsTab />', () => {
    // __dirname is this test file's directory (vite-node provides it), so the
    // path holds no matter where vitest was launched from.
    const src = readFileSync(resolve(__dirname, '../../../src/renderer/components/SettingsPage.tsx'), 'utf8')
    const ids = src.match(/export const SETTINGS_TAB_IDS = \[([^\]]*)\]/)
    expect(ids, 'SETTINGS_TAB_IDS is declared').not.toBeNull()
    expect(ids![1]).toContain("'commands'")
    expect(src).toMatch(/\{\s*id:\s*'commands',\s*label:\s*'Custom Commands'\s*\}/)
    expect(src).toContain('<CustomCommandsTab />')
    expect(src).toMatch(/activeTab === 'commands' && <CustomCommandsTab \/>/)
  })
})

describe('Commands card -- named secrets (2.1.3-beta.38): every key the button holds', () => {
  // A Command button with its unnamed secret and two named ones; made-up ids.
  const N1 = { id: 'n1', label: 'Fetch', prompt: 'fetch --api {secret:API} {secret}', scope: 'global' as const, target: 'partner' as const, kind: 'shell' as const, hasSecretArg: true, secrets: [{ id: 'nk1', name: 'API' }, { id: 'nk2', name: 'DB' }] }
  const deleted = () => credentials().delete.mock.calls.map((c) => c[0])

  it('Delete removes the button\'s own key and each named secret\'s, and the card says its secrets go', () => {
    COMMANDS = [G1, N1]
    render()
    click(byTestId('settings-command-delete', rowFor('n1')!))
    expect(must('confirm-delete').textContent).toContain('Its 3 secrets are removed from the keychain.')
    click(must('confirm-delete-ok', must('confirm-delete')))
    expect(deleted()).toEqual(['n1_cmdsecret', 'nk1_cmdsecret', 'nk2_cmdsecret'])
  })

  it('a button with one named secret and no other says its secret goes', () => {
    COMMANDS = [{ ...N1, hasSecretArg: undefined, secrets: [{ id: 'nk1', name: 'API' }] }]
    render()
    click(byTestId('settings-command-delete', rowFor('n1')!))
    expect(must('confirm-delete').textContent).toContain('Its secret is removed from the keychain.')
  })

  it('an Edit writes each new named value under its secret\'s key, and only for a secret the record holds', () => {
    COMMANDS = [N1]
    render()
    click(byTestId('settings-command-edit', rowFor('n1')!))
    act(() => { dialogProps().onConfirm({ label: 'Fetch', prompt: 'fetch --api {secret:API} {secret}', scope: 'global', target: 'partner', kind: 'shell', hasSecretArg: true, secrets: N1.secrets }, undefined, { nk2: 'made-up-db', zz9: 'made-up-stray' }) })
    expect(credentials().save.mock.calls).toEqual([['nk2_cmdsecret', 'made-up-db']])
    expect(JSON.stringify(updateCommand.mock.calls)).not.toContain('made-up')
  })

  it('an Edit that drops a named secret deletes its key on Save; one that drops them all deletes every key', () => {
    COMMANDS = [N1]
    render()
    click(byTestId('settings-command-edit', rowFor('n1')!))
    act(() => { dialogProps().onConfirm({ label: 'Fetch', prompt: 'fetch {secret}', scope: 'global', target: 'partner', kind: 'shell', hasSecretArg: true, secrets: [{ id: 'nk2', name: 'DB' }] }) })
    expect(deleted()).toEqual(['nk1_cmdsecret'])
    credentials().delete.mockClear()
    click(byTestId('settings-command-edit', rowFor('n1')!))
    act(() => { dialogProps().onConfirm({ label: 'Fetch', prompt: 'look it up', scope: 'global', target: 'claude', kind: 'prompt', hasSecretArg: undefined, secrets: undefined }) })
    expect(deleted()).toEqual(['n1_cmdsecret', 'nk1_cmdsecret', 'nk2_cmdsecret'])
  })
})

describe('Commands card -- a failed keychain write (2.1.3-beta.38)', () => {
  it('says Secret not saved on the active tab\'s toast, and its warning names the key only', async () => {
    const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      credentials().save.mockImplementation(() => Promise.resolve(false))
      render()
      click(byTestId('settings-command-edit', rowFor('c1')!))
      act(() => { dialogProps().onConfirm({ label: 'Deploy', prompt: 'deploy {secret}', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell', hasSecretArg: true }, 'made-up-own') })
      await act(async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0)) })
      expect(usePasteHintStore.getState().hints['s-2']).toBe('Secret not saved')
      for (const c of warn.mock.calls) expect(c.map(String).join(' ')).not.toContain('made-up-own')
    } finally {
      warn.mockRestore()
      credentials().save.mockReset()
    }
  })
})
