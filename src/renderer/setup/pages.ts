// The pages of the one short setup, in order (2.1.3-beta.45). The order is the drawing's; a Mac has its permissions page
// before the name of the computer. What holds a page's Next is that page's own rule: one ready assistant
// (AssistantsPage), a data folder that can be used while it is being changed (KeepsPage), a name (NamePage), a folder
// that is there and an assistant that is ready (FirstSessionPage).

export type SetupPageId = 'assistants' | 'sessions' | 'adds' | 'yours' | 'help' | 'mac' | 'name' | 'first'

const PAGES: readonly SetupPageId[] = ['assistants', 'sessions', 'adds', 'yours', 'help', 'mac', 'name', 'first']

export function setupPages(platform: string): readonly SetupPageId[] {
  return platform === 'darwin' ? PAGES : PAGES.filter((page) => page !== 'mac')
}

/** The page of the saved mark (setupPage), or the first for a setup that has none yet. */
export function pageToShow(pages: readonly SetupPageId[], stored: unknown): SetupPageId {
  return pages.find((page) => page === stored) ?? pages[0]
}
