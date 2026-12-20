// The main thread never starts git (GITS42, 2.1.3-beta.42, #826).
//
// Why: a start of git.exe is a wait the thread cannot give up. On beta.41 one slow start held the window 14.1 s and
// another 22.5 s. ADR-058 says a timer never waits for a drive on the main thread; its amendment says a start of a
// program is a wait too, and a press counts as well as a timer. git is started on the file thread now (job `git`,
// src/main/git-on-file-thread.ts), on a lane of its own per drive, and when the thread refuses or does not answer
// the caller is told git said nothing: git is never started on the main thread instead.
//
// WHAT IS SCANNED: every .ts file under src/main is parsed. A call that starts a process is
//  - a call of a child_process function by its own name (spawn, spawnSync, execFile, execFileSync, execSync, exec, fork),
//    an import alias of one, or a name a const gives one: `const start = spawn`, `const start = cp.spawn`,
//    `const run = promisify(execFile)` or `util.promisify(cp.execFile)`, `spawn.bind(...)`, either side of a fallback
//    or a condition (`const start = deps.spawn ?? spawn`, `a || spawn`, `quick ? spawn : execFile`), and a copy of a
//    copy of those (followed until no new name appears);
//  - a call made where the start is promisified or bound, with no name between: `promisify(execFile)(git, ...)`,
//    `(util.promisify(cp.execFile) as Run)(git, ...)`, `spawn.bind(null)(git, ...)`;
//  - a `.spawn` / `.execFile` / `.execFileSync` / `.spawnSync` / `.execSync` / `.fork` call on any object, called or
//    optionally called (`deps.spawn?.(x)`), through a type assertion or a non-null assertion;
//  - `.exec` on the child_process module, however it was loaded: a default or namespace import, `require`,
//    `import cp = require(...)`, `await import(...)` (also `cp.default.exec`), a const that keeps one of these
//    (`const cp2 = cp`), or a name destructured from the module or from a const that keeps it
//    (`const { execFile: go } = cp`, `= cp.default`, `= require('child_process')`).
// It is a start of git when the program it is given names git: its first argument's code mentions "git" (git, gitPath,
// findGit(), 'git.exe', a shell string that begins `git `), or the first argument is a name this file declares
// with `const` and the declaration's code mentions it (one step only: a program handed on through a parameter is
// not followed).
// NOT FOLLOWED: a start passed to a function as an argument and called there under the parameter's name, a function
// of the file's own that forwards its parameters to a start (claude-cli-auth.ts keeps
// `const execFileAsync = (file, args) => promisify(execFile)(file, args)`: a call of execFileAsync with git is not
// seen, because the program is a parameter there), a start reached through a computed member (`cp['spawn']`),
// `.call` / `.apply` on a start (`spawn.call(null, git)`: the program is not the first argument), a name given by
// assignment after its declaration (`let start; start = spawn`), and a program built from parts that do not say
// git. The spawn-site inventory
// (tests/unit/main/spawn-site-inventory.json) asks for an entry for any new start of any program: it is the other
// net, and this scan is the one that names git.
// The worker (src/main/file-thread-worker.cjs) is not a .ts file: its one git start is a reviewed site of
// spawn-site-inventory.json, and cannot be the main thread's.
//
// WHAT FAILS: a start of git in a file that is not in EXCEPTIONS; a file in EXCEPTIONS that starts it in more places
// than its count, or in fewer (the list only shrinks: lower the number or delete the entry, with the call).
//
// HOW TO MAKE A NEW GIT READ: send it through runGitOnFileThread (src/main/git-on-file-thread.ts). It never rejects
// with a start of its own: a thread that refuses is an answer (GitNotAnswered) every caller has a reading for.
//
// The mutants below put one start of git into real files' text and into plain snippets: this scan must see each one.
// Reads files only; nothing is started.
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { parse } from '@babel/parser'

const ROOT = resolve(__dirname, '..', '..', '..')

/** The one place on the main thread that still starts git, with its count and why. */
const EXCEPTIONS: Readonly<Record<string, { count: number; reason: string }>> = {
  'src/main/review-diff.ts': {
    count: 1,
    reason: 'A review\'s diff is cancellable: its AbortSignal ends git (execFile\'s signal) when the user closes the review or asks for another, and its output must be the raw bytes with "too large" told apart from a git error. A thread blocked in one synchronous start cannot be told to end it, and the file thread has no cancel message yet; until it has (an asynchronous start in the worker, ended by a message), moving the diff would trade a start on the main thread for a git nobody can stop. It is the user\'s own press, one git run at a time, with a limit.',
  },
}

const BASE_NAMES = ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'execSync', 'exec', 'fork']
const MEMBER_NAMES = new Set(['spawn', 'spawnSync', 'execFile', 'execFileSync', 'execSync', 'fork'])
const CHILD_PROCESS = new Set(['child_process', 'node:child_process'])

type Node = { type: string; start: number; end: number; [k: string]: unknown }
const isNode = (v: unknown): v is Node => !!v && typeof v === 'object' && typeof (v as Node).type === 'string'
function each(node: unknown, fn: (n: Node) => void): void {
  if (Array.isArray(node)) { for (const c of node) each(c, fn); return }
  if (!isNode(node)) return
  fn(node)
  for (const [k, v] of Object.entries(node)) {
    if (k === 'loc' || k === 'start' || k === 'end' || k === 'extra' || k.endsWith('Comments')) continue
    if (v && typeof v === 'object') each(v, fn)
  }
}
const namesGit = (code: string): boolean => /git/i.test(code)

const TS_WRAPPERS = new Set(['TSNonNullExpression', 'TSAsExpression', 'TSTypeAssertion', 'TSSatisfiesExpression', 'ParenthesizedExpression'])
const unwrap = (n: Node): Node => (TS_WRAPPERS.has(n.type) && isNode(n.expression) ? unwrap(n.expression) : n)
const nameOf = (n: Node): string => (n.type === 'Identifier' ? (n as unknown as { name: string }).name : '')
const isMember = (n: Node): boolean => (n.type === 'MemberExpression' || n.type === 'OptionalMemberExpression') && !(n.computed as boolean)
const propOf = (n: Node): string => (n.property as { name?: string }).name ?? ''
/** The identifier a chain of members starts from: `cp.default.exec` is `cp`. */
function rootOf(n: Node): string {
  const u = unwrap(n)
  if (u.type === 'Identifier') return nameOf(u)
  if (u.type === 'MemberExpression' || u.type === 'OptionalMemberExpression') return rootOf(u.object as Node)
  return ''
}
const isCall = (n: Node): boolean => n.type === 'CallExpression' || n.type === 'OptionalCallExpression'

/** The starts of git in one source text, one string per call: `<callee>(<first argument>`. */
export function gitStartsIn(rel: string, code: string): string[] {
  const ast = parse(code, {
    sourceType: 'unambiguous', plugins: /\.tsx?$/.test(rel) ? ['typescript'] : [],
    allowReturnOutsideFunction: true, errorRecovery: false, attachComment: false,
  })
  const names = new Set(BASE_NAMES)
  const modules = new Set<string>()
  const isChildProcessName = (v: unknown): boolean => ((v as Node | undefined)?.type === 'StringLiteral' || (v as Node | undefined)?.type === 'Literal') && CHILD_PROCESS.has((v as { value?: string }).value ?? '')
  /** The module itself: require('child_process'), import('child_process') and either one awaited. */
  const loadsChildProcess = (v: unknown): boolean => {
    if (!isNode(v)) return false
    const u = unwrap(v)
    if (u.type === 'AwaitExpression') return loadsChildProcess(u.argument)
    if (!isCall(u)) return false
    const callee = u.callee as Node
    return (callee.type === 'Import' || nameOf(callee) === 'require') && isChildProcessName((u.arguments as Node[])[0])
  }
  /** A reference that starts a process when called: a start name, a member of the module that is one, promisify(one) and one.bind(...). */
  const startRef = (v: unknown): boolean => {
    if (!isNode(v)) return false
    const u = unwrap(v)
    if (u.type === 'Identifier') return names.has(nameOf(u))
    if (isMember(u)) {
      const prop = propOf(u)
      return MEMBER_NAMES.has(prop) || (prop === 'exec' && (modules.has(rootOf(u.object as Node)) || loadsChildProcess(u.object)))
    }
    if (isCall(u)) {
      const callee = unwrap(u.callee as Node)
      if ((nameOf(callee) === 'promisify' || (isMember(callee) && propOf(callee) === 'promisify')) && startRef((u.arguments as Node[])[0])) return true
      if (isMember(callee) && propOf(callee) === 'bind' && startRef(callee.object)) return true
    }
    // Either side of a fallback (`deps.spawn ?? spawn`, `a || spawn`) or a condition (`quick ? spawn : execFile`).
    if (u.type === 'LogicalExpression') return startRef(u.left) || startRef(u.right)
    if (u.type === 'ConditionalExpression') return startRef(u.consequent) || startRef(u.alternate)
    return false
  }
  /** The child_process module itself, or a name that keeps it (`const cp2 = cp`) or its default (`cp.default`). */
  const isModuleRef = (v: unknown): boolean => {
    if (!isNode(v)) return false
    if (loadsChildProcess(v)) return true
    const u = unwrap(v)
    if (u.type === 'Identifier') return modules.has(nameOf(u))
    return isMember(u) && propOf(u) === 'default' && isModuleRef(u.object)
  }
  const declared = new Map<string, string>()
  each(ast, (n) => {
    if (n.type === 'ImportDeclaration' && CHILD_PROCESS.has((n.source as { value: string }).value)) {
      for (const s of n.specifiers as Node[]) {
        if (s.type === 'ImportSpecifier') names.add(nameOf(s.local as Node))
        else modules.add(nameOf(s.local as Node))
      }
    }
    // import cp = require('child_process')
    if (n.type === 'TSImportEqualsDeclaration') {
      const ref = n.moduleReference as Node | undefined
      if (ref?.type === 'TSExternalModuleReference' && isChildProcessName(ref.expression)) modules.add(nameOf(n.id as Node))
    }
    if (n.type === 'VariableDeclarator' && nameOf(n.id as Node) && isNode(n.init)) declared.set(nameOf(n.id as Node), code.slice((n.init as Node).start, (n.init as Node).end))
  })
  // Names a file gives a start or the module, followed until no new one appears (const a = spawn; const b = a).
  for (let grew = true; grew;) {
    grew = false
    each(ast, (n) => {
      if (n.type !== 'VariableDeclarator' || !isNode(n.init)) return
      const id = n.id as Node
      if (id.type === 'Identifier') {
        const name = nameOf(id)
        if (isModuleRef(n.init)) { if (!modules.has(name)) { modules.add(name); grew = true } }
        else if (startRef(n.init) && !names.has(name)) { names.add(name); grew = true }
      } else if (id.type === 'ObjectPattern' && isModuleRef(n.init)) {
        for (const p of id.properties as Node[]) {
          const v = (p as { value?: Node }).value
          if (v?.type === 'Identifier' && !names.has(nameOf(v))) { names.add(nameOf(v)); grew = true }
        }
      }
    })
  }
  const found: string[] = []
  each(ast, (n) => {
    if (!isCall(n)) return
    const callee = unwrap(n.callee as Node)
    let label = ''
    if (callee.type === 'Identifier' && names.has(nameOf(callee))) label = nameOf(callee)
    else if (isMember(callee) && startRef(callee)) label = `${rootOf(callee.object as Node) || '?'}.${propOf(callee)}`
    else if (isCall(callee) && startRef(callee)) {
      // promisify(execFile)(git, ...) and spawn.bind(null)(git, ...): called where it is made, with no name between.
      const made = unwrap(callee.callee as Node)
      label = `${isMember(made) ? propOf(made) : nameOf(made)}(...)`
    }
    if (!label) return
    const first = (n.arguments as Node[])[0]
    if (!first) return
    const firstCode = code.slice(first.start, first.end)
    const viaName = first.type === 'Identifier' ? (declared.get(nameOf(first)) ?? '') : ''
    if (namesGit(firstCode) || namesGit(viaName)) found.push(`${label}(${firstCode.replace(/\s+/g, ' ').slice(0, 80)}`)
  })
  return found
}

/** Every .ts file under src/main, as paths from the repository root with forward slashes. */
function mainFiles(): string[] {
  const out: string[] = []
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.isFile() && e.name.endsWith('.ts')) out.push(relative(ROOT, p).split(sep).join('/'))
    }
  }
  walk(join(ROOT, 'src', 'main'))
  return out.sort()
}

describe('the main thread never starts git', () => {
  it('no file under src/main starts git, apart from the named exception, and the exception only shrinks', () => {
    const problems: string[] = []
    const seen = new Set<string>()
    for (const rel of mainFiles()) {
      const starts = gitStartsIn(rel, readFileSync(join(ROOT, rel), 'utf8'))
      if (starts.length === 0) continue
      seen.add(rel)
      const exception = EXCEPTIONS[rel]
      if (!exception) problems.push(`${rel}: starts git on the main thread (${starts.join('; ')}). Send the run through runGitOnFileThread (src/main/git-on-file-thread.ts) instead.`)
      else if (starts.length > exception.count) problems.push(`${rel}: ${starts.length} starts of git, the exception holds ${exception.count}: a new one goes through runGitOnFileThread.`)
      else if (starts.length < exception.count) problems.push(`${rel}: ${starts.length} starts of git, the exception holds ${exception.count}: lower the number (the list only shrinks).`)
    }
    for (const rel of Object.keys(EXCEPTIONS)) if (!seen.has(rel)) problems.push(`${rel}: it starts git nowhere now; remove it from EXCEPTIONS.`)
    expect(problems).toEqual([])
  })

  it('every exception says why, in a sentence', () => {
    for (const [file, { reason }] of Object.entries(EXCEPTIONS)) {
      expect(reason.length, file).toBeGreaterThan(40)
      expect(reason, file).toMatch(/\.$/)
    }
  })

  it('the callers that read git on the file thread have no child_process import at all', () => {
    for (const rel of ['src/main/github/session/repo-detector.ts', 'src/main/github/session/local-git-reader.ts', 'src/main/resume-picker-worktrees.ts', 'src/main/git-on-file-thread.ts']) {
      expect(readFileSync(join(ROOT, rel), 'utf8'), rel).not.toMatch(/child_process/)
    }
  })
})

// A mutant is a start of git put back into code that does not start one: this scan must name it.
describe('a start of git put back on the main thread is seen', () => {
  const MUTANTS: Record<string, string> = {
    'execFile of a git path': `import { execFile } from 'child_process'\nexecFile(gitPath, ['status'], {}, () => {})`,
    'spawn of the found git': `import { spawn } from 'node:child_process'\nspawn(await findGit(), ['status'])`,
    'an import alias': `import { spawnSync as run } from 'child_process'\nrun('git', ['status'])`,
    'a namespace import': `import * as cp from 'node:child_process'\ncp.execFileSync(gitBin, ['log'])`,
    'a default import and exec': `import child_process from 'child_process'\nchild_process.exec('git status', () => {})`,
    'a require': `const cp = require('child_process')\ncp.spawn('git.exe', [])`,
    'a destructured require': `const { execFile: go } = require('child_process')\ngo(findGit(), [])`,
    'a program through a const': `import { execFileSync } from 'child_process'\nconst program = gitPathFor(dir)\nexecFileSync(program, ['status'])`,
    'an injected runner': `deps.spawn(gitExe, ['status'])`,
    // The forms below are how this repository itself writes a start of another program (cli-handlers.ts and
    // legacy-version-manager.ts: promisify(execFile) in a const), and how a start is kept or reached under another
    // name. A scan that missed them would stay green for the likeliest way a git start comes back. (claude-cli-auth.ts
    // wraps promisify(execFile) in an arrow that takes the program as a parameter: that form is NOT FOLLOWED, see the head.)
    'a promisified execFile kept in a const': `import { execFile } from 'child_process'\nimport { promisify } from 'util'\nconst run = promisify(execFile)\nawait run(gitPath, ['status'])`,
    'a promisified member of the module': `import * as cp from 'child_process'\nimport * as util from 'util'\nconst run = util.promisify(cp.execFile)\nawait run(gitPath, [])`,
    'a start name copied to a const': `import { spawn } from 'child_process'\nconst start = spawn\nstart(gitPath, [])`,
    'a member of the module copied to a const': `import * as cp from 'child_process'\nconst start = cp.spawn\nstart(gitPath, [])`,
    'a copy of a copy': `import { spawn } from 'child_process'\nconst a = spawn\nconst b = a\nb(gitPath, [])`,
    'a start bound to a const': `import { spawn } from 'child_process'\nconst start = spawn.bind(null)\nstart(gitPath, [])`,
    'an optional call on an injected runner': `deps.spawn?.(gitPath, ['status'])`,
    'an optional call through an optional member': `deps?.spawn?.(gitExe, [])`,
    'a runner called through a type assertion': `(deps.spawn as Runner)(gitPath, [])`,
    'a runner called through a non-null assertion': `deps.spawn!(gitPath, [])`,
    'exec on a module loaded with await import': `const cp = await import('node:child_process')\ncp.exec('git status', () => {})`,
    'a start destructured from await import': `const { execFile } = await import('child_process')\nexecFile(gitPath, [])`,
    'exec on the default of a module loaded with await import': `const cp = await import('child_process')\ncp.default.exec('git status')`,
    'exec on a module loaded with import equals require': `import cp = require('child_process')\ncp.exec('git status', () => {})`,
    // The forms a name-following scan still passed by: private-window.ts keeps `const start = deps.spawn ?? spawn`; a start
    // called where it is promisified or bound has no name to follow; a start can be taken from an imported module by
    // destructuring it. Each branch of the scan that sees one of these was taken out in turn: its mutants go red.
    'a start bound and called where it is bound': `import { spawn } from 'child_process'\nspawn.bind(null)(gitPath, ['status'])`,
    'exec on a const that keeps the module': `import * as cp from 'child_process'\nconst cp2 = cp\ncp2.exec('git status', () => {})`,
    'exec on a const that keeps the default of the module': `import * as cp from 'child_process'\nconst cp2 = cp.default\ncp2.exec('git status', () => {})`,
    'a promisified execFile called where it is made': `import { execFile } from 'child_process'\nimport { promisify } from 'util'\nawait promisify(execFile)(gitPath, ['status'])`,
    'a promisified execFile called through a type assertion': `import { execFile } from 'child_process'\nimport { promisify } from 'util'\nawait (promisify(execFile) as unknown as Run)(gitPath, [])`,
    'a util.promisify of a member called where it is made': `import * as cp from 'child_process'\nimport * as util from 'util'\nawait util.promisify(cp.execFile)(gitPath, [])`,
    'an injected runner or spawn kept in a const': `import { spawn } from 'child_process'\nconst start = deps.spawn ?? spawn\nstart(gitPath, ['status'])`,
    'spawn or an injected runner kept in a const': `import { spawn } from 'child_process'\nconst start = spawn ?? deps.run\nstart(gitPath, ['status'])`,
    'spawn or another name kept in a const': `import { spawn } from 'child_process'\nconst start = override || spawn\nstart(gitPath, ['status'])`,
    'a start chosen by a condition': `import { spawn, execFile } from 'child_process'\nconst start = quick ? spawn : execFile\nstart(gitPath, ['status'])`,
    'a start destructured from an imported namespace': `import * as cp from 'node:child_process'\nconst { execFile: go } = cp\ngo(gitPath, [])`,
    'a start destructured from a default import': `import child_process from 'child_process'\nconst { spawn: go } = child_process\ngo('git', [])`,
    'a start destructured from a required module kept in a const': `const cp = require('child_process')\nconst { spawnSync: go } = cp\ngo(findGit(), [])`,
    'a start destructured from a module loaded with await import': `const cp = await import('node:child_process')\nconst { execFile: go } = cp\ngo(gitExe, [])`,
    'a start destructured from the default of a module loaded with await import': `const cp = await import('node:child_process')\nconst { execFile: go } = cp.default\ngo(gitExe, [])`,
  }
  for (const [name, code] of Object.entries(MUTANTS)) {
    it(name, () => {
      expect(gitStartsIn('src/main/x.ts', code), name).toHaveLength(1)
    })
  }

  // The same forms with a program that is not git are not starts of git: nothing here may be counted.
  const NOT_GIT: Record<string, string> = {
    'a promisified execFile of ssh': `import { execFile } from 'child_process'\nimport { promisify } from 'util'\nconst run = promisify(execFile)\nawait run(sshPath, [])`,
    'a copied start of ssh': `import { spawn } from 'child_process'\nconst start = spawn\nstart(sshPath, [])`,
    'an optional call of ssh': `deps.spawn?.(sshPath, [])`,
    'exec of ping after await import': `const cp = await import('node:child_process')\ncp.exec('ping -n 1 host', () => {})`,
    'a promisified function that is not a start': `import { promisify } from 'util'\nconst wait = promisify(setTimeout)\nawait wait(gitPollMs)`,
    'a promisified execFile of ssh called where it is made': `import { execFile } from 'child_process'\nimport { promisify } from 'util'\nawait promisify(execFile)(sshPath, [])`,
    'a promisified function that is not a start, called where it is made': `import { promisify } from 'util'\nawait promisify(setTimeout)(gitPollMs)`,
    'an injected runner or spawn of ssh': `import { spawn } from 'child_process'\nconst start = deps.spawn ?? spawn\nstart(sshPath, [])`,
    'a fallback that is not a start': `const log = deps.log ?? console.log\nlog(gitPath)`,
    'a condition between two names that are not starts': `const pick = quick ? first : second\npick(gitPath)`,
    'a start destructured from a module of ssh': `import * as cp from 'node:child_process'\nconst { execFile: go } = cp\ngo(sshPath, [])`,
    'a destructuring of a module that is not child_process': `import * as fs from 'node:fs'\nconst { execFile: go } = fs\ngo(gitPath, [])`,
  }
  for (const [name, code] of Object.entries(NOT_GIT)) {
    it(`${name} is not counted`, () => {
      expect(gitStartsIn('src/main/x.ts', code), name).toEqual([])
    })
  }

  it('a start put into the picker\'s real file is seen, and the file as it is has none', () => {
    const rel = 'src/main/resume-picker-worktrees.ts'
    const real = readFileSync(join(ROOT, rel), 'utf8')
    expect(gitStartsIn(rel, real)).toEqual([])
    const mutant = `import { execFile } from 'child_process'\n${real}\nexecFile(git, [...PICKER_GIT_WORKTREE_ARGS], () => {})\n`
    expect(gitStartsIn(rel, mutant)).toHaveLength(1)
  })

  it('a start put into the runner\'s real file is seen', () => {
    const rel = 'src/main/github/session/repo-detector.ts'
    const real = readFileSync(join(ROOT, rel), 'utf8')
    expect(gitStartsIn(rel, real)).toEqual([])
    expect(gitStartsIn(rel, `import { spawn } from 'child_process'\n${real}\nspawn(git, ['status'])\n`)).toHaveLength(1)
  })

  it('a program that is not git is not counted', () => {
    expect(gitStartsIn('src/main/x.ts', `import { execFile } from 'child_process'\nexecFile(sshPath, ['-V'])\nexecFile(whoamiPath, [])`)).toEqual([])
  })

  it('review-diff.ts, the named exception, is seen starting git once', () => {
    const rel = 'src/main/review-diff.ts'
    expect(gitStartsIn(rel, readFileSync(join(ROOT, rel), 'utf8'))).toHaveLength(1)
  })
})
