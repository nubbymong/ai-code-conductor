import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useSettingsStore } from '../stores/settingsStore'
import { DialogOverlay, DialogPanel, DialogHeader, DialogBody, DialogFooter, DialogButton, useDialogEscape } from './ui/Dialog'
import { useConfigHealthStore } from '../stores/configHealthStore'
import { retryFailedConfigSaves } from '../utils/config-saver'
import { ViewType } from '../types/views'
import MultiAccountStatusline from './MultiAccountStatusline'
import { useRegionTypography } from '../hooks/useTypography'
import { formatInstalledVersion, formatUpdateOffer } from '../utils/versionLabel'
import { useClaudeOff } from '../lib/claudeOff'
import { claudeCodeInstallCommand } from '../utils/claudeInstallCommand'
import type { InstallRecipeView, PathHintView } from '../../shared/providers'
import { providerAccountActions } from '../stores/providerAccountsStore'
import { InstallRecipeList, afterInstallMessage, type RunnableRecipe } from '../onboarding/InstallRecipeList'
import { PathHintNotice, cliHelpLooksText, pathHintIsNote } from '../onboarding/PathHintNotice'
import { openInstallTab, useInstallTabRunning, type InstallTab } from '../utils/installTab'
import { updateCheckResultFrom } from '../../shared/update-check'

/** The CLI dot's poll, and how long after a first "not found" the bar asks
 *  again before it shows red (the first answer after a start can be false
 *  for a Claude Code that is installed). */
const CLI_POLL_MS = 30_000
const CLI_CONFIRM_MS = 2_000

/** What cli:check answered: a boolean is an answer; anything else (null: main
 *  could not tell) is none, so the dot keeps what it shows and the next poll
 *  asks again. Never read as a found, and never as a not found. */
function booleanOrNull(v: unknown): boolean | null {
  return typeof v === 'boolean' ? v : null
}

/** Where the confirmation says the line runs. */
const CONFIRM_WHERE = 'Run this in a new terminal tab? It types the line below, and the app checks again when the command ends.'

declare const __BUILD_TIME__: string
declare const __APP_VERSION__: string

/** The version main's last update check offered, prerelease part kept; null
 *  when it names none or cannot be asked (the pill's title then says only
 *  "Update available", as before). */
async function readOfferedVersion(): Promise<string | null> {
  try { return (await window.electronAPI.update.getVersion()) || null } catch { return null }
}

interface BottomBarProps {
  currentView: ViewType
  onViewChange: (v: ViewType) => void
  /** Optional graceful update path. When provided, the Update pill defers to
   *  it (App routes through a "save sessions, then restart" close dialog).
   *  Falls back to a direct install + restart when omitted. */
  onUpdateRequested?: () => void
}

// Slim global runtime footer (v2 shell, UAT R2). Pinned full-width at the very
// bottom of <main>. One left-aligned band:
//   CLI status dot + "CLI" + version + Beta pill + Update pill
// The per-session telemetry and the Mode/Model/Compact/Restart controls moved
// up into SessionStatusStrip (above the command rows). The Update pill is now
// the single update affordance -- the big green sidebar toast was removed -- so
// it gently pulses while an update is available. The CLI poll and the
// "CLI not found" help modal stay here so no CLI affordance is lost. The help
// lists main's own Claude Code install commands, Anthropic's native installer
// first, each with Run it for me and Copy (owner decision D2, 2026-10-10;
// ADR-024); when the install tab ends, and on Check again, the app asks main to
// check again (which brings its PATH up to date first) and reads the CLI.
export default function BottomBar({ currentView, onViewChange, onUpdateRequested }: BottomBarProps) {
  void currentView
  const channel = useSettingsStore((s) => s.settings.updateChannel)
  const failedSaveKeys = useConfigHealthStore((s) => s.failedKeys)
  // Status-bars region scale/family (Font & Size page) governs this footer and
  // the multi-account cluster nested inside it.
  const statusType = useRegionTypography('status')

  // The CLI dot's three states (2.1.3-beta.40, CLIC40): null is Checking, from
  // mount until a settled answer; true is found; false is not found, the only
  // state in which the press opens the help. `cliShown` is the same value
  // for the poll below, which must read what the dot shows now.
  const [cliAvailable, setCliAvailable] = useState<boolean | null>(null)
  const cliShown = useRef<boolean | null>(null)
  // How many times a found has been shown (by a poll, a confirm or Check
  // again). Once a true was shown after a first false began to wait, the
  // confirm's own false came after that true: it is a new first false, not
  // the second of two.
  const trueShown = useRef(0)
  const showCli = useCallback((v: boolean | null) => {
    cliShown.current = v
    if (v === true) trueShown.current += 1
    setCliAvailable(v)
  }, [])
  // The beat rests (a still grey dot, still Checking) once two polls in a row
  // heard nothing: a check that is not answering is not a check that is running.
  const [cliResting, setCliResting] = useState(false)
  // Every ask of cli:check is numbered as it is sent, and an answer is used
  // only when no ask sent after it has answered already: a confirm still out
  // when a newer poll settles, or a Check again that overtakes an older poll,
  // never writes its older answer over the newer one.
  const askSeq = useRef(0)
  const answeredSeq = useRef(0)
  const freshAnswer = useCallback((n: number): boolean => {
    if (n < answeredSeq.current) return false
    answeredSeq.current = n
    return true
  }, [])
  const [updateAvailable, setUpdateAvailable] = useState(false)
  // The version the update check offers, prerelease part kept, for the Update
  // pill's title; null until main names one.
  const [offeredVersion, setOfferedVersion] = useState<string | null>(null)
  const [showCliHelp, setShowCliHelp] = useState(false)

  // Escape is the third way out of the CLI help modal (Close and Check again are
  // the other two); only armed while it is open.
  const closeCliHelp = useCallback(() => setShowCliHelp(false), [])
  useDialogEscape(closeCliHelp, showCliHelp)

  // Main's install commands for Claude Code, read each time the help opens
  // (null: main could not give them; the npm command is shown to copy).
  const [recipes, setRecipes] = useState<InstallRecipeView[] | null | undefined>(undefined)
  useEffect(() => {
    if (!showCliHelp) return
    let live = true
    void providerAccountActions.installRecipes('claude').then((r) => { if (live) setRecipes(r) })
    return () => { live = false }
  }, [showCliHelp])
  // The install tab the help opened (one at a time), what the last check
  // after it, or after Check again, found, and whether a check is running.
  const [tab, setTab] = useState<InstallTab | null>(null)
  const tabRunning = useInstallTabRunning(tab)
  const [stillMissing, setStillMissing] = useState<null | 'ended' | 'checked'>(null)
  const [pathHint, setPathHint] = useState<PathHintView | undefined>(undefined)
  const [rechecking, setRechecking] = useState(false)
  const [copied, setCopied] = useState(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  // Main checks again (bringing its PATH up to date first), then the CLI is
  // read. Still missing after the install tab ended: the help opens again
  // (it closed when the tab opened), so what to do is in front of the user.
  const recheck = async (after: 'ended' | 'checked') => {
    setRechecking(true)
    const r = await providerAccountActions.discover('claude')
    const n = ++askSeq.current
    // A check that throws is not an answer (not a "not found"): the dot keeps
    // its last answer and the help says nothing new. A false that is an answer
    // is settled at once, for the user asked for it, or the install they ran
    // just ended and main brought its PATH up to date first (discover above):
    // neither is the first look at a start that the poll confirms.
    let found: boolean | null = null
    try { found = booleanOrNull(await window.electronAPI.cli.check()) } catch { found = null }
    if (!mounted.current) return
    setRechecking(false)
    // An answer a newer ask has overtaken is dropped whole: it neither shows on
    // the dot nor opens or closes the help (the dot and the help say one thing).
    if (found === null || !freshAnswer(n)) return
    showCli(found)
    setStillMissing(found ? null : after)
    setPathHint(!found && r.ok ? r.pathHint : undefined)
    if (found) setShowCliHelp(false)
    else if (after === 'ended') setShowCliHelp(true)
  }
  const runInstall = (recipe: RunnableRecipe) => {
    if (tabRunning) return
    setShowCliHelp(false)
    setStillMissing(null)
    setTab(openInstallTab({ label: 'Install Claude Code', runLine: recipe.runLine, show: true, onEnded: () => { void recheck('ended') } }))
  }
  const listed = Array.isArray(recipes) && recipes.some((r) => r.purpose === 'install')
  // What main said helps, once a check after an install or Check again still
  // found nothing. A hint that says what helps (the folder off PATH, a
  // restart) leads the help in place of the still-not-found line and the
  // install commands; a restart that only may help (pathHintIsNote) is a note:
  // the line and the commands stay and the note follows them. While a check
  // runs, a notice that takes the line's place stays, so no install command
  // shows for a moment; only a note goes.
  const shownHint = stillMissing && (!rechecking || !pathHintIsNote(pathHint)) ? pathHint : undefined
  const hintReplacesLine = !!shownHint && !pathHintIsNote(shownHint)
  const hintNotice = shownHint && (
    <PathHintNotice
      hint={shownHint}
      toolName="Claude Code"
      providerId="claude"
      testIdPrefix="bottombar"
      onAdded={(r) => {
        // Windows did not announce the change: the help stays, with the sentence that says to open the app again.
        if (r.pathHint?.kind === 'restart') setPathHint(r.pathHint)
        else void recheck('checked')
      }}
    />
  )

  // Claude Code switched off in Settings, Accounts: there is no Claude CLI
  // to watch, so the indicator is absent, as the bar treats any feature that
  // is not in use (no Beta pill off the beta channel, no Update pill without
  // an update), rather than a red "not found" every 30 s.
  const claudeOff = useClaudeOff()

  // Ported from StatusBar: initial check + 30s poll. Keeps the CLI dot live
  // so the user notices if claude drops off PATH mid-session.
  //
  // The dot never starts red (2.1.3-beta.40, CLIC40). At a start with tabs to
  // bring back the first answer can be false for a Claude Code that is
  // installed: main's PATH is not yet read from the registry (main now waits
  // for that, cli-handlers.ts). So a false is not settled the first time: the
  // dot shows Checking, or stays as it was, and the bar asks again after
  // CLI_CONFIRM_MS. A poll turns the dot red only after two falses in a row:
  // the confirm's false counts as the second only when no true was shown
  // since the first began to wait (trueShown); a true shown in between, by a
  // poll or by Check again, makes it one false after a true, and the bar
  // starts the wait again. A true is settled at once. A check that throws, or
  // that main answers null because it could not tell (the PowerShell profile
  // or the login shell gave none), is not an answer: Checking before any, the
  // last answer after, and the next poll asks again. Red that is
  // already shown needs no confirm. Each ask is numbered when it is sent
  // (askSeq) and an answer older than one already used is dropped
  // (freshAnswer). The one false that is not confirmed here is Check again's
  // in the help (recheck): the user asked for it, so it is settled at once.
  useEffect(() => {
    if (claudeOff) return
    let live = true
    let confirm: ReturnType<typeof setTimeout> | null = null
    // Whether any answer came since the last poll began, and how many polls in
    // a row began with none (two rest the beat).
    let heard = false
    let silent = 0
    // A fresh check starts at Checking, not at the answer of before.
    showCli(null)
    setCliResting(false)
    const ask = async (): Promise<{ n: number; answer: boolean | null }> => {
      const n = ++askSeq.current
      let answer: boolean | null = null
      try { answer = booleanOrNull(await window.electronAPI.cli.check()) } catch { answer = null }
      if (live && answer !== null) { heard = true; silent = 0; setCliResting(false) }
      return { n, answer }
    }
    const cancelConfirm = (): void => {
      if (confirm !== null) clearTimeout(confirm)
      confirm = null
    }
    // A first false: ask once more shortly. The count of trues shown is taken
    // now; if it has moved when the confirm answers false, that false came
    // after a true and is a new first false, not the second of two.
    const startConfirm = (): void => {
      cancelConfirm()
      const trueAtFirstFalse = trueShown.current
      confirm = setTimeout(() => {
        confirm = null
        void ask().then(({ n: n2, answer: second }) => {
          if (!live || second === null || !freshAnswer(n2)) return
          if (second === false && cliShown.current !== false && trueShown.current !== trueAtFirstFalse) {
            startConfirm()
            return
          }
          showCli(second)
        })
      }, CLI_CONFIRM_MS)
    }
    const poll = async (): Promise<void> => {
      const { n, answer: first } = await ask()
      if (!live || first === null || !freshAnswer(n)) return
      if (first || cliShown.current === false) {
        // Found, or not found again while red: nothing to confirm.
        cancelConfirm()
        showCli(first)
        return
      }
      // Not found, not yet settled.
      startConfirm()
    }
    void poll()
    const interval = setInterval(() => {
      if (heard) silent = 0
      else if (++silent >= 2) setCliResting(true)
      heard = false
      void poll()
    }, CLI_POLL_MS)
    return () => {
      live = false
      cancelConfirm()
      clearInterval(interval)
    }
  }, [claudeOff, showCli, freshAnswer])

  // Update availability: check on mount, then re-check on a 30-min interval and
  // when the window regains focus (debounced to <=1/5min). Without this the
  // pill only appeared after a manual restart, so a release cut while the app
  // is open went unnoticed. Each check is a single cheap GitHub release call.
  //
  // It also checks once more whenever the saved update channel changes:
  // the user picks a channel on the Review page or in
  // Settings, and without this the pill missed a waiting release on the new
  // channel until the next 30-min check. (The first
  // check already runs on the build's channel, not a stable default.) The new
  // check reads the new channel: updateSettings sends the save before this
  // effect runs, and main writes it before it answers the check. A check
  // still out on the old channel is ignored when it answers
  // (`live`), so it cannot hide the new channel's offer.
  useEffect(() => {
    const UPDATE_INTERVAL_MS = 30 * 60 * 1000
    const FOCUS_DEBOUNCE_MS = 5 * 60 * 1000
    let lastCheckedAt = 0
    let live = true
    const runCheck = () => {
      lastCheckedAt = Date.now()
      // Only `available` shows the pill (2.1.3-beta.36): none, failed and any
      // answer of another shape (updateCheckResultFrom) hide it.
      window.electronAPI.update.check().then((answer: unknown) => {
        if (!live) return
        const available = updateCheckResultFrom(answer).state === 'available'
        setUpdateAvailable(available)
        if (!available) { setOfferedVersion(null); return }
        void readOfferedVersion().then((v) => { if (live) setOfferedVersion(v) })
      })
    }
    runCheck()
    const interval = setInterval(runCheck, UPDATE_INTERVAL_MS)
    const onFocus = () => {
      if (Date.now() - lastCheckedAt >= FOCUS_DEBOUNCE_MS) runCheck()
    }
    window.addEventListener('focus', onFocus)
    const off = window.electronAPI.update.onAvailable((available: boolean) => {
      setUpdateAvailable(available)
      if (!available) setOfferedVersion(null)
    })
    return () => {
      live = false
      clearInterval(interval)
      window.removeEventListener('focus', onFocus)
      off()
    }
  }, [channel])

  // One fixed height (2.1.3-beta.33, lane V3; the Fable review of beta.32,
  // finding 15): the bar never grows, so it never takes height from the
  // terminal. The account cluster is one row that folds what does not fit
  // behind "+N" (MultiAccountStatusline, FOOTER_MAX_ROWS). It grew to fit a
  // wrapped second row before (min-h-7), which moved the pane by ~33px.
  return (
    <div
      className="h-7 shrink-0 flex items-center gap-3 px-3 text-xs border-t"
      data-testid="bottom-bar"
      style={{ background: 'var(--surface-chrome)', color: 'var(--text-on-chrome)', borderColor: 'var(--border-subtle)', ...statusType }}
    >
      {/* Runtime band */}
      <div className="flex items-center gap-3 shrink-0">
        {!claudeOff && (
          <>
            <button
              className="flex items-center gap-1.5 focus-ring rounded"
              title={cliAvailable ? 'Claude CLI available' : cliAvailable === false ? 'Claude CLI not found -- click for help' : 'Checking CLI'}
              // The state in the name in all three (the visible word stays CLI),
              // busy while Checking, and not actionable unless red; still
              // focusable, so the name and the tooltip reach a keyboard.
              aria-label={cliAvailable == null ? 'Checking CLI' : cliAvailable ? 'Claude CLI available' : 'Claude CLI not found'}
              aria-busy={cliAvailable == null ? true : undefined}
              aria-disabled={cliAvailable !== false}
              onClick={() => { if (cliAvailable === false) setShowCliHelp(true) }}
              data-testid="bottom-bar-cli"
              data-cli-state={cliAvailable == null ? 'checking' : cliAvailable ? 'found' : 'missing'}
            >
              {/* Checking: the grey dot the app draws for "not known yet" (a
                  ring is its "off"), on the Machines host-check beat
                  (styles.css .rr-host-check; still under reduced motion, at
                  rest without focus, paused while the window is hidden, and
                  at rest after two polls with no answer). Found and not found:
                  the solid dots. */}
              <span
                className={cliAvailable == null && !cliResting ? 'rr-host-check w-1.5 h-1.5 rounded-full' : 'w-1.5 h-1.5 rounded-full'}
                style={{ background: cliAvailable == null ? 'var(--text-muted)' : cliAvailable ? 'var(--status-success)' : 'var(--status-danger)' }}
                data-testid="bottom-bar-cli-dot"
              />
              <span className={cliAvailable === false ? 'text-red' : ''}>CLI</span>
            </button>
            {/* A settled not-found, said once to a screen reader (the one moment
                the user must act); empty otherwise, and out of sight: nothing
                else is written on the bar. */}
            <span className="sr-only" role="status" data-testid="bottom-bar-cli-status">{cliAvailable === false ? 'Claude CLI not found' : ''}</span>
          </>
        )}
        <span title={`Built: ${__BUILD_TIME__}`} className="tabular-nums" style={{ color: 'var(--text-muted)' }}>v{__APP_VERSION__}</span>
        {channel === 'beta' && (
          <button
            onClick={() => onViewChange('settings')}
            className="px-1.5 py-px rounded-full text-[10px] font-medium focus-ring"
            style={{ color: 'var(--brand)', background: 'color-mix(in srgb, var(--brand) 15%, transparent)' }}
            title="Beta channel -- change in Settings"
          >
            Beta
          </button>
        )}
        {/* Ask Conductor deliberately has NO button here (user call 2026-08-21:
            "why do we have two ask conductor buttons — we dont need the one on
            the bottom bar"). The Ask Conductor card at the foot of the sidebar is the
            entry point: it is the one that shows whether a session is already
            open, and two controls for one thing in the same corner of the
            window read as two different things. The Feature Guide and Discuss
            on a tip still route to the same place. */}
        {updateAvailable && (
          <button
            onClick={() => { if (onUpdateRequested) onUpdateRequested(); else void Promise.resolve(window.electronAPI.update.installAndRestart()).catch((e: unknown) => console.error('[update] install failed:', e)) }}
            className="footer-update-pulse px-1.5 py-px rounded-full text-[10px] font-medium focus-ring"
            style={{ color: 'var(--status-success)', background: 'color-mix(in srgb, var(--status-success) 15%, transparent)' }}
            title={`${formatUpdateOffer(offeredVersion)} -- you're on ${formatInstalledVersion(__APP_VERSION__, channel)} -- click to install and restart`}
          >
            Update
          </button>
        )}
        {failedSaveKeys.length > 0 && (
          <button
            onClick={() => { void retryFailedConfigSaves() }}
            className="px-1.5 py-px rounded-full text-[10px] font-medium focus-ring"
            style={{ color: 'var(--status-danger)', background: 'color-mix(in srgb, var(--status-danger) 15%, transparent)' }}
            title={`Could not save to disk: ${failedSaveKeys.join(', ')} -- recent changes are not persisted. Click to retry.`}
          >
            Save failed
          </button>
        )}
      </div>

      {/* Multi-account usage readout, centred along the footer (Bug 3). Renders
          only when >=2 accounts are live (else null). The flex-1 spacer centres
          it in the space to the right of the runtime band. Pure render over
          session-store data. */}
      {/* No overflow-hidden here. It used to clip the cluster, which is what
          cut the leading account pill in half against the runtime band --
          `justify-center` spills an over-wide child out of BOTH sides, and the
          clip then hid the left one. The cluster's row is centred safely and
          folds what does not fit behind "+N" (lane V3), so it never grows
          downward. */}
      <div className="flex-1 flex justify-center min-w-0">
        <MultiAccountStatusline />
      </div>

      {/* The independent-project disclaimer that used to be pinned bottom-right
          was removed on the owner's call (#383): the app is AI Code Conductor
          now, and the trademark attribution lives in the README. */}

      {/* CLI help modal: the "CLI not found -- click for help" path. */}
      {showCliHelp && (
        <DialogOverlay>
          <DialogPanel width="w-[600px]" className="max-h-[80vh]" labelledBy="bottombar-cli-help-title" testId="bottombar-cli-help">
            <DialogHeader
              titleId="bottombar-cli-help-title"
              title={hintReplacesLine ? 'Claude Code needs one more step' : 'Claude CLI Not Found'}
              subtitle={hintReplacesLine ? undefined : 'AI Code Conductor requires Claude Code CLI to be installed and on your PATH.'}
            />
            <DialogBody>
              <div className="space-y-3 text-sm">
                {hintReplacesLine && hintNotice}
                {hintReplacesLine || recipes === undefined ? null : listed ? (
                  <div className="install-recipes">
                    <InstallRecipeList
                      purpose="install"
                      recipes={recipes}
                      toolName="Claude Code"
                      testIdPrefix="bottombar"
                      confirmWhere={CONFIRM_WHERE}
                      onRun={runInstall}
                      busyReason={tab && tabRunning ? `Already running in the ${tab.label} tab` : undefined}
                    />
                  </div>
                ) : (
                  <div className="rounded p-3" style={{ background: 'var(--surface-overlay)' }}>
                    <div className="font-medium mb-1" style={{ color: 'var(--text-primary)' }}>Install with npm</div>
                    <p className="mb-2" style={{ color: 'var(--text-secondary)' }}>Run this in a terminal (it needs Node.js 22 or later):</p>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 min-w-0 rounded px-2 py-1 font-mono text-xs select-all" style={{ background: 'var(--surface-base)', color: 'var(--brand)' }} data-testid="bottombar-cli-npm-install-command">
                        {claudeCodeInstallCommand(window.electronPlatform)}
                      </code>
                      <DialogButton
                        variant="secondary"
                        className="shrink-0"
                        onClick={() => {
                          void navigator.clipboard?.writeText(claudeCodeInstallCommand(window.electronPlatform)).then(() => {
                            if (!mounted.current) return
                            setCopied(true)
                            setTimeout(() => { if (mounted.current) setCopied(false) }, 1500)
                          }).catch(() => { /* clipboard blocked: the command is selectable */ })
                        }}
                        testId="bottombar-cli-npm-copy"
                      >
                        {copied ? 'Copied' : 'Copy'}
                      </DialogButton>
                    </div>
                  </div>
                )}

                {stillMissing && !rechecking && !hintReplacesLine && (
                  <p className="text-xs" role="status" style={{ color: 'var(--status-warning)' }} data-testid="bottombar-cli-after-install">
                    {afterInstallMessage('Claude Code', { ended: stillMissing === 'ended' })}
                  </p>
                )}
                {!hintReplacesLine && hintNotice}

                {/* A notice in the line's place has just said it is installed. */}
                {!hintReplacesLine && (
                  <div className="rounded p-3" style={{ background: 'var(--surface-overlay)' }}>
                    <div className="font-medium mb-1" style={{ color: 'var(--text-primary)' }}>Already installed?</div>
                    <p style={{ color: 'var(--text-secondary)' }} data-testid="bottombar-cli-looks">
                      {cliHelpLooksText(window.electronPlatform)}
                    </p>
                  </div>
                )}
              </div>
            </DialogBody>
            <DialogFooter>
              <DialogButton variant="ghost" onClick={() => setShowCliHelp(false)}>
                Close
              </DialogButton>
              <DialogButton
                variant="primary"
                onClick={() => { void recheck('checked') }}
                disabled={rechecking}
                testId="bottombar-cli-recheck"
              >
                {rechecking ? 'Checking...' : 'Check again'}
              </DialogButton>
            </DialogFooter>
          </DialogPanel>
        </DialogOverlay>
      )}
    </div>
  )
}
