import type { CodexOptions } from '../../stores/configStore'
import { useProviderAccountsStore, providerUnanswered } from '../../stores/providerAccountsStore'
import { useRegistryStore } from '../../stores/registryStore'
import { codexModelOptions, codexEffortOptions, codexEffortSupported } from '../../codex-models'
import { NO_ACCOUNT, NOT_SET_UP, providerCliMissingText, type AccountNotice, type AccountOption } from '../../utils/launchAccount'

/** The "Codex account" field (WP2 commit 6, canvas F6/F9). The dialog works
 *  out what it shows from the Accounts snapshot (utils/launchAccount.ts) and
 *  owns the value, so its validation and this field read the same answer. */
export interface CodexAccountFieldProps {
  /** The Accounts snapshot has arrived: without it nothing is listed or
   *  judged. */
  available: boolean
  value: string
  options: AccountOption[]
  /** The selected account when the list does not offer it. */
  unlisted?: { id: string; label: string }
  /** What the user must act on about the selected account. */
  notice?: AccountNotice
  /** There is no Codex account to start a session on. */
  noAccount: boolean
  /** Show the per-launch checkbox: a new config's launch, on an account
   *  that needs it. Never on an edit, which launches nothing. */
  askAck: boolean
  /** The confirmation's wording (names the email when known). */
  ackLabel: string
  /** Said under the confirmation: the sign-in already on this computer is
   *  being retired (O5), and how to move off it. Absent: nothing. */
  ackNote?: string
  ackChecked: boolean
  onChange: (accountId: string) => void
  onAckChange: (checked: boolean) => void
}

interface Props {
  value: CodexOptions
  onChange: (next: CodexOptions) => void
  /** 'settings': Settings, Accounts, where Codex is turned on, installed or
   *  checked again (the Providers card). 'page': the Accounts page, where its
   *  accounts are added and looked after. */
  onOpenAccounts: (where: 'page' | 'settings') => void
  account?: CodexAccountFieldProps
  /** "Codex 0.150.2 is too old for this app..." when discovery says so. */
  tooOld?: string | null
  /** 2.1.3-beta.25 phase 2: the config runs on another machine: this
   *  computer's Codex and its sign-in there are not asked about. */
  onMachine?: boolean
  /** 2.1.3-beta.25 plan phase 4 (aicc_planning#482): on another machine, the
   *  Codex account it runs on there (each signs in on the machine from the
   *  Machines page), or '' for the machine's own Codex sign-in. Fix round 2:
   *  `notice`, what the user must act on about the account chosen (the one
   *  an edited config was saved on, which starts no session now: a tab on it
   *  starts nothing), said as the local picker says it. */
  machineAccount?: { value: string; options: ReadonlyArray<{ id: string; name: string }>; notice?: AccountNotice; onChange: (id: string) => void }
}

/** The machine account choice's words for the machine's own sign-in. */
export const MACHINE_OWN_SIGN_IN = "The machine's own Codex sign-in"

const PRESETS = [
  { id: 'read-only' as const,    label: 'Read-only',    desc: 'Safe browsing -- no file writes' },
  { id: 'standard' as const,     label: 'Standard',     desc: 'Recommended -- workspace writes, prompts on tool use' },
  // P3.8 (L2; round 2, PM1): Claude's Plan mode launch option. Codex has no
  // launch flag for it: the session starts read-only and Codex's own /plan is
  // typed into its first ready prompt; /permissions widens it later.
  { id: 'plan' as const,         label: 'Plan mode',    desc: 'Starts read-only in Codex Plan mode -- plans first; /permissions lets it write' },
  { id: 'auto' as const,         label: 'Auto',         desc: 'Workspace writes, no prompts' },
  { id: 'unrestricted' as const, label: 'Unrestricted', desc: 'Full machine access -- rare' },
]

const warnBox = { borderColor: 'color-mix(in srgb, var(--status-warning) 40%, transparent)', background: 'color-mix(in srgb, var(--status-warning) 9%, transparent)', color: 'var(--status-warning)' }
const dangerBox = { borderColor: 'color-mix(in srgb, var(--status-danger) 40%, transparent)', background: 'color-mix(in srgb, var(--status-danger) 9%, transparent)', color: 'var(--status-danger)' }
const selectCls = 'w-full bg-[var(--surface-base)] border border-[var(--border-strong)] rounded-lg px-2.5 py-1.5 text-[12.5px] text-[var(--text-primary)] outline-none focus-ring'

export function CodexFormFields({ value, onChange, onOpenAccounts, account, tooOld, onMachine, machineAccount }: Props) {
  // Main's discovery, from the Accounts snapshot: says nothing until the
  // snapshot has arrived and main has looked for the CLI (at start, or on
  // Check again, and only once Codex is on: main never looks for the CLI of
  // a Codex the user has not said they use).
  const cliMissing = useProviderAccountsStore((s) => providerCliMissingText(s.snapshot, 'codex'))
  // Not set up (the user has not said they use Codex): said instead of the
  // missing account, with the way to Accounts, where it is set up.
  const notSetUp = useProviderAccountsStore((s) => providerUnanswered(s.snapshot, 'codex'))
  const noAccount = !!account?.available && account.noAccount && !notSetUp && !onMachine
  // P3.8 (rows 39, 40): the model and effort lists are the registry's, as
  // Claude's are ('' = Default: no flag, Codex's own choice).
  const registry = useRegistryStore((s) => s.registry)
  const model = value.model ?? ''
  const effort = value.reasoningEffort ?? ''
  // A model change never leaves an effort the new model cannot run selected:
  // it drops to Default, as Claude's does (SessionDialog handleModelChange).
  const onModel = (next: string) => onChange({
    ...value,
    model: next,
    reasoningEffort: codexEffortSupported(registry, next, value.reasoningEffort) ? value.reasoningEffort : undefined,
  })
  /** A notice as one sentence whose own words are the link, so "Open
   *  Accounts" never reads twice. */
  const notice = (n: AccountNotice) => (
    <>{n.lead}{' '}<button type="button" onClick={() => onOpenAccounts(n.settings ? 'settings' : 'page')} className="underline">{n.link}</button>{n.tail}</>
  )

  return (
    <div className="space-y-4 my-2">
      {cliMissing && !tooOld && !onMachine && (
        <div className="rounded-[9px] border p-3 text-xs leading-snug" style={warnBox} data-testid="codex-cli-missing">
          {cliMissing}.{' '}
          <button type="button" onClick={() => onOpenAccounts('settings')} className="underline" data-testid="codex-cli-missing-open-accounts">
            Open Settings, Accounts
          </button>
          {' '}to install it or check again.
        </div>
      )}
      {tooOld && !onMachine && (
        <div className="rounded-[9px] border p-3 text-xs leading-snug" style={dangerBox} data-testid="codex-too-old">
          {tooOld}
        </div>
      )}
      {notSetUp && (
        <div className="rounded-[9px] border p-3 text-xs leading-snug" style={warnBox} data-testid="codex-not-set-up">
          {notice(NOT_SET_UP)}
        </div>
      )}
      {noAccount && (
        <div className="rounded-[9px] border p-3 text-xs leading-snug" style={warnBox} data-testid="codex-no-account">
          {notice(NO_ACCOUNT)}
        </div>
      )}

      {onMachine && !machineAccount && (
        <div className="text-xs leading-snug text-[var(--text-muted)]" data-testid="codex-machine-sign-in">
          Codex account: the machine's own Codex sign-in. Sign Codex in on that machine before you start this config.
        </div>
      )}
      {onMachine && machineAccount && (
        <div>
          <label className="block text-xs text-[var(--text-secondary)] mb-1" htmlFor="codex-machine-account">Codex account on that machine</label>
          <select
            id="codex-machine-account"
            value={machineAccount.value}
            onChange={(e) => machineAccount.onChange(e.target.value)}
            className={selectCls}
            data-testid="codex-machine-account-select"
          >
            <option value="">{MACHINE_OWN_SIGN_IN}</option>
            {machineAccount.options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          {machineAccount.notice ? (
            <div className="mt-2 rounded-[9px] border p-3 text-xs leading-snug" style={warnBox} data-testid="codex-machine-account-notice">
              {notice(machineAccount.notice)}
            </div>
          ) : (
            <div className="mt-1 text-xs leading-snug text-[var(--text-muted)]" data-testid="codex-machine-sign-in">
              {machineAccount.value
                ? 'Sign this account in on that machine first, on the Machines page; a session on it there starts only once it is signed in there.'
                : 'Sign Codex in on that machine before you start this config.'}
            </div>
          )}
        </div>
      )}
      {account?.available && !account.noAccount && !onMachine && (
        <div>
          <label className="block text-xs text-[var(--text-secondary)] mb-1" htmlFor="codex-account">Codex account</label>
          <select
            id="codex-account"
            value={account.value}
            onChange={(e) => account.onChange(e.target.value)}
            className={selectCls}
            data-testid="codex-account-select"
          >
            {account.options.map((o) => (
              <option key={o.id} value={o.id} disabled={o.disabled}>{o.label}</option>
            ))}
            {account.unlisted && (
              <option key={account.unlisted.id} value={account.unlisted.id} disabled>{account.unlisted.label}</option>
            )}
          </select>
          {account.notice && (
            <div className="mt-2 rounded-[9px] border p-3 text-xs leading-snug" style={warnBox} data-testid="codex-account-notice">
              {notice(account.notice)}
            </div>
          )}
          {account.askAck && (
            <label
              className="mt-2 flex items-start gap-2.5 rounded-[9px] border px-3 py-2.5 text-[12.5px] leading-snug cursor-pointer"
              style={{ ...warnBox, color: 'var(--text-primary)' }}
              data-testid="codex-account-ack"
            >
              <input
                type="checkbox"
                checked={account.ackChecked}
                onChange={(e) => account.onAckChange(e.target.checked)}
                className="mt-0.5 rounded border-[var(--border-subtle)] accent-[var(--brand)]"
                data-testid="codex-account-ack-checkbox"
              />
              <span>{account.ackLabel}</span>
            </label>
          )}
          {account.askAck && account.ackNote && (
            <div className="mt-1.5 text-[11.5px] leading-snug" style={{ color: 'var(--text-muted)' }} data-testid="codex-account-ack-retiring">{account.ackNote}</div>
          )}
        </div>
      )}

      <div>
        <label className="block text-xs text-[var(--text-secondary)] mb-1">Model</label>
        <select
          value={model}
          onChange={(e) => onModel(e.target.value)}
          className={selectCls}
          data-testid="codex-model-select"
        >
          {codexModelOptions(registry, model).map((m) => <option key={m.value || 'default'} value={m.value}>{m.label}</option>)}
        </select>
      </div>

      <div>
        <label className="block text-xs text-[var(--text-secondary)] mb-1">Reasoning effort</label>
        <select
          value={effort}
          onChange={(e) => onChange({ ...value, reasoningEffort: (e.target.value || undefined) as CodexOptions['reasoningEffort'] })}
          className={selectCls}
          data-testid="codex-effort-select"
        >
          {codexEffortOptions(registry, model).map((eff) => (
            <option key={eff.value || 'default'} value={eff.value} disabled={eff.disabled} title={eff.disabled ? `Not offered on ${model}` : undefined}>{eff.label}</option>
          ))}
        </select>
      </div>

      <fieldset>
        <legend className="text-xs text-[var(--text-secondary)] mb-1">Permissions</legend>
        <div className="space-y-1">
          {PRESETS.map((p) => (
            <label key={p.id} className="flex cursor-pointer items-start gap-2 rounded p-2 hover:bg-[var(--surface-overlay)]">
              <input
                type="radio"
                name="codex-permissions"
                checked={value.permissionsPreset === p.id}
                onChange={() => onChange({ ...value, permissionsPreset: p.id })}
                className="mt-0.5 accent-[var(--brand)]"
              />
              <div>
                <div className="text-sm text-[var(--text-primary)]">{p.label}</div>
                <div className="text-xs text-[var(--text-secondary)]">{p.desc}</div>
              </div>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  )
}
