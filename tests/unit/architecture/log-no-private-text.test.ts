/**
 * No line of the app log hands on a person's or a program's text (#849).
 *
 * The sink cleans what has a shape of its own: a token, a password beside its
 * name, an address. A prompt or a file's contents has none, so it is kept out
 * at the call. This reads the log calls in src/main that it can know by name:
 * the log's own functions, the names a module gives the function it writes its
 * lines with, and one picked from the log's own. It lists those that put a
 * value named prompt, input, content, body, text, line, args, command, data,
 * output, stdout, stderr, answer or shown into the message. A value under
 * another name is not seen. Each call listed stands below with its reason; a new
 * one fails here, and so does an entry whose call is gone, so the list only
 * shrinks. A call that puts an account's address in is not listed at all: it
 * names the account by its id.
 */
import { describe, it, expect } from 'vitest'
import { parse } from '@babel/parser'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const ROOT = join(__dirname, '..', '..', '..')
const PRIVATE = /^(prompt|input|content|body|text|line|args|command|data|output|stdout|stderr|answer|shown)s?$|[a-z0-9](Prompt|Input|Content|Body|Text|Line|Args|Command|Data|Output|Stdout|Stderr|Answer|Shown)s?$/
const ADDRESS = /^(email|address)$|Email$|EmailAddress$/
/** The names a module gives the function it writes its lines with. */
const WRITERS = /^(logInfo|logWarn|logError|logAt|writeLogNow|quitLog|log|logFn|logw|note|warn|say)$/

interface Call { key: string; source: string }
type Node = { type: string; start: number; end: number; [k: string]: any }
const SKIP = new Set(['loc', 'start', 'end', 'extra', 'leadingComments', 'trailingComments', 'innerComments'])

const children = (n: Node): Node[] => Object.keys(n).filter((k) => !SKIP.has(k))
  .flatMap((k) => (Array.isArray(n[k]) ? n[k] : [n[k]])).filter((c: any) => c && typeof c.type === 'string')
const isMember = (n: Node): boolean => n.type === 'MemberExpression' || n.type === 'OptionalMemberExpression'
const isCall = (n: Node): boolean => n.type === 'CallExpression' || n.type === 'OptionalCallExpression'
const calledName = (callee: Node): string | null =>
  callee.type === 'Identifier' ? callee.name : isMember(callee) && !callee.computed ? callee.property.name : null

/** What a call may call: the callee, or each of the two a condition picks from. */
const callees = (c: Node): Node[] => (c.type === 'ConditionalExpression' ? [...callees(c.consequent), ...callees(c.alternate)]
  : c.type === 'LogicalExpression' ? [...callees(c.left), ...callees(c.right)] : [c])

/** The names a file keeps a picked log function under: `const fn = bad ? logError : logInfo`. */
function aliasesIn(node: Node, out = new Set<string>()): Set<string> {
  if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && node.init &&
    callees(node.init).some((c) => c.type === 'Identifier' && /^log(Info|Warn|Error)$/.test(c.name))) out.add(node.id.name)
  for (const c of children(node)) aliasesIn(c, out)
  return out
}

/** The names of the values an expression puts into a message. A length and a comparison are not the value. */
function valuesIn(node: Node | null | undefined, rule: RegExp, out: Set<string>): void {
  if (!node) return
  if (node.type === 'Identifier') { if (rule.test(node.name)) out.add(node.name); return }
  if (isMember(node)) {
    if (node.computed) valuesIn(node.object, rule, out)
    else if (rule.test(node.property.name)) out.add(node.property.name)
    return
  }
  if (isCall(node)) {
    // A byte count, and a command line's option names (log-clean.ts optionNames), are not the value.
    const called = calledName(node.callee)
    if (called === 'byteLength' || called === 'optionNames') return
    if (isMember(node.callee)) valuesIn(node.callee.object, rule, out)
    for (const a of node.arguments) valuesIn(a, rule, out)
    return
  }
  if (node.type === 'ObjectProperty') return valuesIn(node.value, rule, out)
  if (node.type === 'ConditionalExpression') { valuesIn(node.consequent, rule, out); valuesIn(node.alternate, rule, out); return }
  if (node.type === 'BinaryExpression' && /^([=!]==?|[<>]=?)$/.test(node.operator)) return
  if (node.type === 'UnaryExpression' && (node.operator === '!' || node.operator === 'typeof')) return
  for (const c of children(node)) valuesIn(c, rule, out)
}

/** The words a message begins with, so a listed call is told from another of its file. */
function headOf(a: Node | undefined): string {
  if (!a) return ''
  if (a.type === 'StringLiteral') return a.value
  if (a.type === 'TemplateLiteral') return a.quasis[0].value.cooked
  return a.type === 'BinaryExpression' ? headOf(a.left) : ''
}

const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? sources(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []))

/** The calls of one file that write a value `rule` names into a line. */
function callsIn(text: string, at: string, rule: RegExp): Call[] {
  const found: Call[] = []
  const ast = parse(text, { sourceType: 'module', plugins: ['typescript'] }) as unknown as Node
  const aliases = aliasesIn(ast)
  const writes = (callee: Node): boolean => {
    const name = calledName(callee)
    const onObject = isMember(callee) ? callee.object.name : ''
    return !!name && (WRITERS.test(name) || aliases.has(name)) && onObject !== 'console' && onObject !== 'Math'
  }
  const visit = (node: Node): void => {
    if (isCall(node) && callees(node.callee).some(writes)) {
      const values = new Set<string>()
      for (const a of node.arguments) valuesIn(a, rule, values)
      for (const v of values) found.push({ key: `${at} | ${v} | ${headOf(node.arguments[0]).slice(0, 48)}`, source: text.slice(node.start, node.end) })
    }
    for (const c of children(node)) visit(c)
  }
  visit(ast)
  return found
}

/** A cut of this many characters or more: ids and hashes are shown shorter. */
const LONG = 40
const boundOf = (a: Node | undefined): number => (!a ? 0 : a.type === 'NumericLiteral' ? a.value
  : a.type === 'UnaryExpression' && a.operator === '-' ? boundOf(a.argument)
    : a.type === 'Identifier' && /^[A-Z][A-Z0-9_]+$/.test(a.name) ? LONG : 0)

/** Whether an expression cuts a value itself, where the sink's own cut comes after it has cleaned. */
function cutsItself(node: Node): boolean {
  if (isCall(node) && isMember(node.callee) && /^(slice|substring|substr)$/.test(node.callee.property.name) &&
    node.arguments.some((a: Node) => boundOf(a) >= LONG)) return true
  return children(node).some(cutsItself)
}

/** The log calls of one file that cut what they hand on. */
function cutsIn(text: string, at: string): string[] {
  const found: string[] = []
  const ast = parse(text, { sourceType: 'module', plugins: ['typescript'] }) as unknown as Node
  const aliases = aliasesIn(ast)
  const visit = (node: Node): void => {
    if (isCall(node) && callees(node.callee).some((c) => {
      const name = calledName(c)
      return !!name && (WRITERS.test(name) || aliases.has(name)) && !(isMember(c) && c.object.name === 'console')
    }) && node.arguments.some(cutsItself)) found.push(`${at} | ${headOf(node.arguments[0]).slice(0, 48)}`)
    for (const c of children(node)) visit(c)
  }
  visit(ast)
  return found
}

/** Every such call of src/main, but for the sink's own: what it is handed, it cleans. */
function scan(rule: RegExp): Call[] {
  return sources(join(ROOT, 'src', 'main')).flatMap((file) => {
    const at = relative(join(ROOT, 'src', 'main'), file).split(sep).join('/')
    return at === 'debug-logger.ts' ? [] : callsIn(readFileSync(file, 'utf8'), at, rule)
  })
}

const OWN = 'a line this part of the app made itself'
const CUT = 'the last line an installer printed, cleaned and cut to 200 characters here'
const NOT_STARTED = 'why ssh could not be started on this computer, cut to 300 characters'

/** [file | value | first words of the message, how many such calls, why]. */
const LISTED: Array<[string, number, string]> = [
  ['account-settings.ts | line | [profiles] ', 1, OWN],
  ['account-web/in-app-sign-in.ts | shown | [codex-web] sign-in for ', 1, 'the names of cookies, never their values'],
  ['claude-cli-probe.ts | line | [setup] Claude CLI found: ', 2, 'the path of the program found'],
  ['providers/claude/start-lookup.ts | line | ', 1, OWN],
  ['cloud-agent-manager.ts | lastLine | [cloud-agent] ', 1, "the last line of an agent's error output, cut"],
  ['cloud-agent-manager.ts | shown | [cloud-agent] ', 1, "a line of an agent's error output, redacted and cut"],
  ['conductor-mcp-server.ts | line | ', 2, OWN],
  ['console-host-end.ts | line | ', 1, OWN],
  ['console-host-leftovers.ts | line | ', 2, OWN],
  ['freeze-watchdog.ts | text | ', 1, "the watchdog's own line about a stall"],
  ['freeze-watchdog.ts | text | [freeze] the last run: ', 1, "the watchdog's own line about a stall"],
  ['index.ts | line | ', 4, OWN],
  ['insights-runner.ts | output | [insights] Last output: ', 1, "the /insights terminal's last 500 characters when it ran out of time, redacted"],
  ['insights-runner.ts | shown | [insights] PTY chunk #', 1, 'what the /insights terminal printed, redacted by whole lines and cut to 200'],
  ['insights-runner.ts | skippedLines | [insights] Codex run ', 1, 'a count'],
  ['insights-runner.ts | stderr | [insights] KPI extraction failed (code ', 1, "a failed run's error output, redacted and cut to 400"],
  ['insights-runner.ts | stdout | [insights] Raw synthesis output:', 1, "a failed synthesis run's own answer, redacted and cut to 500"],
  ['install-folder-path.ts | line | ', 1, OWN],
  ['ipc/github-handlers.ts | line | ', 1, OWN],
  ['ipc/paste-handlers.ts | line | ', 1, OWN],
  ['ipc/program-update-handlers.ts | line | [program-update] the install step of ', 1, CUT],
  ['ipc/service-health-handlers.ts | line | ', 3, OWN],
  ['main-thread-ops.ts | line | ', 1, OWN],
  ['managed-launch-diagnostics.ts | line | ', 2, OWN],
  ['providers/codex/cli-runner.ts | line | ', 1, OWN],
  ['providers/codex/local-launch.ts | logLine | [pty-manager] Launching Codex PTY: ', 1, "the launch line its builder makes for the log, with no text of a person's"],
  ['registry.ts | args | warn', 1, "what a reg.exe query asked for: a key and a value's name"],
  ['registry.ts | line | ', 2, OWN],
  ['remote-helper/host-accounts.ts | stderr | ', 3, NOT_STARTED],
  ['remote-helper/host-reads.ts | stderr | ', 2, NOT_STARTED],
  ['remote-helper/index.ts | line | [remote-helper] ', 1, CUT],
  ['remote-helper/index.ts | line | [remote-helper] ', 1, OWN],
  ['remote-helper/kept.ts | stderr | ', 1, NOT_STARTED],
  ['remote-helper/machines.ts | text | ', 1, OWN],
  ['remote-helper/machines.ts | line | ', 1, OWN],
  ['remote-helper/machines.ts | stderr | ', 1, NOT_STARTED],
  ['remote-helper/review.ts | stderr | ', 2, NOT_STARTED],
  ['remote-helper/session.ts | line | [remote-helper] ', 1, OWN],
  ['remote-helper/session.ts | stderr | ', 3, NOT_STARTED],
  ['session-helper/helper-pty.ts | text | [session-helper] ', 1, "the words of the helper's refusal, its own"],
  ['session-helper/manager.ts | stderr | [session-helper] ', 1, "the first line of the holder's own warning"],
  ['session-helper/manager.ts | stderr | [session-helper] the tray icon could not be star', 1, 'the last line the tray command printed'],
  ['session-helper/manager.ts | stderr | [session-helper] the tray icon could not be aske', 1, 'the last line the tray command printed'],
  ['session-input/index.ts | line | [session-input] ', 1, OWN],
  ['snap/windows-engine.ts | line | ', 1, OWN],
  ['splash-readings.ts | text | ', 1, OWN],
  ['upgrade/move-engine.ts | line | ', 1, OWN],
  ['vision-manager.ts | command | [vision] Command \'', 1, "the name of a browser command, one of the app's list"],
  ['watchdog/watchdog-manager.ts | line | ', 3, OWN],
  ['window-home.ts | line | [window] ', 1, OWN],
]

describe('no log call hands on a person\'s or a program\'s text', () => {
  const calls = scan(PRIVATE)

  it('the scan knows a writer by its name, by the names it is picked from, and by the name a pick is kept under', () => {
    const made = [
      'const fn = bad ? logError : logInfo',
      'fn("[a] ", output)',
      ';(late ? logWarn : logInfo)("[b] ", body)',
      'deps.warn("[c] ", stderr)',
      'note("warn", `[d] ${answer}`)',
      'say(logInfo, shown)',
      'console.warn("[e] ", text)',
      'other("[f] ", text)',
    ].join('\n')
    expect(callsIn(made, 'made.ts', PRIVATE).map((c) => c.key)).toEqual([
      'made.ts | output | [a] ', 'made.ts | body | [b] ', 'made.ts | stderr | [c] ', 'made.ts | answer | warn', 'made.ts | shown | ',
    ])
  })

  it('a log call hands its text to the one place that cleans it, which cuts after it has cleaned', () => {
    const made = [
      'logInfo(`[a] ${why.slice(0, 300)}`)',
      'logError("[b] ", tail.slice(-500))',
      'log(`[c] ${id.slice(0, 8)} ${names.join(", ")}`)',
      'logWarn(`[d] ${text.substring(0, MAX_TEXT)}`)',
      'other(why.slice(0, 300))',
    ].join('\n')
    expect(cutsIn(made, 'made.ts')).toEqual(['made.ts | [a] ', 'made.ts | [b] ', 'made.ts | [d] '])
    const found = sources(join(ROOT, 'src', 'main')).flatMap((file) => {
      const at = relative(join(ROOT, 'src', 'main'), file).split(sep).join('/')
      return at === 'debug-logger.ts' ? [] : cutsIn(readFileSync(file, 'utf8'), at)
    })
    expect(found).toEqual([])
  })

  it('every call that does is listed with its reason, and no entry has outlived its call', () => {
    const found = new Map<string, number>()
    for (const c of calls) found.set(c.key, (found.get(c.key) ?? 0) + 1)
    const listed = new Map<string, number>()
    for (const [key, count] of LISTED) listed.set(key, (listed.get(key) ?? 0) + count)
    const unlisted = [...found].filter(([key, n]) => n > (listed.get(key) ?? 0)).map(([key, n]) => `${n}x ${key}`)
    const stale = [...listed].filter(([key, n]) => n > (found.get(key) ?? 0)).map(([key]) => key)
    expect({ unlisted, stale }).toEqual({ unlisted: [], stale: [] })
  })

  it('every entry says why', () => {
    expect(LISTED.filter(([, , why]) => why.trim().length === 0)).toEqual([])
  })

  it('an installer\'s line goes in cleaned and cut', () => {
    const cut = calls.filter((c) => c.key.startsWith('ipc/program-update-handlers.ts | line') || (c.key.startsWith('remote-helper/index.ts | line') && c.source.includes('install step')))
    expect(cut).toHaveLength(2)
    for (const c of cut) expect(c.source).toMatch(/cleanLogText\([\w.]+\.line, 200\)/)
  })

  it('no call puts an account\'s address in', () => {
    expect(scan(ADDRESS).map((c) => c.key)).toEqual([])
  })
})

describe('what went with the Verbose switch', () => {
  it('no file of src names it', () => {
    const GONE = /\b(logDebug|logTrace|setVerboseMode|setVerboseBaseline|enableDebugMode|disableDebugMode|isDebugModeEnabled|logUserInput|logPtyOutput|redactStatuslinePayload|wrapLogger|inputDebug|inputDiagnostics|DebugPanel|DEBUG_ENABLE)\b|claude:debug/
    const src = join(ROOT, 'src')
    const named = (readdirSync(src, { recursive: true }) as string[])
      .filter((f) => /\.(ts|tsx|js|cjs|mjs)$/.test(f))
      .filter((f) => GONE.test(readFileSync(join(src, f), 'utf8')))
    expect(named).toEqual([])
  })
})
