/**
 * Secret arguments for command buttons — the contract both processes share.
 *
 * A command button TYPES text into a running shell. Every submitted line is
 * recorded by that shell's persistent history (PSReadLine writes
 * ConsoleHost_history.txt on Windows), so a token typed as an argument is on
 * disk forever. The fix is the one terminal configs already use: the VALUE goes
 * to the OS keychain, main puts it in the shell's ENVIRONMENT when the shell
 * starts, and the button types only a REFERENCE the shell expands. The value
 * never enters the command line, so it never enters the history.
 *
 * Because the value rides the spawn env, it is only present in shells started
 * AFTER the secret was saved — the dialog says so. And it is only ever placed in
 * SHELL spawns: a reference typed into Claude's TUI is just text to Claude.
 *
 * This file is pure and dependency-free so the renderer (which builds the line
 * the button types) and main (which builds the env) cannot drift on the name.
 *
 * Named secrets (2.1.3-beta.38): a button can hold several, each written as
 * `{secret:NAME}` where its value goes. A named token is a token of its own,
 * with its own reference, placed by the SAME rules as `{secret}` (one
 * measured table, both tokens: substituteSecretTokens).
 */

/** The placeholder a user writes where the secret value goes: `-Token {secret}`. */
export const COMMAND_SECRET_TOKEN = '{secret}'

/** A named secret's name: a letter, then letters, digits or _, at most 32 in
 *  all. A name is not a secret: it is what the user writes in the token. */
export const SECRET_NAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,31}$/

/** The token a named secret is written as: `{secret:NAME}`. */
export function namedSecretToken(name: string): string {
  return `{secret:${name}}`
}

/** The start every token shares, `{secret`: text without it holds none. */
const TOKEN_START = '{secret'
const NAMED_TOKEN_START = '{secret:'
/** A named token at one place (sticky): its name is group 1. */
const NAMED_TOKEN_AT = /\{secret:([A-Za-z][A-Za-z0-9_]{0,31})\}/y
/** Every token in a text, as written: group 1 is a named token's name. */
const ANY_TOKEN = /\{secret(?::([A-Za-z][A-Za-z0-9_]{0,31}))?\}/g

/** The token that starts at `i`, if one does: its name (null for the
 *  unnamed `{secret}`) and its length. */
function tokenAt(text: string, i: number): { name: string | null; length: number } | null {
  if (text.startsWith(COMMAND_SECRET_TOKEN, i)) return { name: null, length: COMMAND_SECRET_TOKEN.length }
  if (!text.startsWith(NAMED_TOKEN_START, i)) return null
  NAMED_TOKEN_AT.lastIndex = i
  const m = NAMED_TOKEN_AT.exec(text)
  return m ? { name: m[1], length: m[0].length } : null
}

/** The tokens a text holds, in order, as written: a name for each named one,
 *  null for each `{secret}`. Read on the raw text, escapes and quotes
 *  included, so a token an escape sits in front of is still listed. */
export function secretTokensIn(text: string): Array<string | null> {
  if (typeof text !== 'string' || !text.includes(TOKEN_START)) return []
  const out: Array<string | null> = []
  for (const m of text.matchAll(ANY_TOKEN)) out.push(m[1] ?? null)
  return out
}

/** Whether a text holds any secret token, unnamed or named. */
export function holdsSecretToken(text: string): boolean {
  return secretTokensIn(text).length > 0
}

/** Which tokens a caller fills in (or refuses the placement of): by name,
 *  null for the unnamed `{secret}`. */
export type SecretTokenFilter = (name: string | null) => boolean
const UNNAMED_ONLY: SecretTokenFilter = (name) => name === null

/** Command ids are the app's own 24-hex ids, but the env name is built from one,
 *  so the shape is checked here rather than trusted: an id that is not plain
 *  [A-Za-z0-9] could not be a valid variable name, and must never become part
 *  of one. */
const SAFE_ID = /^[A-Za-z0-9]{1,64}$/

/** The environment variable main sets for this command's secret, or null when
 *  the id cannot be made into a variable name. */
export function commandSecretEnvName(commandId: string): string | null {
  if (typeof commandId !== 'string' || !SAFE_ID.test(commandId)) return null
  return `CCC_CMD_SECRET_${commandId}`
}

/** The keychain key the value is stored under. Same namespace as the terminal
 *  config secrets (`<configId>_argsecret`), different suffix. A named secret's
 *  value is stored the same way, under its own id. */
export function commandSecretKey(commandId: string): string {
  return `${commandId}_cmdsecret`
}

/** The most named secrets a button holds (2.1.3-beta.38). */
export const NAMED_SECRETS_MAX = 8

/** A named secret as a button's record holds it: its id, from the app's own
 *  generator (its variable is CCC_CMD_SECRET_<id> and its value is stored
 *  under <id>_cmdsecret, as the unnamed secret's is under the button's id),
 *  and its name, written in its token. Never its value. */
export interface NamedSecret {
  id: string
  name: string
}

/** The fields of a button's record the secret rules read, of a record of
 *  any shape (in main, the commands file as read from disk). */
export interface SecretFields {
  id?: unknown
  hasSecretArg?: unknown
  secrets?: unknown
}

/**
 * A button's named secrets, as read: of the first NAMED_SECRETS_MAX entries
 * of its list, each one with an id that can be a variable name (SAFE_ID,
 * checked here before any use) and is not the button's own (that is the
 * unnamed secret's), a name by SECRET_NAME_PATTERN, and neither taken by an
 * entry before it. Only the id and the name are carried. Nothing else of the
 * record is trusted: the renderer and main read a button's secrets through
 * this one function.
 */
export function namedSecretsOf(cmd: SecretFields | null | undefined): NamedSecret[] {
  if (!cmd || typeof cmd !== 'object' || !Array.isArray(cmd.secrets)) return []
  const list: unknown[] = cmd.secrets
  const out: NamedSecret[] = []
  const n = Math.min(list.length, NAMED_SECRETS_MAX)
  for (let i = 0; i < n; i++) {
    const entry = list[i]
    if (!entry || typeof entry !== 'object') continue
    const { id, name } = entry as { id?: unknown; name?: unknown }
    if (typeof id !== 'string' || !commandSecretEnvName(id) || id === cmd.id) continue
    if (typeof name !== 'string' || !SECRET_NAME_PATTERN.test(name)) continue
    if (out.some((s) => s.id === id || s.name === name)) continue
    out.push({ id, name })
  }
  return out
}

/** Shell-appropriate reference to the variable. Quoted on POSIX so a value with
 *  spaces or globs stays one argument.
 *
 *  On Windows the reference is `$env:X` and it is NOT a guarantee of one
 *  argument: PowerShell 5.1 (the shell the app starts) re-serialises native
 *  arguments into one command line and never escapes an embedded `"`, so a
 *  value containing a quote flips the child's quote parity, a value ending in
 *  `\` escapes the closing quote, and -- through an npm `.cmd` shim, where
 *  cmd.exe re-parses the line -- `&|^<>%` in an unquoted token are live. The
 *  app cannot rewrite a secret, so `secretValueProblem` REFUSES those values at
 *  the dialog instead; what it accepts arrives intact. (ADR-009 pass, beta.16:
 *  the earlier "stays one argument" claim here was measured false on 5.1.) */
export function commandSecretRef(commandId: string, isWindows: boolean): string | null {
  const name = commandSecretEnvName(commandId)
  if (!name) return null
  return secretRefCore(name, isWindows)
}

/**
 * The BARE reference to an environment variable — no surrounding quotes.
 *
 * Braced on both platforms (`${env:NAME}` / `${NAME}`) because the unbraced
 * form is unbounded: an adjacent `_v2` runs straight into the variable name.
 *
 * Quoting is NOT baked in here, and that is the whole point of the split. A
 * pre-quoted reference is only correct when the token stands alone as its own
 * argument; substituted into text the user already quoted it nests wrongly and
 * leaves the expansion unquoted. `substituteSecretToken` decides the quoting
 * from the surrounding word instead — see the measured table there.
 */
export function secretRefCore(envName: string, isWindows: boolean): string {
  return isWindows ? `\${env:${envName}}` : `\${${envName}}`
}

/** The ids of the secrets a button holds, each one that can be a variable
 *  name: its own, for the unnamed secret, when hasSecretArg is exactly true,
 *  then each named secret's (namedSecretsOf). Each id's value is stored
 *  under commandSecretKey(id) and rides the environment as
 *  CCC_CMD_SECRET_<id>. */
export function commandSecretIds(cmd: SecretFields): string[] {
  const own = cmd.hasSecretArg === true && typeof cmd.id === 'string' && commandSecretEnvName(cmd.id) ? [cmd.id] : []
  return [...own, ...namedSecretsOf(cmd).map((s) => s.id)]
}

/** Whether a button holds any secret, its unnamed one or a named one (the
 *  lock on its chip, Send to all's refusal, the greyed reason where a
 *  secret cannot arrive). */
export function commandHoldsSecret(cmd: SecretFields): boolean {
  return cmd.hasSecretArg === true || namedSecretsOf(cmd).length > 0
}

/**
 * THE list of a button's keychain keys (2.1.3-beta.38): one key per secret
 * it holds (commandSecretIds), each <id>_cmdsecret, for each place one is
 * deleted: the bar's and Settings' Delete, a config's delete, a save that
 * drops some (droppedSecretKeys). `withOwn`: the button's own key even when
 * its record says it holds no unnamed secret, so a delete clears what an
 * earlier save may have left there, as the bar's Delete always has.
 */
export function commandSecretKeys(cmd: SecretFields, opts: { withOwn?: boolean } = {}): string[] {
  const keys = commandSecretIds(cmd).map(commandSecretKey)
  if (opts.withOwn && typeof cmd.id === 'string' && commandSecretEnvName(cmd.id)) {
    const own = commandSecretKey(cmd.id)
    if (!keys.includes(own)) keys.unshift(own)
  }
  return keys
}

/** The keys a save leaves behind, to delete on Save and not before: each the
 *  button held that the saved record does not (a named secret removed, the
 *  unnamed one turned off, or every one when the save drops them, as a kind
 *  change does). A renamed secret keeps its id, and so its key. As every
 *  edit always has, a save with no unnamed secret clears the button's own
 *  key, held or not. */
export function droppedSecretKeys(before: SecretFields, after: SecretFields): string[] {
  const kept = new Set(commandSecretKeys(after))
  return commandSecretKeys(before, { withOwn: true }).filter((k) => !kept.has(k))
}

/** What a press types for a button's secrets: for `{secret}` the reference
 *  of its unnamed secret, when it holds one, and for each `{secret:NAME}`
 *  the reference of its secret of that name; any other token stays as
 *  written. Null when the button holds no secret, so nothing is filled. A
 *  reference, never a value: main put the value in the shell's environment
 *  when the shell started. */
export function commandSecretResolver(cmd: SecretFields, isWindows: boolean): SecretResolver | null {
  const own = cmd.hasSecretArg === true && typeof cmd.id === 'string' ? commandSecretRef(cmd.id, isWindows) : null
  const named = new Map<string, string>()
  for (const s of namedSecretsOf(cmd)) {
    const ref = commandSecretRef(s.id, isWindows)
    if (ref) named.set(s.name, ref)
  }
  if (!own && named.size === 0) return null
  return (name) => (name === null ? own : named.get(name) ?? null)
}

type QuoteState = 'none' | 'single' | 'double'

/** One token in a word: where it sits, its quote state, and its name (null
 *  for the unnamed `{secret}`). */
interface ScannedToken {
  state: QuoteState
  start: number
  end: number
  name: string | null
}

interface ScannedWord {
  start: number
  end: number
  /** Word 0 of the whole text — the command name when this text is a command line. */
  isWordZero: boolean
  /** The word immediately follows a separator (`;` `|` `&`) or a newline, so it
   *  begins a NEW command regardless of which field the text came from. */
  afterSeparator: boolean
  /** The word contains a quote character somewhere. */
  hasQuote: boolean
  /** A quote region was still open when the word ended (unbalanced quotes). */
  unbalanced: boolean
  /** Each token inside this word, `{secret}` and `{secret:NAME}` alike. */
  tokens: ScannedToken[]
}

/** `\` is bash's escape, `` ` `` is PowerShell's. ANY escape ANYWHERE in the
 *  text rules out ALL of it: every line of a multi-line command, not only
 *  the line it sits on (aicc_planning#82). Escapes are what fool a quote
 *  scanner (an escaped quote read as a real quote region), and they are rare
 *  in a command/arguments field, so the safe-and-simple rule is to refuse to
 *  place a secret in any text that carries one. Moving the secret to another line of the same command does not help;
 *  removing every escape does. Over-refusing costs a literal token the user
 *  rewrites; under-refusing costs a credential. (The `lineHasEscape` name below
 *  predates multi-line commands: it means the whole text.) */
const ESCAPE_CHARS = new Set(['\\', '`'])

/** These end a command, so the NEXT word is a command name — a secret there
 *  would be run, not passed. Newline is handled as whitespace but also flips the
 *  command position (a second line is a second command). */
const SEPARATORS = new Set([';', '|', '&'])

/**
 * Split a shell line into words. A word is substitutable only when it is
 * genuinely simple (see `placementFor`); everything the scanner is not certain
 * about is left literal, so the failure direction is a command that visibly does
 * not work rather than a secret in the wrong place.
 *
 * Deliberately NOT a full shell parser. Three properties are all it needs and
 * all it guarantees: (1) it breaks words on unquoted whitespace AND on the
 * separators `;` `|` `&` and newline, so a token after a separator is seen as a
 * command name in EVERY field; (2) quote state is LOCAL to a word — it is reset
 * at each word boundary — so an unbalanced quote in one word can never shift the
 * classification of a later one; (3) if the text carries any escape char on any
 * line, the whole text is flagged (`lineHasEscape`) and every token in it, on
 * every line, is refused.
 */
function scanShellWords(text: string): { words: ScannedWord[]; lineHasEscape: boolean } {
  const words: ScannedWord[] = []
  const lineHasEscape = /[\\`]/.test(text)
  let state: QuoteState = 'none'
  let cur: ScannedWord | null = null
  // Whether the NEXT word to begin follows a separator/newline (a new command).
  // It must SURVIVE the whitespace between the separator and the word — `cd .;
  // {secret}` has a space after the `;`, and clearing the flag on that space is
  // exactly how a token after a spaced separator slipped back into an argument.
  let pendingCommand = false
  let isFirstWord = true
  const finish = (end: number) => {
    if (!cur) return
    cur.end = end
    cur.unbalanced = state !== 'none'
    words.push(cur)
    cur = null
    state = 'none' // quote state does NOT carry across a word boundary
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    // An escape consumes the next character so it cannot be read as a quote
    // boundary. The line is already poisoned by `lineHasEscape`; this only keeps
    // the scan from mis-parsing on the way through.
    if (ESCAPE_CHARS.has(ch)) { i += 1; continue }
    if (state === 'none' && /\s/.test(ch)) {
      finish(i)
      // A newline is itself a command separator; ordinary whitespace only ends a
      // word and leaves any pending separator flag alone.
      if (ch === '\n') pendingCommand = true
      continue
    }
    if (state === 'none' && SEPARATORS.has(ch)) {
      finish(i)
      pendingCommand = true
      continue
    }
    if (!cur) {
      cur = { start: i, end: text.length, isWordZero: isFirstWord, afterSeparator: pendingCommand, hasQuote: false, unbalanced: false, tokens: [] }
      isFirstWord = false
      pendingCommand = false // consumed by the word that just began
    }
    if (state === 'none' && (ch === '"' || ch === "'")) {
      state = ch === '"' ? 'double' : 'single'
      cur.hasQuote = true
      continue
    }
    if ((state === 'double' && ch === '"') || (state === 'single' && ch === "'")) {
      state = 'none'
      continue
    }
    const tok = tokenAt(text, i)
    if (tok) {
      cur.tokens.push({ state, start: i, end: i + tok.length, name: tok.name })
      i += tok.length - 1
    }
  }
  finish(text.length)
  return { words, lineHasEscape }
}

/** What can safely be done with the tokens in one word. */
type Placement =
  | 'none'
  | 'bare'
  | 'wrap'
  | 'unsafe-command-word'
  | 'unsafe-single-quoted'
  | 'unsafe-mixed-quotes'
  | 'unsafe-escaped-quote'
  | 'unsafe-unbalanced'

/** The tokens of a word that the caller fills in. */
function countedTokens(w: ScannedWord, counts: SecretTokenFilter): ScannedToken[] {
  return w.tokens.filter((t) => counts(t.name))
}

/** A token not counted is plain text to the rules below: it holds no quote,
 *  escape, separator or space, so it changes nothing they read. */
function placementFor(w: ScannedWord, isCommandLine: boolean, lineHasEscape: boolean, counts: SecretTokenFilter): Placement {
  const tokens = countedTokens(w, counts)
  if (tokens.length === 0) return 'none'
  // Any escape ANYWHERE in the text (any line) makes the quote reading
  // untrustworthy: refuse all of it, not just the escaped word (an escaped
  // quote in a neighbour shifts nothing here because state is per-word, but the
  // reading is still not one to bet a credential on). Checked before command
  // position so the message names the actual problem.
  if (lineHasEscape) return 'unsafe-escaped-quote'
  // Unbalanced quotes: we cannot tell where the value would land. Refuse.
  if (w.unbalanced) return 'unsafe-unbalanced'
  // A secret is never a command NAME. Wrapping here produces a bare quoted
  // string, which PowerShell evaluates as an expression and PRINTS — the value
  // straight into the terminal and its scrollback. Command position = word 0 of
  // a command LINE (an arguments field is appended AFTER a command, so its word
  // 0 is just another argument), OR the first word after ANY separator, which is
  // a command name in every field.
  if (w.afterSeparator || (w.isWordZero && isCommandLine)) return 'unsafe-command-word'
  const states = new Set(tokens.map((t) => t.state))
  // Single quotes suppress expansion in bash AND PowerShell, so there is no
  // reference form at all here — substituting would emit the literal reference
  // text, and wrapping breaks the user's quoting.
  if (states.has('single')) return 'unsafe-single-quoted'
  if (states.has('none')) {
    // An unquoted token in a word that ALSO carries quotes — `-H "Bearer"{secret}`.
    // Measured on PowerShell 5.1 and 7: the value becomes its OWN bare argv
    // entry, which for `curl` is consumed as the URL, so the secret leaves the
    // machine as a DNS lookup. There is no safe form; do not substitute.
    if (w.hasQuote) return 'unsafe-mixed-quotes'
    return 'wrap'
  }
  return 'bare'
}

/**
 * Replace every `{secret}` in `text` with a shell reference — or leave it
 * LITERAL where no reference form is safe.
 *
 * MEASURED, not reasoned about, against a real argv printer on Windows
 * PowerShell 5.1.26100, PowerShell 7 and bash (#371, ADR-009 pass). The rules,
 * and what each one is protecting against:
 *
 * | written                          | emitted            | why |
 * |----------------------------------|--------------------|-----|
 * | `--out {secret}`                 | `"${env:X}"`       | quoting the whole word keeps a spaced/globbing value one argument |
 * | `--out {secret}.json`            | `"${env:X}.json"`  | bare AND braced both DROP the argument — `${env:X}.json` is a member access yielding $null |
 * | `{secret}_v2`, `{secret}:x`, `--token={secret}` | whole word quoted | same |
 * | `-H "Bearer {secret}"`           | bare core inside   | already bounded; adding quotes nests wrongly and word-splits |
 * | `-H "Bearer"{secret}`            | **LEFT LITERAL**   | the quote CLOSES before the token: the value became its own argv entry, which curl consumes as the URL |
 * | `-H 'Bearer {secret}'`           | **LEFT LITERAL**   | single quotes suppress expansion in both shells |
 * | `{secret}` as the FIRST word     | **LEFT LITERAL**   | PowerShell evaluates a bare quoted string and PRINTS the value |
 *
 * Leaving it literal is the safe direction: the command visibly fails with
 * `{secret}` in it, and no value reaches the line, a log, or a broken-quoted
 * argv. `secretPlacementProblem` turns the same analysis into a sentence the
 * dialogs show, so the user is told rather than left guessing.
 *
 * This is the ONE-reference form (a terminal config's secret): it fills
 * `{secret}` only, and a `{secret:NAME}` stays as written.
 */
export function substituteSecretToken(
  text: string,
  refCore: string,
  opts: { isCommandLine?: boolean } = {},
): string {
  return substituteSecretTokens(text, (name) => (name === null ? refCore : null), opts)
}

/** Each token's reference, by its name (null for the unnamed `{secret}`); null
 *  for a token the caller does not fill in, which stays as written. A
 *  reference is a bare core (secretRefCore): the quoting is decided per word. */
export type SecretResolver = (name: string | null) => string | null

/**
 * Replace each token the resolver knows with its reference, by the table on
 * substituteSecretToken: `{secret}` and `{secret:NAME}` alike, each with its
 * own reference. A token the resolver does not know (a name with no stored
 * secret) is plain text here, and stays as written. A word with a token in an
 * unsafe placement is left exactly as written, every token in it included.
 */
export function substituteSecretTokens(
  text: string,
  resolve: SecretResolver,
  opts: { isCommandLine?: boolean } = {},
): string {
  if (typeof text !== 'string' || !text.includes(TOKEN_START)) return text
  const counts: SecretTokenFilter = (name) => resolve(name) !== null
  const { words, lineHasEscape } = scanShellWords(text)
  let out = ''
  let cursor = 0
  for (const w of words) {
    const placement = placementFor(w, opts.isCommandLine === true, lineHasEscape, counts)
    if (placement === 'none') continue
    out += text.slice(cursor, w.start)
    if (placement === 'bare' || placement === 'wrap') {
      // Each counted token gives way to its own reference; the text between
      // them, other tokens included, is kept as written.
      let filled = ''
      let at = w.start
      for (const t of countedTokens(w, counts)) {
        filled += text.slice(at, t.start) + (resolve(t.name) ?? text.slice(t.start, t.end))
        at = t.end
      }
      filled += text.slice(at, w.end)
      out += placement === 'wrap' ? `"${filled}"` : filled
    } else {
      out += text.slice(w.start, w.end) // unsafe placement: every token stays exactly as written
    }
    cursor = w.end
  }
  return out + text.slice(cursor)
}

/** aicc_planning#82: the escape rule is whole-text (see ESCAPE_CHARS), so the
 *  message says so. It used to say the secret was "on a line" with an escape
 *  and offered "move the secret to a line without one", which cannot work in a
 *  multi-line command: an escape on ANY line still blocks it. */
const escapeProblem = (token: string): string => `${token} cannot be filled in: this command has a backslash (\\) or backtick (\`) in it. Any backslash or backtick anywhere in the command, on any line, blocks the secret. Remove every one (use forward slashes in paths).`

/** A token as the user wrote it, by its name. */
const tokenWritten = (name: string | null): string => (name === null ? COMMAND_SECRET_TOKEN : namedSecretToken(name))

/**
 * Why a token in this text cannot be substituted, or null when every
 * occurrence is in a position with a safe reference form. `counts` says which
 * tokens are filled in: by default `{secret}` only (a terminal config's one
 * secret); a command button counts `{secret}` when it holds its unnamed
 * secret and each `{secret:NAME}` it holds a secret of that name for. The
 * sentence names the token as written.
 *
 * The dialogs surface this: silently leaving a token literal would look like
 * the feature is broken, and the fix is always a small rewrite of the line.
 */
export function secretPlacementProblem(text: string, opts: { isCommandLine?: boolean; counts?: SecretTokenFilter } = {}): string | null {
  const counts = opts.counts ?? UNNAMED_ONLY
  const first = typeof text === 'string' ? secretTokensIn(text).find((name) => counts(name)) : undefined
  if (first === undefined) return null
  const { words, lineHasEscape } = scanShellWords(text)
  // Text with any escape carrying a token is refused as a whole: report it
  // directly, even when the escape SWALLOWED the token's brace (`\{secret}`) so
  // no word was left to classify. Without this the token is left literal with no
  // warning, which looks like the feature silently doing nothing.
  if (lineHasEscape) return escapeProblem(tokenWritten(first))
  for (const w of words) {
    const placement = placementFor(w, opts.isCommandLine === true, lineHasEscape, counts)
    if (placement === 'none') continue
    const token = tokenWritten(countedTokens(w, counts)[0].name)
    switch (placement) {
      case 'unsafe-command-word':
        return `${token} is in the command position (the start of the line, or just after a ; | or &), where it would be run instead of passed. Put it in an argument.`
      case 'unsafe-single-quoted':
        return `${token} inside single quotes cannot be filled in (a shell does not expand anything in '…'). Use double quotes: "… ${token}".`
      case 'unsafe-mixed-quotes':
        return `${token} sits just outside a quoted section, where the value would become a separate argument. Put it inside the quotes: "… ${token}".`
      case 'unsafe-escaped-quote':
        return escapeProblem(token)
      case 'unsafe-unbalanced':
        return `${token} is in a word with an unclosed quote. Balance the quotes: "… ${token}".`
      default:
        break
    }
  }
  return null
}

/**
 * Why a secret VALUE cannot be carried intact, or null when it can. Shared by
 * both dialogs that take one (the terminal config's secret argument and the
 * command button's) so the rule cannot drift. Line breaks are refused on every
 * platform (a reference expands to one line); the rest is the PowerShell 5.1
 * re-serialisation described on `commandSecretRef`.
 */
export function secretValueProblem(value: string, isWindows: boolean): string | null {
  if (typeof value !== 'string' || value.length === 0) return null
  // NUL too: node-pty builds the env block as value + NUL, so a NUL inside a
  // value would end it early and inject a further variable.
  if (/[\r\n\0]/.test(value)) return 'A secret cannot contain a line break or NUL.'
  if (!isWindows) return null
  if (value.includes('"')) return 'On Windows a secret cannot contain a double quote ("): PowerShell cannot pass it to a command intact.'
  if (value.endsWith('\\')) return 'On Windows a secret cannot end with a backslash (\\): PowerShell would swallow the quote after it.'
  // A !NAME! pair expands under cmd's delayed expansion (/V:ON, or the
  // DelayedExpansion registry value) on the way through a .cmd shim; a lone
  // ! is inert. Same class as %NAME%, which is refused below.
  if (/!.+!/.test(value)) return 'On Windows a secret cannot contain a !name! pair: a .cmd-based tool may expand it as a variable.'
  const meta = value.match(/[&|^<>%]/)
  if (meta) return `On Windows a secret cannot contain ${meta[0]}: a .cmd-based tool would re-parse it as a command.`
  return null
}

/**
 * THE rule for what a command button types: `prompt + ' ' + args.join(' ')`,
 * with each secret token replaced by its reference when the resolver knows it
 * (commandSecretResolver: the unnamed `{secret}` and each `{secret:NAME}`,
 * by the one placement table).
 *
 * One function, used by the command bar (what is typed) AND by the dialog's
 * preview (what is shown), so the two cannot disagree. Nothing is quoted for
 * the user — an argument containing a space arrives as two, and the dialog says
 * so. Without a reference the token is left alone: a command with no stored
 * secret types `{secret}` literally, which is visible and harmless, rather than
 * silently typing nothing. So does a `{secret:NAME}` the button holds no
 * secret of that name for.
 *
 * THE FIRST FIELD IS SUBSTITUTED TOO (#371). It used to be arguments only, on
 * the reasoning that "the secret is an ARGUMENT" — but a secret can only exist
 * on a SHELL button (the toggle is not offered for a prompt or a page, and a
 * stored value is dropped if one is converted), and on a shell button that
 * field is not a prompt: it is labelled "Command to run" and is typed into the
 * terminal exactly as written. So a user writing `curl -H "Bearer {secret}"`
 * there — the natural place to write a whole invocation — got the literal token
 * typed into their shell. The resolver is non-null only for a shell button that
 * has a stored secret, so nothing a Claude prompt types can be touched by this.
 */
export function buildCommandLine(prompt: string, args: readonly string[] | undefined, resolve?: SecretResolver | null): string {
  // Emptiness is decided on what the user WROTE, before substitution: a command
  // is empty because nothing was typed, never because a token collapsed.
  const p0 = (prompt ?? '').trim()
  if (!p0) return ''
  // The prompt and the arg chips ARE one shell line once joined — its first word
  // is the program (a command position, where a secret is blocked), every chip
  // after it is an argument unless it follows a `; | &` or newline. So join
  // first and substitute the whole line ONCE: substituting the fields separately
  // could not see a separator at the field boundary (a trailing `;` in the
  // prompt with the secret as the first chip), which would have leaked.
  const joined0 = args && args.length > 0 ? `${p0} ${args.join(' ')}` : p0
  return (resolve ? substituteSecretTokens(joined0, resolve, { isCommandLine: true }) : joined0).trim()
}
