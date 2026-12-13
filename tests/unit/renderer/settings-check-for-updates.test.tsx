// @vitest-environment jsdom
/**
 * Settings > Check for Updates (#142).
 *
 * The field used to be a dead end: finding an update only printed "Update
 * available" and left the user to hunt for the bottom-bar Update pill. The
 * primary button now BECOMES "Install now", and it routes through App's
 * onUpdateRequested so an install with sessions open goes via the 'update'
 * close dialog (session state saved first) rather than restarting on top of
 * them. installAndRestart() is only the no-prop fallback.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

// __APP_VERSION__ is an esbuild `define` global at build time; stub it for the
// jsdom render (CheckForUpdatesField now shows the installed version + channel,
// #250), mirroring bottom-bar.test.ts.
;(globalThis as any).__APP_VERSION__ = '9.9.9-test'

const { CheckForUpdatesField } = await import('../../../src/renderer/components/SettingsPage')
const { useSettingsStore } = await import('../../../src/renderer/stores/settingsStore')
const initialSettings = useSettingsStore.getState().settings

/** Changes the saved update channel the way the store does, without the disk save. */
const changeChannel = (updateChannel: 'stable' | 'beta') => {
  act(() => { useSettingsStore.setState((s) => ({ settings: { ...s.settings, updateChannel } })) })
}

function renderComponent(ui: React.ReactElement): { container: HTMLElement; rerender: (next: React.ReactElement) => void; unmount: () => void } {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root: Root = createRoot(container)
  act(() => { root.render(ui) })
  return {
    container,
    rerender: (next) => { act(() => { root.render(next) }) },
    unmount: () => {
      act(() => { root.unmount() })
      container.remove()
    },
  }
}

const buttonByText = (container: HTMLElement, label: string) =>
  Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent === label)

const click = async (el: HTMLElement) => {
  await act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

/** Stub the update IPC surface the field touches. update:check answers a
 *  result object since 2.1.3-beta.36 (shared/update-check); `answer`, when
 *  given, is sent as it is. */
function stubUpdateApi(opts: { available: boolean; version?: string; answer?: unknown }) {
  const installAndRestart = vi.fn().mockResolvedValue(true)
  const openExternal = vi.fn().mockResolvedValue(undefined)
  ;(globalThis as any).window.electronAPI = {
    update: {
      check: vi.fn().mockResolvedValue('answer' in opts ? opts.answer : { state: opts.available ? 'available' : 'none' }),
      getVersion: vi.fn().mockResolvedValue(opts.version ?? '9.9.9'),
      installAndRestart,
    },
    shell: { openExternal },
  }
  return { installAndRestart, openExternal }
}

describe('Settings > Check for Updates (#142)', () => {
  let cleanup: (() => void) | null = null
  beforeEach(() => {
    cleanup = null
    useSettingsStore.setState({ settings: { ...initialSettings, updateChannel: 'stable' } })
  })
  afterEach(() => {
    cleanup?.()
    delete (globalThis as any).window.electronAPI
    useSettingsStore.setState({ settings: initialSettings })
  })

  it('starts as "Check now" with no install action', () => {
    stubUpdateApi({ available: false })
    const { container, unmount } = renderComponent(<CheckForUpdatesField />)
    cleanup = unmount
    expect(buttonByText(container, 'Check now')).toBeTruthy()
    expect(buttonByText(container, 'Install now')).toBeUndefined()
  })

  it('when an update is found, the button becomes "Install now" and shows the version', async () => {
    stubUpdateApi({ available: true, version: '2.1.0-beta.2' })
    const { container, unmount } = renderComponent(<CheckForUpdatesField />)
    cleanup = unmount

    await click(buttonByText(container, 'Check now')!)

    expect(buttonByText(container, 'Install now')).toBeTruthy()
    expect(buttonByText(container, 'Check now')).toBeUndefined()
    expect(container.textContent).toContain('2.1.0-beta.2')
    // #250: update-available state also surfaces the installed version + channel.
    expect(container.textContent).toContain('v9.9.9-test (stable)')
  })

  it('stays on "Check now" and reports up to date when there is no update', async () => {
    stubUpdateApi({ available: false })
    const { container, unmount } = renderComponent(<CheckForUpdatesField />)
    cleanup = unmount

    await click(buttonByText(container, 'Check now')!)

    expect(buttonByText(container, 'Install now')).toBeUndefined()
    expect(container.textContent).toContain('Up to date')
    // #250: up-to-date state also surfaces the installed version + channel.
    expect(container.textContent).toContain('v9.9.9-test (stable)')
  })

  // 2.1.3-beta.36: Up to date only when GitHub answered. A check that could
  // not ask says Couldn't check, its reason in a word or two, and offers the
  // Releases page; an answer of any other shape is read the same way.
  it.each([
    ['unreachable', 'GitHub unreachable'],
    ['rate-limited', 'Rate limited'],
    ['moved', 'Repository moved'],
    ['not-found', 'Releases not found'],
    ['empty', 'No releases'],
    ['error', 'Check failed'],
  ])('a check that failed (%s) says Couldn\'t check and why, never Up to date', async (reason, words) => {
    stubUpdateApi({ available: false, answer: { state: 'failed', reason } })
    const { container, unmount } = renderComponent(<CheckForUpdatesField />)
    cleanup = unmount

    await click(buttonByText(container, 'Check now')!)

    expect(container.textContent).toContain("Couldn't check")
    expect(container.textContent).toContain(words)
    expect(container.textContent).not.toContain('Up to date')
    expect(buttonByText(container, 'Install now')).toBeUndefined()
    expect(buttonByText(container, 'Check now')).toBeTruthy()
  })

  it.each([
    ['the boolean false of earlier builds', false],
    ['the boolean true of earlier builds', true],
    ['nothing', undefined],
    ['an unknown state', { state: 'up-to-date' }],
    ['a reason outside the known set', { state: 'failed', reason: '<b>x</b>' }],
  ])('an answer that is %s is a check that failed, not Up to date', async (_label, answer) => {
    stubUpdateApi({ available: false, answer })
    const { container, unmount } = renderComponent(<CheckForUpdatesField />)
    cleanup = unmount

    await click(buttonByText(container, 'Check now')!)

    expect(container.textContent).toContain("Couldn't check")
    expect(container.textContent).toContain('Check failed')
    expect(container.textContent).not.toContain('Up to date')
    expect(container.textContent).not.toContain('<b>')
    expect(buttonByText(container, 'Install now')).toBeUndefined()
  })

  it('a check whose call throws is Couldn\'t check, not a silent return to idle', async () => {
    stubUpdateApi({ available: false })
    ;(globalThis as any).window.electronAPI.update.check = vi.fn().mockRejectedValue(new Error('ipc gone'))
    const { container, unmount } = renderComponent(<CheckForUpdatesField />)
    cleanup = unmount

    await click(buttonByText(container, 'Check now')!)

    expect(container.textContent).toContain("Couldn't check")
    expect(container.textContent).not.toContain('Up to date')
  })

  it('Releases opens the project\'s Releases page in the browser', async () => {
    const { openExternal } = stubUpdateApi({ available: false, answer: { state: 'failed', reason: 'unreachable' } })
    const { container, unmount } = renderComponent(<CheckForUpdatesField />)
    cleanup = unmount

    await click(buttonByText(container, 'Check now')!)
    await click(buttonByText(container, 'Releases')!)

    expect(openExternal).toHaveBeenCalledWith('https://github.com/nubbymong/ai-code-conductor/releases')
  })

  it('Install now calls onUpdateRequested (App saves sessions) and NOT installAndRestart', async () => {
    const { installAndRestart } = stubUpdateApi({ available: true })
    const onUpdateRequested = vi.fn()
    const { container, unmount } = renderComponent(
      <CheckForUpdatesField onUpdateRequested={onUpdateRequested} />,
    )
    cleanup = unmount

    await click(buttonByText(container, 'Check now')!)
    await click(buttonByText(container, 'Install now')!)

    expect(onUpdateRequested).toHaveBeenCalledTimes(1)
    // Critical: bypassing App would restart with live sessions unsaved.
    expect(installAndRestart).not.toHaveBeenCalled()
  })

  it('falls back to installAndRestart when no handler is supplied', async () => {
    const { installAndRestart } = stubUpdateApi({ available: true })
    const { container, unmount } = renderComponent(<CheckForUpdatesField />)
    cleanup = unmount

    await click(buttonByText(container, 'Check now')!)
    await click(buttonByText(container, 'Install now')!)

    expect(installAndRestart).toHaveBeenCalledTimes(1)
  })

  it('ignores repeat clicks while installing', async () => {
    const onUpdateRequested = vi.fn()
    stubUpdateApi({ available: true })
    const { container, unmount } = renderComponent(
      <CheckForUpdatesField onUpdateRequested={onUpdateRequested} />,
    )
    cleanup = unmount

    await click(buttonByText(container, 'Check now')!)
    const install = buttonByText(container, 'Install now')!
    await click(install)
    await click(install)

    expect(onUpdateRequested).toHaveBeenCalledTimes(1)
  })
})

/**
 * aicc_planning#461: main now installs only what a fresh check on the saved
 * channel finds. A field still offering what the earlier channel found would
 * send the user to Install now and Installer not found, so a change of
 * channel starts the field over.
 */
describe('Settings > Check for Updates after a change of update channel (aicc_planning#461)', () => {
  let cleanup: (() => void) | null = null
  beforeEach(() => {
    cleanup = null
    useSettingsStore.setState({ settings: { ...initialSettings, updateChannel: 'beta' } })
  })
  afterEach(() => {
    cleanup?.()
    delete (globalThis as any).window.electronAPI
    useSettingsStore.setState({ settings: initialSettings })
  })

  it('an offer found on the beta channel is no longer shown after a switch to stable', async () => {
    stubUpdateApi({ available: true, version: '2.1.3-beta.23' })
    const { container, unmount } = renderComponent(<CheckForUpdatesField />)
    cleanup = unmount
    await click(buttonByText(container, 'Check now')!)
    expect(buttonByText(container, 'Install now')).toBeTruthy()

    changeChannel('stable')

    expect(buttonByText(container, 'Install now')).toBeUndefined()
    expect(buttonByText(container, 'Check now')).toBeTruthy()
    expect(container.textContent).not.toContain('2.1.3-beta.23')
  })

  it('a check still out on the beta channel does not bring its offer back after a switch to stable', async () => {
    stubUpdateApi({ available: true, version: '2.1.3-beta.23' })
    let answerOnBeta: (answer: { state: string }) => void = () => {}
    ;(globalThis as any).window.electronAPI.update.check = vi.fn(
      () => new Promise<{ state: string }>((resolve) => { answerOnBeta = resolve }),
    )
    const { container, unmount } = renderComponent(<CheckForUpdatesField />)
    cleanup = unmount
    await click(buttonByText(container, 'Check now')!)

    changeChannel('stable')
    await act(async () => { answerOnBeta({ state: 'available' }) })

    expect(buttonByText(container, 'Install now')).toBeUndefined()
    expect(buttonByText(container, 'Check now')).toBeTruthy()
    expect(container.textContent).not.toContain('2.1.3-beta.23')
  })

  it('after Install now and a switch of channel, an offer found on the new channel can be installed', async () => {
    const onUpdateRequested = vi.fn()
    stubUpdateApi({ available: true, version: '2.1.3-beta.23' })
    const { container, unmount } = renderComponent(
      <CheckForUpdatesField onUpdateRequested={onUpdateRequested} />,
    )
    cleanup = unmount
    await click(buttonByText(container, 'Check now')!)
    await click(buttonByText(container, 'Install now')!)
    expect(buttonByText(container, 'Installing...')).toBeTruthy()

    changeChannel('stable')
    expect(buttonByText(container, 'Check now')).toBeTruthy()
    await click(buttonByText(container, 'Check now')!)

    const install = buttonByText(container, 'Install now')
    expect(install).toBeTruthy()
    expect(install!.disabled).toBe(false)
  })
})

/**
 * aicc_planning#461: Install now stayed on a disabled Installing... after the
 * update dialog was cancelled, or after an install that failed, until Settings
 * was opened again. App now tells the field (updateBusy) while its update
 * dialog shows or an install runs; when that ends with the app still here,
 * Install now can be pressed again. Since #461 a re-check that cannot reach
 * GitHub ends at Installer not found, so this is the path to trying again.
 */
describe('Settings > Check for Updates after an update that does not go ahead (aicc_planning#461)', () => {
  let cleanup: (() => void) | null = null
  beforeEach(() => {
    cleanup = null
    useSettingsStore.setState({ settings: { ...initialSettings, updateChannel: 'stable' } })
  })
  afterEach(() => {
    cleanup?.()
    delete (globalThis as any).window.electronAPI
    useSettingsStore.setState({ settings: initialSettings })
  })

  it('after the update dialog is cancelled, Install now can be pressed again', async () => {
    stubUpdateApi({ available: true, version: '2.1.4' })
    const onUpdateRequested = vi.fn()
    const field = (updateBusy: boolean) => <CheckForUpdatesField onUpdateRequested={onUpdateRequested} updateBusy={updateBusy} />
    const { container, rerender, unmount } = renderComponent(field(false))
    cleanup = unmount
    await click(buttonByText(container, 'Check now')!)
    await click(buttonByText(container, 'Install now')!)

    rerender(field(true)) // the update dialog is showing
    expect(buttonByText(container, 'Installing...')?.disabled).toBe(true)

    rerender(field(false)) // Cancel on the update dialog
    const install = buttonByText(container, 'Install now')
    expect(install).toBeTruthy()
    expect(install!.disabled).toBe(false)
    await click(install!)
    expect(onUpdateRequested).toHaveBeenCalledTimes(2)
  })

  it('after an install that fails, Install now can be pressed again', async () => {
    stubUpdateApi({ available: true, version: '2.1.4' })
    // As App does with no session open: the click itself starts the install,
    // so the field is told it is busy within the same click.
    let rerenderField: (updateBusy: boolean) => void = () => {}
    const onUpdateRequested = vi.fn(() => rerenderField(true))
    const field = (updateBusy: boolean) => <CheckForUpdatesField onUpdateRequested={onUpdateRequested} updateBusy={updateBusy} />
    const { container, rerender, unmount } = renderComponent(field(false))
    cleanup = unmount
    rerenderField = (updateBusy) => rerender(field(updateBusy))
    await click(buttonByText(container, 'Check now')!)
    await click(buttonByText(container, 'Install now')!)
    expect(buttonByText(container, 'Installing...')?.disabled).toBe(true)

    rerenderField(false) // the install failed: Installer not found, and the app stays
    const install = buttonByText(container, 'Install now')
    expect(install).toBeTruthy()
    expect(install!.disabled).toBe(false)
    await click(install!)
    expect(onUpdateRequested).toHaveBeenCalledTimes(2)
  })
})
