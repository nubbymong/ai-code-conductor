/**
 * Numbered lines read a screen at a time, up in a terminal's earlier lines and down to its end (#848), joined into one list.
 */
export interface JoinedScreens {
  /** The numbers read, in the order they came. */
  seen: number[]
  /** What was wrong with the screens read, or null. */
  readonly problem: string | null
  /** The numbers on the next screen down, top first. A screen is a page after the one before and shares one row with it
   *  at most (Shift+Page Down moves all the rows but one); `end`: the terminal's own screen at the end, which shares as
   *  many as it does. */
  add(screen: number[], end?: boolean): void
}

export function joinScreens(): JoinedScreens {
  const seen: number[] = []
  let problem: string | null = null
  return {
    seen,
    get problem() { return problem },
    add(screen, end = false) {
      if (problem !== null) return
      for (let i = 1; i < screen.length; i++) {
        if (screen[i] <= screen[i - 1]) { problem = `on one screen ${screen[i]} came after ${screen[i - 1]}`; return }
      }
      // The rows this screen shares with what was read: the longest end of that which the screen starts with.
      let shared = Math.min(screen.length, seen.length, end ? screen.length : 1)
      while (shared > 0 && !screen.slice(0, shared).every((n, i) => n === seen[seen.length - shared + i])) shared--
      const rest = screen.slice(shared)
      if (rest.length > 0 && seen.length > 0 && rest[0] <= seen[seen.length - 1]) { problem = `${rest[0]} came again after ${seen[seen.length - 1]}`; return }
      seen.push(...rest)
    },
  }
}
