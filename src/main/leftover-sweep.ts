/**
 * WHAT THE START REMOVES (2.1.3-beta.43, SWEP43), so that what the app leaves on the disk stops growing. Each place by an exact
 * name and an age, through leftover-files.ts, after the window has drawn:
 *
 *   - in each account home the app made (its two roots): the unfinished writes a provider's program left there, a day old
 *     (ProviderPackage.homeLeftovers names them);
 *   - in CONFIG and the channels folder: the copies set aside because they could not be read, 30 days old by the time in the name;
 *   - the `skills` folder of the resources folder, which older builds and installers made and nothing reads, only when empty.
 *
 * Nothing else. In particular never what an assistant keeps for itself in a home (conversations, file history and the rest): going
 * back in a conversation needs them, and how long they are kept is the program's own setting.
 */
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { getProfilesRoot, getSessionHomesRoot } from './account-profiles'
import { channelsDir } from './channel-storage'
import { getConfigDir } from './config-manager'
import { logInfo, logWarn } from './debug-logger'
import { getResourcesDirectory } from './ipc/setup-handlers'
import { isRealFolder, removeEmptyFolder, removeLeftoverFiles, type LeftoverRule } from './leftover-files'
import { homeLeftoverNames } from './providers'

const DAY_MS = 86_400_000
const HOME_LEFT_AFTER_MS = DAY_MS
const SET_ASIDE_KEPT_MS = 30 * DAY_MS
/** No copy of this app's was set aside before this: a smaller number in a name is not a time. */
const FIRST_PLAUSIBLE_MS = Date.UTC(2020, 0, 1)

/** A copy set aside, by a name whose first group is when (milliseconds). */
function setAside(name: RegExp): LeftoverRule {
  const leftAt = (file: string): number | null => {
    const at = Number(name.exec(file)?.[1])
    return at >= FIRST_PLAUSIBLE_MS ? at : null
  }
  return { name, olderThanMs: SET_ASIDE_KEPT_MS, leftAt }
}

/** `<saved file>.json.corrupt-<ms>` (config-manager.ts, session-state.ts). */
const SAVED_SET_ASIDE = setAside(/^[A-Za-z0-9][A-Za-z0-9_-]*\.json\.corrupt-(\d{13})$/)
/** `<channel file>.json.corrupt-<ms>[-<8 hex>]` (channel-storage.ts). Not the copies of a web sign-in's records
 *  (`*-web-sessions.json`): while one is there a start clears no sign-in (channel-storage.ts quarantinedCopyOf), so it stays
 *  until the user removes it. */
const CHANNEL_SET_ASIDE = setAside(/^(?![A-Za-z0-9_-]*-web-sessions\.json\.)[A-Za-z0-9][A-Za-z0-9_-]*\.json\.corrupt-(\d{13})(?:-[0-9a-f]{8})?$/)

export interface SweepResult {
  files: number
  folders: number
  failed: number
}

export async function sweepLeftovers(now: number = Date.now()): Promise<SweepResult> {
  const sum: SweepResult = { files: 0, folders: 0, failed: 0 }
  const clean = async (folder: string, rules: readonly LeftoverRule[]): Promise<void> => {
    try {
      const { removed, failed } = await removeLeftoverFiles(folder, rules, now)
      sum.files += removed
      sum.failed += failed
    } catch {
      sum.failed++
    }
  }

  const homeRules = homeLeftoverNames().map((name) => ({ name, olderThanMs: HOME_LEFT_AFTER_MS }))
  for (const root of [getProfilesRoot(), getSessionHomesRoot()]) {
    if (!(await isRealFolder(root))) continue
    const homes = await readdir(root, { withFileTypes: true }).catch(() => { sum.failed++; return [] })
    // A real folder only: a link is not a home the app made.
    for (const home of homes) if (home.isDirectory()) await clean(join(root, home.name), homeRules)
  }
  await clean(getConfigDir(), [SAVED_SET_ASIDE])
  await clean(channelsDir(), [CHANNEL_SET_ASIDE])
  const skills = await removeEmptyFolder(join(getResourcesDirectory(), 'skills'))
  if (skills === 'removed') sum.folders++
  else if (skills === 'failed') sum.failed++

  if (sum.files || sum.folders || sum.failed) {
    const line = `[leftovers] removed ${sum.files} files and ${sum.folders} empty folders`
    if (sum.failed) logWarn(`${line}; ${sum.failed} could not be removed and are tried again at the next start`)
    else logInfo(line)
  }
  return sum
}

/** The window has drawn: remove what is left over. Never holds anything up. */
export function startLeftoverSweep(): void {
  void sweepLeftovers().catch((err) => logWarn(`[leftovers] the clean-up failed: ${String(err)}`))
}
