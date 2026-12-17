import { useEffect, useRef, useState } from 'react'
import { newAnnouncements, type Announcement } from '../../lib/titleStatus'

/**
 * 2.1.3-beta.40 (lane STAT40, PR 2; the approved "Title bar statuses" v1): what the title bar's live region says. An
 * incident is said once, when it starts (the machine named with its word, Services Down, Claude Outage, Sentinel
 * 1 breaking), never again while it lasts, again if it has cleared and comes back. It is not cleared by a timer: a timer
 * is a thing to wait on, and a screen reader needs the text to stay until the next one. Nothing here is a toast.
 */
export function useAnnouncer(current: readonly Announcement[]): string {
  const [said, setSaid] = useState('')
  const spoken = useRef<Set<string>>(new Set())
  const signature = current.map((a) => `${a.key}\u0000${a.say}`).join('\u0001')
  useEffect(() => {
    const next = newAnnouncements(spoken.current, current)
    spoken.current = next.spoken
    if (next.say.length > 0) setSaid(next.say.map((a) => a.say).join('. '))
    // `current` is read through its signature: a render that changes nothing of it says nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature])
  return said
}
