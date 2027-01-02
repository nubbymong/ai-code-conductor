// @vitest-environment jsdom
/**
 * The button dialog's secrets (2.1.3-beta.38, named secrets on this
 * computer). A Command button holds its unnamed secret ({secret}, under its
 * own id) and up to 8 named ones ({secret:NAME}, each under its own id).
 *
 * What a save writes: the record carries the named secrets' ids and names,
 * never a value; a save that drops them (a kind change, Secret turned off)
 * writes secrets: undefined, since the store merges a save into the record.
 * "Saving drops secret" covers every secret of the button.
 *
 * What the dialog says before a save widens where a secret rides (the
 * beta.38 merge gate): Shows in, switched past the stored scope on a button
 * whose draft holds a secret, says so in a state, the scope card's words on
 * hover; and a {secret} that no secret fills says No secret on the Secret
 * row until Add fills it.
 *
 * Ids, names and values here are made up.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/stores/commandStore', () => ({
  useCommandStore: () => ({ sections: [], addSection: vi.fn(), clearReview: vi.fn() }),
}))
/** The app's generator, as plain hex ids in turn. */
const ids = vi.hoisted(() => ({ n: 0 }))
vi.mock('../../../src/renderer/utils/id', () => ({ generateId: () => `ad${(ids.n += 1).toString(16).padStart(2, '0')}` }))
/** Secret ids whose reference the shared rule is made to refuse (empty:
 *  the real rule throughout), for the one case that reads a refused one. */
const refless = vi.hoisted(() => new Set<string>())
vi.mock('../../../src/shared/command-secret', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/shared/command-secret')>()
  return { ...real, commandSecretRef: (id: string, isWindows: boolean) => (refless.has(id) ? null : real.commandSecretRef(id, isWindows)) }
})

const { default: CommandDialog } = await import('../../../src/renderer/components/CommandDialog')
const { sessionCapabilities } = await import('../../../src/renderer/lib/session-capabilities')
const { useCommandBarStore, coerceCommandBarUi } = await import('../../../src/renderer/stores/commandBarStore')
const { secretsRideWords, widenedSecretReach } = await import('../../../src/renderer/lib/command-secret-save')

const near = sessionCapabilities({ provider: 'claude', sessionType: 'local', configId: 'cfg' } as never)

/** A Command button on this computer with named secrets only. */
const NAMED = { id: 'aa11', label: 'Fetch', prompt: 'fetch --api {secret:API} --db {secret:DB}', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell', secrets: [{ id: 'bb22', name: 'API' }, { id: 'cc33', name: 'DB' }] }

let container: HTMLDivElement
let root: Root
beforeEach(() => {
  ids.n = 0
  container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container)
  useCommandBarStore.setState({ state: coerceCommandBarUi({ lastButtonKind: 'shell' }) })
})
afterEach(() => { act(() => { root.unmount() }); container.remove() })

const q = <T extends Element = HTMLElement>(sel: string) => container.querySelector(sel) as T | null
const byTest = <T extends Element = HTMLElement>(id: string) => q<T>(`[data-testid="${id}"]`)
function render(props: Record<string, unknown>) {
  const onConfirm = vi.fn()
  act(() => { root.render(React.createElement(CommandDialog, { onConfirm, onCancel: vi.fn(), configId: 'cfg', capabilities: near, ...props } as never)) })
  return { onConfirm }
}
const click = (id: string) => act(() => { byTest(id)!.click() })
const submit = () => act(() => { byTest<HTMLButtonElement>('command-submit')!.click() })

describe('an edit keeps the named secrets; a kind change drops them all', () => {
  it('saved as it is, the record carries each id and name, and no value', () => {
    const { onConfirm } = render({ initial: NAMED })
    submit()
    const [record, own] = onConfirm.mock.calls[0]
    expect(record.secrets).toEqual([{ id: 'bb22', name: 'API' }, { id: 'cc33', name: 'DB' }])
    expect(record.hasSecretArg).toBeUndefined()
    expect(own).toBeUndefined()
  })

  it('turned into a Prompt: Saving drops secret, and the save writes secrets: undefined', () => {
    const { onConfirm } = render({ initial: NAMED })
    expect(byTest('command-secret-dropped')).toBeNull()
    click('command-kind-prompt')
    expect(byTest('command-secret-dropped')!.textContent).toBe('Saving drops secret')
    submit()
    const [record] = onConfirm.mock.calls[0]
    expect('secrets' in record).toBe(true)
    expect(record.secrets).toBeUndefined()
    expect(record.hasSecretArg).toBeUndefined()
  })

  it('turned into a Page: the same', () => {
    const { onConfirm } = render({ initial: NAMED })
    click('command-kind-page')
    expect(byTest('command-secret-dropped')).not.toBeNull()
    act(() => {
      const el = byTest<HTMLInputElement>('command-page-url')!
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, 'https://example.com')
      el.dispatchEvent(new Event('input', { bubbles: true }))
    })
    submit()
    const [record] = onConfirm.mock.calls[0]
    expect('secrets' in record).toBe(true)
    expect(record.secrets).toBeUndefined()
  })

  it('a button that holds no named secret saves secrets: undefined too, so nothing is left behind by the merge', () => {
    const { onConfirm } = render({ initial: { ...NAMED, prompt: 'npm test', secrets: undefined } })
    submit()
    const [record] = onConfirm.mock.calls[0]
    expect('secrets' in record).toBe(true)
    expect(record.secrets).toBeUndefined()
  })
})

const setValue = (el: HTMLInputElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const fill = (label: string, text: string) => {
  setValue(byTest<HTMLInputElement>('command-label')!, label)
  const t = byTest<HTMLTextAreaElement>('command-text')!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(t, text)
    t.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const rows = () => Array.from(container.querySelectorAll<HTMLElement>('[data-testid="command-secret-row"]'))
const inRow = <T extends Element = HTMLElement>(row: HTMLElement, id: string) => row.querySelector(`[data-testid="${id}"]`) as T | null
const submitEnabled = () => !byTest<HTMLButtonElement>('command-submit')!.disabled

describe('the Secret row is a list: each secret its name, its value and a remove control, then Add', () => {
  it('an edit lists each named secret: its name, its value Stored, a remove control; then Add', () => {
    render({ initial: NAMED })
    click('command-more')
    expect(rows().map((r) => inRow<HTMLInputElement>(r, 'command-secret-name')!.value)).toEqual(['API', 'DB'])
    for (const r of rows()) {
      const value = inRow<HTMLInputElement>(r, 'command-secret-named-value')!
      expect(value.type).toBe('password')
      expect(value.value).toBe('')
      expect(value.placeholder).toBe('Stored')
      expect(inRow(r, 'command-secret-named-remove')).not.toBeNull()
    }
    // Its unnamed secret is not held, so it has no row.
    expect(byTest('command-secret-value')).toBeNull()
    expect(byTest<HTMLButtonElement>('command-secret-add')!.disabled).toBe(false)
    // The switch says it holds secrets, and the line it types holds each reference.
    expect(byTest<HTMLInputElement>('command-secret-toggle')!.checked).toBe(true)
    expect(byTest('command-preview-line')!.textContent).toContain('"${CCC_CMD_SECRET_bb22}"')
    expect(byTest('command-preview-line')!.textContent).toContain('"${CCC_CMD_SECRET_cc33}"')
  })

  it('a new command whose text holds {secret:NAME} and no {secret}: the switch starts on that secret, named after its token; its value is handed apart from the record', () => {
    const { onConfirm } = render({})
    fill('Fetch', 'fetch --api {secret:API} --db {secret:DB}')
    click('command-more')
    click('command-secret-toggle')
    // No unnamed row to remove first: the text holds no {secret}.
    expect(byTest('command-secret-value')).toBeNull()
    expect(byTest('command-secret-token-missing')).toBeNull()
    expect(rows()).toHaveLength(1)
    expect(byTest<HTMLInputElement>('command-secret-toggle')!.checked).toBe(true)
    // Add lists the next token's secret, by its name.
    click('command-secret-add')
    expect(rows().map((r) => inRow<HTMLInputElement>(r, 'command-secret-name')!.value)).toEqual(['API', 'DB'])
    act(() => { inRow<HTMLButtonElement>(rows()[1], 'command-secret-named-remove')!.click() })
    fill('Fetch', 'fetch --api {secret:API}')
    expect(rows()).toHaveLength(1)
    const row = rows()[0]
    expect(inRow<HTMLInputElement>(row, 'command-secret-name')!.value).toBe('API')
    expect(inRow<HTMLInputElement>(row, 'command-secret-named-value')!.placeholder).toBe('Value of {secret:API}')
    expect(submitEnabled()).toBe(false)
    setValue(inRow<HTMLInputElement>(row, 'command-secret-named-value')!, 'made-up-value-1')
    expect(inRow(row, 'command-secret-named-next')!.textContent).toBe('Next shell start')
    expect(byTest('command-preview-line-text')!.textContent).toBe('fetch --api "${CCC_CMD_SECRET_ad01}"')
    submit()
    const [record, own, named] = onConfirm.mock.calls[0]
    expect(record.secrets).toEqual([{ id: 'ad01', name: 'API' }])
    expect(record.hasSecretArg).toBeUndefined()
    expect(own).toBeUndefined()
    expect(named).toEqual({ ad01: 'made-up-value-1' })
    // A value never appears in the record.
    expect(JSON.stringify(record)).not.toContain('made-up-value-1')
  })

  it('a text that holds {secret}, or no token, starts on the unnamed secret as it always has; Add names its row after the first token no secret has', () => {
    render({})
    fill('Fetch', 'fetch {secret} --api {secret:API}')
    click('command-more')
    click('command-secret-toggle')
    expect(byTest('command-secret-value')).not.toBeNull()
    expect(rows()).toHaveLength(0)
    click('command-secret-add')
    expect(rows().map((r) => inRow<HTMLInputElement>(r, 'command-secret-name')!.value)).toEqual(['API'])
    act(() => { root.unmount() })
    root = createRoot(container)
    render({})
    fill('Plain', 'fetch')
    click('command-more')
    click('command-secret-toggle')
    expect(byTest('command-secret-value')).not.toBeNull()
    expect(rows()).toHaveLength(0)
  })

  it('a refused name says Letters, digits, _ and holds Save; a name used twice says Name taken', () => {
    render({ initial: NAMED })
    click('command-more')
    const [api, db] = rows()
    expect(inRow(api, 'command-secret-name-problem')).toBeNull()
    setValue(inRow<HTMLInputElement>(api, 'command-secret-name')!, '9lives')
    expect(inRow(api, 'command-secret-name-problem')!.textContent).toBe('Letters, digits, _')
    expect(submitEnabled()).toBe(false)
    setValue(inRow<HTMLInputElement>(api, 'command-secret-name')!, 'my-key')
    expect(inRow(api, 'command-secret-name-problem')!.textContent).toBe('Letters, digits, _')
    setValue(inRow<HTMLInputElement>(api, 'command-secret-name')!, 'DB')
    expect(inRow(api, 'command-secret-name-problem')!.textContent).toBe('Name taken')
    expect(submitEnabled()).toBe(false)
    setValue(inRow<HTMLInputElement>(db, 'command-secret-name')!, 'DB2')
    expect(inRow(api, 'command-secret-name-problem')).toBeNull()
  })

  it('an empty name says Name needed and holds Save, as every other refusal says its reason', () => {
    render({ initial: NAMED })
    click('command-more')
    expect(submitEnabled()).toBe(true)
    // Every token of the text has its secret, so Add's row has no name yet.
    click('command-secret-add')
    const added = rows()[2]
    expect(inRow<HTMLInputElement>(added, 'command-secret-name')!.value).toBe('')
    expect(inRow(added, 'command-secret-name-problem')!.textContent).toBe('Name needed')
    expect(inRow<HTMLInputElement>(added, 'command-secret-name')!.getAttribute('aria-invalid')).toBe('true')
    expect(submitEnabled()).toBe(false)
    setValue(inRow<HTMLInputElement>(added, 'command-secret-name')!, 'KEY')
    expect(inRow(added, 'command-secret-name-problem')).toBeNull()
    setValue(inRow<HTMLInputElement>(added, 'command-secret-name')!, '')
    expect(inRow(added, 'command-secret-name-problem')!.textContent).toBe('Name needed')
    act(() => { inRow<HTMLButtonElement>(added, 'command-secret-named-remove')!.click() })
    expect(submitEnabled()).toBe(true)
  })

  it('No token beside a secret whose token is not in the text; renamed, the token follows the name', () => {
    const { onConfirm } = render({ initial: NAMED })
    click('command-more')
    const [api, db] = rows()
    expect(inRow(api, 'command-secret-named-token-missing')).toBeNull()
    setValue(inRow<HTMLInputElement>(api, 'command-secret-name')!, 'KEY')
    expect(inRow(api, 'command-secret-named-token-missing')!.textContent).toBe('No token')
    expect(inRow(db, 'command-secret-named-token-missing')).toBeNull()
    // The renamed secret keeps its id, so its stored value stays its.
    submit()
    expect(onConfirm.mock.calls[0][0].secrets).toEqual([{ id: 'bb22', name: 'KEY' }, { id: 'cc33', name: 'DB' }])
    expect(onConfirm.mock.calls[0][2]).toBeUndefined()
  })

  it('a removed secret leaves the record on Save; the dialog deletes nothing itself', () => {
    const { onConfirm } = render({ initial: NAMED })
    click('command-more')
    act(() => { inRow<HTMLButtonElement>(rows()[0], 'command-secret-named-remove')!.click() })
    expect(rows().map((r) => inRow<HTMLInputElement>(r, 'command-secret-name')!.value)).toEqual(['DB'])
    expect(onConfirm).not.toHaveBeenCalled()
    submit()
    expect(onConfirm.mock.calls[0][0].secrets).toEqual([{ id: 'cc33', name: 'DB' }])
  })

  it('the switch off drops every secret: hasSecretArg and secrets both undefined', () => {
    const { onConfirm } = render({ initial: { ...NAMED, prompt: 'fetch {secret} {secret:API} {secret:DB}', hasSecretArg: true } })
    click('command-more')
    expect(byTest('command-secret-value')).not.toBeNull()
    expect(rows()).toHaveLength(2)
    click('command-secret-toggle')
    expect(rows()).toHaveLength(0)
    expect(byTest('command-secret-value')).toBeNull()
    submit()
    const [record] = onConfirm.mock.calls[0]
    expect(record.hasSecretArg).toBeUndefined()
    expect('secrets' in record).toBe(true)
    expect(record.secrets).toBeUndefined()
  })

  it('a button holds at most 8: Add is off at the eighth', () => {
    render({})
    fill('Many', 'many')
    click('command-more')
    click('command-secret-toggle')
    for (let i = 0; i < 8; i++) click('command-secret-add')
    expect(rows()).toHaveLength(8)
    expect(byTest<HTMLButtonElement>('command-secret-add')!.disabled).toBe(true)
  })

  it('a named token in a command word is refused by the same placement rule as {secret}', () => {
    render({ initial: { ...NAMED, prompt: '{secret:API} --db {secret:DB}' } })
    click('command-more')
    expect(byTest('command-secret-placement-problem')!.textContent).toContain('{secret:API}')
    expect(submitEnabled()).toBe(false)
  })

  it('a value a shell cannot pass is refused beside its own secret', () => {
    ;(window as unknown as { electronPlatform?: string }).electronPlatform = 'win32'
    try {
      render({ initial: NAMED })
      click('command-more')
      const api = rows()[0]
      setValue(inRow<HTMLInputElement>(api, 'command-secret-named-value')!, 'a"b')
      expect(inRow(api, 'command-secret-named-problem')!.textContent).toContain('cannot contain a double quote')
      expect(inRow(api, 'command-secret-named-next')).toBeNull()
      expect(inRow(rows()[1], 'command-secret-named-problem')).toBeNull()
      expect(submitEnabled()).toBe(false)
    } finally {
      ;(window as unknown as { electronPlatform?: string }).electronPlatform = undefined
    }
  })

  it('a token with no secret by its name stays as written in the line', () => {
    render({ initial: { ...NAMED, prompt: 'fetch --api {secret:API} --x {secret:APY}', secrets: [{ id: 'bb22', name: 'API' }] } })
    expect(byTest('command-preview-line-text')!.textContent).toBe('fetch --api "${CCC_CMD_SECRET_bb22}" --x {secret:APY}')
  })

  it('a named secret whose reference cannot be made stays as written and holds Save: an empty reference would type nothing', () => {
    refless.add('bb22')
    try {
      render({ initial: NAMED })
      expect(byTest('command-preview-line-text')!.textContent).toBe('fetch --api {secret:API} --db "${CCC_CMD_SECRET_cc33}"')
      expect(submitEnabled()).toBe(false)
    } finally {
      refless.clear()
    }
  })

  it('where a secret cannot arrive, Add is off; a stored one stays listed until removed', () => {
    const farCaps = sessionCapabilities({ provider: 'claude', sessionType: 'ssh', configId: 'cfg', sshConfig: { host: '192.0.2.9' } } as never, 'build-box')
    render({ initial: { ...NAMED, place: undefined }, capabilities: farCaps })
    click('command-more')
    expect(rows()).toHaveLength(2)
    expect(byTest<HTMLButtonElement>('command-secret-add')!.disabled).toBe(true)
  })
})

describe('a {secret} written into a named-only text: Add offers the unnamed secret, and no named secret goes for it', () => {
  it('Secret on with {secret:API}, then {secret} added to the text: Add lists the unnamed row and keeps the API row', () => {
    const { onConfirm } = render({})
    fill('Fetch', 'fetch --api {secret:API}')
    click('command-more')
    click('command-secret-toggle')
    expect(byTest('command-secret-value')).toBeNull()
    expect(rows()).toHaveLength(1)
    fill('Fetch', 'fetch --api {secret:API} --key {secret}')
    click('command-secret-add')
    // The unnamed row, not an empty named one that says Name needed.
    expect(byTest('command-secret-value')).not.toBeNull()
    expect(rows().map((r) => inRow<HTMLInputElement>(r, 'command-secret-name')!.value)).toEqual(['API'])
    expect(byTest('command-secret-name-problem')).toBeNull()
    setValue(inRow<HTMLInputElement>(rows()[0], 'command-secret-named-value')!, 'made-up-value-1')
    setValue(byTest<HTMLInputElement>('command-secret-value')!, 'made-up-value-2')
    // The line holds both references, and never the literal {secret}.
    expect(byTest('command-preview-line-text')!.textContent).not.toContain('{secret}')
    expect(byTest('command-preview-line-text')!.textContent).toContain('"${CCC_CMD_SECRET_ad01}"')
    submit()
    const [record, own, named] = onConfirm.mock.calls[0]
    expect(record.hasSecretArg).toBe(true)
    expect(record.secrets).toEqual([{ id: 'ad01', name: 'API' }])
    expect(own).toBe('made-up-value-2')
    expect(named).toEqual({ ad01: 'made-up-value-1' })
  })

  it('an edit of a stored named-only button: Add gives the unnamed row, each stored secret stays Stored, and the save keeps every id', () => {
    const { onConfirm } = render({ initial: NAMED })
    click('command-more')
    fill('Fetch', 'fetch --api {secret:API} --db {secret:DB} --key {secret}')
    click('command-secret-add')
    expect(byTest('command-secret-value')).not.toBeNull()
    expect(rows().map((r) => inRow<HTMLInputElement>(r, 'command-secret-name')!.value)).toEqual(['API', 'DB'])
    for (const r of rows()) expect(inRow<HTMLInputElement>(r, 'command-secret-named-value')!.placeholder).toBe('Stored')
    setValue(byTest<HTMLInputElement>('command-secret-value')!, 'made-up-value-3')
    submit()
    const [record, own] = onConfirm.mock.calls[0]
    expect(record.hasSecretArg).toBe(true)
    expect(record.secrets).toEqual([{ id: 'bb22', name: 'API' }, { id: 'cc33', name: 'DB' }])
    expect(own).toBe('made-up-value-3')
  })

  it('at 8 named secrets, Add still offers the unnamed secret for a {secret} in the text: the switch is never the only way to it', () => {
    render({})
    fill('Many', 'many {secret:A}')
    click('command-more')
    click('command-secret-toggle')
    for (let i = 0; i < 7; i++) click('command-secret-add')
    expect(rows()).toHaveLength(8)
    expect(byTest<HTMLButtonElement>('command-secret-add')!.disabled).toBe(true)
    fill('Many', 'many {secret:A} {secret}')
    expect(byTest<HTMLButtonElement>('command-secret-add')!.disabled).toBe(false)
    click('command-secret-add')
    expect(byTest('command-secret-value')).not.toBeNull()
    expect(rows()).toHaveLength(8)
    // With the unnamed secret held and 8 named, Add is off again.
    expect(byTest<HTMLButtonElement>('command-secret-add')!.disabled).toBe(true)
  })
})

describe('Shows in says when a save widens where the secrets ride: the third consent point, beside the scope card and the section-band card', () => {
  /** A Command button on this computer with its unnamed secret only. */
  const UNNAMED = { id: 'ee55', label: 'Deploy', prompt: 'deploy {secret}', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell', hasSecretArg: true }
  const CONFIGS = [{ id: 'cfg', label: 'App Dev' }, { id: 'cfgB', label: 'Site B' }, { id: 'cfgC', label: 'Site C' }]
  const reach = () => byTest('command-scope-secret')
  const tick = (id: string) => act(() => { q<HTMLInputElement>(`[data-testid="command-config"][data-config-id="${id}"] input`)!.click() })

  it('a named-only button, This config only, switched to All configs: Secrets: every shell, the scope card\'s words on hover; back, nothing', () => {
    render({ initial: NAMED })
    click('command-more')
    expect(reach()).toBeNull()
    click('command-scope-global')
    expect(reach()!.textContent).toBe('Secrets: every shell')
    expect(reach()!.getAttribute('title')).toBe('Its 2 secrets then ride the environment of every shell you open on this computer, not only this config\'s.')
    expect(reach()!.getAttribute('title')).toBe(secretsRideWords(NAMED).trim())
    // It stands in the Shows in row, beside the switch.
    expect(byTest('command-field-scope')!.contains(reach())).toBe(true)
    click('command-scope-config')
    expect(reach()).toBeNull()
  })

  it('an unnamed secret, This config only, switched to All configs: Secret: every shell, its secret in the card\'s words', () => {
    render({ initial: UNNAMED })
    click('command-more')
    expect(reach()).toBeNull()
    click('command-scope-global')
    expect(reach()!.textContent).toBe('Secret: every shell')
    expect(reach()!.getAttribute('title')).toBe('Its secret then rides the environment of every shell you open on this computer, not only this config\'s.')
  })

  it('a Selected configs button switched to All configs says it too', () => {
    render({ initial: { ...NAMED, configIds: ['cfg', 'cfgB'] }, configs: CONFIGS })
    click('command-more')
    expect(reach()).toBeNull()
    click('command-scope-global')
    expect(reach()!.textContent).toBe('Secrets: every shell')
  })

  it('more configs ticked: how many configs its secrets newly reach, named on hover; unticked, nothing', () => {
    render({ initial: NAMED, configs: CONFIGS })
    click('command-more')
    click('command-scope-selected')
    expect(reach()).toBeNull()
    tick('cfgB')
    expect(reach()!.textContent).toBe('Secrets: +1 config')
    expect(reach()!.getAttribute('title')).toBe('Also Site B')
    tick('cfgC')
    expect(reach()!.textContent).toBe('Secrets: +2 configs')
    expect(reach()!.getAttribute('title')).toBe('Also Site B, Site C')
    tick('cfgB')
    tick('cfgC')
    expect(reach()).toBeNull()
  })

  it('a secret turned on in the same edit counts: the draft holds it', () => {
    render({ initial: { id: 'ff66', label: 'Deploy', prompt: 'deploy {secret}', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell' } })
    click('command-more')
    click('command-scope-global')
    expect(reach()).toBeNull()
    click('command-secret-toggle')
    expect(reach()!.textContent).toBe('Secret: every shell')
  })

  it('nothing where nothing widens: a stored All configs button narrowed', () => {
    render({ initial: { ...NAMED, scope: 'global', configId: undefined } })
    click('command-more')
    expect(reach()).toBeNull()
    click('command-scope-config')
    expect(reach()).toBeNull()
  })

  it('nothing for a button that holds no secret', () => {
    render({ initial: { id: 'ff77', label: 'Test', prompt: 'npm test', scope: 'config', configId: 'cfg', target: 'partner', kind: 'shell' } })
    click('command-more')
    click('command-scope-global')
    expect(reach()).toBeNull()
  })

  it('both Edit paths open this dialog on the stored record: the bar\'s Edit and Settings\' Edit', () => {
    const source = (file: string) => readFileSync(resolve(__dirname, '../../..', file), 'utf8')
    expect(source('src/renderer/components/CommandBar.tsx')).toMatch(/<CommandDialog\s+onConfirm=\{handleEdit\}\s+onCancel=\{[^}]*\}\s+initial=\{editingCommand\}/)
    expect(source('src/renderer/components/settings/CustomCommandsTab.tsx')).toMatch(/<CommandDialog\s+initial=\{editing\}/)
  })
})

describe('a {secret} that no secret fills says No secret on the Secret row, until Add fills it', () => {
  const unfilled = () => byTest('command-secret-unfilled')

  it('a stored named-only button whose text comes to hold {secret}: No secret, the line shows it as written, and Add takes the state away', () => {
    render({ initial: NAMED })
    click('command-more')
    expect(unfilled()).toBeNull()
    fill('Fetch', 'fetch --api {secret:API} --db {secret:DB} --key {secret}')
    expect(unfilled()!.textContent).toBe('No secret')
    expect(byTest('command-field-secret')!.contains(unfilled())).toBe(true)
    // Not counted until Add: a press would type it as written.
    expect(byTest('command-preview-line-text')!.textContent).toContain('{secret}')
    click('command-secret-add')
    expect(unfilled()).toBeNull()
    expect(byTest('command-secret-value')).not.toBeNull()
  })

  it('a new command holding {secret} with Secret off: No secret beside the switch; turned on, gone', () => {
    render({})
    fill('Deploy', 'deploy {secret}')
    expect(unfilled()!.textContent).toBe('No secret')
    click('command-secret-toggle')
    expect(unfilled()).toBeNull()
  })

  it('a Prompt holding {secret} says Command only, not No secret', () => {
    render({})
    click('command-kind-prompt')
    fill('Ask', 'say {secret}')
    click('command-more')
    expect(byTest('command-secret-unavailable')).not.toBeNull()
    expect(unfilled()).toBeNull()
  })
})

describe('the reach a save widens is read by the one show rule main reads', () => {
  const held = { id: 'aa11', secrets: [{ id: 'bb22', name: 'API' }] }
  it('into every shell: a This config only or Selected configs record whose draft is All configs', () => {
    expect(widenedSecretReach({ scope: 'config', configId: 'cfg' }, { ...held, scope: 'global' })).toEqual({ every: true })
    expect(widenedSecretReach({ scope: 'config', configId: 'cfg', configIds: ['cfg', 'cfgB'] }, { ...held, scope: 'global' })).toEqual({ every: true })
  })
  it('into the configs the draft names and the record did not', () => {
    expect(widenedSecretReach({ scope: 'config', configId: 'cfg' }, { ...held, scope: 'config', configId: 'cfg', configIds: ['cfg', 'cfgB'] })).toEqual({ every: false, configIds: ['cfgB'] })
    expect(widenedSecretReach({ scope: 'config', configId: 'cfg', configIds: ['cfg', 'cfgB'] }, { ...held, scope: 'config', configId: 'cfgC' })).toEqual({ every: false, configIds: ['cfgC'] })
    // A stale list (its first entry is not configId) counts for nothing: the record showed in cfg alone.
    expect(widenedSecretReach({ scope: 'config', configId: 'cfg', configIds: ['cfgB', 'cfg'] }, { ...held, scope: 'config', configId: 'cfg', configIds: ['cfg', 'cfgB'] })).toEqual({ every: false, configIds: ['cfgB'] })
  })
  it('nothing when it does not widen, when nothing was stored, or when the draft holds no secret', () => {
    expect(widenedSecretReach({ scope: 'global' }, { ...held, scope: 'global' })).toBeNull()
    expect(widenedSecretReach({ scope: 'global' }, { ...held, scope: 'config', configId: 'cfg' })).toBeNull()
    expect(widenedSecretReach({ scope: 'config', configId: 'cfg', configIds: ['cfg', 'cfgB'] }, { ...held, scope: 'config', configId: 'cfg' })).toBeNull()
    expect(widenedSecretReach(undefined, { ...held, scope: 'global' })).toBeNull()
    expect(widenedSecretReach({ scope: 'config', configId: 'cfg' }, { id: 'aa11', scope: 'global' })).toBeNull()
    expect(widenedSecretReach({ scope: 'config', configId: 'cfg' }, { id: 'aa11', hasSecretArg: true, scope: 'global' })).toEqual({ every: true })
  })
})
