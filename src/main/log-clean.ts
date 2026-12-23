/**
 * The one place a line of the app log is cleaned (#849). debug-logger.ts passes
 * every record through here before it is written or printed, so no caller has to.
 *
 * In this order, because each step depends on the one before:
 *  1. only as much as a record can hold is read;
 *  2. escape sequences and every character nobody can see are taken OUT, with
 *     nothing in their place, so a value one of them split is whole again;
 *  3. tokens, keys and passwords are replaced, by the app's two lists of token
 *     shapes and by the rules below;
 *  4. the address of a machine the app knows reads as that machine, by the
 *     reader the caller hands in (log-facts.ts);
 *  5. any other name at a machine, email or address with a port reads "an address".
 *
 * Folders and file paths stay: a line that cannot say where is no use. A rule
 * starts at the start of a word, or takes what it reads to the end of its
 * quoted text or line, so it reads a text once; the one that reads over line
 * breaks, a list or an object under a secret's name, stops after LIST_ITEMS
 * items and then takes the rest of the line it began on, and what it may read in
 * vain in one text is bounded too (UNCLOSED_MAX).
 */
import { stripCompleteAnsi } from './ansi-strip'
import { removeSpoofableText } from '../shared/safe-text'
import { redactTokens } from './github/security/token-redactor'
import { redactSecrets } from './hooks/hook-payload-redactor'

export const LOG_RECORD_MAX = 32 * 1024
/** What is read past the record's limit, and how far back a cut looks for the end of a word. */
const SPARE = 4096
const LEFT_OUT = '[REDACTED]'
const ADDRESS = 'an address'

function cutAtWord(text: string, max: number): string {
  if (text.length <= max) return text
  const head = text.slice(0, max)
  const at = Math.max(head.lastIndexOf(' '), head.lastIndexOf('\n'), head.lastIndexOf(','))
  return at > Math.max(0, max - SPARE) ? head.slice(0, at) : head.replace(/[\ud800-\udbff]$/, '')
}

/** Complete escape sequences go whole. Of an unfinished one only its escape character goes, with the rest
 *  nobody can see: the words behind it stay, as nothing follows them here. */
export function seen(text: string): string {
  return removeSpoofableText(stripCompleteAnsi(text))
}

// A word for a secret, however a name writes it: client_secret, apiKey, AWS_SECRET_ACCESS_KEY. A plural or a
// longer word (tokens, tokenCount) is a count, not a secret.
const SECRET_WORD = '(?:password|passwd|passphrase|secret|token|api[_-]?key|private[_-]?key|credentials?|cookie|session[_-]?key)' +
  '(?:[_.-]?(?:access[_-]?key|key|value|hash|string|base64|b64))?'
const SECRET_NAME = new RegExp(`(?:${SECRET_WORD}|authorization)$`, 'i')
/** A value under such a name that says only whether there is one. */
const NO_SECRET = /^(?:true|false|null|undefined|none|yes|no|n\/a|<redacted>|\[REDACTED\])[).\]]*$/i

// A private key block, to its end or, cut off, to the end of the text.
const PRIVATE_KEY = /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY[A-Z ]{0,20}-----(?:[\s\S]{0,16384}?-----END [A-Z0-9 ]{0,40}PRIVATE KEY[A-Z ]{0,20}-----|[\s\S]*)/g
// An authorization value, to the end of its quoted text or of its line. A word for a scheme it begins with stays,
// and one already left out is left as it is.
const SCHEME = String.raw`(?:(?:bearer|basic|token|apikey)[ \t]{1,8})?`
const ALREADY = String.raw`${SCHEME}\[REDACTED\]`
const AUTHORIZATION_NAME = String.raw`authorization(?:\\*["'])?[ \t]{0,8}[:=][ \t]{0,8}`
// What stands in single quotes, also over the apostrophe a shell or a doubled quote writes.
const SINGLE_QUOTED = String.raw`(?:'\\{1,8}''|''(?![\s"',;&})\]])|[^'\r\n])+`
// The value in quotes of its own.
const AUTHORIZATION_QUOTED = new RegExp(
  String.raw`(${AUTHORIZATION_NAME})(?:(\\+["'])(?!${ALREADY})(${SCHEME})(?:(?!(?<!\\)\2)[^\r\n])+|(")(?!${ALREADY})(${SCHEME})(?:\\.|[^"\\\r\n])+|(')(?!${ALREADY})(${SCHEME})${SINGLE_QUOTED})`, 'gi')
// The header inside a quoted argument: it ends where that argument's quote does, however deep in JSON it stands.
const AUTHORIZATION_ARGUMENT = new RegExp(
  String.raw`(?<quote>(?<!\\)\\*["'])(authorization[ \t]{0,8}[:=][ \t]{0,8}${SCHEME})(?![ \t]*(?:\\*["']|${ALREADY}))(?:(?!(?<!\\)\k<quote>)[^\r\n])+`, 'gi')
// Any other: the rest of the line. A JSON word that says there is none stays.
const AUTHORIZATION_BARE = new RegExp(
  String.raw`(${AUTHORIZATION_NAME}${SCHEME})(?![ \t]*(?:\\*["']|${ALREADY}|(?:null|true|false|undefined)(?![A-Za-z0-9])|\[\]|\{\}))[^\r\n]+`, 'gi')
// A list or an object under a secret's name goes whole, to its closing bracket, with the brackets inside its
// strings not counted. One that holds another, is never closed or is longer than this goes to the end of its line.
const LIST_ITEMS = 4096
const items = (level: string): string =>
  String.raw`(?:(?<${level}>\\+["'])(?:(?!(?<!\\)\k<${level}>)[^\r\n])*(?<!\\)\k<${level}>|"(?:\\.|[^"\\\r\n])*"|'[^'\r\n]*'|\\+(?![\\"'])|[^\[\]{}"'\\]){0,${LIST_ITEMS}}`
const WHOLE_NAME = new RegExp(
  String.raw`(?:${SECRET_WORD}|authorization)(?:\\*["'])?[ \t]{0,8}[:=][ \t]{0,8}(?!\[\]|\{\}|\[REDACTED\])(?=[\[{])`, 'gi')
const LIST = new RegExp(String.raw`\[${items('level')}(?<closed>\])?`, 'y')
const OBJECT = new RegExp(String.raw`\{${items('level')}(?<closed>\})?`, 'y')
/** How much of one text is read behind brackets that are never closed. Each may read over all the next ones, so
 *  without this the work grows with the square of the text. Past it the rest of the text goes, unread. */
const UNCLOSED_MAX = 4 * LOG_RECORD_MAX

function wholeLists(text: string): string {
  let out = ''
  let done = 0
  let unclosed = 0
  WHOLE_NAME.lastIndex = 0
  while (WHOLE_NAME.exec(text)) {
    const at = WHOLE_NAME.lastIndex
    const rule = text[at] === '[' ? LIST : OBJECT
    rule.lastIndex = at
    const closed = rule.exec(text)?.groups?.closed
    let end = rule.lastIndex
    if (!closed) {
      unclosed += end - at
      end = unclosed > UNCLOSED_MAX ? text.length : at + text.slice(at).search(/[\r\n]|$/)
    }
    out += text.slice(done, at) + LEFT_OUT
    WHOLE_NAME.lastIndex = done = end
  }
  return out + text.slice(done)
}

// A cookie header holds several values: everything behind its name goes, to the end of the line.
const COOKIE = /(cookie[ \t]{0,8}:[ \t]{0,8})(?=[^\r\n"'=]{0,256}=)[^\r\n]+/gi
const BEARER = /\b(Bearer|Basic)([ \t]{1,8})([A-Za-z0-9._~+/=-]{8,})/gi
const WEB_TOKEN = /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]*\.[A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]*){0,2}/g
// The sign-in inside an address of the web, and one whose password holds ? or #.
const WEB_SIGN_IN = /(\b[a-z][a-z0-9+.-]{0,31}:\/\/)[^\s/?#"<>`\\]{1,1024}@/gi
const WEB_PASSWORD = /(\b[a-z][a-z0-9+.-]{0,31}:\/\/)[^\s/?#"<>:@]{1,256}:(?!\d{1,5}(?:[/?#]|$))[^\s/"<>]{1,1024}@/gi
// A quoted value, here and below: however deep in JSON it stands, a quote behind backslashes ends at the same
// quote behind as many; in double quotes it goes past what is escaped in it. A bare value goes on over a run of
// quotes and backslashes (and, after an option, commas) that more of the word follows, not over one that a
// closing bracket follows.
const OPTION = /(--(?:[A-Za-z0-9]{1,32}-){0,8}(?:token|password|passwd|passphrase|secret|api-?key|credential)(?![A-Za-z0-9_-]))(\\*["'],[ \t]{0,8}|=|[ \t]{1,8})(?:(\\+["'])(?:(?!(?<!\\)\3)[^\r\n])+|(")(?:\\.|[^"\\\r\n])+|(')(?:'\\{1,8}''|''(?![\s"',;&})\]])|[^'\r\n])+|(?![-[]|\\*["'])\\*[^\s"',\\\]]+(?:(?:["'\\]+|,+)[^\s"',\\\]})][^\s"',\\\]]*)*)/gi
const KEYED = new RegExp(
  String.raw`(${SECRET_WORD}(?:\\*["'])?[ \t]{0,8}[:=][ \t]{0,8})` +
  String.raw`(?:(\\+["'])((?:(?!(?<!\\)\2)[^\r\n])+)|(")((?:\\.|[^"\\\r\n])+)|(')(${SINGLE_QUOTED})|((?![{\[]|\\+["'])\\*[^\s,;&}"'\\]+(?:["'\\]+[^\s,;&}"'\])\\]+)*))`, 'gi')

function secrets(text: string): string {
  const shaped = redactTokens(wholeLists(text.replace(PRIVATE_KEY, LEFT_OUT))
    .replace(AUTHORIZATION_ARGUMENT, `$1$2${LEFT_OUT}`)
    .replace(AUTHORIZATION_QUOTED, (_all, name: string, q1?: string, s1?: string, q2?: string, s2?: string, q3?: string, s3?: string) => `${name}${q1 ?? q2 ?? q3 ?? ''}${s1 ?? s2 ?? s3 ?? ''}${LEFT_OUT}`)
    .replace(AUTHORIZATION_BARE, `$1${LEFT_OUT}`)
    .replace(COOKIE, `$1${LEFT_OUT}`)
    // "Basic authentication" is prose: a value after the word has a digit, a mark or a capital inside it.
    .replace(BEARER, (all, word: string, gap: string, value: string) => (/[\d._~+/=]|.[A-Z]/.test(value) ? `${word}${gap}${LEFT_OUT}` : all))
    .replace(WEB_TOKEN, LEFT_OUT)
    .replace(WEB_SIGN_IN, `$1${LEFT_OUT}@`)
    .replace(WEB_PASSWORD, `$1${LEFT_OUT}@`)
    .replace(OPTION, (_all, option: string, gap: string, q1?: string, q2?: string, q3?: string) => `${option}${gap}${q1 ?? q2 ?? q3 ?? ''}${LEFT_OUT}`))
  return redactSecrets(shaped.replace(KEYED, (all: string, name: string, q1?: string, v1?: string, q2?: string, v2?: string, q3?: string, v3?: string, bare?: string) =>
    (NO_SECRET.test(v1 ?? v2 ?? v3 ?? bare ?? '') ? all : `${name}${q1 ?? q2 ?? q3 ?? ''}${LEFT_OUT}`)))
}

// name@host, also as an address of the web writes it (%40). A name may be written with combining marks.
const AT_HOST = /(?<![\p{L}\p{M}\p{N}._%+-])[\p{L}\p{M}\p{N}._%+-]{1,256}(?:@|%40)(\[[0-9A-Za-z:.%]{2,64}\]|[\p{L}\p{N}][\p{L}\p{M}\p{N}.-]{0,253})/gu
// Not a machine: a package's version, a picture's size (icon@2x.png), and a package's channel where no port follows.
const PACKAGE_VERSION = /^(?:v?\d+(?:\.(?:\d+|x)){0,2}(?:-[\w.-]+)?|\dx\.(?:png|jpe?g|gif|webp|svg))$/i
const PACKAGE_CHANNEL = /^(?:latest|next|rc|canary)$/i
const PORT_NEXT = /:\d/y
// This computer's own two addresses say nothing about anyone: they stay.
const IPV4_PORT = /(?<![\d.])(?!127\.|0\.0\.0\.0)(?:\d{1,3}\.){3}\d{1,3}:\d{1,5}(?!\d)/g
const IPV6_PORT = /\[(?!::1\]|::\])(?=[^\]\s]{0,64}:[^\]\s]{0,64}:)[0-9A-Fa-f:.]{2,64}(?:%[\w.-]{1,32})?\]:\d{1,5}/g

function addresses(text: string): string {
  return text
    .replace(AT_HOST, (all: string, host: string, at: number, whole: string) => {
      const name = host.replace(/[.-]+$/, '')
      PORT_NEXT.lastIndex = at + all.length
      const kept = PACKAGE_VERSION.test(name) || (PACKAGE_CHANNEL.test(name) && !PORT_NEXT.test(whole))
      return kept ? all : `${ADDRESS}${host.slice(name.length)}`
    })
    .replace(IPV4_PORT, ADDRESS)
    .replace(IPV6_PORT, ADDRESS)
}

/** One text as the log may hold it, at most `max` characters and cut at the end of a word. Line breaks are
 *  kept: the logger writes them into its record, or indents under it. `known` names the machines the app knows
 *  in the text, between the secrets and the other addresses. */
export function cleanLogText(text: string, max: number = LOG_RECORD_MAX, known?: (text: string) => string): string {
  const read = cutAtWord(text, max + SPARE)
  const kept = secrets(seen(read))
  const clean = addresses(known ? known(kept) : kept)
  return read.length === text.length && clean.length <= max ? clean : `${cutAtWord(clean, max)}...[truncated]`
}

// A call that shows only part of a long text cleans it first and cuts it after, so the cut never takes away
// what a rule has to see. Far more than what is shown is cleaned.

/** The first `max` characters of a text as the log may hold it. */
export function cleanLogHead(text: string, max: number): string {
  const read = text.slice(0, max + SPARE)
  return cleanLogText(read, 2 * read.length + SPARE).slice(0, max).replace(/[\ud800-\udbff]$/, '')
}

/** The last `max` characters of a text as the log may hold it. The spare part in front goes in any case, also
 *  where cleaning made the text shorter: what it begins with may have lost its name to the cut. */
export function cleanLogTail(text: string, max: number): string {
  const read = text.slice(-(max + SPARE))
  return cleanLogText(read, 2 * read.length + SPARE).slice(read.length < text.length ? SPARE : 0).slice(-max).replace(/^[\udc00-\udfff]/, '')
}

/** A command line as the log names it: its options' names, never a value. */
export function optionNames(args: readonly string[]): string {
  return args.map((a) => /^--?[A-Za-z][\w-]*(?=$|=)/.exec(a)?.[0]).filter((name) => name !== undefined).join(' ')
}

/** JSON.stringify's replacer for an object handed to a log call. A value under a secret's name is left out;
 *  a string is cleaned of what cannot be seen BEFORE it is written as JSON, where such a character is six
 *  ordinary ones. The finished text goes through cleanLogText as any other. */
export function cleanLogValue(key: string, value: unknown): unknown {
  if (value !== null && value !== undefined && typeof value !== 'boolean' && value !== '' && SECRET_NAME.test(key)) return LEFT_OUT
  return typeof value === 'string' ? seen(cutAtWord(value, LOG_RECORD_MAX + SPARE)) : value
}
