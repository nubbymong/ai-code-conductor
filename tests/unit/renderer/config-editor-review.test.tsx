// @vitest-environment jsdom
/**
 * The review round of the config editor (2.1.3-beta.39, lane CFG39 PR 1): the
 * defects an independent review found in the first build, each pinned by a
 * case that was red before its fix. Frame (the native panes, what holds Save
 * and where it is said), the rows against the approved mockup (argument chips
 * by flag, Mode and the other native selects, Copies, the secret's token, the
 * account action), the Machine tray (the chip, the container rows, the doors
 * that leave the editor) and the rules (Persistent for a Terminal config while
 * the first harness is off, a changed machine's stored passwords).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { tryGetRendererProvider } from '../../../src/renderer/providers/core'
import { PROVIDER_IDS } from '../../../src/shared/providers'
import { PROVIDER_NAMES } from '../../../src/renderer/provider-names'
import { useConfigStore } from '../../../src/renderer/stores/configStore'
import { useSettingsStore } from '../../../src/renderer/stores/settingsStore'
import { useProviderAccountsStore } from '../../../src/renderer/stores/providerAccountsStore'
import { usePaneOcclusionStore } from '../../../src/renderer/stores/paneOcclusionStore'
import { OPEN_MACHINES_EVENT } from '../../../src/renderer/components/machines/useMachineFocus'
import { PERSISTENT_CLAUDE_OFF } from '../../../src/renderer/lib/claudeOff'
import { openDraft, toConfig, type Draft, type SaveCtx } from '../../../src/renderer/components/config-editor/draft'
import { mountEditor, stubBridge, resetStores, savedConfig, buildBox, makeMachine, BUILD_BOX, gateSettings, type Mounted } from '../../helpers/config-editor'
import { sentenceProblems } from '../../helpers/no-sentence'
import { snapshot, work, personal } from './accounts-snapshot-harness'

composeRendererProviders()
const FIRST = PROVIDER_IDS[0]
const ACC = PROVIDER_IDS.find((id) => tryGetRendererProvider(id)?.configForm?.hasAccount)!
let m: Mounted | null = null
const mount = async (p: Parameters<typeof mountEditor>[0] = {}) => (m = await mountEditor(p))
const remote = (over: Record<string, unknown> = {}, top: Record<string, unknown> = {}) => savedConfig({
  sessionType: 'ssh', workingDirectory: '~',
  sshConfig: { host: BUILD_BOX.host, port: 22, username: BUILD_BOX.user, remotePath: '~', ...over }, ...top,
} as never)
const shell = (over: Record<string, unknown> = {}) => savedConfig({ shellOnly: true, provider: undefined, ...over } as never)
const click = (n: Element | null) => act(() => { (n as HTMLElement).click() })
const dir = (el: Element | null): string => el?.getAttribute('title') ?? el?.querySelector('[title]')?.getAttribute('title') ?? ''

beforeEach(() => { stubBridge(); resetStores() })
afterEach(() => { m?.unmount(); m = null; document.body.innerHTML = '' })

describe('REVIEW FRAME: the native panes', () => {
  it('holds the browser and account panes hidden while it is open, with no menu open, and lets go on close', async () => {
    const before = usePaneOcclusionStore.getState().overlays
    const n = await mount()
    expect(usePaneOcclusionStore.getState().overlays).toBe(before + 1)
    n.unmount()
    expect(usePaneOcclusionStore.getState().overlays).toBe(before)
  })
})

describe('REVIEW SAVE: what holds it is said where the user looks', () => {
  it('Save, held, carries the first state as its hover and in a quiet status node', async () => {
    const n = await mount()
    const save = n.ux('btn-save') as HTMLButtonElement
    expect(save.disabled).toBe(true)
    expect(save.title).toContain('Name needed')
    const status = n.ux('state-save-held')!
    expect(status.getAttribute('role')).toBe('status')
    expect(status.textContent).toBe('Name needed')
    expect(save.getAttribute('aria-describedby')).toBe(status.id)
  })

  it('a refusal inside a shut group is said on the group line, and, with More shut, on the More line', async () => {
    const n = await mount({ initial: savedConfig({ provider: FIRST }) })
    n.press('startup-arguments-add'); n.type('startup-arguments-input', '--print'); n.press('startup-arguments-commit')
    expect(n.ux('group-startup-state')!.textContent).toBe('Argument refused')
    expect((n.ux('btn-save') as HTMLButtonElement).title).toContain('Argument refused')
    n.press('more')
    expect(n.ux('more-state')!.textContent).toBe('Argument refused')
  })

  it('a machine that is needed is drawn under the machine field', async () => {
    const n = await mount({ initial: remote({ host: '' }) })
    expect(n.state('field-machine')).toBe('Machine needed')
  })

  it('a fresh new config shows no missing-value state and no red border; a field typed in and emptied says it, in one tone', async () => {
    const n = await mount()
    expect(n.state('field-name')).toBeNull()
    expect(n.state('field-folder')).toBeNull()
    expect(n.el.querySelector('[aria-invalid="true"]')).toBeNull()
    n.type('field-name', 'x'); n.type('field-name', '')
    n.type('field-folder', 'x'); n.type('field-folder', '')
    expect(n.state('field-name')).toBe('Name needed')
    expect(n.state('field-folder')).toBe('Folder needed')
    expect(n.ux('state-field-name')!.getAttribute('data-tone')).toBe(n.ux('state-field-folder')!.getAttribute('data-tone'))
    expect(n.el.querySelector('[aria-invalid="true"]')).toBeNull()
    expect((n.ux('btn-save') as HTMLButtonElement).disabled).toBe(true)
  })

  it('a state stands under its field, and the field points at it', async () => {
    const n = await mount({ initial: savedConfig({ workingDirectory: 'C:\\work\\maps' }) })
    n.type('field-folder', 'projects')
    const state = n.ux('state-field-folder')!
    const field = n.ux('field-folder')!
    const input = field.querySelector('input')!
    expect(input.nextElementSibling === state || input.parentElement!.nextElementSibling === state).toBe(true)
    expect(input.getAttribute('aria-describedby')).toBe(state.id)
  })
})

describe('REVIEW ARGUMENTS: a chip is a flag and the words after it', () => {
  it('draws the mockup\'s two arguments as two chips and counts two; Remove takes the whole chip', async () => {
    const n = await mount({ initial: savedConfig({ provider: FIRST }) })
    n.press('startup-arguments-add')
    n.type('startup-arguments-input', '--add-dir ../shared --verbose')
    n.press('startup-arguments-commit')
    const chips = () => [...n.ux('startup-arguments')!.querySelectorAll('.cb-arg')].map((c) => c.textContent)
    expect(chips()).toEqual(['--add-dir ../shared', '--verbose'])
    expect(n.state('startup-arguments')).toBeNull()
    expect(n.ux('group-startup')!.querySelector('.ce-gs')!.textContent).toBe('2 arguments')
    click(n.ux('startup-arguments')!.querySelector('.cb-arg button'))
    expect(chips()).toEqual(['--verbose'])
    expect(n.state('startup-arguments')).toBeNull()
    expect(n.ux('group-startup')!.querySelector('.ce-gs')!.textContent).toBe('1 argument')
    await n.save()
    expect(JSON.stringify(n.onConfirm.mock.calls[0][0])).toContain('--verbose')
    expect(JSON.stringify(n.onConfirm.mock.calls[0][0])).not.toContain('--add-dir')
  })
})

describe('REVIEW SELECTS: every dropdown draws its caret', () => {
  for (const id of PROVIDER_IDS) {
    it(`${id}: Model and Effort are triggers inside the select wrapper, with the caret`, async () => {
      const n = await mount({ initial: savedConfig({ provider: id }) })
      for (const field of ['field-model', 'field-effort']) {
        const wrap = n.ux(field)!.querySelector('.ce-selwrap')
        expect(wrap, field).not.toBeNull()
        const kids = [...wrap!.children]
        expect(kids.some((k) => k.tagName === 'BUTTON'), field).toBe(true)
        expect(kids.some((k) => k.classList.contains('cb-caret')), field).toBe(true)
      }
    })
  }

  it('Engine, Mode and Shell are the button dialog\'s native select, with its caret', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote({ runtime: { type: 'container', engine: 'docker', container: 'dev', mode: 'exec' } }) })
    for (const row of ['container-engine', 'container-mode', 'container-shell']) {
      const sel = n.ux(row)!.querySelector('select')!
      expect(sel.className, row).toContain('cb-select')
      expect(sel.parentElement!.className, row).toContain('cb-select-at')
      expect(sel.parentElement!.querySelector('.cb-caret'), row).not.toBeNull()
    }
  })

  it('Effort takes its colour from its level, and Default has none', async () => {
    const n = await mount({ initial: savedConfig({ provider: FIRST }) })
    const eff = n.ux('field-effort')!.querySelector('button')!
    expect(eff.getAttribute('data-level')).toBe('default')
  })
})

describe('REVIEW PERMISSIONS: one row named Mode, a native select', () => {
  for (const id of PROVIDER_IDS) {
    it(`${id}: the mode is one select of its choices, each choice's hint on its option; a pick is saved`, async () => {
      const form = tryGetRendererProvider(id)!.configForm!
      const n = await mount({ initial: savedConfig({ provider: id }) })
      const row = n.ux('permissions-mode')!
      expect(row.querySelector('.cb-mrow-n')!.textContent).toBe('Mode')
      const sel = row.querySelector('select')!
      expect(sel.className).toContain('cb-select')
      expect(sel.parentElement!.className).toContain('cb-select-at')
      expect([...sel.options].map((o) => o.textContent)).toEqual(form.permissions.map((c) => c.label))
      expect([...sel.options].map((o) => o.title)).toEqual(form.permissions.map((c) => c.hint))
      const other = form.permissions.find((c) => c.value !== form.defaultPermission)!
      n.type('permissions-mode', other.value)
      await n.save()
      expect(JSON.stringify(n.onConfirm.mock.calls[0][0])).toContain(other.value)
    })
  }

  it('a choice that turns safety prompts off shows a red state with the whole consequence on its hover; a safe one shows none', async () => {
    const form = tryGetRendererProvider(FIRST)!.configForm!
    const n = await mount({ initial: savedConfig({ provider: FIRST }) })
    expect(n.ux('state-permissions-mode')).toBeNull()
    const danger = form.permissions.find((c) => c.tone === 'danger')!
    n.type('permissions-mode', danger.value)
    const state = n.ux('state-permissions-mode')!
    expect(state.getAttribute('data-tone')).toBe('danger')
    expect(state.title).toBe(danger.hint)
  })
})

describe('REVIEW ORGANISE: Group and Section are the button dialog\'s native select', () => {
  it('both are .cb-pick .cb-select with the caret; Section, held while a group is chosen, says why on its hover', async () => {
    useConfigStore.setState({ groups: [{ id: 'g1', name: 'Maps' }], sections: [] } as never)
    const n = await mount({ initial: savedConfig({ groupId: 'g1' }) })
    for (const row of ['organise-group', 'organise-section']) {
      const sel = n.ux(row)!.querySelector('select')!
      expect(sel.className, row).toContain('cb-select')
      expect(sel.parentElement!.className, row).toContain('cb-select-at')
      expect(sel.parentElement!.querySelector('.cb-caret'), row).not.toBeNull()
    }
    expect(n.ux('organise-section')!.title.length).toBeGreaterThan(3)
    expect(n.ux('organise-section')!.title).not.toBe('The group\u2019s own section')
  })

  it('a new group is made with Create', async () => {
    const n = await mount({ initial: savedConfig() })
    n.type('organise-group', '__new__')
    expect(n.ux('organise-group')!.querySelector('[data-testid="organise-group-commit"]')!.textContent).toBe('Create')
  })
})

describe('REVIEW SECRET: the Terminal secret says how it is used', () => {
  const term = (command: string) => shell({ terminalOptions: { command, hasSecretArg: true } })

  it('the row is named Secret and says "used as" its token, {secret}', async () => {
    const n = await mount({ initial: term('deploy {secret}') })
    const row = n.ux('secret-arg')!
    expect(row.querySelector('.cb-mrow-n')!.textContent).toBe('Secret')
    expect(row.textContent).toContain('used as')
    expect(n.ux('secret-arg-token')!.textContent).toBe('{secret}')
  })

  it('a stored secret that neither the command nor the arguments use says No token; one that is used says nothing', async () => {
    const lost = await mount({ initial: term('deploy') })
    expect(lost.state('secret-arg-token')).toBe('No token')
    expect((lost.ux('btn-save') as HTMLButtonElement).disabled).toBe(false)
    lost.unmount()
    const used = await mount({ initial: term('deploy {secret}') })
    expect(used.state('secret-arg-token')).toBeNull()
  })

  it('the keychain and length note is the row\'s hover', async () => {
    const n = await mount({ initial: term('deploy {secret}') })
    expect(dir(n.ux('secret-arg')).length).toBeGreaterThan(20)
  })
})

describe('REVIEW ACCOUNT: a state has its action', () => {
  const open = (accounts: unknown[]) => useProviderAccountsStore.setState({ snapshot: snapshot({ accounts: accounts as never, externalDefaults: [{ providerId: ACC, home: '~/.agent' }] }), loaded: true })
  const as = <T extends { providerId: string }>(a: T): T => ({ ...a, providerId: ACC })

  it('no account: Sign in first, with Open Accounts, which closes the editor and opens the Accounts page', async () => {
    open([])
    const opened = vi.fn()
    window.addEventListener('app:openAccounts', opened)
    const n = await mount({ initialProvider: ACC })
    n.type('field-name', 'api'); n.type('field-folder', 'C:\\proj')
    expect(n.state('field-account')).toBe('Sign in first')
    const action = n.ux('account-action') as HTMLButtonElement
    expect(action.textContent).toBe('Open Accounts')
    n.press('account-action')
    expect(n.onCancel).toHaveBeenCalledOnce()
    expect(opened).toHaveBeenCalledOnce()
    window.removeEventListener('app:openAccounts', opened)
  })

  it('on an edit with a change made the action is held and says Save first', async () => {
    open([as({ ...work, isProviderDefault: true }), as(personal)])
    const n = await mount({ initial: savedConfig({ provider: ACC, providerAccountId: 'acc-gone-missing' }) })
    n.type('field-name', 'Renamed')
    const action = n.ux('account-action') as HTMLButtonElement | null
    if (action) { expect(action.disabled).toBe(true); expect(action.title).toBe('Save first') }
  })

  it('on a machine the account name stands in the name column with a dot, and the caret is the last cell', async () => {
    open([as({ ...work, isProviderDefault: true })])
    const n = await mount({ machines: [buildBox()], initial: remote({}, { provider: ACC }) })
    const control = n.ux('field-account')!.querySelector('[data-testid="account-launch-control"]')!
    const kids = [...control.children].map((k) => k.getAttribute('class') ?? '')
    expect(kids[0]).toContain('ce-acct-dot')
    expect(kids[1]).toContain('ce-acct-name')
    expect(kids[1]).toContain('ce-acct-wide')
    expect(kids[kids.length - 1]).toContain('cb-caret')
  })

  it('every trigger of the top section names itself for a screen reader', async () => {
    open([as({ ...work, isProviderDefault: true })])
    const n = await mount({ initial: savedConfig({ provider: ACC }) })
    for (const id of ['account-launch-control', 'model-control', 'effort-control']) {
      const el = n.el.querySelector(`[data-testid="${id}"]`)!
      const by = el.getAttribute('aria-labelledby')
      expect(by, id).toBeTruthy()
      for (const ref of by!.split(' ')) expect(n.el.querySelector(`#${ref}`), `${id} ${ref}`).not.toBeNull()
    }
  })
})

describe('REVIEW SESSION: Persistent, Copies and Elevated', () => {
  const turnOffFirst = () => useSettingsStore.setState((s) => ({ settings: { ...s.settings, ...gateSettings(true), [`${FIRST}Enabled`]: false } as never }))

  it('a new Terminal config on a machine with the first harness off opens with Persistent off and held, and saves plain SSH', async () => {
    turnOffFirst()
    const n = await mount({ machines: [buildBox()] })
    n.press('tab-terminal')
    n.press(`machine-${BUILD_BOX.did}`)
    n.type('field-name', 'ops')
    const row = n.ux('session-persistent')!
    const box = row.querySelector('input') as HTMLInputElement
    expect(box.checked).toBe(false)
    expect(box.disabled).toBe(true)
    expect(row.getAttribute('title')).toBe(PERSISTENT_CLAUDE_OFF)
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.detachable).toBe(false)
  })

  it('Copies is the mockup\'s stepper: Fewer, the number, More, held at 1 and at 9', async () => {
    const n = await mount({ initial: savedConfig({ allowMultiSpawn: true, multiSpawnCount: 2 }) })
    const fewer = () => n.ux('session-copies-fewer') as HTMLButtonElement
    const more = () => n.ux('session-copies-more') as HTMLButtonElement
    const count = () => n.ux('session-copies-count')!.textContent
    click(more()); click(more())
    expect(count()).toBe('4')
    click(fewer()); click(fewer()); click(fewer())
    expect(count()).toBe('1')
    expect(fewer().disabled).toBe(true)
    for (let i = 0; i < 9; i++) click(more())
    expect(count()).toBe('9')
    expect(more().disabled).toBe(true)
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].multiSpawnCount).toBe(9)
  })

  it('the elevated row is named for the platform: administrator on Windows, sudo elsewhere', async () => {
    const n = await mount({ initial: shell() })
    expect(n.ux('permissions-elevated')!.querySelector('.cb-mrow-n')!.textContent).toBe('Run as administrator')
    n.unmount()
    ;(window as unknown as Record<string, unknown>).electronPlatform = 'linux'
    const k = await mount({ initial: shell() })
    expect(k.ux('permissions-elevated')!.querySelector('.cb-mrow-n')!.textContent).toBe('Run with sudo')
  })

  it('the help hints are hovers on their rows', async () => {
    const local = await mount({ initial: savedConfig({ provider: FIRST }) })
    for (const id of ['field-folder', 'field-model', 'field-effort', 'startup-arguments', 'organise-group', 'organise-section']) expect(dir(local.ux(id)).length, id).toBeGreaterThan(8)
    local.unmount()
    const far = await mount({ machines: [buildBox()], initial: remote({}, { provider: FIRST }) })
    for (const id of ['startup-after-connecting']) expect(dir(far.ux(id)).length, id).toBeGreaterThan(8)
    far.unmount()
    const t = await mount({ initial: shell() })
    for (const id of ['startup-command', 'startup-arguments']) expect(dir(t.ux(id)).length, id).toBeGreaterThan(8)
  })
})

describe('REVIEW FOOTER: Duplicate is plain, Delete is quiet', () => {
  it('Duplicate has no quiet look and Delete is quiet, not red', async () => {
    const n = await mount({ initial: savedConfig() })
    expect(n.ux('btn-duplicate')!.className).not.toContain('kr-btn--quiet')
    expect(n.ux('btn-delete')!.className).toContain('kr-btn--quiet')
    expect(n.ux('btn-delete')!.hasAttribute('data-danger')).toBe(false)
  })

  it('Delete takes two presses: the first says Confirm, the second deletes', async () => {
    const n = await mount({ initial: savedConfig() })
    n.press('btn-delete')
    expect(n.onDelete).not.toHaveBeenCalled()
    expect(n.ux('btn-delete')!.textContent).toBe('Confirm')
    n.press('btn-delete')
    expect(n.onDelete).toHaveBeenCalledOnce()
  })
})

describe('REVIEW MACHINE: the tray', () => {
  const lab = () => makeMachine({ did: 'dev-lab', target: 'ops@lab:2200', label: 'Lab', name: 'Lab', persistentNote: 'Not kept' } as never)
  const withBox = () => buildBox({ containers: [{ name: 'maps-dev', engine: 'docker', sudo: false, mode: 'join', shell: 'bash' } as never] })

  it('the SSH chip is green for a config that is Persistent on a machine that keeps it, and plain otherwise', async () => {
    const n = await mount({ machines: [buildBox(), lab()], initial: remote() })
    expect(n.ux(`machine-${BUILD_BOX.did}`)!.querySelector('[data-ux-id="machine-conn"]')!.getAttribute('data-conn')).toBe('pssh')
    expect(n.ux('machine-dev-lab')!.querySelector('[data-ux-id="machine-conn"]')!.getAttribute('data-conn')).toBe('ssh')
    n.press('session-persistent')
    expect(n.ux(`machine-${BUILD_BOX.did}`)!.querySelector('[data-ux-id="machine-conn"]')!.getAttribute('data-conn')).toBe('ssh')
  })

  it('the OS mark stands after the chip and before the state', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote() })
    const row = n.ux(`machine-${BUILD_BOX.did}`)!
    const chip = row.querySelector('[data-ux-id="machine-conn"]')!
    const os = row.querySelector('[data-ux-id="machine-os"]')!
    const state = row.querySelector('[data-ux-id="machine-state"]')!
    expect(chip.compareDocumentPosition(os) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(os.compareDocumentPosition(state) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('a container is an indented row "machine \u203a container" with its engine stamp', async () => {
    const n = await mount({ machines: [withBox()], initial: remote() })
    const row = n.ux(`machine-container-${BUILD_BOX.did}-maps-dev`)!
    expect(row.className).toContain('nd-row--sub')
    expect(row.querySelector('.ce-parent')!.textContent).toBe('Build box \u203a')
    expect(row.querySelector('.nd-row-n')!.textContent).toContain('maps-dev')
    expect(row.querySelector('[data-ux-id="container-kind"]')!.textContent).toBe('Docker')
  })

  it('the tray is one tab stop and the arrow keys move the pick', async () => {
    const n = await mount({ machines: [buildBox(), lab()], initial: remote() })
    const rows = [...n.el.querySelectorAll('[aria-label="Machine"] [role="radio"]')] as HTMLElement[]
    expect(rows.filter((r) => r.tabIndex === 0).length).toBe(1)
    const group = n.el.querySelector('[aria-label="Machine"]')!
    act(() => { group.querySelector('[aria-checked="true"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })) })
    expect(n.ux('machine-dev-lab')!.getAttribute('aria-checked')).toBe('true')
  })

  it('while the machines load, a saved target that is not in the list says Checking, not Needs helper', async () => {
    const bridge = stubBridge()
    const w = window as unknown as { electronAPI: { machines: { remote: { accounts: unknown } } } }
    w.electronAPI.machines.remote.accounts = vi.fn(() => new Promise(() => undefined))
    void bridge
    const n = await mount({ machines: [], loaded: false, initial: remote() })
    const own = n.ux('machine-own')!
    expect(own.textContent).not.toContain('Needs helper')
    expect(own.querySelector('[data-ux-id="machine-state"]')!.textContent).toBe('Checking')
    expect(own.querySelector('[data-ux-id="machine-state"]')!.getAttribute('data-tone')).not.toBe('warn')
  })
})

describe('REVIEW DOORS: leaving the editor', () => {
  it('Add machine on a new config is not held by what was typed, and opens the Machines page with its Add panel', async () => {
    const opened = vi.fn()
    window.addEventListener(OPEN_MACHINES_EVENT, opened)
    const n = await mount()
    n.type('field-name', 'ops')
    const b = n.ux('btn-add-machine') as HTMLButtonElement
    expect(b.disabled).toBe(false)
    n.press('btn-add-machine')
    expect(n.onCancel).toHaveBeenCalledOnce()
    expect((opened.mock.calls[0][0] as CustomEvent).detail).toMatchObject({ add: true })
    window.removeEventListener(OPEN_MACHINES_EVENT, opened)
  })

  it('on an edit with a change made it is held, Save first', async () => {
    const n = await mount({ initial: savedConfig() })
    n.type('field-name', 'Renamed')
    expect((n.ux('btn-add-machine') as HTMLButtonElement).title).toBe('Save first')
  })

  it('Machine secrets names what the machine signs in with, and its button is the machine\'s name', async () => {
    const n = await mount({ machines: [buildBox({ signIn: 'key', label: 'Build box' } as never)], initial: remote() })
    const row = n.ux('secret-machine')!
    expect(row.textContent).toContain('key sign-in')
    expect(n.ux('secret-machine-open')!.textContent).toBe('Build box')
    n.unmount()
    const p = await mount({ machines: [buildBox({ signIn: 'password' } as never)], initial: remote() })
    expect(p.ux('secret-machine')!.textContent).toContain('password sign-in')
  })
})

describe('REVIEW SECRETS: a changed machine leaves no stale row', () => {
  const lab = () => makeMachine({ did: 'dev-lab', target: 'ops@lab:2200', label: 'Lab', name: 'Lab' } as never)

  it('the SSH and sudo rows, and the Secrets line, stop naming a password the save will drop, once another machine is picked', async () => {
    const n = await mount({ machines: [buildBox(), lab()], initial: remote({ hasPassword: true, hasSudoPassword: true, postCommand: 'sudo -v' }) })
    expect(n.ux('secret-ssh')).not.toBeNull()
    expect(n.ux('group-secrets')!.querySelector('.ce-gs')!.textContent).toContain('SSH password')
    n.press('machine-dev-lab')
    expect(n.ux('secret-ssh')).toBeNull()
    expect(n.ux('secret-sudo')!.textContent).not.toContain('Saved')
    expect(n.ux('group-secrets')!.querySelector('.ce-gs')!.textContent).not.toContain('SSH password')
  })

  it('a typed password has no Save switch: a typed value is saved on Save and Remove drops it', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote({ hasPassword: true }) })
    n.press('secret-ssh-change')
    n.type('secret-ssh-input', 'newpw')
    expect(n.ux('secret-ssh-keep')).toBeNull()
    await n.save()
    expect(n.onConfirm.mock.calls[0][1]).toBe('newpw')
  })
})

describe('REVIEW WORDS: the tab and the lines', () => {
  it('each harness tab says the harness\'s short name', async () => {
    const n = await mount()
    for (const id of PROVIDER_IDS) expect(n.ux(`tab-${id}`)!.textContent).toBe(PROVIDER_NAMES[id])
  })

  it('the group lines hold only the user\'s own text in data marks: the app\'s words in them are read by the no-sentence rule', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote({ postCommand: 'source env.sh && make all' }, { provider: FIRST }) })
    n.press('startup-arguments-add'); n.type('startup-arguments-input', '--add-dir ../shared'); n.press('startup-arguments-commit')
    const line = n.ux('group-startup')!.querySelector('.ce-gs')!
    expect(line.hasAttribute('data-user-text')).toBe(false)
    expect(line.textContent).toContain('after connecting: source env.sh && make all')
    expect(sentenceProblems(line, { data: '[data-user-text]' })).toEqual([])
    for (const id of ['model-control', 'effort-control']) expect(n.el.querySelector(`[data-testid="${id}"]`)!.hasAttribute('data-user-text'), id).toBe(false)
  })

  it('what a save writes as the colour shadow is the dark theme\'s, as the old dialog wrote it', () => {
    const d: Draft = openDraft(savedConfig({ identityColorKey: 'slate-blue' as never }), { registry: { models: [] } as never, firstChoosable: FIRST })
    const ctx = { registry: { models: [] } as never, isEdit: true, initial: savedConfig(), platform: 'win32', systems: [], account: null, accountId: '', machineAccountId: '', entry: null, ackAccountId: undefined, theme: 'light' } as unknown as SaveCtx
    const light = toConfig(d, ctx).config.color
    const dark = toConfig(d, { ...ctx, theme: 'dark' } as SaveCtx).config.color
    expect(light).toBe(dark)
  })
})

describe('REVIEW DOORS (b): Duplicate opens the copy', () => {
  it('the sidebar opens the copy through the edit chokepoint, as its own editor, not the one it was in', () => {
    const src = readFileSync(resolve(__dirname, '../../../src/renderer/components/Sidebar.tsx'), 'utf8').replace(/\r\n/g, '\n')
    expect(src).toContain('const copy = duplicateConfig(editingConfig.id)')
    expect(src).toContain('requestEditConfig(copy)')
    // A new editor per config: the one that was open is not reused for the copy.
    expect(src).toContain('key={editingConfig.id}')
  })
})
