// The main thread never starts git (GITS42, 2.1.3-beta.42, #826).
//
// Why: a start of git.exe is a wait the thread cannot give up. On beta.41 one slow start held the window 14.1 s and
// another 22.5 s. ADR-058 says a timer never waits for a drive on the main thread; its amendment says a start of a
// program is a wait too, and a press counts as well as a timer. git is started on the file thread now (job `git`,
// src/main/git-on-file-thread.ts), on a lane of its own per drive, and when the thread refuses or does not answer
// the caller is told git said nothing: git is never started on the main thread instead.
//
// WHAT IS SCANNED: every .ts file under src/main is parsed. A call that starts a process (a child_process function by
// its own name or any name a file gives it, an import alias or a namespace, a `.spawn` / `.execFile` / `.execFileSync`
// / `.spawnSync` / `.fork` call on any object, `.exec` on the child_process module) is a start of git when the
// program it is given names git: its first argument's code mentions "git" (git, gitPath, findGit(), 'git.exe', a
// shell string that begins `git `), or the first argument is a name this file declares with `const` and the
// declaration's code mentions it (one step only: a program handed on through a parameter is not followed).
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

/** The starts of git in one source text, one string per call: `<callee>(<first argument>`. */
export function gitStartsIn(rel: string, code: string): string[] {
  const ast = parse(code, {
    sourceType: 'unambiguous', plugins: /\.tsx?$/.test(rel) ? ['typescript'] : [],
    allowReturnOutsideFunction: true, errorRecovery: false, attachComment: false,
  })
  const names = new Set(BASE_NAMES)
  const modules = new Set<string>()
  const requiresChildProcess = (v: unknown): boolean => isNode(v) && v.type === 'CallExpression'
    && (v.callee as { name?: string }).name === 'require'
    && CHILD_PROCESS.has(((v.arguments as Node[])[0] as { value?: string })?.value ?? '')
  const declared = new Map<string, string>()
  each(ast, (n) => {
    if (n.type === 'ImportDeclaration' && CHILD_PROCESS.has((n.source as { value: string }).value)) {
      for (const s of n.specifiers as Node[]) {
        if (s.type === 'ImportSpecifier') names.add((s.local as { name: string }).name)
        else modules.add((s.local as { name: string }).name)
      }
    }
    if (n.type === 'VariableDeclarator') {
      const id = n.id as Node
      if (id.type === 'Identifier' && requiresChildProcess(n.init)) modules.add((id as unknown as { name: string }).name)
      if (id.type === 'Identifier' && isNode(n.init)) declared.set((id as unknown as { name: string }).name, code.slice((n.init as Node).start, (n.init as Node).end))
      if (id.type === 'ObjectPattern' && isNode(n.init) && requiresChildProcess(n.init)) {
        for (const p of (id.properties as Node[])) {
          const v = (p as { value?: Node }).value
          if (v?.type === 'Identifier') names.add((v as unknown as { name: string }).name)
        }
      }
    }
  })
  const found: string[] = []
  each(ast, (n) => {
    if (n.type !== 'CallExpression') return
    const callee = n.callee as Node
    let starts = false
    let label = ''
    if (callee.type === 'Identifier' && names.has((callee as unknown as { name: string }).name)) { starts = true; label = (callee as unknown as { name: string }).name }
    if (callee.type === 'MemberExpression' && !(callee.computed as boolean)) {
      const prop = (callee.property as { name?: string }).name ?? ''
      const obj = callee.object as Node
      const objName = obj.type === 'Identifier' ? (obj as unknown as { name: string }).name : ''
      if (MEMBER_NAMES.has(prop) || (prop === 'exec' && modules.has(objName))) { starts = true; label = `${objName || '?'}.${prop}` }
    }
    if (!starts) return
    const first = (n.arguments as Node[])[0]
    if (!first) return
    const firstCode = code.slice(first.start, first.end)
    const viaName = first.type === 'Identifier' ? (declared.get((first as unknown as { name: string }).name) ?? '') : ''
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
    // The forms below are how this repository itself writes a start of another program (claude-cli-auth.ts,
    // cli-handlers.ts, legacy-version-manager.ts: promisify(execFile) in a const), and how a start is kept or
    // reached under another name. A scan that missed them would stay green for the likeliest way a git start comes back.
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
