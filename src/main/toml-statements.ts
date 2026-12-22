// The app's one reader of TOML, the form some assistants keep their settings
// in. It reads a whole file into statements: each key with its full path, its
// value's text and decoded value, each table header, where each begins and
// ends, and the comments. It takes what the parser of the programs that write
// these files takes (TOML 1.1, as the Rust `toml` 0.9 crate reads it) and no
// more: anything it is not sure of is `{ ok: false, line }`, never a guess,
// since a caller may copy a value it read into a file such a program loads. It
// reads no file and writes nothing.

/** A decoded value: every way of writing one value gives the same, two values
 *  never. Numbers keep their type and are in one form; a table's entries are
 *  sorted by key, so the order it is written in does not count. */
export type TomlValue =
  | { type: 'string' | 'integer' | 'float' | 'datetime'; value: string }
  | { type: 'boolean'; value: boolean }
  | { type: 'array'; value: TomlValue[] }
  | { type: 'table'; value: Array<[string, TomlValue]> }

export interface TomlKeyValue {
  /** The key's full path from the root, decoded. */
  path: string[]
  /** The value as written. */
  raw: string
  value: TomlValue
  /** Under a [[...]] header or inside an array: the path alone does not name it. */
  inArray: boolean
}

export type TomlStatement = {
  /** Offsets of its first character and the one after its last: a comment
   *  after it and its line end are not part of it. */
  start: number
  end: number
  line: number
  /** The header it stands under ([] at the root); a header's own path. */
  table: string[]
} & (
  | (TomlKeyValue & { kind: 'key'; /** Keys written inside inline tables of the value. */ inner: TomlKeyValue[] })
  | { kind: 'table' | 'array-table'; path: string[]; inArray: boolean }
)

export interface TomlComment { start: number; end: number; line: number; text: string }

export type TomlRead =
  | { ok: true; statements: TomlStatement[]; comments: TomlComment[] }
  | { ok: false; line: number }

/** The text of a value written as a single-line string; null for any other. */
export function singleLineString(kv: Pick<TomlKeyValue, 'raw' | 'value'>): string | null {
  return kv.value.type === 'string' && !/^(?:"""|''')/.test(kv.raw) ? kv.value.value : null
}

/** How deep the parser lets values nest, and how long a key may be. */
const MAX_DEPTH = 80

class Refused {
  constructor(readonly at: number) {}
}
function fail(at: number): never {
  throw new Refused(at)
}

// ---------------------------------------------------------------------------
// Unquoted values
// ---------------------------------------------------------------------------

const INTEGER = /^[+-]?(?:0|[1-9](?:_?\d)*)$/
const RADIX = /^0(?:x[0-9A-Fa-f](?:_?[0-9A-Fa-f])*|o[0-7](?:_?[0-7])*|b[01](?:_?[01])*)$/
const FLOAT = /^[+-]?(?:0|[1-9](?:_?\d)*)(?:\.\d(?:_?\d)*(?:[eE][+-]?\d(?:_?\d)*)?|[eE][+-]?\d(?:_?\d)*)$/
const INF_NAN = /^([+-]?)(inf|nan)$/
/** A date with an optional time and offset, or a time of day. */
const DATETIME = /^(?:(\d{4})-(\d\d)-(\d\d)(?:[Tt ](\d\d):(\d\d)(?::(\d\d)(?:\.(\d+))?)?([Zz]|[+-]\d\d:\d\d)?)?|(\d\d):(\d\d)(?::(\d\d)(?:\.(\d+))?)?)$/

function datetime(text: string): TomlValue | null {
  const m = DATETIME.exec(text)
  if (!m) return null
  const [, y, mo, d, h1, mi1, s1, f1, zone, h2, mi2, s2, f2] = m
  const hour = h1 ?? h2
  let out = ''
  if (y !== undefined) {
    const year = Number(y)
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][Number(mo) - 1]
    if (days === undefined || Number(d) < 1 || Number(d) > days) return null
    out = `${y}-${mo}-${d}`
  }
  if (hour !== undefined) {
    const minute = mi1 ?? mi2
    const second = s1 ?? s2 ?? '00'
    if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 60) return null
    const fraction = (f1 ?? f2 ?? '').slice(0, 9).replace(/0+$/, '')
    out += `${out ? 'T' : ''}${hour}:${minute}:${second}${fraction ? `.${fraction}` : ''}`
  }
  if (zone !== undefined) {
    if (zone.length === 1) out += 'Z'
    else if (Number(zone.slice(1, 3)) > 23 || Number(zone.slice(4)) > 59) return null
    else out += zone === '-00:00' ? '+00:00' : zone
  }
  return { type: 'datetime', value: out }
}

/** A value written without quotes or brackets. */
function scalar(text: string, at: number): TomlValue {
  if (text === 'true' || text === 'false') return { type: 'boolean', value: text === 'true' }
  const plain = text.replace(/_/g, '')
  if (INTEGER.test(text) || RADIX.test(text)) {
    const n = BigInt(plain.replace(/^\+/, ''))
    if (n < -(2n ** 63n) || n >= 2n ** 63n) fail(at)
    return { type: 'integer', value: String(n) }
  }
  if (FLOAT.test(text)) {
    const n = Number(plain)
    if (!Number.isFinite(n)) fail(at)
    // String(-0) is '0': a float's zero keeps its sign.
    return { type: 'float', value: Object.is(n, -0) ? '-0' : String(n) }
  }
  const special = INF_NAN.exec(text)
  if (special) return { type: 'float', value: special[2] === 'nan' ? 'nan' : special[1] === '-' ? '-inf' : 'inf' }
  return datetime(text) ?? fail(at)
}

// ---------------------------------------------------------------------------
// Which keys may still be set, as the parser holds them
// ---------------------------------------------------------------------------

interface Table {
  /** Made on the way to another name, not by a header of its own. */
  implicit: boolean
  /** Made by a dotted key. */
  dotted: boolean
  children: Map<string, Table | Table[] | TomlValue>
}

const newTable = (implicit = false, dotted = false): Table => ({ implicit, dotted, children: new Map() })

/** `a.b.c = value` in `table`: dotted keys add only to what dotted keys or a
 *  header's path made. */
function define(table: Table, parts: string[], value: TomlValue, at: number): void {
  let t = table
  for (const part of parts.slice(0, -1)) {
    let next = t.children.get(part)
    if (next === undefined) t.children.set(part, (next = newTable(true, true)))
    if (!('children' in next) || !next.implicit) fail(at)
    t = next
  }
  const last = parts[parts.length - 1]
  if ((parts.length > 1 && !t.dotted) || t.children.has(last)) fail(at)
  t.children.set(last, value)
}

/** `[a.b]` or `[[a.b]]`: the table its keys go into, and whether it stands
 *  under an array of tables. */
function header(root: Table, parts: string[], array: boolean, at: number): { into: Table; inArray: boolean } {
  let t = root
  let inArray = array
  for (const part of parts.slice(0, -1)) {
    let next = t.children.get(part)
    if (next === undefined) t.children.set(part, (next = newTable(true)))
    if (Array.isArray(next)) {
      inArray = true
      next = next[next.length - 1]
    }
    if (!('children' in next)) fail(at)
    t = next
  }
  const last = parts[parts.length - 1]
  const own = t.children.get(last)
  const fresh = newTable()
  if (array) {
    if (own === undefined) t.children.set(last, [fresh])
    else if (Array.isArray(own)) own.push(fresh)
    else fail(at)
    return { into: fresh, inArray }
  }
  if (own === undefined) {
    t.children.set(last, fresh)
    return { into: fresh, inArray }
  }
  if (Array.isArray(own) || !('children' in own) || !own.implicit || own.dotted) fail(at)
  own.implicit = false
  return { into: own, inArray }
}

/** An inline table's decoded value. */
function decoded(table: Table): TomlValue {
  const entries = [...table.children].map(([key, v]): [string, TomlValue] => [key, 'children' in v ? decoded(v) : (v as TomlValue)])
  return { type: 'table', value: entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)) }
}

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

const ESCAPES: Record<string, string> = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', e: '\u001b', '"': '"', '\\': '\\' }

/** A character a string or a comment may hold as written: no control character but a tab. */
const isPlain = (c: string): boolean => c === '\t' || (c >= ' ' && c !== '\u007f')

export function readTomlStatements(src: string): TomlRead {
  let i = src.charCodeAt(0) === 0xfeff ? 1 : 0
  let counted = 0
  let lines = 1
  const lineOf = (at: number): number => {
    if (at < counted) { counted = 0; lines = 1 }
    for (; counted < at; counted++) if (src[counted] === '\n') lines++
    return lines
  }
  const comments: TomlComment[] = []

  const ws = (): void => { while (src[i] === ' ' || src[i] === '\t') i++ }
  const newline = (): boolean => {
    const width = src[i] === '\n' ? 1 : src.startsWith('\r\n', i) ? 2 : 0
    i += width
    return width > 0
  }
  const comment = (): void => {
    const start = i
    while (i < src.length && src[i] !== '\n' && src[i] !== '\r') {
      if (!isPlain(src[i])) fail(i)
      i++
    }
    comments.push({ start, end: i, line: lineOf(start), text: src.slice(start, i) })
  }
  /** Space, comments and line ends. */
  const skip = (): void => {
    do {
      ws()
      if (src[i] === '#') comment()
    } while (newline())
  }

  function escape(): string {
    const e = src[i + 1]
    if (e !== undefined && Object.hasOwn(ESCAPES, e)) {
      i += 2
      return ESCAPES[e]
    }
    const width = e === 'x' ? 2 : e === 'u' ? 4 : e === 'U' ? 8 : 0
    const hex = src.slice(i + 2, i + 2 + width)
    if (width === 0 || hex.length !== width || !/^[0-9A-Fa-f]+$/.test(hex)) fail(i)
    const code = parseInt(hex, 16)
    if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) fail(i)
    i += 2 + width
    return String.fromCodePoint(code)
  }

  /** A string of any of the four kinds, at its opening quote. */
  function string(): string {
    const at = i
    const quote = src[i]
    const triple = quote.repeat(3)
    const multi = src.startsWith(triple, i)
    i += multi ? 3 : 1
    if (multi) newline()
    let out = ''
    for (;;) {
      const c = src[i]
      if (c === undefined) fail(at)
      if (c === quote) {
        if (!multi) {
          i++
          return out
        }
        if (src.startsWith(triple, i)) {
          // Up to two more quotes of the same kind belong to the string.
          let n = 3
          while (n < 5 && src[i + n] === quote) n++
          i += n
          return out + quote.repeat(n - 3)
        }
      }
      if (c === '\\' && quote === '"') {
        if (multi && /[ \t\r\n]/.test(src[i + 1] ?? '')) {
          // A backslash at a line's end: it and the space and line ends after it.
          i++
          ws()
          if (!newline()) fail(i)
          do ws()
          while (newline())
        } else out += escape()
        continue
      }
      const from = i
      if (multi && newline()) {
        out += src.slice(from, i)
        continue
      }
      if (!isPlain(c)) fail(i)
      out += c
      i++
    }
  }

  /** A key, dotted or not, and the space after it: its parts, decoded. */
  function key(): string[] {
    const bare = /[A-Za-z0-9_-]+/y
    const parts: string[] = []
    for (;;) {
      ws()
      const c = src[i]
      if (c === '"' || c === "'") {
        if (src.startsWith(c.repeat(3), i)) fail(i)
        parts.push(string())
      } else {
        bare.lastIndex = i
        const word = bare.exec(src)?.[0] ?? fail(i)
        parts.push(word)
        i += word.length
      }
      if (parts.length > MAX_DEPTH) fail(i)
      ws()
      if (src[i] !== '.') return parts
      i++
    }
  }

  /** The value at `i`; each key written inside it goes into `inner`. */
  function value(path: string[], depth: number, inArray: boolean, inner: TomlKeyValue[]): TomlValue {
    const at = i
    const open = src[i]
    if (open === '"' || open === "'") return { type: 'string', value: string() }
    if (open === '[' || open === '{') {
      if (depth >= MAX_DEPTH) fail(i)
      i++
      const close = open === '[' ? ']' : '}'
      const items: TomlValue[] = []
      const table = newTable()
      for (;;) {
        skip()
        if (i >= src.length) fail(at)
        if (src[i] === close) break
        if (open === '[') items.push(value(path, depth + 1, true, inner))
        else {
          const from = i
          const parts = key()
          skip()
          if (src[i] !== '=') fail(i)
          i++
          skip()
          const full = [...path, ...parts]
          const slot = inner.length
          const start = i
          const v = value(full, depth + 1, inArray, inner)
          inner.splice(slot, 0, { path: full, raw: src.slice(start, i), value: v, inArray })
          define(table, parts, v, from)
        }
        skip()
        if (src[i] === close) break
        if (src[i] !== ',') fail(i < src.length ? i : at)
        i++
      }
      i++
      return open === '[' ? { type: 'array', value: items } : decoded(table)
    }
    const word = /[^=,[\]{} \t#\r\n]*/y
    const take = (): void => {
      word.lastIndex = i
      i += word.exec(src)![0].length
    }
    take()
    // A date may be followed by one space and a time of day.
    if (/^\d{4}-\d\d-\d\d$/.test(src.slice(at, i)) && /^ \d\d:/.test(src.slice(i, i + 4))) {
      i++
      take()
    }
    return scalar(src.slice(at, i), at)
  }

  const root = newTable()
  let current = root
  let table: string[] = []
  let inArray = false
  const statements: TomlStatement[] = []
  try {
    for (;;) {
      skip()
      if (i >= src.length) return { ok: true, statements, comments }
      const start = i
      const line = lineOf(start)
      if (src[i] === '[') {
        const array = src[i + 1] === '['
        const close = array ? ']]' : ']'
        i += close.length
        table = key()
        if (!src.startsWith(close, i)) fail(i)
        i += close.length
        ;({ into: current, inArray } = header(root, table, array, start))
        statements.push({ kind: array ? 'array-table' : 'table', path: table, table, inArray, start, end: i, line })
      } else {
        const parts = key()
        if (src[i] !== '=') fail(i)
        i++
        ws()
        const path = [...table, ...parts]
        const inner: TomlKeyValue[] = []
        const from = i
        const v = value(path, 0, inArray, inner)
        define(current, parts, v, start)
        statements.push({ kind: 'key', path, raw: src.slice(from, i), value: v, inArray, inner, table, start, end: i, line })
      }
      // Only space and a comment may follow on its line.
      ws()
      if (src[i] === '#') comment()
      if (i < src.length && !newline()) fail(i)
    }
  } catch (e) {
    if (e instanceof Refused) return { ok: false, line: lineOf(e.at) }
    throw e
  }
}
