// The sign-in guard (owner, 12 Dec 2026): main's private-window lookup
// (private-window.ts privateWindowCommandNow), handed to a sign-in that runs
// where Electron and main's wiring are not imported: a provider package's
// browser sign-in, which gives the CLI the default browser's private window
// as its BROWSER where CI proved the CLI runs it. main/index.ts registers it
// once at start; nothing else does. No imports, so any module may read it.

/** The default browser's private-window program and its switch. */
export interface PrivateWindowProgram {
  program: string
  flag: string
}

/** The lookup: the program and switch now, or null when there is none. */
export type PrivateWindowSource = () => Promise<PrivateWindowProgram | null>

let source: PrivateWindowSource | null = null

/** Register (or, with null, clear) main's lookup. */
export function setPrivateWindowSource(fn: PrivateWindowSource | null): void {
  source = typeof fn === 'function' ? fn : null
}

/** The registered lookup, or null before main registers one (and in tests). */
export function privateWindowSource(): PrivateWindowSource | null {
  return source
}
