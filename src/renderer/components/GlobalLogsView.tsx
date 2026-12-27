// The Logs page (LOGS40): a list of conversations on the left, grouped the way the
// reader chooses (Recent, Projects, Machines, Accounts, Dates), one conversation open
// on the right with an outline beside it, and one search over all of it. A conversation
// is the unit: it is what the worker keeps (conversations, in main/logging/
// conversations.ts), not a config's slot. The page opens on Recent with the latest
// finished conversation open, never on an empty pane.
//
// The page reads what it shows and nothing else: the groups' names and counts, the
// rows of each open group, one conversation's messages (through the windowed hook),
// its outline once its first page is in. Every state is a few words or the waiting line.
//
// Effects: each READS and sets what it read when the answer lands, never in the
// effect's own body (the page host sets every effect up again at a show; a reading
// effect asks afresh, which is right; a resetting one would put things back).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import PageFrame from './PageFrame'
import { ConversationList, focusListItem, type ListState } from './logs/ConversationList'
import OpenConversation, { type JumpRequest } from './logs/OpenConversation'
import LogState from './logs/LogState'
import { WaitColumn, WaitEdge } from './ui/Waiting'
import { CLOCK_TICK_MS, countOf, LIST_REFRESH_MS, SEARCH_LIMIT } from './logs/list-words'
import { useLoggingNow, useOnLoggingBack } from '../lib/logging-service'
import { exportNames, runExport, useFlash } from './logs/useConversationActions'
import { FlashWord } from './logs/FlashWord'
import { DotsButton, ItemMenu, menuRule, type MenuEntry } from './ui/ItemMenu'
import { DeleteDialog, refusalOf, type DeleteRefusal } from './logs/DeleteDialog'
import { useSettingsStore } from '../stores/settingsStore'
import { useAccountProfilesStore } from '../stores/accountProfilesStore'
import { resolveAccountNameByEmail } from '../../shared/account-chip-color'
import { acquireLogsFollow } from '../lib/logs-follow'
import { usePageKeep, useSurfaceOnScreen } from '../stores/paneOcclusionStore'
import type { ConversationBy, ConversationGroups, ConversationRow, PlacedHit } from '../../shared/logs-conversations'

const logsIcon = (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
    <path d="M2 3h12M2 6h10M2 9h12M2 12h8" />
  </svg>
)

/** The wait after the last key before the search is read. */
const SEARCH_WAIT_MS = 300
const NO_HITS: PlacedHit[] = []

/** Menu 44: the page's More. Export all is off while one is running (it can take minutes), with its reason. Logging settings opens Settings at the Logs group. */
export function logsMenu(act: { exportAll: () => void; loggingSettings: () => void; deleteAll: () => void; exporting?: boolean }): MenuEntry[] {
  return [
    { id: 'export-all', label: 'Export all', run: act.exportAll, why: act.exporting ? 'Exporting' : null },
    { id: 'logging-settings', label: 'Transcripts settings', run: act.loggingSettings },
    menuRule('rule'),
    { id: 'delete-all', label: 'Delete all', run: act.deleteAll, red: true },
  ]
}

/** What the page knows of a conversation it has been shown: its title, and whether it is live now. */
type Known = Record<number, { title: string; live: boolean }>

/** The conversations added to what is known (a row of a group, a match, the session's own); the same object when nothing changed (no render for a read that found nothing new). */
function withKnown(cur: Known, items: ReadonlyArray<{ conversationId: number; title: string; live: boolean }>): Known {
  let next: Known | null = null
  for (const r of items) {
    const had = cur[r.conversationId]
    if (had && had.title === r.title && had.live === r.live) continue
    next ??= { ...cur }
    next[r.conversationId] = { title: r.title, live: r.live }
  }
  return next ?? cur
}

interface Props {
  initialSessionId?: string | null
  onInitialSessionConsumed?: () => void
  /** Resume has opened a tab: go on to the sessions. */
  onNavigateToSessions?: () => void
  /** Open in Tokenomics has chosen a session: go on to Tokenomics. */
  onOpenTokenomics?: () => void
}

export default function GlobalLogsView({ initialSessionId, onInitialSessionConsumed, onNavigateToSessions, onOpenTokenomics }: Props = {}) {
  const loggingEnabled = useSettingsStore((s) => s.settings.loggingEnabled)
  const accountAliases = useSettingsStore((s) => s.settings.accountAliases)
  const updateSettings = useSettingsStore((s) => s.updateSettings)
  const profiles = useAccountProfilesStore((s) => s.profiles)

  const [by, setBy] = useState<ConversationBy>('recent')
  const [read, setRead] = useState<{ by: ConversationBy; res: ConversationGroups | 'failed' } | null>(null)
  // Moves when the list is to be read again: a push, the end of the build, a delete, a Retry.
  const [version, setVersion] = useState(0)
  // Moves when the OPEN conversation did: a push that names it, the end of the one-time build. Its head and outline read then, not for every other conversation that moved.
  const [changed, setChanged] = useState(0)
  const [openId, setOpenId] = useState<number | null>(null)
  const openIdRef = useRef<number | null>(null)
  openIdRef.current = openId
  const [known, setKnown] = useState<Known>({})
  const [jump, setJump] = useState<JumpRequest | null>(null)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<{ q: string; hits: PlacedHit[] | 'failed' } | null>(null)
  const [searchAgain, setSearchAgain] = useState(0)
  const [moreAt, setMoreAt] = useState<HTMLElement | null>(null)
  const [ask, setAsk] = useState<'one' | 'all' | null>(null)
  const [busy, setBusy] = useState(false)
  const [askFailed, setAskFailed] = useState<DeleteRefusal | null>(null)
  const [linkTaken, setLinkTaken] = useState<string | null>(null)
  // What the page's own Export all did, in a word (the open conversation says its own).
  const [flash, say, dismissFlash] = useFlash()
  const [exporting, setExporting] = useState(false)
  // An Export all can take minutes, and a page another page replaces is closed: its count would be answered to nothing.
  // While it runs the page holds unfinished work, so opening another page keeps this one, as it keeps a form half filled.
  usePageKeep(exporting)
  // The page's clock moves once a minute while it is on screen (the age of a live row, Today and Yesterday).
  const [, setTick] = useState(0)
  const seq = useRef(0)
  const instantSearch = useRef(false)
  const retryNext = useRef(false)
  const lastTotal = useRef(0)
  /** The total above is a count read from a list (not the 0 it starts with, nor one a build has not given). */
  const totalRead = useRef(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLElement>(null)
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
    // A Retry asks the worker to build again too (one that stopped on an error); a plain read never does.
    const retry = retryNext.current
    retryNext.current = false
    window.electronAPI.logs2.conversationGroups({ by, ...(retry ? { retry: true } : {}) }).then(
      (res) => {
        if (!live) return
        const ok = !!res && Array.isArray(res.groups)
        setRead({ by, res: ok ? { building: !!res.building, ...(res.failed ? { failed: true } : {}), ...(res.building && typeof res.done === 'number' && typeof res.total === 'number' ? { done: res.done, total: res.total } : {}), groups: res.groups } : { building: false, groups: [] } })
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
    let openMoved = false
    const off = window.electronAPI.logs2.onNewMessages((e) => {
      if (e.built) { setVersion((v) => v + 1); setChanged((c) => c + 1); return }
      // How far the one-time build is: the count moves at once; the list is read again at the refresh, as for any push.
      if (e.building) {
        const { done, total } = e.building
        setRead((r) => (r && r.res !== 'failed' && r.res.building ? { ...r, res: { ...r.res, done, total } } : r))
      }
      if (typeof e.conversationId === 'number' && e.conversationId === openIdRef.current) openMoved = true
      // Rows joined this conversation into an older one: the one that was open is gone, and the page goes on in the one that took it.
      if (typeof e.mergedFrom === 'number' && typeof e.conversationId === 'number') {
        const from = e.mergedFrom
        const into = e.conversationId
        setOpenId((cur) => (cur === from ? into : cur))
        // The page keys the open conversation by its id, so the one that took it is mounted afresh, and a match the reader
        // picked earlier is still the page's jump. The mount before it took that jump: it is not taken again (it would
        // read the window around the old match and take the reader back to a line they may have left). A match picked
        // after this is a new request, and is taken.
        setJump((j) => (j && !j.taken ? { ...j, taken: true } : j))
      }
      if (timer) return
      timer = setTimeout(() => {
        timer = null
        setVersion((v) => v + 1)
        if (openMoved) { openMoved = false; setChanged((c) => c + 1) }
      }, LIST_REFRESH_MS)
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
      let ref: { conversationId: number; title: string; live: boolean } | null = null
      try {
        const res = await window.electronAPI.logs2.conversationForSession({ sessionId: initialSessionId })
        ref = res && typeof res.conversationId === 'number' ? res : null
      } catch { /* the page stays on the latest */ }
      if (!live) return
      if (ref !== null) {
        const named = ref
        setKnown((k) => withKnown(k, [named]))
        setOpenId(named.conversationId)
        setJump(null)
      }
      setLinkTaken(initialSessionId)
      onInitialSessionConsumed?.()
    })()
    return () => { live = false }
  }, [initialSessionId, linkTaken]) // eslint-disable-line react-hooks/exhaustive-deps

  const list: ListState = useMemo(() => {
    if (read === null || read.by !== by) return { kind: 'loading' }
    if (read.res === 'failed') return { kind: 'failed' }
    // The one-time build stopped on an error: the list says so, with a Retry that builds again.
    if (read.res.building && read.res.failed) return { kind: 'failed', build: true }
    return { kind: 'ready', by: read.by, building: read.res.building, groups: read.res.groups, ...(read.res.building && typeof read.res.done === 'number' && typeof read.res.total === 'number' ? { done: read.res.done, total: read.res.total } : {}) }
  }, [read, by])
  const groups = list.kind === 'ready' && !list.building ? list.groups : null
  // WAIT42 PR 4: Transcripts silent or restarting is said in the list's own place, and the page reads again when it listens.
  const logging = useLoggingNow()
  useOnLoggingBack(() => { setVersion((v) => v + 1); setChanged((c) => c + 1) })

  // Nothing open and a list to open from: the latest finished conversation (Recent's
  // first day; the first group of any other grouping), else the live one.
  useEffect(() => {
    if (openId !== null || linkPending || !groups || groups.length === 0) return
    const g = (by === 'recent' ? groups.find((x) => x.key !== 'live') : undefined) ?? groups[0]
    let live = true
    window.electronAPI.logs2.conversations({ by, key: g.key, limit: 1 }).then(
      (rows) => {
        if (!live || !Array.isArray(rows) || !rows[0]) return
        setKnown((k) => withKnown(k, rows))
        setOpenId((cur) => cur ?? rows[0].conversationId)
      },
      () => { /* the list says it could not load; nothing is open */ },
    )
    return () => { live = false }
  }, [openId, linkPending, groups, by])

  // The search: read once the typing stops, tagged with the words it was read for. Not while the
  // one-time build is running (or has stopped on an error): the worker has not placed every row yet,
  // so what it found would be too little and "No matches" would be wrong. The page shows the waiting line
  // for it, and the search is read when the build has ended (the list reads again at its notice).
  const q = query.trim()
  const buildWait = list.kind === 'loading' || (list.kind === 'ready' && list.building) || (list.kind === 'failed' && !!list.build)
  useEffect(() => {
    if (!q || loggingEnabled === false || buildWait) return
    let live = true
    const wait = instantSearch.current ? 0 : SEARCH_WAIT_MS
    instantSearch.current = false
    const t = setTimeout(() => {
      // one more than is shown is asked for, so "100+ matches" is true
      window.electronAPI.logs2.search({ query: q, limit: SEARCH_LIMIT + 1 }).then(
        (rows) => { if (live) setFound({ q, hits: Array.isArray(rows) ? rows : [] }) },
        () => { if (live) setFound({ q, hits: 'failed' }) },
      )
    }, wait)
    return () => { live = false; clearTimeout(t) }
  }, [q, loggingEnabled, searchAgain, buildWait])

  // The clock: the age of a live row and Today and Yesterday are read again once a minute while the page is on screen.
  useEffect(() => {
    if (!onScreen) return
    const t = setInterval(() => setTick((n) => n + 1), CLOCK_TICK_MS)
    return () => clearInterval(t)
  }, [onScreen])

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
  const answered = searching && !buildWait && found && found.q === q ? found : null
  const shownHits = answered && Array.isArray(answered.hits) ? answered.hits.slice(0, SEARCH_LIMIT) : answered ? ('failed' as const) : null
  const moreHits = !!answered && Array.isArray(answered.hits) && answered.hits.length > SEARCH_LIMIT
  // The one match the reader picked: the only one that is current, in the list and in the transcript.
  const picked = jump ? { runId: jump.runId, idx: jump.idx } : null
  // The matches that are in the open conversation: marked on its outline.
  const here = useMemo(
    () => (Array.isArray(shownHits) && openId !== null ? shownHits.filter((h) => h.conversationId === openId) : NO_HITS),
    [shownHits, openId],
  )

  const accountName = useCallback(
    (email: string) => resolveAccountNameByEmail(email, profiles, accountAliases) || null,
    [profiles, accountAliases],
  )

  const onRows = useCallback((rows: ConversationRow[]) => setKnown((k) => withKnown(k, rows)), [])
  const onOpen = useCallback((row: ConversationRow) => {
    setKnown((k) => withKnown(k, [row]))
    setOpenId(row.conversationId)
    setJump(null)
  }, [])
  const onOpenHit = useCallback((h: PlacedHit) => {
    // A match carries its conversation's title and whether it is live: the header is right from the first frame.
    setKnown((k) => withKnown(k, [h]))
    setOpenId(h.conversationId)
    setJump({ runId: h.runId, idx: h.idx, seq: ++seq.current })
  }, [])

  const clearQuery = () => { setQuery(''); setFound(null); setJump(null) }
  const retryList = () => { retryNext.current = true; setRead(null); setVersion((v) => v + 1) }
  const retrySearch = () => { instantSearch.current = true; setFound(null); setSearchAgain((n) => n + 1) }

  const confirmDelete = async () => {
    if (busy || !ask) return
    setBusy(true)
    setAskFailed(null)
    try {
      if (ask === 'all') {
        await window.electronAPI.logs2.clearAll()
        clearQuery()
      } else if (openId !== null) {
        // A refusal (the conversation went live, or it could not be done) is not a deletion: the dialog stays and says why.
        const refused = refusalOf(await window.electronAPI.logs2.deleteConversation({ conversationId: openId }))
        if (refused) { setAskFailed(refused); return }
      }
      setOpenId(null)
      setJump(null)
      setAsk(null)
      // The list goes: the next one is read afresh, and the latest of it opens.
      setRead(null)
      setVersion((v) => v + 1)
    } catch (err) {
      console.error('[GlobalLogsView] delete failed', err)
      setAskFailed('failed')
    } finally {
      setBusy(false)
    }
  }
  const closeAsk = () => { if (!busy) { setAsk(null); setAskFailed(null) } }
  // A rename gives the title main answered, at once; the list reads again for its row.
  const onRenamed = (title: string) => {
    if (openId === null) return
    setKnown((k) => withKnown(k, [{ conversationId: openId, title, live: k[openId]?.live ?? false }]))
    setVersion((v) => v + 1)
  }

  if (loggingEnabled === false) {
    return (
      <PageFrame icon={logsIcon} iconAccent="mauve" title="Transcripts" scrollable={false}>
        <LogState className="lg-off" words="Indexing is off" action="Turn on" onAction={() => void updateSettings({ loggingEnabled: true })} />
      </PageFrame>
    )
  }

  // The count beside the title keeps its last value while the list is read again (a chip, a Retry).
  if (groups) { lastTotal.current = groups.reduce((n, g) => n + g.count, 0); totalRead.current = true }
  const total = lastTotal.current
  // Delete all names the count only while it is known: a list never read (the build is not done, or no log service answered: Logging turned on in a run
  // that started with it off) or one that cannot be read now has no count, and a 0 there would be untrue (the same rule as the Settings group's dialog).
  const totalKnown = totalRead.current && list.kind !== 'failed'
  const open = openId !== null ? known[openId] : undefined
  const now = Date.now()
  const pending = openId === null && logging !== 'not-answering' && logging !== 'restarting' && (list.kind === 'loading' || (list.kind === 'ready' && (list.building || list.groups.length > 0)))

  const head = (
    <div className="lg-acts relative">
      {/* The page's Export all, under way: the line along the lower edge of this row, there at once (the press asked for it). */}
      {exporting && <WaitEdge word="Exporting" showWord={false} appearAfterMs={0} testId="logs-export-wait" />}
      <div className="lg-find" onClick={() => searchRef.current?.focus()}>
        <svg viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden="true" focusable="false"><circle cx="6" cy="6" r="4.2" /><path d="M9.2 9.2L12.5 12.5" /></svg>
        <input
          ref={searchRef}
          type="text"
          role="searchbox"
          value={query}
          placeholder="Search"
          aria-label="Search conversations"
          data-testid="logs-search"
          spellCheck={false}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && query) { e.stopPropagation(); clearQuery() }
            // Down goes to the first match (or row), Up to the last
            else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && focusListItem(listRef.current, e.key === 'ArrowDown' ? 'first' : 'last')) e.preventDefault()
          }}
        />
        {query && (
          <button type="button" className="x" aria-label="Clear search" title="Clear search" onClick={clearQuery}>
            <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true" focusable="false"><path d="M2 2l6 6M8 2l-6 6" /></svg>
          </button>
        )}
      </div>
      <FlashWord flash={flash} onDismiss={dismissFlash} />
      <DotsButton label="More" expanded={moreAt !== null} onOpen={(el) => setMoreAt((x) => (x ? null : el))} testId="logs-more" className="lg-ib" />
      {moreAt && (
        <ItemMenu
          label="Transcripts"
          items={logsMenu({
            exportAll: () => {
              if (exporting) return
              setExporting(true)
              void runExport({ all: true, format: 'markdown', names: exportNames() }, say).finally(() => setExporting(false))
            },
            loggingSettings: () => window.dispatchEvent(new CustomEvent('app:openSettings', { detail: { tab: 'general', section: 'logs' } })),
            deleteAll: () => setAsk('all'),
            exporting,
          })}
          at={moreAt}
          onClose={() => setMoreAt(null)}
          testId="logs-menu"
        />
      )}
    </div>
  )

  return (
    <PageFrame
      icon={logsIcon}
      iconAccent="mauve"
      title="Transcripts"
      context={total > 0 ? <span data-testid="logs-count">{countOf(total, 'conversation')}</span> : undefined}
      actions={head}
      scrollable={false}
    >
      <div className="lg-body">
        <ConversationList
          by={by}
          onBy={setBy}
          list={list}
          logging={logging}
          search={searching && !(list.kind === 'failed' && list.build) ? { hits: shownHits, more: moreHits } : null}
          now={now}
          version={version}
          openId={openId}
          picked={picked}
          listRef={listRef}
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
            changed={changed}
            hits={here}
            jumpRequest={jump}
            accountName={accountName}
            onDelete={() => setAsk('one')}
            onRenamed={onRenamed}
            onNavigateToSessions={onNavigateToSessions}
            onOpenTokenomics={onOpenTokenomics}
          />
        ) : (
          <div className="lg-conv">{pending && <WaitColumn word="Loading" className="lg-rskel" testId="logs-page-wait" />}</div>
        )}
      </div>
      {ask && (
        <DeleteDialog
          all={ask === 'all'}
          name={ask === 'all' ? (totalKnown ? countOf(total, 'conversation') : 'All conversations') : open?.title ?? 'Conversation'}
          busy={busy}
          failed={askFailed}
          onConfirm={() => void confirmDelete()}
          onCancel={closeAsk}
        />
      )}
    </PageFrame>
  )
}
