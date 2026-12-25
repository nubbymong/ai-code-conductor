// The list of the Logs page (LOGS40): one row for each conversation, grouped the way the
// reader chooses. One contexts row above it (Recent, Projects, Machines, Accounts,
// Dates) regroups the same rows and hides none of them. A group is a name and a count,
// then its newest five rows and a More fold; a group with nothing in the last seven days
// is only the name and the count until it is pressed. Each group reads its own rows, and
// only while it is open: the list holds nothing it is not showing. Recent ends in one
// Earlier fold, which is the Dates grouping (a day, then a month, at a press).
//
// While the reader searches, the same list shows the matches in place of the groups.
// Every state is a few words in its own place (LogState) or the waiting part (components/ui/Waiting.tsx).
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { Chip } from '../accounts/Contexts'
import { ColourChip } from '../rows/RowParts'
import { HarnessPill, harnessName } from '../sidebar/Badges'
import { MachineGlyph } from '../MachineMark'
import LogState from './LogState'
import { WaitColumn, WaitEdge } from '../ui/Waiting'
import { restartLogging, type LoggingNow } from '../../lib/logging-service'
import {
  ageOf, countOf, FIRST_ROWS, groupLabel, isFresh, MORE_ROWS, projectWords, shortDate, splitMarks, timeOf,
} from './list-words'
import { useEmailChipColourKey } from '../../hooks/useAccountChip'
import { useResolvedTheme } from '../../hooks/useThemeController'
import { useAccountProfilesStore } from '../../stores/accountProfilesStore'
import { useHostAccountsStore } from '../../stores/hostAccountsStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { resolveIdentityColor } from '../../../shared/identity-colors'
import { stripSpoofableText } from '../../../shared/safe-text'
import { machineLabel } from '../../utils/hostAccounts'
import { thisComputerKind } from '../../../shared/machine-kinds'
import { CONVERSATION_BY, CONVERSATIONS_PAGE_MAX } from '../../../shared/logs-conversations'
import type { ConversationBy, ConversationGroup, ConversationRow, PlacedHit } from '../../../shared/logs-conversations'

/** What the page knows of the list: being read, not readable (`build`: the one-time build stopped on an error), or read (and whether the build is still running). */
export type ListState =
  | { kind: 'loading' }
  | { kind: 'failed'; build?: boolean }
  /** `done` and `total`: while it builds, the runs taken in of the runs the file had (the part says them in sessions). */
  | { kind: 'ready'; by: ConversationBy; building: boolean; groups: ConversationGroup[]; done?: number; total?: number }

/** What the search shows: its matches (`more`: there are more than it shows), a failure, or the waiting line (the typing has not stopped, or the one-time build has not ended). */
export interface SearchView { hits: PlacedHit[] | 'failed' | null; more?: boolean }

/** The place of a match the reader picked. */
export interface PickedHit { runId: number; idx: number }

const BY_LABEL: Readonly<Record<ConversationBy, string>> = {
  recent: 'Recent', projects: 'Projects', machines: 'Machines', accounts: 'Accounts', dates: 'Dates',
}

const CHEVRON = (
  <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M3.5 2l3 3-3 3" />
  </svg>
)

/**
 * A row's right edge says when the conversation last moved: the time of day where its group is
 * one day (Recent's days, a day of Dates), as the group's head already names the day; its day
 * and month everywhere else (a month of Dates, a project, a machine, an account), where the rows
 * span many days.
 */
function Row({ row, by, inDay, now, current, onOpen }: { row: ConversationRow; by: ConversationBy; inDay: boolean; now: number; current: boolean; onOpen: (r: ConversationRow) => void }) {
  const project = projectWords(row.projectCwd, row.projectIsHome)
  const nameOf = useMachineName()
  return (
    <button type="button" className="lg-row" aria-current={current} data-testid="log-conversation" data-conversation={row.conversationId} onClick={() => onOpen(row)}>
      <HarnessPill harness={row.provider} mark label={harnessName(row.provider)} />
      <span className="lg-t">{row.title}</span>
      <span className="lg-age">
        {row.live
          ? <><span className="lg-dot" data-tone="green" role="img" aria-label="Live" />{ageOf(row.lastTs, now)}</>
          : inDay ? timeOf(row.lastTs) : shortDate(row.lastTs)}
      </span>
      <span className="lg-m">
        {by !== 'projects' && project && <span className="lg-proj">{project}</span>}
        {by !== 'machines' && row.machineId && <span className="lg-mach">{nameOf(row.machineId)}</span>}
        <span className="lg-n">{countOf(row.nPrompt, 'prompt')}</span>
      </span>
    </button>
  )
}

function Hit({ hit, current, onOpen }: { hit: PlacedHit; current: boolean; onOpen: (h: PlacedHit) => void }) {
  const project = projectWords(hit.projectCwd, hit.projectIsHome)
  const nameOf = useMachineName()
  return (
    <button type="button" className="lg-row lg-hit" aria-current={current} data-testid="log-hit" onClick={() => onOpen(hit)}>
      <HarnessPill harness={hit.provider} mark label={harnessName(hit.provider)} />
      <span className="lg-t">{splitMarks(hit.snippet).map((p, i) => (p.mark ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}</span>
      <span className="lg-m">
        <span className="lg-n">{shortDate(hit.ts)} {timeOf(hit.ts)}</span>
        {project && <span className="lg-proj">{project}</span>}
        {hit.machineId && <span className="lg-mach">{nameOf(hit.machineId)}</span>}
      </span>
    </button>
  )
}

/** The dot of an account's own colour, as the Accounts page draws it. */
export function AccountDot({ email }: { email: string }) {
  const profiles = useAccountProfilesStore((s) => s.profiles)
  const overrides = useSettingsStore((s) => s.settings.accountColourOverrides)
  const key = useEmailChipColourKey(email, { profiles, overrides }, undefined)
  const theme = useResolvedTheme()
  return <ColourChip colour={resolveIdentityColor(key, theme)} className="shrink-0 lg-mk" aria-hidden />
}

/** A conversation's machine as these pages name it: its name; Another machine for one the app no longer holds. */
export function useMachineName(): (id: string) => string {
  const machines = useHostAccountsStore((s) => s.machines)
  useEffect(() => { void useHostAccountsStore.getState().load() }, [])
  return (id) => {
    const m = machines.find((x) => x.did === id)
    if (m) return stripSpoofableText(machineLabel(m), 120).trim() || 'Another machine'
    return /^[0-9a-f]{32}$/.test(id) ? 'Another machine' : id
  }
}

/** The system of a machine, drawn small before its name: this computer's own, or a machine the app holds. */
export function MachineHeadMark({ id }: { id: string }) {
  const machines = useHostAccountsStore((s) => s.machines)
  const kind = id === '' ? thisComputerKind(undefined, window.electronPlatform) : machines.find((m) => m.did === id || m.name === id)?.kind
  return kind ? <span className="lg-mk" aria-hidden="true"><MachineGlyph kind={kind} size={12} /></span> : null
}

function GroupMark({ by, group }: { by: ConversationBy; group: ConversationGroup }) {
  if (by === 'accounts' && group.key !== '') return <AccountDot email={group.key} />
  if (by === 'machines') return <MachineHeadMark id={group.key} />
  if (by === 'recent' && group.key === 'live') return <span className="lg-dot lg-mk" data-tone="green" aria-hidden="true" />
  return null
}

function GroupSection({ by, group, label, now, version, openId, onOpen, onRows, onEarlier }: {
  by: ConversationBy
  group: ConversationGroup
  label: string
  now: number
  version: number
  openId: number | null
  onOpen: (r: ConversationRow) => void
  onRows: (rows: ConversationRow[]) => void
  onEarlier: () => void
}) {
  const earlier = by === 'recent' && group.key === 'earlier'
  // Recent's groups are Live and days; Dates has a day (YYYY-MM-DD) or a month (YYYY-MM) for a key.
  const inDay = by === 'recent' || (by === 'dates' && group.key.length === 10)
  const fresh = (by === 'recent' && group.key === 'live') || (!earlier && isFresh(group.lastTs, now))
  // The reader's own choice wins; until there is one, a group is open when it has something recent.
  const [toggled, setToggled] = useState<boolean | null>(null)
  const open = !earlier && (toggled ?? fresh)
  const [rows, setRows] = useState<ConversationRow[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [again, setAgain] = useState(0)
  const [moreBusy, setMoreBusy] = useState(false)
  const shown = useRef(0)

  // A read, not a reset: the first screen of the group, or as many rows as the reader has
  // brought in (in pages, as the channel gives 200 at the most), so a refresh does not take
  // them away; again at a show, a refresh of the list and a Retry.
  useEffect(() => {
    if (!open) return
    let live = true
    const want = Math.max(FIRST_ROWS, shown.current)
    void (async () => {
      try {
        const got: ConversationRow[] = []
        let limit = Math.min(CONVERSATIONS_PAGE_MAX, want)
        let before: { lastTs: number; conversationId: number } | undefined
        for (;;) {
          const page = await window.electronAPI.logs2.conversations({ by, key: group.key, ...(before ? { before } : {}), limit })
          if (!live) return
          const rows = Array.isArray(page) ? page : []
          got.push(...rows)
          if (rows.length < limit || got.length >= want) break
          const last = rows[rows.length - 1]
          before = { lastTs: last.lastTs, conversationId: last.conversationId }
          limit = Math.min(CONVERSATIONS_PAGE_MAX, want - got.length)
        }
        shown.current = got.length
        setRows(got)
        setFailed(false)
        onRows(got)
      } catch {
        if (live) setFailed(true)
      }
    })()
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
  const head = <><GroupMark by={by} group={group} />{name}{count}</>
  const left = rows ? group.count - rows.length : 0
  const body: ReactNode = !open ? null
    : failed ? <LogState words="Could not load" action="Retry" onAction={() => setAgain((n) => n + 1)} />
    : rows === null ? <div className="lg-edge lg-edge--wait"><WaitEdge word="Loading" testId="logs-group-wait" /></div>
    : (
      <>
        <div className={by === 'recent' && group.key === 'live' ? 'lg-tray' : 'lg-rows'}>
          {rows.map((r) => <Row key={r.conversationId} row={r} by={by} inDay={inDay} now={now} current={openId === r.conversationId} onOpen={onOpen} />)}
        </div>
        {left > 0 && rows.length > 0 && (
          <button type="button" className="lg-fold" data-testid="log-group-more" disabled={moreBusy} onClick={() => void more()}>
            {CHEVRON}<span className="lg-nm">More</span><span className="lg-c">{left.toLocaleString('en-US')}</span>
          </button>
        )}
      </>
    )

  return (
    <section className="lg-day" aria-label={label} data-testid="log-group" data-group={group.key}>
      {earlier
        ? <button type="button" className="lg-fold lg-h" data-testid="log-group-earlier" onClick={onEarlier}>{CHEVRON}{name}{count}</button>
        : fresh
          ? <div className="lg-h" data-by={by}>{head}</div>
          : <button type="button" className="lg-fold lg-h" data-by={by} aria-expanded={open} data-testid="log-group-fold" onClick={() => setToggled(!open)}>{CHEVRON}{head}</button>}
      {body}
    </section>
  )
}

/** Puts the cursor on the first row or match of the list (or the last): the way in from the search field. */
export function focusListItem(list: HTMLElement | null, which: 'first' | 'last'): boolean {
  const items = list ? Array.from(list.querySelectorAll<HTMLElement>('[data-testid="log-conversation"], [data-testid="log-hit"]')) : []
  if (items.length === 0) return false
  items[which === 'first' ? 0 : items.length - 1].focus()
  return true
}

export function ConversationList({ by, onBy, list, logging = 'unread', search, now, version, openId, picked, onOpen, onOpenHit, onRows, onRetry, onRetrySearch, accountName, listRef }: {
  by: ConversationBy
  onBy: (by: ConversationBy) => void
  list: ListState
  /** WAIT42 PR 4: how Transcripts stands (the Services row's state). A silent or restarting one is said in place of the list. */
  logging?: LoggingNow
  /** The matches in place of the groups while the reader searches; null when not. */
  search: SearchView | null
  /** The page's clock: the age of a live row, Today and Yesterday. */
  now: number
  /** Changes when the list moved on: every open group reads again. */
  version: number
  openId: number | null
  /** The match the reader picked: the only one that is current. */
  picked: PickedHit | null
  onOpen: (row: ConversationRow) => void
  onOpenHit: (hit: PlacedHit) => void
  /** Rows a group read, so the page knows the title of what is open. */
  onRows: (rows: ConversationRow[]) => void
  onRetry: () => void
  onRetrySearch: () => void
  accountName: (email: string) => string | null
  listRef?: Ref<HTMLElement>
}) {
  const machineName = useMachineName()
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
    body = hits === null ? <WaitColumn word="Searching" testId="logs-search-wait" />
      : hits === 'failed' ? <LogState words="Search failed" action="Retry" onAction={onRetrySearch} />
      : hits.length === 0 ? <LogState words="No matches" />
      : (
        <section className="lg-day" aria-label="Matches">
          <div className="lg-h" role="status" data-testid="log-match-count">
            <span className="lg-nm">{search.more ? `${hits.length.toLocaleString('en-US')}+ matches` : hits.length === 1 ? '1 match' : `${hits.length.toLocaleString('en-US')} matches`}</span>
          </div>
          {hits.map((h) => <Hit key={`${h.runId}:${h.idx}`} hit={h} current={!!picked && picked.runId === h.runId && picked.idx === h.idx} onOpen={onOpenHit} />)}
        </section>
      )
  } else if (logging === 'not-answering' || logging === 'restarting' || list.kind === 'loading' || (list.kind === 'ready' && list.building)) {
    // One wait of the list, in one place. Silent: whole and amber, with Restart. Restarting: the light travels. Building: the count in
    // sessions, with the groups the answer holds beneath it. Reading: Loading.
    const building = list.kind === 'ready' && list.building && logging !== 'not-answering' && logging !== 'restarting'
    body = (
      <>
        <WaitColumn
          key={logging === 'restarting' ? 'restarting' : 'waiting'}
          word={logging === 'not-answering' ? 'Transcripts not answering' : logging === 'restarting' ? 'Restarting transcripts' : list.kind === 'ready' ? 'Building list' : 'Loading'}
          state={logging === 'not-answering' ? 'not-answering' : undefined}
          action={logging === 'not-answering' ? { label: 'Restart', onClick: restartLogging } : undefined}
          done={building ? list.done : undefined}
          total={building ? list.total : undefined}
          unit="sessions"
          testId="logs-list-wait"
        />
        {building && list.groups.map((g) => (
          <GroupSection
            key={`${list.by}:${g.key}`}
            by={list.by}
            group={g}
            label={groupLabel(list.by, g, now, accountName, machineName)}
            now={now}
            version={version}
            openId={openId}
            onOpen={onOpen}
            onRows={onRows}
            onEarlier={() => onBy('dates')}
          />
        ))}
      </>
    )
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
        label={groupLabel(list.by, g, now, accountName, machineName)}
        now={now}
        version={version}
        openId={openId}
        onOpen={onOpen}
        onRows={onRows}
        onEarlier={() => onBy('dates')}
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
