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
// unchecked) carry what the user must do (`action`), and are shown as one line
// in that account's details, in the Accounts page's right bar
// (AccountIsolationNotice; 2.1.3-beta.31: the page carries no paragraph of
// explanation, owner 2026-12-08). The `info` ones (what the sanitiser removed
// from the settings copy, what the ambient pass stripped, a launch that did
// not check the copy) have nothing to act on: they are recorded and available
// on the same channel, and the page no longer shows them.
// AccountIsolationChanges groups them by account for a page that would
// (nubbymong/aicc_planning#517: one change once, under the names of the
// accounts it is about; a line under one account read as that account's, and
// the same change showed under every account it touched).
import React, { useEffect, useId, useRef, useState } from 'react'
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

/** What the line says first: whether the session started. */
export const ISOLATION_DID_NOT_START = 'A session did not start'
export const ISOLATION_STARTED_UNCHECKED = 'A session started unchecked'
/** The line's one control: it opens each finding whole, with what to do. */
export const ISOLATION_WHAT_TO_DO = 'What to do'

/** In one account's details: its newest launch, when it was refused or
 *  started with something unchecked, as ONE short line (whether it started,
 *  and What to do, a button that opens each finding whole: its title, its
 *  detail and what to do). A button, not a tooltip, so what to do reaches a
 *  keyboard and a screen reader as well as a mouse. Nothing else: a launch
 *  that went ahead says nothing, and neither does an `info` finding, which
 *  has nothing to act on (#517). */
export function AccountIsolationNotice({ profileId }: { profileId: string }) {
  // The findings with the account they were read for. The details stay
  // mounted when they move to another account, and a reading for the one
  // they showed before is never drawn under the next (MAJOR 5, above).
  const [read, setRead] = useState<{ profileId: string; blocked: PreflightFinding[]; warnings: PreflightFinding[] } | null>(null)
  // Open for one account only, for the same reason: the next account's line
  // starts closed, and so does this one's when the details come back to it.
  const [openFor, setOpenFor] = useState<string | null>(null)
  useEffect(() => { setOpenFor(null) }, [profileId])
  const listId = useId()

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const reports = await window.electronAPI.accountProfiles?.managedLaunchReports?.(profileId)
        if (cancelled || !reports) return
        setRead({ profileId, blocked: findingsOfSeverity(reports, 'blocked'), warnings: findingsOfSeverity(reports, 'warning') })
      } catch { /* best-effort: a diagnostic that breaks the panel is worse than none */ }
    })()
    return () => { cancelled = true }
  }, [profileId])

  if (!read || read.profileId !== profileId) return null
  const prominent = [...read.blocked, ...read.warnings]
  if (prominent.length === 0) return null
  // A refusal beside an unchecked check still reads as a refusal.
  const lead = read.blocked.length > 0 ? ISOLATION_DID_NOT_START : ISOLATION_STARTED_UNCHECKED
  const open = openFor === profileId

  return (
    <div
      className="mt-1.5 text-[12px] leading-5"
      data-testid={`account-isolation-notice-${profileId}`}
      data-findings={prominent.map((f) => f.id).join(' ')}
    >
      <div className="flex flex-wrap items-baseline gap-x-2 min-w-0">
        <span role="status" style={{ color: 'var(--status-warning)' }} data-testid="account-isolation-lead">{lead}</span>
        <button
          type="button"
          data-testid="account-isolation-what-to-do"
          className="hover:underline focus-ring-strong rounded"
          style={{ color: 'var(--text-secondary)' }}
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onClick={() => setOpenFor(open ? null : profileId)}
        >
          {ISOLATION_WHAT_TO_DO}
        </button>
      </div>
      {open && (
        <ul id={listId} className="mt-1 space-y-1.5" data-testid="account-isolation-findings">
          {prominent.map((f) => (
            <li key={f.id} style={{ color: 'var(--text-secondary)' }} data-testid={`account-isolation-finding-${f.id}`}>
              <span style={{ color: 'var(--text-primary)' }}>{f.title}.</span> {f.detail}
              {f.action && <> <span style={{ color: 'var(--text-primary)' }}>{f.action}</span></>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** The accounts an entry names when a change touched every one of them. */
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
 * Each account's info findings, grouped into one entry per change. Findings
 * are grouped only when their id, title and detail are all the same, never by
 * id alone:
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
 * What account isolation changed for the sessions of each Claude Code
 * account (the info findings of its newest launch), said once behind one
 * link. It sat at the end of the Accounts page until 2.1.3-beta.31, which
 * took that text off the page; no page draws it now. Each account's reports
 * are asked for on their own, through the channel scoped to that account,
 * and one that fails leaves the others. Nothing at all when no account's
 * newest launch changed anything.
 */
export function AccountIsolationChanges({ accounts }: { accounts: ReadonlyArray<{ profileId: string; name: string }> }) {
  const [findingsOf, setFindingsOf] = useState<ReadonlyMap<string, readonly PreflightFinding[]>>(() => new Map())
  const [open, setOpen] = useState(false)
  // The list opens downward at the very end of the page: brought into view,
  // or with the page scrolled to its end only its first entry shows and the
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
