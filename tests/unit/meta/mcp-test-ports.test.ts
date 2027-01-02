// The MCP server tests' ports (#831): one range of 1,000 ports per file, no two files sharing one,
// all below 32768 where Linux's outgoing ports start; a file that starts the server again steps
// to its next port, so fetch never reuses a pooled socket to the server it just stopped; and a
// port the machine refuses as reserved or taken is passed over for the next.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { MCP_TEST_PORT_RANGES, mcpTestPorts, startOnNextPort, type McpTestFile } from '../main/mcp-test-port'

const ROOT = join(__dirname, '..', '..', '..')

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.name === 'node_modules' ? [] : e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)])
}

/**
 * Source with comments, string literals and regex literals blanked, so none of them can satisfy or
 * escape a rule. A regex literal is taken only where nothing else can stand: after an opening bracket,
 * a comma, an assignment or comparison, a logical operator or return. A slash after a name, a closing
 * bracket or brace, a non-null `!` or at the start of a line is read as a division, so a start
 * between two divisions stays in view.
 */
function code(src: string): string {
  return src.replace(
    /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`|(?<=(?:[(,=:[&|?{;]|\breturn)\s*)\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*/g,
    (m) => (m.startsWith('/') ? ' ' : m[0] + m[m.length - 1]))
}

/** Source with only comments blanked: string literals kept, so a key can be read where it is written. */
function withoutComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g,
    (m) => (m.startsWith('/') ? ' ' : m))
}

/** Every mention of the server's start, called or not (an alias, a destructure, a .call). */
const MENTION = /(?<!function\s+)\bstart(?:Conductor)?McpServer\b/g
/** The first argument of every direct call that starts the app's MCP server. */
const START = /(?<!function\s+)\bstart(?:Conductor)?McpServer\s*(?:\?\.)?\(\s*([^,)]*)/g
/** A start whose port is the parameter of startOnNextPort's own callback. */
const STEPPED = /startOnNextPort\(\s*nextPort\s*,\s*\(\s*(\w+)\s*\)\s*=>\s*(?:[\w$]+\s*(?:\?\.|\.)\s*)?start(?:Conductor)?McpServer\s*(?:\?\.)?\(\s*\1\s*[,)]/g

/** A file that starts on a port the system chose a moment earlier (a probe listening on 0) needs no range. */
const SYSTEM_CHOSEN: Record<string, { probe: RegExp; start: RegExp }> = {
  'tests/unit/main/conductor-mcp-codex-heal.test.ts': {
    // port is resolved from the probe's own address, and the start takes that and nothing else.
    probe: /const port = await new Promise<number>\([\s\S]*?\.listen\(\s*0\s*,[\s\S]*?resolve\(\s*a\.port\s*\)/,
    start: /\bstartConductorMcpServer\(\s*port\s*\)/,
  },
}

const HELPER = 'tests/unit/main/mcp-test-port.ts'
const sources = new Map(walk(join(ROOT, 'tests'))
  .filter((f) => /\.(ts|tsx|mts)$/.test(f))
  .map((f) => relative(ROOT, f).split('\\').join('/'))
  .filter((p) => p !== HELPER)
  .map((p) => [p, readFileSync(join(ROOT, p), 'utf8')] as const))

const count = (src: string, re: RegExp) => [...src.matchAll(re)].length
const fixedStarts = (c: string) => [...c.matchAll(START)].filter((m) => m[1].trim() !== '0').length

/** Files that start the app's MCP server on a port they choose (0 lets the system choose), or reach it another way. */
const chosen = [...sources].filter(([path, written]) => {
  const c = code(written)
  return !(path in SYSTEM_CHOSEN) && (fixedStarts(c) > 0 || count(c, MENTION) > count(c, START))
})

/** What is wrong with how a file that chooses its port starts the server, as written. */
function problemsOf(name: string, written: string): string[] {
  const c = code(written)
  const problems: string[] = []
  if (!(name in MCP_TEST_PORT_RANGES)) problems.push(`has no range in ${HELPER}`)
  const named = [...withoutComments(written).matchAll(/^\s*const nextPort = mcpTestPorts\(\s*'([^']+)'\s*\)\s*$/gm)].map((m) => m[1])
  const lineInCode = count(c, /^\s*const nextPort = mcpTestPorts\(\s*''\s*\)\s*$/gm)
  if (count(c, /mcpTestPorts\(/g) !== 1 || lineInCode !== 1 || named.length !== 1 || named[0] !== name) {
    problems.push(`must hold one line \`const nextPort = mcpTestPorts('${name}')\` (found: ${named.join(', ') || 'none'})`)
  }
  const stepped = count(c, STEPPED)
  const mentions = count(c, MENTION)
  if (mentions !== stepped) problems.push(`${mentions - stepped} of ${mentions} starts take a port not from startOnNextPort(nextPort, ...)`)
  // nextPort is bound once and only handed to startOnNextPort: no second binding, no other use.
  if (count(c, /\bnextPort\b/g) !== 1 + stepped) problems.push('binds or uses nextPort other than once, for startOnNextPort')
  if (/Math\.random\b|randomInt\b|getRandomValues\b/.test(c)) problems.push('draws a random number itself')
  return problems
}

const nameOf = (path: string) => basename(path).replace(/\.test\.tsx?$|\.tsx?$/, '')

describe('the MCP server tests take their ports from their own ranges (#831)', () => {
  it('every range is its own, starts on a thousand and ends below 32768', () => {
    const bases = Object.values(MCP_TEST_PORT_RANGES)
    expect(new Set(bases).size).toBe(bases.length)
    for (const base of bases) {
      expect(base % 1000).toBe(0)
      expect(base).toBeGreaterThanOrEqual(1024)
      expect(base + 999).toBeLessThan(32768)
    }
  })

  it('a file steps through its range: never the port it just used, every port once in 1,000 starts', () => {
    const file: McpTestFile = 'conductor-mcp-update-refusal-log'
    const base = MCP_TEST_PORT_RANGES[file]
    const next = mcpTestPorts(file)
    const ports = Array.from({ length: 1001 }, () => next())
    for (let i = 1; i < ports.length; i++) expect(ports[i]).not.toBe(ports[i - 1])
    expect(new Set(ports.slice(0, 1000)).size).toBe(1000)
    expect(ports[1000]).toBe(ports[0])
    for (const port of ports) {
      expect(port).toBeGreaterThanOrEqual(base)
      expect(port).toBeLessThan(base + 1000)
    }
  })

  it('a port refused as reserved or taken is passed over; any other failure is thrown as it came', async () => {
    const refusal = (code: string) => Object.assign(new Error(code), { code })
    let n = 0
    const next = () => 20000 + n++
    const tried: number[] = []
    const port = await startOnNextPort(next, async (p) => {
      tried.push(p)
      if (p === 20000) throw refusal('EACCES')
      if (p === 20001) throw refusal('EADDRINUSE')
    })
    expect(port).toBe(20002)
    expect(tried).toEqual([20000, 20001, 20002])

    const broken = refusal('EPERM')
    await expect(startOnNextPort(next, async () => { throw broken })).rejects.toBe(broken)
    let starts = 0
    await expect(startOnNextPort(next, async () => { starts++; throw refusal('EACCES') })).rejects.toMatchObject({ code: 'EACCES' })
    expect(starts).toBe(1000)
  })

  it('every file that chooses its port starts the server through startOnNextPort with the range under its own name', () => {
    expect(chosen.length).toBeGreaterThan(0)
    const wrong = chosen.flatMap(([path, written]) => problemsOf(nameOf(path), written).map((p) => `${path}: ${p}`))
    expect(wrong, wrong.join('\n')).toEqual([])
  })

  it('no two such files share a name, and every range belongs to one of them', () => {
    const names = chosen.map(([path]) => nameOf(path))
    expect(names.length).toBe(new Set(names).size)
    const unused = (Object.keys(MCP_TEST_PORT_RANGES) as McpTestFile[]).filter((name) => !names.includes(name))
    expect(unused).toEqual([])
  })

  it('a file allowed to start on a system-chosen port takes it from a listen on 0, once, and reaches the start no other way', () => {
    for (const [path, { probe, start }] of Object.entries(SYSTEM_CHOSEN)) {
      const written = readFileSync(join(ROOT, path), 'utf8')
      const c = code(written)
      expect(c).toMatch(probe)
      expect(c).toMatch(start)
      expect(count(c, /\bconst port\b/g)).toBe(1)
      expect(fixedStarts(c)).toBe(1)
      expect(count(c, MENTION)).toBe(count(c, START))
    }
  })

  it('the rules read through comments, strings and other ways of reaching the server', () => {
    const findings = (src: string) => {
      const c = code(src)
      return { starts: [...c.matchAll(START)].filter((m) => m[1].trim() !== '0').length, stepped: [...c.matchAll(STEPPED)].length }
    }
    expect(findings("// startOnNextPort(nextPort, (p) => server.startMcpServer(p))\nawait server.startMcpServer(30500, () => null)"))
      .toEqual({ starts: 1, stepped: 0 })
    expect(findings('const { startMcpServer } = server\nawait startMcpServer(30500)')).toEqual({ starts: 1, stepped: 0 })
    expect(findings('await server.startMcpServer?.(port)')).toEqual({ starts: 1, stepped: 0 })
    expect(findings('await server.startConductorMcpServer(port)')).toEqual({ starts: 1, stepped: 0 })
    expect(findings("const s = 'async function startMcpServer(port) {'")).toEqual({ starts: 0, stepped: 0 })
    expect(findings('expect(body).not.toMatch(/startConductorMcpServer\\s*\\(/)')).toEqual({ starts: 0, stepped: 0 })
    expect(findings('const ratio = total / startMcpServer(30500) / 2')).toEqual({ starts: 1, stepped: 0 })
    expect(findings('const r = total\n  / startMcpServer(30500) / 2')).toEqual({ starts: 1, stepped: 0 })
    expect(findings('const r = hits! / server.startMcpServer(30500) / 2')).toEqual({ starts: 1, stepped: 0 })
    expect(findings('const r = {a: 1}/ server.startMcpServer(30500) /2')).toEqual({ starts: 1, stepped: 0 })
    expect(findings('port = await startOnNextPort(nextPort, (p) => server.startMcpServer(p, () => null))'))
      .toEqual({ starts: 1, stepped: 1 })

    const name = 'conductor-mcp-ended-session'
    const good = `const nextPort = mcpTestPorts('${name}')\nport = await startOnNextPort(nextPort, (p) => server.startMcpServer(p, () => null))\n`
    expect(problemsOf(name, good)).toEqual([])
    const evasions = [
      good.replace('port = await', 'const nextPort = () => 30500\nport = await'),
      good + 'const { startMcpServer: boot } = server\nawait boot(30500)\n',
      good + 'const boot = server.startMcpServer\n',
      good + 'await server.startMcpServer.call(server, 30500)\n',
      good.replace(`mcpTestPorts('${name}')`, "mcpTestPorts('canvas-always-on') // mcpTestPorts('" + name + "')"),
      `/* const nextPort = mcpTestPorts('${name}') */\n` + good.replace(`'${name}'`, "'canvas-always-on'"),
      good + 'const n = Math.random()\n',
      `const fixture = \`\nconst nextPort = mcpTestPorts('${name}')\n\`\n` + good.replace(`const nextPort = mcpTestPorts('${name}')`, "const nextPort=mcpTestPorts('canvas-always-on')"),
    ]
    for (const evasion of evasions) expect(problemsOf(name, evasion), evasion).not.toEqual([])
  })
})
