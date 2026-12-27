// What the picture of page 1 shows (2.1.3-beta.45): the approved drawing's example names, never a person's own. The two model names and the effort
// words are read from the app's own list (resources/model-registry.json), and the second assistant is the list's own next entry, so the picture names
// nothing this version does not have.
import registry from '../../../../resources/model-registry.json'
import { familyProvider } from '../../../shared/model-registry'
import { DEFAULT_PROVIDER_ID, PROVIDER_IDS, type ProviderId } from '../../../shared/providers/ids'
import type { CardConn, CardState } from '../../components/sidebar/Badges'

interface ListedModel { id: string; label?: string; family?: string; aliases?: string[] }
const MODELS = registry.models as readonly ListedModel[]
const EFFORTS = registry.effortLevels as ReadonlyArray<{ value: string; label: string }>

/** The app's default assistant, and the next of its list. */
export const MAIN: ProviderId = DEFAULT_PROVIDER_ID
export const OTHER: ProviderId = PROVIDER_IDS.find((p) => p !== MAIN) ?? MAIN

const of = (provider: string, alias?: string): string => {
  const m = MODELS.find((x) => familyProvider(x.family) === provider && (alias === undefined || (x.aliases ?? []).includes(alias)))
  return m?.label ?? m?.id ?? ''
}
/** The model each demo session runs: the list's current large model of the first assistant, and the first model of the other. */
export const MODEL: Readonly<Record<string, string>> = { [MAIN]: of(MAIN, 'opus'), [OTHER]: of(OTHER) }
const effort = (value: string): string => EFFORTS.find((e) => e.value === value)?.label ?? value
export const EFFORT = { high: effort('high'), medium: effort('medium') }

export const COMPUTER = 'STUDIO-PC'
/** The same on a Mac, as its own drawing names it. */
export const MAC_COMPUTER = "Jane's MacBook Pro"
export const ACCOUNT = { name: 'jane@example.com', color: '#5ec9a4' }
export const MACHINE = 'build-server'
export const SAVED = 10

export interface DemoCard {
  id: string
  name: string
  color: string
  state: CardState
  conn: CardConn
  /** Drawn on the machine, and not on this computer. */
  far: boolean
  /** Local, or the machine's name. */
  machine: string
  percent: number
  harness: string
  effort?: string
  /** Only the view of the other assistant has it. */
  only?: 'away'
}

const local = (id: string, name: string, color: string, state: CardState, percent: number): DemoCard => ({ id, name, color, state, conn: 'local', far: false, machine: 'Local', percent, harness: MAIN, effort: 'high' })
const remote = (id: string, name: string, color: string, state: CardState, percent: number): DemoCard => ({ id, name, color, state, conn: 'helper', far: true, machine: MACHINE, percent, harness: MAIN, effort: 'high' })

export const CARDS: readonly DemoCard[] = [
  local('checkout', 'Checkout flow', '#c071e0', 'waiting', 38),
  { ...remote('notes', 'Release notes', '#74b2f5', 'working', 24), harness: OTHER, effort: undefined, only: 'away' },
  local('api', 'API tests', '#6ea8fe', 'working', 61),
  local('docs', 'Docs site', '#e8915c', 'idle', 12),
  local('billing', 'Billing export', '#5ec9a4', 'idle', 74),
  remote('search', 'Search index', '#9a8cf0', 'working', 47),
  remote('deploy', 'Deploy scripts', '#ecc14e', 'idle', 20),
]

/** The conversation of Checkout flow, as its terminal shows it, and the question it waits on. */
export const CHECKOUT_LINES: readonly string[] = [
  '> make the discount step read the cart once', '',
  '\u25CF Read src/checkout/discount.ts', '\u25CF The step read the cart in three places.', '\u25CF Edited src/checkout/discount.ts', '\u25CF Edited src/checkout/cart.ts',
  '\u25CF Ran the tests: 14 pass', '', '\u25CF The discount step reads the cart once now. 14 tests pass.', '',
]
export const QUESTION = { ask: 'The old coupon field is still in the form. Remove it too?', pick: '> 1. Yes', other: '  2. No, keep it', hint: 'Enter to choose' }

/** The conversation of Release notes. */
export const NOTES_LINES: readonly string[] = [
  '\u203A write the release notes for 4.2 from the merged changes', '',
  '\u2022 Read 31 merged changes since 4.1.', '\u2022 Wrote RELEASE-4.2.md: 9 changes named, 22 under Fixes.', '',
  '\u203A check that every link in it opens', '',
]
export const NOTES_WORKING = '\u2022 Checking 14 links\u2026 (1m 12s \u00B7 esc to interrupt)'

export const SWITCH_FREE = [
  { name: 'side@example.com', colour: '#59b6d9', used: 4, hours: 151 },
  { name: 'work@example.com', colour: '#e8915c', used: 18, hours: 96 },
]
export const SWITCH_USED = [{ name: ACCOUNT.name, role: 'Primary', colour: ACCOUNT.color, used: 41, hours: 67, current: true }]
