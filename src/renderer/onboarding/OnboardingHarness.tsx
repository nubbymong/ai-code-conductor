import { useEffect, useRef, useState } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import './onboarding.css'
import { OnboardingShell } from './OnboardingShell'
import { stepsNewSince } from './gate'
import { MachinesMoveStep } from './MachinesMoveStep'
import { upgradeMoveDue } from '../stores/upgradeMoveStore'
import { WhatsNewV2Step } from './WhatsNewV2Step'
import { WelcomeStep } from './WelcomeStep'
import { CommandBarStep } from './CommandBarStep'
import { StatusesStep } from './StatusesStep'
import { FindClaudeStep } from './FindClaudeStep'
import { CompatibilityStep } from './CompatibilityStep'
import { AccountsStep } from './AccountsStep'
import { StatusLineStep } from './StatusLineStep'
import { GitHubStep } from './GitHubStep'
import { BuiltinToolsStep } from './BuiltinToolsStep'
import { AssistantsStep } from './AssistantsStep'
import { CodexSetupStep } from './CodexSetupStep'
import { HelloCodexStep } from './HelloCodex'
import { helloCodexDue } from './hello-codex'
import type { HarnessRun } from './setup-handoff'
import { TransparencyStep } from './TransparencyStep'
import { FinishStep } from './FinishStep'
import { settleOnboardingFinish, settleWhatsNewOnly } from './settle'
import { seenVersion, whatsNewAnchorFrom } from './whats-new-gate'
import { codexAnswered } from './codex-reconfirm-gate'
import { usesClaude, usesCodex, claudeWasMissingAtSetup, codexWasChosenOnUpgrade } from './provider-choice'
import { useSettingsStore } from '../stores/settingsStore'
import { useAppMetaStore } from '../stores/appMetaStore'
import { useProviderAccountsStore } from '../stores/providerAccountsStore'

interface StepNav {
  onNext: () => void
  onBack: () => void
}

// Shared onboarding state that flows between steps — e.g. the Claude version p2
// detects, which p3 (Compatibility) uses for its version check.
interface OnboardingCtx {
  version: string | null
  setVersion: (v: string | null) => void
  /** Step aside so a terminal a page opened can be seen; the harness shows
   *  the way back and keeps the page as it was. */
  stepAside: () => void
  /** How many times the user has come back from stepping aside. */
  returns: number
  /** Hello Codex's "Start a Codex session": open New config with
   *  Codex chosen once this run ends (the harness covers the window until
   *  then). */
  requestCodexSession: () => void
}

/** What a run hands back beyond the tour choice. Only ever passed when set. */
export interface OnboardingCompleteExtra {
  /** Open New config with the Codex card chosen (Hello Codex). */
  startCodexSession?: boolean
}

interface StepDone {
  /** Called from the finish page. startTour=true launches the live-app guided
   *  tour after the harness dismisses; false reveals the app directly. */
  finish: (startTour: boolean) => void
}

interface BuiltStep {
  id: string
  phase: number
  /** Applicability gate, evaluated at navigation time (mirrors the registry's
   *  when()); a false step is skipped in both directions. */
  when?: () => boolean
  render: (nav: StepNav, ctx: OnboardingCtx, done: StepDone, run: RunShape) => ReactNode
}

/** What kind of run the page is being rendered inside, so a page can adapt its
 *  own copy without knowing how the harness picked its page list. */
interface RunShape {
  /** True when the harness opened purely to deliver release notes. */
  whatsNewOnly: boolean
  /** True when nothing follows this page — its CTA ends the run. */
  isLast: boolean
  /** The id of the page its CTA goes to (the next applicable one), or
   *  undefined when it is the last; read at render, as when() is. */
  nextId?: string
  /** True when no page comes before this one: Back would go nowhere. */
  isFirst: boolean
  /** Where What's New diffs from (whatsNewAnchorFor), fixed for the run.
   *  Undefined on a fresh install. */
  whatsNewAnchor?: string
  /** The version whose notes the user last saw, fixed for the run: the
   *  anchor is made from it, and the notes page shows the warnings of every
   *  release newer than it. Undefined on a fresh install. */
  seenVersion?: string
}

/**
 * The notes page's hint when nothing follows it in this run (O3). It used
 * to say "Nothing to set up", and the very next screen after an update can be
 * the one-time "Do you use Codex?" page (it follows a notes run that carries
 * the machines page while Codex is unanswered; notes read after the sessions
 * come after the question, 2.1.3-beta.42) or the Multi Spawn startup page. So it
 * says only what is true: the settings carried over, and the Codex question
 * comes next when it does.
 */
export function notesRunEndHint(codexQuestionNext: boolean): string {
  return codexQuestionNext
    ? 'Your settings carried over. Next: one question about Codex.'
    : 'Your settings carried over.'
}

/**
 * The notes page's hint when the pages that follow it are only the settings this release added (a notes run: whatsNewOnly).
 * The same rule as the end hint (O3): "and nothing else" is true only when the one-time Codex question is not still to come
 * after the run (it is after a run that carries the machines page; any other notes run is read after the question was answered,
 * 2.1.3-beta.42). Since 2.1.3-beta.40 the Title bar statuses page follows the notes of nearly every upgrade, so this is the hint
 * most upgraders read.
 */
export function notesRunSettingsHint(codexQuestionNext: boolean): string {
  return codexQuestionNext
    ? 'Next: the settings this release added, then one question about Codex.'
    : 'Next: the settings this release added, and nothing else.'
}

/** #463: one predicate, used straight and negated, so the upgrade and
 *  fresh What's-New steps can never both apply. lastSeenVersion is stamped
 *  by settleOnboardingFinish (markWhatsNewSeen) at the end of EVERY run —
 *  fresh included — which is what retires the fresh step after first launch.
 *  whatsNewV2Fresh deliberately has NO steps.ts entry: it must never surface
 *  via stepsNewSince; the stamp alone retires it. */
const isUpgrader = () => !!useAppMetaStore.getState().meta.lastSeenVersion

/** WP2: the assistants page's choice, read at navigation time like every
 *  when(). The page saves it before it moves on, so the pages after it
 *  follow the choice, forwards and back. */
const claudeChosen = () => usesClaude(useSettingsStore.getState().settings)
const codexChosen = () => usesCodex(useSettingsStore.getState().settings)

/** WP2: an upgrader who pressed "Use Codex only" on a setup screen in THIS
 *  run (the Claude Code CLI was missing): the version-change screen, or the
 *  first-run screen of a new computer pointed at an existing resources
 *  folder, whose user has run the app before. Or one who answered Yes on the
 *  one-time "Do you use Codex?" page after an update in this run
 *  (CodexReconfirmPage, owner decision 2026-09-26). Upgraders never see the
 *  fresh-install assistants page, so without this they would be left with
 *  Codex on and no way shown to set it up. They are handed the Codex setup
 *  page once, in this run: the flags are in memory only (provider-choice.ts),
 *  so a later start never shows it again, and nothing else is re-run. */
const codexHandOff = () => isUpgrader() && (claudeWasMissingAtSetup() || codexWasChosenOnUpgrade()) && codexChosen()

/** Where the Codex setup page is shown: a fresh install that chose Codex,
 *  and the upgrader handed to it above. */
const codexSetupShown = () => (!isUpgrader() && codexChosen()) || codexHandOff()

/** WP2 commit 6f: the Codex introduction is due (Codex set up per the
 *  accounts snapshot, and never seen). Read at navigation time, so signing
 *  in on the Codex setup page makes it the next page. */
const helloCodexIsDue = () => helloCodexDue(useProviderAccountsStore.getState().snapshot, useAppMetaStore.getState().meta)

// The built onboarding pages in flow order. Grows as each page lands; the full
// registry-driven flow (completedSteps stamping, per-step settle, finish, and
// conditional steps) replaces this array once every page is signed off.
const PAGES: BuiltStep[] = [
  {
    id: 'whatsNewV2',
    phase: 0,
    // Upgraders only: lastSeenVersion is stamped by every What's-New/finish
    // dismissal since 1.2.x, so it exists exactly when there is a "before" to
    // compare against. Fresh installs have nothing "new" and start at welcome
    // (they meet the showcase at whatsNewV2Fresh below — the two gates are
    // isUpgrader() and its negation, so exactly one can ever apply).
    when: isUpgrader,
    render: (nav, _ctx, _done, run) => (
      <WhatsNewV2Step
        onNext={nav.onNext}
        anchor={run.whatsNewAnchor}
        seenVersion={run.seenVersion}
        // The page's own footer promised "the next pages set these up", which
        // is a lie on the common upgrade where nothing new needs setting up.
        ctaLabel={run.isLast ? 'Continue' : 'Set it up →'}
        hint={
          run.isLast
            ? notesRunEndHint(!codexAnswered(useSettingsStore.getState().settings))
            // 2.1.3-beta.38: the update's Machines page, when it is the next page.
            : run.nextId === 'machinesMove'
              ? 'Next: Machines.'
              : run.whatsNewOnly
              ? notesRunSettingsHint(!codexAnswered(useSettingsStore.getState().settings))
              : 'The next pages set these up, one at a time.'
        }
      />
    ),
  },
  // The upgrade migration (2.1.3-beta.38): straight after the notes, while main
  // says it is due (read with the config load; passing it sets it false).
  { id: 'machinesMove', phase: 0, when: upgradeMoveDue, render: (nav, _ctx, _done, run) => <MachinesMoveStep onNext={nav.onNext} isLast={run.isLast} /> },
  { id: 'welcome', phase: 0, render: (nav) => <WelcomeStep onNext={nav.onNext} /> },
  {
    id: 'whatsNewV2Fresh',
    phase: 0,
    // First-runners (#463): the same showcase, right after Welcome — the
    // flagships ARE the app's introduction, so a fresh install meets them
    // here instead of never. The component swaps its heading off the
    // "what's new" diff framing; with `fresh`, summarySections and
    // summaryShowcases show every line and page that is not upgrade-only.
    when: () => !isUpgrader(),
    render: (nav, _ctx, _done, run) => (
      <WhatsNewV2Step
        onNext={nav.onNext}
        fresh
        ctaLabel={run.isLast ? 'Continue' : 'Set it up →'}
        hint={run.isLast ? "That's the tour." : 'The next pages set these up, one at a time.'}
      />
    ),
  },
  {
    id: 'assistants',
    phase: 0,
    // "Which assistants will you use?" (WP2): fresh installs only (owner
    // call). An upgrader keeps the providers they have, and changes them in
    // Settings, Accounts; steps.ts marks it freshInstallOnly for the notes run.
    // After Welcome and its showcase, as the first setup page: the showcase
    // has no Back, so this is where Back from the pages the choice decides
    // can always return to, to choose again.
    when: () => !isUpgrader(),
    render: (nav) => <AssistantsStep onNext={nav.onNext} onBack={nav.onBack} />,
  },
  // The one-row command bar (#382): new in 2.1.0-beta.17, so an upgrader's
  // notes run shows it right after the release notes; the full flow shows it
  // after Welcome. Back is offered only when there is a page before it.
  {
    id: 'commandBar',
    phase: 0,
    render: (nav, _ctx, _done, run) => <CommandBarStep onNext={nav.onNext} onBack={run.whatsNewOnly ? undefined : nav.onBack} />,
  },
  // Title bar statuses (2.1.3-beta.40, STAT40 PR 3): the bar's one choice, asked once, here. New since 2.1.3-beta.40, so an
  // upgrader's notes run shows it right after the notes (and the command bar page, for one from before that); a new
  // install meets it in the full flow. Back as the command bar page's: not in a notes run.
  {
    id: 'statuses',
    phase: 0,
    render: (nav, _ctx, _done, run) => <StatusesStep onNext={nav.onNext} onBack={run.whatsNewOnly ? undefined : nav.onBack} isLast={run.isLast} />,
  },
  // Claude Code's own pages (find it, check its version, its accounts, its
  // status line) follow the assistants choice: a Codex-only run skips them.
  {
    id: 'findClaude',
    phase: 0,
    when: claudeChosen,
    render: (nav, ctx) => <FindClaudeStep onNext={nav.onNext} onBack={nav.onBack} onVersion={ctx.setVersion} />,
  },
  {
    id: 'compatibility',
    phase: 0,
    when: claudeChosen,
    render: (nav, ctx) => (
      <CompatibilityStep onNext={nav.onNext} onBack={nav.onBack} version={ctx.version} onVersion={ctx.setVersion} />
    ),
  },
  {
    id: 'accounts',
    phase: 1,
    // Multi-account isolation is Windows-only: on macOS Claude Code's OAuth
    // token lives in the login Keychain, which HOME redirection cannot
    // isolate, so the page's "logins never mix" promise would be false there
    // (Mac readiness review 2026-07-02). Skip the page on darwin.
    when: () => claudeChosen() && window.electronPlatform !== 'darwin',
    render: (nav) => <AccountsStep onNext={nav.onNext} onBack={nav.onBack} />,
  },
  {
    id: 'codexSetup',
    phase: 1,
    // "Set up Codex" (WP2): install, update and sign in, when Codex was
    // chosen. Fresh installs only, like the choice itself, with one exception:
    // the upgrader handed to it by this run's "Use Codex only" (codexHandOff).
    // It replaces the "Do you use Codex?" and Codex sign-in pages, which have
    // left the flow.
    when: codexSetupShown,
    render: (nav, ctx, _done, run) => (
      <CodexSetupStep
        onNext={nav.onNext}
        onBack={run.isFirst ? undefined : nav.onBack}
        stepAside={ctx.stepAside}
        returns={ctx.returns}
      />
    ),
  },
  {
    id: 'helloCodex',
    phase: 1,
    // "Hello, Codex" (WP2 commit 6f): straight after Codex setup, wherever
    // that page is shown, once Codex is set up and the introduction has not
    // been seen. Every way forward stamps it seen, so Back from a later page
    // never shows it twice; Back from its own page 1 returns to Codex setup
    // unstamped. Anyone else (an upgrader, or Codex set up later in Settings)
    // meets it as the one-time takeover outside onboarding instead.
    when: () => codexSetupShown() && helloCodexIsDue(),
    render: (nav, ctx, _done, run) => (
      <HelloCodexStep onNext={nav.onNext} onBack={run.isFirst ? undefined : nav.onBack} onStartSession={ctx.requestCodexSession} />
    ),
  },
  // GitHub deliberately precedes Status line (user call 2026-07-01): the p4
  // preview's Copilot element only exists once the meter is enabled, so the
  // integration must be introduced first.
  { id: 'github', phase: 2, render: (nav) => <GitHubStep onNext={nav.onNext} onBack={nav.onBack} /> },
  { id: 'statusline', phase: 2, when: claudeChosen, render: (nav) => <StatusLineStep onNext={nav.onNext} onBack={nav.onBack} /> },
  { id: 'builtinTools', phase: 2, render: (nav) => <BuiltinToolsStep onNext={nav.onNext} onBack={nav.onBack} /> },
  { id: 'transparency', phase: 3, render: (nav) => <TransparencyStep onNext={nav.onNext} onBack={nav.onBack} /> },
  {
    id: 'finish',
    phase: 3,
    render: (_nav, _ctx, done) => (
      <FinishStep onTour={() => done.finish(true)} onSkip={() => done.finish(false)} />
    ),
  },
]

/**
 * @param whatsNewOnly The harness is delivering release notes to someone who
 *   has already completed the flow. It shows the notes page plus ONLY the
 *   pages whose `sinceVersion` is newer than the build they last ran — never
 *   the whole flow again. This is the ordinary upgrade path since 2026-08-21;
 *   before it, an upgrade either re-walked all twelve pages or fell back to a
 *   wall-of-text modal.
 * @param codexSetupOnly The harness opened only to hand an upgrader who chose
 *   "Use Codex only" on a setup screen in this run (first-run or version
 *   change), or Yes on the one-time "Do you use Codex?" page, to the Codex
 *   setup page (see codexHandOff): that page alone, no
 *   notes, no phases, and nothing stamped when it ends. It is a run of its own
 *   (harnessRun: 'handoff'), ahead of the restored sessions; release notes that
 *   are due are a run after it. Only the full first-run flow, when due, carries
 *   the page itself. The Codex introduction follows it when due (WP2 commit 6f).
 * @param onComplete `extra` is passed only when a page asked for something
 *   after the run: Hello Codex's "Start a Codex session".
 * @param onAsideChange Told whenever the pages step aside for a terminal a
 *   page opened, and come back (and false when the harness goes away): App
 *   makes the app behind the pages inert only while they are showing, since
 *   that terminal is the user's while they are aside.
 */
export function OnboardingHarness({
  onComplete,
  whatsNewOnly = false,
  codexSetupOnly = false,
  bootSeenVersion,
  onAsideChange,
}: {
  onComplete: (startTour: boolean, extra?: OnboardingCompleteExtra) => void
  whatsNewOnly?: boolean
  codexSetupOnly?: boolean
  /** The version the user had seen the notes for, read by App from the
   *  meta it loaded at boot, before it stamped lastRunVersion (O2). Absent
   *  when the harness mounts before App has read it: the meta is then still
   *  unstamped, and is read here instead. */
  bootSeenVersion?: string
  onAsideChange?: (aside: boolean) => void
}) {
  // Where this run diffs from, fixed at mount like the page list below: the
  // #369-clamped stamp from the boot snapshot, and the What's New anchor
  // derived from it. Read once, so a stamp landing mid-run (the settle at the
  // end of this very run) cannot reshape the pages under the user.
  const [{ seen, whatsNewAnchor }] = useState(() => {
    const s = bootSeenVersion ?? seenVersion()
    return { seen: s, whatsNewAnchor: whatsNewAnchorFrom(s) }
  })
  // The page list for THIS run, fixed at mount, and which of them carry the
  // "New" badge. Not recomputed per render: the pages write the very settings
  // their when() reads (the assistants choice decides the Claude Code and
  // Codex setup pages), so a live list would reshuffle underneath the user
  // mid-flow. The full flow keeps evaluating when() at navigation time, which
  // is where that reshuffle is wanted: the pages after the assistants page
  // follow the choice as it is saved.
  const [{ pages, newIds }] = useState<{ pages: BuiltStep[]; newIds: ReadonlySet<string> }>(() => {
    if (codexSetupOnly) return { pages: PAGES.filter((p) => p.id === 'codexSetup' || p.id === 'helloCodex'), newIds: new Set() }
    if (!whatsNewOnly) return { pages: PAGES, newIds: new Set() }
    // The stamp clamped to the last build that ran, not the raw stamp — the
    // same origin the launch decision used (#369), so a stamp written ahead of
    // its build cannot hide a page that is new in this one. From the boot
    // snapshot: by now App has stamped lastRunVersion, which makes the clamp
    // a no-op when read live.
    const lastSeen = seen
    const { codexEnabled, claudeEnabled } = useSettingsStore.getState().settings
    // In a notes run, every page after the notes is there BECAUSE it is new in
    // this build, and is badged so. The Codex setup hand-off (and the Codex
    // introduction after it) is a run of its own now (codexSetupOnly, above):
    // it decides how a session starts, so it comes before the sessions, and the
    // notes' run after them does not show it again (2.1.3-beta.42, #825).
    const fresh = new Set(stepsNewSince(lastSeen, { codexEnabled, claudeEnabled }).map((s) => s.id))
    return {
      // The machines page joins every notes run; its when() (main's due test) decides, so an
      // upgrade that quit on it is asked again even once its version was stamped.
      pages: PAGES.filter((p) => p.id === 'whatsNewV2' || p.id === 'machinesMove' || fresh.has(p.id)),
      newIds: fresh,
    }
  })
  // Hello Codex's "Start a Codex session", held until the run ends.
  const codexSessionRequested = useRef(false)
  // Start at the first APPLICABLE page — pages[0] (whatsNewV2) is upgrader-only,
  // so a fresh install must open on welcome, not render a when():false page.
  const [cursor, setCursor] = useState(() => (pages.find((p) => !p.when || p.when()) ?? pages[0]).id)
  const [version, setVersion] = useState<string | null>(null)
  // Stepped aside for a terminal a page opened (Codex setup's "Run in a
  // terminal"): the pages stay mounted, just hidden, so the one the user left
  // is exactly as they left it when they come back.
  const [aside, setAside] = useState(false)
  const [returns, setReturns] = useState(0)
  const onAsideChangeRef = useRef(onAsideChange)
  onAsideChangeRef.current = onAsideChange
  useEffect(() => { onAsideChangeRef.current?.(aside) }, [aside])
  useEffect(() => () => onAsideChangeRef.current?.(false), [])
  const idx = Math.max(0, pages.findIndex((p) => p.id === cursor))
  const step = pages[idx]
  const applicable = (p: BuiltStep | undefined) => !!p && (!p.when || p.when())
  const nextId = pages.slice(idx + 1).find(applicable)?.id
  const isLast = nextId === undefined
  const isFirst = !pages.slice(0, idx).some(applicable)
  const done: StepDone = {
    finish: (startTour) => {
      // Stamp completion + retire legacy popups, THEN hand control back to App.
      // The appMeta write flips deriveOnboarding to due:false; App's reactive
      // gate unmounts this harness on the next render.
      //
      // A notes run settles NARROWLY: it must not claim the setup pages it
      // never showed were completed. See settleWhatsNewOnly. The Codex setup
      // hand-off alone settles nothing: it delivered no notes and completed
      // no flow, and App closes it by its own flag.
      if (codexSetupOnly) { /* nothing to stamp */ }
      else if (whatsNewOnly) settleWhatsNewOnly()
      else settleOnboardingFinish()
      if (codexSessionRequested.current) onComplete(startTour, { startCodexSession: true })
      else onComplete(startTour)
    },
  }
  const nav: StepNav = {
    onNext: () => {
      for (let i = idx + 1; i < pages.length; i++) {
        if (applicable(pages[i])) return setCursor(pages[i].id)
      }
      // Nothing applicable after this one. In the full flow the last page is
      // always `finish`, which ends the run through done.finish and never
      // calls onNext — so this arm belongs to the notes run, where the last
      // page is the notes themselves (or the last new setting) and its CTA has
      // to be what ends the run. Without it that button is simply dead.
      done.finish(false)
    },
    onBack: () => {
      for (let i = idx - 1; i >= 0; i--) {
        if (applicable(pages[i])) return setCursor(pages[i].id)
      }
    },
  }
  const ctx: OnboardingCtx = {
    version, setVersion, stepAside: () => setAside(true), returns,
    requestCodexSession: () => { codexSessionRequested.current = true },
  }
  const run: RunShape = { whatsNewOnly, isLast, nextId, isFirst, whatsNewAnchor, seenVersion: seen }
  return (
    <>
      <OnboardingShell phase={step.phase} isNew={newIds.has(step.id)} showPhases={!whatsNewOnly && !codexSetupOnly} hidden={aside}>
        {step.render(nav, ctx, done, run)}
      </OnboardingShell>
      {aside && <BackToSetup onBack={() => { setAside(false); setReturns((n) => n + 1) }} />}
    </>
  )
}

/**
 * The harness as App mounts it: one instance for each run. A run's page list and cursor are fixed when the harness mounts, and one run can follow
 * another on the same gate with nothing between them (the Codex sign-in page, then the release notes, with no session to bring back). Given new
 * props, the last instance would keep the ended run's pages, so each kind of run is keyed as its own (2.1.3-beta.42, #825).
 */
export function OnboardingRun({ run, ...props }: { run: Pick<HarnessRun, 'kind'> } & ComponentProps<typeof OnboardingHarness>) {
  return <OnboardingHarness key={run.kind ?? 'none'} {...props} />
}

/** While the harness has stepped aside for a terminal: the one way back. */
function BackToSetup({ onBack }: { onBack: () => void }) {
  return (
    <div
      className="fixed bottom-16 right-6 z-[100] flex items-center gap-3 rounded-xl border px-4 py-3 shadow-lg"
      style={{ background: 'var(--surface-raised)', borderColor: 'var(--border-strong)' }}
      role="status"
      data-testid="onboarding-back-to-setup"
    >
      <span className="text-[12.5px]" style={{ color: 'var(--text-secondary)' }}>
        Setup is waiting. The terminal tab stays open when you go back.
      </span>
      <button
        type="button"
        onClick={onBack}
        className="rounded-lg px-3 py-1.5 text-[12.5px] font-semibold focus-ring"
        style={{ background: 'var(--brand)', color: 'var(--text-on-brand)' }}
        data-testid="onboarding-back-to-setup-button"
      >
        Back to setup
      </button>
    </div>
  )
}
