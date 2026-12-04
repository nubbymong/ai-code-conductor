// Layer 4 of the managed launch, made visible.
//
// Every managed Claude launch records a preflight in the main process (see
// src/main/managed-launch-diagnostics.ts). Without this component its findings
// reach only app.log, which means a session that was REFUSED, or one that
// started with its project settings UNCHECKED, looks exactly like one that
// started clean. That is the failure this panel exists to prevent: not to claim
// a session is isolated -- it cannot know that, because remote and mid-session
// settings sources are not locally observable -- but to make a refusal, a
// missing check or an unverifiable CLI loud.
//
// `blocked` (the launch did not start) and `warning` (it started with something
// unchecked) are shown prominently, under the account's own line
// (AccountIsolationNotice). The `info` ones (what the sanitiser removed from
// the settings copy, what the ambient pass stripped) are recorded and
// available on the same channel, but a panel that lists routine activity is a
// panel people stop reading: they are said once for the whole page, behind
// "What account isolation changed" at the Accounts page's foot
// (AccountIsolationChanges, nubbymong/aicc_planning#517), each change under
// the names of the accounts it is about. A line under one account read as
// that account's, and the same change showed under every account it touched.
import React, { useEffect, useRef, useState } from 'react'
import type { PreflightFinding, ManagedLaunchReport } from '../../../shared/providers'
import { joinNames } from '../../../shared/host-accounts'

// The SHARED wire type, not a local restatement of it. The local copy made
// `kind` optional and the call site cast to it, so the cast type-checked
// whether or not the main process actually sent the field -- and `kind` is the
// whole point of the probe/launch split (adversarial round 4).
type Report = ManagedLaunchReport

/**
 * The newest report that represents something the USER started.
 *
 * Not simply `reports[0]`. This very panel triggers an `auth status` probe from
 * each account row's mount, and that probe is a real managed launch, so it
 * records a report of its own -- newer than the session it is meant to describe,
 * and carrying no project directory, so it has no project-settings finding.
 * Reading the newest report therefore meant OPENING the panel replaced what the
 * panel was about to show (adversarial review, MAJOR). Probes are still
 * recorded and still logged; they are just not what this answers with.
 *
 * A profile whose ONLY reports are probes falls back to the newest of those:
 * the alternative is showing nothing about a launch that did happen.
 */
function newestUserLaunch(reports: readonly Report[]): Report | undefined {
  return reports.find((r) => r.kind !== 'probe') ?? reports[0]
}

/**
 * What is wrong RIGHT NOW for THIS profile, one row per distinct finding id.
 *
 * Reports are already scoped to one profile by the channel and arrive
 * newest-first. Only the latest is consulted, which is the difference between
 * "is my account isolation OK?" and "has anything ever gone wrong?" -- a user
 * who installs the CLI after seeing `cli-version-unverified`, or fixes the JSON
 * after `settings-copy-refused`, would otherwise keep being told to do the thing
 * they have already done.
 *
 * The per-home merge this replaced was the leak: it folded every account's
 * findings into one list and deduped by finding id, so another account's
 * occurrence was invisible rather than merely unattributed (MAJOR 5).
 */
function findingsOfSeverity(reports: readonly Report[], severity: PreflightFinding["severity"]): PreflightFinding[] {
  const latest = newestUserLaunch(reports)
  if (!latest) return []
  const seen = new Map<string, PreflightFinding>()
  for (const f of latest.preflight.findings) {
    if (f.severity === severity && !seen.has(f.id)) seen.set(f.id, f)
  }
  return [...seen.values()]
}

/** Under one account's line: a launch of that account that was refused, or
 *  that started with something unchecked. Nothing else, so a line whose
 *  launches went ahead is clean (#517: what isolation changed is the page's
 *  foot's, AccountIsolationChanges). */
export function AccountIsolationNotice({ profileId }: { profileId: string }) {
  const [blocked, setBlocked] = useState<PreflightFinding[]>([])
  const [warnings, setWarnings] = useState<PreflightFinding[]>([])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const reports = await window.electronAPI.accountProfiles?.managedLaunchReports?.(profileId)
        if (cancelled || !reports) return
        setBlocked(findingsOfSeverity(reports, 'blocked'))
        setWarnings(findingsOfSeverity(reports, 'warning'))
      } catch { /* best-effort: a diagnostic that breaks the panel is worse than none */ }
    })()
    return () => { cancelled = true }
  }, [profileId])

  const prominent = [...blocked, ...warnings]
  if (prominent.length === 0) return null

  return (
    <div data-testid={`account-isolation-notice-${profileId}`} className="mt-3 space-y-2">
      <div
        className="rounded-lg border py-2 px-3"
        style={{ borderColor: 'var(--color-yellow)', backgroundColor: 'color-mix(in srgb, var(--color-yellow) 8%, transparent)' }}
        role="status"
      >
        <p className="text-[11px] font-medium" style={{ color: 'var(--color-yellow)' }}>
          {blocked.length > 0 ? 'A session for this account did not start' : 'A session for this account started with something unchecked'}
        </p>
        <ul className="mt-1 space-y-1.5">
          {prominent.map((f) => (
            <li key={f.id} data-testid={`isolation-finding-${f.id}`} className="text-[11px] text-overlay1 leading-relaxed">
              <span className="text-subtext0">{f.title}.</span> {f.detail}
              {f.action && <> <span className="text-subtext0">{f.action}</span></>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

/** The accounts the foot names when a change touched every one of them. */
export const ALL_CLAUDE_ACCOUNTS = 'All Claude Code accounts'

/** One change isolation made, with the accounts it was made for. */
interface ChangeGroup {
  key: string
  finding: PreflightFinding
  /** The accounts it came from, in the page's order. */
  profileIds: string[]
  /** Their names, in the same order (a name two accounts share, once). */
  names: string[]
  /** How the entry names them. */
  who: string
}

/**
 * Each account's info findings, grouped for the foot. Findings are grouped
 * only when their id, title and detail are all the same, never by id alone:
 * the detail can name one account's own stripped settings keys or variables,
 * and two accounts' different details under one heading would show one
 * account's detail as the other's (the per-home merge's MAJOR 5, above). Each
 * group lists every account it came from, in the page's order, and is named
 * "All Claude Code accounts" when it holds every one (more than one).
 */
export function isolationChangeGroups(
  accounts: ReadonlyArray<{ profileId: string; name: string }>,
  findingsOf: ReadonlyMap<string, readonly PreflightFinding[]>,
): ChangeGroup[] {
  const all = new Set(accounts.map((a) => a.profileId))
  const groups = new Map<string, Omit<ChangeGroup, 'who'>>()
  for (const a of accounts) {
    for (const f of findingsOf.get(a.profileId) ?? []) {
      const key = JSON.stringify([f.id, f.title, f.detail])
      const g = groups.get(key) ?? { key, finding: f, profileIds: [], names: [] }
      groups.set(key, g)
      if (g.profileIds.includes(a.profileId)) continue
      g.profileIds.push(a.profileId)
      if (!g.names.includes(a.name)) g.names.push(a.name)
    }
  }
  return [...groups.values()].map((g) => ({
    ...g,
    who: all.size > 1 && g.profileIds.length === all.size ? ALL_CLAUDE_ACCOUNTS : joinNames(g.names),
  }))
}

/**
 * The Accounts page's foot: what account isolation changed for the
 * sessions of each Claude Code account (the info findings of its newest
 * launch), said once for the page behind one link. Each account's reports
 * are asked for on their own, through the channel scoped to that account,
 * and one that fails leaves the others. Nothing at all when no account's
 * newest launch changed anything.
 */
export function AccountIsolationChanges({ accounts }: { accounts: ReadonlyArray<{ profileId: string; name: string }> }) {
  const [findingsOf, setFindingsOf] = useState<ReadonlyMap<string, readonly PreflightFinding[]>>(() => new Map())
  const [open, setOpen] = useState(false)
  // The list opens downward at the very end of the page: brought into view,
  // or with the page scrolled to its foot only its first entry shows and the
  // click seems to do nothing (#517 UX review).
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => { if (open) list.current?.scrollIntoView?.({ block: 'nearest' }) }, [open])
  // The same accounts in another order ask for nothing again.
  const ids = [...new Set(accounts.map((a) => a.profileId))].sort().join('\n')

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const next = new Map<string, readonly PreflightFinding[]>()
      await Promise.all((ids ? ids.split('\n') : []).map(async (profileId) => {
        try {
          const reports = await window.electronAPI.accountProfiles?.managedLaunchReports?.(profileId)
          if (reports) next.set(profileId, findingsOfSeverity(reports, 'info'))
        } catch { /* best-effort, one account at a time: the others still show */ }
      }))
      if (!cancelled) setFindingsOf(next)
    })()
    return () => { cancelled = true }
  }, [ids])

  const groups = isolationChangeGroups(accounts, findingsOf)
  if (groups.length === 0) return null

  return (
    <div data-testid="accounts-isolation-changes">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} data-testid="isolation-info-toggle" className="hover:underline focus-ring-strong rounded" style={{ color: 'var(--text-secondary)' }}>What account isolation changed</button>
      {open && (
        <ul ref={list} className="pt-1 space-y-2 max-w-[720px]" data-testid="accounts-isolation-changes-list">
          {groups.map((g) => (
            <li key={g.key} data-testid={`isolation-finding-${g.finding.id}`}>
              <span className="block" style={{ color: 'var(--text-secondary)' }} data-testid="isolation-finding-accounts">{g.who}</span>
              <span>{g.finding.title}. {g.finding.detail}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
