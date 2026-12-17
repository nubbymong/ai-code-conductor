/**
 * rail-items.ts: the timeline rail's items, made from the logs database's
 * per-bucket summary (the rail_buckets table) instead of from every message of a
 * slot.
 *
 * A bucket is 32 consecutive idx of one run. The database keeps, for each bucket
 * of a run, the first stored idx and its time and how many rows of each kind it
 * holds; this module groups those buckets into at most RAIL_MAX_ITEMS items (the
 * renderer's decimation still caps the cells it draws). Pure: no database, no
 * Electron, so it is tested on the host.
 */

/** The most items a scope's rail has, unless it holds more runs than that
 *  (an item never spans two runs). */
export const RAIL_MAX_ITEMS = 2000

/** One row of rail_buckets, in the order the query gives it: by the run's
 *  start, then runId, then bucket. */
export interface RailBucketRow {
  runId: number
  bucket: number
  /** The lowest idx stored in the bucket (a stored row, so a click can jump to it). */
  firstIdx: number
  firstTs: number
  nMessage: number
  nTool: number
  nSidechain: number
  nClear: number
}

/** One rail item: the shape the renderer's turn summary has always had. */
export interface RailItem {
  runId: number
  idx: number
  role: string
  kind: string
  ts: number
  toolName: string | null
}

/** The kind a group of buckets is drawn as: the largest summed count, ties in
 *  this order. A group with no counted kind reads as a message. */
const KIND_ORDER = ['message', 'tool_call', 'sidechain', 'clear'] as const

/**
 * Group bucket rows (already in stitched order) into rail items: G =
 * ceil(totalBuckets / max(1, RAIL_MAX_ITEMS - runs)) buckets an item, never
 * across runs, so a scope of fewer runs than RAIL_MAX_ITEMS gets at most
 * RAIL_MAX_ITEMS items. An item's idx is its group's first firstIdx and its ts
 * the first firstTs; its role is '' and its toolName null (a summary names no
 * row).
 */
export function railItems(rows: readonly RailBucketRow[]): RailItem[] {
  if (rows.length === 0) return []
  let runs = 0
  for (let i = 0; i < rows.length; i++) if (i === 0 || rows[i].runId !== rows[i - 1].runId) runs++
  const per = Math.max(1, Math.ceil(rows.length / Math.max(1, RAIL_MAX_ITEMS - runs)))

  const items: RailItem[] = []
  let i = 0
  while (i < rows.length) {
    const first = rows[i]
    const counts = [0, 0, 0, 0]
    let taken = 0
    while (i < rows.length && taken < per && rows[i].runId === first.runId) {
      counts[0] += rows[i].nMessage
      counts[1] += rows[i].nTool
      counts[2] += rows[i].nSidechain
      counts[3] += rows[i].nClear
      taken++
      i++
    }
    let best = 0
    for (let k = 1; k < counts.length; k++) if (counts[k] > counts[best]) best = k
    items.push({ runId: first.runId, idx: first.firstIdx, role: '', kind: KIND_ORDER[best], ts: first.firstTs, toolName: null })
  }
  return items
}
