/**
 * The config editor's test mount (2.1.3-beta.39): renders the editor on the
 * real stores with the bridge stubbed, and hands back the DOM, the callbacks
 * and small drivers (a typed value, a pressed control, a menu item picked).
 * Every config-editor-*.test.tsx reads the editor through it, so none of them
 * names a harness: a harness is a tab, reached by the order of the tabs.
 *
 * Machines are made up ("Build box" at builder@build-box); nothing here names
 * a real host, account or folder.
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { vi } from 'vitest'
import type { TerminalConfig } from '../../src/renderer/stores/configStore'
import type { RemoteMachineView } from '../../src/shared/remote-machines'
import { useHostAccountsStore } from '../../src/renderer/stores/hostAccountsStore'
import { useConfigStore } from '../../src/renderer/stores/configStore'
import { useSettingsStore } from '../../src/renderer/stores/settingsStore'
import { composeRendererProviders } from '../../src/renderer/providers'
import { PROVIDER_IDS } from '../../src/shared/providers'
import type { LaunchGateSettings } from '../../src/renderer/hooks/useLaunchConfig'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

export const BUILD_BOX = { did: 'dev-build', host: 'build-box', user: 'builder', port: 22, name: 'Build box' } as const

export function makeMachine(over: Partial<RemoteMachineView> & { did: string; target: string }): RemoteMachineView {
  return {
    kind: 'ubuntu', os: 'Ubuntu 24.04', arch: 'x86-64', reachable: true, label: over.target, name: over.target,
    checked: true, lastCheck: { at: 0, ok: true }, ...over,
  } as RemoteMachineView
}

export const buildBox = (over: Partial<RemoteMachineView> = {}): RemoteMachineView =>
  makeMachine({ did: BUILD_BOX.did, target: `${BUILD_BOX.user}@${BUILD_BOX.host}:${BUILD_BOX.port}`, label: BUILD_BOX.name, name: BUILD_BOX.name, ...over })

export interface Bridge {
  openFolder: ReturnType<typeof vi.fn>
  credentialsSave: ReturnType<typeof vi.fn>
  credentialsDelete: ReturnType<typeof vi.fn>
  saveContainer: ReturnType<typeof vi.fn>
}

/** The bridge the editor reads, as spies. */
export function stubBridge(over: { picked?: string | null } = {}): Bridge {
  const b: Bridge = {
    openFolder: vi.fn().mockResolvedValue(over.picked ?? null),
    credentialsSave: vi.fn().mockResolvedValue(true),
    credentialsDelete: vi.fn().mockResolvedValue(true),
    saveContainer: vi.fn().mockResolvedValue({ ok: true }),
  }
  ;(window as unknown as Record<string, unknown>).electronAPI = {
    debug: { isEnabled: vi.fn().mockResolvedValue(false) },
    dialog: { openFolder: b.openFolder },
    credentials: { save: b.credentialsSave, delete: b.credentialsDelete },
    // `accounts` answers a read: a store read with nothing to await leaves its in-flight guard set (the real bridge always has one).
    machines: { remote: { saveContainer: b.saveContainer, accounts: vi.fn().mockResolvedValue({ machines: [] }) } },
  }
  ;(window as unknown as Record<string, unknown>).electronPlatform = 'win32'
  return b
}

export interface Mounted {
  el: HTMLElement
  onConfirm: ReturnType<typeof vi.fn>
  onCancel: ReturnType<typeof vi.fn>
  onDuplicate: ReturnType<typeof vi.fn>
  onDelete: ReturnType<typeof vi.fn>
  /** The control with this ux id, or null. */
  ux: (id: string) => HTMLElement | null
  /** Every ux id on the editor, in order. */
  uxIds: () => string[]
  press: (id: string) => void
  /** The editor's own submit: Save. */
  save: () => Promise<void>
  /** The state words under a row (its `state-<row>` pill). */
  state: (row: string) => string | null
  type: (id: string, value: string) => void
  unmount: () => void
}

export async function mountEditor(props: { initial?: Partial<TerminalConfig>; liveSessionCount?: number; initialProvider?: string; machines?: RemoteMachineView[]; loaded?: boolean } = {}): Promise<Mounted> {
  composeRendererProviders()
  const { default: ConfigEditor } = await import('../../src/renderer/components/ConfigEditor')
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root: Root = createRoot(el)
  useHostAccountsStore.setState({ machines: props.machines ?? [], loaded: props.loaded ?? true })
  const onConfirm = vi.fn(), onCancel = vi.fn(), onDuplicate = vi.fn(), onDelete = vi.fn()
  await act(async () => {
    root.render(React.createElement(ConfigEditor as React.ComponentType<Record<string, unknown>>, {
      initial: props.initial, liveSessionCount: props.liveSessionCount, initialProvider: props.initialProvider, onConfirm, onCancel, onDuplicate, onDelete,
    }))
  })
  // A control by its ux id, else by its test id (the parts of a row that have no ux id of their own).
  const ux = (id: string) => el.querySelector<HTMLElement>(`[data-ux-id="${id}"]`) ?? el.querySelector<HTMLElement>(`[data-testid="${id}"]`)
  return {
    el, onConfirm, onCancel, onDuplicate, onDelete, ux,
    uxIds: () => [...el.querySelectorAll('[data-ux-id]')].map((n) => n.getAttribute('data-ux-id') ?? ''),
    press: (id) => {
      const n = ux(id)
      if (!n) throw new Error(`no ${id}`)
      // A row holds its control: press the control, never the row.
      const t = n.matches('button,input,[role=radio],[role=switch]') ? n : (n.querySelector('button,input,[role=radio],[role=switch]') as HTMLElement | null) ?? n
      act(() => { t.click() })
    },
    // Async: a save of a container the machine keeps no entry for goes through the entry's door first.
    save: async () => { await act(async () => { el.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) }) },
    state: (row) => ux(`state-${row}`)?.textContent ?? null,
    type: (id, value) => {
      const n = ux(id)
      const input = (n?.matches('input,textarea,select') ? n : n?.querySelector('input,textarea,select')) as HTMLInputElement | null
      if (!input) throw new Error(`no input in ${id}`)
      const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
      act(() => {
        Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value)
        input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
      })
    },
    unmount: () => { act(() => { root.unmount() }); el.remove() },
  }
}

/** A saved config: a saved Claude Code-less shape the tests extend. */
export function savedConfig(over: Partial<TerminalConfig> = {}): Partial<TerminalConfig> {
  return { id: 'cfg-1', provider: 'claude', label: 'Maps', workingDirectory: 'C:\\work\\maps', sessionType: 'local', identityColorKey: 'slate-blue' as never, ...over }
}

/** Every provider switched on, or every one off, by the setting each one's id names. */
export const gateSettings = (on: boolean): LaunchGateSettings => Object.fromEntries(PROVIDER_IDS.map((id) => [`${id}Enabled`, on]))

export function resetStores(): void {
  useConfigStore.setState({ groups: [], sections: [] } as never)
  useHostAccountsStore.setState({ machines: [], loaded: false })
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, ...gateSettings(true) } }))
}
