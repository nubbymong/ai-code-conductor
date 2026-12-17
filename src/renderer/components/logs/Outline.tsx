// The outline of an open conversation (LOGS40): a thin strip beside the messages with
// one tick for each of the reader's prompts, a longer tick for each resume and a line
// for each new day; a match in this conversation is marked on it, and a tick jumps to
// its place. It replaces the timeline rail, which read every row of a slot: this reads
// the prompts' places only (a few hundred numbers), and only once the first page of
// messages is in (`enabled`), so the worker's one queue never puts the strip ahead of
// the page. It is a convenience for the eye: the strip is hidden from assistive
// technology, and the same places are reached from the messages themselves.
//
// Where a tick stands is its number among the items, not a time or a row count: the
// worker sends places, not how many rows lie between them, so the strip is evenly
// spaced and a click lands on the right item rather than near it.
import { useEffect, useMemo, useState } from 'react'
import type { OutlineItem } from '../../../shared/logs-conversations'
import { dayKeyOf } from './list-words'

export interface PlacedTick { kind: OutlineItem['kind']; runId: number; idx: number; top: number }
export interface Placed { ticks: PlacedTick[]; days: Array<{ top: number }>; hits: Array<{ top: number }> }

/** Where each item, each new day and each match stands along the strip, in percent from the top. */
export function placeOutline(items: readonly OutlineItem[], hits: ReadonlyArray<{ ts: number }>): Placed {
  const n = items.length
  if (n === 0) return { ticks: [], days: [], hits: [] }
  const ticks = items.map((it, i) => ({ kind: it.kind, runId: it.runId, idx: it.idx, top: ((i + 0.5) / n) * 100 }))
  const days: Array<{ top: number }> = []
  for (let i = 1; i < n; i++) if (dayKeyOf(items[i].ts) !== dayKeyOf(items[i - 1].ts)) days.push({ top: (i / n) * 100 })
  const marks = hits.map((h) => {
    let before = 0
    while (before < n && items[before].ts <= h.ts) before++
    return { top: Math.min(99.5, Math.max(0.5, (before / n) * 100)) }
  })
  return { ticks, days, hits: marks }
}

export function Outline({ conversationId, enabled, version, hits, onJump, className }: {
  conversationId: number
  /** The first page of messages is in (or it has failed): the strip may read. */
  enabled: boolean
  /** Changes when the list moved on (a live conversation grew): the strip reads again. */
  version: number
  /** The matches of the search that are in this conversation. */
  hits: ReadonlyArray<{ ts: number }>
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
      (items) => { if (live) setRead({ id: conversationId, items: Array.isArray(items) ? items : [] }) },
      () => { if (live) setRead({ id: conversationId, items: [] }) },
    )
    return () => { live = false }
  }, [enabled, conversationId, version])

  const items = read && read.id === conversationId ? read.items : null
  const placed = useMemo(() => placeOutline(items ?? [], hits), [items, hits])

  return (
    <div className={`lg-rail${className ? ` ${className}` : ''}`} aria-hidden="true" data-testid="logs-outline">
      {items && placed.days.map((d, i) => <i key={`d${i}`} data-k="day" style={{ top: `${d.top}%` }} />)}
      {items && placed.ticks.map((t, i) => (
        <i key={`t${i}`} data-k={t.kind} style={{ top: `${t.top}%` }} onClick={() => onJump({ runId: t.runId, idx: t.idx })} />
      ))}
      {items && placed.hits.map((h, i) => <i key={`h${i}`} data-k="hit" style={{ top: `${h.top}%` }} />)}
    </div>
  )
}
