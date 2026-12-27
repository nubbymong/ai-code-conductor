// The Ask Conductor mod's files and the Claude Code that takes it (2.1.3-beta.34,
// the approved "Ask Conductor with mods" v2, canvas 5811407c). Pure: no file
// system, no Electron, so CI's real-CLI conformance job can hand the same
// files to `claude plugin validate` (tests/integration/claude-cli-conformance
// .test.ts) that ask-mod.ts writes before each Ask Conductor launch.
import * as path from 'path'
import { APP_NAME } from '../../shared/app-name'
import registerSource from './mod/register.mjs?raw'
import viewSource from './mod/view.mjs?raw'

/** The first Claude Code whose plugin types carry every place the mod
 *  draws on (Welcome, Placeholder, Spinner, AbovePrompt, Pane, Raster) and
 *  `$.mcp.call`: the 2.1.337 engine types the approved design was drawn
 *  against. An older one runs plain Ask Conductor, with no error. */
export const ASK_MOD_MIN_CLAUDE_CODE = '2.1.337'

/** The plugin's name: the id Claude Code gives it is `<name>@inline`. */
export const ASK_MOD_NAME = 'ask-conductor'

const MANIFEST = {
  name: ASK_MOD_NAME,
  version: '0.1.0',
  description: 'The Ask Conductor look: the app\'s welcome, a live band of machines, helpers and accounts, and read-only /machines and /accounts panes.',
}

/** The folders the mod's files sit in. */
export const ASK_MOD_FOLDERS: readonly string[] = ['.claude-plugin', 'hooks']

/** An app version as the welcome may name it ("2.1.3-beta.34"); '' for
 *  anything else, so the module written is never more than a version. */
export function askModAppVersion(v: unknown): string {
  return typeof v === 'string' && /^\d{1,6}(\.\d{1,6}){2}(-[0-9A-Za-z.]{1,24})?$/.test(v) ? v : ''
}

/** The mod's app.mjs: the running app's name and version for its welcome (the
 *  repository's mod/app.mjs is the stand-in its tests import). */
export function askModAppModule(appVersion: string): string {
  return `// Written by the app before this Ask Conductor launch.\nexport const APP_NAME = ${JSON.stringify(APP_NAME)}\nexport const APP_VERSION = ${JSON.stringify(askModAppVersion(appVersion))}\n`
}

/** The folder's files, by their path in it, and their bytes; `appVersion`
 *  is the running app's, which the welcome names (none: not named). */
export function askModFiles(appVersion = ''): ReadonlyArray<readonly [string, Buffer]> {
  const utf8 = (s: string) => Buffer.from(s, 'utf-8')
  return [
    [path.join('.claude-plugin', 'plugin.json'), utf8(`${JSON.stringify(MANIFEST, null, 2)}\n`)],
    [path.join('hooks', 'hooks.json'), utf8(`${JSON.stringify({ modules: ['./register.mjs'] }, null, 2)}\n`)],
    [path.join('hooks', 'app.mjs'), utf8(askModAppModule(appVersion))],
    [path.join('hooks', 'register.mjs'), utf8(registerSource)],
    [path.join('hooks', 'view.mjs'), utf8(viewSource)],
  ]
}

/** `2.1.337` (or `2.1.337-rc.1`) as numbers; null for anything else. */
function parts(v: string): [number, number, number] | null {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/.exec(v.trim())
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

/** Whether this Claude Code takes the mod: its version read, and at least
 *  ASK_MOD_MIN_CLAUDE_CODE. An unknown version is a no (plain Ask Conductor). */
export function askModAllowed(claudeVersion: string | null | undefined): boolean {
  if (typeof claudeVersion !== 'string') return false
  const have = parts(claudeVersion)
  const min = parts(ASK_MOD_MIN_CLAUDE_CODE)
  if (!have || !min) return false
  for (let i = 0; i < 3; i++) if (have[i] !== min[i]) return have[i] > min[i]
  return true
}
