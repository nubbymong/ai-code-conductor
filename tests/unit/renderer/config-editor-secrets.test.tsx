// @vitest-environment jsdom
/**
 * The Secrets group (2.1.3-beta.39, lane CFG39 PR 1): the Terminal secret
 * argument (Saved, Next start, Change, Remove), the SSH password while one is
 * stored, the sudo password while a container or a prep command needs it, and
 * a muted "Machine secrets" line with a button, named for the machine, that
 * opens its secrets on the Machines page. "Save password" folds into the row.
 * Every value rule (refused characters, a {secret} written where no reference
 * form is safe) and every safety behaviour of the old dialog holds: a changed
 * host, port or user drops the stored passwords; leaving a local terminal, or
 * This computer, deletes the matching entries; sudo is kept only while it is
 * warranted. The values are handed to the caller and never put in the config.
 */
import { act } from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { OPEN_MACHINES_EVENT } from '../../../src/renderer/components/machines/useMachineFocus'
import { mountEditor, stubBridge, resetStores, savedConfig, buildBox, makeMachine, BUILD_BOX, type Mounted, type Bridge } from '../../helpers/config-editor'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { PROVIDER_IDS } from '../../../src/shared/providers'

composeRendererProviders()
let m: Mounted | null = null
let bridge: Bridge
const mount = async (p: Parameters<typeof mountEditor>[0] = {}) => (m = await mountEditor(p))
const term = (over: Record<string, unknown> = {}) => savedConfig({ shellOnly: true, terminalOptions: { command: 'deploy {secret}', ...over } } as never)
const remote = (ssh: Record<string, unknown> = {}) => savedConfig({
  sessionType: 'ssh', workingDirectory: '~', machineName: 'Build box',
  sshConfig: { host: BUILD_BOX.host, port: 22, username: BUILD_BOX.user, remotePath: '~', ...ssh },
} as never)

beforeEach(() => { bridge = stubBridge(); resetStores() })
afterEach(() => { m?.unmount(); m = null })

describe('SECRETS: the Terminal secret argument', () => {
  it('Add takes a value, says Next start, and hands it to the caller with the flag set and the value nowhere in the config', async () => {
    const n = await mount({ initial: term() })
    n.press('secret-arg-add')
    n.type('secret-arg-input', 'hunter2')
    expect(n.ux('secret-arg')!.textContent).toContain('Next start')
    await n.save()
    const [config, , , argSecret] = n.onConfirm.mock.calls[0]
    expect(argSecret).toBe('hunter2')
    expect(config.terminalOptions.hasSecretArg).toBe(true)
    expect(JSON.stringify(config)).not.toContain('hunter2')
  })

  it('a stored one says Saved, offers Change and Remove; Remove clears the flag and deletes the entry on save', async () => {
    const n = await mount({ initial: term({ hasSecretArg: true }) })
    expect(n.ux('secret-arg')!.textContent).toContain('Saved')
    expect(n.ux('secret-arg-change')).not.toBeNull()
    n.press('secret-arg-remove')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].terminalOptions.hasSecretArg).toBeUndefined()
    expect(bridge.credentialsDelete).toHaveBeenCalledWith('cfg-1_argsecret')
  })

  it('a stored one untouched is kept: no value is handed over and nothing is deleted', async () => {
    const n = await mount({ initial: term({ hasSecretArg: true }) })
    await n.save()
    expect(n.onConfirm.mock.calls[0][3]).toBeUndefined()
    expect(n.onConfirm.mock.calls[0][0].terminalOptions.hasSecretArg).toBe(true)
    expect(bridge.credentialsDelete).not.toHaveBeenCalledWith('cfg-1_argsecret')
  })

  it('refuses a value the shell cannot carry intact (a NUL: an input strips a line break before it counts), under the row, and holds Save', async () => {
    const n = await mount({ initial: term() })
    n.press('secret-arg-add')
    n.type('secret-arg-input', 'a\u0000b')
    expect(n.state('secret-arg')).toBe('Secret refused')
    await n.save()
    expect(n.onConfirm).not.toHaveBeenCalled()
  })

  it('refuses {secret} written where no reference form is safe (as the command itself)', async () => {
    const n = await mount({ initial: term({ command: '{secret}' }) })
    expect(n.state('startup-command')).toBe('Secret misplaced')
  })

  it('is a row of Terminal on this computer only: a machine has none, and leaving it deletes the stored entry', async () => {
    const n = await mount({ machines: [buildBox()], initial: term({ hasSecretArg: true }) })
    n.press(`machine-${BUILD_BOX.did}`)
    expect(n.ux('secret-arg')).toBeNull()
    await n.save()
    expect(bridge.credentialsDelete).toHaveBeenCalledWith('cfg-1_argsecret')
  })
})

describe('SECRETS: a Terminal config moved to a harness', () => {
  it('deletes the secret argument that harness config would only orphan, and saves a harness config', async () => {
    const n = await mount({ initial: term({ hasSecretArg: true }) })
    n.press(`tab-${PROVIDER_IDS[0]}`)
    await n.save()
    const [config] = n.onConfirm.mock.calls[0]
    expect(config.shellOnly).toBe(false)
    expect(bridge.credentialsDelete).toHaveBeenCalledWith('cfg-1_argsecret')
  })
})

describe('SECRETS: SSH and sudo passwords', () => {
  it('the SSH password row is there only while one is stored; Remove deletes it on save', async () => {
    const none = await mount({ machines: [buildBox()], initial: remote() })
    expect(none.ux('secret-ssh')).toBeNull()
    none.unmount()
    const n = await mount({ machines: [buildBox()], initial: remote({ hasPassword: true }) })
    expect(n.ux('secret-ssh')!.textContent).toContain('Saved')
    n.press('secret-ssh-remove')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.hasPassword).toBe(false)
    expect(bridge.credentialsDelete).toHaveBeenCalledWith('cfg-1')
  })

  it('Change takes a new password, saved on Save; Remove drops it, and nothing is stored', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote({ hasPassword: true }) })
    n.press('secret-ssh-change')
    n.type('secret-ssh-input', 'newpw')
    await n.save()
    expect(n.onConfirm.mock.calls[0][1]).toBe('newpw')
    n.unmount()
    const b = await mount({ machines: [buildBox()], initial: remote({ hasPassword: true }) })
    b.press('secret-ssh-change'); b.type('secret-ssh-input', 'newpw'); b.press('secret-ssh-remove')
    await b.save()
    expect(b.onConfirm.mock.calls[0][1]).toBeUndefined()
    expect(b.onConfirm.mock.calls[0][0].sshConfig.hasPassword).toBe(false)
  })

  it('a changed host drops the stored passwords: a password belongs to the machine it was given for', async () => {
    const n = await mount({ machines: [buildBox(), makeMachine({ did: 'dev-lab', target: 'ops@lab:2200', label: 'Lab' })], initial: remote({ hasPassword: true, hasSudoPassword: true, postCommand: 'sudo -v' }) })
    n.press('machine-dev-lab')
    await n.save()
    const ssh = n.onConfirm.mock.calls[0][0].sshConfig
    expect(ssh.hasPassword).toBe(false)
    expect(ssh.hasSudoPassword).toBe(false)
    expect(bridge.credentialsDelete).toHaveBeenCalledWith('cfg-1')
    expect(bridge.credentialsDelete).toHaveBeenCalledWith('cfg-1_sudo')
  })

  it('the sudo password row is there while a container needs sudo or a prep command exists, and nowhere else', async () => {
    const none = await mount({ machines: [buildBox()], initial: remote() })
    expect(none.ux('secret-sudo')).toBeNull()
    none.unmount()
    const prep = await mount({ machines: [buildBox()], initial: remote({ postCommand: 'sudo -v' }) })
    expect(prep.ux('secret-sudo')).not.toBeNull()
    prep.unmount()
    const box = await mount({ machines: [buildBox()], initial: remote({ runtime: { type: 'container', engine: 'docker', container: 'dev', mode: 'exec', sudo: true } }) })
    expect(box.ux('secret-sudo')).not.toBeNull()
  })

  it('a sudo password is handed over, flagged, while warranted; clearing the command strands none', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote({ postCommand: 'sudo -v' }) })
    n.press('secret-sudo-add'); n.type('secret-sudo-input', 'rootpw')
    await n.save()
    expect(n.onConfirm.mock.calls[0][2]).toBe('rootpw')
    expect(n.onConfirm.mock.calls[0][0].sshConfig.hasSudoPassword).toBe(true)
    n.unmount()
    const b = await mount({ machines: [buildBox()], initial: remote({ postCommand: 'sudo -v', hasSudoPassword: true }) })
    b.type('startup-after-connecting', '')
    await b.save()
    expect(b.onConfirm.mock.calls[0][0].sshConfig.hasSudoPassword).toBe(false)
    expect(bridge.credentialsDelete).toHaveBeenCalledWith('cfg-1_sudo')
  })

  it('switching to This computer deletes the SSH and sudo entries', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote({ hasPassword: true, hasSudoPassword: true, postCommand: 'sudo -v' }) })
    n.press('machine-this'); n.type('field-folder', 'C:\\work\\maps')
    await n.save()
    expect(bridge.credentialsDelete).toHaveBeenCalledWith('cfg-1')
    expect(bridge.credentialsDelete).toHaveBeenCalledWith('cfg-1_sudo')
  })
})

describe('SECRETS: the sudo password row says what Save does with it (CFG39B)', () => {
  const line = (n: Mounted) => n.ux('group-secrets')!.querySelector('.ce-gs')!.textContent
  const entryBox = () => buildBox({ containers: [{ name: 'dev', engine: 'docker', sudo: false, mode: 'join', shell: 'bash' } as never] })

  it('a saved password that nothing needs now says Not needed, in no tone, with Save removes the saved password on its hover; Save does remove it', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote({ postCommand: 'sudo -v', hasSudoPassword: true }) })
    expect(n.ux('secret-sudo-state')!.textContent).toBe('Saved')
    expect(line(n)).toContain('Sudo password')
    n.type('startup-after-connecting', '')
    const state = n.ux('secret-sudo-state')!
    expect(state.textContent).toBe('Not needed')
    expect(state.hasAttribute('data-tone')).toBe(false)
    expect(state.title).toBe('Save removes the saved password')
    // The Secrets line names what Save keeps, as the row does.
    expect(line(n)).not.toContain('Sudo password')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.hasSudoPassword).toBe(false)
    expect(bridge.credentialsDelete).toHaveBeenCalledWith('cfg-1_sudo')
  })

  it('a config that opens with a saved password and nothing that needs it says Not needed at once, and Saved again once something does', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote({ hasSudoPassword: true }) })
    expect(n.ux('secret-sudo-state')!.textContent).toBe('Not needed')
    n.type('startup-after-connecting', 'sudo -v')
    expect(n.ux('secret-sudo-state')!.textContent).toBe('Saved')
    expect(n.ux('secret-sudo-state')!.hasAttribute('title')).toBe(false)
    expect(line(n)).toContain('Sudo password')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.hasSudoPassword).toBe(true)
  })

  it('says Saved while a container that needs sudo keeps it, and Not needed once Needs sudo is switched off', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote({ hasSudoPassword: true, runtime: { type: 'container', engine: 'docker', container: 'dev', mode: 'exec', sudo: true } }) })
    expect(n.ux('secret-sudo-state')!.textContent).toBe('Saved')
    n.press('container-sudo')
    expect(n.ux('secret-sudo-state')!.textContent).toBe('Not needed')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.hasSudoPassword).toBe(false)
  })

  it('says Saved where the config\'s own runtime needs sudo though the machine\'s entry says none: Save keeps the password then, and the row says what Save does', async () => {
    const n = await mount({ machines: [entryBox()], initial: remote({ hasSudoPassword: true, runtime: { type: 'container', engine: 'docker', container: 'dev', mode: 'exec', sudo: true } }) })
    expect(n.ux('secret-sudo-state')!.textContent).toBe('Saved')
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.hasSudoPassword).toBe(true)
    expect(bridge.credentialsDelete).not.toHaveBeenCalledWith('cfg-1_sudo')
  })

  it('a password typed for a row that is Not needed is not offered: Remove drops the row, and nothing typed is saved', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote({ hasSudoPassword: true }) })
    expect(n.ux('secret-sudo-change')).toBeNull()
    n.press('secret-sudo-remove')
    expect(n.ux('secret-sudo')).toBeNull()
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].sshConfig.hasSudoPassword).toBe(false)
  })
})

describe('SECRETS: the password input takes focus from Add or Change only, and the buttons are named by their row (CFG39B review round)', () => {
  const focused = () => document.activeElement
  const input = (n: Mounted, id: string) => n.ux(id)!.querySelector('input') as HTMLInputElement
  const focus = (el: HTMLElement) => act(() => { el.focus() })
  const afterInput = (n: Mounted) => input(n, 'startup-after-connecting')

  it('Add and Change put the cursor in the password input they open', async () => {
    const fresh = await mount({ machines: [buildBox()], initial: remote({ postCommand: 'sudo -v' }) })
    fresh.press('secret-sudo-add')
    expect(focused()).toBe(fresh.ux('secret-sudo-input'))
    m?.unmount()
    const kept = await mount({ machines: [buildBox()], initial: remote({ postCommand: 'sudo -v', hasSudoPassword: true }) })
    kept.press('secret-sudo-change')
    expect(focused()).toBe(kept.ux('secret-sudo-input'))
  })

  it('a saved password with Change pressed: clearing and typing After connecting keeps the cursor in that command through Not needed and back', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote({ postCommand: 'sudo -v', hasSudoPassword: true }) })
    n.press('secret-sudo-change')
    expect(n.ux('secret-sudo-input')).not.toBeNull()
    focus(afterInput(n))
    n.type('startup-after-connecting', '')
    expect(n.ux('secret-sudo-state')!.textContent).toBe('Not needed')
    expect(n.ux('secret-sudo-input')).toBeNull()
    n.type('startup-after-connecting', 's')
    expect(n.ux('secret-sudo-state')!.textContent).toBe('Saved')
    expect(n.ux('secret-sudo-input')).not.toBeNull()
    expect(focused()).toBe(afterInput(n))
  })

  it('a saved password with Change pressed: switching Needs sudo off and on keeps the cursor on the switch', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote({ hasSudoPassword: true, runtime: { type: 'container', engine: 'docker', container: 'dev', mode: 'exec', sudo: true } }) })
    n.press('secret-sudo-change')
    const sw = input(n, 'container-sudo')
    focus(sw)
    n.press('container-sudo')
    expect(n.ux('secret-sudo-state')!.textContent).toBe('Not needed')
    n.press('container-sudo')
    expect(n.ux('secret-sudo-state')!.textContent).toBe('Saved')
    expect(n.ux('secret-sudo-input')).not.toBeNull()
    expect(focused()).toBe(sw)
  })

  it('a typed password with none saved: the row coming back when a command needs it again does not take the cursor', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote({ postCommand: 'sudo -v' }) })
    n.press('secret-sudo-add')
    n.type('secret-sudo-input', 'hunter2')
    focus(afterInput(n))
    n.type('startup-after-connecting', '')
    expect(n.ux('secret-sudo')).toBeNull()
    n.type('startup-after-connecting', 's')
    expect((n.ux('secret-sudo-input') as HTMLInputElement).value).toBe('hunter2')
    expect(focused()).toBe(afterInput(n))
  })

  it('Change and Remove are named by their row, so the SSH password and the sudo password do not both offer a button called Remove', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote({ postCommand: 'sudo -v', hasPassword: true, hasSudoPassword: true }) })
    expect(n.ux('secret-ssh-change')!.getAttribute('aria-label')).toBe('Change SSH password')
    expect(n.ux('secret-ssh-remove')!.getAttribute('aria-label')).toBe('Remove SSH password')
    expect(n.ux('secret-sudo-change')!.getAttribute('aria-label')).toBe('Change Sudo password')
    expect(n.ux('secret-sudo-remove')!.getAttribute('aria-label')).toBe('Remove Sudo password')
    // A password Save keeps has nothing to describe.
    expect(n.ux('secret-sudo-remove')!.hasAttribute('aria-describedby')).toBe(false)
  })

  it('on a Not needed row the one control, Remove, is described by what Save does: the hover sentence is its description', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote({ hasSudoPassword: true }) })
    const remove = n.ux('secret-sudo-remove')!
    expect(remove.getAttribute('aria-label')).toBe('Remove Sudo password')
    const id = remove.getAttribute('aria-describedby')
    expect(id).toBeTruthy()
    expect(n.el.querySelector(`[id="${id}"]`)!.textContent).toBe('Save removes the saved password')
    // The state word keeps its own hover.
    expect(n.ux('secret-sudo-state')!.title).toBe('Save removes the saved password')
  })
})

describe('SECRETS: machine secrets', () => {
  it('a muted line and a button named for the machine; with nothing changed it closes the editor and opens the Machines page', async () => {
    const opened = vi.fn()
    window.addEventListener(OPEN_MACHINES_EVENT, opened)
    const n = await mount({ machines: [buildBox()], initial: remote() })
    expect(n.ux('secret-machine')).not.toBeNull()
    const open = n.ux('secret-machine-open')!
    expect(open.textContent).toBe('Build box')
    n.press('secret-machine-open')
    expect(n.onCancel).toHaveBeenCalledOnce()
    expect(opened).toHaveBeenCalledOnce()
    window.removeEventListener(OPEN_MACHINES_EVENT, opened)
  })

  it('with a change made the button is held, Save first on its hover', async () => {
    const n = await mount({ machines: [buildBox()], initial: remote() })
    n.type('field-name', 'Renamed')
    const b = n.ux('secret-machine-open') as HTMLButtonElement
    expect(b.disabled).toBe(true)
    expect(b.title).toBe('Save first')
  })
})
