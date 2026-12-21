// @vitest-environment jsdom
/**
 * WP2 commit 6e: first-run setup's way through for someone who only uses
 * Codex. When the Claude Code CLI is missing, the "not installed" screen keeps
 * Retry and Back and adds "Use Codex only", which continues without Claude
 * Code and, once App has loaded the config, saves Claude off and Codex on.
 *
 * Verifies:
 *   - the button and its line are on the missing-CLI screen, beside Retry and
 *     Back, and not on the screen of a machine that has the CLI;
 *   - it completes setup with { codexOnly: true }, spawns nothing and writes
 *     nothing itself (the config is not loaded yet at that point);
 *   - it tells the assistants page that follows that Claude Code is missing;
 *   - what App saves for it (both keys), and nothing for a plain completion;
 *   - a start-up with Claude Code off skips the version-change Claude CLI step;
 *   - App's wiring (setup-handoff.ts, run as behaviour): each setup screen
 *     loads (first run), saves the outcome, then stamps; "Use Codex only"
 *     on EITHER screen hands the run to the Codex setup page (a new computer
 *     pointed at an existing resources folder is an upgrader on the first-run
 *     screen); the harness opens for it alone only when nothing else is due;
 *     the start-up Claude CLI step reads the saved setting before the CLI;
 *     App routes through it (the one source check: App cannot be rendered).
 *     What the harness then shows is in onboarding-provider-flow.test.tsx;
 *   - the Claude CLI step is offered once on a fresh
 *     install (signed out, or "Use Codex only"), though App's start-up runs
 *     inside first-run setup's config load, before its stamp; a later start
 *     that still finds the CLI not ready offers it again. Run with React's
 *     own scheduling through a copy of App's parts, which a source check
 *     holds to App. A test after those starts from the file's own mock
 *     answers again, not the later-task ones they swap in.
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const setup = {
  getDefaultDataDir: vi.fn(async () => 'C:\\data'),
  getResourcesDir: vi.fn(async () => 'C:\\resources'),
  selectDataDir: vi.fn(async () => null),
  selectResourcesDir: vi.fn(async () => null),
  setDataDir: vi.fn(async () => true),
  setResourcesDir: vi.fn(async () => true),
  probeCli: vi.fn(async () => ({ installed: false, probe: 'where claude' })),
  spawnCliSetup: vi.fn(async () => '__cli_setup__'),
  killCliSetup: vi.fn(async () => true),
  isComplete: vi.fn(async () => false),
  isCliReady: vi.fn(async () => false),
}
const pty = { onData: vi.fn(() => () => {}), onExit: vi.fn(() => () => {}), write: vi.fn() }
const configSave = vi.fn(async () => true)
;(globalThis as any).window.electronAPI = {
  ...(globalThis as any).window.electronAPI,
  setup,
  pty,
  config: { ...((globalThis as any).window.electronAPI?.config ?? {}), save: configSave },
}

vi.mock('@xterm/xterm', () => ({ Terminal: class { cols = 80; rows = 24; loadAddon() {} open() {} write() {} onData() {} dispose() {} } }))
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} } }))

// App's source, through the bundler like any import (no file access here).
const { default: APP_SOURCE } = await import('../../../src/renderer/App.tsx?raw')
const { default: SetupDialog } = await import('../../../src/renderer/components/SetupDialog')
const { claudeWasMissingAtSetup, resetProviderChoiceForTests, skipsClaudeCliSetup } = await import('../../../src/renderer/onboarding/provider-choice')
const { applyFirstRunOutcome } = await import('../../../src/renderer/onboarding/save-provider-choice')
const { useSettingsStore, DEFAULT_SETTINGS } = await import('../../../src/renderer/stores/settingsStore')
const setupHandoff = await import('../../../src/renderer/onboarding/setup-handoff')
const { useAppMetaStore } = await import('../../../src/renderer/stores/appMetaStore')
const { useConfigStore } = await import('../../../src/renderer/stores/configStore')
const { useCommandStore } = await import('../../../src/renderer/stores/commandStore')
const { hydrateStores } = await import('../../../src/renderer/utils/configHydration')

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  // Every setup answer, and the config load, back to the default it was made
  // with (mockReset puts back the function given to vi.fn) and its calls
  // cleared: the #456 describe swaps them for answers that come in a later
  // task, and a test after it must not get those.
  for (const answer of Object.values(setup)) answer.mockReset()
  ;(window.electronAPI.config.loadAll as any).mockReset()
  configSave.mockClear()
  resetProviderChoiceForTests()
  // Each test is a run of its own: what one setup screen offered is not
  // carried into the next.
  setupHandoff.resetSetupHandoffForTests()
  useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: true })
  ;(globalThis as any).ResizeObserver = class { observe() {} disconnect() {} }
})
afterEach(() => {
  act(() => { root.unmount() })
  container.remove()
})

const byTest = (id: string) => container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null

async function renderAtStep2(onComplete = vi.fn()) {
  await act(async () => {
    root.render(React.createElement(SetupDialog, { onComplete, initialStep: 2 }))
  })
  await act(async () => { await Promise.resolve() })
  await act(async () => { await Promise.resolve() })
  return onComplete
}

describe('first-run setup: Use Codex only', () => {
  it('the missing-CLI screen offers it beside Retry and Back, with its line', async () => {
    await renderAtStep2()
    expect(byTest('setup-cli-missing')).not.toBeNull()
    expect(byTest('setup-cli-retry')).not.toBeNull()
    expect(byTest('setup-cli-back')).not.toBeNull()
    expect(byTest('setup-codex-only-button')!.textContent).toBe('Use Codex only')
    expect(byTest('setup-codex-only')!.textContent).toContain(
      'Only using Codex? Continue without Claude Code; you can add it later in Settings, Accounts.',
    )
  })

  it('is not offered when the CLI is installed', async () => {
    setup.probeCli.mockResolvedValue({ installed: true, path: 'C:\\bin\\claude.cmd', probe: 'where claude.cmd' })
    await renderAtStep2()
    expect(byTest('setup-cli-missing')).toBeNull()
    expect(byTest('setup-codex-only-button')).toBeNull()
  })

  it('completes setup with codexOnly, spawns nothing and writes nothing itself', async () => {
    const onComplete = await renderAtStep2()
    expect(onComplete).not.toHaveBeenCalled()

    await act(async () => { byTest('setup-codex-only-button')!.click() })

    expect(onComplete).toHaveBeenCalledTimes(1)
    expect(onComplete).toHaveBeenCalledWith({ codexOnly: true })
    expect(setup.spawnCliSetup).not.toHaveBeenCalled()
    // Nothing saved before App has loaded the config (a settings file written
    // first would also stop the one-time localStorage migration).
    expect(configSave).not.toHaveBeenCalled()
  })

  it('tells the assistants page that Claude Code is missing', async () => {
    await renderAtStep2()
    expect(claudeWasMissingAtSetup()).toBe(false)
    await act(async () => { byTest('setup-codex-only-button')!.click() })
    expect(claudeWasMissingAtSetup()).toBe(true)
  })

  it('Retry and Back still do what they did', async () => {
    const onComplete = await renderAtStep2()
    await act(async () => { byTest('setup-cli-retry')!.click() })
    await act(async () => { await Promise.resolve() })
    expect(setup.probeCli).toHaveBeenCalledTimes(2)
    await act(async () => { byTest('setup-cli-back')!.click() })
    expect(byTest('setup-cli-missing')).toBeNull()
    expect(onComplete).not.toHaveBeenCalled()
  })
})

describe('what App saves for it', () => {
  it('codexOnly saves Claude off and Codex on: in the store at once, then to disk', async () => {
    const saving = applyFirstRunOutcome({ codexOnly: true })
    const s = useSettingsStore.getState().settings
    expect(s.claudeEnabled).toBe(false)
    expect(s.codexEnabled).toBe(true)
    // It answers "do you use Codex?": the one-time page after an update does not ask again.
    expect(s.codexAnswered).toBe(true)
    await saving
    expect(configSave).toHaveBeenCalledTimes(1)
    const [key, data] = configSave.mock.calls[0] as unknown as [string, Record<string, unknown>]
    expect(key).toBe('settings')
    expect(data.claudeEnabled).toBe(false)
    expect(data.codexEnabled).toBe(true)
    expect(data.codexAnswered).toBe(true)
  })

  it('a plain completion saves nothing', () => {
    expect(applyFirstRunOutcome(undefined)).toBeUndefined()
    expect(applyFirstRunOutcome({})).toBeUndefined()
    expect(configSave).not.toHaveBeenCalled()
    expect(useSettingsStore.getState().settings.claudeEnabled).toBeUndefined()
  })

  it('a start-up with Claude Code off skips the Claude CLI setup step', () => {
    expect(skipsClaudeCliSetup({ claudeEnabled: false, codexEnabled: true })).toBe(true)
    expect(skipsClaudeCliSetup({})).toBe(false)
    expect(skipsClaudeCliSetup({ claudeEnabled: true })).toBe(false)
  })
})

// App cannot be rendered in a unit test (it boots the whole app), so its
// setup wiring lives in setup-handoff.ts and is run here as behaviour; the
// only source check left is that App routes through it.
describe('App wiring (setup-handoff.ts)', () => {
  const { finishSetup, harnessRun, cliSetupAtStart } = setupHandoff

  function steps(withLoad: boolean) {
    const order: string[] = []
    const s = {
      ...(withLoad ? { loadConfig: vi.fn(async () => { order.push('load') }) } : {}),
      handOffCodexSetup: vi.fn(() => { order.push('hand-off') }),
      stampSetupVersion: vi.fn(() => {
        // What the stamp sees: the choice is already in the store.
        const st = useSettingsStore.getState().settings
        order.push(`stamp claude=${String(st.claudeEnabled)} codex=${String(st.codexEnabled)}`)
      }),
      close: vi.fn(() => { order.push('close') }),
    }
    return { s, order }
  }

  it('first run, "Use Codex only": load the config, save the choice, hand off to Codex setup, stamp, close; in that order', async () => {
    const { s, order } = steps(true)
    await finishSetup({ codexOnly: true }, s)
    expect(order).toEqual(['load', 'hand-off', 'stamp claude=false codex=true', 'close'])
  })

  it('version change, "Use Codex only": the same hand-off (the upgrader never sees the assistants page)', async () => {
    const { s, order } = steps(false)
    await finishSetup({ codexOnly: true }, s)
    expect(order).toEqual(['hand-off', 'stamp claude=false codex=true', 'close'])
  })

  it('a plain completion hands nothing off and saves nothing, on either screen', async () => {
    for (const withLoad of [true, false]) {
      useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: true })
      const { s, order } = steps(withLoad)
      await finishSetup(undefined, s)
      expect(s.handOffCodexSetup).not.toHaveBeenCalled()
      expect(order.at(-2)).toBe('stamp claude=undefined codex=undefined')
    }
  })

  it('the hand-off opens the harness: the Codex page alone ahead of the sessions, even with the notes due (two runs); inside the full flow when that is due (#825)', () => {
    const run = (o: { fullFlowDue: boolean; whatsNewOnly: boolean; codexSetupHandOff: boolean; machinesPageDue?: boolean }) => harnessRun(o as Parameters<typeof harnessRun>[0])
    // The Codex sign-in page and the notes both due: two runs. The page first, ahead; the notes behind the sessions.
    expect(run({ fullFlowDue: false, whatsNewOnly: true, codexSetupHandOff: true })).toEqual({ due: true, kind: 'handoff', ahead: true, codexSetupOnly: true })
    expect(run({ fullFlowDue: false, whatsNewOnly: false, codexSetupHandOff: true })).toEqual({ due: true, kind: 'handoff', ahead: true, codexSetupOnly: true })
    // The full flow carries the page itself (a fresh install meets it after the assistants page).
    expect(run({ fullFlowDue: true, whatsNewOnly: false, codexSetupHandOff: true })).toEqual({ due: true, kind: 'full', ahead: true, codexSetupOnly: false })
    expect(run({ fullFlowDue: true, whatsNewOnly: true, codexSetupHandOff: false })).toEqual({ due: true, kind: 'full', ahead: true, codexSetupOnly: false })
    // The notes alone are behind the sessions...
    expect(run({ fullFlowDue: false, whatsNewOnly: true, codexSetupHandOff: false })).toEqual({ due: true, kind: 'notes', ahead: false, codexSetupOnly: false })
    // ...except an upgrade with machines still to set up: its run stays ahead, notes and all.
    expect(run({ fullFlowDue: false, whatsNewOnly: true, codexSetupHandOff: false, machinesPageDue: true })).toEqual({ due: true, kind: 'notes', ahead: true, codexSetupOnly: false })
    // Nothing due.
    expect(run({ fullFlowDue: false, whatsNewOnly: false, codexSetupHandOff: false })).toEqual({ due: false, kind: null, ahead: false, codexSetupOnly: false })
  })

  it('the page\'s end leaves the notes armed, and the notes\' run is the next one, behind the sessions', () => {
    // App clears only the flag of the run that ended: the hand-off, not the notes.
    const afterThePage = harnessRun({ fullFlowDue: false, whatsNewOnly: true, codexSetupHandOff: false } as Parameters<typeof harnessRun>[0])
    expect(afterThePage).toMatchObject({ due: true, kind: 'notes', ahead: false })
  })

  it('the start-up Claude CLI step: never with Claude Code off (the CLI is not even asked), nor with a config; otherwise as the CLI says', async () => {
    const isCliReady = vi.fn(async () => false)
    expect(await cliSetupAtStart({ hasExistingConfig: false, settings: { claudeEnabled: false, codexEnabled: true }, isCliReady })).toBe('stamp')
    expect(await cliSetupAtStart({ hasExistingConfig: true, settings: {}, isCliReady })).toBe('stamp')
    expect(isCliReady).not.toHaveBeenCalled()
    expect(await cliSetupAtStart({ hasExistingConfig: false, settings: {}, isCliReady })).toBe('ask')
    isCliReady.mockResolvedValueOnce(true)
    expect(await cliSetupAtStart({ hasExistingConfig: false, settings: { claudeEnabled: true }, isCliReady })).toBe('stamp')
  })

  it('a start-up that runs inside first-run setup\'s config load does not ask for the CLI step again', async () => {
    // A fresh install, Claude Code signed out: no config, the CLI not ready.
    const isCliReady = vi.fn(async () => false)
    let startUp: Promise<'stamp' | 'ask'> | undefined
    const { s, order } = steps(true)
    // As React runs it: App's start-up begins inside the load, before the stamp.
    s.loadConfig = vi.fn(async () => {
      order.push('load')
      startUp = cliSetupAtStart({ hasExistingConfig: false, settings: {}, isCliReady })
    })
    await finishSetup(undefined, s)
    expect(await startUp).toBe('stamp')
    expect(isCliReady).not.toHaveBeenCalled()
    expect(order).toEqual(['load', 'stamp claude=undefined codex=undefined', 'close'])
  })

  it('a later start that still finds the CLI not ready still asks for it: what setup offered is this run\'s only', async () => {
    const { s } = steps(true)
    await finishSetup(undefined, s)
    expect(await cliSetupAtStart({ hasExistingConfig: false, settings: {}, isCliReady: async () => false })).toBe('stamp')
    // The next start of the app is a new run.
    setupHandoff.resetSetupHandoffForTests()
    const isCliReady = vi.fn(async () => false)
    expect(await cliSetupAtStart({ hasExistingConfig: false, settings: {}, isCliReady })).toBe('ask')
    expect(isCliReady).toHaveBeenCalledTimes(1)
  })

  it('App routes both setup screens, the harness gate and the start-up CLI step through it', () => {
    const APP = (APP_SOURCE as string).replace(/\r\n/g, '\n')
    const first = APP.indexOf('return <SetupDialog onComplete={(outcome) => finishSetup(outcome, {')
    const change = APP.indexOf('<SetupDialog initialStep={2} onComplete={(outcome) => finishSetup(outcome, {')
    expect(first).toBeGreaterThan(-1)
    expect(change).toBeGreaterThan(-1)
    const firstHandler = APP.slice(first, APP.indexOf('})} />', first))
    const changeHandler = APP.slice(change, APP.indexOf('})} />', change))
    expect(firstHandler).toContain('loadConfig: loadAndHydrateConfig')
    for (const h of [firstHandler, changeHandler]) expect(h).toContain('handOffCodexSetup: () => setCodexSetupHandOff(true)')
    expect(APP).toContain('const onboardingDue = harness.due')
    expect(APP).toContain('codexSetupOnly={harness.codexSetupOnly}')
    // 2.1.3-beta.42 (#825): a run ends by clearing its own flag (the hand-off for the page, the notes for the notes), never both.
    const at = APP.indexOf('codexSetupOnly={harness.codexSetupOnly}')
    const handler = APP.slice(at, APP.indexOf('/>', at))
    expect(handler).toContain("harness.kind !== 'notes') setCodexSetupHandOff(false)")
    expect(handler).toContain("harness.kind !== 'handoff') setWhatsNewOnly(false)")
    expect(APP).toContain('const cliStep = await cliSetupAtStart({')
  })
})

// On a fresh install with Claude Code signed out, the
// "Claude CLI Setup" screen came back right after first-run setup closed.
// App cannot be rendered here, so the parts of it this needs are copied below
// as App has them (the source check at the end holds App to them), and run
// with React's own scheduling, not act(): the second screen came from the
// order React runs App's start-up in, and act() would run it in its own.
describe('the Claude CLI step is offered once', () => {
  const VERSION = '9.9.9'
  let events: string[]
  let screens: string[]
  // What crossing to main costs: an answer in a later task, never at once.
  const later = <T,>(value: T, ms = 0) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms))

  function Screen({ name, children }: { name: string; children?: React.ReactNode }) {
    React.useEffect(() => { screens.push(name) }, [name])
    return <>{children}</>
  }

  // App's setup gate, its config load and the start-up's Claude CLI step.
  function AppModel({ version }: { version: string }) {
    // App reads both stores while it renders (onboardingMeta, configs), so
    // the load's hydrate re-renders it.
    useAppMetaStore((s) => s.meta)
    useConfigStore((s) => s.configs)
    const [setupComplete, setSetupComplete] = React.useState<boolean | null>(null)
    const [configLoaded, setConfigLoaded] = React.useState(false)
    const [needsCliSetup, setNeedsCliSetup] = React.useState(false)
    const hasRestoredRef = React.useRef(false)

    React.useEffect(() => {
      window.electronAPI.setup.isComplete().then(async (complete) => {
        setSetupComplete(complete)
        if (complete) await loadAndHydrateConfig()
      })
    }, [])

    async function loadAndHydrateConfig() {
      const result = await window.electronAPI.config.loadAll()
      hydrateStores(result.data)
      setConfigLoaded(true)
    }

    React.useEffect(() => {
      if (!configLoaded || hasRestoredRef.current) return
      hasRestoredRef.current = true
      void (async () => {
        const appMeta = useAppMetaStore.getState().meta
        events.push(`start-up reads setupVersion=${String(appMeta.setupVersion)}`)
        if (appMeta.setupVersion !== version) {
          const hasExistingConfig = useConfigStore.getState().configs.length > 0 ||
            useCommandStore.getState().commands.length > 0
          const cliStep = await setupHandoff.cliSetupAtStart({
            hasExistingConfig,
            settings: useSettingsStore.getState().settings,
            isCliReady: () => window.electronAPI.setup.isCliReady(),
          })
          events.push(`start-up answers ${cliStep}`)
          if (cliStep === 'stamp') useAppMetaStore.getState().update({ setupVersion: version })
          else setNeedsCliSetup(true)
        }
      })()
    }, [configLoaded])

    const stampSetupVersion = () => {
      events.push('stamp')
      useAppMetaStore.getState().update({ setupVersion: version })
    }
    if (setupComplete === null || (setupComplete && !configLoaded)) return <Screen key="loading" name="loading" />
    if (!setupComplete) {
      return (
        <Screen key="first-run" name="first-run setup">
          <SetupDialog onComplete={(outcome) => setupHandoff.finishSetup(outcome, {
            loadConfig: loadAndHydrateConfig,
            handOffCodexSetup: () => {},
            stampSetupVersion,
            close: () => { events.push('close'); setSetupComplete(true); setNeedsCliSetup(false) },
          })} />
        </Screen>
      )
    }
    if (needsCliSetup) {
      return (
        <Screen key="cli-at-start" name="Claude CLI Setup at start-up">
          <SetupDialog initialStep={2} onComplete={(outcome) => setupHandoff.finishSetup(outcome, {
            handOffCodexSetup: () => {},
            stampSetupVersion,
            close: () => setNeedsCliSetup(false),
          })} />
        </Screen>
      )
    }
    return <Screen key="app" name="app" />
  }

  async function until(what: string, ready: () => boolean): Promise<void> {
    const end = Date.now() + 5000
    while (!ready()) {
      if (Date.now() > end) throw new Error(`timed out waiting for ${what}; screens: ${screens.join(' > ')}; events: ${events.join(' > ')}`)
      await later(undefined, 5)
    }
  }
  // Long enough for any answer still out (the CLI check below takes 30 ms) to land and render.
  const settle = () => later(undefined, 120)

  beforeEach(() => {
    ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = false
    events = []
    screens = []
    useAppMetaStore.setState({ meta: {}, isLoaded: false })
    useConfigStore.setState({ configs: [] })
    useCommandStore.setState({ commands: [] })
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS }, isLoaded: false })
    setup.getDefaultDataDir.mockImplementation(() => later('C:\\data'))
    setup.getResourcesDir.mockImplementation(() => later('C:\\resources'))
    setup.setDataDir.mockImplementation(() => later(true))
    setup.setResourcesDir.mockImplementation(() => later(true))
    setup.killCliSetup.mockImplementation(() => later(true))
    // Claude Code is installed, and signed out: the CLI is not ready.
    setup.probeCli.mockImplementation(() => later({ installed: true, path: 'C:\\bin\\claude.cmd', probe: 'where claude.cmd' }))
    setup.isCliReady.mockImplementation(() => later(false, 30))
    // A fresh install: no folders chosen yet, and nothing on disk.
    setup.isComplete.mockImplementation(() => later(false))
    ;(window.electronAPI.config.loadAll as any).mockImplementation(() => later({ data: {}, needsMigration: false }))
  })
  afterEach(() => {
    // Back before the file's own afterEach unmounts inside act().
    ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  })

  it('a fresh install, Claude Code signed out: the CLI step is shown once, inside first-run setup, not again after it', async () => {
    root.render(<AppModel version={VERSION} />)
    await until('the folder step', () => byTest('setup-continue') !== null)
    byTest('setup-continue')!.click()
    await until('the CLI step', () => byTest('setup-cli-skip') !== null)
    expect(container.querySelector('#setup-cli-title')!.textContent).toBe('Claude CLI Setup')
    byTest('setup-cli-skip')!.click()
    await until('the start-up to answer', () => events.some((e) => e.startsWith('start-up answers')))
    await settle()

    // The order React runs it in (the ticket read it from the code; this
    // pins it): the start-up begins inside the config load, before setup
    // stamps and closes, so it reads the meta without this version's stamp.
    // Its answer lands after the close, so an "ask" would open the screen
    // again over the app. It must not ask: the step has just been offered.
    expect(events).toEqual([
      'start-up reads setupVersion=undefined',
      'stamp',
      'close',
      'start-up answers stamp',
    ])
    expect(screens).toEqual(['loading', 'first-run setup', 'app'])
    expect(container.querySelector('#setup-cli-title')).toBeNull()
    expect(setup.isCliReady).not.toHaveBeenCalled()
    expect(useAppMetaStore.getState().meta.setupVersion).toBe(VERSION)
  })

  it('a fresh install without the CLI, "Use Codex only": the not-installed screen is not shown again after first-run setup', async () => {
    setup.probeCli.mockImplementation(() => later({ installed: false, probe: 'where claude.cmd' }))
    root.render(<AppModel version={VERSION} />)
    await until('the folder step', () => byTest('setup-continue') !== null)
    byTest('setup-continue')!.click()
    await until('the not-installed screen', () => byTest('setup-codex-only-button') !== null)
    byTest('setup-codex-only-button')!.click()
    await until('the start-up to answer', () => events.some((e) => e.startsWith('start-up answers')))
    await settle()

    // The start-up read the settings before the choice was saved into the
    // store, so it could not tell Claude Code was off: it must not ask either.
    expect(events).toEqual([
      'start-up reads setupVersion=undefined',
      'stamp',
      'close',
      'start-up answers stamp',
    ])
    expect(screens).toEqual(['loading', 'first-run setup', 'app'])
    expect(byTest('setup-cli-missing')).toBeNull()
    expect(useSettingsStore.getState().settings.claudeEnabled).toBe(false)
  })

  it('a later start (a new version) that still finds the CLI not ready still offers the step, once', async () => {
    // Setup was done on the version before; the user is still signed out.
    setup.isComplete.mockImplementation(() => later(true))
    ;(window.electronAPI.config.loadAll as any).mockImplementation(() => later({
      data: { appMeta: { setupVersion: '9.9.8', lastRunVersion: '9.9.8' } },
      needsMigration: false,
    }))
    root.render(<AppModel version={VERSION} />)
    await until('the start-up to answer', () => events.some((e) => e.startsWith('start-up answers')))
    await until('the CLI step', () => byTest('setup-cli-skip') !== null)
    expect(events).toEqual(['start-up reads setupVersion=9.9.8', 'start-up answers ask'])
    expect(setup.isCliReady).toHaveBeenCalledTimes(1)
    expect(container.querySelector('#setup-cli-title')!.textContent).toBe('Claude CLI Setup')

    byTest('setup-cli-skip')!.click()
    await until('the app', () => screens.at(-1) === 'app')
    await settle()
    // The app shows while the CLI check is out, then the step over it, once.
    expect(screens).toEqual(['loading', 'app', 'Claude CLI Setup at start-up', 'app'])
    expect(events).toEqual(['start-up reads setupVersion=9.9.8', 'start-up answers ask', 'stamp'])
    expect(useAppMetaStore.getState().meta.setupVersion).toBe(VERSION)
  })

  it('App has the parts copied above as they are copied', () => {
    const APP = (APP_SOURCE as string).replace(/\r\n/g, '\n')
    // The hydrate (into stores App reads while it renders) comes before
    // setConfigLoaded(true), which lets the start-up run, in the same task.
    expect(APP).toContain('const onboardingMeta = useAppMetaStore((s) => s.meta)')
    expect(APP).toContain('const configs = useConfigStore((s) => s.configs)')
    const load = APP.indexOf('async function loadAndHydrateConfig() {')
    const loaded = APP.indexOf('setConfigLoaded(true)', load)
    expect(load).toBeGreaterThan(-1)
    expect(APP.lastIndexOf('hydrateStores(await prepare(', loaded)).toBeGreaterThan(load)
    // The start-up: once, on the loaded flag; the meta read before it awaits.
    const init = APP.indexOf('if (!configLoaded || hasRestoredRef.current) return')
    expect(init).toBeGreaterThan(-1)
    const read = APP.indexOf('const appMeta = useAppMetaStore.getState().meta', init)
    const gate = APP.indexOf('if (appMeta.setupVersion !== __APP_VERSION__) {', read)
    const ask = APP.indexOf('const cliStep = await cliSetupAtStart({', gate)
    expect(read).toBeGreaterThan(init)
    expect(gate).toBeGreaterThan(read)
    expect(ask).toBeGreaterThan(gate)
    expect(APP.slice(ask, APP.indexOf('else setNeedsCliSetup(true)', ask))).toContain(
      "if (cliStep === 'stamp') useAppMetaStore.getState().update({ setupVersion: __APP_VERSION__ })",
    )
    // The two setup screens, and what each close does.
    const first = APP.indexOf('return <SetupDialog onComplete={(outcome) => finishSetup(outcome, {')
    const change = APP.indexOf('<SetupDialog initialStep={2} onComplete={(outcome) => finishSetup(outcome, {')
    expect(APP.slice(first, APP.indexOf('})} />', first))).toContain('close: () => { setSetupComplete(true); setNeedsCliSetup(false) },')
    expect(APP.slice(change, APP.indexOf('})} />', change))).toContain('close: () => setNeedsCliSetup(false),')
    expect(APP.indexOf('if (!setupComplete) {')).toBeLessThan(APP.indexOf('if (needsCliSetup) {'))
  })
})

// Keep this after the #456 describe: it checks what that describe leaves
// for a test that comes after it (the file's beforeEach and that describe's
// afterEach put the shared mocks and act()'s environment back).
describe('after the #456 tests, a test starts from the file defaults', () => {
  it('each setup answer, and the config load, is its default and comes at once', async () => {
    const asked: Record<string, Promise<unknown>> = {
      getDefaultDataDir: setup.getDefaultDataDir(),
      getResourcesDir: setup.getResourcesDir(),
      setDataDir: setup.setDataDir(),
      setResourcesDir: setup.setResourcesDir(),
      killCliSetup: setup.killCliSetup(),
      probeCli: setup.probeCli(),
      isComplete: setup.isComplete(),
      isCliReady: setup.isCliReady(),
      loadAll: (window.electronAPI.config.loadAll as any)(),
    }
    const answers: Record<string, unknown> = {}
    for (const [name, answer] of Object.entries(asked)) void answer.then((v) => { answers[name] = v })
    // An answer given at once is in after a few turns of the microtask queue;
    // one held for a timer cannot be, as no timer runs between those turns.
    for (let i = 0; i < 10; i++) await Promise.resolve()
    expect(answers).toEqual({
      getDefaultDataDir: 'C:\\data',
      getResourcesDir: 'C:\\resources',
      setDataDir: true,
      setResourcesDir: true,
      killCliSetup: true,
      probeCli: { installed: false, probe: 'where claude' },
      isComplete: false,
      isCliReady: false,
      loadAll: { data: {}, needsMigration: false },
    })
    expect((globalThis as any).IS_REACT_ACT_ENVIRONMENT).toBe(true)
  })
})
