// The Logs page (LOGS40): a list of conversations on the left, grouped the way the
// reader chooses (Recent, Projects, Machines, Accounts, Dates), one conversation open
// on the right with an outline beside it, and one search over all of it. A conversation
// is the unit: it is what the worker keeps (conversations, in main/logging/
// conversations.ts), not a config's slot. The page opens on Recent with the latest
// finished conversation open, never on an empty pane.
//
// The page reads what it shows and nothing else: the groups' names and counts, the
// rows of each open group, one conversation's messages (through the windowed hook),
// its outline once its first page is in. Every state is a few words or grey bars.
//
// Effects: each READS and sets what it read when the answer lands, never in the
// effect's own body (the page host sets every effect up again at a show; a reading
// effect asks afresh, which is right; a resetting one would put things back).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import PageFrame from './PageFrame'
import { ConversationList, type ListState } from './logs/ConversationList'
import OpenConversation, { type JumpRequest } from './logs/OpenConversation'
import LogState from './logs/LogState'
import Skeleton from './logs/Skeleton'
import { countOf, LIST_REFRESH_MS, projectName } from './logs/list-words'
import { DotsButton, ItemMenu, type MenuEntry } from './ui/ItemMenu'
import { DialogBody, DialogButton, DialogFooter, DialogHeader, DialogOverlay, DialogPanel, useDialogEscape } from './ui/Dialog'
import { useSettingsStore } from '../stores/settingsStore'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { resolveAccountNameByEmail } from '../../shared/account-chip-color'
import { acquireLogsFollow } from '../lib/logs-follow'
import { useSurfaceOnScreen } from '../stores/paneOcclusionStore'
import type { ConversationBy, ConversationGroups, ConversationRow, PlacedHit } from '../../shared/logs-conversations'

const logsIcon = (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
    <path d="M2 3h12M2 6h10M2 9h12M2 12h8" />
  </svg>
)

/** The wait after the last key before the search is read. */
const SEARCH_WAIT_MS = 300
/** Matches the search brings back at most. */
const SEARCH_LIMIT = 100
const NO_HITS: PlacedHit[] = []

/** Menu 43: the page's More. */
export function logsMenu(act: { deleteAll: () => void }): MenuEntry[] {
  return [{ id: 'delete-all', label: 'Delete all', run: act.deleteAll, red: true }]
}

/** What the page knows of a conversation it has been shown: its title, and whether it is live now. */
type Known = Record<number, { title: string; live: boolean; provisional?: true }>

/** The rows added to what is known; the same object when nothing changed (no render for a read that found nothing new). */
function withRows(cur: Known, rows: readonly ConversationRow[]): Known {
  let next: Known | null = null
  for (const r of rows) {
    const had = cur[r.conversationId]
    if (had && !had.provisional && had.title === r.title && had.live === r.live) continue
    next ??= { ...cur }
    next[r.conversationId] = { title: r.title, live: r.live }
  }
  return next ?? cur
}

interface Props {
  initialSessionId?: string | null
  onInitialSessionConsumed?: () => void
}

export default function GlobalLogsView({ initialSessionId, onInitialSessionConsumed }: Props = {}) {
  const loggingEnabled = useSettingsStore((s) => s.settings.loggingEnabled)
  const accountAliases = useSettingsStore((s) => s.settings.accountAliases)
  const updateSettings = useSettingsStore((s) => s.updateSettings)
  const profiles = useAccountProfilesStore((s) => s.profiles)

  const [by, setBy] = useState<ConversationBy>('recent')
  const [read, setRead] = useState<{ by: ConversationBy; res: ConversationGroups | 'failed' } | null>(null)
  // Moves when the list is to be read again: a push, the end of the build, a delete, a Retry.
  const [version, setVersion] = useState(0)
  const [openId, setOpenId] = useState<number | null>(null)
  const [known, setKnown] = useState<Known>({})
  const [jump, setJump] = useState<JumpRequest | null>(null)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<{ q: string; hits: PlacedHit[] | 'failed' } | null>(null)
  const [searchAgain, setSearchAgain] = useState(0)
  const [moreAt, setMoreAt] = useState<HTMLElement | null>(null)
  const [ask, setAsk] = useState<'one' | 'all' | null>(null)
  const [busy, setBusy] = useState(false)
  const [askFailed, setAskFailed] = useState(false)
  const [linkTaken, setLinkTaken] = useState<string | null>(null)
  const seq = useRef(0)
  const instantSearch = useRef(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const onScreen = useSurfaceOnScreen()

  // The page follows live while it is on screen, and only then: the page host lets
  // this effect go at a hide and sets it up again at a show (LG1). Declared BEFORE the
  // read below: effects run in order and main hands both to the log worker in the
  // order sent, so the catch-up pass that follow ON starts has stored what the tails
  // left before the groups' counts are read.
  useEffect(() => acquireLogsFollow(), [])

  // The groups: their names and counts, read for the way they are grouped.
  useEffect(() => {
    if (loggingEnabled === false) return
    let live = true
    window.electronAPI.logs2.conversationGroups({ by }).then(
      (res) => {
        if (!live) return
        const ok = !!res && Array.isArray(res.groups)
        setRead({ by, res: ok ? { building: !!res.building, groups: res.groups } : { building: false, groups: [] } })
      },
      () => { if (live) setRead({ by, res: 'failed' }) },
    )
    return () => { live = false }
  }, [loggingEnabled, by, version])

  // What the worker pushes: the end of its one-time build says so at once; a message
  // stored says so soon, and once for a burst of them.
  useEffect(() => {
    if (loggingEnabled === false) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const off = window.electronAPI.logs2.onNewMessages((e) => {
      if (e.built) { setVersion((v) => v + 1); return }
      if (timer) return
      timer = setTimeout(() => { timer = null; setVersion((v) => v + 1) }, LIST_REFRESH_MS)
    })
    return () => { off(); if (timer) clearTimeout(timer) }
  }, [loggingEnabled])

  // The Memory link: the session's own conversation opens, and the link is taken. A
  // session nothing is stored for leaves the page on the latest.
  const linkPending = !!initialSessionId && linkTaken !== initialSessionId
  useEffect(() => {
    if (!initialSessionId || linkTaken === initialSessionId) return
    let live = true
    void (async () => {
      let id: number | null = null
      try {
        const res = await window.electronAPI.logs2.conversationForSession({ sessionId: initialSessionId })
        id = typeof res === 'number' ? res : null
      } catch { /* the page stays on the latest */ }
      if (!live) return
      if (id !== null) { setOpenId(id); setJump(null) }
      setLinkTaken(initialSessionId)
      onInitialSessionConsumed?.()
    })()
    return () => { live = false }
  }, [initialSessionId, linkTaken]) // eslint-disable-line react-hooks/exhaustive-deps

  const list: ListState = useMemo(() => {
    if (read === null || read.by !== by) return { kind: 'loading' }
    if (read.res === 'failed') return { kind: 'failed' }
    return { kind: 'ready', by: read.by, building: read.res.building, groups: read.res.groups }
  }, [read, by])
  const groups = list.kind === 'ready' && !list.building ? list.groups : null

  // Nothing open and a list to open from: the latest finished conversation (Recent's
  // first day; the first group of any other grouping), else the live one.
  useEffect(() => {
    if (openId !== null || linkPending || !groups || groups.length === 0) return
    const g = (by === 'recent' ? groups.find((x) => x.key !== 'live') : undefined) ?? groups[0]
    let live = true
    window.electronAPI.logs2.conversations({ by, key: g.key, limit: 1 }).then(
      (rows) => {
        if (!live || !Array.isArray(rows) || !rows[0]) return
        setKnown((k) => withRows(k, rows))
        setOpenId((cur) => cur ?? rows[0].conversationId)
      },
      () => { /* the list says it could not load; nothing is open */ },
    )
    return () => { live = false }
  }, [openId, linkPending, groups, by])

  // The search: read once the typing stops, tagged with the words it was read for.
  const q = query.trim()
  useEffect(() => {
    if (!q || loggingEnabled === false) return
    let live = true
    const wait = instantSearch.current ? 0 : SEARCH_WAIT_MS
    instantSearch.current = false
    const t = setTimeout(() => {
      window.electronAPI.logs2.search({ query: q, limit: SEARCH_LIMIT }).then(
        (rows) => { if (live) setFound({ q, hits: Array.isArray(rows) ? rows : [] }) },
        () => { if (live) setFound({ q, hits: 'failed' }) },
      )
    }, wait)
    return () => { live = false; clearTimeout(t) }
  }, [q, loggingEnabled, searchAgain])

  // '/' puts the cursor in the search field, unless the reader is typing somewhere or a dialog is up,
  // and only while this page's tab is on screen.
  useEffect(() => {
    if (!onScreen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target
      if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return
      if (document.querySelector('[data-dialog-overlay]')) return
      e.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onScreen])

  const searching = q !== ''
  const shownHits = searching && found && found.q === q ? found.hits : null
  // The matches that are in the open conversation: marked on its outline.
  const here = useMemo(
    () => (Array.isArray(shownHits) && openId !== null ? shownHits.filter((h) => h.conversationId === openId) : NO_HITS),
    [shownHits, openId],
  )

  const accountName = useCallback(
    (email: string) => resolveAccountNameByEmail(email, profiles, accountAliases) || null,
    [profiles, accountAliases],
  )

  const onRows = useCallback((rows: ConversationRow[]) => setKnown((k) => withRows(k, rows)), [])
  const onOpen = useCallback((row: ConversationRow) => {
    setKnown((k) => withRows(k, [row]))
    setOpenId(row.conversationId)
    setJump(null)
  }, [])
  const onOpenHit = useCallback((h: PlacedHit) => {
    // A match carries no title: the project stands in until a read of its group knows it.
    setKnown((k) => (k[h.conversationId] ? k : { ...k, [h.conversationId]: { title: projectName(h.projectCwd) ?? 'Conversation', live: false, provisional: true } }))
    setOpenId(h.conversationId)
    setJump({ runId: h.runId, idx: h.idx, seq: ++seq.current })
  }, [])

  const clearQuery = () => { setQuery(''); setFound(null) }
  const retryList = () => { setRead(null); setVersion((v) => v + 1) }
  const retrySearch = () => { instantSearch.current = true; setFound(null); setSearchAgain((n) => n + 1) }

  const confirmDelete = async () => {
    if (busy || !ask) return
    setBusy(true)
    setAskFailed(false)
    try {
      if (ask === 'all') {
        await window.electronAPI.logs2.clearAll()
        clearQuery()
      } else if (openId !== null) {
        await window.electronAPI.logs2.deleteConversation({ conversationId: openId })
      }
      setOpenId(null)
      setJump(null)
      setAsk(null)
      // The list goes: the next one is read afresh, and the latest of it opens.
      setRead(null)
      setVersion((v) => v + 1)
    } catch (err) {
      console.error('[GlobalLogsView] delete failed', err)
      setAskFailed(true)
    } finally {
      setBusy(false)
    }
  }
  const closeAsk = () => { if (!busy) { setAsk(null); setAskFailed(false) } }

  if (loggingEnabled === false) {
    return (
      <PageFrame icon={logsIcon} iconAccent="mauve" title="Logs" scrollable={false}>
        <LogState className="lg-off" words="Logging is off" action="Turn on" onAction={() => void updateSettings({ loggingEnabled: true })} />
      </PageFrame>
    )
  }

  const total = groups ? groups.reduce((n, g) => n + g.count, 0) : 0
  const open = openId !== null ? known[openId] : undefined
  const pending = openId === null && (list.kind === 'loading' || (list.kind === 'ready' && (list.building || list.groups.length > 0)))

  const head = (
    <div className="lg-acts">
      <div className="lg-find" onClick={() => searchRef.current?.focus()}>
        <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden="true" focusable="false"><circle cx="6" cy="6" r="4.2" /><path d="M9.2 9.2L12.5 12.5" /></svg>
        <input
          ref={searchRef}
          type="text"
          role="searchbox"
          value={query}
          placeholder="Search"
          aria-label="Search conversations"
          spellCheck={false}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape' && query) { e.stopPropagation(); clearQuery() } }}
        />
        {query && (
          <button type="button" className="x" aria-label="Clear search" title="Clear search" onClick={clearQuery}>
            <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true" focusable="false"><path d="M2 2l6 6M8 2l-6 6" /></svg>
          </button>
        )}
      </div>
      <DotsButton label="More" expanded={moreAt !== null} onOpen={(el) => setMoreAt((x) => (x ? null : el))} testId="logs-more" className="lg-ib" />
      {moreAt && (
        <ItemMenu label="Logs" items={logsMenu({ deleteAll: () => setAsk('all') })} at={moreAt} onClose={() => setMoreAt(null)} testId="logs-menu" />
      )}
    </div>
  )

  return (
    <PageFrame
      icon={logsIcon}
      iconAccent="mauve"
      title="Logs"
      context={total > 0 ? <span data-testid="logs-count">{countOf(total, 'conversation')}</span> : undefined}
      actions={head}
      scrollable={false}
    >
      <div className="lg-body">
        <ConversationList
          by={by}
          onBy={setBy}
          list={list}
          search={searching ? { hits: shownHits } : null}
          version={version}
          openId={openId}
          onOpen={onOpen}
          onOpenHit={onOpenHit}
          onRows={onRows}
          onRetry={retryList}
          onRetrySearch={retrySearch}
          accountName={accountName}
        />
        {openId !== null ? (
          <OpenConversation
            key={openId}
            conversationId={openId}
            title={open?.title ?? 'Conversation'}
            live={open?.live ?? false}
            version={version}
            hits={here}
            jumpRequest={jump}
            onDelete={() => setAsk('one')}
          />
        ) : (
          <div className="lg-conv">{pending && <Skeleton className="lg-rskel" />}</div>
        )}
      </div>
      {ask && <DeleteDialog all={ask === 'all'} busy={busy} failed={askFailed} onConfirm={() => void confirmDelete()} onCancel={closeAsk} />}
    </PageFrame>
  )
}

/** The page's own dialog for Delete and Delete all: a title, a failure if there was one, Cancel and the red button. */
function DeleteDialog({ all, busy, failed, onConfirm, onCancel }: { all: boolean; busy: boolean; failed: boolean; onConfirm: () => void; onCancel: () => void }) {
  useDialogEscape(onCancel)
  return (
    <DialogOverlay testId="logs-delete-dialog">
      <DialogPanel labelledBy="logs-delete-title">
        <DialogHeader title={all ? 'Delete all conversations' : 'Delete conversation'} titleId="logs-delete-title" onClose={onCancel} />
        {failed && <DialogBody><span role="alert" className="lg-state">Could not delete</span></DialogBody>}
        <DialogFooter>
          <DialogButton onClick={onCancel} disabled={busy}>Cancel</DialogButton>
          <DialogButton variant="danger-solid" onClick={onConfirm} disabled={busy} testId="logs-delete-confirm">{all ? 'Delete all' : 'Delete'}</DialogButton>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}
