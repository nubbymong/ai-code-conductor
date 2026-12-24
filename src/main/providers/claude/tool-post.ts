// 2.1.3-beta.43 (ADR-061): whether a Claude Code launch on this computer may
// send its two tool events by http to its session's holder, with no process
// started for them. Two facts decide, and both are this package's to know:
//  - the version. Claude Code has had http hooks since 2.1.63; the app takes
//    them from its own floor (CLAUDE_MIN_MANAGED_CLI_VERSION), the oldest
//    version CI reads (the conformance job). An unknown version is not
//    enough.
//  - two settings that can keep an http hook from being sent:
//    `allowedHttpHookUrls`, which lists the addresses a hook may post to, and
//    `sandbox.enabled`, which puts a hook's requests behind the sandbox's own
//    network rules.
// A proxy named in the launch's environment does not decide: CI reads that
// Claude Code sends a hook on this computer past it (the conformance job,
// tests/integration/claude-cli-http-hooks.test.ts).
// The files are only read, never written, and nothing of one is logged.
import { readdir, readFile, stat } from 'fs/promises'
import * as os from 'os'
import * as path from 'path'
import { compareVersions } from '../../../shared/version-order'
import { claudeConfigDirOfLaunch } from '../../account-profiles'
import { posixCanonicalLocalSettingsRoot } from '../../git-local-settings-root'
import { decodeSettingsText } from '../../settings-text'
import type { HeldToolPost } from '../types'
import { CLAUDE_MIN_MANAGED_CLI_VERSION } from './managed-launch'

/** A settings file over this is not read; the launch keeps its commands. */
export const TOOL_POST_SETTINGS_MAX = 1024 * 1024

/** Where Claude Code reads the settings an organisation manages, per system.
 *  A policy kept elsewhere (the registry, a macOS profile) is not read here:
 *  the app's look at the turns that follow is what catches one. */
export function claudeManagedSettingsDirs(platform: NodeJS.Platform, env: Readonly<Record<string, string | undefined>>): string[] {
  if (platform === 'win32') return [path.join(env.ProgramFiles || 'C:\\Program Files', 'ClaudeCode'), path.join(env.ProgramData || 'C:\\ProgramData', 'ClaudeCode')]
  if (platform === 'darwin') return ['/Library/Application Support/ClaudeCode']
  return ['/etc/claude-code']
}

type Held = 'none' | 'listed' | 'sandbox' | 'unread'

/** What one settings file says of an http hook. A file that is not there says nothing. */
async function read(file: string): Promise<Held> {
  let text: string
  try {
    const info = await stat(file)
    if (!info.isFile() || info.size > TOOL_POST_SETTINGS_MAX) return 'unread'
    // As Claude Code decodes it (settings-text.ts): UTF-16 by its mark, else UTF-8.
    const bytes = await readFile(file)
    text = decodeSettingsText(bytes, bytes.length)
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    return code === 'ENOENT' || code === 'ENOTDIR' ? 'none' : 'unread'
  }
  if (text.trim() === '') return 'none'
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return 'unread'
  }
  if (!parsed || typeof parsed !== 'object') return 'unread'
  const settings = parsed as { allowedHttpHookUrls?: unknown; sandbox?: { enabled?: unknown } | null }
  if (settings.allowedHttpHookUrls !== undefined) return 'listed'
  return settings.sandbox?.enabled === true ? 'sandbox' : 'none'
}

/** The managed settings files of one folder: the file and the drop-ins beside it. */
async function managedFiles(dir: string): Promise<string[]> {
  let drop: string[] = []
  try {
    drop = (await readdir(path.join(dir, 'managed-settings.d'))).filter((n) => n.endsWith('.json')).map((n) => path.join(dir, 'managed-settings.d', n))
  } catch { /* none */ }
  return [path.join(dir, 'managed-settings.json'), ...drop]
}

export interface ToolPostHost {
  platform: NodeJS.Platform
  managedDirs: readonly string[]
}

const thisHost = (): ToolPostHost => ({ platform: process.platform, managedDirs: claudeManagedSettingsDirs(process.platform, process.env) })

/** Why one launch's tool events stay commands, or null when they may go by
 *  http (HeldToolPost.refusal). No address, token or path in the answer. */
export async function claudeToolPostRefusal(launch: Parameters<HeldToolPost['refusal']>[0], host: ToolPostHost = thisHost()): Promise<string | null> {
  const version = launch.version
  if (version === null) return 'the version of Claude Code it will run is not known yet'
  if (compareVersions(version, CLAUDE_MIN_MANAGED_CLI_VERSION) < 0) return `the Claude Code it will run is older than ${CLAUDE_MIN_MANAGED_CLI_VERSION}`
  const configDir = claudeConfigDirOfLaunch(launch.env, host.platform)
  const project = path.join(launch.cwd, '.claude')
  const files = [
    launch.settingsPath,
    path.join(configDir, 'settings.json'),
    // What the organisation's settings sent down last, where Claude Code keeps them.
    path.join(configDir, 'remote-settings.json'),
    path.join(project, 'settings.json'),
    path.join(project, 'settings.local.json'),
  ]
  if (host.platform !== 'win32') {
    try {
      const home = launch.env.HOME || os.homedir()
      const root = await posixCanonicalLocalSettingsRoot(launch.cwd, home)
      if (root !== null) files.push(path.join(root, '.claude', 'settings.local.json'))
    } catch {
      return 'which checkout root it reads settings from could not be determined'
    }
  }
  for (const dir of host.managedDirs) files.push(...await managedFiles(dir))
  for (const file of files) {
    const held = await read(file)
    if (held === 'listed') return 'a settings file it reads lists the addresses a hook may post to (allowedHttpHookUrls)'
    if (held === 'sandbox') return 'a settings file it reads has the sandbox on'
    if (held === 'unread') return 'a settings file it reads could not be read'
  }
  return null
}

/** The Claude package's declaration (SessionProvider.heldToolPost). */
export const CLAUDE_HELD_TOOL_POST: HeldToolPost = { refusal: (launch) => claudeToolPostRefusal(launch) }
