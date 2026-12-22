// The app's one TOML reader (src/main/toml-statements.ts): a settings file read
// into statements (each key with its path, its text and its decoded value, each
// header, where each begins and ends, and the comments), taking what the
// parser of the programs that write these files takes (TOML 1.1) and answering
// invalid, with the line, for anything it is not sure of.
import { describe, it, expect } from 'vitest'
import { readTomlStatements, singleLineString } from '../../../src/main/toml-statements'
import type { TomlStatement } from '../../../src/main/toml-statements'

function read(src: string) {
  const got = readTomlStatements(src)
  if (!got.ok) throw new Error(`invalid at line ${got.line}: ${JSON.stringify(src)}`)
  return got
}

/** One statement as a row: kind, path, the header it stands under, its text in
 *  the file (where it begins and ends), its value's text and its line. */
function rows(src: string) {
  return read(src).statements.map((s) => [
    s.kind, s.path.join('|'), s.table.join('|'), src.slice(s.start, s.end), s.kind === 'key' ? s.raw : '', s.line,
  ])
}

const value = (text: string) => {
  const s = read(`k = ${text}`).statements[0]
  if (s.kind !== 'key') throw new Error('not a key')
  return s.value
}

/** Every key a file sets, its own and inside inline tables, as path and value. */
function leaves(src: string): string[] {
  const out: string[] = []
  for (const s of read(src).statements) {
    if (s.kind !== 'key') continue
    for (const e of [s, ...s.inner]) {
      if (e.value.type !== 'table') out.push(`${e.path.join('.')}=${JSON.stringify(e.value)}`)
    }
  }
  return out.sort()
}

describe('toml statements', () => {
  it('gives each key and header with its path, header, text, begin, end and line', () => {
    const src = [
      'model = "gpt"',
      '',
      '[sandbox_workspace_write]  # c',
      'writable_roots = [ "/a", # inside',
      '  "/b" ]',
      '  network_access = true   ',
      '',
    ].join('\n')
    expect(rows(src)).toEqual([
      ['key', 'model', '', 'model = "gpt"', '"gpt"', 1],
      ['table', 'sandbox_workspace_write', 'sandbox_workspace_write', '[sandbox_workspace_write]', '', 3],
      ['key', 'sandbox_workspace_write|writable_roots', 'sandbox_workspace_write',
        'writable_roots = [ "/a", # inside\n  "/b" ]', '[ "/a", # inside\n  "/b" ]', 4],
      ['key', 'sandbox_workspace_write|network_access', 'sandbox_workspace_write', 'network_access = true', 'true', 6],
    ])
    expect(read(src).statements.map((s) => [s.start, s.end])).toEqual([[0, 13], [15, 40], [46, 88], [91, 112]])
    expect(read(src).comments.map((c) => [c.text, c.line, src.slice(c.start, c.end)])).toEqual([
      ['# c', 3, '# c'], ['# inside', 4, '# inside'],
    ])
  })

  it('reads arrays of tables, quoted and dotted keys, and says what stands under an array', () => {
    const src = '[[a.b]]\nx = 1\n[a.b.c]\n"d.e" = 2\n[ "f" . g ]\nh . \'i j\' . k = 3\n'
    expect(rows(src)).toEqual([
      ['array-table', 'a|b', 'a|b', '[[a.b]]', '', 1],
      ['key', 'a|b|x', 'a|b', 'x = 1', '1', 2],
      ['table', 'a|b|c', 'a|b|c', '[a.b.c]', '', 3],
      ['key', 'a|b|c|d.e', 'a|b|c', '"d.e" = 2', '2', 4],
      ['table', 'f|g', 'f|g', '[ "f" . g ]', '', 5],
      ['key', 'f|g|h|i j|k', 'f|g', "h . 'i j' . k = 3", '3', 6],
    ])
    expect(read(src).statements.map((s) => s.inArray)).toEqual([true, true, true, true, false, false])
  })

  it('keeps offsets with a byte-order mark and CRLF line ends, and does not take a header in a string for one', () => {
    const src = '\ufeffa = 1\r\n[t]\r\nb = """\r\n[not]\r\n"""\r\n'
    const got = read(src)
    expect(got.statements.map((s) => [s.kind, s.path.join('.'), s.start, s.end, s.line])).toEqual([
      ['key', 'a', 1, 6, 1], ['table', 't', 8, 11, 2], ['key', 't.b', 13, 32, 3],
    ])
    const b = got.statements[2]
    expect(b.kind === 'key' && b.value).toEqual({ type: 'string', value: '[not]\r\n' })
  })

  describe('one value written in every way TOML has', () => {
    const same = (texts: string[], want: unknown) => {
      for (const t of texts) expect(value(t), t).toEqual(want)
    }

    it('strings of all four kinds and their escapes', () => {
      same(
        ['"a\\tb"', "'a\tb'", '"""a\tb"""', "'''\na\tb'''", '"a\\x09b"', '"a\\u0009b"', '"""\\\n   a\tb\\\n   """', '"""a\tb\\\n\n  \n"""'],
        { type: 'string', value: 'a\tb' },
      )
      same(['"""a"b""c"""', "'a\"b\"\"c'"], { type: 'string', value: 'a"b""c' })
      same(['"""x""""', '"x\\""'], { type: 'string', value: 'x"' })
      same(['"""x"""""', "'x\"\"'"], { type: 'string', value: 'x""' })
      same(['"\\e\\\\"', '"\\U0000001B\\\\"'], { type: 'string', value: '\u001b\\' })
    })

    it('numbers, and an integer is not a float or a string', () => {
      same(['1000', '1_000', '+1000', '0x3e8', '0x3_E8', '0o1750', '0b1111101000'], { type: 'integer', value: '1000' })
      same(['1000.0', '1e3', '1E+03', '+1_000.0', '10_00e0'], { type: 'float', value: '1000' })
      same(['0', '-0', '+0'], { type: 'integer', value: '0' })
      // A float's zero keeps its sign: -0.0 and 0.0 are two values.
      same(['0.0', '+0.0', '0e0', '0e-0'], { type: 'float', value: '0' })
      same(['-0.0', '-0e0'], { type: 'float', value: '-0' })
      same(['"1000"'], { type: 'string', value: '1000' })
      same(['inf', '+inf'], { type: 'float', value: 'inf' })
      same(['-inf'], { type: 'float', value: '-inf' })
      same(['nan', '-nan'], { type: 'float', value: 'nan' })
      same(['-9223372036854775808'], { type: 'integer', value: '-9223372036854775808' })
      same(['0x7fffffffffffffff'], { type: 'integer', value: '9223372036854775807' })
      same(['true'], { type: 'boolean', value: true })
    })

    it('dates and times', () => {
      same(['1979-05-27T07:32:00Z', '1979-05-27 07:32:00z', '1979-05-27t07:32Z'], { type: 'datetime', value: '1979-05-27T07:32:00Z' })
      same(['1979-05-27T07:32:00-07:00'], { type: 'datetime', value: '1979-05-27T07:32:00-07:00' })
      same(['07:32', '07:32:00.000'], { type: 'datetime', value: '07:32:00' })
      same(['00:00:60.5000', '00:00:60.5'], { type: 'datetime', value: '00:00:60.5' })
      // Nine digits of a second's fraction are held: two times that differ only
      // in the ninth are two values.
      same(['07:32:00.000000001'], { type: 'datetime', value: '07:32:00.000000001' })
      same(['07:32:00.000000002'], { type: 'datetime', value: '07:32:00.000000002' })
      same(['2024-02-29'], { type: 'datetime', value: '2024-02-29' })
    })

    it('an array over several lines, its comments not read as values', () => {
      same(['[1, 2]', '[\n  1, # one, ] 3\n  # 4,\n  2,\n]'], {
        type: 'array', value: [{ type: 'integer', value: '1' }, { type: 'integer', value: '2' }],
      })
    })

    it('an inline table and the same table under a header', () => {
      const inline = 'a = { b = 1, c.d = "x", e = { f = true } }\n'
      const header = '[a]\nb = 1\n[a.c]\nd = "x"\n[a.e]\nf = true\n'
      expect(leaves(inline)).toEqual(leaves(header))
      expect(leaves(inline)).toEqual(['a.b={"type":"integer","value":"1"}', 'a.c.d={"type":"string","value":"x"}', 'a.e.f={"type":"boolean","value":true}'])
      // The order a table is written in does not change it.
      expect(value('{ z = 1, a.c = 2, a.b = 3 }')).toEqual(value('{ a = { b = 3, c = 2 }, z = 1 }'))
      expect(value('{ __proto__ = 1 }')).toEqual({ type: 'table', value: [['__proto__', { type: 'integer', value: '1' }]] })
    })
  })

  it('gives the keys inside an inline table, at every depth, with their paths', () => {
    const src = '[features]\nnetwork_proxy = { enabled = true, "proxy_url" = \'u\', deep = [ { url = "v" } ] }\n'
    const s = read(src).statements[1] as Extract<TomlStatement, { kind: 'key' }>
    expect(s.path).toEqual(['features', 'network_proxy'])
    expect(s.inner.map((e) => [e.path.join('.'), e.raw, e.inArray])).toEqual([
      ['features.network_proxy.enabled', 'true', false],
      ['features.network_proxy.proxy_url', "'u'", false],
      ['features.network_proxy.deep', '[ { url = "v" } ]', false],
      ['features.network_proxy.deep.url', '"v"', true],
    ])
  })

  it('says which values are single-line strings', () => {
    const of = (t: string) => {
      const s = read(`k = ${t}`).statements[0]
      return s.kind === 'key' ? singleLineString(s) : undefined
    }
    expect(of('"a"')).toBe('a')
    expect(of("'a'")).toBe('a')
    expect(of('"""a"""')).toBeNull()
    expect(of("'''a'''")).toBeNull()
    expect(of('1')).toBeNull()
  })

  it.each([
    // What the parser those programs use loads, TOML 1.1's additions among it.
    ['an inline table over lines, with comments and a trailing comma', 'a = {\n  b = 1, # c\n  d\n  =\n  2,\n}\n'],
    ['an empty inline table and array', 'a = {}\nb = []\nc = [\n]\n'],
    ['a table defined after its sub-table', '[a.b]\n[a]\nc = 1\n'],
    ['a sub-table of a table made by dotted keys', '[x]\na.b = 1\n[x.a.c]\nd = 2\n'],
    ['each element of an array of tables with its own sub-table', '[[a]]\n[a.b]\n[[a]]\n[a.b]\nc = 1\n'],
    ['dotted keys into one table', 'a.b = 1\na.c = 2\n'],
    ['the empty quoted key', '"" = 1\n'],
    ['bare keys of digits and dashes', '1234 = 1\n- = 2\n_ = 3\n'],
    ['no newline at the end, and only comments', 'a = 1\n# x\t\u00e9'],
    ['nesting 80 deep', `a = ${'['.repeat(80)}${']'.repeat(80)}`],
    ['a key of 80 parts', `${Array(80).fill('a').join('.')} = 1`],
  ])('reads %s', (_n, src) => {
    expect(readTomlStatements(src).ok, JSON.stringify(src)).toBe(true)
  })

  it.each([
    ['a value cut short', 'a = 1\nb = "x\n', 2],
    ['a string never closed', 'a = """\n\nx\n', 1],
    ['an array never closed', 'a = 1\nb = [1,\n2\n', 2],
    ['no comma in an array', 'a = [1 2]\n', 1],
    ['two commas in an array', 'a = [1,,2]\n', 1],
    ['a bare word', 'a = yes\n', 1],
    ['no value', 'x = 1\na = \n', 2],
    ['a key set twice', 'a = 1\nb = 2\n"a" = 3\n', 3],
    ['a table defined twice', '[t]\nx = 1\n[t]\n', 3],
    ['a dotted key into a table a header made', '[a.b.c]\nz = 1\n[a]\nb.c.t = 2\n', 4],
    ['a dotted key into a table a header only named', '[a.b.c]\n[a]\nb.d = 1\n', 3],
    ['a header over a table made by dotted keys', 'x.a = 1\n\n[x]\n', 3],
    ['text after a value', 'a = 1 x\n', 1],
    ['text after a header', '[a] b = 1\n', 1],
    ['a header with no end', '\n[a\n', 2],
    ['spaced brackets of an array of tables', '[[a] ]\n', 1],
    ['a key that extends an inline table', 'a = {}\na.b = 1\n', 2],
    ['a header that extends an inline table', 'a = {}\n[a.b]\n', 2],
    ['an array of tables over an array', 'a = []\n[[a]]\n', 2],
    ['an array of tables over a table', '[a]\n[[a]]\n', 2],
    ['a table over an array of tables', '[[a]]\n[a]\n', 2],
    ['a key set twice inside an inline table', 'a = { b = 1, b = 2 }\n', 1],
    ['a key with no value inside an inline table', 'a = { b }\n', 1],
    ['a comma with nothing before it in an inline table', 'a = {,}\n', 1],
    ['a newline inside a dotted key', 'a = { b.\nc = 1 }\n', 1],
    ['a multi-line string as a key', '"""a""" = 1\n', 1],
    ['a carriage return with no line feed', 'a = 1\rb = 2\n', 1],
    ['a control character in a comment', '# \u0001\n', 1],
    ['a control character in a string', 'a = 1\nb = "\u007f"\n', 2],
    ['an unknown escape', 'a = "\\q"\n', 1],
    ['a surrogate', 'a = "\\uD800"\n', 1],
    ['six quotes at the end of a string', 'a = """x""""""\n', 1],
    ['a leading zero', 'a = 012\n', 1],
    ['two underscores', 'a = 1__0\n', 1],
    ['a float with no fraction digits', 'a = 1.\n', 1],
    ['a float with no whole digits', 'a = .5\n', 1],
    ['a signed hex number', 'a = +0x1\n', 1],
    ['an upper case radix', 'a = 0X1\n', 1],
    ['an integer past 64 bits', 'a = 9223372036854775808\n', 1],
    ['a float past its range', 'a = 1e400\n', 1],
    ['a day the month does not have', 'a = 2023-02-29\n', 1],
    ['an hour past 23', 'a = 24:00:00\n', 1],
    ['an offset on a time of day', 'a = 07:32:00Z\n', 1],
    ['two spaces between date and time', 'a = 1979-05-27  07:32:00\n', 1],
    ['nesting 81 deep', `a = ${'['.repeat(81)}${']'.repeat(81)}`, 1],
    ['a key of 81 parts', `${Array(81).fill('a').join('.')} = 1`, 1],
  ])('answers invalid with the line for %s', (_n, src, line) => {
    expect(readTomlStatements(src), JSON.stringify(src)).toEqual({ ok: false, line })
  })

  // Files put together from every kind of line: the pieces between the
  // statements and the statements themselves are the file, and what lies
  // between them is only space, line ends and comments.
  it('the pieces between and of the statements, put together, are the file', () => {
    // A 32-bit generator read from its high bits, so every choice below comes up.
    let seed = 7
    const next = (n: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
      return (seed >>> 16) % n
    }
    const seen = new Set<string>()
    const pick = <T extends string>(list: readonly T[]): T => {
      const got = list[next(list.length)]
      seen.add(got)
      return got
    }
    const kinds = ['key', 'dotted key', 'table', 'array of tables', 'comment', 'blank'] as const
    // The last two hold a line like a header that is not the string's first.
    const values = ['1', '"a # not a comment"', "'[x]'", '"""\n[y]\n# z\n"""', '[1,\n # c\n 2,\n]', '{ a = 1, b = "}" }', '{\n c = 1,\n}', '1979-05-27 07:32:00', 'true', '-inf', '"""\nq\n[y]\n"""', "'''\nq\n[[s]]\n'''"]
    for (let file = 0; file < 200; file++) {
      const eol = pick(['\n', '\r\n'])
      let src: string = pick(['', '\ufeff'])
      let id = 0
      const some = () => pick(values).replace(/\n/g, eol)
      for (let line = 0; line < 12; line++) {
        const kind = pick(kinds)
        const body = kind === 'key' ? `k${id++} = ${some()}`
          : kind === 'dotted key' ? `k${id++} . "d" = ${some()}`
            : kind === 'table' ? `[t${id++}]`
              : kind === 'array of tables' ? '[[s]]'
                : kind === 'comment' ? `# only ${line}` : ''
        src += `${pick(['', ' ', '\t'])}${body}${pick(['', ' ', ' # tail [x] = 1'])}${eol}`
      }
      const got = read(src)
      let at = 0
      let rebuilt = ''
      for (const s of [...got.statements, { start: src.length, end: src.length } as TomlStatement]) {
        const gap = src.slice(at, s.start)
        const inGap = got.comments.filter((c) => c.start >= at && c.end <= s.start)
        let rest = gap.replace(/^\ufeff/, '')
        for (const c of inGap) rest = rest.replace(c.text, '')
        expect(rest, `between statements in ${JSON.stringify(src)}`).toMatch(/^[ \t\r\n]*$/)
        rebuilt += gap + src.slice(s.start, s.end)
        at = s.end
      }
      expect(rebuilt).toBe(src)
      for (const s of got.statements) {
        if (s.kind !== 'key') continue
        const own = src.slice(s.start, s.end)
        expect(own.endsWith(s.raw), own).toBe(true)
        const alone = read(own).statements[0]
        expect(alone.kind === 'key' && alone.value).toEqual(s.value)
      }
    }
    // What the property was held against: every kind of line, every value, CRLF
    // and the byte-order mark.
    expect([...kinds, ...values, '\r\n', '\ufeff'].filter((want) => !seen.has(want))).toEqual([])
  })
})
