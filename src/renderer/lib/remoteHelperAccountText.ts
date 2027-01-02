// src/renderer/lib/remoteHelperAccountText.ts
/**
 * What a tab through the session helper on another machine says when it
 * cannot name its account, or show its per-model weekly bars and extra usage
 * (2.1.3-beta.19 section 3), by main's fixed reason
 * (StatuslineData.remoteAccountNotShown, .remoteUsageNotShown). Plain words;
 * never an empty or zero bar.
 */
import type { ProviderId, RemoteAccountNotShown, RemoteUsageNotShown } from '../../shared/types'
import { tryGetRendererProvider } from '../providers/core'

/** The header's account pill when the tab's start named no account. */
export const REMOTE_ACCOUNT_NOT_SHOWN_LABEL = 'Account not available'

export const REMOTE_ACCOUNT_NOT_SHOWN_TITLE: Readonly<Record<RemoteAccountNotShown, string>> = {
  'no-account': 'This tab runs through the session helper on its machine. Claude Code there names no account in its ~/.claude.json (for example, it is not signed in, or it signed in with a token), so none is shown.',
  'not-read': 'This tab runs through the session helper on its machine. The helper there did not answer the account read, so no account is shown. Press Check on the Machines page.',
  'other-account': 'This tab runs through the session helper on its machine. The session it attached to was started on another account than the one named there now, so none is shown.',
}

/** The strip's note in place of the per-model weekly bars and extra usage:
 *  one short label (2.1.3-beta.19 text smoke #36: a long one did not fit at
 *  1280 px), its reason in the title. */
export const REMOTE_USAGE_NOT_SHOWN_TEXT: Readonly<Record<RemoteUsageNotShown, { label: string; title: string }>> = {
  'own-sign-in': {
    label: 'Model limits: not available',
    title: 'Not available: this machine uses its own sign-in. This computer does not hold the account this tab runs as.',
  },
  'no-reading': {
    label: 'Model limits: not available',
    title: 'Not available: this computer holds the account this tab runs as, and has no usage reading of it yet. The tab shows its own 5-hour and weekly figures from its next status line update.',
  },
}

/** The note's label and title for a tab of `provider` (an unset provider is
 *  Claude Code's): its package's own words where the ones above do not hold
 *  for it (Codex's), else REMOTE_USAGE_NOT_SHOWN_TEXT's. */
export function remoteUsageNotShownText(why: RemoteUsageNotShown, provider: ProviderId | undefined): { label: string; title: string } | undefined {
  return (provider ? tryGetRendererProvider(provider)?.remoteUsageWords?.[why] : undefined) ?? REMOTE_USAGE_NOT_SHOWN_TEXT[why]
}
