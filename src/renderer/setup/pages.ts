// The pages of the one short setup, in order, each with the one thing that holds its Next (2.1.3-beta.45). The order
// is the drawing's; a Mac has its permissions page before the name of the computer.

export type SetupPageId = 'assistants' | 'sessions' | 'adds' | 'yours' | 'help' | 'mac' | 'name' | 'first'

const PAGES: readonly SetupPageId[] = ['assistants', 'sessions', 'adds', 'yours', 'help', 'mac', 'name', 'first']

export function setupPages(platform: string): readonly SetupPageId[] {
  return platform === 'darwin' ? PAGES : PAGES.filter((page) => page !== 'mac')
}

/** The page of the saved mark (setupPage), or the first for a setup that has none yet. */
export function pageToShow(pages: readonly SetupPageId[], stored: unknown): SetupPageId {
  return pages.find((page) => page === stored) ?? pages[0]
}

/** What the pages know that can hold Next. */
export interface HoldState {
  /** Assistants found in a usable version and signed in. */
  readyAssistants: number
  computerName: string
  /** The folder typed for the first session is there. */
  folderThere: boolean
  /** The data folder's editor holds a folder that cannot be used. */
  folderEditorBad: boolean
}

const HOLDS: Partial<Record<SetupPageId, (state: HoldState) => boolean>> = {
  assistants: (s) => s.readyAssistants === 0,
  yours: (s) => s.folderEditorBad,
  name: (s) => !s.computerName.trim(),
  first: (s) => !s.folderThere,
}

export function nextHeld(page: SetupPageId, state: HoldState): boolean {
  return HOLDS[page]?.(state) ?? false
}
