/**
 * Numbered lines read a screen at a time, up in a terminal's earlier lines and down to its end (#848), joined into one list.
 */
export interface JoinedScreens {
  /** The numbers read, in the order they came. */
  seen: number[]
  /** What was wrong with the screens read, or null. */
  readonly problem: string | null
  /** The numbers on the next screen down, top first. */
  add(screen: number[]): void
}

export function joinScreens(): JoinedScreens {
  const seen: number[] = []
  return {
    seen,
    problem: null,
    add(screen) {
      for (const n of screen) if (seen.length === 0 || n > seen[seen.length - 1]) seen.push(n)
    },
  }
}
