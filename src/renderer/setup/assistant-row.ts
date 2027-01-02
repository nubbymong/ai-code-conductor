// One row of the setup's page of assistants, from what main has answered and what runs for it (2.1.3-beta.45, the
// approved drawing). Pure: no store, no channel. The same rule for every package; a difference between two assistants is
// a field of its package.
import type { InstallRecipeView, PathHintView, ProviderInstallationView, SignInMethod } from '../../shared/providers'
import { SIGN_IN_METHODS } from '../../shared/providers'
import type { AssistantRunOutcome } from '../../shared/first-setup'
import { pathHintText } from '../onboarding/PathHintNotice'

export type AccountFact =
  | { kind: 'none' }
  /** Switched off, so its account was never read: nothing is said of who is signed in. */
  | { kind: 'unread' }
  /** Its program was asked and could not tell. */
  | { kind: 'untold' }
  | { kind: 'checking' }
  /** name null: signed in, and the account was not read. */
  | { kind: 'signed-in'; name: string | null }

export interface RowFacts {
  name: string
  installation?: ProviderInstallationView
  /** This page's own look for the program has answered. */
  looked: boolean
  pathHint?: PathHintView
  /** The install and the update the app may run, as main lists them. */
  recipe?: InstallRecipeView
  updateRecipe?: InstallRecipeView
  run: null | { purpose: 'install' | 'update' }
  ran: null | { purpose: 'install' | 'update'; outcome: AssistantRunOutcome }
  /** The lines the run has printed. */
  lines: string[]
  adding: boolean
  /** The person pressed Sign in here. */
  signAsked?: boolean
  signing: boolean
  /** The addresses the sign-in's program printed. */
  signInLines: string[]
  /** A sign-in was started here and did not finish. */
  signInEnded: boolean
  account: AccountFact
  /** A refusal or a failure to say on the row, in main's or the app's own words. */
  problem?: string
  /** This computer runs Windows: its shell prints where in a command an error stands. */
  windows?: boolean
}

export type RowState = 'looking' | 'unchecked' | 'missing' | 'installing' | 'failed' | 'nopath' | 'adding' | 'update' | 'updating' | 'signin' | 'signing-in' | 'ready'
export type RowDo = 'install' | 'update' | 'add-path' | 'sign-in' | 'look'

/** The states in which something of the assistant runs: an install, an update, its PATH being added, a sign-in. */
const UNDER_WAY: readonly RowState[] = ['installing', 'updating', 'adding', 'signing-in']
export const underWayIds = <Id,>(rows: ReadonlyArray<{ id: Id; view: { state: RowState } }>): Set<Id> => new Set(rows.filter((r) => UNDER_WAY.includes(r.view.state)).map((r) => r.id))

/** The states in which no look has answered: it still runs, or it could not be done. */
const UNANSWERED: readonly RowState[] = ['looking', 'unchecked']
/** The assistants that have not answered, a look that failed among them: nothing is switched off on one of these. */
export const unansweredIds = <Id,>(rows: ReadonlyArray<{ id: Id; view: { state: RowState }; lookFailed?: boolean }>): Set<Id> =>
  new Set(rows.filter((r) => r.lookFailed === true || UNANSWERED.includes(r.view.state)).map((r) => r.id))

/** Of Windows PowerShell's error report: a line that opens with a plus sign (the command, the marks under it, and the
 *  category and id of the error). */
const PLUS_LINE = /^\s*\+(\s|$)/
/** The line above those: it ends with a line number and a column number, in any language. */
const AT_LINE = /:\s*\d+\D*:\s*\d+$/

/**
 * What a failed install printed on Windows without the lines that only say where in the command the error stands: the
 * At line, and the lines that open with a plus sign, with what was wrapped off them. The error's own words stay whole.
 * The rule goes by the form of a line, never by a translated word, and where nothing would be left the lines stay as
 * they came.
 */
export function withoutPositionLines(lines: string[]): string[] {
  /** The indent of what was wrapped off the plus line just left out (one less than its own); 0 for none. */
  let wrapped = 0
  const kept = lines.filter((line, i) => {
    const indent = line.length - line.trimStart().length
    if (PLUS_LINE.test(line)) { wrapped = Math.max(0, indent - 1); return false }
    if (wrapped > 0 && indent === wrapped) return false
    wrapped = 0
    return !(AT_LINE.test(line) && PLUS_LINE.test(lines[i + 1] ?? ''))
  })
  return kept.length > 0 ? kept : lines
}

export interface RowView {
  state: RowState
  /** The version, or the word for not installed. */
  f1: string
  /** Who is signed in, or why not ready. */
  f2: string
  action?: { word: string; do: RowDo; busy: boolean }
  note?: string
  /** A second note under the first (a restart that may help). */
  extra?: string
  command?: string
  lines: string[]
  /** The progress line, and what stops it when something can. */
  bar?: { stopWord?: 'Stop' | 'Cancel' }
  /** The package's other ways to sign in, offered under the row. */
  otherWays: SignInMethod[]
  /** The program is there, though who is signed in could not be told. */
  found?: true
  /** A quiet Sign in under the row, beside what its button does: the first setup alone draws it, so a check that keeps
   *  not telling never holds its page. */
  signInLink?: true
}

export const SIGNING_IN_NOTE = 'Your browser is open. Finish signing in there.'
export const SIGN_IN_ENDED_NOTE = 'Sign-in was not finished. Press Sign in to try again.'
export const failedNote = (name: string) => `The install did not finish, and ${name} is not on this computer. The line below says why.`
export const notUpdatedNote = (name: string, version: string) => `${name} was not updated. Version ${version} is still installed.`
export const notOnPathNote = (name: string, folder: string) => `${name} is in ${folder}, which is not on your PATH. Add to PATH adds that one folder for your Windows account.`

/** What a press of the row's button will do, said before it is pressed: the site, the script and the one PATH change. */
export function runNote(recipe: InstallRecipeView, purpose: 'install' | 'update'): string {
  const verb = purpose === 'update' ? 'Update' : 'Install'
  if (!recipe.downloadsFrom) return `${verb} runs:`
  return `${verb} downloads a script from ${recipe.downloadsFrom}${recipe.addsFolderToPath ? ', runs it, and adds its folder to your PATH:' : ' and runs it:'}`
}

/** The package's sign-in ways other than the browser, for a computer whose browser cannot be used. */
export function otherSignInWays(p: ProviderInstallationView | undefined): SignInMethod[] {
  if (!p?.managedAccounts) return []
  return SIGN_IN_METHODS.filter((m) => m !== 'browser' && p.signInMethods[m]?.enabled)
}

const notLooked = (version: string): RowView => ({ state: 'looking', f1: version, f2: '', lines: [], otherWays: [] })

export function rowView(f: RowFacts): RowView {
  const v = f.installation
  const version = v?.version ?? ''
  const view = (r: Omit<RowView, 'lines' | 'otherWays'> & Partial<Pick<RowView, 'lines' | 'otherWays'>>): RowView => ({ lines: [], otherWays: [], ...r, ...(f.problem ? { note: f.problem } : {}) })
  const addingPath = f.pathHint?.kind === 'add-to-path' ? notOnPathNote(f.name, f.pathHint.folder) : undefined

  if (f.adding) return view({ state: 'adding', f1: version, f2: 'Not on your PATH', action: { word: 'Adding', do: 'add-path', busy: true }, note: addingPath, bar: {} })
  if (f.signing) {
    return view({ state: 'signing-in', f1: version, f2: 'Not signed in', action: { word: 'Signing in', do: 'sign-in', busy: true }, note: SIGNING_IN_NOTE, lines: f.signInLines.slice(-1), bar: { stopWord: 'Cancel' }, otherWays: otherSignInWays(v) })
  }
  if (f.run) {
    const recipe = f.run.purpose === 'update' ? f.updateRecipe : f.recipe
    const update = f.run.purpose === 'update'
    return view({
      state: update ? 'updating' : 'installing', f1: update ? version : '', f2: '',
      action: { word: update ? 'Updating' : 'Installing', do: f.run.purpose, busy: true },
      note: recipe ? runNote(recipe, f.run.purpose) : undefined, command: recipe?.displayCommand, lines: f.lines, bar: { stopWord: 'Stop' },
    })
  }

  if (!v || v.discoveryState === 'unchecked') {
    // A look that answered with nothing, or did not answer at all: the row says so and can look again.
    return f.looked ? view({ state: 'unchecked', f1: 'Could not be checked', f2: '', action: { word: 'Try again', do: 'look', busy: false } }) : notLooked('')
  }
  if (v.discoveryState !== 'found') {
    if (!f.looked) return notLooked('')
    if (f.pathHint?.kind === 'add-to-path') {
      return view({ state: 'nopath', f1: version, f2: 'Not on your PATH', action: { word: 'Add to PATH', do: 'add-path', busy: false }, note: addingPath })
    }
    const recipe = f.recipe
    const extra = f.pathHint?.kind === 'restart' ? pathHintText(f.pathHint, f.name) : undefined
    if (f.ran?.purpose === 'install' && f.ran.outcome === 'not-found' && recipe) {
      return view({ state: 'failed', f1: 'Not installed', f2: '', action: { word: 'Try again', do: 'install', busy: false }, note: failedNote(f.name), extra, command: recipe.displayCommand, lines: f.windows ? withoutPositionLines(f.lines) : f.lines })
    }
    const said = v.discoveryState === 'invalid' ? 'Did not run' : v.discoveryState === 'error' ? 'Could not be checked' : 'Not installed'
    return view({
      state: v.discoveryState === 'error' ? 'unchecked' : 'missing', f1: said, f2: '',
      ...(recipe ? { action: { word: 'Install', do: 'install' as const, busy: false }, note: runNote(recipe, 'install'), command: recipe.displayCommand } : {}),
      extra,
    })
  }

  if (v.compatibility !== 'supported' && v.compatibility !== 'too-new') {
    const why = v.compatibility === 'too-old' ? 'Too old for this app' : v.compatibility === 'unsupported' ? 'Not supported by this app' : 'Version not read'
    const recipe = f.updateRecipe
    const stayed = f.ran?.purpose === 'update' && f.ran.outcome === 'not-updated'
    return view({
      state: 'update', f1: version, f2: why,
      ...(recipe ? { action: { word: 'Update', do: 'update' as const, busy: false }, command: recipe.displayCommand } : {}),
      note: stayed ? notUpdatedNote(f.name, version) : recipe ? runNote(recipe, 'update') : undefined,
      lines: stayed ? f.lines : [],
    })
  }

  if (f.account.kind === 'checking') return notLooked(version)
  if (f.account.kind === 'signed-in') {
    return { state: 'ready', f1: version, f2: f.account.name ? `Signed in as ${f.account.name}` : 'Signed in, account not checked', lines: [], otherWays: [] }
  }
  // A check that could not answer is not "Not signed in": it asks for no sign-in unless the person has pressed Sign in.
  const untold = f.account.kind === 'untold'
  if (untold && !f.signAsked) return view({ state: 'unchecked', f1: version, f2: 'Could not be checked', found: true, action: { word: 'Try again', do: 'look', busy: false }, signInLink: true })
  return view({
    state: 'signin', f1: version, f2: f.account.kind === 'unread' ? '' : untold ? 'Could not be checked' : 'Not signed in', action: { word: 'Sign in', do: 'sign-in', busy: false },
    note: f.signInEnded ? SIGN_IN_ENDED_NOTE : undefined,
    otherWays: f.signInEnded ? otherSignInWays(v) : [],
  })
}
