import React, { useEffect, useRef, useState, useCallback } from 'react'
import ChatTranscriptView, { type LogsView } from './logs/ChatTranscriptView'
import LogEmptyState, { type LogEmptyReason } from './logs/LogEmptyState'
import LogState from './logs/LogState'
import { WaitColumn } from './ui/Waiting'
import ViewSwitch from './logs/ViewSwitch'
import { useLogsView } from '../hooks/useLogsView'
import { useWindowedTurns } from '../hooks/useWindowedTurns'
import { useLogsStore } from '../stores/useLogsStore'
import { useSessionBesidesFigures } from '../lib/sessionsOn'
import { sessionCapabilities } from '../lib/session-capabilities'
import { useConfigStore } from '../stores/configStore'
import { useSettingsStore } from '../stores/settingsStore'
import { useSurfaceOnScreen } from '../stores/paneOcclusionStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { machineLabel, sessionMachine } from '../utils/hostAccounts'
import { stripSpoofableText } from '../../shared/safe-text'
import { acquireLogsFollow } from '../lib/logs-follow'
import { restartLogging, useLoggingNow, useOnLoggingBack } from '../lib/logging-service'
import { providerIndexingOff } from '../../shared/logs-retention'
import { OPEN_MACHINES_EVENT } from './machines/useMachineFocus'

interface Props {
  sessionId: string
}

/**
 * Per-session Logs alt pane (Logs v2). Shows THIS session's chat transcript
 * (the same presentational ChatTranscriptView used by the global Logs view),
 * scoped to the live slot and follow-mode ON by default so new turns tail.
 *
 * The pane renders an honest empty state INSTEAD of the transcript when there is
 * nothing (or nothing that will ever be) indexed for this session:
 *   - shell-only      — shells don't run Claude, no transcript
 *   - SSH remote      — a session on another machine: its machine, Not read
 *   - Codex           — different format, not indexed (named regression)
 *   - indexing off    — global master switch OR per-config opt-out
 *   - no transcript   — nothing detected yet; shows the watched cwd (diagnosable)
 *
 * NOTE (partner fold): a partner terminal is a SEPARATE session (shellOnly)
 * keyed by multi-spawn-rule partnerPtyIdOf (the session's machine's, and on a
 * session on another machine this computer's too), so this pane shows only
 * the base session's conversation. A partner shell renders the shell-only
 * empty state.
 */
export default function LogsPane({ sessionId }: Props) {
  const togglePane = useLogsStore((s) => s.togglePane)
  const session = useSessionBesidesFigures((sessions) => sessions.find((x) => x.id === sessionId))
  const config = useConfigStore((s) => s.configs.find((c) => c.id === session?.configId))
  const globalLogging = useSettingsStore((s) => s.settings.loggingEnabled)
  const provider = session?.provider ?? 'claude'
  // The assistant's own Index row in Settings, Logs (LOGS40 PR 4): main refuses its sessions and stops one that is going.
  const providerOff = useSettingsStore((s) => providerIndexingOff(s.settings, provider))
  const updateSettings = useSettingsStore((s) => s.updateSettings)

  const handleClose = useCallback(() => togglePane(sessionId), [togglePane, sessionId])

  // ---- Decide whether (and why) a transcript can't be shown -----------------
  // Mirrors the main-process shouldRegisterRun predicate so the pane never
  // promises a transcript a session can't produce.
  const isShell = !!session?.shellOnly
  const isSSH = session?.sessionType === 'ssh'
  const isCodex = provider === 'codex'
  // Per-config opt-out (the config editor's Index logs row): Claude's on
  // claudeOptions, Codex's on codexOptions (P3.12); DEFAULT-TRUE (only false off).
  const perConfigOff = isCodex
    ? config?.codexOptions?.loggingEnabled === false
    : (config?.claudeOptions as { loggingEnabled?: boolean } | undefined)?.loggingEnabled === false
  const loggingOff = globalLogging === false || providerOff || perConfigOff

  // Precedence: structural reasons (can never index) before logging-off before
  // no-transcript-yet. shell-only first because a shell has no Claude at all.
  // ONE source of truth for "can this session have a transcript": the command
  // bar and the Logs button read the same function (lib/session-capabilities),
  // so the pane and the bar cannot drift. (ADR-018 D2)
  const caps = sessionCapabilities(session)
  const structuralReason: LogEmptyReason | null = caps.logsEmptyReason
  void isShell
  // A session on another machine is named by the machine's own short name, as the
  // session header names it; a machine that was never added by its host.
  const addedName = useHostAccountsStore((s) => {
    const m = session?.sshConfig ? sessionMachine(session, s.machines) : undefined
    return m ? machineLabel(m) : undefined
  })
  const onMachine = structuralReason === 'ssh'
  const machine = onMachine
    ? stripSpoofableText(addedName || session?.sshConfig?.host || '', 120).trim() || undefined
    : undefined

  // 2.1.3-beta.44: a tab whose machine is left out on the Machines page says so, with the way there.
  const leftOut = useSettingsStore((s) => s.settings.transcriptsMachinesOff)
  const leftOutDid = onMachine && session?.remoteDid && leftOut?.includes(session.remoteDid) ? session.remoteDid : undefined

  // ---- no-transcript-yet detection via ingestStatus -------------------------
  // Only relevant when the session COULD index (no structural reason, logging on).
  const canIndex = !structuralReason && !loggingOff
  // null is not asked: it is also the state while the pane cannot index, so turning
  // indexing on with the pane open starts there, not at no conversation.
  const [hasTranscript, setHasTranscript] = useState<boolean | null>(null)
  // The pane works only while it is on screen (LG1): it holds the Logs follow, and it
  // looks for its transcript. A tab left behind does neither.
  const onScreen = useSurfaceOnScreen()

  useEffect(() => (canIndex && onScreen ? acquireLogsFollow() : undefined), [canIndex, onScreen])

  useEffect(() => {
    if (!canIndex) { setHasTranscript(null); return }
    if (!onScreen) return
    let active = true
    let heard = false
    let unsub: (() => void) | null = null
    const stop = () => { unsub?.(); unsub = null }
    // No clock. One question when the pane shows, then the first line stored for THIS
    // session (the same push the transcript follows) flips the empty state to the
    // transcript. Asked after subscribing, so a line stored while the question is
    // being answered is not lost to the answer. A question that is rejected (the log
    // worker busy or restarting) is no answer: the state stays as it was, unknown
    // included, and an unknown state draws the transcript view, which reads for itself
    // and says what it finds (the conversation, or that it could not load it). A
    // transcript the pane is already showing is never taken away by a later answer that
    // finds none (a Restart or a Switch Account starts a new run that has not bound
    // yet): the push says when the conversation is bound, even with no line yet stored
    // (count 0), or has a new one.
    unsub = window.electronAPI.logs2.onNewMessages((e) => {
      // The end of the one-time build names no session: a pane that opened while it ran, and found no conversation for its session, asks again.
      if (e.built) { if (hereRef.current === null) { pushes.current++; setTries((n) => n + 1) } return }
      if (e.sessionId !== sessionId) return
      heard = true
      pushes.current++
      setHasTranscript(true)
      // The push names the conversation the rows went into: the first line of a session that had none, a
      // rotation (a Restart, a Switch Account), or rows that joined an older conversation (mergedFrom).
      if (typeof e.conversationId === 'number') setConv({ sessionId, id: e.conversationId })
    })
    window.electronAPI.logs2.ingestStatus({ sessionId })
      .then((st) => {
        if (!active) return
        // A bound, non-empty transcript means there IS a conversation to render.
        const detected = heard || (!!st && (st.transcripts.length > 0 || st.messageCount > 0))
        setHasTranscript((was) => was === true || detected)
      })
      .catch(() => { /* no answer: the state stays as it was; the push flips it, the next show asks again */ })
    return () => { active = false; stop() }
  }, [sessionId, canIndex, onScreen])

  // The tab's conversation (LOGS40): asked for once when the pane shows, then moved on by what the worker
  // pushes. The window is read by the conversation, as the Logs page reads one, never by the session.
  // null is not known yet (nothing is stored for the session), and an answer that came after a push
  // that named the conversation is not taken (the push is the newer).
  const [conv, setConv] = useState<{ sessionId: string; id: number | null | 'failed' } | null>(null)
  const [tries, setTries] = useState(0)
  const pushes = useRef(0)
  const hereRef = useRef<number | null | 'failed'>(null)
  useEffect(() => {
    if (!canIndex || !onScreen) return
    let live = true
    const seen = pushes.current
    window.electronAPI.logs2.conversationForSession({ sessionId }).then(
      (ref) => {
        if (!live || pushes.current !== seen) return
        setConv((cur) => (ref && typeof ref.conversationId === 'number'
          ? { sessionId, id: ref.conversationId }
          : cur && cur.sessionId === sessionId ? cur : { sessionId, id: null }))
      },
      () => {
        if (!live || pushes.current !== seen) return
        setConv((cur) => (cur && cur.sessionId === sessionId && typeof cur.id === 'number' ? cur : { sessionId, id: 'failed' }))
      },
    )
    return () => { live = false }
  }, [sessionId, canIndex, onScreen, tries])
  const here = conv && conv.sessionId === sessionId ? conv.id : null
  hereRef.current = here
  // WAIT42 PR 4: Transcripts silent or restarting is said here, in the page's words, where there is no conversation to show (one on screen stays);
  // the pane asks for its conversation again when it listens.
  const logging = useLoggingNow()
  const silent = logging === 'not-answering' || logging === 'restarting'
  useOnLoggingBack(() => { setConv((cur) => (cur && cur.id === 'failed' ? null : cur)); setTries((n) => n + 1) })
  const [mview, chooseView] = useLogsView()

  // Resolve the empty reason (if any) for the chrome.
  let emptyReason: LogEmptyReason | null = structuralReason
  if (!emptyReason && loggingOff) emptyReason = 'logging-off'
  if (!emptyReason && hasTranscript === false) emptyReason = 'no-transcript'

  // The folder watched is this computer's; a session on another machine names none of its machine's.
  const watchedCwd = isSSH ? null : session?.workingDirectory ?? config?.workingDirectory ?? null
  // 2.1.3-beta.44: a conversation of a machine past its bound is not copied further, said where Live stands.
  const copyFull = emptyReason === null && session?.remoteCopyFull === true

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[var(--surface-stage)]">
      {/* Pane chrome. P3.16a (U1): pr-12 (48px) keeps Close clear of the GitHub
          button that floats over this corner while the rail is collapsed or
          not set up (GitHubPanel gh-fab: absolute top-2 right-2, 32px with its
          padding and border): 8 + 32 + 8 px. */}
      <div data-testid="logs-pane-chrome" className="flex items-center gap-2 pl-3 pr-12 py-1.5 border-b border-surface0 bg-crust shrink-0">
        <span className="text-[11px] font-medium text-subtext1">Conversation</span>
        <div className="flex-1" />
        {/* A still dot (#555, plan 2.1.3-beta.32 D14): Live is a state, not a
            loop, and the pane can stay open for hours. */}
        {emptyReason === null && typeof here === 'number' && <ViewSwitch view={mview} onView={chooseView} />}
        {copyFull && <span className="text-[10px] text-yellow shrink-0" data-testid="logs-copy-full">Too large to copy</span>}
        {emptyReason === null && !copyFull && (
          <span className="flex items-center gap-1 text-[10px] text-green shrink-0" title="Live-following the conversation">
            <span className="w-1.5 h-1.5 rounded-full bg-green" />
            Live
          </span>
        )}
        <button
          onClick={handleClose}
          className="px-2.5 py-0.5 text-xs rounded border border-surface1 bg-surface0 text-overlay1 hover:bg-surface1 hover:text-text transition-colors shrink-0"
          title="Close conversation"
        >
          Close
        </button>
      </div>
      {emptyReason !== null ? (
        // Logging off is said in the page's words; Turn on is the global switch's, which the page turns on too, or the assistant's own Index row in Settings, Logs (a configuration that has it off is that session's own).
        <LogEmptyState
          reason={emptyReason}
          watchedCwd={emptyReason === 'no-transcript' ? watchedCwd : null}
          agentName={caps.agentName || undefined}
          machine={machine}
          onOpenMachines={leftOutDid ? () => window.dispatchEvent(new CustomEvent(OPEN_MACHINES_EVENT, { detail: { did: leftOutDid } })) : undefined}
          onTurnOn={globalLogging === false
            ? () => void updateSettings({ loggingEnabled: true })
            : providerOff
              ? () => {
                  // the Index row of this assistant back on; the others that are off stay off
                  const off = useSettingsStore.getState().settings.loggingOffProviders
                  void updateSettings({ loggingOffProviders: (Array.isArray(off) ? off : []).filter((id) => id !== provider) })
                }
              : undefined}
        />
      ) : typeof here === 'number' ? (
        <SessionTranscript key={here} conversationId={here} view={mview} />
      ) : here === 'failed' && !silent ? (
        <LogState className="lg-off" words="Could not load" action="Retry" onAction={() => { setConv(null); setTries((n) => n + 1) }} />
      ) : (
        <WaitColumn
          key={logging === 'restarting' ? 'restarting' : 'waiting'}
          word={logging === 'not-answering' ? 'Transcripts not answering' : logging === 'restarting' ? 'Restarting transcripts' : 'Loading'}
          state={logging === 'not-answering' ? 'not-answering' : undefined}
          action={logging === 'not-answering' ? { label: 'Restart', onClick: restartLogging } : undefined}
          className="lg-rskel"
          testId="logs-pane-wait"
        />
      )}
    </div>
  )
}

/** Owns the shared windowing hook for the in-session transcript: the tab's conversation, follow ON, drawn in the view the Logs page saved. */
function SessionTranscript({ conversationId, view }: { conversationId: number; view: LogsView }) {
  const win = useWindowedTurns({ conversationId })
  return (
    <div className="lg-body">
      <ChatTranscriptView
        messages={win.messages}
        follow={win.follow}
        setFollow={win.setFollow}
        loading={win.loading}
        loadingOlder={win.loadingOlder}
        error={win.error}
        loadOlder={win.loadOlder}
        retry={win.retry}
        prependToken={win.prependToken}
        view={view}
        atStart={win.atStart}
        atEnd={win.atEnd}
        loadNewer={win.loadNewer}
        loadingNewer={win.loadingNewer}
        pageError={win.pageError}
        trimToken={win.trimToken}
        jumpTarget={win.jumpTarget}
        className="lg-tx"
      />
    </div>
  )
}
