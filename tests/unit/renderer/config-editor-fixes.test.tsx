// @vitest-environment jsdom
/**
 * Four faults the old session dialog carried, fixed with the config editor
 * (2.1.3-beta.39, lane CFG39 PR 1), each pinned by its own cases:
 *
 *  1. a config moved off a Terminal config on This computer kept the flag
 *     that says a secret argument is stored, with nothing stored under it;
 *  2. Duplicate copied the flags that say a password, a sudo password or a
 *     secret argument is stored, with nothing stored under the copy's id;
 *  3. the three callers that create or edit a config wrote each flag with the
 *     config and ignored a failed credential save (tests/unit/renderer/
 *     config-secrets.test.ts);
 *  4. Settings' Default Working Directory was saved and read by nothing: a new
 *     config's Folder starts with it.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mountEditor, stubBridge, resetStores, savedConfig, buildBox, BUILD_BOX, type Mounted, type Bridge } from '../../helpers/config-editor'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { PROVIDER_IDS } from '../../../src/shared/providers'

composeRendererProviders()
let m: Mounted | null = null
let bridge: Bridge
const mount = async (p: Parameters<typeof mountEditor>[0] = {}) => (m = await mountEditor(p))
const term = (over: Record<string, unknown> = {}) => savedConfig({ shellOnly: true, terminalOptions: { command: 'deploy {secret}', hasSecretArg: true, ...over } } as never)

beforeEach(() => { bridge = stubBridge(); resetStores() })
afterEach(() => { m?.unmount(); m = null })

describe('FIX: a config moved off a Terminal config on This computer keeps no secret flag', () => {
  it('moved to a machine: the entry is deleted and the flag goes with it', async () => {
    const n = await mount({ machines: [buildBox()], initial: term() })
    n.press(`machine-${BUILD_BOX.did}`)
    await n.save()
    const [config] = n.onConfirm.mock.calls[0]
    expect(bridge.credentialsDelete).toHaveBeenCalledWith('cfg-1_argsecret')
    expect(config.terminalOptions?.hasSecretArg).toBeUndefined()
  })

  it('moved to a harness tab: the entry is deleted and the flag goes with it', async () => {
    const n = await mount({ initial: term() })
    n.press(`tab-${PROVIDER_IDS[0]}`)
    await n.save()
    const [config] = n.onConfirm.mock.calls[0]
    expect(bridge.credentialsDelete).toHaveBeenCalledWith('cfg-1_argsecret')
    expect(config.terminalOptions?.hasSecretArg).toBeUndefined()
  })

  it('what else the Terminal config held (its command) stays as stored', async () => {
    const n = await mount({ machines: [buildBox()], initial: term({ command: 'make' }) })
    n.press(`machine-${BUILD_BOX.did}`)
    await n.save()
    expect(n.onConfirm.mock.calls[0][0].terminalOptions).toMatchObject({ command: 'make' })
  })
})
