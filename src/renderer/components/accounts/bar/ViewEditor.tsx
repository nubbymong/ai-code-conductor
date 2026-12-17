// The right bar's view mode (2.1.3-beta.31):
// a saved view is a name and a list of rules, all of which must
// hold (shared/account-views.ts). Rule kinds offered (plan 3.1's five): In
// use, Weekly left (at least or at most N%), Provider, Throwaway, Expires
// within N days. A saved rule of a kind no longer offered (Active, which
// main still reads) is shown as it is, and can be changed or removed. The
// list shows what the rules match as they are built (the page reads the
// draft through onDraft), and the count of matching accounts sits beside
// "Add rule". "Delete view" stands at the far end of the actions, away from
// "Save view". 2.1.3-beta.32 (the approved "Accounts page" mockup v1):
// no sentence; the rules' "All must hold" aside and the
// "No rules" line went (the count beside Add rule says what matches).
import React, { useEffect, useLayoutEffect, useState } from 'react'
import { useOnChange, usePageKeep } from '../../../stores/paneOcclusionStore'
import {
  ACCOUNT_VIEW_NAME_MAX, ACCOUNT_VIEW_RULES_MAX, EXPIRES_WITHIN_DAYS_MAX, type AccountView as SavedView, type AccountViewRule,
} from '../../../../shared/account-views'
import type { ProviderId } from '../../../../shared/providers'
import { DEFAULT_PROVIDER_ID } from '../../../../shared/providers/ids'
import { PROVIDER_NAMES } from '../../../provider-names'
import { RightBarSection } from '../../RightBar'
import { FORM_LABEL_TRACK } from '../layout'
import { MUTED } from '../usage-parts'
import { NAME_PLACEHOLDER, VIEW_NOT_DELETED, VIEW_NOT_SAVED } from '../words'

type Kind = AccountViewRule['kind']

/** Each rule kind's words, in the order the picker lists them (Active only
 *  for a saved rule of that kind: see PICKED_KINDS). */
export const RULE_KIND_LABEL: Readonly<Record<Kind, string>> = {
  inUse: 'In use',
  weeklyLeft: 'Weekly left',
  provider: 'Provider',
  throwaway: 'Throwaway',
  expiresWithin: 'Expires within',
  active: 'Active',
}

/** The kinds the picker offers: plan 3.1's five. */
export const PICKED_KINDS: readonly Kind[] = ['inUse', 'weeklyLeft', 'provider', 'throwaway', 'expiresWithin']

/** A new rule of a kind, with its first values. */
export function ruleOfKind(kind: Kind, providers: readonly ProviderId[]): AccountViewRule {
  switch (kind) {
    case 'inUse': return { kind, is: false }
    case 'weeklyLeft': return { kind, op: 'atLeast', percent: 50 }
    case 'provider': return { kind, providerId: providers[0] ?? DEFAULT_PROVIDER_ID }
    case 'throwaway': return { kind, is: true }
    case 'expiresWithin': return { kind, days: 7 }
    case 'active': return { kind, is: true }
  }
}

/** "1 account matches", "3 accounts match". */
export function matchWords(n: number): string {
  return `${n} ${n === 1 ? 'account matches' : 'accounts match'}`
}

const SELECT = 'h-7 px-1.5 rounded-[6px] border text-[12px] focus-ring-strong min-w-0'
const SELECT_STYLE: React.CSSProperties = { background: 'var(--surface-stage)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }

const clampInt = (raw: string, lo: number, hi: number): number => {
  const n = Math.round(Number(raw))
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : lo
}

function YesNo({ value, onChange, testId }: { value: boolean; onChange: (v: boolean) => void; testId: string }) {
  return (
    <select value={value ? 'yes' : 'no'} onChange={(e) => onChange(e.target.value === 'yes')} className={SELECT} style={SELECT_STYLE} aria-label="Yes or no" data-testid={testId}>
      <option value="yes">Yes</option>
      <option value="no">No</option>
    </select>
  )
}

function RuleRow({ rule, index, providers, onChange, onRemove }: {
  rule: AccountViewRule
  index: number
  providers: readonly ProviderId[]
  onChange: (rule: AccountViewRule) => void
  onRemove: () => void
}) {
  const t = `accounts-view-rule-${index}`
  let params: React.ReactNode = null
  if (rule.kind === 'inUse' || rule.kind === 'throwaway' || rule.kind === 'active') {
    params = <YesNo value={rule.is} onChange={(is) => onChange({ ...rule, is })} testId={`${t}-is`} />
  } else if (rule.kind === 'weeklyLeft') {
    params = (
      <>
        <select value={rule.op} onChange={(e) => onChange({ ...rule, op: e.target.value === 'atMost' ? 'atMost' : 'atLeast' })} className={SELECT} style={SELECT_STYLE} aria-label="At least or at most" data-testid={`${t}-op`}>
          <option value="atLeast">at least</option>
          <option value="atMost">at most</option>
        </select>
        <input type="number" min={0} max={100} value={rule.percent} onChange={(e) => onChange({ ...rule, percent: clampInt(e.target.value, 0, 100) })} className={`${SELECT} w-14`} style={SELECT_STYLE} aria-label="Percent of the week left" data-testid={`${t}-percent`} />
        <span style={{ color: MUTED }}>%</span>
      </>
    )
  } else if (rule.kind === 'provider') {
    params = (
      <select value={rule.providerId} onChange={(e) => onChange({ ...rule, providerId: e.target.value as ProviderId })} className={SELECT} style={SELECT_STYLE} aria-label="Provider" data-testid={`${t}-provider`}>
        {providers.map((p) => <option key={p} value={p}>{PROVIDER_NAMES[p] ?? p}</option>)}
      </select>
    )
  } else {
    params = (
      <>
        <input type="number" min={0} max={EXPIRES_WITHIN_DAYS_MAX} value={rule.days} onChange={(e) => onChange({ ...rule, days: clampInt(e.target.value, 0, EXPIRES_WITHIN_DAYS_MAX) })} className={`${SELECT} w-14`} style={SELECT_STYLE} aria-label="Days" data-testid={`${t}-days`} />
        <span style={{ color: MUTED }}>days</span>
      </>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[12px]" data-testid={t}>
      <select
        value={rule.kind}
        onChange={(e) => onChange(ruleOfKind(e.target.value as Kind, providers))}
        className={SELECT}
        style={SELECT_STYLE}
        aria-label="Rule"
        data-testid={`${t}-kind`}
      >
        {(PICKED_KINDS.includes(rule.kind) ? PICKED_KINDS : [...PICKED_KINDS, rule.kind]).map((k) => <option key={k} value={k}>{RULE_KIND_LABEL[k]}</option>)}
      </select>
      {params}
      <button type="button" onClick={onRemove} aria-label="Remove this rule" className="ml-auto w-6 h-6 rounded inline-flex items-center justify-center focus-ring" style={{ color: 'var(--text-muted)' }} data-testid={`${t}-remove`}>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden>
          <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </div>
  )
}

export interface ViewEditorProps {
  /** The view being edited: a saved one, or a new one with its new id. */
  view: SavedView
  /** It is saved already (Delete view is offered). */
  saved: boolean
  providers: readonly ProviderId[]
  /** How many accounts the rules match now. */
  count: (rules: readonly AccountViewRule[]) => number
  /** The rules as they are built, for the list to show what they match. */
  onDraft: (rules: readonly AccountViewRule[]) => void
  /** The name as it is typed, for the bar's head. */
  onName: (name: string) => void
  onSave: (view: SavedView) => Promise<string | null>
  /** Null once deleted (the page closes the bar), or the reason it was not. */
  onDelete: (id: string) => Promise<string | null>
  onClose: () => void
}

export function ViewEditor({ view, saved, providers, count, onDraft, onName, onSave, onDelete, onClose }: ViewEditorProps) {
  const [name, setName] = useState(view.name)
  const [rules, setRules] = useState<AccountViewRule[]>(() => [...view.rules])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // A name or rules changed from the saved view's (an empty new view is not):
  // its page is pinned, not closed, when another page opens.
  usePageKeep(name !== view.name || rules.length !== view.rules.length || rules.some((r, i) => r !== view.rules[i]))

  // Another view opened in the same bar: its own name and rules.
  // Not again when the page is shown after a hide: what was typed would go.
  useOnChange(() => { setName(view.name); setRules([...view.rules]); setError(null) }, [view.id])
  useEffect(() => { onDraft(rules) }, [rules, onDraft])
  useLayoutEffect(() => { onName(name) }, [name, onName])

  const n = count(rules)
  const save = () => {
    const trimmed = name.trim()
    if (!trimmed || busy) return
    setBusy(true)
    setError(null)
    void onSave({ id: view.id, name: trimmed, rules })
      .then((why) => { if (why) setError(why) }, () => setError(VIEW_NOT_SAVED))
      .finally(() => setBusy(false))
  }

  return (
    <>
      <RightBarSection testId="accounts-view-editor">
        <label className={`grid ${FORM_LABEL_TRACK} gap-x-3 items-center`}>
          <span className="text-[11px]" style={{ color: MUTED }}>Name</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save() } }}
            maxLength={ACCOUNT_VIEW_NAME_MAX}
            placeholder={NAME_PLACEHOLDER}
            autoFocus
            className="w-full h-7 px-2 rounded-[6px] border text-[12.5px] focus-ring-strong"
            style={{ background: 'var(--surface-stage)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
            data-testid="accounts-view-name"
          />
        </label>
      </RightBarSection>
      <RightBarSection heading="Rules" testId="accounts-view-rules">
        <div className="flex flex-col gap-2">
          {rules.map((r, i) => (
            <RuleRow
              key={i}
              rule={r}
              index={i}
              providers={providers}
              onChange={(next) => setRules((list) => list.map((x, j) => (j === i ? next : x)))}
              onRemove={() => setRules((list) => list.filter((_, j) => j !== i))}
            />
          ))}
          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => setRules((list) => [...list, ruleOfKind('inUse', providers)])}
              disabled={rules.length >= ACCOUNT_VIEW_RULES_MAX}
              className="h-7 px-2.5 rounded-[7px] border text-[12px] focus-ring disabled:opacity-40"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
              data-testid="accounts-view-add-rule"
            >
              Add rule
            </button>
            <span className="text-[12px] tabular-nums" style={{ color: 'var(--text-secondary)' }} aria-live="polite" data-testid="accounts-view-count">{matchWords(n)}</span>
          </div>
        </div>
      </RightBarSection>
      <RightBarSection testId="accounts-view-actions">
        {error && <p className="text-[12px] leading-5 mb-2" style={{ color: 'var(--status-danger)' }} role="alert" data-testid="accounts-view-error">{error}</p>}
        <div className="flex items-center gap-2">
          {saved && (
            <button
              type="button"
              onClick={() => {
                if (busy || !window.confirm(`Delete the view "${view.name}"?`)) return
                setBusy(true)
                setError(null)
                void onDelete(view.id)
                  .then((why) => { if (why) setError(why) }, () => setError(VIEW_NOT_DELETED))
                  .finally(() => setBusy(false))
              }}
              disabled={busy}
              className="h-8 px-3 rounded-[7px] text-[12.5px] focus-ring"
              style={{ color: 'var(--status-danger)' }}
              data-testid="accounts-view-delete"
            >
              Delete view
            </button>
          )}
          <span className="flex-1" />
          <button type="button" onClick={onClose} className="h-8 px-3 rounded-[7px] text-[12.5px] focus-ring" style={{ color: 'var(--text-secondary)' }} data-testid="accounts-view-cancel">Cancel</button>
          <button
            type="button"
            onClick={save}
            disabled={!name.trim() || busy}
            className="h-8 px-3 rounded-[7px] text-[12.5px] font-medium focus-ring disabled:opacity-40"
            style={{ background: 'var(--brand)', color: 'var(--surface-stage)' }}
            data-testid="accounts-view-save"
          >
            Save view
          </button>
        </div>
      </RightBarSection>
    </>
  )
}
