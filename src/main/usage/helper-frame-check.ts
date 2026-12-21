/**
 * 2.1.3-beta.42 (PARI42 PR 5, D36): the checks a helper tab's frame passes before its windows are filed as its account's live
 * reading, as ONE function handed the account's held reading, so the usage source of every provider whose tab reports windows files
 * under the same rules (Claude Code's: usage/account-usage.ts recordHelperTabUsage; the second assistant's: its package's source).
 *
 * One account has one reset per live window (reset-agreement.ts), so:
 *  - a frame whose 5-hour or weekly window resets more than a few minutes from the same window of the held reading, both still
 *    ahead, is another account's (the tab's first frames after its CLI there signed in as another account): the whole frame is
 *    refused;
 *  - a tab that attached to a kept session with no launch kept for it (remote-helper/tab-launch-account.ts filesOnAgreement) files
 *    a frame only when it agrees with the held reading (a window both carry, both resets ahead, within a few minutes of each
 *    other); with nothing to compare, nothing is filed. The first frame that agrees files, and the tab's frames are filed as any
 *    other's from then on.
 *
 * `held` is the held reading's windows under the two checked keys (reset-agreement.ts CHECKED_WINDOW_KEYS): a provider whose own
 * keys differ maps them first. Pure apart from the tab's filing switch; the caller does the filing and the log.
 */
import type { UsageBucket } from '../../shared/usage-types'
import { filesOnAgreement, setFilesOnAgreement } from '../remote-helper/tab-launch-account'
import { windowsAgainstHeld } from './reset-agreement'

/**
 * Whether the tab's frame may be filed under its account: true to file it. A refusal is told to `refused` with its reason (never an
 * email or a figure). `frame` has at least one window.
 */
export function helperFrameMayBeFiled(tabId: string, frame: readonly UsageBucket[], held: readonly UsageBucket[] | undefined, now: number, refused: (why: string) => void): boolean {
  const verdict = windowsAgainstHeld(frame, held, now)
  if (verdict === 'contradicts') {
    refused(`its windows reset at other times than the ${frame.length === 1 ? 'window' : 'windows'} held for it`)
    return false
  }
  if (filesOnAgreement(tabId)) {
    if (verdict !== 'agrees') {
      refused('it attached to a session with no launch kept for it, and no window agrees with the reading held for it')
      return false
    }
    setFilesOnAgreement(tabId, false)
  }
  return true
}
