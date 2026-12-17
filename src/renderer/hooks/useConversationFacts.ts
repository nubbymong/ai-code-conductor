// What the open conversation's head says (LOGS40): its facts and its Tools and Files lists
// (one read of the worker, over the conversation's shown rows), and what it cost where
// Tokenomics knows. Both are read once the conversation's first page of messages has landed (the
// head never goes ahead of the page in the worker's one queue), and again when the conversation
// moved on (a push that names it, or it stopped being live) and at a Retry; a push from another
// conversation is not a reason. Neither is read while the page is not on screen: the page host
// lets a hidden page's effects go and sets them up again at a show, which reads afresh. The
// answer is tagged with the conversation it was read for, so a conversation that was opened next
// never draws the counts of the one before.
import { useCallback, useEffect, useState } from 'react'
import type { ConversationDetail } from '../../shared/logs-conversations'

export type DetailState =
  | { kind: 'loading' }
  | { kind: 'failed'; retry: () => void }
  | { kind: 'ready'; detail: ConversationDetail }

/**
 * `stamp` changes when the conversation moved on; `enabled` is false until the first page of its
 * messages has landed (or failed).
 */
export function useConversationDetail(conversationId: number, stamp: number, enabled: boolean): DetailState {
  const [read, setRead] = useState<{ id: number; res: ConversationDetail | 'failed' } | null>(null)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let live = true
    window.electronAPI.logs2.conversation({ conversationId }).then(
      (res) => {
        if (!live) return
        // a conversation the worker does not know is as unreadable as one it could not read
        setRead({ id: conversationId, res: res && res.facts ? res : 'failed' })
      },
      () => {
        if (!live) return
        // a read that fails after one that worked keeps what was read: the counts do not vanish for a busy moment
        setRead((cur) => (cur && cur.id === conversationId && cur.res !== 'failed' ? cur : { id: conversationId, res: 'failed' }))
      },
    )
    return () => { live = false }
  }, [conversationId, stamp, enabled, tries])
  const retry = useCallback(() => setTries((n) => n + 1), [])
  if (!read || read.id !== conversationId) return { kind: 'loading' }
  return read.res === 'failed' ? { kind: 'failed', retry } : { kind: 'ready', detail: read.res }
}

/** What Tokenomics knows of the files a conversation was written to: the cost (a sum over the files it priced) and the model of the file written last. Nothing, not 0, when it knows none. */
export interface ConversationCost {
  usd: number | null
  model: string | null
}

const NOTHING: ConversationCost = { usd: null, model: null }

/** Tokenomics' answer for one file; none when it is off, does not know the file, or cannot be reached (the cost is an extra, never an error). */
function askCost(fileKey: string) {
  try {
    return Promise.resolve(window.electronAPI.tokenomics.sessionDetail(fileKey)).then((row) => row ?? null, () => null)
  } catch {
    return Promise.resolve(null)
  }
}

/** `readAt` is what the head read (a new one each time it is read again): the cost is read again with it, the files being the same. */
export function useConversationCost(fileKeys: readonly string[], readAt: unknown = null): ConversationCost {
  const key = fileKeys.join('\n')
  const [read, setRead] = useState<{ key: string; cost: ConversationCost } | null>(null)
  useEffect(() => {
    if (!key) return
    let live = true
    const keys = key.split('\n')
    Promise.all(keys.map(askCost)).then((rows) => {
      if (!live) return
      let usd: number | null = null
      let model: string | null = null
      // the model of the file written last: by the time Tokenomics gives for it, not by where it stands in the keys (a file's key is an id)
      let latest = -Infinity
      for (const row of rows) {
        if (!row) continue
        if (typeof row.costUsd === 'number') usd = (usd ?? 0) + row.costUsd
        if (typeof row.model === 'string' && row.model) {
          const at = typeof row.lastTs === 'number' ? row.lastTs : -Infinity
          if (model === null || at >= latest) { model = row.model; latest = at }
        }
      }
      setRead({ key, cost: { usd, model } })
    })
    return () => { live = false }
  }, [key, readAt])
  return read && read.key === key ? read.cost : NOTHING
}
