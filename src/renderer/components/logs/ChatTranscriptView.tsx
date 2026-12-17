// src/renderer/components/logs/ChatTranscriptView.tsx
//
// PRESENTATIONAL full-width transcript. This component owns the scroll DOM and
// rendering; it holds NO `useWindowedTurns` hook of its own: the windowing outputs are
// passed in as props. That lets a caller (the container ChatTranscript, the open
// conversation, a tab's Logs pane) instantiate ONE `useWindowedTurns` instance and share
// it across the outline and the transcript without double-mounting the hook (a second
// tail read, a second `onNewMessages` subscription and a divergent window).
//
// Two views read the same rows (LOGS40):
//   - Chat: your prompts raised, the replies as plain Markdown under the harness's name,
//     and everything between two messages (tool calls, background results, commands...)
//     folded into one line that opens to the calls (chat-blocks.ts);
//   - Plain: one line a row, drawn as text nodes (never Markdown), no clamp and no fold
//     (shared/logs-plain.ts). The lines are the ones "Copy text" will read.
// Both share the walk, so they have the same boundaries (a day, a resume, a rotation, a
// compaction, each with its time), and a switch between them keeps the line at the top.
//
// Responsibilities:
//   - bottom-anchored initial render (opens at the tail),
//   - an Older row at the top and a Newer row at the bottom, each a button that loads its
//     page and also loads when the reader scrolls to that edge (grey bars while it is on
//     its way; "Could not load" and Retry in the same place when it failed),
//   - scroll-position detection that toggles live-follow (at the bottom of the END of the
//     conversation = follow),
//   - scroll-position PRESERVATION when an older page prepends, and when the oldest page
//     goes as a newer one comes (no viewport jump),
//   - live auto-stick to the bottom while following.
//
// A row of an unknown kind (one an older build stored) draws nothing: the page query leaves
// it out, and this does not draw one that reaches it.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import MarkdownMessage from './MarkdownMessage'
import ToolCallRow from './ToolCallRow'
import { harnessName, ProviderMark } from '../sidebar/Badges'
import { useOnChangeLayout } from '../../stores/paneOcclusionStore'
import { DEFAULT_PROVIDER_ID, type ProviderId } from '../../../shared/providers/ids'
import type { Logs2Message } from '../../hooks/useWindowedTurns'
import Skeleton from './Skeleton'
import LogState from './LogState'
import { buildChatBlocks, type BoundaryItem, type ChatBlock, type CompactionBlock, type FoldBlock, type FoldItem, type MessageBlock } from './chat-blocks'
import { buildPlainLines, clockTime, isToolKind, QUIET_WORDS, type PlainLine } from '../../../shared/logs-plain'

/** Within this many px of the bottom counts as "at the bottom" (follow on, the Newer page loads). */
const BOTTOM_THRESHOLD = 64
/** Within this many px of the top the Older page loads. */
const TOP_THRESHOLD = 96
/** A reply is clamped to this many lines until More is pressed. */
const REPLY_LINES = 6
/** A prompt is shown whole up to this many lines. */
const PROMPT_LINES = 80
const MORE_WORDS = { more: 'More', less: 'Less' }

export type LogsView = 'chat' | 'plain'

/** The windowing outputs the view needs (a subset of WindowedTurns). */
export interface ChatTranscriptViewProps {
  messages: Logs2Message[]
  follow: boolean
  setFollow: (v: boolean) => void
  loading: boolean
  loadingOlder: boolean
  error: Error | null
  loadOlder: () => Promise<void>
  /** Read the first page again after it failed; with none, the failure is only said. */
  retry?: () => void
  prependToken: number
  /** Chat or Plain; Chat when none is given. */
  view?: LogsView
  /** The window holds the first message of the conversation: no Older row. */
  atStart?: boolean
  /** The window holds the last message of the conversation (default): no Newer row. */
  atEnd?: boolean
  /** The next page toward the end, with the window away from it; with none, no Newer row. */
  loadNewer?: () => Promise<void>
  loadingNewer?: boolean
  /** A later page that could not be read: said in its own place with Retry. */
  pageError?: 'older' | 'newer' | null
  /** Bumped by the hook when the oldest page went as a newer one came: the line at the top stays. */
  trimToken?: number
  /**
   * A search-hit / outline jump target surfaced by useWindowedTurns. When its `nonce`
   * changes the view scrolls that message into view (centered) and briefly flashes it.
   * Optional/absent for the in-session transcript, which never jumps (it lives at the tail).
   */
  jumpTarget?: { runId: number; idx: number; nonce: number } | null
  /** The match the reader picked in the search: its line keeps a still mark, and a quiet line opens to its text. */
  picked?: { runId: number; idx: number } | null
  /** Told, as the reader scrolls, the time of the first and the last message on screen (the outline's band); null when none is. */
  onViewport?: (view: { startTs: number; endTs: number } | null) => void
  className?: string
}

const CHEVRON = (
  <svg className="lg-ic" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 2l3 3-3 3" /></svg>
)
const UP = (
  <svg className="lg-ic" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 6.5l3-3 3 3" /></svg>
)
const DOWN = (
  <svg className="lg-ic" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 3.5l3 3 3-3" /></svg>
)
const PERSON = (
  <svg className="lg-ic" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="8" cy="5.4" r="2.7" /><path d="M2.8 13.6c.5-2.8 2.6-4.3 5.2-4.3s4.7 1.5 5.2 4.3z" /></svg>
)

/** A run's provider, with the registry's default for a row an older build stored without one. */
const providerOf = (provider: string | undefined): ProviderId => (provider ?? DEFAULT_PROVIDER_ID) as ProviderId
const harnessWord = (provider: string | undefined): string => harnessName(providerOf(provider))

/** A line between messages: a day, a resume, a rotation. Its time is in its words. */
function BoundaryLine({ b }: { b: BoundaryItem }) {
  if (b.type === 'day') {
    return <div role="separator" className="lg-div" data-kind="day" data-ts={b.ts}>{b.label}</div>
  }
  return (
    <div role="separator" className="lg-div" data-kind={b.boundary} data-divider={b.row.kind} data-ts={b.ts}>
      {`${b.label} ${b.time}`}
    </div>
  )
}

/**
 * A line the reader did not type: its kind and its time, and its text when it is pressed (as a tool call
 * opens to its arguments). A line that is the match the reader picked is open: the words the search found
 * are in it. The reader's own press wins over that.
 */
function QuietLine({ kind, ts, content, picked }: { kind: string; ts: number; content: string; picked: boolean }) {
  const [pressed, setPressed] = useState<boolean | null>(null)
  const open = pressed ?? picked
  const has = content.trim() !== ''
  return (
    <div data-quiet={kind} className="lg-quiet">
      <button type="button" className="lg-qline" aria-expanded={has ? open : undefined} disabled={!has} onClick={() => setPressed(!open)}>
        <span>{QUIET_WORDS[kind]}</span>
        <time>{clockTime(ts)}</time>
      </button>
      {has && open && <pre className="lg-qtext" data-testid="quiet-text">{content}</pre>}
    </div>
  )
}

interface Marks {
  /** The key of the match the reader picked. */
  picked: string | null
  /** The key the jump flash is on. */
  flash: string | null
}

/** The attributes every addressable line carries: where it is, when it was, whether it was picked. */
function lineProps(key: string, ts: number, seq: number, marks: Marks) {
  return {
    'data-msgkey': key,
    'data-ts': ts,
    'data-seq': seq,
    'data-picked': marks.picked === key ? ('true' as const) : undefined,
  }
}

function ChatMessage({ b, marks }: { b: MessageBlock; marks: Marks }) {
  const m = b.row
  const you = b.type === 'prompt'
  return (
    <div
      className={`lg-msg${marks.flash === b.key ? ' cct-jump-flash' : ''}`}
      data-role={m.role}
      data-who={you ? 'you' : 'reply'}
      {...lineProps(b.key, m.ts, b.seq, marks)}
    >
      {you ? (
        <span className="lg-you" aria-hidden="true">{PERSON}</span>
      ) : (
        <ProviderMark providerId={providerOf(m.provider)} size={18} mono />
      )}
      <div className="lg-who">{you ? 'You' : harnessWord(m.provider)}<time className="lg-tm">{clockTime(m.ts)}</time></div>
      <div className="lg-text">
        <MarkdownMessage content={m.content} clampLines={you ? PROMPT_LINES : REPLY_LINES} words={MORE_WORDS} buttonClassName="lg-more" />
      </div>
    </div>
  )
}

function ChatCompaction({ b, marks }: { b: CompactionBlock; marks: Marks }) {
  return (
    <div className={marks.flash === b.key ? 'cct-jump-flash' : undefined} {...lineProps(b.key, b.row.ts, b.seq, marks)}>
      <QuietLine kind="compaction" ts={b.row.ts} content={b.row.content} picked={marks.picked === b.key} />
    </div>
  )
}

function FoldRowView({ item, marks }: { item: Extract<FoldItem, { type: 'row' }>; marks: Marks }) {
  const m = item.row
  return (
    <div className={marks.flash === item.key ? 'cct-jump-flash' : undefined} {...lineProps(item.key, m.ts, item.seq, marks)}>
      {isToolKind(m.kind) ? (
        <ToolCallRow toolName={m.toolName ?? 'tool'} toolMeta={m.toolMeta} kind={m.kind === 'sidechain' ? 'sidechain' : 'tool_call'} />
      ) : (
        <QuietLine kind={m.kind} ts={m.ts} content={m.content} picked={marks.picked === item.key} />
      )}
    </div>
  )
}

/** Everything between two messages, one line: its count, the tools by how often they ran. It opens to the calls. */
function Fold({ f, marks, holds }: { f: FoldBlock; marks: Marks; holds: ReadonlySet<string> }) {
  const [pressed, setPressed] = useState<boolean | null>(null)
  // The fold that holds the match picked, or the line jumped to, is open: the reader asked to see it.
  const holdsAsked = f.items.some((i) => i.type === 'row' && holds.has(i.key))
  const open = pressed ?? holdsAsked
  const first = f.items.find((i): i is Extract<FoldItem, { type: 'row' }> => i.type === 'row')
  return (
    <div data-fold={f.key} data-seq={f.seq} data-ts={first?.row.ts}>
      <button type="button" className="lg-run" aria-expanded={open} onClick={() => setPressed(!open)}>
        {CHEVRON}
        <span className="k">{f.label}</span>
        {f.detail && <span className="v">{f.detail}</span>}
      </button>
      {open && (
        <div className="lg-calls">
          {f.items.map((i) => {
            if (i.type === 'row') return <FoldRowView key={i.key} item={i} marks={marks} />
            if (i.type === 'compaction') return <ChatCompaction key={i.key} b={i} marks={marks} />
            return <BoundaryLine key={i.key} b={i} />
          })}
        </div>
      )}
    </div>
  )
}

function ChatBlocks({ blocks, marks, holds }: { blocks: ChatBlock[]; marks: Marks; holds: ReadonlySet<string> }) {
  return (
    <div className="lg-col lg-chat" data-ux-id="logs-chat">
      {blocks.map((b) => {
        switch (b.type) {
          case 'day':
          case 'divider':
            return <BoundaryLine key={b.key} b={b} />
          case 'compaction':
            return <ChatCompaction key={b.key} b={b} marks={marks} />
          case 'fold':
            return <Fold key={b.key} f={b} marks={marks} holds={holds} />
          default:
            return <ChatMessage key={b.key} b={b} marks={marks} />
        }
      })}
    </div>
  )
}

/** One line of Plain, as text nodes: time, who, the words. Nothing is read as Markdown. */
function PlainRow({ l, marks }: { l: PlainLine; marks: Marks }) {
  if (l.type === 'boundary') {
    const own = l.seq !== undefined
    return (
      <div
        role="separator"
        className={`lg-pd${marks.flash === l.key ? ' cct-jump-flash' : ''}`}
        data-kind={l.boundary}
        data-ts={l.ts}
        {...(own ? lineProps(l.key, l.ts, l.seq as number, marks) : {})}
      >
        {l.text}
      </div>
    )
  }
  const kind = l.type === 'prompt' ? 'you' : l.type === 'reply' ? providerOf(l.provider) : l.type
  return (
    <div className={`lg-pr${marks.flash === l.key ? ' cct-jump-flash' : ''}`} data-k={kind} {...lineProps(l.key, l.ts, l.seq as number, marks)}>
      <time className="lg-tm">{l.time}</time>
      <span className="w">{l.who}</span>
      {l.type === 'tool' || l.type === 'quiet' ? (
        <span className="x"><span className="n">{l.label}</span>{l.text}</span>
      ) : (
        <span className="x">{l.text}</span>
      )}
    </div>
  )
}

/** The first line on screen (a leaf that carries its place), and how far it is below the top of the scroller. */
interface TopLine { seq: number; key: string | null; offset: number }

function topLineOf(el: HTMLElement): TopLine | null {
  const box = el.getBoundingClientRect()
  for (const n of Array.from(el.querySelectorAll<HTMLElement>('[data-seq]'))) {
    if (n.querySelector('[data-seq]')) continue // a fold that is open: its own lines are read instead
    const r = n.getBoundingClientRect()
    if (r.bottom <= box.top) continue
    return { seq: Number(n.dataset.seq), key: n.dataset.msgkey ?? n.dataset.fold ?? null, offset: r.top - box.top }
  }
  return null
}

/** Put the scroller so the line that was at the top is at the top again (or, when it is inside a fold, the fold that holds it). */
function keepTopLine(el: HTMLElement, at: TopLine, byKey: boolean): void {
  let found: HTMLElement | null = null
  let atKey = false
  const nodes = Array.from(el.querySelectorAll<HTMLElement>('[data-seq]')).filter((n) => !n.querySelector('[data-seq]'))
  if (byKey && at.key) {
    found = nodes.find((n) => (n.dataset.msgkey ?? n.dataset.fold) === at.key) ?? null
    atKey = found !== null
  }
  if (!found) {
    // The last line at or before the one that was at the top: it is the line itself, or the fold that holds it.
    for (const n of nodes) {
      if (Number(n.dataset.seq) <= at.seq) found = n
      else break
    }
    found ??= nodes[0] ?? null
    atKey = found !== null && Number(found.dataset.seq) === at.seq
  }
  if (!found) return
  const want = atKey ? at.offset : 0
  el.scrollTop += found.getBoundingClientRect().top - el.getBoundingClientRect().top - want
}

export function ChatTranscriptView({
  messages,
  follow,
  setFollow,
  loading,
  loadingOlder,
  error,
  loadOlder,
  retry,
  prependToken,
  view = 'chat',
  atStart = false,
  atEnd = true,
  loadNewer,
  loadingNewer = false,
  pageError = null,
  trimToken = 0,
  jumpTarget,
  picked,
  onViewport,
  className,
}: ChatTranscriptViewProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null)
  // Snapshot of scrollHeight taken just before an older page prepends, used to
  // restore the viewport position after the prepended content lays out.
  const prependAnchor = useRef<{ token: number; prevHeight: number } | null>(null)
  // Live mirror of prependToken so async callbacks see the current value (the
  // onScroll closure captures a stale prependToken).
  const prependTokenRef = useRef(prependToken)
  prependTokenRef.current = prependToken
  // Synchronous in-flight guards. The `loadingOlder` prop lags React state, so two
  // scroll events near the top can both pass its check before it flips; the 2nd
  // (re-entrant) loadOlder returns an already-resolved promise whose .finally
  // nulls prependAnchor before the 1st real fetch lands → the scroll-position
  // preservation effect skips its correction → viewport jumps. These refs gate the
  // coalesced 2nd event out entirely.
  const inFlightOlderRef = useRef(false)
  const inFlightNewerRef = useRef(false)
  // The line that was at the top when a newer page was asked for: kept in place when the oldest page goes.
  const trimAnchor = useRef<TopLine | null>(null)
  // True until the first bottom-anchor has been applied for the current window.
  const didInitialAnchor = useRef(false)

  // ---- The line at the top when the view is switched ------------------------
  // Read in the render that draws the other view: the DOM is still the one that was on screen.
  const drawnView = useRef(view)
  const switchAnchor = useRef<TopLine | null>(null)
  if (drawnView.current !== view) {
    drawnView.current = view
    const el = scrollerRef.current
    switchAnchor.current = el ? topLineOf(el) : null
  }
  useOnChangeLayout(() => {
    const el = scrollerRef.current
    const at = switchAnchor.current
    switchAnchor.current = null
    if (el && at) keepTopLine(el, at, false)
  }, [view])

  // The oldest page went as a newer one came: the line the reader was on stays where it was.
  useOnChangeLayout(() => {
    const el = scrollerRef.current
    const at = trimAnchor.current
    trimAnchor.current = null
    if (el && at) keepTopLine(el, at, true)
  }, [trimToken])

  // ---- Jump-to-result (search hit / outline click) -------------------------
  // The flash currently shown ({ message key, jump nonce }) or null. Cleared on
  // a timer so the highlight fades and the UI never stays stuck on an old hit.
  const [highlight, setHighlight] = useState<{ key: string; nonce: number } | null>(null)
  // Nonce of a jump whose scroll-into-view this view still owes. Set when a new
  // jumpTarget arrives, consumed by the scroll-to-target effect. While it is
  // set, the bottom-anchor effect yields so it can't yank the view to the tail
  // over the jump.
  const pendingJumpRef = useRef<number | null>(null)
  const jumpNonce = jumpTarget?.nonce ?? null

  // Mark a brand-new jump pending. Declared BEFORE the bottom-anchor effect so
  // pendingJumpRef is set first within the commit and the anchor effect yields.
  // Once per jump: a page shown again after a hide sets every effect up again, and
  // a jump already made is not owed again (the reader would be pulled back to the row).
  useOnChangeLayout(() => {
    if (jumpNonce !== null) pendingJumpRef.current = jumpNonce
  }, [jumpNonce])

  // Reset the initial-anchor latch when the window reloads (loading flips true).
  // The container reloads the hook on scope change, which sets loading=true; we
  // re-anchor to the bottom on the next non-loading commit.
  useLayoutEffect(() => {
    if (loading) didInitialAnchor.current = false
  }, [loading])

  // Bottom-anchor on initial load; auto-stick to the bottom while following.
  useLayoutEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    if (loading) return
    if (pendingJumpRef.current !== null) {
      // A jump is pending: the scroll-to-target effect below owns the scroll for
      // this window. Mark the initial anchor satisfied so we don't slam to the
      // tail once the centered jump window settles.
      didInitialAnchor.current = true
      return
    }
    if (!didInitialAnchor.current && messages.length > 0) {
      // Initial render: jump (no animation) to the bottom.
      el.scrollTop = el.scrollHeight
      didInitialAnchor.current = true
      return
    }
    if (follow) {
      // New tail content while following: keep pinned to the bottom (smooth).
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    }
    // `messages` drives this: any window change re-evaluates the anchor.
  }, [messages, loading, follow])

  // Jump-to-result: once the centered window has settled, scroll the target
  // message into view and flash it. Declared AFTER the bottom-anchor effect so
  // it wins the scroll position for a jump.
  useLayoutEffect(() => {
    if (loading) return
    const nonce = pendingJumpRef.current
    if (nonce === null) return
    // Consume the latch BEFORE any other guard: even if jumpTarget was wiped by a
    // scope re-init (leaving a stale pending), we must release the bottom-anchor
    // yield so the new window isn't wedged. jumpTo loads a window that BEGINS at
    // the target, so when jumpTarget is present its row should be mounted.
    pendingJumpRef.current = null
    if (!jumpTarget) return
    const el = scrollerRef.current
    if (!el) return
    const key = `${jumpTarget.runId}:${jumpTarget.idx}`
    const node = el.querySelector<HTMLElement>(`[data-msgkey="${key}"]`)
    if (!node) return
    node.scrollIntoView({ block: 'center' })
    setHighlight({ key, nonce })
  }, [jumpNonce, messages, loading]) // eslint-disable-line react-hooks/exhaustive-deps

  // Fade the jump flash after it has played so the highlight doesn't linger.
  useEffect(() => {
    if (!highlight) return
    const t = setTimeout(() => setHighlight(null), 1800)
    return () => clearTimeout(t)
  }, [highlight?.nonce]) // eslint-disable-line react-hooks/exhaustive-deps

  // Preserve scroll position when an OLDER page prepends: before paint, add the
  // height the new content introduced so the user's viewport doesn't jump.
  useLayoutEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    const anchor = prependAnchor.current
    if (anchor && anchor.token === prependToken) {
      const delta = el.scrollHeight - anchor.prevHeight
      if (delta > 0) el.scrollTop += delta
      prependAnchor.current = null
    }
  }, [prependToken, messages])

  // The part on screen, told to the outline: read from where the messages stand, at most once a frame.
  const frame = useRef(0)
  const lastView = useRef('')
  const reportView = () => {
    frame.current = 0
    const el = scrollerRef.current
    if (!el || !onViewport) return
    const box = el.getBoundingClientRect()
    let start: number | null = null
    let end: number | null = null
    for (const n of Array.from(el.querySelectorAll<HTMLElement>('[data-ts]'))) {
      const r = n.getBoundingClientRect()
      if (r.bottom <= box.top || r.top >= box.bottom) continue
      const ts = Number(n.dataset.ts)
      if (start === null || ts < start) start = ts
      if (end === null || ts > end) end = ts
    }
    const key = start === null || end === null ? '' : `${start}:${end}`
    if (key === lastView.current) return
    lastView.current = key
    onViewport(start === null || end === null ? null : { startTs: start, endTs: end })
  }
  const askView = () => {
    if (!onViewport || frame.current) return
    frame.current = requestAnimationFrame(reportView)
  }
  // After the messages change (a first page, an older page, a live row) the part on screen is told again.
  useLayoutEffect(() => {
    askView()
    return () => { if (frame.current) { cancelAnimationFrame(frame.current); frame.current = 0 } }
  }, [messages, loading]) // eslint-disable-line react-hooks/exhaustive-deps

  // The Older page: asked once while one is on its way (a press and a scroll to the top are one ask).
  const askOlder = () => {
    const el = scrollerRef.current
    if (!el || loadingOlder || inFlightOlderRef.current) return
    inFlightOlderRef.current = true
    // Snapshot the height so the prepend layout-effect can preserve position.
    const expectedToken = prependTokenRef.current + 1
    prependAnchor.current = { token: expectedToken, prevHeight: el.scrollHeight }
    // When loadOlder resolves WITHOUT prepending (an empty page = start reached, or a page
    // that failed: prependToken NOT bumped), clear our pending snapshot so a stale height
    // can't be applied on a much-later successful prepend.
    void loadOlder()
      .catch(() => { /* the hook says which page failed (pageError); the Older row shows it */ })
      .finally(() => {
        inFlightOlderRef.current = false
        const pending = prependAnchor.current
        if (pending && pending.token === expectedToken && prependTokenRef.current < expectedToken) {
          prependAnchor.current = null
        }
      })
  }
  // The Newer page, with the window away from the end of the conversation.
  const askNewer = () => {
    const el = scrollerRef.current
    if (!el || !loadNewer || loadingNewer || inFlightNewerRef.current) return
    inFlightNewerRef.current = true
    // When the oldest page goes as the newer one comes, the line at the top is kept.
    trimAnchor.current = topLineOf(el)
    // (The anchor is used, and cleared, when the window is drawn with its trimToken bumped.)
    void loadNewer()
      .catch(() => { trimAnchor.current = null /* said in the Newer row */ })
      .finally(() => { inFlightNewerRef.current = false })
  }

  // Scroll handler: toggle follow + load the page at the edge the reader reached.
  const onScroll = () => {
    const el = scrollerRef.current
    if (!el) return
    askView()
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    const atBottom = distanceFromBottom <= BOTTOM_THRESHOLD
    // Only the end of the conversation is followed: the bottom of a window that stops short of it is not.
    const want = atBottom && atEnd
    if (want !== follow) setFollow(want)
    if (!atStart && el.scrollTop <= TOP_THRESHOLD) askOlder()
    if (!atEnd && atBottom) askNewer()
  }

  // What the rows read as, for the view that is drawn.
  const blocks = useMemo(() => (view === 'chat' ? buildChatBlocks(messages) : []), [view, messages])
  const pickedKey = picked ? `${picked.runId}:${picked.idx}` : null
  const lines = useMemo(
    () => (view === 'plain' ? buildPlainLines(messages, { harnessName: harnessWord, picked }) : []),
    [view, messages, picked],
  )
  const marks: Marks = { picked: pickedKey, flash: highlight?.key ?? null }
  // The rows a fold must be open for: the match picked, and the line jumped to.
  const holds = useMemo(() => {
    const s = new Set<string>()
    if (pickedKey) s.add(pickedKey)
    if (jumpTarget) s.add(`${jumpTarget.runId}:${jumpTarget.idx}`)
    return s
  }, [pickedKey, jumpTarget])

  const showOlder = !atStart && messages.length > 0
  return (
    <div
      ref={scrollerRef}
      onScroll={onScroll}
      role="log"
      aria-label="Messages"
      aria-live="off"
      tabIndex={0}
      data-testid="chat-transcript"
      data-ux-id="logs-messages"
      data-mview={view}
      className={`relative h-full overflow-y-auto overflow-x-hidden ${className ?? ''}`}
    >
      {/* Older: a button; grey bars stand in the place of a page on its way; "Could not load" and Retry when it failed. */}
      <div data-sentinel="top" className="lg-edge">
        {loadingOlder ? (
          <Skeleton />
        ) : pageError === 'older' ? (
          <LogState words="Could not load" action="Retry" onAction={askOlder} />
        ) : (
          showOlder && (
            <button type="button" className="lg-page" data-ux-id="logs-older" onClick={askOlder}>{UP}Older</button>
          )
        )}
      </div>

      {loading && messages.length === 0 && <Skeleton className="px-2" />}
      {error && !loading && messages.length === 0 && (
        <LogState words="Could not load" action="Retry" onAction={retry} />
      )}

      {view === 'plain' ? (
        <div className="lg-col lg-plain" data-ux-id="logs-plain">
          {lines.map((l) => <PlainRow key={l.key} l={l} marks={marks} />)}
        </div>
      ) : (
        <ChatBlocks blocks={blocks} marks={marks} holds={holds} />
      )}

      <div data-sentinel="bottom" className="lg-edge">
        {loadingNewer ? (
          <Skeleton />
        ) : pageError === 'newer' ? (
          <LogState words="Could not load" action="Retry" onAction={askNewer} />
        ) : (
          !atEnd && loadNewer && messages.length > 0 && (
            <button type="button" className="lg-page" data-ux-id="logs-newer" onClick={askNewer}>{DOWN}Newer</button>
          )
        )}
      </div>
    </div>
  )
}

export default ChatTranscriptView
