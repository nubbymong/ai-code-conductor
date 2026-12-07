// A Claude Code session's extra CLI arguments on its launch line
// (buildClaudeLaunchCommand, claudeUserArgsOnLine). They come after every
// option of the app's own, on every route. On Windows PowerShell reads the
// line, and each word is single-quoted, so PowerShell hands Claude Code each
// word exactly as written. Elsewhere a POSIX shell reads the words as they
// are. Pure; nothing is started (the PowerShell run of the same lines is
// spawn-claude-user-args-powershell.test.ts, CI and VM only).
import { describe, it, expect, vi } from 'vitest'
import { buildClaudeLaunchCommand, claudeUserArgsOnLine } from '../../../src/main/spawn-claude-command'
import { CLAUDE_ARG_TABLE, claudeExtraArgsProblem } from '../../../src/shared/extra-args'

// The Windows picker route assumes node.exe is found (pickerNodeFound,
// 2.1.1-beta.3): answered here, never by this runner's PATH.
vi.mock('../../../src/main/windows-programs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/main/windows-programs')>()
  return { ...actual, findOnWindowsPath: (...a: Parameters<typeof actual.findOnWindowsPath>) => (a[0].length === 1 && a[0][0] === 'node.exe' ? 'C:\\nodejs\\node.exe' : actual.findOnWindowsPath(...a)) }
})

const UUID = '11111111-2222-3333-4444-555555555555'
const APP = " --settings 'C:\\res\\s.json' --mcp-config 'C:\\res\\m.json'"
const base = {
  cwd: 'C:\\work\\demo',
  claudeBin: 'C:\\Tools\\claude.exe',
  extraFlags: APP,
  agentsFlag: '',
  useResumePicker: false,
  pickerScript: null as string | null,
}

describe('claudeUserArgsOnLine', () => {
  it('Windows: each word single-quoted, one space before each', () => {
    expect(claudeUserArgsOnLine('--add-dir=C:\\x  --allowedTools=Bash,Edit -d', true))
      .toBe(" '--add-dir=C:\\x' '--allowedTools=Bash,Edit' '-d'")
  })
  it('elsewhere: the words as they are', () => {
    expect(claudeUserArgsOnLine('--add-dir=/srv  --allowedTools=Bash,Edit -d', false)).toBe(' --add-dir=/srv --allowedTools=Bash,Edit -d')
  })
  it('none, blank or absent: nothing', () => {
    for (const v of [undefined, '', '   ']) {
      expect(claudeUserArgsOnLine(v, true)).toBe('')
      expect(claudeUserArgsOnLine(v, false)).toBe('')
    }
  })
  it('Windows: a single quote of any kind PowerShell reads stays inside its word', () => {
    // Never let through by the rule's characters; quoted all the same.
    expect(claudeUserArgsOnLine("a'b a\u2019b", true)).toBe(" 'a''b' 'a\u2019\u2019b'")
  })
})

describe('the launch line places the user\'s words after the app\'s options, quoted word by word on Windows', () => {
  const words = ',--resume 1kb,x --add-dir=C:\\x'
  const quoted = " ',--resume' '1kb,x' '--add-dir=C:\\x'"
  const routes: Array<[string, Partial<typeof base> & { resumeUuid?: string }]> = [
    ['a fresh launch', {}],
    ['an exact resume', { resumeUuid: UUID }],
    ['the resume picker', { useResumePicker: true, pickerScript: 'C:\\res\\resume-picker.js' }],
    ['the picker\'s fallback (no picker script)', { useResumePicker: true, pickerScript: null }],
  ]
  for (const [name, extra] of routes) {
    it(`win32, ${name}`, () => {
      const line = buildClaudeLaunchCommand({ ...base, ...extra, platform: 'win32', userArgs: words })
      expect(line.endsWith(`${APP}${quoted}; exit`), line).toBe(true)
    })
    it(`posix, ${name}`, () => {
      const line = buildClaudeLaunchCommand({ ...base, ...extra, platform: 'posix', userArgs: '--add-dir=/srv -d' })
      expect(line.endsWith(`${APP} --add-dir=/srv -d; exit`), line).toBe(true)
      // Once: the picker line (2.1.1-beta.3, S10) picks the program in the
      // shell and carries the options and the words a single time.
      expect(line.split(`${APP} --add-dir=/srv -d`), line).toHaveLength(2)
    })
  }
  it('without user words the line is the app\'s alone', () => {
    for (const platform of ['win32', 'posix']) {
      const line = buildClaudeLaunchCommand({ ...base, platform })
      expect(line.endsWith(`${APP}; exit`), line).toBe(true)
    }
  })
  it('an opening prompt stays last', () => {
    const line = buildClaudeLaunchCommand({ ...base, platform: 'win32', userArgs: '--verbose', askPrompt: true })
    expect(line).toMatch(/ '--verbose' -- \S+; exit$/)
  })
})

// aicc_planning #544: a channel option and its channels reach the local launch
// line as the user's own words: last, one word each, byte for byte. On Windows
// each is single-quoted, and none holds a quote, so PowerShell reads nothing in
// it; on macOS and Linux each is a bare word whose characters (letters, digits
// and . _ : @ -, and an = after an option's name) no POSIX shell gives a
// meaning (no space, quote, $, `, \, ;, &, |, <, >, (, ), glob, tilde, and no
// = first). The real shells run the same lines in
// spawn-claude-user-args-powershell.test.ts and claude-channels-shells.test.ts
// (CI only).
describe('a channel on the local launch line', () => {
  const CHANNEL_WORDS = [
    '--dangerously-load-development-channels server:agent-orchestration',
    '--channels plugin:telegram@claude-plugins-official plugin:discord@claude-plugins-official',
    '--channels=plugin:telegram@claude-plugins-official',
    '--verbose --dangerously-load-development-channels=server:Agent_2.v1 -d',
  ]
  const routes: Array<[string, Partial<typeof base> & { resumeUuid?: string }]> = [
    ['a fresh launch', {}],
    ['an exact resume', { resumeUuid: UUID }],
    ['the resume picker', { useResumePicker: true, pickerScript: 'C:\\res\\resume-picker.js' }],
  ]
  for (const v of CHANNEL_WORDS) {
    const words = v.split(' ')
    for (const [name, extra] of routes) {
      it(`win32, ${name}: ${JSON.stringify(v)} single-quoted word by word, last`, () => {
        const line = buildClaudeLaunchCommand({ ...base, ...extra, platform: 'win32', userArgs: v })
        expect(line.endsWith(`${APP}${words.map((w) => ` '${w}'`).join('')}; exit`), line).toBe(true)
        for (const w of words) expect(w).not.toMatch(/['\u2018\u2019\u201a\u201b]/)
      })
      it(`posix, ${name}: ${JSON.stringify(v)} as typed, last, once`, () => {
        const line = buildClaudeLaunchCommand({ ...base, ...extra, platform: 'posix', userArgs: v })
        expect(line.endsWith(`${APP} ${v}; exit`), line).toBe(true)
        expect(line.split(`${APP} ${v}`), line).toHaveLength(2)
        for (const w of words) expect(w).toMatch(/^[A-Za-z0-9._:@=-]+$/)
      })
    }
  }
})

// aicc_planning #544 part 2 (2.1.3-beta.31, lane L16.2): each option the
// extra CLI arguments table allows (src/shared/extra-args.ts) reaches the
// local launch line as the user's own words: taken by the rule, last, one
// word each, byte for byte; single-quoted on Windows, as typed elsewhere.
describe('each allowed option on the local launch line', () => {
  const ALLOWED: Array<[string, string]> = [
    // [Windows form, macOS and Linux form]
    ['--setting-sources=user,project', '--setting-sources=user,project'],
    ['--mcp-config=C:\\mcp\\extra.json', '--mcp-config=/home/me/mcp/extra.json'],
    ['--strict-mcp-config', '--strict-mcp-config'],
    ['--plugin-dir=C:\\plugins\\mine', '--plugin-dir=/home/me/plugins/mine'],
    ['--plugin-dir-no-mcp=D:/plugins/mine', '--plugin-dir-no-mcp=/opt/plugins/mine'],
    ['--agent=reviewer', '--agent=reviewer'],
    ['--teammate-mode=in-process', '--teammate-mode=in-process'],
    ['--allow-dangerously-skip-permissions', '--allow-dangerously-skip-permissions'],
    ['--restricted', '--restricted'],
  ]
  const routes: Array<[string, Partial<typeof base> & { resumeUuid?: string }]> = [
    ['a fresh launch', {}],
    ['an exact resume', { resumeUuid: UUID }],
    ['the resume picker', { useResumePicker: true, pickerScript: 'C:\\res\\resume-picker.js' }],
  ]
  it('the list is every allowed row of the table', () => {
    const names = ALLOWED.map(([w]) => w.replace(/=.*$/, '').slice(2)).sort()
    expect(names).toEqual(CLAUDE_ARG_TABLE.filter((r) => r.decision === 'allow').flatMap((r) => r.names).sort())
  })
  for (const [win, posix] of ALLOWED) {
    it(`${win}: taken by the rule, on its own and after another option`, () => {
      for (const v of [win, posix, `--verbose ${win}`, `--verbose ${posix}`]) expect(claudeExtraArgsProblem(v), v).toBeNull()
    })
    for (const [name, extra] of routes) {
      it(`win32, ${name}: ${win} single-quoted, last`, () => {
        const line = buildClaudeLaunchCommand({ ...base, ...extra, platform: 'win32', userArgs: `--verbose ${win}` })
        expect(line.endsWith(`${APP} '--verbose' '${win}'; exit`), line).toBe(true)
      })
      it(`posix, ${name}: ${posix} as typed, last, once`, () => {
        const line = buildClaudeLaunchCommand({ ...base, ...extra, platform: 'posix', userArgs: `--verbose ${posix}` })
        expect(line.endsWith(`${APP} --verbose ${posix}; exit`), line).toBe(true)
        expect(line.split(`${APP} --verbose ${posix}`), line).toHaveLength(2)
        // No character a POSIX shell gives a meaning in a bare word.
        expect(posix).toMatch(/^[A-Za-z0-9._:@=,/-]+$/)
      })
    }
  }
})
