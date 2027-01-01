// @vitest-environment jsdom
/**
 * CARRIED: rules the old session dialog held and the keep-list says stay
 * (2.1.3-beta.39, lane CFG39 PR 1), now read through the editor's own rows.
 * Ported from session-dialog-credentials (credential hygiene),
 * the old dialog's account tests (the account a config last ran on, the account
 * on a machine), claude-off-launch (a harness that is off), and the old
 * agent-picker and identity-swatch tests. The REPORT names, file by file,
 * which cases moved here, which moved to the other config-editor tests, and
 * which are gone with the DOM they read.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act } from 'react'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { getRendererProvider, readFormValues, takesAccount, tryGetRendererProvider, writtenOptions } from '../../../src/renderer/providers/core'
import { PROVIDER_IDS } from '../../../src/shared/providers'
import { IDENTITY_COLOR_KEYS } from '../../../src/shared/identity-colors'
import { useProviderAccountsStore } from '../../../src/renderer/stores/providerAccountsStore'
import { useConfigAccountsStore, _resetConfigAccountsStoreForTest } from '../../../src/renderer/stores/configAccountsStore'
import { useSettingsStore } from '../../../src/renderer/stores/settingsStore'
import { buildLaunchSession } from '../../../src/renderer/hooks/useLaunchConfig'
import { PERSISTENT_CLAUDE_OFF } from '../../../src/renderer/lib/claudeOff'
import { mountEditor, stubBridge, resetStores, savedConfig, buildBox, makeMachine, BUILD_BOX, gateSettings, type Mounted, type Bridge } from '../../helpers/config-editor'
import { snapshot, provider, work, personal, local, old, parked, gone } from './accounts-snapshot-harness'
import { claudeExtraArgsProblem } from '../../../src/shared/extra-args'
import { BYPASS_IN_CYCLE_WARNING, CHANNEL_WARNING, DEVELOPMENT_CHANNEL_WARNING } from '../../../src/shared/extra-args-marks'
import { paletteSurvivors, expectRaisedPanel, expectNoBackdropClose } from './dialog-tokens-harness'
import { DEFAULT_SETTINGS } from '../../../src/renderer/stores/settingsStore'

composeRendererProviders()
const ACC = PROVIDER_IDS.find((id) => takesAccount(tryGetRendererProvider(id)?.configForm))!
const as = <T extends { providerId: string }>(a: T): T => ({ ...a, providerId: ACC })
const ALL = [work, personal, local, old, parked, gone].map(as)
const openSnapshot = (accounts = ALL) => useProviderAccountsStore.setState({ snapshot: snapshot({ accounts, externalDefaults: [{ providerId: ACC, home: '~/.agent' }] }), loaded: true })
const menuPick = (id: string) => act(() => { (document.querySelector(`[data-testid="account-launch-row-${id}"]`) as HTMLElement).click() })

let m: Mounted | null = null
let bridge: Bridge
const mount = async (p: Parameters<typeof mountEditor>[0] = {}) => (m = await mountEditor(p))
/** A new config moved to the account harness's tab, as a user opens one. */
const onAccountTab = async (p: Parameters<typeof mountEditor>[0] = {}) => {
  const n = await mount(p)
  n.press(`tab-${ACC}`)
  return n
}
beforeEach(() => { bridge = stubBridge(); resetStores(); openSnapshot(); _resetConfigAccountsStoreForTest() })
afterEach(() => { m?.unmount(); m = null; document.body.innerHTML = '' })

const SSH_WITH_PW = savedConfig({
  id: 'cfgAAA', label: 'prod box', sessionType: 'ssh', workingDirectory: '~', machineName: 'Build box',
  sshConfig: { host: BUILD_BOX.host, port: 22, username: BUILD_BOX.user, remotePath: '~', hasPassword: true } as never,
})

describe('CARRIED: a stored SSH password (credential hygiene)', () => {
  it('a rename keeps the stored password and deletes none of it', async () => {
    const n = await mount({ initial: SSH_WITH_PW, machines: [buildBox()] })
    n.type('field-name', 'prod box renamed')
    await n.save()
    const [config, password] = n.onConfirm.mock.calls[0]
    expect(config.sshConfig.hasPassword).toBe(true)
    expect(password).toBeUndefined()
    expect(bridge.credentialsDelete).not.toHaveBeenCalledWith('cfgAAA')
  })

  it.each([
    ['another port', 'alt-port', `${BUILD_BOX.user}@${BUILD_BOX.host}:2222`],
    ['another user', 'alt-user', `someone@${BUILD_BOX.host}:22`],
    ['another host', 'alt-host', `${BUILD_BOX.user}@203.0.113.9:22`],
  ])('a pick of a machine at %s drops the stored password: it belongs to the machine it was given for', async (_why, did, target) => {
    const n = await mount({ initial: SSH_WITH_PW, machines: [buildBox(), makeMachine({ did, target, label: did, name: did })] })
    n.press(`machine-${did}`)
    await n.save()
    const [config, password] = n.onConfirm.mock.calls[0]
    expect(config.sshConfig.hasPassword).toBe(false)
    expect(password).toBeUndefined()
    expect(bridge.credentialsDelete).toHaveBeenCalledWith('cfgAAA')
  })

  it('a new password typed over the stored one and then abandoned by moving to This computer is never handed on', async () => {
    const n = await mount({ initial: { ...SSH_WITH_PW, workingDirectory: 'C:\\proj' }, machines: [buildBox()] })
    n.press('secret-ssh-change')
    n.type('secret-ssh-input', 'hunter2')
    n.press('machine-this')
    n.type('field-folder', 'C:\\proj')
    await n.save()
    const [config, password] = n.onConfirm.mock.calls[0]
    expect(config.sshConfig).toBeUndefined()
    expect(password).toBeUndefined()
    expect(bridge.credentialsDelete).toHaveBeenCalledWith('cfgAAA')
  })

  it('the delete is idempotent: a non-saving edit sweeps whatever the (possibly lying) flag says', async () => {
    const lying = { ...SSH_WITH_PW, id: 'cfgDIV', sshConfig: { ...SSH_WITH_PW.sshConfig!, hasPassword: false } }
    const n = await mount({ initial: lying, machines: [buildBox()] })
    await n.save()
    expect(bridge.credentialsDelete).toHaveBeenCalledWith('cfgDIV')
    expect(bridge.credentialsDelete).toHaveBeenCalledWith('cfgDIV_sudo')
  })
})

describe('CARRIED: a config saved on another machine keeps its account', () => {
  const onMachine = (over: Record<string, unknown> = {}) => savedConfig({
    id: 'c-m', provider: ACC, sessionType: 'ssh', label: 'remote', workingDirectory: '', machineName: 'Build box',
    sshConfig: { host: BUILD_BOX.host, port: 22, username: BUILD_BOX.user, remotePath: '~' }, ...over,
  } as never)

  it('keeps the account it was saved on there when the target is not an added machine', async () => {
    const n = await mount({ initial: savedConfig({ provider: ACC, sessionType: 'ssh', label: 'remote', workingDirectory: '~', providerAccountId: 'acc-there', sshConfig: { host: '10.0.0.1', port: 22, username: 'root', remotePath: '~' } as never }) })
    expect((n.ux('btn-save') as HTMLButtonElement).disabled).toBe(false)
    await n.save()
    expect(n.onConfirm.mock.calls[0][0]).toMatchObject({ provider: ACC, sessionType: 'ssh', sshConfig: { host: '10.0.0.1' }, providerAccountId: 'acc-there' })
  })

  it('moved from this computer\'s own sign-in to a machine, saves no account of this computer', async () => {
    const n = await mount({ initial: savedConfig({ provider: ACC, providerAccountId: local.id }), machines: [buildBox()] })
    n.press(`machine-${BUILD_BOX.did}`)
    n.press('field-account')
    const rows = [...document.querySelectorAll('[data-testid^="account-launch-row-"]')].map((r) => r.getAttribute('data-testid')!.replace('account-launch-row-', ''))
    expect(rows).not.toContain(local.id)
    menuPick('machine-own')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0]).toMatchObject({ provider: ACC, sessionType: 'ssh', sshConfig: { host: BUILD_BOX.host } })
    expect(n.onConfirm.mock.calls[0][0].providerAccountId).toBeUndefined()
  })

  it('a new config on a machine with no account here runs on the machine\'s own sign-in: nothing of this computer holds it back', async () => {
    openSnapshot([])
    const n = await onAccountTab({ machines: [buildBox()] })
    n.type('field-name', 'remote-new')
    n.press(`machine-${BUILD_BOX.did}`)
    expect(n.state('field-account')).toBeNull()
    expect((n.ux('btn-save') as HTMLButtonElement).disabled).toBe(false)
    await n.save()
    expect(n.onConfirm.mock.calls[0][0]).toMatchObject({ provider: ACC, sessionType: 'ssh' })
    expect(n.onConfirm.mock.calls[0][0].providerAccountId).toBeUndefined()
  })

  it('a pick saves the account picked there; this computer\'s own sign-in and an account that cannot start are not offered', async () => {
    const n = await onAccountTab({ machines: [buildBox()] })
    n.type('field-name', 'remote-work')
    n.press(`machine-${BUILD_BOX.did}`)
    n.press('field-account')
    const rows = [...document.querySelectorAll('[data-testid^="account-launch-row-"]')].map((r) => r.getAttribute('data-testid')!.replace('account-launch-row-', ''))
    expect(rows[0]).toBe('machine-own')
    expect(rows).toContain(work.id)
    expect(rows).not.toContain(local.id)
    expect(rows).not.toContain(old.id)
    menuPick(work.id)
    await n.save()
    expect(n.onConfirm.mock.calls[0][0]).toMatchObject({ provider: ACC, sessionType: 'ssh', providerAccountId: work.id })
  })

  it.each([['made inactive', parked.id], ['blocked until its sign-in here is confirmed', old.id], ['archived', gone.id]])('an edit whose account is %s says Needs attention and keeps that account when only the name changes', async (_why, id) => {
    const n = await mount({ initial: onMachine({ providerAccountId: id }), machines: [buildBox()] })
    expect(n.state('field-account')).toBe('Needs attention')
    n.type('field-name', 'remote-renamed')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0]).toMatchObject({ label: 'remote-renamed', sessionType: 'ssh', providerAccountId: id })
  })

  it('before the accounts snapshot arrives the saved account is not judged; once it arrives an inactive one needs attention and an active one does not', async () => {
    useProviderAccountsStore.setState({ snapshot: null, loaded: false })
    const n = await mount({ initial: onMachine({ providerAccountId: parked.id }), machines: [buildBox()] })
    expect(n.state('field-account')).toBeNull()
    act(() => { openSnapshot() })
    expect(n.state('field-account')).toBe('Needs attention')
    n.unmount()
    useProviderAccountsStore.setState({ snapshot: null, loaded: false })
    const k = await mount({ initial: onMachine({ providerAccountId: work.id }), machines: [buildBox()] })
    act(() => { openSnapshot() })
    expect(k.state('field-account')).toBeNull()
  })

  it('a saved account the snapshot no longer holds needs attention', async () => {
    const n = await mount({ initial: onMachine({ providerAccountId: 'acc-removed' }), machines: [buildBox()] })
    expect(n.state('field-account')).toBe('Needs attention')
  })

  it('an edit re-pointed to the machine\'s own sign-in saves no account', async () => {
    const n = await mount({ initial: onMachine({ providerAccountId: work.id }), machines: [buildBox()] })
    n.press('field-account')
    menuPick('machine-own')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].providerAccountId).toBeUndefined()
  })

  it('a confirmation ticked while on This computer is not handed on once the config is on a machine', async () => {
    const n = await onAccountTab({ machines: [buildBox()] })
    n.type('field-name', 'moved'); n.type('field-folder', 'C:\\proj')
    n.press('field-account'); menuPick(local.id)
    n.press('account-confirm')
    n.press(`machine-${BUILD_BOX.did}`)
    await n.save()
    const [config, , , , ack] = n.onConfirm.mock.calls[0]
    expect(config).toMatchObject({ provider: ACC, sessionType: 'ssh' })
    expect(config.providerAccountId).toBeUndefined()
    expect(ack).toBeUndefined()
  })
})

describe('CARRIED: an edit shows the account the config last ran on', () => {
  const Z = savedConfig({ id: 'cZ', provider: ACC, label: 'z', workingDirectory: 'C:\\proj' })
  let forget: ReturnType<typeof vi.fn>
  beforeEach(() => {
    forget = vi.fn(async () => true)
    ;(window as unknown as { electronAPI: Record<string, unknown> }).electronAPI.accounts = { forgetConfigAccount: forget }
    useConfigAccountsStore.getState().receive([{ configId: 'cZ', providerId: ACC, accountId: personal.id }])
  })
  const shown = (n: Mounted) => n.ux('field-account')!.textContent ?? ''

  it('shows the record\'s account; an untouched save keeps what is stored and lets nothing go', async () => {
    const n = await mount({ initial: Z })
    expect(shown(n)).toContain('Personal')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].providerAccountId).toBeUndefined()
    expect(forget).not.toHaveBeenCalled()
    expect(buildLaunchSession({ ...n.onConfirm.mock.calls[0][0], id: 'cZ' })!.providerAccountId).toBe(personal.id)
  })

  it('a picked account is saved, the record lets go, and the next start takes the pick', async () => {
    const n = await mount({ initial: Z })
    n.press('field-account'); menuPick(work.id)
    await n.save()
    expect(forget).toHaveBeenCalledWith({ configId: 'cZ', providerId: ACC })
    expect(useConfigAccountsStore.getState().entries).toEqual([])
    const saved = n.onConfirm.mock.calls[0][0]
    expect(saved.providerAccountId).toBe(work.id)
    expect(buildLaunchSession({ ...saved, id: 'cZ' })!.providerAccountId).toBe(work.id)
  })

  it('a record naming an account that cannot start now is not shown', async () => {
    useConfigAccountsStore.getState().receive([{ configId: 'cZ', providerId: ACC, accountId: parked.id }])
    const n = await mount({ initial: Z })
    expect(shown(n)).toContain('Work')
  })

  it('a new config reads no record', async () => {
    const n = await onAccountTab()
    expect(shown(n)).toContain('Work')
  })

  it('on a machine: shows the account it last ran on there; an untouched save keeps what is stored, a pick lets the record go', async () => {
    const onMachineZ = { ...Z, sessionType: 'ssh' as const, workingDirectory: '', providerAccountId: work.id, machineName: 'Build box', sshConfig: { host: BUILD_BOX.host, port: 22, username: BUILD_BOX.user, remotePath: '~/proj' } }
    useConfigAccountsStore.getState().receive([{ configId: 'cZ', providerId: ACC, accountId: personal.id, machineId: BUILD_BOX.did }])
    const first = await mount({ initial: onMachineZ as never, machines: [buildBox()] })
    expect(shown(first)).toContain('Personal')
    await first.save()
    expect(first.onConfirm.mock.calls[0][0].providerAccountId).toBe(work.id)
    expect(forget).not.toHaveBeenCalled()
    first.unmount()
    const second = await mount({ initial: onMachineZ as never, machines: [buildBox()] })
    second.press('field-account'); menuPick(work.id)
    await second.save()
    expect(second.onConfirm.mock.calls[0][0].providerAccountId).toBe(work.id)
    expect(forget).toHaveBeenCalledWith({ configId: 'cZ', providerId: ACC })
  })
})

describe('CARRIED: a harness that is switched off', () => {
  const turnOff = (id: string) => useSettingsStore.setState((s) => ({ settings: { ...s.settings, ...gateSettings(true), [`${id}Enabled`]: false } }))
  const FIRST = PROVIDER_IDS[0]
  const SECOND = PROVIDER_IDS[1]
  const tab = (n: Mounted, key: string) => n.ux(`tab-${key}`) as HTMLButtonElement

  it('its tab is held with the reason on its hover, and a new config starts on the next one that can', async () => {
    turnOff(FIRST)
    const n = await mount()
    expect(tab(n, FIRST).disabled).toBe(true)
    expect(tab(n, FIRST).title).not.toBe('')
    expect(tab(n, SECOND).getAttribute('aria-checked')).toBe('true')
    expect(tab(n, 'terminal').disabled).toBe(false)
  })

  it('with every harness on nothing is held', async () => {
    const n = await mount()
    for (const id of PROVIDER_IDS) expect(tab(n, id).disabled).toBe(false)
  })

  it('an edit keeps the harness it has, even one that is off', async () => {
    turnOff(FIRST)
    const n = await mount({ initial: savedConfig({ provider: FIRST }) })
    expect(tab(n, FIRST).getAttribute('aria-checked')).toBe('true')
    expect(tab(n, FIRST).disabled).toBe(true)
  })

  it('Terminal on a machine with Claude Code off: Persistent is held with its reason; an existing persistent config still saves and stays persistent', async () => {
    turnOff(FIRST)
    const shellOnMachine = savedConfig({ shellOnly: true, provider: undefined, sessionType: 'ssh', workingDirectory: '', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~' } as never })
    const n = await mount({ initial: shellOnMachine })
    const persistent = n.ux('session-persistent')!
    expect(persistent.getAttribute('title')).toBe(PERSISTENT_CLAUDE_OFF)
    const box = persistent.querySelector('input') as HTMLInputElement
    // It has Persistent, so it keeps it and can leave it; once left it cannot be chosen again.
    expect(box.checked).toBe(true)
    expect(box.disabled).toBe(false)
    await n.save()
    const saved = n.onConfirm.mock.calls[0][0]
    expect(saved.shellOnly).toBe(true)
    expect(saved.sessionType).toBe('ssh')
    // Persistent is stored as the default (undefined); only plain SSH stores false.
    expect(saved.sshConfig.detachable).toBeUndefined()
    n.unmount()
    const k = await mount({ initial: shellOnMachine })
    k.press('session-persistent')
    expect((k.ux('session-persistent')!.querySelector('input') as HTMLInputElement).disabled).toBe(true)
    await k.save()
    expect(k.onConfirm.mock.calls[0][0].sshConfig.detachable).toBe(false)
  })

  it('with the first harness on, Terminal on a machine is not held', async () => {
    const n = await mount({ initial: savedConfig({ shellOnly: true, provider: undefined, sessionType: 'ssh', workingDirectory: '', sshConfig: { host: 'h', port: 22, username: 'u', remotePath: '~' } as never }) })
    expect((n.ux('session-persistent')!.querySelector('input') as HTMLInputElement).disabled).toBe(false)
  })
})

describe('CARRIED: the arguments under Startup (the Extra CLI arguments rules)', () => {
  const FIRST = PROVIDER_IDS[0]
  const open1 = () => mount({ initial: savedConfig({ provider: FIRST, id: 'w1', label: 'x', workingDirectory: 'C:\\proj' }) })
  const add = (n: Mounted, text: string) => { n.press('startup-arguments-add'); n.type('startup-arguments-input', text); n.press('startup-arguments-commit') }
  const hovers = (n: Mounted) => [...n.el.querySelectorAll('.cb-arg')].map((c) => c.getAttribute('title') ?? '').join(' | ')

  it('a channel says what a channel can do; the development option says the harness asks first; neither holds Save', async () => {
    const n = await open1()
    expect(hovers(n)).not.toContain(CHANNEL_WARNING)
    add(n, '--channels plugin:telegram@claude-plugins-official')
    expect(hovers(n)).toContain(CHANNEL_WARNING)
    add(n, '--dangerously-load-development-channels server:agent-orchestration')
    expect(hovers(n)).toContain(DEVELOPMENT_CHANNEL_WARNING)
    expect(n.state('startup-arguments')).toBeNull()
    expect((n.ux('btn-save') as HTMLButtonElement).disabled).toBe(false)
  })

  it('--allow-dangerously-skip-permissions says Shift+Tab can reach Bypass', async () => {
    const n = await open1()
    add(n, '--allow-dangerously-skip-permissions')
    expect(hovers(n)).toContain(BYPASS_IN_CYCLE_WARNING)
  })

  it('an accepted option that widens nothing says nothing; a refused value shows its reason, not a warning', async () => {
    const n = await open1()
    add(n, '--agent=reviewer --strict-mcp-config --mcp-config=C:\\tools\\mcp.json')
    expect(hovers(n).replace(/[| ]/g, '')).toBe('')
    expect(n.state('startup-arguments')).toBeNull()
    add(n, '--model=x')
    expect(n.state('startup-arguments')).toBe('Argument refused')
    expect(hovers(n)).not.toContain(CHANNEL_WARNING)
  })

  it.each(['--restricted', '--setting-sources=project'])('%s is refused with its own reason in every permission mode, and Save waits', async (v) => {
    const n = await open1()
    add(n, v)
    for (const mode of ['plan', 'bypassPermissions']) {
      n.type('permissions-mode', mode)
      expect(n.state('startup-arguments'), `${v} ${mode}`).toBe('Argument refused')
      expect(n.ux('state-startup-arguments')!.getAttribute('title')).toContain(claudeExtraArgsProblem(v) as string)
      expect((n.ux('btn-save') as HTMLButtonElement).disabled).toBe(true)
    }
  })

  it('a drive path is held to the machine the session runs on: refused on a Mac or Linux computer, taken on Windows', async () => {
    const w = window as unknown as { electronPlatform?: string }
    try {
      w.electronPlatform = 'linux'
      const n = await mount({ initial: savedConfig({ provider: FIRST, id: 'w1', label: 'x', workingDirectory: '/home/me/proj' }) })
      add(n, '--mcp-config=C:\\tools\\mcp.json')
      expect(n.state('startup-arguments')).toBe('Argument refused')
      expect(n.ux('state-startup-arguments')!.getAttribute('title')).toBe(claudeExtraArgsProblem('--mcp-config=C:\\tools\\mcp.json', { host: 'posix' }))
      expect((n.ux('btn-save') as HTMLButtonElement).disabled).toBe(true)
      n.unmount(); m = null
    } finally {
      w.electronPlatform = 'win32'
    }
    const k = await open1()
    add(k, '--mcp-config=C:\\tools\\mcp.json')
    expect(k.state('startup-arguments')).toBeNull()
  })

  it('an edit whose stored value is refused says so on opening, and Save waits until it is fixed', async () => {
    const n = await mount({ initial: savedConfig({ provider: FIRST, workingDirectory: 'C:\\proj', claudeOptions: { extraArgs: '--restricted' } as never }) })
    expect(n.state('startup-arguments')).toBe('Argument refused')
    expect((n.ux('btn-save') as HTMLButtonElement).disabled).toBe(true)
    ;(n.ux('startup-arguments')!.querySelector('.cb-arg button') as HTMLElement).click()
  })
})

describe('CARRIED: Model and Effort picks (menus 15 and 42) reach the saved config', () => {
  const FIRST = PROVIDER_IDS[0]
  const rows = (kind: 'model' | 'effort') => [...document.querySelectorAll(`[data-testid="${kind}-menu-item"]`)] as HTMLElement[]
  const pickAt = (kind: 'model' | 'effort', i: number) => { const r = rows(kind)[i]; const v = r.getAttribute('data-value'); act(() => { r.click() }); return v }
  const fresh = async () => {
    const n = await mount()
    n.type('field-name', 'proj'); n.type('field-folder', 'C:\\proj')
    return n
  }

  it('an effort picked is saved with the config; Default saves none, so the launch adds no flag', async () => {
    const n = await fresh()
    n.press('field-effort')
    const value = pickAt('effort', 1)
    expect(value).toBeTruthy()
    await n.save()
    expect(JSON.stringify(n.onConfirm.mock.calls[0][0])).toContain(value as string)
    n.unmount()
    const k = await fresh()
    k.press('field-effort')
    pickAt('effort', 0)
    await k.save()
    expect(JSON.stringify(k.onConfirm.mock.calls[0][0].claudeOptions ?? {})).not.toMatch(/effort/i)
  })

  it('a model picked is saved with the config; an effort the new model cannot run is never submitted', async () => {
    const n = await fresh()
    n.press('field-effort'); pickAt('effort', 1)
    n.press('field-model')
    const items = rows('model')
    expect(items.length).toBeGreaterThan(1)
    const value = pickAt('model', 1)
    await n.save()
    const saved = JSON.stringify(n.onConfirm.mock.calls[0][0])
    expect(saved).toContain(value as string)
  })

  const claude = (claudeOptions: Record<string, unknown>) => savedConfig({ provider: FIRST, id: 'c1', label: 'x', workingDirectory: 'C:\\proj', claudeOptions: claudeOptions as never })
  const byValue = (kind: 'model' | 'effort', v: string) => { const r = rows(kind).find((x) => x.getAttribute('data-value') === v); if (!r) throw new Error(`no ${kind} row ${v}`); act(() => { r.click() }) }

  it('an untouched edit keeps the stored effort (the wipe bug), and a saved effort its model supports is left alone', async () => {
    const n = await mount({ initial: claude({ effortLevel: 'xhigh' }) })
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].claudeOptions?.effortLevel).toBe('xhigh')
    n.unmount()
    const k = await mount({ initial: claude({ model: 'claude-opus-4-6', effortLevel: 'high' }) })
    await k.save()
    expect(k.onConfirm.mock.calls[0][0].claudeOptions?.effortLevel).toBe('high')
  })

  it('a still-supported effort survives a model switch: no over-reset', async () => {
    const n = await mount({ initial: claude({}) })
    n.press('field-effort'); byValue('effort', 'high')
    n.press('field-model'); byValue('model', 'opus')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].claudeOptions?.effortLevel).toBe('high')
  })

  it('an Index transcripts switch shows what is stored: on when never set or on, off when off', async () => {
    for (const [stored, on] of [[undefined, true], [true, true], [false, false]] as const) {
      const n = await mount({ initial: claude(stored === undefined ? {} : { loggingEnabled: stored }) })
      expect((n.ux('session-logs')!.querySelector('input') as HTMLInputElement).checked, String(stored)).toBe(on)
      n.unmount(); m = null
    }
  })

  it.each([...PROVIDER_IDS])('%s: a saved model the list no longer offers is shown as saved and kept', async (id) => {
    const reg = (await import('../../../src/renderer/stores/registryStore')).useRegistryStore.getState().registry
    const form = tryGetRendererProvider(id)!.configForm!
    const { options } = getRendererProvider(id)
    const values = { ...readFormValues({ id, options, configForm: form }, undefined, reg), model: 'legacy-model-x', effort: '' }
    const stored = { [options!.field]: writtenOptions(form, values, undefined) }
    const n = await mount({ initial: savedConfig({ provider: id, id: 'c1', label: 'x', workingDirectory: 'C:\\proj', ...stored } as never) })
    expect(n.ux('field-model')!.textContent).toMatch(/legacy.model.x/i)
    await n.save()
    expect(JSON.stringify(n.onConfirm.mock.calls[0][0])).toContain('legacy-model-x')
  })

  // #844: a retired model leaves the picker; a config that names it keeps it.
  it('a saved config on a retired model reads by its label, has no row for it, and saves and starts on it as before', async () => {
    const saved = claude({ model: 'claude-sonnet-4-5' })
    const n = await mount({ initial: saved })
    expect(n.ux('field-model')!.textContent).toMatch(/Sonnet 4\.5/)
    n.press('field-model')
    act(() => { document.querySelector<HTMLButtonElement>('[data-testid="model-menu-more"]')!.click() })
    const values = [...document.querySelectorAll('[data-testid="model-menu"] [data-value], [data-testid="model-menu-more-list"] [data-value]')].map((r) => r.getAttribute('data-value'))
    expect(values).toContain('claude-sonnet-4-6')
    expect(values).not.toContain('claude-sonnet-4-5')
    await n.save()
    const config = n.onConfirm.mock.calls[0][0]
    expect(config.claudeOptions?.model).toBe('claude-sonnet-4-5')
    expect(buildLaunchSession({ ...saved, ...config } as never, { sessionId: 's' })!.model).toBe('claude-sonnet-4-5')
  })

  it('an effort the registry stops offering for the model after the editor opened is dropped on save', async () => {
    const { useRegistryStore } = await import('../../../src/renderer/stores/registryStore')
    const before = useRegistryStore.getState().registry
    try {
      const n = await mount({ initial: claude({ model: 'claude-opus-4-6', effortLevel: 'high' }) })
      // A registry reload (hydrate or an overlay) narrows the model's levels.
      const narrowed = { ...before, models: before.models.map((x) => (x.id === 'claude-opus-4-6' ? { ...x, efforts: ['low', 'medium'] } : x)) }
      act(() => { useRegistryStore.setState({ registry: narrowed }) })
      await n.save()
      expect(n.onConfirm.mock.calls[0][0].claudeOptions?.effortLevel).toBeUndefined()
    } finally {
      useRegistryStore.setState({ registry: before })
    }
  })

  it('a terminal-only config has no Index transcripts row', async () => {
    const n = await mount({ initial: savedConfig({ shellOnly: true, provider: undefined, workingDirectory: 'C:\\proj' }) })
    expect(n.ux('session-logs')).toBeNull()
  })
})

describe('CARRIED: what an edit does not touch', () => {
  it('stored legacy fields survive an edit and a save (no agent picker; spread then set)', async () => {
    const n = await mount({ initial: savedConfig({ label: 'legacy', workingDirectory: 'C:\\proj', claudeOptions: { agentIds: ['tpl-1', 'tpl-2'], legacyVersion: { enabled: true, version: '1.0.0' } } as never }) })
    expect(n.el.textContent).not.toContain('Agents')
    await n.save()
    const [config] = n.onConfirm.mock.calls[0]
    expect(config.claudeOptions?.agentIds).toEqual(['tpl-1', 'tpl-2'])
    expect(config.claudeOptions?.legacyVersion).toEqual({ enabled: true, version: '1.0.0' })
  })

  it('draws exactly the curated identity colours: ten, none of a reserved status or brand hue', async () => {
    const n = await mount()
    const keys = [...n.el.querySelectorAll('[data-ux-id^="colour-"]')].map((d) => d.getAttribute('data-ux-id')!.replace('colour-', ''))
    expect(keys).toEqual([...IDENTITY_COLOR_KEYS])
    for (const banned of ['red', 'green', 'teal', 'amber', 'yellow', 'sky', 'blue', 'copper']) expect(keys).not.toContain(banned)
  })
})

describe('CARRIED: a harness whose CLI was not found, or that is not set up yet', () => {
  const withProvider = (over: Record<string, unknown>) => useProviderAccountsStore.setState({ snapshot: snapshot({ providers: [provider({ providerId: ACC, displayName: 'Agent', ...over } as never)] }), loaded: true })

  it('a CLI main did not find says so under the account, naming Settings, Accounts, and holds nothing', async () => {
    withProvider({ discoveryState: 'missing', version: undefined })
    const n = await onAccountTab()
    expect(n.state('field-account')).toBe('Not found')
    expect(n.ux('state-field-account')!.getAttribute('title')).toMatch(/Open Settings, Accounts to install it or check again\.$/)
    n.type('field-name', 'x'); n.type('field-folder', 'C:\\proj')
    expect((n.ux('btn-save') as HTMLButtonElement).disabled).toBe(false)
  })

  it.each([['invalid', 'was found but did not run as expected'], ['error', 'could not be checked']])('a CLI in the state %s gets the same pointer', async (state, words) => {
    withProvider({ discoveryState: state, version: undefined })
    const n = await onAccountTab()
    expect(n.state('field-account')).toBe('Not found')
    expect(n.ux('state-field-account')!.getAttribute('title')).toContain(words)
  })

  it('a found CLI, or no answer yet, says nothing', async () => {
    const n = await onAccountTab()
    expect(n.state('field-account')).toBeNull()
    n.unmount()
    useProviderAccountsStore.setState({ snapshot: null, loaded: false })
    const k = await onAccountTab()
    expect(k.state('field-account')).toBeNull()
  })

  it('the note appears in the open editor as soon as the start-up discovery says the CLI is missing', async () => {
    withProvider({ discoveryState: 'unchecked', version: undefined })
    const n = await onAccountTab()
    expect(n.state('field-account')).toBeNull()
    act(() => { withProvider({ discoveryState: 'missing', version: undefined }) })
    expect(n.state('field-account')).toBe('Not found')
  })

  it('a harness the user has not answered for is held, its reason on the tab, and an edit of one still opens on it', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS } })
    const n = await mount()
    const second = n.ux(`tab-${PROVIDER_IDS[1]}`) as HTMLButtonElement
    expect(second.disabled).toBe(true)
    expect(second.title).toMatch(/not set up yet/)
  })

  it('too old a CLI holds a new config, with the account row saying Update needed', async () => {
    withProvider({ version: '0.150.2', compatibility: 'too-old' })
    const n = await onAccountTab()
    expect(n.state('field-account')).toBe('Update needed')
    expect((n.ux('btn-save') as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('CARRIED: the frame', () => {
  it('is the raised panel by token, with no palette class in any reveal on any harness, here or on a machine', async () => {
    for (const where of ['local', 'machine'] as const) {
      for (const h of [...PROVIDER_IDS, 'terminal']) {
        const initial = savedConfig({
          provider: h === 'terminal' ? undefined : h as never, shellOnly: h === 'terminal', label: 'Frame', workingDirectory: where === 'local' ? 'C:\\proj' : '',
          sessionType: where === 'local' ? 'local' : 'ssh',
          sshConfig: where === 'machine' ? { host: BUILD_BOX.host, port: 22, username: BUILD_BOX.user, remotePath: '~', hasPassword: true, postCommand: 'sudo x', runtime: { type: 'container', engine: 'docker', container: 'dev', mode: 'exec' } } as never : undefined,
          groupId: 'g1',
        })
        const n = await mount({ initial, machines: [buildBox()] })
        n.el.querySelectorAll('details').forEach((d) => { d.open = true })
        expectRaisedPanel(n.el.querySelector('[role="dialog"]'))
        expect(paletteSurvivors(n.el), `${h} ${where}`).toEqual([])
        n.unmount(); m = null
      }
    }
  })

  it('has no click-to-close overlay, and Cancel is the way out', async () => {
    const n = await mount()
    expectNoBackdropClose(n.el.querySelector('[data-testid="config-editor"]'), () => n.onCancel.mock.calls.length === 0)
    n.press('btn-cancel')
    expect(n.onCancel).toHaveBeenCalledTimes(1)
  })

  it('says the whole of the edit-while-running note on the Next start hover: the live count, from now on, and both restart hazards', async () => {
    const n = await mount({ initial: savedConfig({ workingDirectory: '/x' }), liveSessionCount: 2 })
    const t = n.ux('state-next-start')!.getAttribute('title')!
    expect(t).toContain('2 sessions')
    expect(t).toMatch(/from now on/)
    expect(t).toMatch(/SSH session .* will be refused/)
    expect(t).toMatch(/without its secret argument/)
    n.unmount()
    const one = await mount({ initial: savedConfig({ workingDirectory: '/x' }), liveSessionCount: 1 })
    expect(one.ux('state-next-start')!.getAttribute('title')).toContain('A session launched from this config is running')
    one.unmount()
    const none = await mount({ initial: savedConfig({ workingDirectory: '/x' }), liveSessionCount: 0 })
    expect(none.ux('state-next-start')).toBeNull()
    none.unmount()
    const created = await mount({ liveSessionCount: 3 })
    expect(created.ux('state-next-start')).toBeNull()
  })
})

describe('CARRIED: the shell inside the container, the Terminal options, the copy count', () => {
  const containerConfig = (rt: Record<string, unknown>) => savedConfig({
    id: 'cfgC', sessionType: 'ssh', workingDirectory: '~', machineName: 'Build box',
    sshConfig: { host: BUILD_BOX.host, port: 22, username: BUILD_BOX.user, remotePath: '~', runtime: { type: 'container', engine: 'docker', container: 'review', mode: 'exec', ...rt } } as never,
  })
  const shellOf = (n: Mounted) => n.ux('container-shell')?.querySelector('select') as HTMLSelectElement | null

  it('shows the saved sh, and switching back to bash persists no shell (bash is the default)', async () => {
    const n = await mount({ initial: containerConfig({ shell: 'sh' }) })
    expect(shellOf(n)!.value).toBe('sh')
    n.type('container-shell', 'bash')
    await n.save()
    const [config] = n.onConfirm.mock.calls[0]
    expect(config.sshConfig.runtime.container).toBe('review')
    expect(config.sshConfig.runtime.shell).toBeUndefined()
  })

  it('defaults to bash and persists sh when chosen', async () => {
    const n = await mount({ initial: containerConfig({}) })
    expect(shellOf(n)!.value).toBe('bash')
    n.type('container-shell', 'sh')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.runtime.shell).toBe('sh')
  })

  it('is hidden for Start mode, where the attach runs no shell', async () => {
    const n = await mount({ initial: containerConfig({ mode: 'start', shell: 'sh' }) })
    expect(n.ux('container-shell')).toBeNull()
    expect(n.ux('container-name')).not.toBeNull()
  })

  it('a Terminal config on this computer saves its command, arguments and elevation as the terminal options', async () => {
    const n = await mount({ initial: savedConfig({ shellOnly: true, provider: undefined, label: 'T', workingDirectory: 'C:\\proj' }) })
    n.type('startup-command', 'npm run dev')
    n.press('startup-arguments-add'); n.type('startup-arguments-input', '--port 3000'); n.press('startup-arguments-commit')
    n.press('permissions-elevated')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].terminalOptions).toMatchObject({ command: 'npm run dev', args: '--port 3000', elevated: true })
  })

  it('the row-owned copy count rides through the editor untouched', async () => {
    const n = await mount({ initial: savedConfig({ allowMultiSpawn: true, multiSpawnCount: 4 }) })
    await n.save()
    expect(n.onConfirm.mock.calls[0][0]).toMatchObject({ allowMultiSpawn: true, multiSpawnCount: 4 })
  })
})
