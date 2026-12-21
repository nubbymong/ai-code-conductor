/**
 * ClosingCover - the window while it closes or updates (2.1.3-beta.42, WAIT42 PR 5, #823).
 *
 * The waiting part's cover (the mark, the 230 px line, the word, a line of steps), with its words taken from the steps main sends on `app:step`
 * (shared/app-steps.ts) and from the window's own first step:
 *
 *   Closing    Saving sessions, then Sessions with "1 of 3 closed", "2 kept" and the seconds
 *   Updating   Saving sessions, Checking release, Downloading "76 of 152 MB", Checking download, Sessions "5 kept", Opening Setup
 *
 * Every step is a part of its own: the light and the seconds start again with it, and a step with no count of its own turns late on its own
 * clock ("Still opening Setup"), the word of the whole staying what it is. A count that moves inside one step is the same part. The Sessions
 * step is done, its line whole and green and its seconds stopped, when every session it closes is closed (or none is to be closed): a window
 * that stays or comes back after that shows the end of the work and not a line still waiting. The cover is
 * drawn at once (the user asked for the close or the update) and opens on the last step main said before it was drawn: the preload kept it.
 * No time left is ever shown: the seconds are time that has passed.
 *
 * `saves` is whether the window itself saves first (Keep running, and an update with sessions open); a "Close sessions" has no such step.
 * Nothing is sent back to main from here: the cover reads and says; it never asks.
 */
import { useEffect, useRef, useState } from 'react'
import { WaitCover } from './ui/Waiting'
import { APP_STEP_MB, type AppStep } from '../../shared/app-steps'

export interface ClosingCoverProps {
  /** An update (Updating, with the version) and not a close (Closing). */
  updating: boolean
  /** The window saves the sessions first: the cover opens on Saving sessions. */
  saves: boolean
}

/** What a step counts and whether it turns late on its own. The words of the steps are the cover's own, written where it is drawn (the net holds a waiting word to the part). */
interface Counts {
  done?: number
  total?: number
  unit?: string
  /** A fact beside the number: not a count the line fills to. */
  note?: string
  /** The seconds count from the step's start (a step that has its own count). */
  seconds?: boolean
  /** A step with no count of its own turns late on its own clock; the word of the whole stays. */
  late: boolean
}

const mb = (bytes: number): number => Math.round(bytes / APP_STEP_MB)
const kept = (n: number): string | undefined => (n > 0 ? `${n} kept` : undefined)

/** What a step counts. A pure reading: the same step says the same things. */
export function countsOf(step: AppStep | null): Counts {
  switch (step?.step) {
    case 'sessions': return { done: step.closed, total: step.total, unit: 'closed', note: kept(step.kept), seconds: true, late: false }
    case 'keeping': return { note: kept(step.kept), seconds: true, late: false }
    case 'downloading': return step.total === null
      ? { note: `${mb(step.done)} MB`, late: false }
      : { done: mb(step.done), total: mb(step.total), unit: 'MB', late: false }
    case undefined: return { late: false }
    default: return { late: true }
  }
}

/** "Opening Setup" -> "Still opening Setup": the late word of a step is its own word with Still before it. */
const stillOf = (step: string): string => `Still ${step.charAt(0).toLowerCase()}${step.slice(1)}`

export function ClosingCover({ updating, saves }: ClosingCoverProps) {
  const [step, setStep] = useState<AppStep | null>(saves ? { step: 'saving' } : null)
  const [version, setVersion] = useState<string | null>(null)

  // The steps of main: the preload hands the last one it kept at once (a step said before this cover was drawn is not lost), then each new one.
  // What was kept is forgotten when the cover goes: a close that ended with the app staying must not open the next cover on its last word.
  useEffect(() => {
    const steps = window.electronAPI?.steps
    if (!steps) return
    const off = steps.on(setStep)
    return () => { off(); steps.forget() }
  }, [])

  // The version the update installs, as the Close dialog shows it.
  useEffect(() => {
    if (!updating) return
    let live = true
    const get = window.electronAPI?.update?.getVersion
    if (typeof get === 'function') Promise.resolve().then(() => get()).then((v) => { if (live && typeof v === 'string' && v) setVersion(v) }, () => {})
    return () => { live = false }
  }, [updating])

  const counts = countsOf(step)
  const key = step?.step ?? 'first'
  // The cover fades in once: a later step is a part of its own but not a new cover, so it does not fade in again.
  const firstKey = useRef(key)
  const stepWord =
    step === null ? undefined
    : step.step === 'saving' ? 'Saving sessions'
    : step.step === 'checking-release' ? 'Checking release'
    : step.step === 'checking-download' ? 'Checking download'
    : step.step === 'opening-setup' ? 'Opening Setup'
    : step.step === 'downloading' ? 'Downloading'
    : 'Sessions'
  return (
    <WaitCover
      // One part per step: its light and its seconds start again; the same step with a new count is the same part.
      key={key}
      word={updating ? 'Updating' : 'Closing'}
      version={updating && version ? version : undefined}
      step={stepWord}
      done={counts.done}
      total={counts.total}
      unit={counts.unit}
      note={counts.note}
      seconds={counts.seconds}
      state={step?.step === 'sessions' && step.closed >= step.total ? 'done' : undefined}
      lateOn={step === null ? 'word' : counts.late ? 'step' : 'never'}
      lateStep={counts.late && stepWord !== undefined ? stillOf(stepWord) : undefined}
      settled={key !== firstKey.current}
      testId="closing-wait"
    />
  )
}
