// The feature map's types (2.1.3-beta.42, lane FMAP): the app as layer >
// feature > element, where an element is one thing a user can see or touch.
// The map is data and these types; tests/unit/architecture/feature-map.test.ts
// is its judge (every field below is read by it, none is decoration).
// Nothing here imports the screens: a table of words is named as
// "<file>#<TABLE>" and read by the judge, so this file compiles for the main
// process and the renderer alike.
import type { ProviderId } from '../providers/ids'
import type { StateId } from './states'

/** How a user uses an element: a closed list, and an element may carry several.
 *  action: a click or press runs something (a button, a link, a menu item, a tab; a
 *    double-click is a second gesture of the same element, written in its does).
 *  choice: picks or flips a value (a switch, a checkbox, a radio or option, a select, a ticked menu item).
 *  input: takes typed text (a field, a search, a number, a text area, the terminal).
 *  hover: shows information when pointed at (the title text, or a hover card).
 *  status: shows a state by itself and changes without the user (a dot, a pill, a count, a mark).
 *  context: a right-click.
 *  drag: reorder, resize, select, drop, move the window by the title bar.
 *  key: a keyboard shortcut.
 *  notice: appears unasked (a toast, a tab notice, a banner, a dialog that opens by itself). */
export const KINDS = ['action', 'choice', 'input', 'hover', 'status', 'context', 'drag', 'key', 'notice'] as const
export type Kind = (typeof KINDS)[number]

/** Where a session runs: this computer; this computer through the session helper; another machine; a container. */
export const PLACES = ['local', 'local-helper', 'machine', 'container'] as const
export type Place = (typeof PLACES)[number]

/** What the element is found by in the code. A test id is the app's own (a
 *  literal, or a prefix ending in *): no attribute is added beside it. */
export type Anchor =
  | { testid: string }
  /** A whole menu, by its number in the menu inventory; testid: its mount's own. */
  | { menu: number; testid?: string }
  /** One menu entry, by its menu and its entry id; item "*" for rows the data draws. testid: the one its row is
   *  written with, where a walk names the row. */
  | { menu: number; item: string; testid?: string }
  /** A rebindable shortcut (a DEFAULT_SHORTCUTS action). */
  | { shortcut: string }
  /** A fixed key and the file that handles it. */
  | { chord: string; file: string }
  /** A page's own surface (a ViewType); testid: the one its surface carries, where a walk names it. */
  | { page: string; testid?: string }
  /** A Settings row (an AppSettings key). */
  | { setting: string }

/** Where an element shows. Absent means everywhere. */
export interface Where {
  /** PROVIDER_IDS, and "terminal" for a plain terminal. */
  harness?: readonly string[]
  place?: readonly Place[]
  /** AppSettings keys it depends on. */
  setting?: readonly string[]
  /** TerminalConfig keys it depends on. */
  config?: readonly string[]
}

/** A link to what the Feature Guide and Ask Conductor read: a whole section, or one paragraph of it (its opening words)
 *  with the words of that paragraph that explain this feature. The link quotes those words so a reader can see whether
 *  they do explain it; the judge fails the link when the paragraph no longer begins with the opening words or says the
 *  quoted ones. It cannot tell whether the words chosen are about the feature: that is for the author and the reviewer. */
export type KnowledgeLink = string | { section: string; starts: string; covers: string }

export interface Explainers {
  knowledge?: readonly KnowledgeLink[]
  /** Feature Guide entries: the walks of src/shared/guide that show it, by name. */
  guide?: readonly string[]
}

export interface MapElement {
  /** "<layer>.<feature>.<element>"; an item's id continues its parent's. */
  id: string
  /** As the user sees it; [data] where the name is the user's own (a tab's name). */
  name: string
  anchor: Anchor
  kinds: readonly Kind[]
  /** State ids of the vocabulary (states.ts). Every status and choice lists its states. */
  states?: readonly StateId[]
  /** Where a table of the app draws these states' words: "<file>#<TABLE>", and each state's key in it; null for a state
   *  the table has no word for (the element draws it by its own means, such as the tab in front). */
  says?: { table: string; keys: Readonly<Partial<Record<StateId, string | null>>> }
  /** What it does, in a few words. */
  does?: string
  /** What its hover shows: a literal, "<file>#<TABLE>.<key>", or [data]. */
  hover?: string
  /** A map id (a menu, a dialog, a page) it opens. */
  opens?: string
  /** What it calls: an ipc-channels.ts key, or "<file>#<name>". */
  calls?: readonly string[]
  when?: Where
  /** The key elements (map ids) whose keys it shows or answers to. */
  keys?: readonly string[]
  /** Its children, one level deep (a menu's items). */
  items?: readonly MapElement[]
  /** Its own explainers, where it has any beyond its feature's. */
  explainedBy?: Explainers
}

/** One line of what an assistant does with a feature, read from the code (2.2.1). Of exactly one of three kinds.
 *  same: it does with this assistant what the feature does; `what` says it (at most 25 words).
 *  differs: something is different and it is meant (a text on screen, a comment, a decision record or a help text
 *    shows that); `what` says it (at most 40 words), `says` the words the screen shows for it and the source file that
 *    holds them, or null where somebody looked for words on the screen and found none.
 *  gap: something is missing or wrong with this assistant; `what` says it (at most 40 words), `issue` the number of
 *    its public issue. */
export type AssistantLine = { assistant: ProviderId } & (
  | { kind: 'same'; what: string }
  | { kind: 'differs'; what: string; says: { words: string; file: string } | null }
  | { kind: 'gap'; what: string; issue: number }
)

/** What every assistant does with a feature, or, where no assistant matters to the feature, why not. For each
 *  assistant the app registers: at least one line; of them at most one is same or differs, and any number are gaps,
 *  each with an issue of its own, so that a meant difference and every fault stand beside each other. An assistant that
 *  has the feature has its same or differs line; one that lacks the whole feature has its gap lines alone. The type
 *  names no assistant: a further one brings its own lines. The lines are a
 *  list of entries, not a record keyed by id, so the map is data to the name guards (closed-harness-lists and
 *  provider-name-ratchet tests) and no new table keyed by assistant stands in the code. */
export type FeatureAssistants = { none: string } | readonly AssistantLine[]

export interface MapFeature extends Explainers {
  /** "<layer>.<feature>" */
  id: string
  name: string
  /** The source files it lives in (repository paths). The release's change report reads them. */
  files: readonly string[]
  elements: readonly MapElement[]
  /** The tipsStore usage ids it records. */
  usage?: readonly string[]
  /** HARNESS_ITEMS ids it draws. */
  harnessItems?: readonly string[]
  /** What each assistant does with it. */
  assistants: FeatureAssistants
}

export interface MapLayer {
  id: string
  name: string
  /** A few words saying where on screen it is. */
  where: string
  features: readonly MapFeature[]
}
