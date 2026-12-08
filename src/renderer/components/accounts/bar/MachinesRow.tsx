// The account's Machines row in the right bar (2.1.3-beta.32,
// nubbymong/aicc_planning#540, plan D37 and D54; the approved "Accounts
// page" mockup v1, as the Machines page draws its accounts count): the
// count of machines the account is signed in on, a button that opens their
// list (each machine by its own name), and beside it the menu that signs
// the account in on another machine, by D54's table (machineRows.ts). Sign
// in opens today's sign-in tab there; Adopt asks the store, and the app
// root's host asks the question and runs it. A machine's name is its Open
// only where the app can show that machine (onOpen): never a button that
// does nothing.
import React, { useEffect, useId, useState } from 'react'
import { RowMenu } from '../../ui/RowMenu'
import { FormRow, MUTED } from '../usage-parts'
import type { AccountMachines } from '../machineRows'
import { MACHINES, machinesCount, OPEN_MACHINE_TITLE, SIGN_IN_ON_ANOTHER } from '../words'

export interface MachinesRowProps {
  /** The account's key: the list closes when another account opens. */
  accountKey: string
  machines: AccountMachines
  /** Remote sessions are on: off, the menu is there and greyed. */
  switchOn: boolean
  onSignIn: (did: string) => void
  onAdopt: (did: string) => void
  /** Show the machine on the Machines page (null: This computer). Absent
   *  where the app cannot: each name is then plain text. */
  onOpen?: (did: string | null) => void
  /** A control beside the count (Lend, #443, fills it later). */
  control?: React.ReactNode
}

const chevron = (open: boolean) => (
  <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ transform: open ? 'rotate(90deg)' : undefined, transition: 'transform 120ms ease' }}>
    <path d="M4.5 2.5 8 6l-3.5 3.5" />
  </svg>
)

export function MachinesRow({ accountKey, machines, switchOn, onSignIn, onAdopt, onOpen, control }: MachinesRowProps) {
  const { rows, count, offers } = machines
  // Open by itself while a sign-in tab runs (its row says Signing in).
  const signing = rows.some((r) => r.kind === 'signing-in')
  const [open, setOpen] = useState(signing)
  useEffect(() => { setOpen(signing) }, [accountKey]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (signing) setOpen(true) }, [signing])
  const listId = useId()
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
            <RowMenu
              items={offers.map((o) => ({
                key: `${o.action}-${o.did}`,
                label: o.label,
                ...(o.word ? { detail: o.word } : {}),
                onSelect: () => (o.action === 'adopt' ? onAdopt(o.did) : onSignIn(o.did)),
              }))}
              disabled={!switchOn}
              label={SIGN_IN_ON_ANOTHER}
              testId="accounts-machines-menu"
              itemTestId={(k) => `accounts-machines-menu-${k}`}
              width={236}
            />
          </span>
        )}
        {control}
      </FormRow>
      {open && rows.length > 0 && (
        <div role="list" id={listId} className="flex flex-col mt-0.5 mb-1 pl-[100px] min-w-0" data-testid="accounts-machines-list">
          {rows.map((r) => (
            <div key={r.did ?? 'here'} role="listitem" className="flex items-center gap-2 min-h-7 text-[12px] leading-5 min-w-0" data-testid="accounts-machine-row" data-did={r.did ?? ''} data-kind={r.kind}>
              {r.kind === 'signing-in' || !onOpen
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
