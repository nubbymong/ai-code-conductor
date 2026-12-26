// The Machines bar's shared sections (2.1.3-beta.32, lane L6; the approved
// mockup v3's bar): the sessions running on a machine, with End asked first
// ("Keep it" focused), and its accounts, folded to a count until asked, each
// with Open in Accounts (and, on another machine, Sign out, held back while a
// session runs on it there; the machine's own sign-in asks first).
import React, { useEffect, useRef, useState } from 'react'
import { MACHINE_ACTIONS } from '../../../shared/machine-reason-words'
import { RightBarSection } from '../RightBar'
import { signedInRows, type AccountRow, type RunningRow } from './model'
import { DotsButton, ItemMenu } from '../ui/ItemMenu'
import { machineAccountMenu, machineAccountsMenu, machineSessionMenu } from './machineMenus'
import { Chip, HarnessMark, InUsePill, MOTION, RowName, Tray, TrayRow } from './parts'
import { MACHINES_PAGE_WORDS as W, inUseLabel, signedInCountText } from './words'

/** A question under a row or at the top of the bar: its words (an action, a
 *  name from data, a question mark), the action in the danger colour, then
 *  Keep it, which takes the focus. */
export function Question({ action, name, confirm, onConfirm, onKeep, line, more, testId }: {
  /** The question's verb ("End", "Remove", "Sign out"). */
  action: string
  name: string
  /** The confirm button's words (the verb, or Remove anyway). */
  confirm: string
  onConfirm: () => void
  onKeep: () => void
  /** A reason line in place of the question (Remove of a machine that does not answer). */
  line?: string
  /** A second line under the question ("2 accounts signed in"). */
  more?: string
  testId?: string
}) {
  const keep = useRef<HTMLButtonElement>(null)
  useEffect(() => { keep.current?.focus() }, [line])
  const label = `${action} ${name}?`
  return (
    <div
      role="group"
      aria-label={label}
      className="flex items-center gap-2 flex-wrap rounded-[8px] px-2.5 py-2 my-1"
      style={{ background: 'color-mix(in srgb, var(--status-danger) 9%, transparent)', border: '1px solid color-mix(in srgb, var(--status-danger) 40%, transparent)' }}
      onClick={(e) => e.stopPropagation()}
      data-testid={testId}
    >
      {line
        ? <span className="min-w-0 text-[12px] leading-5" style={{ color: 'var(--text-primary)' }} data-reason="code" data-reason-line="" data-testid={testId ? `${testId}-line` : undefined}>{line}</span>
        : (
            <span className="flex flex-col min-w-0">
              <span className="min-w-0 truncate text-[12px] leading-5" style={{ color: 'var(--text-primary)' }} data-testid={testId ? `${testId}-text` : undefined}>
                <span>{action} </span><span data-copy="data">{name}</span><span>?</span>
              </span>
              {more && <span className="text-[11px] leading-4" style={{ color: 'var(--text-muted)' }} data-testid={testId ? `${testId}-more` : undefined}>{more}</span>}
            </span>
          )}
      {/* The two buttons stay in one row, at the right, however long the words are. */}
      <span className="ml-auto flex items-center gap-2">
        <button
          type="button"
          onClick={onConfirm}
          className="h-6 px-2.5 rounded-[6px] text-[12px] font-semibold focus-ring"
          style={{ background: 'var(--status-danger)', color: 'var(--text-on-brand)' }}
          data-testid={testId ? `${testId}-confirm` : undefined}
        >
          {confirm}
        </button>
        <button
          ref={keep}
          type="button"
          onClick={onKeep}
          className="h-6 px-2.5 rounded-[6px] text-[12px] font-medium focus-ring"
          style={{ background: 'var(--surface-overlay)', color: 'var(--text-secondary)' }}
          data-testid={testId ? `${testId}-keep` : undefined}
        >
          {MACHINE_ACTIONS.keepIt}
        </button>
      </span>
    </div>
  )
}

/** A session on no account: its connection's pill. SSH Persistent and SSH
 *  read as the mockup's .cpill (the link mark and "SSH", in green, for SSH
 *  Persistent; "SSH" in blue), the whole words as the pill's name and hover;
 *  a terminal's words stand as they are. */
export function ConnectionPill({ words, testId }: { words: string; testId?: string }) {
  if (words === W.sshPersistent || words === W.ssh) {
    const kept = words === W.sshPersistent
    return (
      <span
        role="img"
        aria-label={words}
        title={words}
        className="inline-flex items-center gap-[3px] h-[18px] pl-[7px] pr-[6px] rounded-full text-[8.5px] leading-none font-bold tracking-[.06em] shrink-0"
        style={{ color: kept ? 'var(--color-green)' : 'var(--color-blue)', background: 'color-mix(in srgb, var(--text-primary) 8%, transparent)' }}
        data-conn={kept ? 'pssh' : 'ssh'}
        data-testid={testId}
      >
        {kept && (
          <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
          </svg>
        )}
        <span aria-hidden>{W.ssh}</span>
      </span>
    )
  }
  return (
    <span className="inline-flex items-center h-[18px] px-[7px] rounded-full text-[10px] font-semibold shrink-0" style={{ color: 'var(--text-secondary)', background: 'var(--surface-overlay)' }} data-testid={testId}>{words}</span>
  )
}

/** A session row in the bar, with what its menu offers. */
export interface BarSession extends RunningRow {
  goTo?: () => void
  reattach?: () => void
  /** Ends it; the row asks first. */
  end?: () => void
}

/** The mockup's mono meta (`.meta`, as a session card's): a Running row's
 *  account (lane V2, review finding 17). */
export const META_STYLE: React.CSSProperties = { fontFamily: "'JetBrains Mono', ui-monospace, monospace", color: 'var(--text-muted)' }

/** The sessions running on a machine: "Running" and the count, then a tray
 *  of rows (its name, the account it runs on, its menu). */
export function RunningSection({ machine, rows, empty, busy, headingRef, testId }: {
  machine: string
  rows: readonly BarSession[]
  /** The words in place of an empty list ("No sessions", "Not available"). */
  empty: string
  busy: boolean
  headingRef?: React.Ref<HTMLHeadingElement>
  testId: string
}) {
  const [asking, setAsking] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ key: string; at: HTMLElement } | null>(null)
  const triggers = useRef(new Map<string, HTMLElement | null>())
  useEffect(() => { if (asking && !rows.some((r) => r.key === asking)) setAsking(null) }, [rows, asking])
  return (
    <section className="px-4 pt-3 pb-4 border-t first:border-t-0 first:pt-4" style={{ borderColor: 'var(--border-subtle)' }} data-testid={testId}>
      <h3 ref={headingRef} tabIndex={-1} className="flex items-baseline gap-2 h-7 text-[12px] leading-5 font-medium whitespace-nowrap outline-none" style={{ color: 'var(--text-secondary)' }}>
        <span>{W.running}</span>
        {rows.length > 0 && <span className="text-[11px] font-normal tabular-nums" style={{ color: 'var(--text-muted)' }} data-copy="data" data-testid={`${testId}-count`}>{rows.length}</span>}
      </h3>
      {rows.length === 0
        ? <p className="text-[12px] leading-5" style={{ color: 'var(--text-muted)' }} data-testid={`${testId}-empty`}>{empty}</p>
        : (
            <Tray label={`${W.running}, ${machine}`} testId={`${testId}-list`}>
              {rows.map((r) => {
                const items = machineSessionMenu({ busy }, { goTo: r.goTo, reattach: r.reattach, end: r.end ? () => setAsking(r.key) : undefined }, `${testId}-menu`)
                const tabWord = r.inTab ? W.inATab : W.noTab
                return (
                  <React.Fragment key={r.key}>
                    <TrayRow testId={`${testId}-row`} data-key={r.key} data-in-tab={r.inTab ? 'true' : 'false'}>
                      <RowName text={r.name} testId={`${testId}-name`} />
                      <span className="flex items-center gap-[5px] min-w-0 ml-auto overflow-hidden whitespace-nowrap">
                        <Chip colour={r.account?.colour} off={!r.inTab} label={r.word || tabWord} title={r.word || tabWord} testId={`${testId}-chip`} />
                        {r.account && <span className="min-w-0 truncate text-[10px] leading-[14px]" style={META_STYLE} title={r.account.name} data-copy="data" data-testid={`${testId}-account`}>{r.account.name}</span>}
                        {!r.account && r.connection && <ConnectionPill words={r.connection} testId={`${testId}-connection`} />}
                      </span>
                      <span ref={(el) => { triggers.current.set(r.key, el) }} className="flex shrink-0">
                        {items.length > 0 && <DotsButton className="svc-dots focus-ring" label={`${r.name}: ${W.actions}`} expanded={menu?.key === r.key} onOpen={(b) => setMenu((x) => (x?.key === r.key ? null : { key: r.key, at: b }))} testId={`${testId}-menu`} />}
                        {menu?.key === r.key && items.length > 0 && (
                          <ItemMenu label={`${r.name}: ${W.actions}`} items={items} at={menu.at} onClose={() => setMenu(null)} testId={`${testId}-menu-menu`} />
                        )}
                      </span>
                    </TrayRow>
                    {asking === r.key && r.end && (
                      <Question
                        action={MACHINE_ACTIONS.end}
                        name={r.name}
                        confirm={MACHINE_ACTIONS.end}
                        onConfirm={() => { setAsking(null); r.end?.() }}
                        onKeep={() => { setAsking(null); triggers.current.get(r.key)?.querySelector('button')?.focus() }}
                        testId={`${testId}-question`}
                      />
                    )}
                  </React.Fragment>
                )
              })}
            </Tray>
          )}
    </section>
  )
}

/** The key of the Accounts section's own menu, beside its rows' keys (provider:id). */
const SECTION = 'section'

/** The accounts on a machine, folded to "Accounts" and the count until asked. */
export function AccountsSection({ machine, rows, open, onToggle, onOpenAccounts, onOpenAccount, onSignOut, busy, testId }: {
  machine: string
  rows: readonly AccountRow[]
  open: boolean
  onToggle: () => void
  onOpenAccounts: () => void
  onOpenAccount: (row: AccountRow) => void
  /** Another machine's: sign it out there. The machine's own sign-in asks
   *  first; 'confirm' (main read it as the machine's own) asks then. */
  onSignOut?: (row: AccountRow, confirmMachineOwn: boolean) => Promise<'done' | 'confirm'>
  busy: boolean
  testId: string
}) {
  const listId = `${testId}-list`
  const [asking, setAsking] = useState<string | null>(null)
  // The open menu: the section's, or an account row's (by its key).
  const [menu, setMenu] = useState<{ key: string; at: HTMLElement } | null>(null)
  const toggleMenu = (key: string, at: HTMLElement) => setMenu((x) => (x?.key === key ? null : { key, at }))
  return (
    <RightBarSection testId={testId}>
      <h3 className="flex items-center gap-2 h-7 text-[12px] leading-5 font-medium whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={onToggle}
          className="inline-flex items-center gap-2 h-6 -ml-1.5 px-1.5 rounded-[6px] focus-ring hover:bg-[var(--surface-overlay)]"
          data-testid={`${testId}-toggle`}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ color: 'var(--text-muted)', transform: open ? 'rotate(90deg)' : undefined, transition: `transform ${MOTION}` }}>
            <path d="M3.5 1.5L7 5 3.5 8.5" />
          </svg>
          <span>{W.accounts}</span>
          <span className="text-[11px] font-normal tabular-nums" style={{ color: 'var(--text-muted)' }} data-testid={`${testId}-count`}>{signedInCountText(signedInRows(rows))}</span>
        </button>
        <span className="ml-auto flex">
          <DotsButton className="svc-dots focus-ring" label={`${W.accounts}: ${W.actions}`} expanded={menu?.key === SECTION} onOpen={(b) => toggleMenu(SECTION, b)} testId={`${testId}-menu`} />
          {menu?.key === SECTION && (
            <ItemMenu label={`${W.accounts}: ${W.actions}`} items={machineAccountsMenu({ openAccounts: onOpenAccounts }, `${testId}-menu`)} at={menu.at} onClose={() => setMenu(null)} testId={`${testId}-menu-menu`} />
          )}
        </span>
      </h3>
      {open && rows.length > 0 && (
        <Tray label={`${W.accounts}, ${machine}`} id={listId} testId={listId}>
          {rows.map((a) => {
            const items = machineAccountMenu(
              { signOut: !!a.signOut && !!onSignOut, machineOwn: a.state === 'machine-own', inUse: a.inUse, busy },
              {
                openInAccounts: () => onOpenAccount(a),
                signOut: () => {
                  if (!onSignOut) return
                  if (a.state === 'machine-own') { setAsking(a.key); return }
                  void onSignOut(a, false).then((r) => { if (r === 'confirm') setAsking(a.key) })
                },
              },
              `${testId}-row-menu`,
            )
            return (
              <React.Fragment key={a.key}>
                <TrayRow testId={`${testId}-row`} data-key={a.key} data-state={a.state ?? undefined}>
                  <HarnessMark provider={a.provider} />
                  <Chip colour={a.colour} />
                  <RowName text={a.name} testId={`${testId}-name`} />
                  {a.role && <span className="shrink-0 text-[11px] leading-[18px]" style={{ color: 'var(--text-muted)' }} data-testid={`${testId}-role`}>{a.role}</span>}
                  <span className="ml-auto flex items-center gap-1.5 shrink-0" title={a.inUse > 0 || a.signedIn !== true || a.state === 'someone-else' ? undefined : W.signedIn} data-testid={`${testId}-end`}>
                    {a.inUse > 0 && <InUsePill n={a.inUse} label={inUseLabel(a.inUse)} testId={`${testId}-in-use`} />}
                  </span>
                  <DotsButton className="svc-dots focus-ring" label={`${a.name}: ${W.actions}`} expanded={menu?.key === a.key} onOpen={(b) => toggleMenu(a.key, b)} testId={`${testId}-row-menu`} />
                  {menu?.key === a.key && (
                    <ItemMenu label={`${a.name}: ${W.actions}`} items={items} at={menu.at} onClose={() => setMenu(null)} testId={`${testId}-row-menu-menu`} />
                  )}
                </TrayRow>
                {asking === a.key && onSignOut && (
                  <Question
                    action={MACHINE_ACTIONS.signOut}
                    name={a.name}
                    confirm={MACHINE_ACTIONS.signOut}
                    onConfirm={() => { setAsking(null); void onSignOut(a, true) }}
                    onKeep={() => setAsking(null)}
                    testId={`${testId}-question`}
                  />
                )}
              </React.Fragment>
            )
          })}
        </Tray>
      )}
    </RightBarSection>
  )
}
