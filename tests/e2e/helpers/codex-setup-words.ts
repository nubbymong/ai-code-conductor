/**
 * The words tests/e2e/codex-setup-rows.spec.ts looks for, each read at test
 * time from the source that says it (src), so the app cannot change one while
 * the check goes on looking for the old one: a wording that is no longer where
 * it was throws here, naming the file. No Playwright and no app, so
 * tests/unit/e2e-codex-setup-judges.test.ts reads them all too.
 */
import fs from 'fs'
import path from 'path'
import { providerOffMessage, refusedTabText } from '../../../src/shared/providers/launch-refusal'

const SRC = path.resolve(__dirname, '../../../src')

/** The first group of `pattern` in a source file; throws when the file no longer says it there. */
function said(file: string, pattern: RegExp): string {
  const found = pattern.exec(fs.readFileSync(path.join(SRC, file), 'utf8'))?.[1]
  if (!found) throw new Error(`src/${file} no longer says what this check looks for (${pattern})`)
  return found
}

export interface SetupWords {
  /** The Accounts switch of the last assistant that is on, pressed off. */
  lastAssistant: string
  /** What the switch of a Codex never asked about reads. */
  notSetUp: string
  /** The tag and the hover of a saved config while Codex is off. */
  offTag: string
  offTitle: string
  /** What a restored tab reads while Codex is off. */
  offTab: string
  /** The editor's state while this computer's own sign-in is not confirmed. */
  confirmState: string
  /** What the Account menu adds to a sign-in that is confirmed at each start. */
  confirmAtStart: string
  /** The confirm: its title's word, its buttons, and what it says of the account. */
  askStart: string
  askCancel: string
  askState: string
  /** How long a new confirm ignores a press. */
  askArmMs: number
  /** What the app calls this computer's own Codex sign-in. */
  ownName: string
  /** What a tab reads after its start was not confirmed. */
  notConfirmed: string
}

export function setupWords(): SetupWords {
  const gate = 'renderer/hooks/useLaunchConfig.ts'
  const confirm = 'renderer/components/LaunchAckConfirm.tsx'
  return {
    lastAssistant: said('renderer/components/settings/accounts/ProvidersCard.tsx', /r\.code === 'last-provider'\) setError\('([^']+)'\)/),
    notSetUp: said('renderer/components/settings/accounts/ProvidersCard.tsx', /\{unset \? '([^']+)' : on \? 'On' : 'Off'\}/),
    // The tag is built from the assistant's name: "<name> off".
    offTag: `Codex ${said(gate, /preference === 'off' \|\| absent === 'on' \? `\$\{name\} ([^`$]+)`/)}`,
    offTitle: providerOffMessage('Codex', said(gate, /CODEX_OFF_LAUNCH_REASON = providerOffMessage\('Codex', '([^']+)'\)/)),
    offTab: refusedTabText({ message: providerOffMessage('Codex') }),
    confirmState: said('renderer/components/config-editor/AccountField.tsx', /askAck && !acked\) \{ shown = \{ row: 'field-account', word: '([^']+)'/),
    confirmAtStart: said('renderer/utils/launchAccount.ts', /launchNeedsAcknowledgement\(a\) \? `\$\{name\} - ([^`]+)`/),
    askStart: said(confirm, /^\s+start: '([^']+)',\r?$/m),
    askCancel: said(confirm, /^\s+cancel: '([^']+)',\r?$/m),
    askState: said(confirm, /^\s+retiring: '([^']+)',\r?$/m),
    askArmMs: Number(said(confirm, /LAUNCH_ACK_ARM_MS = (\d+)/)),
    ownName: `${said('renderer/stores/providerAccountsStore.ts', /: `([^`$]+)\$\{p\.displayName\}`\r?\n\}/)}Codex`,
    notConfirmed: said('renderer/components/TerminalView.tsx', /settleOwnStart\('nothing-started', '(Not started: the launch was not confirmed\.[^']*)'\)/),
  }
}
