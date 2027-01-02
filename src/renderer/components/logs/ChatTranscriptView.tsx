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
//     page and also loads when the reader scrolls TOWARD that edge and reaches it (the waiting line
//     while it is on its way; "Could not load" and Retry in the same place when it failed). A
//     scroll event is the reader's only if it moved the scroller toward the edge from where the
//     view last left it: the view moves the scroller itself (a page that lands, the bottom
//     anchor, a jump) and so does the browser (a clamp where rows went), and those events ask for
//     nothing. When what is drawn does not fill the view the view asks by itself, as a FILL: the
//     window then reads only while it holds fewer than three pages, so no ask of the view's own
//     trades one end for the other (useWindowedTurns). A jump that could not be read says so at
//     the top of what the reader sees (sticky), whatever they have scrolled to,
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
import { harnessName, HarnessPill } from '../sidebar/Badges'
import { useOnChangeLayout } from '../../stores/paneOcclusionStore'
import { DEFAULT_PROVIDER_ID, type ProviderId } from '../../../shared/providers/ids'
import type { Logs2Message } from '../../hooks/useWindowedTurns'
import { WaitColumn, WaitEdge } from '../ui/Waiting'
import LogState from './LogState'
import { buildChatBlocks, type BoundaryItem, type ChatBlock, type CompactionBlock, type FoldBlock, type FoldItem, type MessageBlock } from './chat-blocks'
import { buildPlainLines, clockTime, isToolRow, QUIET_WORDS, rowKey, type PlainLine } from '../../../shared/logs-plain'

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
  /** The next older page. `fill`: the view asked by itself, because what is drawn does not fill it; the window reads none once it holds three pages. */
  loadOlder: (opts?: { fill?: boolean }) => Promise<void>
  /** Read the first page again after it failed; with none, the failure is only said. */
  retry?: () => void
  prependToken: number
  /** Chat or Plain; Chat when none is given. */
  view?: LogsView
  /** The window holds the first message of the conversation: no Older row. */
  atStart?: boolean
  /** The window holds the last message of the conversation (default): no Newer row. */
  atEnd?: boolean
  /**
   * The next page toward the end, with the window away from it; with none, no Newer row. It is told whether
   * the reader is still at the bottom when the page lands: one who is follows the end again.
   */
  loadNewer?: (opts?: { stillAtBottom?: () => boolean; fill?: boolean }) => Promise<void>
  loadingNewer?: boolean
  /** A later page that could not be read: said in its own place with Retry (a jump over rows held, at the top). */
  pageError?: 'older' | 'newer' | 'jump' | null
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
        // the list's own mark (the harness in its dark circle); the words beside it say the name
        <HarnessPill harness={providerOf(m.provider)} mark decorative logoTestId={`provider-mark-${providerOf(m.provider)}`} />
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
      {isToolRow(m) ? (
        <ToolCallRow toolName={m.toolName ?? 'tool'} toolMeta={m.toolMeta} kind={m.kind === 'sidechain' ? 'sidechain' : 'tool_call'} />
      ) : (
        <QuietLine kind={m.kind} ts={m.ts} content={m.content} picked={marks.picked === item.key} />
      )}
    </div>
  )
}

/**
 * Everything between two messages, one line: its count, the tools by how often they ran. It opens to the calls.
 * Whether the reader pressed it is kept above (the fold is drawn again, under another key, when older calls join it).
 */
function Fold({ f, marks, holds, pressed, onPress }: { f: FoldBlock; marks: Marks; holds: ReadonlySet<string>; pressed: boolean | undefined; onPress: (f: FoldBlock, open: boolean) => void }) {
  // The fold that holds the match picked, or the line jumped to, is open: the reader asked to see it.
  const holdsAsked = f.items.some((i) => i.type === 'row' && holds.has(i.key))
  const open = pressed ?? holdsAsked
  const rows = f.items.filter((i): i is Extract<FoldItem, { type: 'row' }> => i.type === 'row')
  const first = rows[0]
  const last = rows[rows.length - 1]
  return (
    <div data-fold={f.key} data-fold-last={last ? `last:${last.key}` : undefined} data-seq={f.seq} data-ts={first?.row.ts}>
      <button type="button" className="lg-run" aria-expanded={open} onClick={() => onPress(f, !open)}>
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

function ChatBlocks({ blocks, marks, holds, pressOf, onPress }: {
  blocks: ChatBlock[]
  marks: Marks
  holds: ReadonlySet<string>
  pressOf: (f: FoldBlock) => boolean | undefined
  onPress: (f: FoldBlock, open: boolean) => void
}) {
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
            return <Fold key={b.key} f={b} marks={marks} holds={holds} pressed={pressOf(b)} onPress={onPress} />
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

/** The first line on screen (a leaf that carries its place), how far it is below the top of the scroller, and the names it can be found by again. */
interface TopLine { seq: number; keys: string[]; offset: number }

/** The names a line answers to: a message by its key, a closed fold by the key of its first row and of its last (older rows join it at the front, newer ones at the back). */
function namesOf(n: HTMLElement): string[] {
  const out: string[] = []
  if (n.dataset.msgkey) out.push(n.dataset.msgkey)
  if (n.dataset.fold) out.push(n.dataset.fold)
  if (n.dataset.foldLast) out.push(n.dataset.foldLast)
  return out
}

function topLineOf(el: HTMLElement): TopLine | null {
  const box = el.getBoundingClientRect()
  for (const n of Array.from(el.querySelectorAll<HTMLElement>('[data-seq]'))) {
    if (n.querySelector('[data-seq]')) continue // a fold that is open: its own lines are read instead
    const r = n.getBoundingClientRect()
    if (r.bottom <= box.top) continue
    return { seq: Number(n.dataset.seq), keys: namesOf(n), offset: r.top - box.top }
  }
  return null
}

/**
 * Put the scroller so the line that was at the top is at the top again. By key (rows were added or let go
 * around it: its place among the rows has moved, its name has not); when it cannot be found the reader's
 * place is left as it is. By place among the rows when the same rows are drawn the other way (a switch of view):
 * the line itself, or the fold that holds it.
 */
function keepTopLine(el: HTMLElement, at: TopLine, byKey: boolean): void {
  const nodes = Array.from(el.querySelectorAll<HTMLElement>('[data-seq]')).filter((n) => !n.querySelector('[data-seq]'))
  let found: HTMLElement | null = null
  let exact = false
  if (byKey) {
    found = nodes.find((n) => namesOf(n).some((k) => at.keys.includes(k))) ?? null
    if (!found) return
    exact = true
  } else {
    // The last line at or before the one that was at the top: it is the line itself, or the fold that holds it.
    for (const n of nodes) {
      if (Number(n.dataset.seq) <= at.seq) found = n
      else break
    }
    found ??= nodes[0] ?? null
    exact = found !== null && Number(found.dataset.seq) === at.seq
  }
  if (!found) return
  const want = exact ? at.offset : 0
  el.scrollTop += found.getBoundingClientRect().top - el.getBoundingClientRect().top - want
}

/** A line of the newest message, said once to a screen reader: who, and its first words. */
const SAID_MAX = 160
function sayOf(m: Logs2Message): string {
  const words = m.content.replace(/\s+/g, ' ').trim()
  return `${m.role === 'user' ? 'You' : harnessWord(m.provider)}: ${words.length > SAID_MAX ? `${words.slice(0, SAID_MAX)}\u2026` : words}`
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
  // Synchronous in-flight guards. The `loadingOlder` prop lags React state, so two
  // scroll events near the top can both pass its check before it flips; these refs gate
  // the coalesced 2nd event out entirely.
  const inFlightOlderRef = useRef(false)
  const inFlightNewerRef = useRef(false)
  // True until the first bottom-anchor has been applied for the current window.
  const didInitialAnchor = useRef(false)
  // Where the view last left the reader, or last saw them. A scroll event reaches for an edge only when it MOVED TOWARD
  // that edge from here. A scroll the view made (the place kept as a page lands, the bottom anchor, a jump, a switch of
  // view) or the browser made for it (the clamp where rows went, its own anchoring) has not moved from here, because
  // the last layout effect after every commit puts it where the scroller stands; and the follow's own scroll to the bottom
  // moves away from the top and ends at the bottom of the END, where there is no Newer row.
  const seenTop = useRef(0)

  // ---- The reader's place when the rows move under them ----------------------
  // A switch of view draws the same rows another way; a page that comes puts rows above the
  // reader (an older one) or lets the oldest go (a newer one, a fourth page). Either way the
  // line at the top stays at the top. It is read in the render that changes what is drawn: the DOM is
  // still the one the reader was looking at, so a reader who went on scrolling while the page was
  // on its way is kept where they are now, not where they were when it was asked for.
  const drawn = useRef({ view, prepend: prependToken, trim: trimToken })
  const placeAnchor = useRef<{ kind: 'view' | 'page'; line: TopLine | null; pin: boolean } | null>(null)
  if (drawn.current.view !== view || drawn.current.prepend !== prependToken || drawn.current.trim !== trimToken) {
    const switched = drawn.current.view !== view
    drawn.current = { view, prepend: prependToken, trim: trimToken }
    const el = scrollerRef.current
    // A reader who follows the end stays at the end: Plain is usually taller, so the line at the top would leave the bottom and end the follow.
    placeAnchor.current = el ? { kind: switched ? 'view' : 'page', line: topLineOf(el), pin: switched && follow && atEnd } : null
  }
  useOnChangeLayout(() => {
    const el = scrollerRef.current
    const a = placeAnchor.current
    placeAnchor.current = null
    if (!el || !a) return
    if (a.pin) el.scrollTop = el.scrollHeight
    else if (a.line) keepTopLine(el, a.line, a.kind === 'page')
  }, [view, prependToken, trimToken])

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

  // Where the focus was when a page was asked for from a button: it goes back there when the page has landed.
  const refocus = useRef<'top' | 'bottom' | null>(null)
  const edgeOf = (which: 'top' | 'bottom'): Element | null => scrollerRef.current?.querySelector(`[data-sentinel="${which}"]`) ?? null

  // The Older page: asked once while one is on its way (a press and a scroll to the top are one ask).
  // `fill`: the view asks by itself (what is drawn does not fill the view, so no scroll can bring the row in). The window then
  // only fills: with three pages held it reads nothing, rather than let the other end go. A press, Retry and a scroll that
  // moved the reader toward one edge and reached it are the reader's own ask, and always read.
  const askOlder = (fill: boolean) => {
    const el = scrollerRef.current
    if (!el || loadingOlder || inFlightOlderRef.current) return
    inFlightOlderRef.current = true
    if (edgeOf('top')?.contains(document.activeElement)) refocus.current = 'top'
    // A page that fails or comes empty changes nothing here: the hook says which page failed (pageError), the Older row shows it.
    void loadOlder({ fill })
      .catch(() => undefined)
      .finally(() => { inFlightOlderRef.current = false })
  }
  /** Is the reader at the bottom of what is drawn (a page asked for from there is asked for a reader who follows)? */
  const atBottomNow = (): boolean => {
    const el = scrollerRef.current
    return !!el && el.scrollHeight - el.scrollTop - el.clientHeight <= BOTTOM_THRESHOLD
  }
  // The Newer page, with the window away from the end of the conversation.
  const askNewer = (fill: boolean) => {
    const el = scrollerRef.current
    if (!el || !loadNewer || loadingNewer || inFlightNewerRef.current) return
    inFlightNewerRef.current = true
    if (edgeOf('bottom')?.contains(document.activeElement)) refocus.current = 'bottom'
    void loadNewer({ stillAtBottom: atBottomNow, fill })
      .catch(() => undefined)
      .finally(() => { inFlightNewerRef.current = false })
  }

  // Following is the end of the conversation. Where the end is held and everything drawn fits the view, nothing can scroll, so
  // no scroll event will ever say the reader is at the bottom: the view says it (a reader who pressed Newer to the end, a jump
  // into a window that holds it all), and a live row is then drawn where it comes, not behind a Newer row. A box with no size
  // is not in view. Keyed on what changes the answer, so it runs once per change and never because a hidden page was shown.
  useOnChangeLayout(() => {
    const el = scrollerRef.current
    if (!el || loading || !atEnd || follow || messages.length === 0 || el.clientHeight === 0) return
    if (el.scrollHeight <= el.clientHeight) setFollow(true)
  }, [atEnd, messages, view, loading])

  // Older and Newer also load themselves as they come into view: when what is drawn does not fill the view (Chat folds
  // two hundred calls into a line), or an older page folds into the line at the top, no scroll can bring the row in. A
  // box with no size is not in view (a hidden page, a pane that is not shown), and a page that failed is asked for again by Retry only.
  useOnChangeLayout(() => {
    const el = scrollerRef.current
    if (!el || loading || messages.length === 0 || el.clientHeight === 0 || pendingJumpRef.current !== null) return
    if (!atStart && el.scrollTop <= TOP_THRESHOLD && pageError !== 'older' && pageError !== 'jump') askOlder(true)
    if (!atEnd && loadNewer && atBottomNow() && pageError !== 'newer' && pageError !== 'jump') askNewer(true)
  }, [messages, loading, atStart, atEnd, view, pageError, loadingOlder, loadingNewer])

  // The press that was a button: its page has landed (or failed, or was the last), and the focus the waiting line took goes
  // back to the row that is there now, or to the log region when none is. A reader who has gone elsewhere is left there.
  useOnChangeLayout(() => {
    const which = refocus.current
    if (!which || loadingOlder || loadingNewer) return
    refocus.current = null
    const active = document.activeElement
    if (active && active !== document.body && active.isConnected) return
    const target = edgeOf(which)?.querySelector<HTMLElement>('button') ?? scrollerRef.current
    target?.focus({ preventScroll: true })
  }, [loadingOlder, loadingNewer, atStart, atEnd, pageError, messages])

  // After every commit, and after every layout effect that moves the scroller (the place kept, the anchor, the follow, the jump):
  // where the reader is is where the view left them. Reading the position lays the new rows out, so the browser's own clamp is
  // in it. No state, no scroll, no focus: a read.
  useLayoutEffect(() => {
    const el = scrollerRef.current
    if (el) seenTop.current = el.scrollTop
  })

  // Scroll handler: toggle follow + load the page at the edge the reader moved toward.
  const onScroll = () => {
    const el = scrollerRef.current
    if (!el) return
    askView()
    const top = el.scrollTop
    // Which way the scroller moved, from where the view last left or saw it. A scroll event the view made (the place kept
    // as a page lands, a jump, the bottom anchor) or the browser made (the clamp where rows went, a pane made taller)
    // has not moved from there: it is not the reader reaching an edge, and a page asked for it traded one end of the
    // window for the other, for as long as it was parked there.
    const up = top < seenTop.current
    const down = top > seenTop.current
    seenTop.current = top
    const atBottom = atBottomNow()
    // Only the end of the conversation is followed: the bottom of a window that stops short of it is not.
    const want = atBottom && atEnd
    if (want !== follow) setFollow(want)
    const atTop = top <= TOP_THRESHOLD
    // Both ENDS of what is drawn within reach (whatever edge rows there are): what is drawn does not fill the view, so the
    // ask is a fill, as the self-load's is. A window that holds the end, or the start, is no exception.
    const fill = atTop && atBottom
    if (!atStart && atTop && up) askOlder(fill)
    if (!atEnd && atBottom && down) askNewer(fill)
  }

  // What the rows read as, for the view that is drawn.
  const blocks = useMemo(() => (view === 'chat' ? buildChatBlocks(messages, undefined, { atStart, atEnd }) : []), [view, messages, atStart, atEnd])
  const pickedKey = picked ? `${picked.runId}:${picked.idx}` : null
  const lines = useMemo(
    () => (view === 'plain' ? buildPlainLines(messages, { harnessName: harnessWord, picked, atEnd }) : []),
    [view, messages, picked, atEnd],
  )
  const marks: Marks = { picked: pickedKey, flash: highlight?.key ?? null }
  // The rows a fold must be open for: the match picked, and the line jumped to.
  const holds = useMemo(() => {
    const s = new Set<string>()
    if (pickedKey) s.add(pickedKey)
    if (jumpTarget) s.add(`${jumpTarget.runId}:${jumpTarget.idx}`)
    return s
  }, [pickedKey, jumpTarget])

  // A fold the reader pressed, open or shut, by the key of its first row at the time. Older rows that join a fold change
  // what its first row is: the latest press among any row of the fold is the one that counts.
  const [pressedFolds, setPressedFolds] = useState<ReadonlyMap<string, { open: boolean; n: number }>>(() => new Map())
  const pressCount = useRef(0)
  const pressOf = (f: FoldBlock): boolean | undefined => {
    let best: { open: boolean; n: number } | undefined
    for (const i of f.items) {
      if (i.type !== 'row') continue
      const e = pressedFolds.get(i.key)
      if (e && (!best || e.n > best.n)) best = e
    }
    return best?.open
  }
  const press = (f: FoldBlock, open: boolean) => {
    const first = f.items.find((i) => i.type === 'row')
    if (!first) return
    setPressedFolds((m) => new Map(m).set(first.key, { open, n: ++pressCount.current }))
  }

  // ---- What a screen reader hears ----------------------------------------------
  // The log region is quiet (aria-live off): a page, a jump or a switch of view redraws whole windows, and a polite live
  // region would read them all out. A live conversation's NEW line is said by the status line beside it instead: the
  // newest message, once, and only for a reader who follows the end (never at the open, never for a page that comes).
  const newest = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) if (messages[i].kind === 'message') return messages[i]
    return null
  }, [messages])
  const newestKey = newest ? rowKey(newest) : null
  const seenNewest = useRef<string | null | undefined>(undefined)
  const said = useRef('')
  if (!(follow && atEnd && !loading)) said.current = ''
  else if (newest && seenNewest.current != null && newestKey !== seenNewest.current) said.current = sayOf(newest)
  useLayoutEffect(() => { seenNewest.current = newestKey })

  const showOlder = !atStart && messages.length > 0
  return (
    <>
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
        {/* Older: a button; the waiting line stands in the place of a page on its way; "Could not load" and Retry when it failed. */}
        <div data-sentinel="top" className={loadingOlder ? 'lg-edge lg-edge--wait' : 'lg-edge'}>
          {loadingOlder ? (
            <WaitEdge word="Loading older" testId="logs-older-wait" />
          ) : pageError === 'older' ? (
            <LogState words="Could not load" action="Retry" onAction={() => askOlder(false)} />
          ) : (
            showOlder && (
              <button type="button" className="lg-page" data-ux-id="logs-older" onClick={() => askOlder(false)}>{UP}Older</button>
            )
          )}
        </div>

        {/* A jump that could not be read over the rows held: said where the reader is (it stays at the top of what they see,
            however far down they clicked from), and Retry repeats the jump. Any later read that succeeds lets it go. */}
        {pageError === 'jump' && (
          <div className="lg-jumpfail">
            <LogState words="Could not load" action="Retry" onAction={retry} />
          </div>
        )}

        {loading && messages.length === 0 && <WaitColumn word="Loading" className="px-2" testId="logs-conv-wait" />}
        {error && !loading && messages.length === 0 && (
          <LogState words="Could not load" action="Retry" onAction={retry} />
        )}

        {view === 'plain' ? (
          <div className="lg-col lg-plain" data-ux-id="logs-plain">
            {lines.map((l) => <PlainRow key={l.key} l={l} marks={marks} />)}
          </div>
        ) : (
          <ChatBlocks blocks={blocks} marks={marks} holds={holds} pressOf={pressOf} onPress={press} />
        )}

        <div data-sentinel="bottom" className={loadingNewer ? 'lg-edge lg-edge--wait' : 'lg-edge'}>
          {loadingNewer ? (
            <WaitEdge word="Loading newer" testId="logs-newer-wait" />
          ) : pageError === 'newer' ? (
            <LogState words="Could not load" action="Retry" onAction={() => askNewer(false)} />
          ) : (
            !atEnd && loadNewer && messages.length > 0 && (
              <button type="button" className="lg-page" data-ux-id="logs-newer" onClick={() => askNewer(false)}>{DOWN}Newer</button>
            )
          )}
        </div>
      </div>
      <div className="sr-only" role="status" aria-live="polite" data-testid="logs-announce">{said.current}</div>
    </>
  )
}

export default ChatTranscriptView
