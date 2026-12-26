// The Machines page's "Other machines" (2.1.3-beta.32, lane L6;
// the approved mockup "Accounts and Machines" v3, canvas 0ea53e5e):
// the section's title and Add a machine, the contexts with their counts
// (each count only above 0), then each machine as a tile, two to a row (one
// under 600 px of list). A machine's name is the machine's own (its host's
// name, from its first Check on) unless one was written for it (D39, #551).
//
// What a machine's bar reads of it is said here too: the assistants it runs
// (Claude Code and Codex, each its version or its reason), the rows of its
// Connection section, and why it needs a Check. The page's reads and actions
// are machines/useRemoteMachines.ts; its parts are under machines/.
import React, { useState } from 'react'
import { lastCheckLine, MACHINE_ACTIONS, MACHINE_REASON_WORDS, MACHINE_WORDS, type MachineReasonCode } from '../../shared/machine-reason-words'
import { refusalPlaceOf } from '../../shared/machine-setup-rows'
import type { RemoteMachineSessions, RemoteMachineView, RemoteMachinesState } from '../../shared/remote-machines'
import type { ProviderId } from '../../shared/providers'
import { REACH_FINAL_WORDS } from '../../shared/machine-reach'
import { PROVIDER_NAMES } from '../provider-names'
import { LineButton } from './rows/RowParts'
import { RemoteCard } from './machines/Cards'
import { DotsButton, ItemMenu } from './ui/ItemMenu'
import { otherMachinesMenu } from './machines/machineMenus'
import { openGuideCard } from '../utils/openGuide'
import type { ConnectionRow, HarnessRow, Reason } from './machines/Bars'
import type { SetupModel } from '../../shared/machine-setup-rows'
import { MACHINE_CONTEXTS, type MachineContext, type OwnerReading, type RemoteState, type RunningRow, contextCounts, inContext } from './machines/model'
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
 *  a WSL distribution's sessions, and sessions its helper could not list.
 *  (2.1.3-beta.38, the remote cutover: shown always, with no switch.) */
export function connectionRowsOf(m: Pick<RemoteMachineView, 'persistentCode' | 'persistentTone' | 'persistentNote' | 'wslNote'>, listed: RemoteMachineSessions | undefined): ConnectionRow[] {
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
export function needsCheckOf(m: Pick<RemoteMachineView, 'kind' | 'signIn' | 'lastCheckCode' | 'lastCheckData' | 'lastCheck'>, state: RemoteState, seen?: string | null, owner?: OwnerReading): Reason | null {
  // Lane MACP43: a Check a machine refused names the setting to look at and where it is, the words a tab's note gives, first.
  // The owner's word decides over the record: where it says the machine is out as something else, no setting is named. Its Ping only is
  // a Check's silent: the machine answered the owner's one ping, which a Check does not send.
  const how = owner?.how === 'ping' ? 'silent' : owner?.how
  const reach = how === undefined || how === m.lastCheck?.reach?.how ? m.lastCheck?.reach : undefined
  const place = reach ? refusalPlaceOf(m, reach.how, reach.missed) : ''
  const wrap = place ? true : undefined
  const named = (rest: string): string => (place ? `${place}. ${rest}` : rest)
  if (state === 'down' && seen) return place ? { data: named(lastCheckLine(seen)), wrap } : { seen }
  if (state !== 'check' && state !== 'down') return null
  // 2.1.3-beta.42 (REACH41 PR 7): a machine the owner stopped at Needs Check says the owner's own word for what it stopped at, not the
  // record's last Check's reason; an owner reading with no word of its own leaves the record's.
  const ownerWord = state === 'check' && owner?.state === 'needs-check' && owner.how !== undefined ? REACH_FINAL_WORDS[owner.how] : undefined
  if (ownerWord) return { text: named(ownerWord), wrap }
  if (m.lastCheckCode) return { code: m.lastCheckCode, ...(m.lastCheckData ? { data: m.lastCheckData } : {}) }
  return m.lastCheck?.detail ? { data: named(m.lastCheck.detail), wrap } : { code: state === 'down' ? 'no-answer' : 'other-helper' }
}

/** One other machine as its card draws it. */
export interface OtherMachine {
  m: RemoteMachineView
  state: RemoteState
  /** What main's owner of the tries says of it while it lists the machine (REACH41 PR 6): it decides the card's state and its context. */
  owner?: OwnerReading
  rows: RunningRow[]
  accounts: number
  /** What its last Check found missing (MACP41 stage 8): its card says how many; null where nothing is. */
  setup?: SetupModel | null
}

/** The Feature Guide's feature How it works opens: Machines, which shows how
 *  remote tabs work (src/shared/guide/walks/machines.json). */
export const MACHINES_GUIDE_CARD = 'machines'

/** The section's title row: Other machines, preview, Add a machine, and its
 *  "..." menu. The title is the mockup's (14 px, 500, the primary colour;
 *  preview 11 px): the owner's 10 px rule (note a3) is for the sidebar's
 *  group names. How remote tabs work is not on the page (plan section 3.4:
 *  the Feature Guide's Machines card carries it, lane L10): the menu's How
 *  it works opens that card (2.1.3-beta.34, lane ND; the approved mockup
 *  v3's kebab-other-machines). */
function Head({ adding, canAdd, onAdd, addRef }: { adding: boolean; canAdd: boolean; onAdd: () => void; addRef?: React.Ref<HTMLButtonElement> }) {
  const [moreAt, setMoreAt] = useState<HTMLElement | null>(null)
  return (
    <div className="flex items-center gap-2 min-h-7 flex-wrap">
      <h2 className="m-0 text-[14px] leading-5 font-medium" style={{ color: 'var(--text-primary)' }} data-testid="remote-machines-title">{W.otherMachines}</h2>
      <span className="text-[11px] leading-5" style={{ color: 'var(--text-muted)' }} data-testid="remote-machines-preview">{W.preview}</span>
      <span className="flex-1" />
      <button
        ref={addRef}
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
      <DotsButton className="svc-dots focus-ring" label={W.otherMachinesActions} expanded={!!moreAt} onOpen={(b) => setMoreAt((at) => (at ? null : b))} testId="remote-machines-more" />
      {moreAt && (
        <ItemMenu
          label={W.otherMachinesActions}
          items={otherMachinesMenu({ howItWorks: () => openGuideCard(MACHINES_GUIDE_CARD) }, 'remote-machines-more')}
          at={moreAt}
          onClose={() => setMoreAt(null)}
          testId="remote-machines-more-menu"
        />
      )}
    </div>
  )
}

export function OtherMachines({ state, readFailed, machines, context, onContext, oneColumn, current, lit = false, adding, now, onOpen, onOpenAccounts, onOpenSetup, onCheck, onRename, onAdd, addRef, onRefresh }: {
  state: RemoteMachinesState | null
  readFailed: boolean
  machines: readonly OtherMachine[]
  context: MachineContext
  onContext: (c: MachineContext) => void
  oneColumn: boolean
  /** The machine whose bar is open. */
  current: string | null
  /** A card is open (this computer's or one of these): the others step back. */
  lit?: boolean
  /** The Add panel is open. */
  adding: boolean
  now: number
  onOpen: (did: string) => void
  onOpenAccounts: (did: string) => void
  /** A card's count of what it needs: opens its bar on Setup. */
  onOpenSetup: (did: string) => void
  onCheck: (did: string) => void
  /** Renames it; false when main refused (the card puts the name back). */
  onRename: (did: string, name: string) => Promise<boolean>
  onAdd: () => void
  /** Add a machine's button: the focus comes back to it as the panel closes
   *  (lane V2, review finding 9). */
  addRef?: React.Ref<HTMLButtonElement>
  onRefresh: () => void
}) {
  if (!state) {
    if (!readFailed) return null
    return (
      <section className="mt-6" aria-label={W.otherMachines} data-testid="remote-machines">
        <Head adding={adding} onAdd={onAdd} addRef={addRef} canAdd={false} />
        <div className="flex items-center gap-2 min-h-7" data-testid="remote-not-read">
          <span className="text-[12px] leading-5" style={{ color: 'var(--text-secondary)' }}>{MACHINE_WORDS.notRead}</span>
          <ReasonLine code="remote-state-unread" bare />
          <LineButton onClick={onRefresh} testId="remote-refresh">{MACHINE_ACTIONS.refresh}</LineButton>
        </div>
      </section>
    )
  }
  const ownerOf = new Map(machines.map((x) => [x.m.did, x.owner] as const))
  const counts = contextCounts(state.machines.map((m) => ({ reachable: m.reachable, checked: m.checked, owner: ownerOf.get(m.did) })))
  const shown = machines.filter((x) => inContext(x.m, context, x.owner))
  // Section 3.4: Add cannot work where remote sessions do not exist on this
  // system, where the build carries no helper for other machines, or where
  // the list did not load. A state and one reason line then, and Add is not
  // offered; the machines a read did list still show.
  const notAvailable = !state.available || !state.bundled.ok
  const listed = state.available && state.machines.length > 0
  return (
    <section className="mt-6" aria-label={W.otherMachines} data-testid="remote-machines" data-cols={oneColumn ? '1' : '2'}>
      <Head adding={adding} onAdd={onAdd} addRef={addRef} canAdd={!notAvailable} />
      {notAvailable && (
        <div className="flex items-center gap-2 min-h-7" data-testid="remote-not-available">
          <span className="text-[12px] leading-5" style={{ color: 'var(--text-secondary)' }}>{(state.bundledCode && MACHINE_REASON_WORDS[state.bundledCode].state) || MACHINE_WORDS.notAvailable}</span>
          {state.bundledCode && <ReasonLine code={state.bundledCode} bare />}
          {!state.bundledCode && !state.bundled.ok && <ReasonLine fallback={state.bundled.why} bare />}
          {state.bundledCode && MACHINE_REASON_WORDS[state.bundledCode].action === MACHINE_ACTIONS.refresh && <LineButton onClick={onRefresh} testId="remote-refresh">{MACHINE_ACTIONS.refresh}</LineButton>}
        </div>
      )}
      {/* The mockup's `.others .empty` (lane V2, review finding 18): the
          line centred under the title, as "No match" is. */}
      {!notAvailable && state.machines.length === 0 && (
        <p role="status" className="m-0 pt-5 pb-2.5 text-center text-[12px] leading-5" style={{ color: 'var(--text-secondary)' }} data-testid="remote-none">{MACHINE_WORDS.noMachines}</p>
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
                {counts[c.key] > 0 && <span className="text-[10.5px] tabular-nums" style={{ color: 'var(--text-muted)' }} data-copy="data" data-testid={`machines-context-${c.key}-count`}>{counts[c.key]}</span>}
              </button>
            ))}
          </div>
        </div>
      )}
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
                  // The others step back while a card is open; not one that
                  // needs you, or does not answer (the mockup's v7 rule).
                  stepBack={lit && current !== x.m.did && x.state !== 'check' && x.state !== 'down'}
                  rows={x.rows}
                  accounts={x.accounts}
                  setupCount={x.setup?.count ?? 0}
                  oneColumn={oneColumn}
                  now={now}
                  onOpen={() => onOpen(x.m.did)}
                  onOpenAccounts={() => onOpenAccounts(x.m.did)}
                  onOpenSetup={() => onOpenSetup(x.m.did)}
                  onCheck={() => onCheck(x.m.did)}
                  onRename={(n) => onRename(x.m.did, n)}
                />
              ))}
            </ul>
          ))}
    </section>
  )
}
