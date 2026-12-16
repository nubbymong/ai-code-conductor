// The parts of a dialog as the approved "Notices and dialogs" mockup v1
// (canvas 08b4724e, 2026-12-08) draws it, for the three dialogs it redraws
// that 2.1.3-beta.34 (lane ND) builds: Hide Ask Conductor
// (HideDockFeatureDialog.tsx), Start (LaunchAckConfirm.tsx) and Close
// (SshCloseDialog.tsx). One frame: the title, with where it acts on its right
// (the where-chip); one line at most, or the choices; Cancel and the action
// side by side on the right, the same height. No sentence (#565): a state and
// one to three words an action.
//
// The buttons are the mockup's .btn, drawn by styles.css .kr-btn (the Close
// the app dialog's, KeepRunningDialog.tsx); the where-chip, the choices and
// the icon button by styles.css .nd-*.
import React from 'react'
import { useHostAccountsStore } from '../../stores/hostAccountsStore'
import type { HostMachineRef } from '../../utils/hostAccounts'
import { CardGlyph, HarnessPill } from '../sidebar/Badges'
import { harnessName, tabHarness, tabMachine, type WhereTab } from '../../utils/tabWhere'

/** Where a session runs, as the where-chip draws it: this computer, SSH, or
 *  SSH Persistent (kept there in tmux or by the session helper). */
export type WhereConn = 'local' | 'ssh' | 'pssh'

export function whereConn(tab: Pick<WhereTab, 'sessionType' | 'sshTmuxPersistent' | 'remoteVia'>): WhereConn {
  if (tab.sessionType !== 'ssh') return 'local'
  return tab.sshTmuxPersistent === true || tab.remoteVia === 'helper' ? 'pssh' : 'ssh'
}

const CONN_SAY: Readonly<Record<WhereConn, string>> = { local: '', ssh: 'SSH', pssh: 'SSH Persistent' }

/** The where-chip's hover and its name for a screen reader: the harness,
 *  the connection, the machine ("Claude Code, SSH Persistent, pi5"). */
export function whereTitle(tab: WhereTab, machine: string): string {
  return [harnessName(tabHarness(tab)), CONN_SAY[whereConn(tab)], machine].filter(Boolean).join(', ')
}

/** The connection chip: SSH, with the link mark and in green when it is kept there. */
export function ConnChip({ conn, testId, uxId }: { conn: Exclude<WhereConn, 'local'>; testId?: string; uxId?: string }) {
  return (
    <span className="nd-conn" data-conn={conn} data-testid={testId} data-ux-id={uxId} title={CONN_SAY[conn]}>
      {conn === 'pssh' && <CardGlyph name="link" />}
      <span>SSH</span>
    </span>
  )
}

/** Where the dialog acts: the session's harness logo, its connection (SSH;
 *  with the link mark, in green, when it is kept there) and its machine by
 *  the machine's own name (Local on this computer). */
export function WhereChip({ tab, testId }: { tab: WhereTab; testId?: string }) {
  const machines = useHostAccountsStore((s) => s.machines)
  const harness = tabHarness(tab)
  const machine = tabMachine(tab, machines as readonly HostMachineRef[])
  const conn = whereConn(tab)
  const title = whereTitle(tab, machine)
  return (
    <span className="nd-where" role="img" aria-label={title} title={title} data-testid={testId}>
      <HarnessPill harness={harness.kind === 'terminal' ? 'shell' : harness.provider} mark decorative />
      {conn !== 'local' && <ConnChip conn={conn} testId={testId ? `${testId}-conn` : undefined} />}
      <span className="nd-mach" data-testid={testId ? `${testId}-machine` : undefined}>{machine}</span>
    </span>
  )
}

/** The title row: the title, cut with an ellipsis when it is long (its whole
 *  text on a rest of the pointer), and the where-chip on its right. */
export function NdTitle({ id, title, where, testId, uxId }: { id: string; title: string; where?: React.ReactNode; testId?: string; uxId?: string }) {
  return (
    <div className="flex items-center gap-3 px-[18px] pt-4">
      <h2 id={id} className="flex-1 min-w-0 m-0 truncate text-[15px] leading-5 font-semibold" style={{ color: 'var(--text-primary)' }} title={title} data-testid={testId} data-ux-id={uxId}>
        {title}
      </h2>
      {where}
    </div>
  )
}

/** The one line under the title. */
export function NdLine({ id, children, testId }: { id?: string; children: React.ReactNode; testId?: string }) {
  return <p id={id} className="nd-line" data-testid={testId}>{children}</p>
}

export interface NdChoice<K extends string> {
  key: K
  /** Its name, one to three words (a node where part of it is the user's own text). */
  name: React.ReactNode
  /** What it does, a few words beside it. */
  sub: React.ReactNode
  /** The approved design's id for `sub` (the command dialog's note beside
   *  the machine's row, cb-where-session-machine-note). */
  subUxId?: string
  testId?: string
  /** A mark at the row's end, after `sub` (the command dialog's place
   *  marks: this computer's, or the machine's connection). */
  mark?: React.ReactNode
  /** Folded away: not drawn and not reached by the arrow keys (the command
   *  dialog's session's machine row of a Session button on a tab on this
   *  computer). */
  folded?: boolean
  /** Drawn under the row above it, indented (a container under its machine). */
  indent?: boolean
  /** The row's whole name on a rest of the pointer, for a name its box cuts. */
  title?: string
  uxId?: string
}

/**
 * The choices: a tray of rows, one picked (a radio group). The one picked is
 * lit: its surface comes up and a light comes in through its left edge,
 * fading, never jumping. A press, or the arrow keys, picks; the dialog's
 * action does it.
 */
export function NdChoices<K extends string>({ label, choices, value, onPick, disabled = false, testId }: {
  label: string
  choices: ReadonlyArray<NdChoice<K>>
  value: K
  onPick: (key: K) => void
  disabled?: boolean
  testId?: string
}) {
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    if (disabled) return
    const live = choices.filter((c) => !c.folded)
    if (live.length === 0) return
    const at = live.findIndex((c) => c.key === value)
    // None picked (the command dialog's place a build does not know): the
    // first arrow picks the first row, or the last.
    const next = at === -1
      ? live[e.key === 'ArrowDown' ? 0 : live.length - 1]
      : live[(at + (e.key === 'ArrowDown' ? 1 : live.length - 1)) % live.length]
    onPick(next.key)
    const row = (e.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-choice="${next.key}"]`)
    row?.focus()
  }
  // The group's one tab stop: the row picked, or, when none that shows is,
  // the first that shows, so the keyboard can still reach the group.
  const stop = choices.find((c) => !c.folded && c.key === value) ?? choices.find((c) => !c.folded)
  return (
    <div role="radiogroup" aria-label={label} className="nd-rows" onKeyDown={onKeyDown} data-testid={testId}>
      {choices.map((c) => {
        const on = c.key === value
        return (
          <button
            key={c.key}
            type="button"
            role="radio"
            aria-checked={on}
            aria-hidden={c.folded || undefined}
            tabIndex={c === stop ? 0 : -1}
            disabled={disabled}
            className={c.indent ? 'nd-row nd-row--sub focus-ring' : 'nd-row focus-ring'}
            title={c.title}
            onClick={() => onPick(c.key)}
            data-choice={c.key}
            data-folded={c.folded ? '' : undefined}
            data-testid={c.testId}
            data-ux-id={c.uxId}
          >
            <span className="nd-ring" aria-hidden="true" />
            <span className="nd-row-n">{c.name}</span>
            <span className="nd-row-s">{c.subUxId && c.sub ? <span data-ux-id={c.subUxId}>{c.sub}</span> : c.sub}{c.mark}</span>
          </button>
        )
      })}
    </div>
  )
}

/** One of the footer's buttons, the mockup's .btn: plain (Cancel), the action
 *  in the brand colour (`go`), the action in red (`danger`), or
 *  quiet (the config editor's Delete: muted, no fill). Its word fades in when
 *  it changes. */
export function NdButton({ go = false, danger = false, quiet = false, testId, className = '', children, ref, ...rest }: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  go?: boolean
  danger?: boolean
  quiet?: boolean
  testId?: string
  children: string
  ref?: React.Ref<HTMLButtonElement>
}) {
  return (
    <button
      ref={ref}
      type="button"
      className={`kr-btn ${go ? 'kr-btn--go' : ''} ${quiet ? 'kr-btn--quiet' : ''} inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors focus-ring h-7 text-xs disabled:opacity-40 disabled:cursor-not-allowed ${className}`}
      data-danger={danger ? '' : undefined}
      data-testid={testId}
      {...rest}
    >
      <span key={children} className="restart-word-in">{children}</span>
    </button>
  )
}

/** The footer: what stands apart on the left, then Cancel and the action. */
export function NdFooter({ left, children, testId, uxId }: { left?: React.ReactNode; children: React.ReactNode; testId?: string; uxId?: string }) {
  return (
    <div className="flex items-center gap-2 px-[18px] py-4" data-testid={testId} data-ux-id={uxId}>
      {left}
      <span className="flex-1" />
      {children}
    </div>
  )
}
