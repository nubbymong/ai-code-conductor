// What drops under an open line on the Accounts page
// (nubbymong/aicc_planning#499): one form, not three stacks. Every row is a
// quiet 11 px label in a fixed 96 px track, then its value and buttons, on a
// 28 px pitch, under a hairline that parts it from the closed line.
//
// Two blocks. The account's own: its name and colour, whether it is active,
// what runs on it, its credits and where its figures come from. Its sign-in:
// the provider's own sign-in on this computer, its web session, and how other
// machines sign in to it. Wide, the account's block sits under Account and
// Usage, and the sign-in block under Sign-in and Web session, so each label
// column starts where that column's words do; narrow, the two stack.
//
// Two optional slots, so the setup token (#500) and Lend (#443) only add:
// `tokenRow`, a row after the web session; `otherMachinesControl`, a control
// beside the "On other machines" sentence.
import React from 'react'
import { FormRow, LineButton, MUTED, type FormRowSpec } from './usage-parts'
import { TONE_COLOUR } from './SignInLayers'
import type { LedgerLayout } from './layout'

/** A change's answer, shown in the block whose button made it. */
export interface LineMessage {
  text: string
  /** A refusal or failure (red), or a quiet answer (a check's result). */
  tone: 'danger' | 'muted'
  where: 'account' | 'sign-in'
}

export interface OpenPartProps {
  layout: LedgerLayout
  /** The closed line's column template (LEDGER_TRACKS), so the blocks start
   *  where their columns do. */
  cols: string
  /** The account's name and colour chip, and the button that edits them. */
  identity: { name: string; chip: string; onEdit: () => void; anchor: React.RefObject<HTMLSpanElement | null> }
  /** Active, inactive or primary, with its button. */
  status: React.ReactNode
  /** Titles of the tabs running on it now. */
  running: readonly string[]
  /** The usage's own rows (UsageCell's usageMoreRows). */
  usageRows: readonly FormRowSpec[]
  /** The sign-in layers (SignInLayers.tsx). */
  layers: React.ReactNode
  /** Slot: the setup token's row (#500). */
  tokenRow?: React.ReactNode
  /** The sentence on how other machines sign in to the account. */
  otherMachines: string
  /** Slot: a control beside that sentence (#443's Lend). */
  otherMachinesControl?: React.ReactNode
  message: LineMessage | null
}

function MessageRow({ message }: { message: LineMessage }) {
  return (
    <FormRow label="">
      <span role={message.tone === 'danger' ? 'alert' : 'status'} style={{ color: message.tone === 'danger' ? TONE_COLOUR.danger : MUTED }} data-testid="accounts-row-message">
        {message.text}
      </span>
    </FormRow>
  )
}

export function OpenPart({ layout, cols, identity, status, running, usageRows, layers, tokenRow, otherMachines, otherMachinesControl, message }: OpenPartProps) {
  const account = (
    <div className="flex flex-col min-w-0" data-testid="accounts-open-account">
      <FormRow label="Name and colour" testId="accounts-identity-row">
        <span className="inline-block w-2.5 h-2.5 rounded-[3px] shrink-0" style={{ background: identity.chip }} aria-hidden="true" />
        <span className="truncate" style={{ color: 'var(--text-primary)' }}>{identity.name}</span>
        <span ref={identity.anchor} className="inline-flex"><LineButton onClick={identity.onEdit} testId="accounts-edit-identity">Edit</LineButton></span>
      </FormRow>
      <FormRow label="Status" testId="accounts-status-row">{status}</FormRow>
      {message?.where === 'account' && <MessageRow message={message} />}
      {running.length > 0 && (
        <FormRow label="Running" testId="accounts-running-row">
          <span className="min-w-0">{`${running.length} running: ${running.join(', ')}`}</span>
        </FormRow>
      )}
      {usageRows.map((r) => <FormRow key={r.key} label={r.label} testId={r.testId}>{r.value}</FormRow>)}
    </div>
  )
  const signIn = (
    <div className="flex flex-col min-w-0" data-testid="accounts-layers">
      {layers}
      {tokenRow}
      <FormRow label="Other machines" testId="accounts-other-machines">
        <span className="min-w-0" style={{ color: MUTED }}>{otherMachines}</span>
        {otherMachinesControl}
      </FormRow>
      {message?.where === 'sign-in' && <MessageRow message={message} />}
    </div>
  )
  return (
    <div className="border-t" style={{ borderColor: 'var(--border-subtle)' }} data-testid="accounts-open">
      {layout === 'wide'
        ? (
          <div className={`grid ${cols} gap-x-4 pt-2 pb-3`}>
            <div className="col-start-1 col-span-2 pl-[34px] min-w-0">{account}</div>
            <div className="col-start-3 col-span-3 min-w-0">{signIn}</div>
          </div>
        )
        : (
          <div className="flex flex-col gap-2 pl-[34px] pt-2 pb-3">
            {account}
            {signIn}
          </div>
        )}
    </div>
  )
}
