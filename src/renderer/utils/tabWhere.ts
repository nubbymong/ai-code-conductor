// Where a tab runs, as the dialogs that name it read it: its harness (the
// CLI's provider, or a plain terminal) and its machine by the machine's own
// name. Shared by the Close the app / Update and restart dialog
// (components/KeepRunningDialog.tsx, its chips) and the dialog parts of the
// approved "Notices and dialogs" mockup v1 (components/ui/NoticeDialogParts.tsx,
// the where-chip), so a ui/ part does not import from a feature component.
import { machineLabel, sessionMachine, type HostMachineRef } from './hostAccounts'
import type { CloseDialogTab } from './closeDialogText'
import type { IdentityColorKey } from '../../shared/identity-colors'
import { assistantName } from '../provider-names'
import { DEFAULT_PROVIDER_ID, isProviderId, unknownAssistantName, unknownAssistantOf, type ProviderId } from '../../shared/providers/ids'

/** The words these helpers give: this computer, and a plain terminal. */
export const TAB_WHERE_WORDS = Object.freeze({
  local: 'Local',
  terminal: 'Terminal',
})

/** A tab as a dialog reads it once, when it opens: the session store's
 *  record (its name, colour, harness and machine). */
export type WhereTab = CloseDialogTab & {
  provider?: ProviderId
  label?: string
  customName?: string
  color?: string
  identityColorKey?: IdentityColorKey
  remoteDid?: string
  sshConfig?: { detachable?: boolean; host?: string; port?: number; username?: string }
}

/** A chip's harness: its CLI's (a provider id), or a plain terminal. */
export type ChipHarness = { kind: 'cli'; provider: ProviderId } | { kind: 'terminal' }

export function tabHarness(t: WhereTab): ChipHarness {
  return t.shellOnly ? { kind: 'terminal' } : { kind: 'cli', provider: t.provider ?? DEFAULT_PROVIDER_ID }
}

/** The harness as words (its title and label). An assistant this version does not have keeps its own name, as on its card: never one this version has. */
export function harnessName(h: ChipHarness): string {
  if (h.kind === 'terminal') return TAB_WHERE_WORDS.terminal
  const unknown = unknownAssistantOf(h.provider)
  return unknown !== undefined ? unknownAssistantName(unknown) : assistantName(isProviderId(h.provider) ? h.provider : DEFAULT_PROVIDER_ID)
}

/** The machine a tab runs on, by the machine's own name (carry-notes: never
 *  a session's or a config's): Local; else the added machine's name, as
 *  every surface names it (machineLabel: its host's own name, or the one the
 *  user gave it); else, for a machine not added, the address its SSH config
 *  reaches. `here`: what this computer is called where a caller says it
 *  otherwise (a session chip says This computer). */
export function tabMachine(t: WhereTab, machines: readonly HostMachineRef[], here: string = TAB_WHERE_WORDS.local): string {
  if (t.sessionType === 'local') return here
  const ssh = t.sshConfig
  const m = ssh?.host ? sessionMachine({ ...(t.remoteDid ? { remoteDid: t.remoteDid } : {}), sshConfig: { host: ssh.host, port: ssh.port ?? 22, username: ssh.username ?? '' } }, machines) : undefined
  return (m ? machineLabel(m) : '') || ssh?.host?.trim() || 'SSH'
}
