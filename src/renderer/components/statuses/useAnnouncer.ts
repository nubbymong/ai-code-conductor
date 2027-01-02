import { useEffect, useRef, useState } from 'react'
import { newAnnouncements, type Announcement } from '../../lib/titleStatus'

/** What the live region holds: the text, and the count of what has been said (the region renders it as a child keyed by
 *  the count, so a line said again reaches the page as a change, with no timer). */
export interface Said {
  text: string
  n: number
}

/**
 * 2.1.3-beta.40 (lane STAT40, PR 2; the approved "Title bar statuses" v1): what the title bar's live region says. An
 * incident is said once, when it starts (the machine named with its word, Services Down, Claude Code Outage, Sentinel
 * 1 breaking), never again while it lasts, again if it has cleared and comes back (the line is rendered anew, so a
 * screen reader hears it though the words are the same). The text goes when nothing it named is news any more, so a
 * reader that reaches the region later never finds a line that is no longer true. No timer does it: it follows the
 * incidents. Nothing here is a toast.
 */
export function useAnnouncer(current: readonly Announcement[]): Said {
  const [said, setSaid] = useState<Said>({ text: '', n: 0 })
  const spoken = useRef<Set<string>>(new Set())
  /** The incidents the text names. */
  const named = useRef<Set<string>>(new Set())
  const signature = current.map((a) => `${a.key}\u0000${a.say}`).join('\u0001')
  useEffect(() => {
    const next = newAnnouncements(spoken.current, current)
    spoken.current = next.spoken
    if (next.say.length > 0) {
      named.current = new Set(next.say.map((a) => a.key))
      setSaid((was) => ({ text: next.say.map((a) => a.say).join('. '), n: was.n + 1 }))
      return
    }
    if (named.current.size > 0 && !current.some((a) => named.current.has(a.key))) {
      named.current = new Set()
      setSaid((was) => (was.text === '' ? was : { text: '', n: was.n }))
    }
    // `current` is read through its signature: a render that changes nothing of it says nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature])
  return said
}
