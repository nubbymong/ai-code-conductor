/**
 * Boot-gate sequencing unit tests.
 *
 * First-launch gates (LogsWipe, the onboarding harness, training tour, GitHub
 * onboarding, logging consent, resume) each have an independent trigger, so
 * without a shared priority they mount simultaneously and stack (VM finding #1,
 * 2026-06-13: consent dialog painted on top of the What's New modal; and
 * 2026-08-21: release notes, the resume prompt and the Sentinel panel all at
 * once). The machine-name prompt gate is gone (2.1.1): nothing ever set
 * showMachineNamePrompt to true, so it was dead code.
 *
 * pickBootGate is the single priority chain: it returns the one gate allowed
 * to render right now, or null when none should.
 *
 * The `whatsNew` gate is GONE as of 2026-08-21 — the harness is the only
 * release-notes surface, so a notes launch arrives here as `onboardingDue`.
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { bootChain, pickBootGate, pageDueNotDrawn, type BootGateState } from '../../../src/renderer/utils/bootGates'

function makeState(overrides: Partial<BootGateState> = {}): BootGateState {
  return {
    configLoaded: true,
    logsWipeBytes: 0,
    onboardingDue: false,
    showTraining: false,
    showTrainingAll: false,
    tourActive: false,
    showGuidedConfig: false,
    showGitHubOnboarding: false,
    loggingConsentSeen: true,
    resumePending: false,
    whatsNewDue: false,
    githubOnboardingDue: false,
    ...overrides,
  }
}

// #609: a gate this returns MUST render. The resume prompt kept the
// `!tourActive` condition it needed back when it rendered OUTSIDE the chain,
// while GuidedTour required `bootGate === null` -- so a boot with saved sessions
// AND a chained tour selected 'resume', rendered neither surface, and stranded
// pendingRestore along with every gate below it.
describe('pickBootGate — the tour and the first-config dialog own turns (#609)', () => {
  it('a chained tour outranks the resume prompt instead of deadlocking with it', () => {
    expect(pickBootGate(makeState({ tourActive: true, resumePending: true }))).toBe('guidedTour')
  })

  it('the resume prompt follows as soon as the tour closes', () => {
    expect(pickBootGate(makeState({ tourActive: false, resumePending: true }))).toBe('resume')
  })

  it('the first-config dialog outranks resume too, rather than suppressing it', () => {
    expect(pickBootGate(makeState({ showGuidedConfig: true, resumePending: true }))).toBe('guidedConfig')
  })

  it('P3.12 round 2 (W9): a due conversation indexing notice comes before the first-config dialog, which launches a session', () => {
    expect(pickBootGate(makeState({ showGuidedConfig: true, loggingConsentSeen: false }))).toBe('loggingConsent')
    expect(pickBootGate(makeState({ showGuidedConfig: true, loggingConsentSeen: true }))).toBe('guidedConfig')
  })

  it('the tour outranks the dialog it can open', () => {
    expect(pickBootGate(makeState({ tourActive: true, showGuidedConfig: true }))).toBe('guidedTour')
  })

  it('both wait behind the release-notes harness', () => {
    expect(pickBootGate(makeState({ tourActive: true, onboardingDue: true }))).toBe('onboarding')
    expect(pickBootGate(makeState({ showGuidedConfig: true, onboardingDue: true }))).toBe('onboarding')
  })

  it('neither is starved by a pending boot timer', () => {
    // They are opened by a user action that has ALREADY happened, so unlike the
    // one-time notices they must not wait on the *Due short-circuit.
    expect(pickBootGate(makeState({ tourActive: true, whatsNewDue: true }))).toBe('guidedTour')
    expect(pickBootGate(makeState({ showGuidedConfig: true, githubOnboardingDue: true }))).toBe('guidedConfig')
  })

  it('both are absent === false, like the other optional gates', () => {
    const { tourActive, showGuidedConfig, ...without } = makeState({ tourActive: true, showGuidedConfig: true })
    expect(tourActive && showGuidedConfig).toBe(true)
    expect(pickBootGate(without as BootGateState)).toBeNull()
  })

  it('NO input combination selects a gate that has no turn — exhaustive sweep', () => {
    // The deadlock was one selected-but-unrendered gate. Sweep every boolean
    // combination and assert the result is always a real gate or null; a new
    // input that can produce an unknown value fails here.
    const known = new Set([
      'logsWipe', 'onboarding', 'training', 'guidedTour', 'guidedConfig',
      'githubOnboarding', 'codexReconfirm', 'loggingConsent', 'restoring', 'resume', 'multiSpawnIntro', 'codexReplace', 'helloCodex',
    ])
    const flags = [
      'onboardingDue', 'showTraining', 'showTrainingAll', 'tourActive', 'showGuidedConfig',
      'showGitHubOnboarding', 'codexReconfirmDue', 'loggingConsentSeen', 'resumePending',
      'multiSpawnIntroDue', 'codexReplaceDue', 'helloCodexOpen', 'whatsNewDue', 'githubOnboardingDue', 'restoring', 'onboardingBehind', 'savedSessionsUnread',
    ] as const
    for (let mask = 0; mask < (1 << flags.length); mask++) {
      const over: Record<string, boolean> = {}
      flags.forEach((f, i) => { over[f] = Boolean(mask & (1 << i)) })
      const gate = pickBootGate(makeState(over as Partial<BootGateState>))
      expect(gate === null || known.has(gate), `mask ${mask} -> ${gate}`).toBe(true)
    }
  })
})

describe('pickBootGate', () => {
  it('shows nothing before config loads', () => {
    expect(pickBootGate(makeState({ configLoaded: false, onboardingDue: true, loggingConsentSeen: false }))).toBeNull()
  })

  it('shows nothing while logs-wipe detection is unresolved', () => {
    expect(pickBootGate(makeState({ logsWipeBytes: null, onboardingDue: true, loggingConsentSeen: false }))).toBeNull()
  })

  it('logs wipe outranks every other pending gate', () => {
    const state = makeState({
      logsWipeBytes: 12345,
      onboardingDue: true,
      showTraining: true,
      showGitHubOnboarding: true,
      loggingConsentSeen: false,
      resumePending: true,
    })
    expect(pickBootGate(state)).toBe('logsWipe')
  })

  it('shows only the harness when it stacks with pending consent (VM finding #1)', () => {
    expect(pickBootGate(makeState({ onboardingDue: true, loggingConsentSeen: false }))).toBe('onboarding')
  })

  it('the harness outranks training, GitHub onboarding and resume', () => {
    const state = makeState({
      onboardingDue: true,
      showTraining: true,
      showGitHubOnboarding: true,
      resumePending: true,
    })
    expect(pickBootGate(state)).toBe('onboarding')
  })

  it('the resume prompt never paints alongside the release notes (2026-08-21)', () => {
    // The reported defect: a launch showed the full-screen notes, the resume
    // prompt and the Sentinel panel at once. Resume was outside the chain
    // entirely, gated only on "not the onboarding harness" — and the notes
    // were their own separate gate, so that guard did not cover them. Now the
    // notes ARE the harness, and resume is a gate below it.
    expect(pickBootGate(makeState({ onboardingDue: true, resumePending: true }))).toBe('onboarding')
  })

  it('resume shows once every gate above it is resolved', () => {
    expect(pickBootGate(makeState({ resumePending: true }))).toBe('resume')
  })

  it('resume does not wait for the release notes or the GitHub page (#825: the sessions come first, then the notes)', () => {
    // The timers' flash guard (a due-but-not-yet-armed surface) moved below the restore. The notes' run is armed before the saved sessions are read;
    // the GitHub page's config comes after them, and App's effect for that page waits while a restore is offered or under way
    // (restore-run-wiring.test.ts), so the offer is never swapped out from under the user.
    expect(pickBootGate(makeState({ resumePending: true, whatsNewDue: true }))).toBe('resume')
    expect(pickBootGate(makeState({ resumePending: true, githubOnboardingDue: true }))).toBe('resume')
  })

  // [host] PR 4 VM final: nothing opens the tour by itself any more (the
  // onboarding page replaced its auto-open, ba6b0df9, 2026-08-21), so a tour
  // card the user has not seen must hold no gate below it. It held them all
  // (trainingDue in the *Due short-circuit): a boot whose tour version read as
  // older than a card never showed the resume prompt, the consent notice, the
  // Codex question, the Multi Spawn page or Hello Codex.
  it('an unseen tour card holds nothing below it: every gate takes its turn', () => {
    const unseen = { trainingDue: true } as unknown as Partial<BootGateState>
    expect(pickBootGate(makeState({ ...unseen, resumePending: true }))).toBe('resume')
    expect(pickBootGate(makeState({ ...unseen, loggingConsentSeen: false }))).toBe('loggingConsent')
    expect(pickBootGate(makeState({ ...unseen, codexReconfirmDue: true }))).toBe('codexReconfirm')
    expect(pickBootGate(makeState({ ...unseen, multiSpawnIntroDue: true }))).toBe('multiSpawnIntro')
    expect(pickBootGate(makeState({ ...unseen, helloCodexOpen: true }))).toBe('helloCodex')
  })

  it('[host] App feeds the chain no tour-due input, and the GitHub page does not wait on the tour either', () => {
    const app = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'renderer', 'App.tsx'), 'utf8')
    expect(app).not.toMatch(/trainingDue/)
    expect(app).not.toMatch(/shouldShowTraining\(\)|isFirstInstall\(\)/)
  })

  it('the one-time consent notice goes before the every-boot resume prompt', () => {
    expect(pickBootGate(makeState({ resumePending: true, loggingConsentSeen: false }))).toBe('loggingConsent')
  })

  it('training outranks GitHub onboarding', () => {
    expect(pickBootGate(makeState({ showTraining: true, showGitHubOnboarding: true }))).toBe('training')
  })

  it('help-mode tour (showTrainingAll) counts as the training gate', () => {
    expect(pickBootGate(makeState({ showTraining: true, showTrainingAll: true }))).toBe('training')
  })

  it('GitHub onboarding shows when nothing above it is pending', () => {
    expect(pickBootGate(makeState({ showGitHubOnboarding: true, loggingConsentSeen: false }))).toBe('githubOnboarding')
  })

  it('logging consent shows only when every other gate is resolved', () => {
    expect(pickBootGate(makeState({ loggingConsentSeen: false }))).toBe('loggingConsent')
  })

  it('the indexing notice decides how a session starts, so it is not held for the release notes or the GitHub page (#825)', () => {
    expect(pickBootGate(makeState({ loggingConsentSeen: false, whatsNewDue: true }))).toBe('loggingConsent')
    expect(pickBootGate(makeState({ loggingConsentSeen: false, githubOnboardingDue: true }))).toBe('loggingConsent')
  })

  it('returns null when every gate is seen or resolved', () => {
    expect(pickBootGate(makeState())).toBeNull()
  })
})

/**
 * The Allow Multi Spawn startup page (phase 5) is the LAST gate, and the two
 * things it waits for are the two halves of its own correctness: it is the
 * second page of one upgrade story (release notes first), and its per-row copy
 * counts are read from the sessions the resume prompt has just brought back.
 */
describe('pickBootGate — the Multi Spawn startup page', () => {
  it('waits while the release notes are still due (not yet armed)', () => {
    // whatsNewDue stays true until the harness stamps on close. The page must
    // not paint in the gap between the launch decision and the harness opening.
    expect(pickBootGate(makeState({ multiSpawnIntroDue: true, whatsNewDue: true }))).toBeNull()
  })

  it('waits while the release-notes harness is actually on screen', () => {
    expect(pickBootGate(makeState({ multiSpawnIntroDue: true, onboardingDue: true, whatsNewDue: true }))).toBe('onboarding')
  })

  it('shows on the SAME start, the moment the notes are dismissed', () => {
    // Dismissal stamps lastSeenVersion (whatsNewDue -> false) and clears the
    // notes-only arm (onboardingDue -> false). Nothing else has to happen: the
    // page is due on this launch, not the next one.
    expect(pickBootGate(makeState({ multiSpawnIntroDue: true }))).toBe('multiSpawnIntro')
  })

  it('waits behind the resume prompt — its counts come from what resumes', () => {
    expect(pickBootGate(makeState({ multiSpawnIntroDue: true, resumePending: true }))).toBe('resume')
  })

  it('waits behind the one-time consent notice too', () => {
    expect(pickBootGate(makeState({ multiSpawnIntroDue: true, loggingConsentSeen: false }))).toBe('loggingConsent')
  })

  it('is absent === false, like the other optional gates', () => {
    const { multiSpawnIntroDue, ...withoutIt } = makeState({ multiSpawnIntroDue: true })
    expect(multiSpawnIntroDue).toBe(true)
    expect(pickBootGate(withoutIt as BootGateState)).toBeNull()
  })
})

/**
 * WP2 commit 6f: the Codex introduction's one-time takeover takes the LAST
 * turn. It must never cover a running setup, so it waits for every gate above
 * it, the `*Due` waits included. App asks this chain whether the takeover
 * would be next (helloCodexOpen: true) before it latches it open.
 */
describe('pickBootGate: the Codex introduction takeover', () => {
  it('takes its turn when nothing else is up', () => {
    expect(pickBootGate(makeState({ helloCodexOpen: true }))).toBe('helloCodex')
  })

  it('waits for every gate above it, the Multi Spawn page included', () => {
    for (const over of [
      { onboardingDue: true }, { showTraining: true }, { tourActive: true }, { showGuidedConfig: true },
      { showGitHubOnboarding: true }, { codexReconfirmDue: true }, { loggingConsentSeen: false }, { resumePending: true }, { multiSpawnIntroDue: true },
      { codexReplaceDue: true },
    ] as Partial<BootGateState>[]) {
      const gate = pickBootGate(makeState({ helloCodexOpen: true, ...over }))
      expect(gate, JSON.stringify(over)).not.toBe('helloCodex')
      expect(gate, JSON.stringify(over)).not.toBeNull()
    }
  })

  it('waits while a gate above it is still due but not yet up', () => {
    for (const over of [{ whatsNewDue: true }, { githubOnboardingDue: true }] as Partial<BootGateState>[]) {
      expect(pickBootGate(makeState({ helloCodexOpen: true, ...over })), JSON.stringify(over)).toBeNull()
    }
  })

  it('is absent === false, like the other optional gates', () => {
    expect(pickBootGate(makeState())).toBeNull()
  })
})

/**
 * O5 (owner-agreed 2026-10-11): "Replace this sign-in with a Codex account",
 * shown once to a 2.1.1-beta.2 user who chose the Codex sign-in already on
 * this computer. Armed from the first accounts snapshot of a start, which can
 * land after a page below the notes is already showing, so it sits after
 * every surface it could otherwise take the screen from, and before the
 * Codex introduction (which then follows it).
 */
describe('pickBootGate: the one-time replace page for the retired Codex sign-in', () => {
  it('takes its turn when nothing else is up', () => {
    expect(pickBootGate(makeState({ codexReplaceDue: true }))).toBe('codexReplace')
  })

  it('waits for every gate above it, the resume prompt and the Multi Spawn page included', () => {
    for (const over of [
      { onboardingDue: true }, { showTraining: true }, { tourActive: true }, { showGuidedConfig: true },
      { showGitHubOnboarding: true }, { codexReconfirmDue: true }, { loggingConsentSeen: false }, { resumePending: true }, { multiSpawnIntroDue: true },
    ] as Partial<BootGateState>[]) {
      const gate = pickBootGate(makeState({ codexReplaceDue: true, ...over }))
      expect(gate, JSON.stringify(over)).not.toBe('codexReplace')
      expect(gate, JSON.stringify(over)).not.toBeNull()
    }
    for (const over of [{ whatsNewDue: true }, { githubOnboardingDue: true }] as Partial<BootGateState>[]) {
      expect(pickBootGate(makeState({ codexReplaceDue: true, ...over })), JSON.stringify(over)).toBeNull()
    }
  })

  it('comes before the Codex introduction, which follows once it is left', () => {
    expect(pickBootGate(makeState({ codexReplaceDue: true, helloCodexOpen: true }))).toBe('codexReplace')
    expect(pickBootGate(makeState({ codexReplaceDue: false, helloCodexOpen: true }))).toBe('helloCodex')
  })

  it('holds the launch confirmations back while it is up, like every gate but the resume offer', async () => {
    const { launchDialogsSuppressed } = await import('../../../src/renderer/utils/bootGates')
    expect(launchDialogsSuppressed('codexReplace')).toBe(true)
  })
})

/**
 * 2.1.3-beta.42 (WAIT42 PR 7, #825): every session back behind one cover, and the sessions come BEFORE the release notes. The chain after the change:
 *   logsWipe, the pages that decide how a session starts (the first-run set-up, the Codex sign-in page, a machines page an upgrade still has to ask),
 *   the pages a user opened, the Codex question, the indexing notice, THEN restoring (an unasked run, or one under way), THEN resume (the prompt),
 *   THEN the release notes, THEN the one-time pages (the `*Due` short-circuit sits here), THEN the Codex pages.
 * `restoring` is the run's turn and the Restoring cover; `onboardingBehind` marks the harness run that only brings the release notes (it waits).
 */
describe('pickBootGate: the restoring turn and the resume turn come before the release notes (#825)', () => {
  const T = (over: Partial<BootGateState>): BootGateState => makeState(over)
  const r = (o: Record<string, boolean>): Partial<BootGateState> => o as Partial<BootGateState>

  it('a run due or under way is the restoring turn, and it stands before the prompt for the rest', () => {
    expect(pickBootGate(T(r({ restoring: true })))).toBe('restoring')
    expect(pickBootGate(T(r({ restoring: true, resumePending: true })))).toBe('restoring')
    expect(pickBootGate(T({ resumePending: true }))).toBe('resume')
  })

  it('the release notes wait behind it, and so does the prompt: the sessions first, then the notes', () => {
    const notes = r({ onboardingDue: true, onboardingBehind: true, whatsNewDue: true })
    expect(pickBootGate(T({ ...notes, ...r({ restoring: true }) }))).toBe('restoring')
    expect(pickBootGate(T({ ...notes, resumePending: true }))).toBe('resume')
    expect(pickBootGate(T(notes))).toBe('onboarding')
  })

  it('a flag that is due but not armed yet (the release notes, the GitHub page) holds neither the run nor the prompt, and still holds the pages below', () => {
    expect(pickBootGate(T({ ...r({ restoring: true }), whatsNewDue: true, githubOnboardingDue: true }))).toBe('restoring')
    expect(pickBootGate(T({ resumePending: true, whatsNewDue: true }))).toBe('resume')
    expect(pickBootGate(T({ multiSpawnIntroDue: true, whatsNewDue: true }))).toBeNull()
    expect(pickBootGate(T({ codexReplaceDue: true, githubOnboardingDue: true }))).toBeNull()
  })

  it('what decides how a session starts stays ahead of it: the first-run set-up, the Codex question and its sign-in page, the indexing notice, the delete of old transcripts', () => {
    expect(pickBootGate(T(r({ restoring: true, logsWipeBytes: 10 } as never)))).toBe('logsWipe')
    expect(pickBootGate(T(r({ restoring: true, onboardingDue: true })))).toBe('onboarding')
    expect(pickBootGate(T(r({ restoring: true, codexReconfirmDue: true })))).toBe('codexReconfirm')
    expect(pickBootGate(T(r({ restoring: true, loggingConsentSeen: false })))).toBe('loggingConsent')
    expect(pickBootGate(T({ resumePending: true, codexReconfirmDue: true }))).toBe('codexReconfirm')
    expect(pickBootGate(T({ resumePending: true, loggingConsentSeen: false }))).toBe('loggingConsent')
  })

  it('the Codex question comes before the release notes now, so it is not held for them', () => {
    expect(pickBootGate(T(r({ codexReconfirmDue: true, whatsNewDue: true })))).toBe('codexReconfirm')
    expect(pickBootGate(T(r({ codexReconfirmDue: true, onboardingDue: true, onboardingBehind: true })))).toBe('codexReconfirm')
  })

  it('the pages a user opened keep their turn ahead of the run (nothing opens one under the cover)', () => {
    expect(pickBootGate(T(r({ restoring: true, tourActive: true })))).toBe('guidedTour')
    expect(pickBootGate(T(r({ restoring: true, showGuidedConfig: true })))).toBe('guidedConfig')
    expect(pickBootGate(T(r({ restoring: true, showTraining: true })))).toBe('training')
    expect(pickBootGate(T(r({ restoring: true, showGitHubOnboarding: true })))).toBe('githubOnboarding')
  })

  it('an upgrade with machines still to set up shows its notes first, whole: that run is not behind', () => {
    // The machines page is one page of the notes' run, so the run stays ahead of the sessions (onboardingBehind false).
    expect(pickBootGate(T(r({ onboardingDue: true, restoring: true })))).toBe('onboarding')
    expect(pickBootGate(T(r({ onboardingDue: true, resumePending: true })))).toBe('onboarding')
  })

  it('what follows takes its turn after the sessions: the notes, then the Multi Spawn page, the Codex replace page and the Codex introduction', () => {
    expect(pickBootGate(T(r({ onboardingDue: true, onboardingBehind: true })))).toBe('onboarding')
    expect(pickBootGate(T(r({ multiSpawnIntroDue: true })))).toBe('multiSpawnIntro')
    expect(pickBootGate(T(r({ restoring: true, multiSpawnIntroDue: true, codexReplaceDue: true, helloCodexOpen: true })))).toBe('restoring')
    expect(pickBootGate(T(r({ resumePending: true, multiSpawnIntroDue: true })))).toBe('resume')
  })

  it('until the start-up load of the saved sessions has answered, the release notes are not drawn: a restore may still come first', () => {
    const notes = r({ onboardingDue: true, onboardingBehind: true, whatsNewDue: true, savedSessionsUnread: true })
    expect(pickBootGate(T(notes))).toBeNull()
    expect(pickBootGate(T({ ...notes, resumePending: true }))).toBe('resume')
    expect(pickBootGate(T({ ...notes, ...r({ restoring: true }) }))).toBe('restoring')
    // The load over (read, failed, or given up on): the notes take their turn.
    expect(pickBootGate(T({ ...notes, ...r({ savedSessionsUnread: false }) }))).toBe('onboarding')
    // Nothing else waits for the load: what decides how a session starts, and a run that is not behind (the first-run set-up, a machines page).
    expect(pickBootGate(T({ ...notes, codexReconfirmDue: true }))).toBe('codexReconfirm')
    expect(pickBootGate(T(r({ onboardingDue: true, savedSessionsUnread: true })))).toBe('onboarding')
  })

  it('both are absent === false, like the other optional gates', () => {
    expect(pickBootGate(T({}))).toBeNull()
  })
})

describe('launchDialogsSuppressed: the new turn holds the launch dialogs, the prompt does not (#825)', () => {
  it('held while the cover is up, shown after it; the Resume offer still lets them through, as before', async () => {
    const { launchDialogsSuppressed } = await import('../../../src/renderer/utils/bootGates')
    expect(launchDialogsSuppressed('restoring' as never)).toBe(true)
    expect(launchDialogsSuppressed('resume')).toBe(false)
    expect(launchDialogsSuppressed(null)).toBe(false)
    for (const gate of ['logsWipe', 'onboarding', 'training', 'guidedTour', 'guidedConfig', 'githubOnboarding', 'codexReconfirm', 'loggingConsent', 'multiSpawnIntro', 'codexReplace', 'helloCodex'] as const) {
      expect(launchDialogsSuppressed(gate), gate).toBe(true)
    }
  })
})

// 2.1.3-beta.42 (#825): the tab in front is not told it is shown while a page is due and about to cover it.
describe('a page that is due and not yet drawn', () => {
  const due = (s: BootGateState): boolean => pageDueNotDrawn(pickBootGate(s), s)

  it('the GitHub page before its own timer opens it: no turn, and a page due; drawn, it has the turn; dismissed, neither', () => {
    const waiting = makeState({ githubOnboardingDue: true })
    expect(pickBootGate(waiting)).toBeNull()
    expect(due(waiting)).toBe(true)
    const drawn = makeState({ githubOnboardingDue: true, showGitHubOnboarding: true })
    expect(pickBootGate(drawn)).toBe('githubOnboarding')
    expect(due(drawn)).toBe(false)
    expect(due(makeState())).toBe(false)
  })

  it('the release notes before they are armed: a page due too; under another turn (the resume prompt) nothing is added', () => {
    expect(due(makeState({ whatsNewDue: true }))).toBe(true)
    expect(due(makeState({ whatsNewDue: true, resumePending: true }))).toBe(false)
  })

  it('the Codex introduction before its host opens it: due, its gates clear and not open yet: a page due too', () => {
    const clear = makeState()
    const intro = (s: BootGateState, at: { due: boolean; open: boolean }) => pageDueNotDrawn(pickBootGate(s), s, { ...at, gatesClear: bootChain(s).helloCodexGatesClear })
    expect(intro(clear, { due: true, open: false })).toBe(true)
    // Not due, or already open (it has the turn), or behind a page above it: it is not coming.
    expect(intro(clear, { due: false, open: false })).toBe(false)
    expect(intro(makeState({ helloCodexOpen: true }), { due: true, open: true })).toBe(false)
    expect(intro(makeState({ resumePending: true }), { due: true, open: false })).toBe(false)
  })
})
