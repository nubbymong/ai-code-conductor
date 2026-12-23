/**
 * Every line of the app log says which feature wrote it (#849): a call's tag
 * names one row of src/shared/feature-map/writers.ts. This reads the text of
 * src/main. A tag with no row fails, and so does a row no line uses. A tag
 * made of a value is written in the places listed here, each with the values it
 * can take, and each value has its row. A feature the map already has is named
 * as the map names it; the ids it does not have yet are counted, and the count
 * may only fall.
 */
import { describe, it, expect } from 'vitest'
import { parse } from '@babel/parser'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { featureOfTag, LOG_WRITERS } from '../../../src/shared/feature-map/writers'
import { FEATURE_MAP } from '../../../src/shared/feature-map'

const MAIN = join(__dirname, '..', '..', '..', 'src', 'main')

/** Text that begins like a tag and is no line of the app log. Each must still be there. */
const NOT_A_TAG: Record<string, string> = {
  'data-ux-id': 'a page selector',
  image: 'what a transcript shows for a picture',
  removed: 'what a quote shows for a part left out',
  'ccc-ux': 'written to the console by the page server, not to the log',
}

/** The files that make a tag of a value, and every value each can make. */
const MADE: Record<string, string[]> = {
  'account-web/in-app-sign-in.ts': ['account-pane', 'account-web', 'artifacts'],
  'codex-review-mcp-tool.ts': ['claude-review', 'codex-review'],
  'kept-file-io.ts': ['canvas-reviews', 'channels', 'remote-machines'],
  'main-thread-timing.ts': ['JSON', 'fs'],
  'persist-latch.ts': ['cloud-agent', 'usage-snapshots', 'vision-config', 'window-state'],
  'providers/codex/session-screen.ts': ['codex-paste', 'codex-submit', 'codex-typed'],
}

/** The one line with no tag: the end-to-end tests find the end of a run by its words. */
const NO_TAG = ['index.ts | App quitting...']

/** Ids of the table that the map does not have yet. It may only fall, but for app.minute, which #849's table
 *  named from the start and whose lines came with the minute reading (2.1.3-beta.43). */
const NOT_ON_THE_MAP = 32

type Node = { type: string; [k: string]: any }
const SKIP = new Set(['loc', 'start', 'end', 'extra', 'leadingComments', 'trailingComments', 'innerComments'])
const children = (n: Node): Node[] => Object.keys(n).filter((k) => !SKIP.has(k))
  .flatMap((k) => (Array.isArray(n[k]) ? n[k] : [n[k]])).filter((c: any) => c && typeof c.type === 'string')
const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? sources(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []))

/** A tag at the start of a text: one word, or words joined by a space, a slash or a dash. */
const HEAD = /^\[([a-z][A-Za-z0-9]*(?:[ /-][A-Za-z0-9]+)*)\](?: |$)/
/** The names a call writes the log by, and the names a module gives the function it writes with. */
const SINKS = /^log(Info|Warn|Error)$/
const WRITERS = /^(logInfo|logWarn|logError|logAt|writeLogNow|quitLog|log|logFn|logw|note|warn|say)$/

const calledName = (c: Node): string | null => (c.type === 'Identifier' ? c.name
  : (c.type === 'MemberExpression' || c.type === 'OptionalMemberExpression') && !c.computed ? c.property.name : null)
/** What a call may call: the callee, or each of the two a condition picks from. */
const callees = (c: Node): Node[] => (c.type === 'ConditionalExpression' ? [...callees(c.consequent), ...callees(c.alternate)] : [c])

interface Found {
  /** Tags written as text, each with a file that writes it. */
  heads: Map<string, string>
  /** The files where a call's message begins with a tag made of a value. */
  made: Set<string>
  /** Log calls whose message is text with no tag. */
  untagged: string[]
  /** Every string literal of src/main. */
  literals: Set<string>
}

function read(): Found {
  const found: Found = { heads: new Map(), made: new Set(), untagged: [], literals: new Set() }
  for (const file of sources(MAIN)) {
    const at = relative(MAIN, file).split(sep).join('/')
    const ast = parse(readFileSync(file, 'utf8'), { sourceType: 'module', plugins: ['typescript'] }) as unknown as Node
    /** The file's constant texts, by name: a message put in a const before its call. */
    const consts = new Map<string, Node>()
    const calls: Node[] = []
    const visit = (node: Node): void => {
      if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && node.init?.type === 'TemplateLiteral') consts.set(node.id.name, node.init)
      if (node.type === 'CallExpression' || node.type === 'OptionalCallExpression') calls.push(node)
      const text: string | null = node.type === 'StringLiteral' ? node.value : node.type === 'TemplateLiteral' ? node.quasis[0].value.cooked : null
      if (node.type === 'StringLiteral') found.literals.add(node.value)
      const head = text === null ? null : HEAD.exec(text)
      if (head && !found.heads.has(head[1])) found.heads.set(head[1], at)
      for (const c of children(node)) visit(c)
    }
    visit(ast)
    // The logger's own lines are about the log, and it is handed every other one.
    if (at === 'debug-logger.ts') continue
    for (const call of calls) {
      const names = callees(call.callee).map(calledName).filter((n): n is string => n !== null && WRITERS.test(n))
      if (names.length === 0) continue
      // logAt takes the level first (src/main/log-at.ts).
      let message: Node | undefined = call.arguments[names.includes('logAt') ? 1 : 0]
      while (message?.type === 'BinaryExpression') message = message.left
      if (message?.type === 'Identifier') message = consts.get(message.name)
      if (!message) continue
      // A tag made of a value: the bracket closes right after it, or after a word ("-review]").
      if (message.type === 'TemplateLiteral' && /^\[[^\]]*$/.test(message.quasis[0].value.cooked) && /^[a-z-]*\]/.test(message.quasis[1]?.value.cooked ?? '')) found.made.add(at)
      const text: string | null = message.type === 'StringLiteral' ? message.value : message.type === 'TemplateLiteral' ? message.quasis[0].value.cooked : null
      if (call.callee.type === 'Identifier' && SINKS.test(call.callee.name) && text && !text.startsWith('[')) found.untagged.push(`${at} | ${text.slice(0, 48)}`)
    }
  }
  return found
}

const found = read()
const rows = Object.values(LOG_WRITERS).flat()
const madeValues = Object.values(MADE).flat()

describe('the feature that writes each line', () => {
  it('a tag a line is written with has its row', () => {
    const missing = [...found.heads].filter(([tag]) => !(tag in NOT_A_TAG) && featureOfTag(tag) === undefined).map(([tag, at]) => `[${tag}] (${at})`)
    expect(missing).toEqual([])
    expect(madeValues.filter((tag) => featureOfTag(tag) === undefined)).toEqual([])
  })

  it('a row is for a tag a line is written with', () => {
    expect(rows.filter((tag) => !found.heads.has(tag) && !madeValues.includes(tag))).toEqual([])
    expect(Object.keys(NOT_A_TAG).filter((tag) => !found.heads.has(tag))).toEqual([])
  })

  it('a tag made of a value is written in the listed places alone, from the listed values', () => {
    expect([...found.made].sort()).toEqual(Object.keys(MADE).sort())
    // A value is a name the code still writes; a review's tag is its assistant's id and "-review".
    expect(madeValues.filter((v) => !found.literals.has(v) && !found.literals.has(v.replace(/-review$/, '')))).toEqual([])
  })

  it('a log call says what wrote it', () => {
    expect(found.untagged).toEqual(NO_TAG)
  })

  it('one row a tag, and an id is a layer and a feature', () => {
    expect(rows.filter((tag, i) => rows.indexOf(tag) !== i)).toEqual([])
    expect(Object.keys(LOG_WRITERS).filter((id) => !/^[a-z]+(-[a-z]+)*\.[a-z]+(-[a-z]+)*$/.test(id))).toEqual([])
  })

  it('a feature the map has is named as the map names it, and the others may only fall in number', () => {
    const onMap = FEATURE_MAP.flatMap((layer) => layer.features.map((f) => f.id))
    const plain = (id: string): string => id.replace(/-/g, '').toLowerCase()
    const ids = Object.keys(LOG_WRITERS)
    expect(ids.filter((id) => !onMap.includes(id) && onMap.some((m) => plain(m) === plain(id)))).toEqual([])
    expect(ids.filter((id) => !onMap.includes(id)).length).toBe(NOT_ON_THE_MAP)
  })
})
