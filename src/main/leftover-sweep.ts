/**
 * WHAT THE START REMOVES (2.1.3-beta.43, SWEP43), so that what the app leaves on the disk stops growing. Each place by an exact
 * name and an age, through leftover-files.ts, after the window has drawn:
 *
 *   - in each account home the app made (its two roots): the unfinished writes a provider's program left there
 *     (ProviderPackage.homeLeftovers names them), 30 days old;
 *   - in CONFIG and the channels folder: the copies set aside because they could not be read, 30 days old by the time in the name;
 *   - the `skills` folder of the resources folder, which older builds and installers made and nothing reads, only when empty;
 *   - in the system's temp folder: a configuration file the app wrote for one ssh and did not remove (remote-helper/
 *     ssh-user-file.ts), with its folder, a day old.
 *
 * Nothing else. In particular never what an assistant keeps for itself in a home (conversations, file history and the rest): going
 * back in a conversation needs them, and how long they are kept is the program's own setting.
 */
import { lstat, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { getProfilesRoot, getSessionHomesRoot } from './account-profiles'
import { channelsDir } from './channel-storage'
import { getConfigDir } from './config-manager'
import { logInfo, logWarn } from './debug-logger'
import { getResourcesDirectory } from './ipc/setup-handlers'
import { isRealFolder, removeEmptyFolder, removeLeftoverFiles, type LeftoverRule } from './leftover-files'
import { homeLeftoverNames } from './providers'
import { SSH_USER_DIR_RE } from './remote-helper/ssh-user-file'

/** How long every file this module removes is kept. A copy set aside and an unfinished write can each be the only copy of
 *  something (ProviderPackage.homeLeftovers), so there is one age for both. */
const KEPT_MS = 30 * 86_400_000
/** Far longer than any ssh keeps its file: it is removed once the machine has answered. */
const SSH_FILE_KEPT_MS = 86_400_000
/** No copy of this app's was set aside before this: a smaller number in a name is not a time. */
const FIRST_PLAUSIBLE_MS = Date.UTC(2020, 0, 1)

/** A copy set aside, by a name whose first group is when (milliseconds). */
function setAside(name: RegExp): LeftoverRule {
  const leftAt = (file: string): number | null => {
    const at = Number(name.exec(file)?.[1])
    return at >= FIRST_PLAUSIBLE_MS ? at : null
  }
  return { name, olderThanMs: KEPT_MS, leftAt }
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

export async function sweepLeftovers(now: number = Date.now(), temp: string | null = null): Promise<SweepResult> {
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

  const homeRules = homeLeftoverNames().map((name) => ({ name, olderThanMs: KEPT_MS }))
  for (const root of [getProfilesRoot(), getSessionHomesRoot()]) {
    if (!(await isRealFolder(root))) continue
    const homes = await readdir(root, { withFileTypes: true }).catch(() => { sum.failed++; return [] })
    // A real folder only: a link is not a home the app made.
    for (const home of homes) if (home.isDirectory()) await clean(join(root, home.name), homeRules)
  }
  await clean(getConfigDir(), [SAVED_SET_ASIDE])
  await clean(channelsDir(), [CHANNEL_SET_ASIDE])
  const emptied = async (folder: string): Promise<boolean> => {
    const gone = await removeEmptyFolder(folder)
    if (gone === 'removed') sum.folders++
    else if (gone === 'failed') sum.failed++
    return gone === 'removed'
  }
  const skills = await emptied(join(getResourcesDirectory(), 'skills'))
  // A folder of this user's only: a temp folder may be shared by every user of the computer.
  for (const name of temp === null ? [] : (await readdir(temp).catch(() => [])).filter((n) => SSH_USER_DIR_RE.test(n))) {
    const dir = join(temp!, name)
    const at = await lstat(dir).catch(() => null)
    if (!at?.isDirectory() || !(now - at.mtimeMs > SSH_FILE_KEPT_MS) || (process.getuid && at.uid !== process.getuid())) continue
    await clean(dir, [{ name: /^config$/, olderThanMs: SSH_FILE_KEPT_MS, leftAt: () => at.mtimeMs }])
    await emptied(dir)
  }

  const removed = `removed ${sum.files} files${skills ? ' and the empty skills folder' : ''}`
  if (sum.failed) logWarn(`[leftovers] ${removed}; ${sum.failed} could not be removed and are tried again at the next start`)
  else if (sum.files || sum.folders) logInfo(`[leftovers] ${removed}`)
  return sum
}

/** The window has drawn: remove what is left over. Never holds anything up. */
export function startLeftoverSweep(): void {
  void sweepLeftovers(Date.now(), tmpdir()).catch((err) => logWarn(`[leftovers] the clean-up failed: ${String(err)}`))
}
