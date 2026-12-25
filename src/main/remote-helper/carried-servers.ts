// Switch account on a machine keeps the MCP servers (the machine's half of
// providers/claude/carried-servers.ts, whose rule it keeps): before the
// program starts on the new sign-in, the `carryservers` script there adds to
// its settings file what the sign-in the tab ran on keeps and it does not.
// Both files stay on the machine: this computer gets counts, words and the
// servers' names, cleaned as every shown name is, and never an entry.
import path from 'node:path'
import { CARRY_SERVERS_AWK } from './carried-servers-awk'
import { PLAIN_NAME_RE, ACCOUNT_SOURCE_RE, CARRY_SERVERS_MAX_BYTES } from './scripts'
import { windowsInputValue, windowsScriptInput } from './scripts-windows'
import { markedLines, newNonce, readScriptResult, runScript, sshFailure, type SshRunner, type SshTarget } from './ssh-exec'
import { scriptHostOf, type RemoteMachineRecord } from './machines'
import { hostFlavour } from './host-flavour'
import { stripSpoofableText } from '../../shared/safe-text'

/** One `carryservers` exec's time on the machine. */
export const SERVERS_EXEC_MS = 60_000
/** The most names one log line holds. */
const NAMES_SAID = 20

/** What one exec did. `kept`: names both have with different entries, where the new sign-in keeps its own. */
export type RemoteServerCarry =
  | { done: 'carried'; added: string[]; kept: string[] }
  | { done: 'nothing'; why?: string; kept: string[] }
  | { done: 'changed' }
  | { done: 'refused'; why: string }
  | { done: 'unreached'; why: string }

/** What the exec needs of the app. */
export interface CarryServersContext {
  runner: SshRunner
  installId: string
}

const word = (v: string | undefined): string | undefined => (v !== undefined && /^[a-z-]{1,40}$/.test(v) ? v : undefined)

/** A name the script printed: the hex of its JSON string, cleaned and on one line; '' when it does not read. */
function shownName(hex: string): string {
  if (!/^(?:[0-9a-f]{2}){1,4096}$/.test(hex)) return ''
  try {
    const v = JSON.parse(Buffer.from(hex, 'hex').toString('utf8')) as unknown
    return typeof v === 'string' ? stripSpoofableText(v, 64).replace(/[\r\n\t]/g, ' ') : ''
  } catch {
    return ''
  }
}

/**
 * Runs `carryservers` on machine `m` for a start in folder `cwd` there: from
 * the sign-in `from` to the sign-in `to` (an account's profile id, or '' for
 * the machine's own), in the settings file `file`. Values that are not the
 * script's own shape are refused here, before ssh starts. Never throws.
 */
export async function carryServersOnMachine(ctx: CarryServersContext, m: RemoteMachineRecord, file: string, from: string, to: string, cwd: string): Promise<RemoteServerCarry> {
  try {
    const source = from || '-'
    const target = to || '-'
    if (!PLAIN_NAME_RE.test(file) || !ACCOUNT_SOURCE_RE.test(source) || !ACCOUNT_SOURCE_RE.test(target)) return { done: 'refused', why: 'bad-value' }
    if (source === target) return { done: 'nothing', kept: [] }
    const windows = hostFlavour(m) === 'windows'
    if (/[\r\n\0]/.test(cwd) || !(windows ? path.win32.isAbsolute(cwd) : cwd.startsWith('/'))) return { done: 'refused', why: 'bad-folder' }
    const nonce = newNonce()
    const values = [nonce, m.did, ctx.installId, source, target, file, ...(windows ? [windowsInputValue(cwd)] : [])]
    const stdin = windows ? windowsScriptInput('carryservers', values) : Buffer.from(`${cwd}\n${CARRY_SERVERS_AWK}`, 'utf8')
    const r = await runScript(ctx.runner, { host: m.host, port: m.port, user: m.user } as SshTarget, 'carryservers', values, { stdin, timeoutMs: SERVERS_EXEC_MS, host: scriptHostOf(m) })
    const failed = sshFailure(r)
    if (failed) return { done: 'unreached', why: failed }
    const result = readScriptResult(r.stdout, nonce)
    if (!result) return { done: 'unreached', why: 'no answer' }
    if (!result.ok) return { done: 'refused', why: word(result.refused ?? undefined) ?? 'refused' }
    const said = (key: string): string[] => markedLines(r.stdout, 'AICC-RESULT', nonce).filter((l) => l.startsWith(`${key} `)).map((l) => shownName(l.slice(key.length + 1))).filter((n) => n !== '')
    const carried = result.values.get('carried')
    if (carried === 'yes') return { done: 'carried', added: said('added'), kept: said('kept') }
    if (carried === 'changed') return { done: 'changed' }
    if (carried !== 'nothing') return { done: 'unreached', why: 'no answer' }
    const why = word(result.values.get('why'))
    return { done: 'nothing', ...(why ? { why } : {}), kept: said('kept') }
  } catch (err) {
    return { done: 'refused', why: `not run: ${(err as Error).message.slice(0, 200)}` }
  }
}

const named = (names: readonly string[]): string =>
  `${names.slice(0, NAMES_SAID).join(', ')}${names.length > NAMES_SAID ? ` and ${names.length - NAMES_SAID} more` : ''}`

/** The log's words for an outcome, or null when there is nothing to say. */
export function describeServerCarry(o: RemoteServerCarry): string | null {
  const kept = 'kept' in o && o.kept.length > 0 ? `${o.kept.length} MCP server(s) differ between the two sign-ins there, and the new one keeps its own: ${named(o.kept)}` : ''
  if (o.done === 'carried') {
    const added = o.added.length > 0 ? `${o.added.length} MCP server(s) went with the account change there: ${named(o.added)}` : "the folder's approvals of its own MCP servers went with the account change there"
    return kept ? `${added}; ${kept}` : added
  }
  if (o.done === 'nothing') {
    const why = o.why === 'too-large' ? `a settings file there is larger than ${CARRY_SERVERS_MAX_BYTES / 1048576} MiB` : o.why
    return kept || (why && why !== 'no-file' ? `no MCP server went with the account change there (${why})` : null)
  }
  return `the MCP servers did not go along with the account change there (${o.done === 'changed' ? 'the file changed meanwhile' : o.why})`
}
