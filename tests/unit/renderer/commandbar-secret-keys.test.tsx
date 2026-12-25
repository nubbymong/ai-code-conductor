// @vitest-environment jsdom
/**
 * The command bar's own secret paths (2.1.3-beta.38, named secrets): what it
 * deletes, copies and writes through the two credential channels (save and
 * delete; there is no read channel).
 *
 * One helper lists a button's keys (shared/command-secret commandSecretKeys):
 * the bar's Delete takes every key the button holds, its own and each named
 * secret's; a Save deletes the keys of the secrets it dropped (one removed,
 * or every one when the kind changes), on Save and not before; Duplicate's
 * copy starts with no secret; the card that asks before a move into All
 * configs, and the Delete card, count every secret it holds, named ones
 * included (a button can hold those with no unnamed one), by the words
 * Settings' card uses; the card that asks before a section moves into All
 * configs counts every secret of its buttons, in the scope card's words. Kept out of commandbar-menus.test.tsx, which
 * the menus' own lane owns: these assert the bar's handlers, not the menus.
 *
 * The dialog is a stub that parks its props, so a test hands the bar a save
 * as the dialog would. Ids, names and values are made up.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { commandSecretKey } from '../../../src/shared/command-secret'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

type Rec = Record<string, unknown>

let COMMANDS: Rec[] = []
/** The sections the bar is handed (none but where a case gives some). */
let SECTIONS: Rec[] = []

/** A Command button with its unnamed secret and two named ones. */
const BOTH = { id: 'aa11', label: 'Deploy', prompt: 'deploy --api {secret:API} --db {secret:DB} {secret}', scope: 'global', target: 'partner', kind: 'shell', hasSecretArg: true, secrets: [{ id: 'bb22', name: 'API' }, { id: 'cc33', name: 'DB' }] }
/** Named secrets only. */
const NAMED = { id: 'dd44', label: 'Fetch', prompt: 'fetch --key {secret:KEY}', scope: 'global', target: 'partner', kind: 'shell', secrets: [{ id: 'ee55', name: 'KEY' }] }
const LOCAL_CLAUDE = { id: 's-1', label: 't', workingDirectory: '/', color: '#89b4fa', sessionType: 'local', provider: 'claude', model: 'sonnet' }
const BAR_STATE: Rec = { collapsedSectionIds: [], barCollapsed: false, overflow: 'fold', hiddenCoreTools: { everywhere: [], bySession: {} } }

const store = {
  addCommand: vi.fn(), updateCommand: vi.fn(), removeCommand: vi.fn(), reorderCommands: vi.fn(),
  moveCommand: vi.fn(), setCommandSection: vi.fn(), togglePinned: vi.fn(), clearReview: vi.fn(),
  addSection: vi.fn(), updateSection: vi.fn(), removeSection: vi.fn(), reorderSections: vi.fn(),
}

vi.mock('../../../src/renderer/stores/sessionStore', () => {
  const state = () => ({ sessions: [LOCAL_CLAUDE], activeSessionId: 's-1', updateSession: vi.fn() })
  const useSessionStore = Object.assign((sel: any) => sel(state()), { getState: state })
  return { useSessionStore }
})
vi.mock('../../../src/renderer/stores/commandStore', () => {
  const snapshot = () => ({ commands: COMMANDS, sections: SECTIONS, ...store })
  const useCommandStore = Object.assign(() => snapshot(), { getState: snapshot })
  return { useCommandStore }
})
vi.mock('../../../src/renderer/stores/commandBarStore', () => ({
  useCommandBarStore: (sel: any) => sel({ state: BAR_STATE, toggleSection: vi.fn(), setOverflow: vi.fn(), hideCoreTool: vi.fn(), showCoreTool: vi.fn(), setBarCollapsed: vi.fn() }),
}))
const webviewState = { startActivation: vi.fn(() => 0), markAvailable: vi.fn(), markFailed: vi.fn(), navigate: vi.fn(), setOpen: vi.fn(), bySessionId: {} }
vi.mock('../../../src/renderer/stores/webviewStore', () => ({
  useWebviewStore: Object.assign((sel: any) => sel(webviewState), { getState: () => webviewState }),
  pollUrlForContent: vi.fn(() => Promise.resolve(false)),
  probeWebviewUrls: vi.fn(() => Promise.resolve(false)),
}))
vi.mock('../../../src/renderer/stores/tipsStore', () => ({ trackUsage: vi.fn() }))
vi.mock('../../../src/renderer/utils/id', () => ({ generateId: () => 'ff66' }))
vi.mock('../../../src/renderer/components/ScreenshotButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/AgentCanvasButton', () => ({ default: () => null }))
vi.mock('../../../src/renderer/components/WebviewButton', () => ({ default: () => null }))
const dialog: { props: any } = { props: null }
vi.mock('../../../src/renderer/components/CommandDialog', () => ({
  default: (p: any) => { dialog.props = p; return null },
}))

const credDelete = vi.fn((_key: string) => Promise.resolve(true))
const credSave = vi.fn((_key: string, _value: string) => Promise.resolve(true))
const notesApi = { list: vi.fn(() => Promise.resolve([])), load: vi.fn(() => Promise.resolve('')), save: vi.fn(() => Promise.resolve(true)), delete: vi.fn(() => Promise.resolve(true)) }
const canvasApi = {
  totals: vi.fn(() => Promise.resolve({ bySessionId: {} })),
  getState: vi.fn(() => Promise.resolve(null)),
  reviewGetState: vi.fn(() => Promise.resolve(null)),
}
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  pty: { write: vi.fn() },
  credentials: { save: credSave, delete: credDelete },
  notes: notesApi,
  canvas: { ...((globalThis as any).window.electronAPI?.canvas ?? {}), ...canvasApi },
}

const { default: CommandBar } = await import('../../../src/renderer/components/CommandBar')

let container: HTMLDivElement
let root: Root

const mount = async () => {
  await act(async () => { root.render(React.createElement(CommandBar, { sessionId: 's-1', parentSessionId: 's-1', partnerEnabled: true, partnerSessionId: 's-1-partner', onTogglePartner: () => {} } as never)) })
}
const byTestId = (id: string, within: ParentNode = document.body) => within.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const chip = (id: string) => container.querySelector<HTMLElement>(`[data-testid="command-chip"][data-command-id="${id}"]`)
const rightClick = (el: HTMLElement | null) => {
  if (!el) throw new Error('nothing to right-click')
  act(() => { el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 20 })) })
}
const click = (el: HTMLElement | null) => {
  if (!el) throw new Error('nothing to click')
  act(() => { el.click() })
}
const settle = async () => { for (let i = 0; i < 4; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)) }) }
/** Open the Edit dialog of a chip, as a user does, and hand back its props. */
const openEdit = async (id: string) => {
  await mount()
  rightClick(chip(id))
  click(byTestId('menu-edit'))
  if (!dialog.props?.initial) throw new Error('expected the edit dialog')
  return dialog.props
}
const deletedKeys = () => credDelete.mock.calls.map((c) => c[0])
/** A record as the dialog hands it: no id. */
const withoutId = ({ id: _id, ...rest }: Rec): Rec => rest

beforeEach(() => {
  COMMANDS = [BOTH, NAMED]
  SECTIONS = []
  vi.clearAllMocks()
  dialog.props = null
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

describe('the bar\'s Delete takes every key the button holds', () => {
  it('its own and each named secret\'s', async () => {
    await mount()
    rightClick(chip('aa11'))
    click(byTestId('menu-delete'))
    click(byTestId('confirm-delete-ok'))
    expect(store.removeCommand).toHaveBeenCalledWith('aa11')
    expect(deletedKeys()).toEqual([commandSecretKey('aa11'), commandSecretKey('bb22'), commandSecretKey('cc33')])
  })

  it('a button with named secrets only: its own key, as every delete clears it, and each named one', async () => {
    await mount()
    rightClick(chip('dd44'))
    click(byTestId('menu-delete'))
    click(byTestId('confirm-delete-ok'))
    expect(deletedKeys()).toEqual([commandSecretKey('dd44'), commandSecretKey('ee55')])
  })
})

describe('Duplicate\'s copy starts with no secret', () => {
  it('neither the unnamed one nor the named ones: no hasSecretArg, no secrets, so no id of the original\'s is shared', async () => {
    await mount()
    rightClick(chip('aa11'))
    click(byTestId('menu-duplicate'))
    expect(store.addCommand).toHaveBeenCalledTimes(1)
    const copy = store.addCommand.mock.calls[0][0] as Rec
    expect(copy.label).toBe('Deploy copy')
    expect(copy.id).not.toBe('aa11')
    expect(copy.hasSecretArg).toBeUndefined()
    expect(copy.secrets).toBeUndefined()
    expect(JSON.stringify(copy)).not.toMatch(/bb22|cc33/)
    expect(credSave).not.toHaveBeenCalled()
  })
})

describe('a Save writes each new value under its secret\'s key, and no value elsewhere', () => {
  it('a new button: its named values each under their own key; a value for a secret the record does not hold is not written', async () => {
    await mount()
    click(byTestId('command-add-button'))
    const p = dialog.props
    act(() => { p.onConfirm({ label: 'Fetch', prompt: 'fetch {secret:API}', scope: 'global', target: 'partner', kind: 'shell', secrets: [{ id: 'nn01', name: 'API' }] }, undefined, { nn01: 'made-up-api', zz99: 'made-up-stray' }) })
    await settle()
    expect(store.addCommand).toHaveBeenCalledWith(expect.objectContaining({ id: 'ff66', secrets: [{ id: 'nn01', name: 'API' }] }))
    expect(credSave.mock.calls).toEqual([[commandSecretKey('nn01'), 'made-up-api']])
    expect(JSON.stringify(store.addCommand.mock.calls)).not.toContain('made-up')
  })

  it('an edit: its own value under its own key, a named one under the secret\'s', async () => {
    const p = await openEdit('aa11')
    act(() => { p.onConfirm(withoutId(BOTH), 'made-up-own', { cc33: 'made-up-db' }) })
    await settle()
    expect([...credSave.mock.calls].sort()).toEqual([[commandSecretKey('aa11'), 'made-up-own'], [commandSecretKey('cc33'), 'made-up-db']])
    expect(credDelete).not.toHaveBeenCalled()
    expect(JSON.stringify(store.updateCommand.mock.calls)).not.toContain('made-up')
  })
})

describe('a Save deletes the keys of the secrets it dropped, on Save and not before', () => {
  it('a named secret removed: its key, and only its', async () => {
    const p = await openEdit('aa11')
    expect(credDelete).not.toHaveBeenCalled()
    act(() => { p.onConfirm({ ...withoutId(BOTH), secrets: [{ id: 'cc33', name: 'DB' }] }) })
    await settle()
    expect(store.updateCommand).toHaveBeenCalledWith('aa11', expect.objectContaining({ secrets: [{ id: 'cc33', name: 'DB' }] }))
    expect(deletedKeys()).toEqual([commandSecretKey('bb22')])
  })

  it('a kind change, which drops every secret: every key', async () => {
    const p = await openEdit('aa11')
    act(() => { p.onConfirm({ label: 'Deploy', prompt: 'review', scope: 'global', target: 'claude', kind: 'prompt', hasSecretArg: undefined, secrets: undefined }) })
    await settle()
    expect(deletedKeys()).toEqual([commandSecretKey('aa11'), commandSecretKey('bb22'), commandSecretKey('cc33')])
  })

  it('a save that keeps them deletes none, a renamed one included', async () => {
    const p = await openEdit('aa11')
    act(() => { p.onConfirm({ ...withoutId(BOTH), secrets: [{ id: 'bb22', name: 'KEY' }, { id: 'cc33', name: 'DB' }] }) })
    await settle()
    expect(credDelete).not.toHaveBeenCalled()
  })
})

describe('a failed keychain write: Secret not saved on this tab\'s toast', () => {
  it('the bar\'s save says it on its own tab', async () => {
    const { usePasteHintStore } = await import('../../../src/renderer/stores/pasteHintStore')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      credSave.mockImplementation(() => Promise.resolve(false))
      const p = await openEdit('aa11')
      act(() => { p.onConfirm(withoutId(BOTH), undefined, { bb22: 'made-up-api' }) })
      await settle()
      expect(usePasteHintStore.getState().hints['s-1']).toBe('Secret not saved')
      for (const c of warn.mock.calls) expect(c.map(String).join(' ')).not.toContain('made-up-api')
    } finally {
      warn.mockRestore()
      credSave.mockImplementation(() => Promise.resolve(true))
    }
  })
})

describe('the bar\'s cards count every secret the button holds, its named ones too', () => {
  /** Named secrets only, in this config's band. */
  const HERE = { id: 'gg77', label: 'Pull', prompt: 'pull --key {secret:KEY}', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell', secrets: [{ id: 'hh88', name: 'KEY' }] }
  /** No secret, in this config's band. */
  const PLAIN = { id: 'jj99', label: 'Lint', prompt: 'lint', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell' }
  const mountIn = async () => {
    await act(async () => { root.render(React.createElement(CommandBar, { sessionId: 's-1', parentSessionId: 's-1', configId: 'cfg', partnerEnabled: true, partnerSessionId: 's-1-partner', onTogglePartner: () => {} } as never)) })
  }
  const drag = (el: HTMLElement | null, type: 'dragstart' | 'dragover' | 'drop') => {
    if (!el) throw new Error(`nothing to ${type}`)
    const evt = new Event(type, { bubbles: true, cancelable: true })
    Object.defineProperty(evt, 'dataTransfer', { value: { setData: vi.fn(), getData: vi.fn(), effectAllowed: '', dropEffect: '' } })
    act(() => { el.dispatchEvent(evt) })
  }
  const deleteBody = async (id: string) => {
    await mount()
    rightClick(chip(id))
    click(byTestId('menu-delete'))
    const body = byTestId('confirm-delete-body')
    if (!body) throw new Error('expected the delete card')
    return body.textContent ?? ''
  }
  /** The body of the card that asks before `id` moves into All configs. */
  const scopeBody = async (id: string) => {
    await mountIn()
    drag(chip(id), 'dragstart')
    drag(chip('dd44'), 'dragover')
    drag(chip('dd44'), 'drop')
    const body = byTestId('confirm-scope-body')
    if (!body) throw new Error('expected the scope card')
    return body.textContent ?? ''
  }

  const sectionLabel = (id: string) => container.querySelector<HTMLElement>(`[data-testid="command-section-label"][data-section-id="${id}"]`)
  /** A Global section and a section of this config. */
  const SEC_G = { id: 'sec-g', name: 'Glob sec', scope: 'global' }
  const SEC_C = { id: 'sec-c', name: 'Sess sec', scope: 'config', configId: 'cfg' }
  /** The body of the card that asks before section `id` moves into the
   *  other band: its label dragged onto the other band's section label. */
  const sectionBody = async (id: string, onto: string) => {
    SECTIONS = [SEC_G, SEC_C]
    await mountIn()
    drag(sectionLabel(id), 'dragstart')
    drag(sectionLabel(onto), 'dragover')
    drag(sectionLabel(onto), 'drop')
    const body = byTestId('confirm-section-band-body')
    if (!body) throw new Error('expected the section-band card')
    return body.textContent ?? ''
  }

  it('a config section moved into All configs: one holding a button with named secrets only is told their secret then rides every shell on this computer', async () => {
    COMMANDS = [{ ...NAMED, sectionId: 'sec-g' }, { ...HERE, sectionId: 'sec-c' }, { ...PLAIN, sectionId: 'sec-c' }]
    const body = await sectionBody('sec-c', 'sec-g')
    expect(body).toContain('They will show in every config.')
    expect(body).toContain('Their secret then rides the environment of every shell you open on this computer, not only this config\'s.')
    expect(store.moveCommand).not.toHaveBeenCalled()
  })

  it('counted across its buttons: its own and a named one in one button, a named one in another, are their 3 secrets', async () => {
    COMMANDS = [
      { ...NAMED, sectionId: 'sec-g' },
      { ...HERE, sectionId: 'sec-c', prompt: 'pull {secret} --key {secret:KEY}', hasSecretArg: true },
      { ...PLAIN, sectionId: 'sec-c', prompt: 'lint --t {secret:TOKEN}', secrets: [{ id: 'kk00', name: 'TOKEN' }] },
    ]
    expect(await sectionBody('sec-c', 'sec-g')).toContain('Their 3 secrets then ride the environment of every shell you open on this computer, not only this config\'s.')
  })

  it('a section whose buttons hold no secret is not told of one', async () => {
    COMMANDS = [{ ...NAMED, sectionId: 'sec-g' }, { ...PLAIN, sectionId: 'sec-c' }]
    expect(await sectionBody('sec-c', 'sec-g')).not.toContain('secret')
  })

  it('a section moved to This config only narrows, and is not told of a secret', async () => {
    COMMANDS = [{ ...NAMED, sectionId: 'sec-g' }, { ...PLAIN, sectionId: 'sec-c' }]
    expect(await sectionBody('sec-g', 'sec-c')).not.toContain('secret')
  })

  it('the scope card and the section card say it by the one helper file, so their words cannot drift', () => {
    const src = readFileSync(resolve(__dirname, '../../..', 'src/renderer/components/CommandBar.tsx'), 'utf8')
    expect(src).toMatch(/secretsRideWords\(/)
    expect(src).toMatch(/sectionSecretsRideWords\(/)
    expect(src).not.toContain('the environment of every shell')
  })

  it('moving into All configs: a button holding named secrets only is told its secret then rides every shell on this computer', async () => {
    COMMANDS = [NAMED, HERE, PLAIN]
    expect(await scopeBody('gg77')).toContain('Its secret then rides the environment of every shell you open on this computer')
    expect(store.moveCommand).not.toHaveBeenCalled()
  })

  it('one holding its own and a named one is told its 2 secrets then ride', async () => {
    COMMANDS = [NAMED, { ...HERE, prompt: 'pull {secret} --key {secret:KEY}', hasSecretArg: true }, PLAIN]
    expect(await scopeBody('gg77')).toContain('Its 2 secrets then ride the environment of every shell you open on this computer')
  })

  it('a button with no secret is not', async () => {
    COMMANDS = [NAMED, HERE, PLAIN]
    expect(await scopeBody('jj99')).not.toContain('secret')
  })

  it('Delete says its secrets go by the count Settings says: one named secret is its secret', async () => {
    expect(await deleteBody('dd44')).toContain('Its secret is removed from the keychain.')
  })

  it('its own and two named: its 3 secrets', async () => {
    expect(await deleteBody('aa11')).toContain('Its 3 secrets are removed from the keychain.')
  })

  it('a button with no secret says none goes', async () => {
    COMMANDS = [BOTH, NAMED, { ...PLAIN, scope: 'global', configId: undefined }]
    expect(await deleteBody('jj99')).not.toContain('keychain')
  })

  it('the bar and Settings say it by one helper, so the two cards cannot drift', () => {
    const src = (f: string) => readFileSync(resolve(__dirname, '../../..', f), 'utf8')
    for (const f of ['src/renderer/components/CommandBar.tsx', 'src/renderer/components/settings/CustomCommandsTab.tsx']) {
      expect(src(f), f).toMatch(/secretsGoWords\(/)
      expect(src(f), f).not.toContain('removed from the keychain')
    }
  })
})
