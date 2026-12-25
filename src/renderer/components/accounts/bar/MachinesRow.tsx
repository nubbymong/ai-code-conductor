// The account's Machines row in the right bar (2.1.3-beta.32,
// plan D37 and D54; the approved "Accounts
// page" mockup v1, as the Machines page draws its accounts count): the
// count of machines the account is signed in on, a button that opens their
// list (each machine by its own name), and beside it the menu that signs
// the account in on another machine, by D54's table (machineRows.ts). Sign
// in opens today's sign-in tab there; Adopt asks the store, and the app
// root's host asks the question and runs it. A machine's name is its Open
// only where the app can show that machine (onOpen): never a button that
// does nothing.
import React, { useId, useRef, useState } from 'react'
import { useOnChange } from '../../../stores/paneOcclusionStore'
import { DotsButton, ItemMenu, type MenuEntry } from '../../ui/ItemMenu'
import { FormRow, MUTED } from '../usage-parts'
import type { AccountMachines } from '../machineRows'
import { MACHINES, machinesCount, OPEN_MACHINE_TITLE, SIGN_IN_ON_ANOTHER, TICK_HINT, TICK_HOVER, useTheTokenOn } from '../words'

export interface MachinesRowProps {
  /** The account's key: the list closes when another account opens. */
  accountKey: string
  machines: AccountMachines
  onSignIn: (did: string) => void
  onAdopt: (did: string) => void
  /** Show the machine on the Machines page (null: This computer). Absent
   *  where the app cannot: each name is then plain text. */
  onOpen?: (did: string | null) => void
  /** A control beside the count (Lend, #443, fills it later). */
  control?: React.ReactNode
  /** 2.1.3-beta.44: with a setup token, each machine has a tick. `opened` rises when a new token's window closes: the
   *  list opens then, on its first tick. */
  ticks?: { on: ReadonlySet<string>; toggle: (did: string, on: boolean) => void; opened: number }
}

const chevron = (open: boolean) => (
  <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ transform: open ? 'rotate(90deg)' : undefined, transition: 'transform 120ms ease' }}>
    <path d="M4.5 2.5 8 6l-3.5 3.5" />
  </svg>
)

export function MachinesRow({ accountKey, machines, onSignIn, onAdopt, onOpen, control, ticks }: MachinesRowProps) {
  const { rows, count, offers } = machines
  // Open by itself while a sign-in tab runs (its row says Signing in).
  const signing = rows.some((r) => r.kind === 'signing-in')
  const [open, setOpen] = useState(signing)
  // Not at a show of a hidden page: the list the reader opened stays open.
  useOnChange(() => { setOpen(signing) }, [accountKey])
  useOnChange(() => { if (signing) setOpen(true) }, [signing])
  const focusTick = useRef(false)
  useOnChange(() => { if (ticks?.opened) { focusTick.current = true; setOpen(true) } }, [ticks?.opened])
  const firstTick = (el: HTMLInputElement | null) => { if (el && focusTick.current) { focusTick.current = false; el.focus() } }
  const firstMachine = rows.find((r) => r.did !== null)?.did
  const listId = useId()
  const [menuAt, setMenuAt] = useState<HTMLElement | null>(null)
  useOnChange(() => { setMenuAt(null) }, [accountKey])
  return (
    <>
      <FormRow label={MACHINES} testId="accounts-machines">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          disabled={rows.length === 0}
          onClick={() => setOpen((o) => !o)}
          className="inline-flex items-center gap-1.5 h-6 rounded focus-ring disabled:cursor-default"
          style={{ color: rows.length === 0 ? MUTED : 'var(--text-secondary)' }}
          data-testid="accounts-machines-toggle"
        >
          {rows.length > 0 && chevron(open)}
          {/* "0 signed in" while the list holds only machines it is used on:
              never "None" over a list. */}
          <span className="tabular-nums" data-testid="accounts-machines-count">{machinesCount(count, rows.length)}</span>
        </button>
        {offers.length > 0 && (
          <span className="inline-flex ml-auto shrink-0">
            <DotsButton label={SIGN_IN_ON_ANOTHER} expanded={!!menuAt} onOpen={(b) => setMenuAt((at) => (at ? null : b))} testId="accounts-machines-menu" />
            {menuAt && (
              <ItemMenu
                label={SIGN_IN_ON_ANOTHER}
                items={machineOffersMenu(offers, { signIn: onSignIn, adopt: onAdopt })}
                at={menuAt}
                onClose={() => setMenuAt(null)}
                testId="accounts-machines-menu-menu"
              />
            )}
          </span>
        )}
        {control}
      </FormRow>
      {open && rows.length > 0 && (
        <div role="list" id={listId} className="flex flex-col mt-0.5 mb-1 pl-[100px] min-w-0" data-testid="accounts-machines-list">
          {ticks && <p className="text-[11px] leading-5" style={{ color: MUTED }} data-testid="accounts-machines-hint">{TICK_HINT}</p>}
          {rows.map((r) => (
            <div key={r.did ?? 'here'} role="listitem" className="flex items-center gap-2 min-h-7 text-[12px] leading-5 min-w-0" data-testid="accounts-machine-row" data-did={r.did ?? ''} data-kind={r.kind}>
              {ticks && r.did !== null
                ? (
                  <label className="flex items-center gap-2 min-w-0 -ml-[21px] cursor-pointer" title={TICK_HOVER} data-testid="accounts-machine-pick">
                    <input type="checkbox" ref={r.did === firstMachine ? firstTick : undefined} checked={ticks.on.has(r.did)} onChange={(e) => ticks.toggle(r.did!, e.target.checked)} aria-label={useTheTokenOn(r.name)} className="focus-ring shrink-0 w-[13px] h-[13px] m-0" data-testid="accounts-machine-tick" />
                    <span className="truncate min-w-0" style={{ color: 'var(--text-primary)' }} data-testid="accounts-machine-name">{r.name}</span>
                  </label>
                )
                : r.kind === 'signing-in' || !onOpen
                ? <span className="truncate min-w-0" style={{ color: 'var(--text-primary)' }} data-testid="accounts-machine-name">{r.name}</span>
                : (
                  <button type="button" onClick={() => onOpen(r.did)} title={OPEN_MACHINE_TITLE} className="truncate min-w-0 text-left rounded hover:underline focus-ring" style={{ color: 'var(--text-primary)' }} data-testid="accounts-machine-open">
                    <span data-testid="accounts-machine-name">{r.name}</span>
                  </button>
                )}
              <span className="ml-auto shrink-0 tabular-nums" style={{ color: MUTED }} title={r.reason} data-testid="accounts-machine-end">{r.end}</span>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

/** An account's machines menu (30): one offer per machine, Sign in or
 *  Adopt by D54's table, the machine's state as data at its end. */
export function machineOffersMenu(offers: AccountMachines['offers'], act: { signIn: (did: string) => void; adopt: (did: string) => void }): MenuEntry[] {
  return offers.map((o) => {
    const id = `${o.action}-${o.did}`
    return { id, label: o.label, run: () => (o.action === 'adopt' ? act.adopt(o.did) : act.signIn(o.did)), testId: `accounts-machines-menu-${id}`, ...(o.word ? { end: o.word } : {}) }
  })
}
