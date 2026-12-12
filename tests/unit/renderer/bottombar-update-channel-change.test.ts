// @vitest-environment jsdom
/**
 * aicc_planning#455: the footer Update pill must follow the update channel the
 * user picks, on the first-run Review page or in Settings. Before that bug was
 * fixed, nothing checked again until the next 30-minute timer, so after a
 * switch to beta a waiting beta showed in Settings "Check now" but not in the
 * footer. (Back then the first check ran on the stable default and onboarding
 * then saved beta for a beta build. Since aicc_planning#469 a build starts on
 * its own channel, so a pick by the user is what still changes it.)
 *
 * The REAL settings store is used (not a fixed mock), and the channel is
 * changed with the same updateSettings call the Review page and Settings make
 * for a pick: the channel plus updateChannelChosen. The mocked main process
 * answers each update check from the settings last SAVED to disk through the
 * shared rule (effectiveUpdateChannel), as github-update.ts getUpdateChannel()
 * does. A chosen channel is kept, so main answers from the saved channel, and
 * a check sent before the save would still read stable and find nothing.
 *
 * Uses React.createElement (not JSX), like the other BottomBar tests.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { effectiveUpdateChannel, type SavedUpdateChannel } from '../../../src/shared/build-identity'

const RUNNING_VERSION = '2.1.3-beta.20'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
;(globalThis as any).__APP_VERSION__ = RUNNING_VERSION
;(globalThis as any).__BUILD_TIME__ = '2026-11-29T00:00:00.000Z'

// A user on this beta build who chose stable: only a real choice keeps a
// beta build on stable (aicc_planning#469).
const CHOSE_STABLE = { updateChannel: 'stable', updateChannelChosen: true } as const

// What main has on disk for the settings key, and what it would offer.
let savedSettings: SavedUpdateChannel = { ...CHOSE_STABLE }
const configSave = vi.fn((key: string, data: SavedUpdateChannel) => {
  if (key === 'settings') savedSettings = { updateChannel: data?.updateChannel, updateChannelChosen: data?.updateChannelChosen }
  return Promise.resolve(true)
})
// Default: answer at once from the saved settings, read the way main reads
// them (a beta is waiting, no stable), as update:check answers since
// 2.1.3-beta.36 (shared/update-check).
const answerFromDisk = () => Promise.resolve(effectiveUpdateChannel(savedSettings, RUNNING_VERSION) === 'beta' ? { state: 'available' } : { state: 'none' })
const check = vi.fn(answerFromDisk)
;(globalThis as any).window.electronAPI = {
  cli: { check: () => Promise.resolve(true) },
  config: { save: configSave },
  update: {
    check,
    getVersion: () => Promise.resolve('2.1.3-beta.21'),
    onAvailable: () => () => {},
    installAndRestart: vi.fn(),
  },
}

const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const { default: BottomBar } = await import('../../../src/renderer/components/BottomBar')
const initialSettings = useSettingsStore.getState().settings

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.useFakeTimers()
  savedSettings = { ...CHOSE_STABLE }
  configSave.mockClear()
  check.mockReset()
  check.mockImplementation(answerFromDisk)
  // The store and the disk agree: stable, chosen by the user.
  useSettingsStore.setState({ settings: { ...initialSettings, ...CHOSE_STABLE }, isLoaded: true })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  try { act(() => { root.unmount() }) } catch { /* already unmounted */ }
  container.remove()
  vi.useRealTimers()
})

async function flush() {
  for (let i = 0; i < 6; i++) await Promise.resolve()
}

async function render() {
  await act(async () => {
    root.render(React.createElement(BottomBar, { currentView: 'sessions', onViewChange: vi.fn() }))
    await flush()
  })
}

/** The write the Review page and Settings make when the user picks beta. */
async function userPicksBeta() {
  await act(async () => {
    void useSettingsStore.getState().updateSettings({ updateChannel: 'beta', updateChannelChosen: true })
    await flush()
  })
}

function updatePill(): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent === 'Update')
}

describe('BottomBar Update pill after the update channel changes (aicc_planning#455)', () => {
  it('checks again once the user picks the beta channel, and shows the pill for the waiting beta', async () => {
    await render()
    expect(check).toHaveBeenCalledTimes(1)
    expect(updatePill()).toBeUndefined()

    await userPicksBeta()

    expect(check).toHaveBeenCalledTimes(2)
    // The save went out before the new check, so main read beta from disk.
    const saveOrder = configSave.mock.invocationCallOrder[0]
    const recheckOrder = check.mock.invocationCallOrder[1]
    expect(saveOrder).toBeLessThan(recheckOrder)
    const pill = updatePill()
    expect(pill).toBeDefined()
    expect(pill!.getAttribute('title')).toContain('Update available -- v2.1.3-beta.21')
  })

  it('makes one check for a channel change, not a storm', async () => {
    await render()
    await userPicksBeta()
    expect(check).toHaveBeenCalledTimes(2)

    // Saving another setting, with the channel unchanged, does not check.
    await act(async () => {
      void useSettingsStore.getState().updateSettings({ showTips: false })
      await flush()
    })
    expect(configSave).toHaveBeenCalledTimes(2)
    expect(check).toHaveBeenCalledTimes(2)

    // Nothing more until the regular 30-minute check, which still runs.
    await act(async () => { vi.advanceTimersByTime(30 * 60 * 1000 - 1); await flush() })
    expect(check).toHaveBeenCalledTimes(2)
    await act(async () => { vi.advanceTimersByTime(1); await flush() })
    expect(check).toHaveBeenCalledTimes(3)
  })

  it('ignores a late answer from the old channel, so it cannot hide the new offer', async () => {
    // The stable check is still out when the user picks beta.
    let answerStable: (v: { state: string }) => void = () => {}
    check.mockImplementationOnce(() => new Promise<{ state: string }>((resolve) => { answerStable = resolve }))
    await render()
    expect(check).toHaveBeenCalledTimes(1)

    await userPicksBeta()
    expect(check).toHaveBeenCalledTimes(2)
    expect(updatePill()).toBeDefined()

    // The stable answer (nothing on stable) arrives last.
    await act(async () => { answerStable({ state: 'none' }); await flush() })
    expect(updatePill()).toBeDefined()
  })
})
