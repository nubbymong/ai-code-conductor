import { useEffect, useRef, useState } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import './onboarding.css'
import { OnboardingShell } from './OnboardingShell'
import { MachinesMoveStep } from './MachinesMoveStep'
import { upgradeMoveDue } from '../stores/upgradeMoveStore'
import { WhatsNewV2Step } from './WhatsNewV2Step'
import { CodexSetupStep } from './CodexSetupStep'
import type { HarnessRun } from './harness-run'
import { settleWhatsNewOnly } from './settle'
import { seenVersion, whatsNewAnchorFrom } from './whats-new-gate'
import { codexAnswered } from './codex-reconfirm-gate'
import { useSettingsStore } from '../stores/settingsStore'

// The pages an update opens: the release notes and, when main says it is due, the machines page; or, after "yes" to "Do
// you use Codex?", its sign-in page alone. A computer the app was never used on has the one short setup instead
// (setup/SetupFlow.tsx).

interface StepNav {
  onNext: () => void
  onBack: () => void
}

/** What a page may ask of the harness. */
interface OnboardingCtx {
  /** Step aside so a terminal a page opened can be seen; the harness shows
   *  the way back and keeps the page as it was. */
  stepAside: () => void
  /** How many times the user has come back from stepping aside. */
  returns: number
}

interface BuiltStep {
  id: string
  /** Applicability gate, evaluated at navigation time; a false step is skipped in both directions. */
  when?: () => boolean
  render: (nav: StepNav, ctx: OnboardingCtx, run: RunShape) => ReactNode
}

/** What kind of run the page is being rendered inside, so a page can adapt its
 *  own copy without knowing how the harness picked its page list. */
interface RunShape {
  /** True when nothing follows this page — its CTA ends the run. */
  isLast: boolean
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
 * come after the question, 2.1.3-beta.42). So it
 * says only what is true: the settings carried over, and the Codex question
 * comes next when it does.
 */
export function notesRunEndHint(codexQuestionNext: boolean): string {
  return codexQuestionNext
    ? 'Your settings carried over. Next: one question about Codex.'
    : 'Your settings carried over.'
}

const NOTES: BuiltStep[] = [
  {
    id: 'whatsNewV2',
    render: (nav, _ctx, run) => (
      <WhatsNewV2Step
        onNext={nav.onNext}
        anchor={run.whatsNewAnchor}
        seenVersion={run.seenVersion}
        ctaLabel={run.isLast ? 'Continue' : 'Set it up →'}
        // 2.1.3-beta.38: the update's Machines page is the only page that can follow.
        hint={run.isLast ? notesRunEndHint(!codexAnswered(useSettingsStore.getState().settings)) : 'Next: Machines.'}
      />
    ),
  },
  // The upgrade migration (2.1.3-beta.38): straight after the notes, while main
  // says it is due (read with the config load; passing it sets it false).
  { id: 'machinesMove', when: upgradeMoveDue, render: (nav, _ctx, run) => <MachinesMoveStep onNext={nav.onNext} isLast={run.isLast} /> },
]

// "Set up Codex" (WP2): install, update and sign in. A run of its own, for the upgrader who answered "Yes" to the one-time
// "Do you use Codex?" page in this run: that page alone, no notes, and nothing stamped when it ends.
const CODEX_PAGE: BuiltStep[] = [
  {
    id: 'codexSetup',
    render: (nav, ctx, run) => (
      <CodexSetupStep
        onNext={nav.onNext}
        onBack={run.isFirst ? undefined : nav.onBack}
        stepAside={ctx.stepAside}
        returns={ctx.returns}
      />
    ),
  },
]

/**
 * @param codexSetupOnly The harness opened only to hand an upgrader who
 *   answered "Yes" to "Do you use Codex?" to the Codex setup page
 *   (harnessRun: 'handoff'): ahead of the restored sessions; release notes
 *   that are due are a run after it. Without it the run is the release notes.
 * @param onAsideChange Told whenever the pages step aside for a terminal a
 *   page opened, and come back (and false when the harness goes away): App
 *   makes the app behind the pages inert only while they are showing, since
 *   that terminal is the user's while they are aside.
 */
export function OnboardingHarness({
  onComplete,
  codexSetupOnly = false,
  bootSeenVersion,
  onAsideChange,
}: {
  onComplete: () => void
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
  // The page list for THIS run, fixed at mount. The machines page joins the
  // notes; its when() (main's due test) decides, so an upgrade that quit on it
  // is asked again even once its version was stamped.
  const [pages] = useState<BuiltStep[]>(() => (codexSetupOnly ? CODEX_PAGE : NOTES))
  const [cursor, setCursor] = useState(() => pages[0].id)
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
  const isLast = !pages.slice(idx + 1).some(applicable)
  const isFirst = !pages.slice(0, idx).some(applicable)
  // Ends the run. The notes are stamped as seen; the Codex setup hand-off alone stamps nothing (App closes it by its flag).
  const finish = (): void => {
    if (!codexSetupOnly) settleWhatsNewOnly()
    onComplete()
  }
  const nav: StepNav = {
    onNext: () => {
      for (let i = idx + 1; i < pages.length; i++) {
        if (applicable(pages[i])) return setCursor(pages[i].id)
      }
      // Nothing applicable after this one: the page's button is what ends the run.
      finish()
    },
    onBack: () => {
      for (let i = idx - 1; i >= 0; i--) {
        if (applicable(pages[i])) return setCursor(pages[i].id)
      }
    },
  }
  const ctx: OnboardingCtx = { stepAside: () => setAside(true), returns }
  const run: RunShape = { isLast, isFirst, whatsNewAnchor, seenVersion: seen }
  return (
    <>
      <OnboardingShell hidden={aside}>
        {step.render(nav, ctx, run)}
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
