/**
 * How App takes the restore run on (2.1.3-beta.42, WAIT42 PR 7, #825), read from source: App is too large to render here, so each
 * place that makes the run is pinned where it stands. The run's own rules are restore-run.test.ts; the stores it is wired to are
 * restore-run-app.test.ts; the cover is restoring-cover.test.tsx; the turns of the chain are boot-gates.test.ts.
 *
 *  - every restore (Resume, an update's Save sessions, the live tabs of a crash) begins the run in the same breath it clears the offer
 *    (the cover is up from the answer), and once its tabs are in the store the run starts them and only then tells the notice what ended;
 *  - the cover is the restoring turn's: drawn under the splash, inert below, with the launch dialogs held;
 *  - app:ready says a restore is under way while the run is, and not a moment after it ends;
 *  - the cover stands 0.5 s after a whole run, 2 s with a kept one, counted from the run's end, then goes and the front tab says it is shown;
 *  - no second way to start a restored tab, and no wait for a click, is left (RestoreAfterUpdate, Start the rest);
 *  - App's own hooks all stand above its early returns (loading, setup): the first build of this run put two below them, and every start of the built
 *    app stopped on its loading screen with "Rendered more hooks than during the previous render" (the unit tests read the pieces, none rendered App).
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (f: string): string => readFileSync(join(process.cwd(), f), 'utf8').replace(/\r\n/g, '\n')
const APP = read('src/renderer/App.tsx')
const flat = (s: string): string => s.replace(/\s+/g, ' ')

describe('a restore begins the run and, once its tabs are in, runs it', () => {
  it('Resume, the update\'s restore and the live restore each begin the run before the offer is cleared, and run it when the restored tabs are in the store', () => {
    const saved = APP.slice(APP.indexOf('const resumeSaved = '), APP.indexOf('const beginRestoreRun = '))
    expect(saved.indexOf('beginRestoreRun()')).toBeGreaterThan(saved.indexOf('restoreUnsettledRef.current = true'))
    expect(saved.indexOf('beginRestoreRun()')).toBeLessThan(saved.indexOf('setPendingRestore(null)'))
    expect(saved).toContain("runRestored(tabsIn, saved.sessions.map((s) => s.id), crashStoppedRef.current ? 'crash' : report, silent)")
    const live = APP.slice(APP.indexOf('const resumeLive = '), APP.indexOf('const unaskedRestore = '))
    expect(live.indexOf('beginRestoreRun()')).toBeLessThan(live.indexOf('setPendingRestore(parts.rest)'))
    expect(live).toContain("runRestored(tabsIn, parts.live.sessions.map((s) => s.id), 'crash')")
  })

  it('the run is given the tabs the restore put in the store, in tab order, with the one in front; it begins nothing for a restore that did not get them there', () => {
    const run = APP.slice(APP.indexOf('const runRestored = '), APP.indexOf('// The cover stands a while after the run ends'))
    // Not a tab that cannot open: it has nothing to bring back, and the cover would name it as an assistant's (2.1.3-beta.43).
    expect(flat(run)).toContain('const tabs = ok ? store.sessions.filter((s) => saved.has(s.id) && unavailableAssistantOf(s) === undefined).map((s) => s.id) : []')
    expect(flat(run)).toContain('stopHearing(ids.filter((id) => !tabs.includes(id)))')
    expect(flat(run)).toContain('if (tabs.length === 0) { stopHearing(ids); setRestoreRunOn(false); return }')
    expect(flat(run)).toContain('await restoreRunner.run({ ids: tabs, front: store.activeSessionId, silent })')
  })

  it('the notice is told what ended after the run has ended, never before; a crash\'s, the crash way', () => {
    const run = APP.slice(APP.indexOf('const runRestored = '), APP.indexOf('// The cover stands a while after the run ends'))
    expect(run.indexOf('await restoreRunner.run(')).toBeLessThan(run.indexOf('reportUpdateHandover('))
    expect(run).toContain("if (report === 'update') await reportUpdateHandover(useSessionStore.getState().sessions)")
    expect(run).toContain("else if (report === 'crash') await reportCrashRestore()")
  })

  it('the tabs\' output is listened for before the restore puts them in the store, and dropped when it does not land', () => {
    const saved = APP.slice(APP.indexOf('const resumeSaved = '), APP.indexOf('const beginRestoreRun = '))
    expect(saved.indexOf('hearFirstOutput(')).toBeGreaterThan(-1)
    expect(saved.indexOf('hearFirstOutput(')).toBeLessThan(saved.indexOf('restoreForRun('))
    const live = APP.slice(APP.indexOf('const resumeLive = '), APP.indexOf('const unaskedRestore = '))
    expect(live.indexOf('hearFirstOutput(')).toBeGreaterThan(-1)
    expect(live.indexOf('hearFirstOutput(')).toBeLessThan(live.indexOf('restoreForRun('))
    const run = APP.slice(APP.indexOf('const runRestored = '), APP.indexOf('// The cover stands a while after the run ends'))
    expect(flat(run)).toContain('if (tabs.length === 0) { stopHearing(ids); setRestoreRunOn(false); return }')
  })

  it('the restore that asks nothing starts once, at the restoring turn', () => {
    expect(flat(APP)).toContain("const unaskedRestore = pendingRestore !== null && (restoreAtOnce || liveAtOnce !== null)")
    const at = APP.indexOf("if (turnGate !== 'restoring' || restoreStartedRef.current || !pendingRestore) return")
    const effect = APP.slice(at, APP.indexOf('}, [turnGate', at))
    expect(effect.match(/restoreStartedRef\.current = true/g)).toHaveLength(2)
  })
})

describe('the restoring turn', () => {
  it('is in the chain from the restore decided or due, and the prompt is only for what is still asked', () => {
    expect(APP).toContain('restoring: unaskedRestore || restoreRunOn,')
    expect(APP).toContain('resumePending: pendingRestore !== null && !unaskedRestore,')
  })

  it('is covered: the app under it is inert, and its cover is drawn at the turn that is drawn', () => {
    expect(APP).toContain("bootGate === 'restoring' || bootGate === 'codexReconfirm'")
    expect(APP).toContain("{bootGate === 'restoring' && restoreView !== null && <RestoringCover view={restoreView} />}")
  })

  it('the GitHub page is not armed while a restore is offered or under way, nor while the indexing notice is due: armed then, it takes their place', () => {
    // The GitHub config loads after the saved sessions are read, so nothing but this wait keeps its page from the Resume prompt or the notice.
    const at = APP.indexOf('if (!isGitHubOnboardingDue()) return')
    const end = APP.indexOf('const t = setTimeout(() => setShowGitHubOnboarding(true), 120)', at)
    expect(at).toBeGreaterThan(-1)
    expect(APP.slice(at, end)).toContain('if (pendingRestore !== null || restoreRunOn || loggingConsentDueNow) return')
    const deps = APP.slice(end, APP.indexOf('])', APP.indexOf('}, [githubConfig', end)) + 2)
    for (const name of ['pendingRestore', 'restoreRunOn', 'loggingConsentDueNow']) expect(deps).toContain(name)
  })

  it('the release notes wait for the start-up load of the saved sessions: the hold ends at its answer, at its failure, or after a bound', () => {
    expect(APP).toContain('savedSessionsUnread: !savedSessionsRead,')
    // The bound is set before the start-up's first await, so a step that never answers does not keep the notes from being read.
    expect(APP).toMatch(/const notesHold = setTimeout\(\(\) => setSavedSessionsRead\(true\), SAVED_SESSIONS_HOLD_MAX_MS\)[\s\S]*?await cliSetupAtStart\(/)
    // After the load's try and its catch, so a load that failed ends the hold as one that answered does.
    expect(APP).toMatch(/Failed to load saved sessions:', err\)[\s\S]*?\n      \}\r?\n\s*clearTimeout\(notesHold\)\r?\n\s*setSavedSessionsRead\(true\)/)
  })

  it('a sign-in question of main waits under it: the dialog that would take a password is held at the restoring turn and under the Resume sessions window, like the launch dialogs', () => {
    expect(APP).toContain("<RemoteSignInDialog suppressed={splashUp || turnGate === 'restoring' || turnGate === 'resume'} />")
  })

  it('whether the notes run stays ahead is the value read when it was armed, not the machines page plan of this render', () => {
    expect(APP).toContain('const { whatsNewOnly, notesRunAhead, setWhatsNewOnly } = useNotesRunArm()')
    expect(APP).toContain('machinesPageDue: notesRunAhead })')
    expect(APP).not.toContain('upgradeMoveDue')
  })

  it('app:ready says restoring while the run is under way (or its restore has not landed), and nothing once it has ended', () => {
    expect(APP).toContain('restoring: restoreRunOn && (restoreView === null || restoreView.running) })')
  })
})

describe('the cover\'s end', () => {
  it('is held from the run\'s end by the run\'s own rule, and then released once; a run that was never drawn is not held', () => {
    const at = APP.indexOf('const restoreEndedAtRef')
    const effect = APP.slice(at, APP.indexOf('restoreView?.drawn, splashUp])', at))
    expect(flat(effect)).toContain('const hold = restoreView.drawn ? Math.max(0, coverHoldMs({ kept: restoreView.kept, splashUp }) - (Date.now() - restoreEndedAtRef.current)) : 0')
    expect(effect).toContain('restoreRunner.release(); setRestoreRunOn(false)')
    expect(effect).toContain('return () => clearTimeout(timer)')
  })

  it('the flag follows the run and the pages over the app, so the front tab says it is shown only when nothing covers it', () => {
    expect(APP).toContain('<FrontCover restoreRunOn={restoreRunOn} dialogsHeld={launchDialogsHeld(turnGate, splashUp)} pageDue={pageDueNotDrawn(turnGate, bootGateState, introAtTheGates)} />')
    expect(APP, 'the Codex introduction, as its host reads it').toContain('const introAtTheGates = { due: helloCodexIsDue, gatesClear: boot.helloCodexGatesClear, open: helloCodexOpen !== null }')
    expect(APP).toContain('const helloCodexIsDue = useHelloCodexDue()')
    expect(APP).toContain('useFrontCovered(restoreRunOn, dialogsHeld, pageDue)')
    expect(APP).toContain('useTellFrontShown(activeSessionId)')
    expect(APP).toContain('const beginRestoreRun = () => {\n    setFrontCovered(true)\n    setRestoreRunOn(true)')
    expect(APP, 'no second writer of the flag').not.toContain('setFrontCovered(restoreRunOn)')
  })
})

describe('App\'s hooks', () => {
  /** App's body: from its declaration to the first line that is a closing brace alone. */
  const body = (): string => {
    const at = APP.indexOf('export default function App() {')
    expect(at, 'App is declared').toBeGreaterThan(-1)
    return APP.slice(at, APP.indexOf('\n}\n', at))
  }
  /** Code only: line comments and JSX comments are not calls. */
  const code = (s: string): string => s.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/([^:'"`])\/\/.*$/gm, '$1')

  it('no hook is called below App\'s first early return: a hook there is missing from the loading render and counted in the next, and React stops the window', () => {
    const b = body()
    const early = b.indexOf('return <AppLoadingScreen />')
    expect(early, 'the loading return').toBeGreaterThan(-1)
    const below = code(b.slice(early))
    const hooks = below.match(/\buse[A-Z][A-Za-z0-9]*\s*\(/g) ?? []
    expect(hooks, 'hooks called below the early returns of App').toEqual([])
  })

  it('what the restore needs below those returns is a child component with its own hooks, mounted by the final return', () => {
    expect(APP).toContain('function RestoreCoverHold(')
    expect(APP).toContain('function RestoreStarter(')
    expect(body()).toContain('<RestoreCoverHold restoreRunOn={restoreRunOn} restoreView={restoreView} splashUp={splashUp} setRestoreRunOn={setRestoreRunOn} />')
    expect(body()).toContain('<RestoreStarter turnGate={turnGate} pendingRestore={pendingRestore} restoreAtOnce={restoreAtOnce} liveAtOnce={liveAtOnce}')
  })
})

describe('nothing is left of the old ways', () => {
  it('no RestoreAfterUpdate, no Start the rest, no other way to begin a restored tab', () => {
    expect(APP).not.toContain('RestoreAfterUpdate')
    expect(() => readFileSync(join(process.cwd(), 'src/renderer/components/RestoreAfterUpdate.tsx'))).toThrow()
    const startUses = APP.match(/useStartNowStore\.getState\(\)\.start/g) ?? []
    expect(startUses).toHaveLength(0)
    const app = read('src/renderer/lib/restore-run-app.ts')
    expect(app.match(/useStartNowStore\.getState\(\)\.start\(/g)).toHaveLength(1)
  })

  it('the run starts nothing a first click would not: its one start is the store the tab\'s own view reads', () => {
    const src = read('src/renderer/lib/restore-run.ts')
    expect(src).not.toMatch(/electronAPI|window\./)
    expect(src).toContain('deps.start(')
  })
})
