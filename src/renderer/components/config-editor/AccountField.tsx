// The Account row of the config editor (2.1.3-beta.39; the approved mockup's
// "Account", one Switch account v3 row with a caret, opening the Account menu,
// menu 41, as the Start session dialog's does). Drawn for a harness that takes
// an account (its configForm.hasAccount), on this computer and on a machine.
//
// What it shows and what holds a new config's launch is the old dialog's, from
// the Accounts snapshot (utils/launchAccount.ts): the default first and
// preselected; the CLI too old, no account, an account that needs attention or
// a sign-in that needs its confirmation ticked for this launch hold a NEW
// config (it starts a session at once); an edit launches nothing, so none of
// them hold it, and a save the user did not re-point keeps what is stored.
// On a machine the list is the accounts signed in there, or the machine's own
// sign-in. The state is a word under the row, its whole sentence on a hover.
import React, { useState } from 'react'
import type { ProviderId } from '../../../shared/types'
import { ItemMenu, type MenuEntry } from '../ui/ItemMenu'
import { Caret, MoreRow, Switch } from '../ui/DialogFormParts'
import { useProviderAccountsStore } from '../../stores/providerAccountsStore'
import { useConfigAccountsStore } from '../../stores/configAccountsStore'
import { useHostAccountsStore } from '../../stores/hostAccountsStore'
import { lastAccountFor } from '../../utils/configAccount'
import { registryHostAccounts } from '../../utils/hostProviderAccounts'
import { accountFieldState, defaultAccountId, machineAccountNotice, noticeText, providerTooOldText, accountEmail, NEEDS_ATTENTION } from '../../utils/launchAccount'
import { startGroups, startMenu, StartRowParts } from '../switch-account/startRows'
import { useRowColour } from '../switch-account/SwitchRows'
import type { TerminalConfig } from '../../stores/configStore'
import type { Draft, Problem } from './draft'

/** The machine's own sign-in, as a choice (its id never names an account). */
export const MACHINE_OWN = 'machine-own'
const MACHINE_OWN_WORDS = 'Machine’s own'

export interface AccountView {
  /** The row is drawn: a harness that takes an account. */
  drawn: boolean
  provider: ProviderId | null
  /** The id the row shows and a save writes (local); '' for none. */
  accountId: string
  /** The id the machine's row shows and a save writes; '' for the machine's own sign-in. */
  machineAccountId: string
  /** The per-launch confirmation is asked for, and ticked. */
  askAck: boolean
  acked: boolean
  /** What is wrong, as a word with its sentence on the hover; null when nothing. */
  shown: Problem | null
  /** What holds Save (a new config's launch); null when nothing. */
  holds: Problem | null
}

const NONE: AccountView = { drawn: false, provider: null, accountId: '', machineAccountId: '', askAck: false, acked: false, shown: null, holds: null }

/** What the account row holds, from the draft and the stores. A hook: it reads the snapshot, the config accounts record and the machines. */
export function useAccountView(d: Draft, providerOf: ProviderId | null, isEdit: boolean, initial: Partial<TerminalConfig> | undefined): AccountView {
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const entries = useConfigAccountsStore((s) => s.entries)
  const machineViews = useHostAccountsStore((s) => s.machines)
  if (!providerOf) return NONE
  const provider = providerOf
  const onMachine = d.where === 'machine'

  if (!onMachine) {
    // An edit shows the account the config last ran on while it can start a session; a pick lets the record go.
    const recorded = isEdit && initial?.id ? lastAccountFor({ id: initial.id, provider }, { entries, machines: [], profiles: [], snapshot }) : undefined
    const accountId = d.accountPick ?? recorded ?? initial?.providerAccountId ?? defaultAccountId(snapshot, provider) ?? ''
    const acc = accountFieldState(snapshot, provider, accountId || undefined)
    const tooOld = providerTooOldText(snapshot, provider)
    const noAccount = !!snapshot && acc.options.length === 0 && !acc.unlisted
    const askAck = !isEdit && acc.needsAck && !acc.notice
    const acked = !!accountId && d.ackFor === accountId
    let shown: Problem | null = null
    let holds: Problem | null = null
    if (tooOld) { shown = { row: 'field-account', word: 'Update needed', title: tooOld }; if (!isEdit) holds = shown }
    else if (noAccount) { shown = { row: 'field-account', word: 'Sign in first', title: 'Sign in on the Accounts page first' }; if (!isEdit) holds = shown }
    else if (acc.notice) { shown = { row: 'field-account', word: 'Needs attention', title: noticeText(acc.notice) }; if (!isEdit) holds = shown }
    else if (askAck && !acked) { shown = { row: 'field-account', word: 'Confirm sign-in', title: 'Confirm this sign-in for this launch' }; holds = shown }
    return { drawn: true, provider, accountId, machineAccountId: '', askAck, acked, shown, holds }
  }

  // On a machine: the account it was saved on (while its list offers it), else the machine's own.
  const listed = registryHostAccounts(snapshot, provider)
  const active = listed.filter((a) => a.active)
  const savedOnMachine = isEdit && initial?.sessionType === 'ssh' && initial.providerAccountId ? initial.providerAccountId : undefined
  const recorded = isEdit && initial?.id
    ? lastAccountFor({ id: initial.id, provider, sessionType: 'ssh', sshConfig: { host: d.host.trim(), port: d.port, username: d.user.trim() || 'root' } }, { entries, machines: machineViews, profiles: [], snapshot })
    : undefined
  const fromSaved = savedOnMachine ?? (active.some((a) => a.id === initial?.providerAccountId) ? initial?.providerAccountId ?? '' : '')
  const machineAccountId = d.machineAccountPick ?? (recorded && active.some((a) => a.id === recorded) ? recorded : undefined) ?? fromSaved
  const notice = snapshot ? machineAccountNotice(snapshot, provider, machineAccountId || undefined) ?? (machineAccountId && !active.some((a) => a.id === machineAccountId) ? NEEDS_ATTENTION : null) : null
  const shown: Problem | null = notice ? { row: 'field-account', word: 'Needs attention', title: noticeText(notice) } : null
  return { drawn: true, provider, accountId: '', machineAccountId, askAck: false, acked: false, shown, holds: null }
}

export function AccountField({ d, view, set, state }: {
  d: Draft
  view: AccountView
  set: (patch: Partial<Draft>) => void
  state: React.ReactNode
}) {
  const snapshot = useProviderAccountsStore((s) => s.snapshot)
  const colourOf = useRowColour()
  const [menuAt, setMenuAt] = useState<HTMLElement | null>(null)
  if (!view.drawn || !view.provider) return null
  const provider = view.provider
  const onMachine = d.where === 'machine'

  let control: React.ReactNode
  let items: MenuEntry[]
  if (!onMachine) {
    const acc = accountFieldState(snapshot, provider, view.accountId || undefined)
    const accounts = [
      ...acc.options.map((o) => ({ id: o.id, label: o.label })),
      ...(acc.unlisted ? [{ id: acc.unlisted.id, label: acc.unlisted.label }] : []),
    ]
    const groups = startGroups(accounts, null)
    const rows = groups.flatMap((g) => g.rows)
    const selected = rows.find((r) => r.id === view.accountId)
    const blocked = new Set(acc.options.filter((o) => o.disabled).map((o) => o.id))
    control = selected
      ? <StartRowParts row={selected} colour={colourOf(selected)} testId="account-launch-select" />
      : <span className="ce-word" data-user-text>{'—'}</span>
    items = startMenu(groups, view.accountId, { pick: (id) => { set({ accountPick: id }); setMenuAt(null) }, colourOf })
      .map((e): MenuEntry => ((e.kind === undefined || e.kind === 'item') && typeof e.testId === 'string' && blocked.has(e.testId.replace('account-launch-row-', '')) ? { ...e, why: 'Needs attention' } : e))
  } else {
    const listed = registryHostAccounts(snapshot, provider).filter((a) => a.active)
    const stored = view.machineAccountId && !listed.some((a) => a.id === view.machineAccountId) ? [{ id: view.machineAccountId, name: 'Saved account' }] : []
    const all = [{ id: '', name: MACHINE_OWN_WORDS }, ...listed, ...stored]
    const nameOf = all.find((a) => a.id === view.machineAccountId)?.name ?? MACHINE_OWN_WORDS
    control = <span className="ce-acct-name" data-user-text>{nameOf}</span>
    items = all.map((a): MenuEntry => ({
      id: a.id || MACHINE_OWN,
      label: a.name,
      tick: a.id === view.machineAccountId,
      run: () => { set({ machineAccountPick: a.id }); setMenuAt(null) },
      testId: `account-launch-row-${a.id || MACHINE_OWN}`,
    }))
  }

  return (
    <>
      <div className="cb-field" data-ux-id="field-account">
        <div className="ce-labrow"><span className="cb-lab">Account</span>{state}</div>
        <button
          type="button"
          className="ce-acct focus-ring"
          aria-haspopup="menu"
          aria-expanded={menuAt !== null}
          onClick={(e) => setMenuAt(menuAt ? null : e.currentTarget)}
          data-testid="account-launch-control"
        >
          {control}
          <Caret />
        </button>
        {menuAt && <ItemMenu label="Account" items={items} at={menuAt} onClose={() => setMenuAt(null)} testId="account-launch-menu" />}
      </div>
      {view.askAck && (
        <MoreRow name="Confirm sign-in" uxId="account-confirm" title={accountEmail(snapshot?.accounts.find((a) => a.id === view.accountId)) ?? undefined}>
          <Switch label="Confirm sign-in" checked={view.acked} onChange={(on) => set({ ackFor: on ? view.accountId : null })} testId="account-confirm-switch" />
        </MoreRow>
      )}
    </>
  )
}
