/**
 * RestoringCover - every saved session coming back, behind one cover (2.1.3-beta.42, WAIT42 PR 7, #825; the design "Restoring sessions v3", approved 20 Dec 2026).
 *
 * The waiting part's cover (the mark, the 230 px line, the word "Restoring", the number "3 of 6 sessions") with the sessions under it as chips: the Close dialog's
 * chip in its one quiet look (its own colour as a 2.5 px edge, the harness mark, the name, the machine) and, at its end, an empty place and then the green
 * tick when it is back. A session that needs the user (its machine gave no answer, an account to choose, a sign-in to confirm) shows its word in the warning
 * colour in the tick's place, and the line says "5 of 6 sessions · 1 kept". Nothing is lit in any state: in a list of sessions a tick alone says done.
 *
 * It is a cover and not a dialog: no button, Escape does nothing, no focus is taken (the app under it is inert, App's `appCovered`), and the run behind it
 * is lib/restore-run.ts. Its light starts at -(Date.now() mod 1600) ms, as the splash's does (splash-info.js), so the mark the splash docks onto is lit
 * in phase. At most 24 names, then "and N more". Words are the design's: Restoring, Still restoring, "5 of 6 sessions", "1 kept", No answer.
 * Drawn only when the run says so (`drawn`: 300 ms in, or the run ended before it was).
 */
import React, { useState } from 'react'
import { DialogOverlay, WINDOW_CLOSE_Z } from './ui/Dialog'
import { WaitCover } from './ui/Waiting'
import { HarnessPill, TickMark, ownColour, readTheme, tabName } from './KeepRunningDialog'
import { useSessionStore } from '../stores/sessionStore'
import { useHostAccountsStore } from '../stores/hostAccountsStore'
import { useOccludesNativePanes } from '../stores/paneOcclusionStore'
import { tabHarness, tabMachine, harnessName } from '../utils/tabWhere'
import { RESTORE_LIMITS, type Chip, type RestoreView } from '../lib/restore-run'

export const RESTORING_WORDS = Object.freeze({
  unit: 'sessions',
  kept: 'kept',
  /** "and 6 more", under the names, past RESTORE_LIMITS.namesMax. */
  more: (n: number): string => `and ${n} more`,
})

/** Columns of the tray by how many are named: at most six rows, two to four columns (one name stands alone at a narrow width). */
export function trayColumns(n: number): 1 | 2 | 3 | 4 {
  if (n <= 1) return 1
  if (n <= 12) return 2
  if (n <= 18) return 3
  return 4
}

const TRAY_WIDTH: Record<1 | 2 | 3 | 4, string> = {
  1: 'min(260px, 100%)',
  2: 'min(540px, 100%)',
  3: 'min(780px, 100%)',
  4: 'min(1040px, 100%)',
}

function RestoreChip({ chip, theme }: { chip: Chip; theme: 'dark' | 'light' }): React.ReactElement | null {
  const tab = useSessionStore((s) => s.sessions.find((x) => x.id === chip.id))
  const machines = useHostAccountsStore((s) => s.machines)
  if (!tab) return null
  const harness = tabHarness(tab)
  const name = tabName(tab)
  const machine = tabMachine(tab, machines)
  const kept = chip.state === 'kept'
  const back = chip.state === 'ready'
  const state = back ? 'back' : kept ? (chip.word ?? '') : 'on its way'
  const where = [harnessName(harness), machine, state].filter((x) => x !== '').join(', ')
  return (
    <span
      role="listitem"
      aria-label={name ? `${name}, ${where}` : where}
      data-testid="restoring-chip"
      data-st={chip.state}
      data-tick={back ? '' : undefined}
      className="relative flex items-center min-w-0"
      style={{
        ['--own' as string]: ownColour(tab, theme),
        gap: 8,
        height: 30,
        padding: '0 7px 0 11px',
        borderRadius: 7,
        border: '1px solid color-mix(in srgb, var(--border-strong) 34%, var(--surface-panel))',
        background: 'linear-gradient(90deg, var(--own) 0, var(--own) 2.5px, transparent 3.5px) no-repeat, color-mix(in srgb, var(--surface-raised) 40%, var(--surface-panel))',
      }}
    >
      <HarnessPill harness={harness} />
      <span className="min-w-0 truncate text-xs font-semibold" style={{ flex: kept ? '0 1 auto' : '1 1 0', lineHeight: '18px', color: 'var(--text-primary)' }}>{name}</span>
      <span className="truncate text-[10.5px]" style={{ flex: kept ? '1 1 0' : '0 1 auto', minWidth: kept ? 24 : undefined, maxWidth: kept ? undefined : 92, textAlign: kept ? 'right' : undefined, color: 'var(--text-secondary)' }}>{machine}</span>
      {kept ? (
        <span className="shrink-0 whitespace-nowrap" style={{ fontSize: 10.5, lineHeight: '16px', fontWeight: 600, color: 'var(--status-warning)' }} data-testid="restoring-chip-why">{chip.word}</span>
      ) : (
        // The place at the end: empty until it is back, then the green tick (the Close dialog's kept mark).
        <span
          className="shrink-0 grid place-items-center rounded-full"
          style={{ width: 16, height: 16, color: back ? 'var(--status-success)' : 'transparent', background: back ? 'color-mix(in srgb, var(--status-success) 15%, transparent)' : 'transparent', transition: 'color 200ms linear, background-color 200ms linear' }}
          aria-hidden="true"
        >
          <TickMark />
        </span>
      )}
    </span>
  )
}

export function RestoringCover({ view }: { view: RestoreView }): React.ReactElement {
  // The mark the splash docks onto is lit in phase with it: the light starts at minus the clock's place in its 1.6 s.
  const [phase] = useState(() => -(Date.now() % 1600))
  const [theme] = useState(readTheme)
  // The app under the cover hides its native panes, as every cover does, once the cover is drawn: a run that ends first takes none of them away.
  useOccludesNativePanes(view.drawn)
  const ended = !view.running
  const state = ended ? (view.kept === 0 ? 'done' : 'working') : view.late ? 'late' : 'working'
  const columns = trayColumns(view.chips.length)
  // Not drawn for the first 300 ms: the app shows as it is (it is inert under the turn, App's appCovered), and nothing flashes for a run that ends first.
  if (!view.drawn) return <></>
  return (
    <DialogOverlay position="absolute" z={WINDOW_CLOSE_Z} dim={0.97} testId="restoring-overlay">
      <div className="rs-cover" data-testid="restoring-cover" style={{ ['--wt-phase' as string]: `${phase}ms` }}>
        <WaitCover
          word="Restoring"
          done={view.back}
          total={view.total}
          unit={RESTORING_WORDS.unit}
          note={view.kept > 0 ? `${view.kept} ${RESTORING_WORDS.kept}` : undefined}
          state={state}
          since={view.since}
          seconds={false}
          className={ended && view.kept > 0 ? 'rs-rest' : undefined}
          testId="restoring-wait"
        />
        <div className="rs-under">
          <div className="rs-tray" role="list" aria-label="Sessions" data-cols={columns} style={{ width: TRAY_WIDTH[columns] }}>
            {view.chips.map((chip) => <RestoreChip key={chip.id} chip={chip} theme={theme} />)}
          </div>
          {view.more > 0 && <div className="rs-more" data-testid="restoring-more">{RESTORING_WORDS.more(view.more)}</div>}
        </div>
      </div>
    </DialogOverlay>
  )
}

/** The names named at most (the cover's own limit, named here for the tests). */
export const COVER_NAMES_MAX = RESTORE_LIMITS.namesMax
