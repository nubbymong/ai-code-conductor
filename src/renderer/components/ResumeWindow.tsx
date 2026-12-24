/**
 * The Resume sessions window (2.1.3-beta.43, WAIT42 PR 8, #825; the approved design "Restoring sessions v3"): at a start with saved sessions to offer,
 * every one is a ticked chip, in two groups, Running (its machine keeps it: the shared rule keptOnMachine) and Saved (every other), under one capsule
 * that counts them; a group word only where both kinds are there. A press takes a tick away. Resume brings the ticked ones back behind the restoring
 * cover; Don't open opens none; each one left out goes by its own rule (session-persistence.ts applyResumeChoice). It never waits for a machine: what a
 * machine says arrives beside the chips (hooks/useOfferStanding.ts), an ended session moving to Saved.
 *
 * The Close the app dialog's twin: the same panel, capsule, tray, chips and buttons (SessionChips.tsx). No Cancel, no refresh, no count of the chosen,
 * no sentence. Escape does nothing. It is drawn only once the splash is gone (App's bootGate), with the app behind it inert, so no terminal under it can
 * take a key; the keyboard starts on Resume and stays inside, and a key held down from before the window opened presses nothing.
 */
import React, { useEffect, useRef, useState } from 'react'
import { DialogOverlay, DialogPanel, DialogHeader, DialogBody, DialogFooter, useDialogEscape, WINDOW_CLOSE_Z } from './ui/Dialog'
import { useOccludesNativePanes } from '../stores/paneOcclusionStore'
import { useContainFocus, laterTopmostOpen } from '../onboarding/contain-focus'
import { SessionTray, ChipGrid, ChipBody, EndMark, SummaryCapsule, chipMachine, tabName, ownColour, readTheme, useChipMachines, type CapsulePart } from './SessionChips'
import { KeepRunningButton } from './KeepRunningDialog'
import { harnessName, tabHarness, tabMachine } from '../utils/tabWhere'
import { launchBlockedTag, launchBlockedTabText, useLaunchGateSettings, type LaunchGateConfig } from '../hooks/useLaunchConfig'
import { keptOnMachine } from '../../shared/ssh-persistent'
import { markResumeWindowUp } from '../lib/resume-window-up'
import { MACHINE_STATE_WORDS } from '../lib/linkRetry'
import type { OfferStandingView } from '../hooks/useOfferStanding'
import type { SavedSession } from '../types/electron'

export const RESUME_WORDS = Object.freeze({
  title: 'Resume sessions',
  running: 'running',
  saved: 'saved',
  runningGroup: 'Running',
  savedGroup: 'Saved',
  sessions: 'Sessions',
  dontOpen: "Don't open",
  dontOpenHover: 'Opens none. Nothing is ended or deleted',
  resume: 'Resume',
  checking: MACHINE_STATE_WORDS.checking,
  unreachable: MACHINE_STATE_WORDS.unreachable,
})

/** What a chip's hover says of a session: what will happen to it, ticked and not. */
const FATE = Object.freeze({
  running: ['attaches', 'stays running'] as const,
  saved: ['opens its conversation', 'stays in history'] as const,
  /** A plain terminal has no conversation to open or keep. */
  terminal: ['opens', 'stays closed'] as const,
})

interface ResumeWindowProps {
  /** The offered saved sessions, in tab order. */
  sessions: ReadonlyArray<SavedSession>
  standing: OfferStandingView
  onResume: (chosen: ReadonlySet<string>) => void
  onDontOpen: () => void
}

/** The groups' and the tray's height: past it the tray scrolls in itself, so the buttons stay in the window. */
const TRAY_MAX_HEIGHT = 'calc(100vh - 250px)'

export default function ResumeWindow({ sessions, standing, onResume, onDontOpen }: ResumeWindowProps): React.ReactElement {
  const panelRef = useRef<HTMLDivElement>(null)
  useContainFocus(panelRef, true, { topmost: true })
  useOccludesNativePanes()
  // The global shortcuts leave what is under the window alone.
  useEffect(() => markResumeWindowUp(), [])
  // Escape does nothing here; a close dialog painted above the window keeps its own.
  useDialogEscape(() => {}, true, () => !(panelRef.current && laterTopmostOpen(panelRef.current)))
  const [theme] = useState(readTheme)
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(() => new Set())
  const [leavingAll, setLeavingAll] = useState(false)
  const machines = useChipMachines(sessions)
  const launchGate = useLaunchGateSettings()
  // The keyboard starts on Resume.
  const resumeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { resumeRef.current?.focus() }, [])

  const running = sessions.filter((s) => keptOnMachine(s) && standing.answers[s.id] !== 'ended')
  const saved = sessions.filter((s) => !running.includes(s))
  const chosen = new Set(sessions.filter((s) => !leftOut.has(s.id)).map((s) => s.id))
  const parts: CapsulePart[] = [
    ...(running.length > 0 ? [{ count: running.length, word: RESUME_WORDS.running }] : []),
    ...(saved.length > 0 ? [{ count: saved.length, word: RESUME_WORDS.saved }] : []),
  ]
  const toggle = (id: string): void => setLeftOut((was) => {
    const next = new Set(was)
    if (!next.delete(id)) next.add(id)
    return next
  })

  const chip = (s: SavedSession, runs: boolean): React.ReactElement => {
    const ticked = chosen.has(s.id)
    const gate = { provider: s.provider, shellOnly: s.shellOnly } as LaunchGateConfig
    const notStarted = launchBlockedTabText(gate, launchGate)
    const answer = keptOnMachine(s) ? standing.answers[s.id] : undefined
    // The launch rule's own word stands where a machine's word would: it is what the tab will read.
    const word = notStarted !== undefined ? launchBlockedTag(gate, launchGate)
      : answer === 'no-answer' ? RESUME_WORDS.unreachable
        : runs && answer === undefined && !standing.done && standing.slow ? RESUME_WORDS.checking
          : null
    const harness = harnessName(tabHarness(s))
    const machine = chipMachine(s, machines)
    const fate = (runs ? FATE.running : s.shellOnly ? FATE.terminal : FATE.saved)[ticked ? 0 : 1]
    const heard = answer === 'no-answer' ? 'No answer' : answer === 'ended' ? 'ended there' : word === RESUME_WORDS.checking ? word : null
    const title = [harness, machine, ...(notStarted !== undefined && ticked ? [notStarted] : [...(heard ? [heard] : []), fate])].join(', ')
    const name = tabName(s)
    return (
      <button
        key={s.id}
        type="button"
        role="checkbox"
        aria-checked={ticked}
        aria-label={name ? `${name}, ${title}` : title}
        title={title}
        className="sc-chip"
        style={{ ['--own' as string]: ownColour(s, theme) }}
        onClick={() => toggle(s.id)}
        data-testid="resume-chip"
      >
        <ChipBody
          tab={s}
          // Beside a word, the words This computer are dropped: they say the least, and the name would be cut for them (the hover keeps them).
          // Another machine's name stays: the one naming rule, with nothing for what this computer is called.
          machine={word === null ? machine : tabMachine(s, machines, '')}
          part="resume-chip"
          wholeMachine={word !== null}
          after={word !== null ? <span className={`sc-state${answer === 'no-answer' && notStarted === undefined ? ' sc-state--warn' : ''}`} data-testid="resume-chip-state">{word}</span> : undefined}
          end={<EndMark state={ticked ? 'tick' : 'outline'} fade={ticked && leavingAll} aria-hidden="true" />}
        />
      </button>
    )
  }

  const group = (list: SavedSession[], word: string, runs: boolean, both: boolean): React.ReactElement | null => (list.length === 0 ? null : (
    <div role="group" aria-label={both ? word : RESUME_WORDS.sessions} className={!runs && both ? 'mt-[5px]' : undefined} data-testid="resume-group">
      {both && <div className="sc-group-word" aria-hidden="true" data-testid="resume-group-word">{word}</div>}
      <ChipGrid testId={runs ? 'resume-running' : 'resume-saved'} role="presentation">
        {list.map((s) => chip(s, runs))}
      </ChipGrid>
    </div>
  ))
  const both = running.length > 0 && saved.length > 0

  return (
    <DialogOverlay position="absolute" z={WINDOW_CLOSE_Z} testId="resume-window">
      <DialogPanel width="w-[540px]" labelledBy="resume-window-title" panelRef={panelRef} onKeyDown={(e) => { if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault() }}>
        <DialogHeader titleId="resume-window-title" title={RESUME_WORDS.title} plain />
        <DialogBody className="!pt-0">
          <SummaryCapsule testId="resume-summary" parts={parts} />
          <SessionTray testId="resume-tray">
            <div style={{ maxHeight: TRAY_MAX_HEIGHT, overflowY: 'auto' }}>
              {group(running, RESUME_WORDS.runningGroup, true, both)}
              {group(saved, RESUME_WORDS.savedGroup, false, both)}
            </div>
          </SessionTray>
        </DialogBody>
        <DialogFooter
          plain
          left={(
            <KeepRunningButton
              onClick={onDontOpen}
              onMouseEnter={() => setLeavingAll(true)}
              onMouseLeave={() => setLeavingAll(false)}
              onFocus={() => setLeavingAll(true)}
              onBlur={() => setLeavingAll(false)}
              title={RESUME_WORDS.dontOpenHover}
              testId="resume-sessions-dont-open"
            >
              {RESUME_WORDS.dontOpen}
            </KeepRunningButton>
          )}
        >
          <KeepRunningButton ref={resumeRef} className="kr-btn--go" disabled={chosen.size === 0} onClick={() => onResume(chosen)} testId="resume-window-resume">
            {RESUME_WORDS.resume}
          </KeepRunningButton>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}
