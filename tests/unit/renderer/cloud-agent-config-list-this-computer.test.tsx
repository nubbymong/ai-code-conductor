// @vitest-environment jsdom
/**
 * 2.1.3-beta.42 (lane PARI42, PR 7, D60): the New cloud agent dialog's list of saved configs says it is a list of THIS COMPUTER's.
 *
 * A cloud agent runs on this computer, in a folder of this computer (src/main/cloud-agent-manager.ts), so the list offers the saved
 * configs of this computer only: a config made for a session on another machine is left out (its folder is on that machine). The
 * list said nothing of that, so a user with a config for a machine looked for it and found none. The words are a state, not a
 * sentence: "This computer only", as a heading over the list's options (the one the Tokenomics header uses for its scope is
 * "This computer"; D23).
 *
 * What this holds: the heading is on the list when it has configs, and when it has none the one choice says there is no saved config on this computer; each local config is under it and a config for a machine is not
 * offered at all; the words come from the one constant; the first, empty choice stays outside the heading so it can be picked.
 * Red before the change: the list had no heading.
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { snapshot } from './accounts-snapshot-harness'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn(), retryFailedConfigSaves: vi.fn() }))

const api = {
  cloudAgent: {
    dispatch: vi.fn(async () => ({ id: 'agent-1' })),
    retry: vi.fn(async () => ({ id: 'agent-2' })),
    cancel: vi.fn(async () => true),
    remove: vi.fn(async () => ({ ok: true, removed: true })),
    onStatusChanged: vi.fn(() => () => {}),
    onOutputChunk: vi.fn(() => () => {}),
  },
  accountProfiles: { authInfo: vi.fn(async () => []) },
  dialog: { openFolder: vi.fn(async () => null) },
}
;(globalThis as any).window.electronAPI = { ...(globalThis as any).window.electronAPI, ...api }

const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const { useCloudAgentStore, CLOUD_AGENT_CONFIGS_SCOPE, CLOUD_AGENT_NO_CONFIGS } = await import('../../../src/renderer/stores/cloudAgentStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useAccountProfilesStore } = await import('../../../src/renderer/stores/accountProfilesStore')
const { useProviderAccountsStore } = await import('../../../src/renderer/stores/providerAccountsStore')
const { useLaunchAckStore } = await import('../../../src/renderer/stores/launchAckStore')
const { default: NewAgentDialog } = await import('../../../src/renderer/components/NewAgentDialog')

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  useCloudAgentStore.setState({ agents: [], error: null, selectedAgentId: null })
  useAccountProfilesStore.setState({ profiles: [] } as any)
  useProviderAccountsStore.setState({ snapshot: snapshot(), loaded: true } as any)
  useLaunchAckStore.setState({ queue: [] })
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: true, codexEnabled: true }, isLoaded: true })
  ;(window as any).electronPlatform = 'win32'
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, claudeEnabled: undefined, codexEnabled: undefined }, isLoaded: true })
})

const withConfigs = (configs: unknown[]) => useConfigStore.setState({ configs } as any)
const open = () => { act(() => { root.render(<NewAgentDialog onClose={() => {}} />) }) }
const configSelect = () => container.querySelector('select') as HTMLSelectElement
const optionTexts = (el: ParentNode) => [...el.querySelectorAll('option')].map((o) => o.textContent)

const LOCAL_A = { id: 'cfg-a', label: 'Alpha', workingDirectory: 'C:/proj-a', sessionType: 'local', color: '', provider: 'claude' }
const LOCAL_B = { id: 'cfg-b', label: 'Beta', workingDirectory: 'C:/proj-b', sessionType: 'local', color: '', provider: 'codex' }
const ON_A_MACHINE = { id: 'cfg-m', label: 'Gamma', workingDirectory: '/srv/proj-m', sessionType: 'ssh', color: '', provider: 'claude', sshConfig: { host: 'a-machine' } }

describe('D60: the New cloud agent dialog\'s list of configs says it is this computer\'s', () => {
  it('the words are "This computer only"', () => {
    expect(CLOUD_AGENT_CONFIGS_SCOPE).toBe('This computer only')
  })

  it('each config of this computer is listed under the heading, and a config for a machine is not offered at all', () => {
    withConfigs([LOCAL_A, ON_A_MACHINE, LOCAL_B])
    open()
    const groups = [...configSelect().querySelectorAll('optgroup')]
    expect(groups.map((g) => g.getAttribute('label'))).toEqual([CLOUD_AGENT_CONFIGS_SCOPE])
    expect(optionTexts(groups[0])).toEqual(['Alpha - C:/proj-a', 'Beta - C:/proj-b'])
    expect(configSelect().textContent).not.toContain('Gamma')
  })

  it('the empty first choice stays outside the heading, and picking a config under it still sets the folder', () => {
    withConfigs([LOCAL_A])
    open()
    const first = configSelect().firstElementChild as HTMLElement
    expect(first.tagName).toBe('OPTION')
    expect((first as HTMLOptionElement).value).toBe('')
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
    act(() => { setter.call(configSelect(), 'cfg-a'); configSelect().dispatchEvent(new Event('change', { bubbles: true })) })
    expect(container.textContent).toContain('C:/proj-a')
  })

  // The user with only configs for a machine is the one this heading was written for: an empty list with no words would leave them looking for a
  // config that is not offered. With nothing under a heading, the one choice says there is none on this computer.
  it('with only configs for machines there is nothing to put a heading over: the one choice says there is no saved config on this computer', () => {
    withConfigs([ON_A_MACHINE])
    open()
    expect(configSelect().querySelectorAll('optgroup')).toHaveLength(0)
    expect(optionTexts(configSelect())).toEqual([CLOUD_AGENT_NO_CONFIGS])
    expect(CLOUD_AGENT_NO_CONFIGS).toBe('No saved config on this computer')
    expect((configSelect().firstElementChild as HTMLOptionElement).value).toBe('')
  })

  it('with no config at all the one choice says the same, and Browse is still there', () => {
    withConfigs([])
    open()
    expect(optionTexts(configSelect())).toEqual([CLOUD_AGENT_NO_CONFIGS])
    expect(container.textContent).toContain('Browse')
  })

  it('with a config of this computer the empty choice keeps its own words', () => {
    withConfigs([LOCAL_A, ON_A_MACHINE])
    open()
    expect(optionTexts(configSelect())[0]).toBe('Select a config...')
  })

  it('the dialog takes the words from the one constant and holds no second copy', () => {
    const src = readFileSync(join(__dirname, '..', '..', '..', 'src', 'renderer', 'components', 'NewAgentDialog.tsx'), 'utf8').split('\r\n').join('\n')
    expect(src).toMatch(/\bCLOUD_AGENT_CONFIGS_SCOPE\b/)
    expect(src).not.toContain('This computer only')
    expect(src).toMatch(/\bCLOUD_AGENT_NO_CONFIGS\b/)
    expect(src).not.toContain('No saved config on this computer')
  })
})
