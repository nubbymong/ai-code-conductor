// The Machines page's "Other machines" (2.1.3-beta.32, lane L6; planning
// #540 and the approved mockup "Accounts and Machines" v3, canvas 0ea53e5e):
// the section's title, Add a machine and its menu (How it works), the
// contexts with their counts, then each machine as a tile, two to a row (one
// under 600 px of list). A machine's name is the machine's own (its host's
// name, from its first Check on) unless one was written for it (D39, #551).
//
// What a machine's bar reads of it is said here too: the assistants it runs
// (Claude Code and Codex, each its version or its reason), the rows of its
// Connection section, and why it needs a Check. The page's reads and actions
// are machines/useRemoteMachines.ts; its parts are under machines/.
import React, { useEffect, useRef, useState } from 'react'
import { MACHINE_ACTIONS, MACHINE_REASON_WORDS, MACHINE_WORDS, type MachineReasonCode } from '../../shared/machine-reason-words'
import { REMOTE_ROUTE_POINTS, type RemoteMachineSessions, type RemoteMachineView, type RemoteMachinesState } from '../../shared/remote-machines'
import type { ProviderId } from '../../shared/providers'
import { PROVIDER_NAMES } from '../provider-names'
import { LineButton } from './rows/RowParts'
import { RemoteCard } from './machines/Cards'
import { MachineMenu } from './machines/MachineMenu'
import type { ConnectionRow, HarnessRow, Reason } from './machines/Bars'
import { MACHINE_CONTEXTS, type MachineContext, type RemoteState, type RunningRow, contextCounts, inContext } from './machines/model'
import { MOTION, ReasonLine } from './machines/parts'
import { MACHINES_PAGE_WORDS as W } from './machines/words'

/** The assistants a machine's Software section lists: Claude Code, then
 *  Codex, each with its version, or the reason its Check gave (no CLI build
 *  for that machine, Claude Code not found). One neither found nor refused
 *  is left out. */
export function harnessesOf(m: Pick<RemoteMachineView, 'claudeVersion' | 'codexVersion' | 'noCliNote' | 'noClaudeNote'>): HarnessRow[] {
  const rows: Array<{ provider: ProviderId; version?: string; code?: MachineReasonCode }> = [
    { provider: 'claude', version: m.claudeVersion, code: m.noClaudeNote ? 'no-claude' : m.noCliNote ? 'no-cli-build' : undefined },
    { provider: 'codex', version: m.codexVersion, code: m.noCliNote ? 'no-cli-build' : undefined },
  ]
  return rows
    .filter((r) => !!r.version || !!r.code)
    .map((r) => ({ provider: r.provider, name: PROVIDER_NAMES[r.provider], ...(r.version ? { version: r.version } : { code: r.code }) }))
}

/** A machine's Connection rows: SSH Persistent (kept, off, the usual path),
 *  a WSL distribution's sessions, and sessions its helper could not list. */
export function connectionRowsOf(m: Pick<RemoteMachineView, 'persistentCode' | 'persistentTone' | 'persistentNote' | 'wslNote'>, switchOn: boolean, listed: RemoteMachineSessions | undefined): ConnectionRow[] {
  if (!switchOn) return []
  const rows: ConnectionRow[] = []
  if (m.persistentCode) rows.push({ code: m.persistentCode, ...(m.persistentNote ? { title: m.persistentNote } : {}), warn: m.persistentTone === 'warn' })
  if (m.wslNote) rows.push({ code: 'wsl', title: m.wslNote })
  if (listed && !listed.ok) rows.push({ code: listed.whyCode ?? 'sessions-not-listed', ...(listed.why ? { title: listed.why } : {}), warn: true })
  return rows
}

/** The top of a machine's bar while it needs a Check (its last Check's
 *  reason), or did not answer (when it last answered: "Last seen 08:15",
 *  the time as the page formats it; never seen: its last Check's reason).
 *  None while it is reachable. */
export function needsCheckOf(m: Pick<RemoteMachineView, 'lastCheckCode' | 'lastCheckData' | 'lastCheck'>, state: RemoteState, seen?: string | null): Reason | null {
  if (state === 'down' && seen) return { seen }
  if (state !== 'check' && state !== 'down') return null
  if (m.lastCheckCode) return { code: m.lastCheckCode, ...(m.lastCheckData ? { data: m.lastCheckData } : {}) }
  return m.lastCheck?.detail ? { data: m.lastCheck.detail } : { code: state === 'down' ? 'no-answer' : 'other-helper' }
}

/** One other machine as its card draws it. */
export interface OtherMachine {
  m: RemoteMachineView
  state: RemoteState
  rows: RunningRow[]
  accounts: number
}

/** How remote tabs work: the menu's one item, its points in a panel under
 *  the contexts row until it is closed. */
function HowItWorks({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { ref.current?.focus() }, [])
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="region"
      aria-label={W.howItWorks}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() } }}
      className="relative mb-3 px-3 py-2.5 rounded-[10px] border text-[11.5px] leading-4 outline-none"
      style={{ background: 'var(--surface-overlay)', borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
      data-copy="help"
      data-testid="remote-route-note"
    >
      <ul className="list-disc pl-4 pr-6 space-y-1">{REMOTE_ROUTE_POINTS.map((p) => <li key={p}>{p}</li>)}</ul>
      <button type="button" aria-label={W.close} onClick={onClose} className="absolute top-2 right-2 w-5 h-5 inline-flex items-center justify-center rounded focus-ring" style={{ color: 'var(--text-muted)' }} data-testid="remote-route-note-close">
        <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden><path d="M2 2l6 6M8 2l-6 6" /></svg>
      </button>
    </div>
  )
}

/** The section's title row: Other machines, preview, Add a machine, its menu. */
function Head({ adding, canAdd, onAdd, onHow }: { adding: boolean; canAdd: boolean; onAdd: () => void; onHow: () => void }) {
  return (
    <div className="flex items-center gap-2 min-h-7 flex-wrap">
      <h2 className="m-0 text-[10px] leading-4 font-bold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }} data-testid="remote-machines-title">{W.otherMachines}</h2>
      <span className="text-[10px] leading-4" style={{ color: 'var(--text-muted)' }} data-testid="remote-machines-preview">{W.preview}</span>
      <span className="flex-1" />
      <button
        type="button"
        aria-pressed={adding}
        disabled={!canAdd}
        onClick={onAdd}
        className="inline-flex items-center h-7 px-2.5 rounded-[7px] border text-[12px] font-medium focus-ring disabled:opacity-40"
        style={adding
          ? { background: 'var(--surface-raised)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }
          : { background: 'transparent', borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
        data-testid="remote-add"
      >
        {MACHINE_ACTIONS.addMachine}
      </button>
      <span className="-ml-0.5 flex">
        <MachineMenu items={[{ key: 'how', label: W.howItWorks, onSelect: onHow }]} label={`${W.otherMachines}: ${W.actions}`} testId="remote-machines-menu" />
      </span>
    </div>
  )
}

export function OtherMachines({ state, readFailed, machines, context, onContext, oneColumn, current, adding, now, onOpen, onOpenAccounts, onCheck, onRename, onAdd, onTurnOn, onRefresh }: {
  state: RemoteMachinesState | null
  readFailed: boolean
  machines: readonly OtherMachine[]
  context: MachineContext
  onContext: (c: MachineContext) => void
  oneColumn: boolean
  /** The machine whose bar is open. */
  current: string | null
  /** The Add panel is open. */
  adding: boolean
  now: number
  onOpen: (did: string) => void
  onOpenAccounts: (did: string) => void
  onCheck: (did: string) => void
  onRename: (did: string, name: string) => void
  onAdd: () => void
  onTurnOn: () => void
  onRefresh: () => void
}) {
  const [how, setHow] = useState(false)
  const toggleHow = () => setHow((h) => !h)
  if (!state) {
    if (!readFailed) return null
    return (
      <section className="mt-6" aria-label={W.otherMachines} data-testid="remote-machines">
        <Head adding={adding} onAdd={onAdd} canAdd={false} onHow={toggleHow} />
        <div className="flex items-center gap-2 min-h-7" data-testid="remote-not-read">
          <span className="text-[12px] leading-5" style={{ color: 'var(--text-secondary)' }}>{MACHINE_WORDS.notRead}</span>
          <ReasonLine code="remote-state-unread" bare />
          <LineButton onClick={onRefresh} testId="remote-refresh">{MACHINE_ACTIONS.refresh}</LineButton>
        </div>
        {how && <HowItWorks onClose={() => setHow(false)} />}
      </section>
    )
  }
  const counts = contextCounts(state.machines)
  const shown = machines.filter((x) => inContext(x.m, context))
  // Section 3.4: Add cannot work where remote sessions do not exist on this
  // system, where the build carries no helper for other machines, or where
  // the list did not load. A state and one reason line then, and Add is not
  // offered; the machines a read did list still show.
  const notAvailable = !state.available || !state.bundled.ok
  const listed = state.available && state.machines.length > 0
  return (
    <section className="mt-6" aria-label={W.otherMachines} data-testid="remote-machines" data-cols={oneColumn ? '1' : '2'}>
      <Head adding={adding} onAdd={onAdd} canAdd={!notAvailable && state.switchOn} onHow={toggleHow} />
      {notAvailable && (
        <div className="flex items-center gap-2 min-h-7" data-testid="remote-not-available">
          <span className="text-[12px] leading-5" style={{ color: 'var(--text-secondary)' }}>{(state.bundledCode && MACHINE_REASON_WORDS[state.bundledCode].state) || MACHINE_WORDS.notAvailable}</span>
          {state.bundledCode && <ReasonLine code={state.bundledCode} bare />}
          {!state.bundledCode && !state.bundled.ok && <ReasonLine fallback={state.bundled.why} bare />}
          {state.bundledCode && MACHINE_REASON_WORDS[state.bundledCode].action === MACHINE_ACTIONS.refresh && <LineButton onClick={onRefresh} testId="remote-refresh">{MACHINE_ACTIONS.refresh}</LineButton>}
        </div>
      )}
      {state.available && !state.switchOn && (
        <div className="flex items-center gap-2 min-h-7" data-testid="remote-off">
          <span className="text-[12px] leading-5" style={{ color: 'var(--text-secondary)' }}>{MACHINE_WORDS.remoteOff}</span>
          <LineButton onClick={onTurnOn} testId="remote-turn-on">{MACHINE_ACTIONS.turnOn}</LineButton>
        </div>
      )}
      {!notAvailable && state.switchOn && state.machines.length === 0 && (
        <div className="flex items-center gap-2 min-h-7" data-testid="remote-none">
          <span className="text-[12px] leading-5" style={{ color: 'var(--text-secondary)' }}>{MACHINE_WORDS.noMachines}</span>
        </div>
      )}
      {listed && (
        <div className="flex items-center gap-2 h-8 mt-1 mb-2 text-[12px] leading-4">
          <div role="tablist" aria-label={W.otherMachines} className="flex items-center gap-1 min-w-0" data-testid="machines-contexts">
            {MACHINE_CONTEXTS.map((c) => (
              <button
                key={c.key}
                type="button"
                role="tab"
                aria-selected={context === c.key}
                onClick={() => onContext(c.key)}
                className="shrink-0 inline-flex items-center gap-1.5 px-2 py-1 rounded-[6px] text-[12px] leading-4 whitespace-nowrap focus-ring hover:text-[var(--text-secondary)]"
                style={context === c.key
                  ? { background: 'var(--surface-raised)', color: 'var(--text-primary)', boxShadow: 'inset 0 0 0 1px var(--border-subtle)', transition: `color ${MOTION}, background-color ${MOTION}` }
                  : { color: 'var(--text-muted)', transition: `color ${MOTION}, background-color ${MOTION}` }}
                data-testid={`machines-context-${c.key}`}
              >
                {c.word}
                <span className="text-[10.5px] tabular-nums" style={{ color: 'var(--text-muted)' }} data-copy="data" data-testid={`machines-context-${c.key}-count`}>{counts[c.key]}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {how && <HowItWorks onClose={() => setHow(false)} />}
      {listed && (shown.length === 0
        ? <p role="status" className="pt-5 pb-2.5 text-center text-[12px]" style={{ color: 'var(--text-muted)' }} data-testid="machines-no-match">{W.noMatch}</p>
        : (
            <ul
              className="grid m-0 p-0"
              style={{ gridTemplateColumns: oneColumn ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))', columnGap: 10, marginBottom: -10 }}
              data-cols={oneColumn ? '1' : '2'}
              data-testid="remote-machine-list"
            >
              {shown.map((x) => (
                <RemoteCard
                  key={x.m.did}
                  m={x.m}
                  state={x.state}
                  current={current === x.m.did}
                  rows={x.rows}
                  accounts={x.accounts}
                  oneColumn={oneColumn}
                  now={now}
                  onOpen={() => onOpen(x.m.did)}
                  onOpenAccounts={() => onOpenAccounts(x.m.did)}
                  onCheck={() => onCheck(x.m.did)}
                  onRename={(n) => onRename(x.m.did, n)}
                />
              ))}
            </ul>
          ))}
    </section>
  )
}
