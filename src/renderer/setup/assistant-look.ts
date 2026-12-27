// One assistant's row as its card on page 2 takes it (2.1.3-beta.45): the same row the first install shows (assistant-row.ts), said in the card's
// places. Nothing is decided here that the row does not say: what a press will run, what it printed and what else can be tried all stay on the card.
import { methodCopy } from '../components/settings/accounts/AddProviderAccountDialog'
import { tryGetRendererProvider } from '../providers/core'
import type { TerminalConfig } from '../stores/configStore'
import type { ProviderInstallationView } from '../../shared/providers'
import { sessionLook } from './machine-look'
import { TOO_OLD_FOR_TWO, codingAssistant, usesIt } from './update-words'
import type { AssistantRowModel } from './useAssistants'
import type { AssistantLook } from './look/types'

export interface AssistantFacts {
  /** The first saved config on this computer that uses it. */
  user?: TerminalConfig
  provider?: ProviderInstallationView
  /** It has two accounts or more. */
  severalAccounts: boolean
  theme: 'dark' | 'light'
}

export function assistantLook(row: AssistantRowModel, f: AssistantFacts): AssistantLook {
  const view = row.view
  const rest = view.state !== 'ready' && f.user ? usesIt(f.user.label) : row.publisher ? codingAssistant(row.publisher) : ''
  // A program that is too old says for what, where only several accounts need the newer one.
  const fact = view.state === 'update' && f.severalAccounts && (tryGetRendererProvider(row.id)?.versionFloorFromAccounts ?? 0) > 1 ? TOO_OLD_FOR_TWO : view.f2
  const running = !!view.bar
  const signing = view.state === 'signing-in'
  // Before a press: what it will run is said under the row, with its command.
  const beforePress = !running && !!view.command && view.lines.length === 0 && view.state !== 'failed'
  const line = signing ? view.note ?? rest : running ? view.lines.at(-1) ?? rest : beforePress ? rest : view.note ?? rest
  const prints = !running || signing
  const provider = f.provider
  return {
    id: row.id,
    line,
    version: view.f1 || undefined,
    fact: fact || undefined,
    uses: f.user ? { name: f.user.label, color: sessionLook({ id: f.user.id, label: f.user.label }, f.user, f.theme).color } : undefined,
    action: view.action ? { word: view.action.word, busy: view.action.busy, stop: view.bar?.stopWord } : undefined,
    // A sign-in is the person's own to finish: there is no figure for how far it is.
    progress: running && !signing ? view.lines.length / (view.lines.length + 3) : undefined,
    done: view.state === 'ready',
    notes: [beforePress ? view.note : undefined, view.extra].filter((n): n is string => !!n),
    command: prints ? view.command : undefined,
    lines: prints && view.lines.length > 0 ? view.lines : undefined,
    ways: provider ? view.otherWays.map((m) => ({ id: m, title: methodCopy(provider, m).title })) : undefined,
  }
}
