// The Feature Guide's one file for a feature (2.1.3-beta.45, GUIDE45 PR 3).
// walks/<name>.json holds all of a feature: its name, group and line, the
// button that goes to the thing itself, and its steps: what is pressed or shown,
// what must be true after it, and which parts the picture rests on. The page,
// Ask Conductor, the setup, the feature map's judge and the recorder
// (scripts/guide-walks) read these files. No box is typed anywhere: a view and
// a ring name PARTS of the app, and the recorder writes their boxes at the
// moment it takes the picture.
//
// This file is data types only, with no import, so it compiles for the main
// process and the renderer alike. The names of pages and Settings tabs below
// are held to the app's own by src/renderer/guide/names-held.ts (a name gone
// from the app does not compile) and by tests/unit/scripts/walk-files.test.ts.

/** What a walk file says it belongs to. The list of features goes by
 *  GUIDE_TOPICS and reads this nowhere; it stays in the walk files, whose hash
 *  each recorded pack holds. */
export type GuideGroup = 'start' | 'work' | 'look-back' | 'set-up'

/** The eight topics of the list of features, in the order shown, each with its
 *  guides in order. They stand here and not in the walk files: a recorded pack
 *  holds its walk file's hash, so a change to a walk refuses its packs. */
export const GUIDE_TOPICS = [
  { id: 'first-steps', name: 'First steps', guides: ['first-config', 'saved-configs', 'session-marks', 'ask', 'tips'] },
  { id: 'in-a-session', name: 'In a session', guides: ['status-line', 'command-buttons', 'restart', 'snap', 'web-page', 'excalidraw'] },
  { id: 'reviewing-work', name: 'Reviewing work', guides: ['canvas', 'code-review', 'github'] },
  { id: 'accounts-and-usage', name: 'Accounts and usage', guides: ['accounts', 'switch-account', 'assistants', 'credits', 'tokenomics'] },
  { id: 'other-machines', name: 'Other machines', guides: ['machines', 'remote-sessions'] },
  { id: 'looking-back', name: 'Looking back', guides: ['transcripts', 'memory', 'insights', 'coming-back'] },
  { id: 'agents-and-automation', name: 'Agents and automation', guides: ['dynamic-workflows', 'orchestration', 'agent-tools', 'sentinel'] },
  { id: 'the-app-itself', name: 'The app itself', guides: ['settings', 'services', 'kept-and-sent'] },
] as const
export type GuideTopicId = (typeof GUIDE_TOPICS)[number]['id']
export type GuideName = (typeof GUIDE_TOPICS)[number]['guides'][number]

/** The 32 features, in the order the list shows them: topic by topic. The file of each is walks/<name>.json. */
export const GUIDE_NAMES: readonly GuideName[] = GUIDE_TOPICS.flatMap((t): readonly GuideName[] => t.guides)

/** The rows of the list that have a shorter name than their walk's (the guide at
 *  the right keeps the walk's own). A space a row must not break at is U+00A0. */
export const GUIDE_SHORT_NAMES: Readonly<Partial<Record<GuideName, string>>> = {
  'saved-configs': 'Saved configs',
  'status-line': 'Status line',
  restart: 'Restart and resume',
  'web-page': 'Web\u00a0page',
  'switch-account': 'Switch account',
  credits: 'AI\u00a0credits',
  'coming-back': 'Sessions after an update',
  orchestration: 'Orchestration',
  'kept-and-sent': 'What is kept and sent',
  'agent-tools': 'Agent\u00a0tools',
}

/** The rules of a step (held by walk-files.test.ts). */
export const STEP_RULES = { fewest: 4, most: 12, sentence: 150, wordsNotToUse: ['tmux', 'pty', 'mcp', 'hook', 'hooks'] } as const

/**
 * A part of the app: by its feature map id (`map`), or by the file that draws
 * it (`file`) and the one thing that finds it there (testid, uxid, tour, label,
 * button or session). `terminal` (a line of a session's terminal) and `frame`
 * (a part of the page inside the canvas) are not parts of the app's own code.
 */
export interface PartRef {
  /** A feature map id. */
  map?: string
  /** The source file that draws it, from the repository's root. */
  file?: string
  testid?: string
  uxid?: string
  tour?: string
  label?: string
  /** A button by the words on it. */
  button?: string
  /** A whole section of a panel, by the id it carries (data-section-id), its
   *  heading through its last row. */
  section?: string
  /** A part of the drawing tool (a library's, with no id of ours): its canvas,
   *  a tool of its bar, or its red. */
  sketch?: 'canvas' | 'rectangle' | 'red'
  /** A sample session's label: its card, or (with testid) a part of its card. */
  session?: string
  /** A line of a terminal that holds this text. */
  terminal?: string
  /** With `terminal`: the block from that line through the line that holds this
   *  text, as one part. */
  through?: string
  /** The test id of the frame the page is in; `uxid` names the part in it. */
  frame?: string
  /** A selector the search stays inside. */
  within?: string
  /** Only the elements holding this text. */
  text?: string
  dataValue?: string
  nth?: number
  /** The nearest element with a title, where the part has none of its own. */
  titled?: boolean
  /** Its words show whole: one the width cuts short or leaves out fails the walk. */
  uncut?: boolean
}

/** What must be true after an act (waited for, never slept for). `web`: the web
 *  page on screen in the session says these words. `snap`: Snap's page over the
 *  screen shows its picture, or is gone. */
export type WalkExpect =
  | { gone: PartRef }
  | { web: string }
  | { snap: 'shown' | 'gone' }
  | (PartRef & { value?: string; has?: string; attr?: [string, string] })

/** What the recorder does. `rest`: the pointer rests on the part. `wait`:
 *  nothing is done. `restart`: the app is closed as a person closes it, its
 *  question answered by a press, and started again on the same data. */
export type WalkActKind = 'press' | 'right-press' | 'rest' | 'type' | 'key' | 'wait' | 'drag' | 'scroll' | 'restart'

export interface WalkAct {
  do: WalkActKind
  target?: PartRef
  /** drag: where it ends. */
  to?: PartRef
  text?: string
  key?: string
  /** scroll: the wheel's movement, x and y. */
  by?: [number, number]
  /** Where in the target the pointer stops, as shares of its box. */
  at?: [number, number]
  /** drag: where in `to` it ends, as shares of its box; its middle without. */
  toAt?: [number, number]
  /** How the page's pointer stands at the part: by (beside it), at (on its
   *  corner), under, in (inside a field), type (at the end of a field). */
  aim?: 'by' | 'at' | 'under' | 'in' | 'type'
  expect?: WalkExpect | WalkExpect[]
  /** rest: the words the part's own title says when the pointer rests on it.
   *  The system draws them and no picture holds them, so the step's sentence
   *  names them. */
  tells?: string
  /** The pointer leaves the part before the picture after it is taken. */
  leave?: boolean
  /** The pointer and keys go to Snap's page over the screen; the parts named
   *  are the app's under it, which stand at the same places. */
  on?: 'snap'
  /** The picture of the pointer on the part waits until the part is lit. */
  lit?: boolean
}

export interface WalkStep {
  title: string
  says: string
  /** Words that find this step, beside its title and sentence. */
  words?: string
  /** Names of the feature's views, the first that fits the stage. */
  view: string[]
  /** The app goes to another screen here: the view goes with it at once. */
  cut?: boolean
  /** What the step rests on, when it is not what its last act says: a press
   *  rests on the press (the part lit), typing on the typed field, a choice on
   *  the open list with the chosen row lit, and everything else on the screen
   *  as it stands. `after`: rest on the screen after the act. */
  rest?: 'after'
  acts: WalkAct[]
  /** What is ringed at rest, one after the other; without it, the last act's
   *  target. A ring with a `view` moves the view there first. A ring `with`
   *  other parts goes round them all as one, their common frame: parts side by
   *  side or one under another, each at most 64 of the app's pixels from
   *  another of them (scripts/guide-walks/lib/boxes.cjs). */
  shows?: (PartRef & { view?: string; with?: PartRef[] })[]
  /** Parts whose text changes by itself (a clock, a figure of the runner):
   *  their change does not count as a change of the screen. */
  varies?: PartRef[]
  /** Feature map ids the step shows without pressing them. */
  map?: string[]
}

/** A named part of the window the stage looks at. `window`: all of it. */
export interface WalkView {
  parts: (PartRef | 'window')[]
  /** The largest and smallest size, of the real one (default 1.25 and 0.6). */
  max?: number
  min?: number
  /** Room round the parts, in the app's pixels (default 8). */
  pad?: number
}

/** The pages of the app (src/renderer/types/views.ts), the sessions aside. */
export const GUIDE_PAGE_NAMES = ['cloud-agents', 'logs', 'settings', 'insights', 'tokenomics', 'machines', 'vision', 'memory', 'accounts', 'help'] as const
export type GuidePageName = (typeof GUIDE_PAGE_NAMES)[number]
/** The tabs of Settings (SETTINGS_TAB_IDS, SettingsPage.tsx). */
export const GUIDE_SETTINGS_TABS = ['general', 'accounts', 'statusline', 'uifont', 'shortcuts', 'github', 'commands', 'hooks', 'about'] as const
export type GuideSettingsTabName = (typeof GUIDE_SETTINGS_TABS)[number]
/** The small windows a button of the guide may open. */
export const GUIDE_POPOVERS = ['sentinel', 'services'] as const
export type GuidePopoverName = (typeof GUIDE_POPOVERS)[number]

/** Where a feature's button goes: the thing itself. */
export type GuideOpens =
  | { page: GuidePageName }
  | { settings: GuideSettingsTabName }
  | { popover: GuidePopoverName }
  /** A part of the sidebar. */
  | { sidebar: PartRef }
  /** A part of the session in front ('terminal': its terminal). With no session, New. */
  | { session: PartRef | 'terminal' }
  /** The guide's own field. */
  | { ask: true }

export interface Walk {
  name: string
  group: GuideGroup
  line: string
  button: { label: string; opens: GuideOpens }
  /** Words that find the feature. */
  words?: string
  /** What a reader of the recordings should know about their data; shown nowhere. */
  note?: string
  /** For the setup's page of the guide: the version the feature came with, and its words there. */
  since?: string
  small?: string
  /** The sample state the walk starts from (scripts/guide-walks): what each
   *  session is doing, and what is done before the first step, not shown. */
  sample?: {
    states?: Record<string, 'working' | 'needs-you' | 'idle'>
    setup?: WalkAct[]
    /** The recorded page gets a time zone of its own, in which the sample's
     *  reset times are short (scripts/guide-walks/lib/clock.cjs). The app's
     *  main process keeps the runner's clock, so only a walk that shows no day
     *  or time of the main process asks. */
    zone?: boolean
    /** The app is started at the screen's own scale, not the pictures': Snap
     *  matches the screen to the app's only there. */
    ownScale?: boolean
  }
  views?: Record<string, WalkView>
  steps: WalkStep[]
}
