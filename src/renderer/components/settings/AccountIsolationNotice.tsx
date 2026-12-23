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
// not check the copy) have nothing to act on: they are recorded in app.log
// and on the same per-account channel, and no surface draws them.
//
// Until 2.1.3-beta.31 they were said once for the page, behind "What account
// isolation changed" at the Accounts page's foot (AccountIsolationChanges;
// before that, WP1 round 2's "show what account
// isolation changed" toggle, mutant M21). The owner's 2026-12-08 direction
// took that text off the page with the rest of the foot, and the component,
// drawn by no page, went with it rather than staying exported and tested
// behind no screen (lane L2f review).
import React, { useEffect, useId, useState } from 'react'
import { useOnChange } from '../../stores/paneOcclusionStore'
import type { PreflightFinding, ManagedLaunchReport } from '../../../shared/providers'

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

/** ADR-068: the warnings that are about the user's own settings and instructions and nothing else. */
const SETTINGS_FINDINGS: readonly string[] = ['settings-copy-refused', 'settings-entry-left-out', 'instructions-copy-refused', 'instructions-copy-left', 'instructions-copy-unchecked']

/** What makes two findings one row: their id. A finding about the user's own settings is said for each place that has
 *  one (this computer, each machine), so its words are part of it. */
const rowKey = (f: PreflightFinding): string => (SETTINGS_FINDINGS.includes(f.id) ? `${f.id}\n${f.detail}` : f.id)

/**
 * What is wrong RIGHT NOW for THIS profile, one row per distinct finding id (rowKey).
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
    if (f.severity === severity && !seen.has(rowKey(f))) seen.set(rowKey(f), f)
  }
  return [...seen.values()]
}

/** What the line says first: whether the session started. */
export const ISOLATION_DID_NOT_START = 'A session did not start'
export const ISOLATION_STARTED_UNCHECKED = 'A session started unchecked'
/** ADR-068: a start that went ahead without all of the user's own settings or instructions. */
export const ISOLATION_SETTINGS_NOT_ADDED = 'Settings or instructions were not added'
/** #866: the user's own instructions are gone, and the app's copy of them stayed in the account. */
export const ISOLATION_COPY_NOT_REMOVED = 'Old instructions were not removed'
/** #866: they are gone, and the account's file could not be read, so whether the app's copy stayed is not known. */
export const ISOLATION_COPY_NOT_CHECKED = 'Old instructions could not be checked'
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
  useOnChange(() => { setOpenFor(null) }, [profileId])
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
  const lead = read.blocked.length > 0 ? ISOLATION_DID_NOT_START
    : read.warnings.every((f) => f.id === 'instructions-copy-left') ? ISOLATION_COPY_NOT_REMOVED
    : read.warnings.every((f) => f.id === 'instructions-copy-unchecked') ? ISOLATION_COPY_NOT_CHECKED
    : read.warnings.every((f) => SETTINGS_FINDINGS.includes(f.id)) ? ISOLATION_SETTINGS_NOT_ADDED
    : ISOLATION_STARTED_UNCHECKED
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
            <li key={rowKey(f)} style={{ color: 'var(--text-secondary)' }} data-testid={`account-isolation-finding-${f.id}`}>
              <span style={{ color: 'var(--text-primary)' }}>{f.title}.</span> {f.detail}
              {f.action && <> <span style={{ color: 'var(--text-primary)' }}>{f.action}</span></>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
