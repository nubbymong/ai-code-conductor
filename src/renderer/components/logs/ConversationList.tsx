// The list of the Logs page (LOGS40): one row for each conversation, grouped the way the
// reader chooses. One contexts row above it (Recent, Projects, Machines, Accounts,
// Dates) regroups the same rows and hides none of them. A group is a name and a count,
// then its newest five rows and a More fold; a group with nothing in the last seven days
// is only the name and the count until it is pressed. Each group reads its own rows, and
// only while it is open: the list holds nothing it is not showing.
//
// While the reader searches, the same list shows the matches in place of the groups.
// Every state is a few words in its own place (LogState) or grey bars (Skeleton).
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { Chip } from '../accounts/Contexts'
import { HarnessPill } from '../sidebar/Badges'
import LogState from './LogState'
import Skeleton from './Skeleton'
import {
  ageOf, countOf, FIRST_ROWS, groupLabel, isFresh, MORE_ROWS, projectName, shortDate, splitMarks, timeOf,
} from './list-words'
import { CONVERSATION_BY, CONVERSATIONS_PAGE_MAX } from '../../../shared/logs-conversations'
import type { ConversationBy, ConversationGroup, ConversationRow, PlacedHit } from '../../../shared/logs-conversations'

/** What the page knows of the list: being read, not readable, or read (and whether the one-time build is still running). */
export type ListState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; by: ConversationBy; building: boolean; groups: ConversationGroup[] }

/** What the search shows: its matches, a failure, or nothing yet (the typing has not stopped). */
export interface SearchView { hits: PlacedHit[] | 'failed' | null }

const BY_LABEL: Readonly<Record<ConversationBy, string>> = {
  recent: 'Recent', projects: 'Projects', machines: 'Machines', accounts: 'Accounts', dates: 'Dates',
}

const CHEVRON = (
  <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M3.5 2l3 3-3 3" />
  </svg>
)

function Row({ row, by, now, current, onOpen }: { row: ConversationRow; by: ConversationBy; now: number; current: boolean; onOpen: (r: ConversationRow) => void }) {
  const project = projectName(row.projectCwd)
  const dayView = by === 'recent' || by === 'dates'
  return (
    <button type="button" className="lg-row" aria-current={current} data-testid="log-conversation" data-conversation={row.conversationId} onClick={() => onOpen(row)}>
      <HarnessPill harness={row.provider} mark decorative />
      <span className="lg-t">{row.title}</span>
      <span className="lg-age">
        {row.live
          ? <><span className="lg-dot" data-tone="green" role="img" aria-label="Live" />{ageOf(row.lastTs, now)}</>
          : dayView ? timeOf(row.lastTs) : shortDate(row.lastTs)}
      </span>
      <span className="lg-m">
        {by !== 'projects' && project && <span className="lg-proj">{project}</span>}
        {by !== 'machines' && row.machineId && <span className="lg-mach">{row.machineId}</span>}
        <span className="lg-n">{countOf(row.nPrompt, 'prompt')}</span>
      </span>
    </button>
  )
}

function Hit({ hit, current, onOpen }: { hit: PlacedHit; current: boolean; onOpen: (h: PlacedHit) => void }) {
  const project = projectName(hit.projectCwd)
  return (
    <button type="button" className="lg-row lg-hit" aria-current={current} data-testid="log-hit" onClick={() => onOpen(hit)}>
      <HarnessPill harness={hit.provider} mark decorative />
      <span className="lg-t">{splitMarks(hit.snippet).map((p, i) => (p.mark ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}</span>
      <span className="lg-m">
        <span className="lg-n">{shortDate(hit.ts)} {timeOf(hit.ts)}</span>
        {project && <span className="lg-proj">{project}</span>}
        {hit.machineId && <span className="lg-mach">{hit.machineId}</span>}
      </span>
    </button>
  )
}

function GroupSection({ by, group, label, now, version, openId, onOpen, onRows }: {
  by: ConversationBy
  group: ConversationGroup
  label: string
  now: number
  version: number
  openId: number | null
  onOpen: (r: ConversationRow) => void
  onRows: (rows: ConversationRow[]) => void
}) {
  const fresh = (by === 'recent' && group.key === 'live') || isFresh(group.lastTs, now)
  // The reader's own choice wins; until there is one, a group is open when it has something recent.
  const [toggled, setToggled] = useState<boolean | null>(null)
  const open = toggled ?? fresh
  const [rows, setRows] = useState<ConversationRow[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [again, setAgain] = useState(0)
  const [moreBusy, setMoreBusy] = useState(false)
  const shown = useRef(0)

  // A read, not a reset: the first screen of the group (or as many rows as the reader
  // has brought in, so a refresh does not take them away), again at a show, a refresh
  // of the list and a Retry.
  useEffect(() => {
    if (!open) return
    let live = true
    window.electronAPI.logs2.conversations({ by, key: group.key, limit: Math.min(CONVERSATIONS_PAGE_MAX, Math.max(FIRST_ROWS, shown.current)) }).then(
      (r) => {
        if (!live) return
        const got = Array.isArray(r) ? r : []
        shown.current = got.length
        setRows(got)
        setFailed(false)
        onRows(got)
      },
      () => { if (live) setFailed(true) },
    )
    return () => { live = false }
  }, [open, version, again]) // eslint-disable-line react-hooks/exhaustive-deps

  const more = async () => {
    const last = rows?.[rows.length - 1]
    if (!last || moreBusy) return
    setMoreBusy(true)
    try {
      const page = await window.electronAPI.logs2.conversations({
        by, key: group.key, before: { lastTs: last.lastTs, conversationId: last.conversationId }, limit: MORE_ROWS,
      })
      const got = Array.isArray(page) ? page : []
      shown.current += got.length
      setRows((cur) => {
        const seen = new Set((cur ?? []).map((r) => r.conversationId))
        return [...(cur ?? []), ...got.filter((r) => !seen.has(r.conversationId))]
      })
      onRows(got)
    } catch {
      setFailed(true)
    } finally {
      setMoreBusy(false)
    }
  }

  const name = <span className="lg-nm" data-testid="log-group-name">{label}</span>
  const count = <span className="lg-c">{group.count.toLocaleString('en-US')}</span>
  const left = rows ? group.count - rows.length : 0
  const body: ReactNode = !open ? null
    : failed ? <LogState words="Could not load" action="Retry" onAction={() => setAgain((n) => n + 1)} />
    : rows === null ? <Skeleton />
    : (
      <>
        <div className={by === 'recent' && group.key === 'live' ? 'lg-tray' : 'lg-rows'}>
          {rows.map((r) => <Row key={r.conversationId} row={r} by={by} now={now} current={openId === r.conversationId} onOpen={onOpen} />)}
        </div>
        {left > 0 && rows.length > 0 && (
          <button type="button" className="lg-fold" data-testid="log-group-more" disabled={moreBusy} onClick={() => void more()}>
            {CHEVRON}<span className="lg-nm">More</span><span className="lg-c">{left.toLocaleString('en-US')}</span>
          </button>
        )}
      </>
    )

  return (
    <section className="lg-day" data-testid="log-group" data-group={group.key}>
      {fresh
        ? <div className="lg-h">{name}{count}</div>
        : <button type="button" className="lg-fold lg-h" aria-expanded={open} data-testid="log-group-fold" onClick={() => setToggled(!open)}>{CHEVRON}{name}{count}</button>}
      {body}
    </section>
  )
}

export function ConversationList({ by, onBy, list, search, version, openId, onOpen, onOpenHit, onRows, onRetry, onRetrySearch, accountName, listRef }: {
  by: ConversationBy
  onBy: (by: ConversationBy) => void
  list: ListState
  /** The matches in place of the groups while the reader searches; null when not. */
  search: SearchView | null
  /** Changes when the list moved on: every open group reads again. */
  version: number
  openId: number | null
  onOpen: (row: ConversationRow) => void
  onOpenHit: (hit: PlacedHit) => void
  /** Rows a group read, so the page knows the title of what is open. */
  onRows: (rows: ConversationRow[]) => void
  onRetry: () => void
  onRetrySearch: () => void
  accountName: (email: string) => string | null
  listRef?: Ref<HTMLElement>
}) {
  const now = Date.now()

  // Up and Down move through the rows (and the matches); Enter presses the focused one, as a button does.
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[data-testid="log-conversation"], [data-testid="log-hit"]'))
    if (items.length === 0) return
    const down = e.key === 'ArrowDown'
    const at = items.indexOf(document.activeElement as HTMLElement)
    const next = at < 0 ? (down ? 0 : items.length - 1) : Math.min(items.length - 1, Math.max(0, at + (down ? 1 : -1)))
    e.preventDefault()
    items[next].focus()
  }

  let body: ReactNode
  if (search) {
    const hits = search.hits
    body = hits === null ? <Skeleton />
      : hits === 'failed' ? <LogState words="Search failed" action="Retry" onAction={onRetrySearch} />
      : hits.length === 0 ? <LogState words="No matches" />
      : (
        <section className="lg-day">
          <div className="lg-h"><span className="lg-nm">{hits.length === 1 ? '1 match' : `${hits.length.toLocaleString('en-US')} matches`}</span></div>
          {hits.map((h) => <Hit key={`${h.runId}:${h.idx}`} hit={h} current={openId === h.conversationId} onOpen={onOpenHit} />)}
        </section>
      )
  } else if (list.kind === 'loading' || (list.kind === 'ready' && list.building)) {
    body = <Skeleton />
  } else if (list.kind === 'failed') {
    body = <LogState words="Could not load" action="Retry" onAction={onRetry} />
  } else if (list.groups.length === 0) {
    body = <LogState words="No conversations yet" />
  } else {
    body = list.groups.map((g) => (
      <GroupSection
        key={`${list.by}:${g.key}`}
        by={list.by}
        group={g}
        label={groupLabel(list.by, g, now, accountName)}
        now={now}
        version={version}
        openId={openId}
        onOpen={onOpen}
        onRows={onRows}
      />
    ))
  }

  return (
    <nav className="lg-list" aria-label="Conversations" data-testid="logs-list" ref={listRef} onKeyDown={onKeyDown}>
      <div className="lg-cxs" role="group" aria-label="Group by" data-testid="logs-contexts">
        {CONVERSATION_BY.map((k) => (
          <Chip key={k} pressed={by === k} onClick={() => onBy(k)} testId={`logs-by-${k}`}>{BY_LABEL[k]}</Chip>
        ))}
      </div>
      <div className="lg-scroll">{body}</div>
    </nav>
  )
}
