// The outline of an open conversation (LOGS40): a thin strip beside the messages with
// one tick for each of the reader's prompts, a longer tick for each resume and a line
// for each new day; a match in this conversation is marked on it; a band shows which
// part of the conversation is on screen; and a press jumps to a place. A press on a tick
// or a match mark goes to it, a press anywhere else on the strip goes to the nearest tick
// by height. It replaces the timeline rail, which read every row of a slot: this reads the
// prompts' places only (a few hundred numbers), and only once the first page of messages
// is in (`enabled`), so the worker's one queue never puts the strip ahead of the page. It
// is a convenience for the eye: the strip is hidden from assistive technology, and the same
// places are reached from the messages themselves.
//
// Where a tick stands is its number among the items, not a time or a row count: the
// worker sends places, not how many rows lie between them, so the strip is evenly
// spaced and a press lands on the right item rather than near it.
import { useEffect, useMemo, useState, type MouseEvent } from 'react'
import type { ConversationOutline, OutlineItem } from '../../../shared/logs-conversations'
import { dayKeyOf } from './list-words'

export interface PlacedTick { kind: OutlineItem['kind']; runId: number; idx: number; top: number }
export interface PlacedMark { runId: number; idx: number; top: number }
export interface Placed {
  ticks: PlacedTick[]
  days: Array<{ top: number }>
  hits: PlacedMark[]
  /** The part of the strip that is on screen: from the top, and as tall; null when it is not known. */
  view: { top: number; height: number } | null
}

/** A match of the search, as far as the strip needs it: when it was said, and where it is. */
export interface OutlineHit { ts: number; runId: number; idx: number }
/** The time of the first and the last message on screen. */
export interface OutlineView { startTs: number; endTs: number }

/** The two lists of the worker's answer in reading order; on one time a resume comes before the prompt it opens. */
export function outlineItems(o: ConversationOutline): OutlineItem[] {
  const all: OutlineItem[] = [
    ...o.resumes.map((r) => ({ ...r, kind: 'resume' as const })),
    ...o.prompts.map((p) => ({ ...p, kind: 'prompt' as const })),
  ]
  // stable: the resumes were put first, so a tie keeps the resume ahead
  return all.sort((a, b) => a.ts - b.ts)
}

/** The shortest the band is drawn, in percent of the strip, so it is always to be seen. */
const BAND_MIN = 2

/** Where each item, each new day, each match and the part on screen stand along the strip, in percent from the top. */
export function placeOutline(items: readonly OutlineItem[], hits: readonly OutlineHit[], view?: OutlineView | null): Placed {
  const n = items.length
  if (n === 0) return { ticks: [], days: [], hits: [], view: null }
  const ticks = items.map((it, i) => ({ kind: it.kind, runId: it.runId, idx: it.idx, top: ((i + 0.5) / n) * 100 }))
  const days: Array<{ top: number }> = []
  for (let i = 1; i < n; i++) if (dayKeyOf(items[i].ts) !== dayKeyOf(items[i - 1].ts)) days.push({ top: (i / n) * 100 })
  const before = (ts: number): number => {
    let c = 0
    while (c < n && items[c].ts <= ts) c++
    return c
  }
  const marks = hits.map((h) => ({ runId: h.runId, idx: h.idx, top: Math.min(99.5, Math.max(0.5, (before(h.ts) / n) * 100)) }))
  let band: Placed['view'] = null
  if (view) {
    const from = (items.filter((it) => it.ts < view.startTs).length / n) * 100
    const to = (before(view.endTs) / n) * 100
    const height = Math.min(100, Math.max(BAND_MIN, to - from))
    band = { top: Math.min(from, 100 - height), height }
  }
  return { ticks, days, hits: marks, view: band }
}

/** The index of the tick nearest to `pct` percent down the strip (the list is not empty). */
export function nearestTick(ticks: ReadonlyArray<{ top: number }>, pct: number): number {
  let best = 0
  for (let i = 1; i < ticks.length; i++) if (Math.abs(ticks[i].top - pct) < Math.abs(ticks[best].top - pct)) best = i
  return best
}

export function Outline({ conversationId, enabled, version, hits, view, onJump, className }: {
  conversationId: number
  /** The first page of messages is in (or it has failed): the strip may read. */
  enabled: boolean
  /** Changes when the list moved on (a live conversation grew): the strip reads again. */
  version: number
  /** The matches of the search that are in this conversation. */
  hits: readonly OutlineHit[]
  /** The part of the conversation that is on screen, when the transcript says. */
  view?: OutlineView | null
  onJump: (target: { runId: number; idx: number }) => void
  className?: string
}) {
  const [read, setRead] = useState<{ id: number; items: OutlineItem[] } | null>(null)

  // A read, not a reset: it runs again at a show and asks afresh. A late answer for
  // a conversation that has been left is dropped.
  useEffect(() => {
    if (!enabled) return
    let live = true
    window.electronAPI.logs2.outline({ conversationId }).then(
      (o) => { if (live) setRead({ id: conversationId, items: o && Array.isArray(o.prompts) && Array.isArray(o.resumes) ? outlineItems(o) : [] }) },
      () => { if (live) setRead({ id: conversationId, items: [] }) },
    )
    return () => { live = false }
  }, [enabled, conversationId, version])

  const items = read && read.id === conversationId ? read.items : null
  const placed = useMemo(() => placeOutline(items ?? [], hits, view), [items, hits, view])

  // A tick or a match mark goes to its own place; the strip anywhere else, to the nearest tick by height.
  const press = (e: MouseEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement
    const own = t.dataset.k === 'prompt' || t.dataset.k === 'resume' ? placed.ticks[Number(t.dataset.i)]
      : t.dataset.k === 'hit' ? placed.hits[Number(t.dataset.i)]
      : undefined
    if (own) { onJump({ runId: own.runId, idx: own.idx }); return }
    const box = e.currentTarget.getBoundingClientRect()
    if (placed.ticks.length === 0 || box.height <= 0) return
    const near = placed.ticks[nearestTick(placed.ticks, ((e.clientY - box.top) / box.height) * 100)]
    onJump({ runId: near.runId, idx: near.idx })
  }

  return (
    <div className={`lg-rail${className ? ` ${className}` : ''}`} aria-hidden="true" data-testid="logs-outline" onClick={press}>
      {items && placed.view && <i data-k="view" data-testid="logs-outline-view" style={{ top: `${placed.view.top}%`, height: `${placed.view.height}%` }} />}
      {items && placed.days.map((d, i) => <i key={`d${i}`} data-k="day" style={{ top: `${d.top}%` }} />)}
      {items && placed.ticks.map((t, i) => <i key={`t${i}`} data-k={t.kind} data-i={i} style={{ top: `${t.top}%` }} />)}
      {items && placed.hits.map((h, i) => <i key={`h${i}`} data-k="hit" data-i={i} style={{ top: `${h.top}%` }} />)}
    </div>
  )
}
