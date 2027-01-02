// @vitest-environment jsdom
/**
 * The flows tests/e2e/config-editor.spec.ts drives in the real app (2.1.3-beta.39,
 * lane CFG39 review round), at unit level, so a change to the editor's rows is
 * seen here before a dispatched Snap job spends forty minutes on it. The spec's
 * steps, with the test ids it uses: a new Terminal config with a command, an
 * argument carrying {secret} and a secret argument; a config made by picking a
 * machine, with Persistent, After connecting and Index transcripts on it.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mountEditor, stubBridge, resetStores, buildBox, BUILD_BOX, type Mounted } from '../../helpers/config-editor'
import { composeRendererProviders } from '../../../src/renderer/providers'

composeRendererProviders()
let m: Mounted | null = null
const mount = async (p: Parameters<typeof mountEditor>[0] = {}) => (m = await mountEditor(p))

beforeEach(() => { stubBridge(); resetStores() })
afterEach(() => { m?.unmount(); m = null })

describe('SPEC FLOW: a Terminal config on This computer with a secret argument', () => {
  it('takes the command, the argument with {secret}, the secret, and saves the flag with the value handed over', async () => {
    const n = await mount()
    n.press('tab-terminal')
    n.type('config-editor-folder', 'C:\\work\\probe')
    n.type('config-editor-name', 'E2E Terminal')
    n.type('terminal-command', 'node')
    n.press('startup-arguments-add')
    n.type('startup-arguments-input', 'C:/work/probe/probe.js --token {secret}')
    n.press('startup-arguments-commit')
    n.press('secret-arg-add')
    n.type('secret-arg-input', 'E2E-SECRET-9f3a')
    expect(n.ux('secret-arg')!.textContent).toContain('New')
    expect((n.ux('config-editor-submit') as HTMLButtonElement).disabled, 'Create is held back').toBe(false)
    await n.save()
    const [config, , , argSecret] = n.onConfirm.mock.calls[0]
    expect(argSecret).toBe('E2E-SECRET-9f3a')
    expect(config.terminalOptions.command).toBe('node')
    expect(config.terminalOptions.args).toBe('C:/work/probe/probe.js --token {secret}')
    expect(config.terminalOptions.hasSecretArg).toBe(true)
    expect(JSON.stringify(config)).not.toContain('E2E-SECRET-9f3a')
  })
})

describe('SPEC FLOW: a remote config is made by picking the machine', () => {
  it('shows Persistent, Index transcripts and After connecting, and saves the machine\'s target', async () => {
    const n = await mount({ machines: [buildBox()] })
    n.press(`machine-${BUILD_BOX.did}`)
    expect(n.ux(`machine-${BUILD_BOX.did}`)!.getAttribute('aria-checked')).toBe('true')
    expect(n.ux('machine-this')!.getAttribute('aria-checked')).toBe('false')
    expect(n.ux('session-persistent')).not.toBeNull()
    expect(n.ux('session-logs')).not.toBeNull()
    expect(n.ux('startup-after-connecting')).not.toBeNull()
    n.type('config-editor-name', 'Made on Build')
    n.type('config-editor-folder', '~/made')
    await n.save()
    const [config] = n.onConfirm.mock.calls[0]
    expect(config.sessionType).toBe('ssh')
    expect(config.sshConfig).toMatchObject({ host: BUILD_BOX.host, port: 22, username: BUILD_BOX.user, remotePath: '~/made' })
    expect(config.machineName).toBe('Build box')
  })

  it('an edit of a default config on a machine says its transcripts are indexed on its Session line, as one on this computer does', async () => {
    const n = await mount({ machines: [buildBox()] })
    n.press(`machine-${BUILD_BOX.did}`)
    expect(n.ux('group-session')!.querySelector('.ce-gs')!.textContent).toBe('transcripts indexed')
  })
})
