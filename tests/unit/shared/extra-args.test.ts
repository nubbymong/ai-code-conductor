// A Claude Code session's extra CLI arguments: the rule the session dialog,
// the pty:spawn schema and the restore sanitizer share (src/shared/extra-args.ts).
// Lane L16: one row per option of Claude Code's,
// each with its own decision and reason (CLAUDE_ARG_TABLE); six of the plan's
// eight options (and --plugin-dir-no-mcp, the census's) are taken with their
// values checked, and --setting-sources and --restricted are refused again
// with their own reasons (review fix round 2); a
// word Claude would read as a command, or as a server to run the session on,
// is refused as before. Option names follow Claude Code 2.1.332, the build the
// app pins: every option of its main command and every argument it reads
// before its option parser runs (the census below). Pure; nothing is launched.
import { describe, it, expect } from 'vitest'
import {
  CLAUDE_ALLOWED, CLAUDE_ARG_TABLE, CLAUDE_CHANNEL_LONG, CODEX_REFUSED_LONG,
  claudeExtraArgsProblem, codexExtraArgsProblem, extraArgsRefineOk,
} from '../../../src/shared/extra-args'

const refused = (v: string, ctx = {}): void => {
  expect(claudeExtraArgsProblem(v, ctx), JSON.stringify(v)).not.toBeNull()
  expect(extraArgsRefineOk(v, ctx), JSON.stringify(v)).toBe(false)
}
const taken = (v: string, ctx = {}): void => {
  expect(claudeExtraArgsProblem(v, ctx), JSON.stringify(v)).toBeNull()
  expect(extraArgsRefineOk(v, ctx), JSON.stringify(v)).toBe(true)
}
/** The reason of the row that holds a long option name. */
const WHY = (name: string): string => {
  const row = CLAUDE_ARG_TABLE.find((r) => r.names.includes(name))
  if (!row) throw new Error(`no row holds ${name}`)
  return row.why
}

describe('Claude extra CLI arguments: what passes (options the app leaves to the user)', () => {
  const ok = [
    '', '   ',
    '--verbose', '--debug', '--debug=api,hooks', '--ide', '-d', '-h', '--chrome', '--no-chrome', '--CHROME', '--brief',
    '--add-dir=docs', '--add-dir ./docs', '--add-dir .\\docs', '--add-dir /home/me/project', '--add-dir C:\\Users\\me\\project',
    '--add-dir=/srv', '--add-dir /srv/', '--add-dir 2026', '--add-dir=a@b', '--add-dir /srv/a  --add-dir /srv/b',
    '--allowedTools=Bash,Edit', '--allowed-tools=Bash', '--disallowedTools=WebFetch', '--tools=default',
    '--name=review', '--fallback-model=sonnet', '--append-system-prompt-file=notes.md', '--betas=x',
    '--remote-control', '--rc', '--remote-control-session-name-prefix=desk', '--REMOTE-CONTROL',
    '--tag a,b,c', '--foo=bar', '--verbose C:\\Users\\me\\thing.json',
    // options near a refused row that change none of those things
    '--plan-mode-instructions=notes', '--replay-user-messages', '--debug-to-stderr', '--prompt-suggestions=false',
    '--advisor=opus', '--ref=main', '--disable-slash-commands', '--system-prompt-snapshot=off', '--version',
  ]
  for (const v of ok) it(`takes ${JSON.stringify(v)}`, () => taken(v))
})

// What a channel option written in another spelling is told (the two it takes).
const SPELLING = 'give a channel option exactly as --channels or --dangerously-load-development-channels'
// A word with a backslash before its hyphen, in a channel list, that is refused on no other ground.
const BACKSLASH = (word: string, option: string): string =>
  `"${word}" after ${option}: a backslash before a hyphen ends this list in some shells and not in others; write the next option without the backslash`

// #544 part 2, item 3: every refusal names its own real reason. One case per
// row of the table: each of its names, and its one-letter form, refused with
// the row's own reason, word for word.
describe('every row of the table: each name is refused, or taken, by its own row', () => {
  for (const row of CLAUDE_ARG_TABLE) {
    for (const name of row.names) {
      if (row.decision === 'allow') {
        it(`--${name} is taken (${row.decision}), with its value checked`, () => {
          expect(CLAUDE_ALLOWED.has(name)).toBe(true)
          const allowed = CLAUDE_ALLOWED.get(name)!
          taken(allowed.example ?? `--${name}`)
        })
        continue
      }
      it(`--${name} is refused (${row.decision}), for its row's own reason`, () => {
        refused(`--${name}`)
        expect(claudeExtraArgsProblem(`--${name}`)).toBe(`"--${name}" ${row.why}`)
        // An = value, another case and a backslash a POSIX shell drops change nothing.
        expect(claudeExtraArgsProblem(`--${name.toUpperCase()}=x`)).toBe(`"--${name.toUpperCase()}=x" ${row.why}`)
        expect(claudeExtraArgsProblem(`--verbose \\--${name}`)).toBe(`"\\--${name}" ${row.why}`)
      })
    }
    if (row.short) {
      it(`-${row.short} is short for --${row.names[0]}, refused for its reason, in either case`, () => {
        for (const s of [row.short!, row.short!.toUpperCase()]) {
          refused(`-${s}`)
          expect(claudeExtraArgsProblem(`-${s}`)).toBe(`"-${s}" is short for --${row.names[0]}, which ${row.why}`)
        }
      })
    }
  }
  it('every refused row has a reason of its own, and none says the old catch-all or a family\'s', () => {
    const refusedRows = CLAUDE_ARG_TABLE.filter((r) => r.decision !== 'allow')
    for (const r of refusedRows) {
      expect(r.why, r.names[0]).not.toBe('')
      expect(r.why).not.toMatch(/is set by the app, or changes the conversation|in place of or beside the ones the app gives|changes where the session runs: another folder, the background/)
    }
    expect(new Set(refusedRows.map((r) => r.why)).size).toBe(refusedRows.length)
    // Each name in one row only, and each allowed one has its check.
    const names = CLAUDE_ARG_TABLE.flatMap((r) => r.names)
    expect(new Set(names).size).toBe(names.length)
    for (const r of CLAUDE_ARG_TABLE.filter((x) => x.decision === 'allow')) for (const n of r.names) expect(CLAUDE_ALLOWED.has(n), n).toBe(true)
    expect([...CLAUDE_ALLOWED.keys()].sort()).toEqual(CLAUDE_ARG_TABLE.filter((x) => x.decision === 'allow').flatMap((x) => x.names).sort())
  })
  it('an app-control row names the control on screen, as the screen names it', () => {
    expect(WHY('model')).toBe('sets the model; the app sets it from Model')
    expect(WHY('effort')).toBe('sets the effort; the app sets it from Effort')
    expect(WHY('permission-mode')).toBe('sets the permission mode; the app sets it from Permissions')
    expect(WHY('dangerously-skip-permissions')).toMatch(/from Permissions, as Bypass$/)
    expect(WHY('enable-auto-mode')).toMatch(/from Permissions, as Auto$/)
    expect(WHY('resume')).toMatch(/the resume list a session opens with, and with Restart$/)
    expect(WHY('continue')).toMatch(/the resume list a session opens with, and with Restart$/)
    // Review fix round (MINOR): the plan's reason, the control that makes no
    // worktree, and what to do instead.
    expect(WHY('worktree')).toMatch(/^starts the session in a new git worktree, a folder other than the config's, and the app has no control that makes one: .* in the config's Folder\. Make the worktree first, and set it as the Folder$/)
    for (const r of CLAUDE_ARG_TABLE.filter((x) => x.decision === 'app-control')) {
      expect(r.why, r.names[0]).toMatch(/Model|Effort|Permissions|the resume list a session opens with/)
    }
  })
  // The field is called Folder on every machine (ConfigEditor.tsx), so no refusal names it by another name.
  it('a refusal names the folder field as the screen does', () => {
    const whys = [...CLAUDE_ARG_TABLE.map((r) => r.why ?? ''), codexExtraArgsProblem('--cd=/x') ?? '', codexExtraArgsProblem('--worktree') ?? '']
    expect(whys.filter((w) => /Working directory|Remote directory/.test(w))).toEqual([])
    for (const option of ['--worktree', '--project-config-root=x']) expect(claudeExtraArgsProblem(option), option).toContain('the config\'s Folder')
    expect(codexExtraArgsProblem('--cd=/x')).toContain('the config\'s Folder')
  })
  it('a row with its own pointer says where to go instead', () => {
    expect(WHY('settings')).toMatch(/\.claude\/settings\.local\.json$/)
    expect(WHY('setting-sources')).toMatch(/; run claude with it in a Terminal only tab$/)
    expect(WHY('restricted')).toMatch(/; run claude --restricted in a Terminal only tab$/)
    expect(WHY('agents')).toMatch(/\.claude\/agents folder, and run one with --agent=<name>$/)
    expect(WHY('plugin-url')).toMatch(/--plugin-dir=<folder>$/)
    expect(WHY('prefill')).toMatch(/Type it only/)
    expect(WHY('tmux')).toMatch(/needs|only with --worktree/)
    expect(WHY('safe-mode')).toMatch(/Terminal only tab$/)
    expect(WHY('update')).toMatch(/claude update in a Terminal only tab$/)
    // Review fix round (MINOR): every not-a-session reason ends by naming
    // where to run it instead, as the plan's words do.
    for (const r of CLAUDE_ARG_TABLE.filter((x) => x.decision === 'not-a-session')) expect(r.why, r.names[0]).toMatch(/; (?:.*, and )?run claude [^;]+ in a Terminal only tab$/)
    for (const r of CLAUDE_ARG_TABLE.filter((x) => x.decision === 'one-start')) expect(r.why, r.names[0]).toMatch(/every start, Restart included/)
    for (const r of CLAUDE_ARG_TABLE.filter((x) => x.decision === 'internal')) expect(r.why, r.names[0]).toMatch(/not one to type|in place of a conversation/)
  })
  it('refuses them anywhere in the list, naming the word refused', () => {
    expect(claudeExtraArgsProblem('--verbose --deep-link-origin')).toBe(`"--deep-link-origin" ${WHY('deep-link-origin')}`)
    expect(claudeExtraArgsProblem('--add-dir=docs --safe-mode')).toBe(`"--safe-mode" ${WHY('safe-mode')}`)
    expect(claudeExtraArgsProblem('--verbose --prefill-b64=eA')).toBe(`"--prefill-b64=eA" ${WHY('prefill-b64')}`)
    expect(claudeExtraArgsProblem('--verbose --resume=x')).toBe(`"--resume=x" ${WHY('resume')}`)
    expect(claudeExtraArgsProblem('--ide --session-id=x')).toBe(`"--session-id=x" ${WHY('session-id')}`)
    expect(claudeExtraArgsProblem('--add-dir=/srv --print')).toBe(`"--print" ${WHY('print')}`)
  })
  it('a name extended with a hyphen takes its row\'s reason; a leading part says which option it starts', () => {
    expect(claudeExtraArgsProblem('--model-x')).toBe(`"--model-x" ${WHY('model')}`)
    expect(claudeExtraArgsProblem('--print-x')).toBe(`"--print-x" ${WHY('print')}`)
    expect(claudeExtraArgsProblem('--settings-x')).toBe(`"--settings-x" ${WHY('settings')}`)
    expect(claudeExtraArgsProblem('--dangerously-anything-else')).toBe(`"--dangerously-anything-else" ${WHY('dangerously')}`)
    expect(claudeExtraArgsProblem('--resum')).toBe(`"--resum" is the start of an option that ${WHY('resume')}`)
    expect(claudeExtraArgsProblem('--perm')).toBe(`"--perm" is the start of an option that ${WHY('permission-mode')}`)
    expect(claudeExtraArgsProblem('--sett')).toBe(`"--sett" is the start of an option that ${WHY('settings')}`)
    expect(claudeExtraArgsProblem('--mod')).toBe(`"--mod" is the start of an option that ${WHY('model')}`)
    expect(claudeExtraArgsProblem('--upg')).toBe(`"--upg" is the start of an option that ${WHY('upgrade')}`)
    // An allowed option is taken spelled exactly: a leading part or an
    // extension of its name is told so.
    for (const [v, of] of [['--mcp', 'mcp-config'], ['--mcp-config-x=/a.json', 'mcp-config'], ['--agent-x', 'agent'], ['--teammate', 'teammate-mode'], ['--strict', 'strict-mcp-config']]) {
      expect(claudeExtraArgsProblem(v)).toBe(`"${v}": give --${of} exactly so; an option that only starts with it, or adds to its name, is not taken`)
    }
  })
  it('malformed names, and names a shell or the CLI might cut short, are refused', () => {
    for (const v of ['--', '---resume', '--=x', '--resume.x', '--resume:x', '--resume,x', '--resume+x', '--resume@x', '--resume/x',
      '--RESUME', '--Model=x', '--Dangerously-Skip-Permissions', '--res\\ume', '\\--resume', '--se\\tting\\s=x', '--model\\=x', '--r', '--p']) refused(v)
  })
})

// The rule the 2.1.1 hardening refused by families, walked name by name: every
// stem it held is still decided by a row (the `permission` and `plugin` stems
// by the rows whose names start with them), so no name was lost.
describe('the whole earlier rule list, walked against the table', () => {
  const EARLIER_STEMS = [
    'model', 'effort', 'permission', 'dangerously', 'allow-dangerously-skip-permissions', 'inherit-permission-mode', 'enable-auto-mode', 'plan-mode-required',
    'settings', 'setting-sources', 'mcp-config', 'strict-mcp-config', 'agents', 'plugin',
    'resume', 'continue', 'session-id', 'fork-session', 'from-pr', 'teleport', 'rewind-files', 'reply-on-resume',
    'agent', 'team-name', 'teammate-mode', 'parent-session-id', 'watch-artifact', 'messaging-socket-path', 'prefill',
    'worktree', 'tmux', 'cloud', 'remote', 'environment', 'pool', 'attach-serve', 'background', 'bg', 'routine', 'desktop', 'deep-link', 'handle-uri',
    'managed-settings', 'project-config-root', 'client-data-url', 'bare', 'safe-mode', 'restricted',
    'print', 'input-format', 'output-format', 'sdk-url', 'await', 'session-mirror', 'init', 'maintenance',
    'preload', 'daemon-worker', 'eval-mock-server', 'claude-in-chrome-mcp', 'chrome-native-host', 'gh-standin', 'update', 'upgrade', 'bg-pty-host', 'bg-spare',
  ]
  const names = new Set(CLAUDE_ARG_TABLE.flatMap((r) => r.names))
  for (const stem of EARLIER_STEMS) {
    it(`--${stem} is decided by a row`, () => {
      expect(names.has(stem) || [...names].some((n) => n.startsWith(`${stem}-`)), stem).toBe(true)
    })
  }
  it('the earlier one-letter forms keep their rows', () => {
    expect(CLAUDE_ARG_TABLE.filter((r) => r.short).map((r) => r.short).sort()).toEqual(['c', 'p', 'r', 'w'])
  })
})

// L16.1, the census: every option of Claude Code 2.1.332's main command (its
// option table, shown in the help or not) and every argument it reads before
// its option parser runs, each decided by a row, a channel option, or on the
// list of the user's own (which the rule takes). Read from the published
// package @anthropic-ai/claude-code-linux-x64@2.1.332, never run.
const CLAUDE_2_1_332_OPTIONS = [
  '--add-dir', '--advisor', '--agent', '--agent-color', '--agent-id', '--agent-name', '--agent-type', '--agents', '--agents-view-if-allowed',
  '--allow-dangerously-skip-permissions', '--allow-other-models', '--allowed-tools', '--allowedTools', '--append-subagent-system-prompt',
  '--append-subagent-system-prompt-file', '--append-system-prompt', '--append-system-prompt-file', '--attach-serve', '--autocompact',
  '--await-claim', '--await-initialize', '--ax-screen-reader', '--background', '--bare', '--betas', '--bg', '--brief', '--channels', '--chrome',
  '--client-data-url', '--cloud', '--continue', '--correlation-id', '--dangerously-load-development-channels', '--dangerously-skip-permissions',
  '--debug', '--debug-file', '--debug-to-stderr', '--deep-link-cwd-b64', '--deep-link-last-fetch', '--deep-link-origin', '--deep-link-repo',
  '--desktop', '--disable-slash-commands', '--disallowed-tools', '--disallowedTools', '--effort', '--enable-auth-status', '--enable-auto-mode',
  '--environment', '--exclude-dynamic-system-prompt-sections', '--fallback-model', '--fast-mode', '--file', '--fork-session',
  '--forward-home-settings', '--forward-subagent-text', '--from-pr', '--hold-repository-while-parked', '--host-auth-is-org-sign-in', '--ide',
  '--include-hook-events', '--include-partial-messages', '--include-unsupported-models', '--inherit-permission-mode', '--init', '--init-only',
  '--initialize-fields', '--input-format', '--json-schema', '--lead-verify-key', '--maintenance', '--managed-settings',
  '--managed-settings-in-initialize', '--max-budget-usd', '--max-thinking-tokens', '--max-turns', '--mcp-config', '--messaging-socket-path',
  '--metadata', '--model', '--name', '--no-chrome', '--no-session-persistence', '--on-branch', '--output-format', '--parent-session-id',
  '--permission-mode', '--permission-prompt-tool', '--permission-prompts', '--plan-mode-instructions', '--plan-mode-required', '--plugin-dir',
  '--plugin-dir-no-mcp', '--plugin-url', '--pool', '--prefill', '--prefill-b64', '--print', '--proactivity', '--project-config-root',
  '--prompt-suggestions', '--rc', '--ref', '--remote', '--remote-control', '--remote-control-session-name-prefix', '--replay-user-messages',
  '--reply-on-resume', '--restricted', '--resume', '--resume-drops-turn', '--resume-session-at', '--rewind-files', '--runner-declares',
  '--safe-mode', '--sdk-url', '--session-began-as-copy', '--session-id', '--session-mirror', '--setting-sources', '--settings',
  '--strict-mcp-config', '--system-prompt', '--system-prompt-file', '--system-prompt-snapshot', '--task-budget', '--team-name',
  '--teammate-mode', '--teleport', '--thinking', '--thinking-display', '--tmux', '--tools', '--verbose', '--watch-artifact',
  '--watch-artifact-no-autoreact', '--workload', '--worktree', '-c', '-d', '-d2e', '-n', '-p', '-r', '-w',
  // read before the option parser runs
  '--gh-standin', '--any-host', '--hosts', '--session-tunnel', '--ignore-persisted-trust', '--check-against-schema', '--preload', '--bg-spare',
  '--daemon-worker', '--bg-pty-host', '--eval-mock-server', '--claude-in-chrome-mcp', '--chrome-native-host', '--exec', '-m', '--hard-fail',
  '--routine', '--handle-uri', '--update', '--upgrade', '--version', '--help', '-v', '-V', '-h',
]
/** The user's own: options of 2.1.332 that change none of what a row
 *  decides, each taken. Several work only with --print, a cloud session or an
 *  SDK host, and do nothing (or stop the start) in a tab; the user's choice. */
const USERS_OWN = new Set([
  '--add-dir', '--advisor', '--allow-other-models', '--allowed-tools', '--allowedTools', '--append-subagent-system-prompt',
  '--append-subagent-system-prompt-file', '--append-system-prompt', '--append-system-prompt-file', '--autocompact', '--ax-screen-reader',
  '--betas', '--brief', '--chrome', '--correlation-id', '--debug', '--debug-file', '--debug-to-stderr', '--disable-slash-commands',
  '--disallowed-tools', '--disallowedTools', '--enable-auth-status', '--exclude-dynamic-system-prompt-sections', '--fallback-model',
  '--fast-mode', '--file', '--forward-home-settings', '--forward-subagent-text', '--ide', '--include-hook-events', '--include-partial-messages',
  '--include-unsupported-models', '--json-schema', '--max-budget-usd', '--max-thinking-tokens', '--max-turns', '--metadata', '--name',
  '--no-chrome', '--no-session-persistence', '--on-branch', '--plan-mode-instructions', '--proactivity', '--prompt-suggestions', '--rc',
  '--ref', '--remote-control', '--remote-control-session-name-prefix', '--replay-user-messages', '--system-prompt', '--system-prompt-file',
  '--system-prompt-snapshot', '--task-budget', '--thinking', '--thinking-display', '--tools', '--verbose', '--workload',
  '-d', '-n', '-m', '--ignore-persisted-trust', '--hard-fail', '--version', '--help', '-v', '-V', '-h',
])

describe('the census of Claude Code 2.1.332: every option is decided', () => {
  const rows = new Map(CLAUDE_ARG_TABLE.flatMap((r) => r.names.map((n) => [n, r] as const)))
  const shorts = new Map(CLAUDE_ARG_TABLE.filter((r) => r.short).map((r) => [r.short!, r] as const))
  for (const option of CLAUDE_2_1_332_OPTIONS) {
    it(`${option} is a row, a channel option or the user's own`, () => {
      const name = option.replace(/^--?/, '')
      if (USERS_OWN.has(option)) {
        taken(option)
        expect(rows.has(name.toLowerCase()), option).toBe(false)
        return
      }
      if (option.startsWith('--') && CLAUDE_CHANNEL_LONG.has(name)) {
        taken(`${option}=server:x`)
        return
      }
      if (!option.startsWith('--')) {
        // -d2e: a short option that is not one letter alone is refused as such.
        if (name.length > 1) { expect(claudeExtraArgsProblem(option)).toMatch(/short option on its own/); return }
        expect(shorts.has(name), option).toBe(true)
        refused(option)
        return
      }
      expect(rows.has(name), option).toBe(true)
      if (rows.get(name)!.decision === 'allow') taken(CLAUDE_ALLOWED.get(name)!.example ?? option)
      else refused(option)
    })
  }
  it('the census lists no option twice', () => {
    expect(new Set(CLAUDE_2_1_332_OPTIONS).size).toBe(CLAUDE_2_1_332_OPTIONS.length)
  })
  it('every row name is an option of 2.1.332, or a stem kept for the options a later build adds under it', () => {
    const known = new Set(CLAUDE_2_1_332_OPTIONS)
    const stems = new Set(['dangerously', 'deep-link', 'await'])
    for (const n of rows.keys()) expect(known.has(`--${n}`) || stems.has(n), n).toBe(true)
  })
})

describe('the allowed options: each value check, taken and refused', () => {
  const cases: Array<[string, readonly string[], ReadonlyArray<[string, RegExp]>]> = [
    ['mcp-config',
      ['--mcp-config=/home/me/mcp.json', '--mcp-config=C:\\Users\\me\\mcp.json', '--mcp-config=C:/Users/me/mcp.json', '--mcp-config=d:\\x.json'],
      [['--mcp-config=x.json', /after --mcp-config= is not the full path of an MCP config file; give its full path, starting with \/ or a drive letter/],
        ['--mcp-config=./x.json', /is not the full path/], ['--mcp-config=..\\x.json', /is not the full path/], ['--mcp-config=.mcp.json', /is not the full path/],
        ['--mcp-config=/a\\b.json', /is not the full path/], ['--mcp-config=C:x.json', /is not the full path/],
        // Review fix round (MINOR): a network path, in either spelling, is
        // one refusal with its own reason (it was refused with a backslash
        // and taken with a slash); so is a comma in a path.
        ['--mcp-config=\\\\server\\share\\m.json', /is a network path; give the full path of an MCP config file on the machine the session runs on/],
        ['--mcp-config=//srv/share/m.json', /is a network path; give the full path of an MCP config file on the machine the session runs on/],
        ['--mcp-config=/\\srv\\m.json', /is a network path/],
        ['--mcp-config=/home/me/a,b.json', /holds a comma, which a path given here may not hold/],
        ['--mcp-config=', /is not the full path/],
        ['--mcp-config /home/me/mcp.json', /needs its value after an = sign/], ['--mcp-config', /needs its value after an = sign/],
        ['--mcp\\-config=/x.json', /give --mcp-config exactly so/], ['--MCP-CONFIG=/x.json', /give --mcp-config exactly so/]]],
    ['strict-mcp-config', ['--strict-mcp-config', '--mcp-config=/m.json --strict-mcp-config'],
      [['--strict-mcp-config=true', /--strict-mcp-config takes no value$/], ['--Strict-Mcp-Config', /give --strict-mcp-config exactly so/]]],
    ['plugin-dir', ['--plugin-dir=/home/me/my-plugin', '--plugin-dir=C:\\plugins\\mine', '--plugin-dir=/a --plugin-dir=/b'],
      [['--plugin-dir=my-plugin', /is not the full path of a plugin folder/], ['--plugin-dir /a', /needs its value after an = sign/], ['--plugin-dir=', /is not the full path/]]],
    ['plugin-dir-no-mcp', ['--plugin-dir-no-mcp=/home/me/my-plugin', '--plugin-dir-no-mcp=E:/p'],
      [['--plugin-dir-no-mcp=./p', /is not the full path of a plugin folder/], ['--plugin-dir-no-mcp', /needs its value after an = sign/]]],
    ['agent', ['--agent=reviewer', '--agent=code_review-2', '--agent=A', `--agent=${'a'.repeat(64)}`, '--agent=_x'],
      [['--agent', /needs its value after an = sign, such as --agent=reviewer$/], ['--agent reviewer', /needs its value after an = sign/],
        ['--agent=', /is not an agent's name; give the name of an agent in \.claude\/agents/], ['--agent=-x', /is not an agent's name/],
        ['--agent=a.b', /is not an agent's name/], ['--agent=a/b', /is not an agent's name/], ['--agent=a\\b', /is not an agent's name/],
        [`--agent=${'a'.repeat(65)}`, /is not an agent's name/], ['--Agent=reviewer', /give --agent exactly so/]]],
    ['teammate-mode', ['--teammate-mode=in-process'],
      [['--teammate-mode=tmux', /is refused: --teammate-mode takes only in-process here/], ['--teammate-mode=auto', /takes only in-process/],
        ['--teammate-mode=iterm2', /takes only in-process/], ['--teammate-mode=In-Process', /takes only in-process/],
        ['--teammate-mode', /needs its value after an = sign, such as --teammate-mode=in-process$/], ['--teammate-mode in-process', /needs its value after an = sign/]]],
    ['allow-dangerously-skip-permissions', ['--allow-dangerously-skip-permissions'],
      [['--allow-dangerously-skip-permissions=1', /takes no value$/], ['--Allow-Dangerously-Skip-Permissions', /give --allow-dangerously-skip-permissions exactly so/],
        ['--allow-dangerously-skip-permission', /is the start of an option|give --allow-dangerously-skip-permissions exactly so/]]],
  ]
  for (const [name, ok, bad] of cases) {
    for (const v of ok) it(`--${name}: takes ${JSON.stringify(v)}`, () => taken(v))
    for (const [v, why] of bad) {
      it(`--${name}: refuses ${JSON.stringify(v)}`, () => {
        refused(v)
        expect(claudeExtraArgsProblem(v)).toMatch(why)
      })
    }
  }
  it('names the value refused and the option it was given to', () => {
    expect(claudeExtraArgsProblem('--verbose --mcp-config=x.json')).toMatch(/^"x\.json" after --mcp-config= is not the full path of an MCP config file; .* A path with a space, an accent, an apostrophe or ~ cannot be given here$/)
    expect(claudeExtraArgsProblem('--agent=a.b')).toMatch(/^"a\.b" after --agent= is not an agent's name/)
  })
  it('a value given after = is the option\'s: no other word is taken into it', () => {
    // The next word stands on its own, refused or taken on its own ground.
    expect(claudeExtraArgsProblem('--mcp-config=/m.json mcp')).toMatch(/one of its commands/)
    taken('--mcp-config=/m.json --verbose')
  })
})

// Review fix round 2 (the round's cut rule): the settings file the app gives
// every session copies the user's settings and folds in the hooks of the
// user, project and local settings files, and Claude Code reads it under both
// options, so neither keeps out what it names. The launch's arguments do not
// reach that file's writers on this computer or over SSH, so both are refused
// again, each saying so and where to run it instead, in every form and beside
// every permission mode. Red while either row says allow.
describe('--setting-sources and --restricted: refused again, each for its own reason', () => {
  const SETTINGS_CARRIED = 'the settings file the app gives every session carries your user settings and the hooks of all three'
  it('--setting-sources: what it does, why the app does not take it, and where to run it', () => {
    expect(WHY('setting-sources')).toBe(`chooses which of your user, project and local settings files Claude Code reads, but ${SETTINGS_CARRIED}, so they would still apply whatever it names; run claude with it in a Terminal only tab`)
    for (const v of ['--setting-sources=project', '--setting-sources=user,project,local', '--setting-sources=user', '--setting-sources project']) {
      expect(claudeExtraArgsProblem(v), v).toBe(`"${v.split(' ')[0]}" ${WHY('setting-sources')}`)
    }
  })
  it('--restricted: what it does, why the app does not take it, and where to run it', () => {
    expect(WHY('restricted')).toBe(`locks the session down and reads no user, project or local settings file, but ${SETTINGS_CARRIED}, so a project's hooks would still run in it; run claude --restricted in a Terminal only tab`)
    expect(claudeExtraArgsProblem('--restricted --strict-mcp-config')).toBe(`"--restricted" ${WHY('restricted')}`)
    expect(claudeExtraArgsProblem('--strict-mcp-config --restricted')).toBe(`"--restricted" ${WHY('restricted')}`)
  })
  it('neither is taken in any form, nor is either in the allowed list', () => {
    for (const v of ['--setting-sources=project', '--restricted', '--setting-sources=user,project', '--restricted --verbose']) refused(v)
    expect(CLAUDE_ALLOWED.has('setting-sources')).toBe(false)
    expect(CLAUDE_ALLOWED.has('restricted')).toBe(false)
    expect(CLAUDE_ARG_TABLE.find((r) => r.names.includes('setting-sources'))!.decision).toBe('kept')
    expect(CLAUDE_ARG_TABLE.find((r) => r.names.includes('restricted'))!.decision).toBe('kept')
  })
  it('a Bypass permission mode is not the rule\'s to refuse', () => {
    taken('--verbose')
    taken('--allow-dangerously-skip-permissions')
  })
})

describe('the first word is an option: the app\'s own --mcp-config comes right before it', () => {
  for (const v of ['notes.md', 'C:\\Users\\me\\thing.json', '.mcp.json --verbose', '1,2', '\\-d', 'x.json --mcp-config=/m.json']) {
    it(`refuses ${JSON.stringify(v)}`, () => {
      refused(v)
      expect(claudeExtraArgsProblem(v)).toBe(`"${v.split(' ')[0]}": start with an option, such as --verbose; the app's own options come right before these words, and Claude Code would read a first word that is not an option as one more of the app's MCP config files`)
    })
  }
  it('a word after the first option stays the user\'s', () => {
    taken('--verbose notes.md')
    taken('--add-dir ./docs')
  })
})

describe('a Codex session refuses its CLI\'s helper modes, each family for its own reason (L16.7)', () => {
  for (const v of ['--codex-run-as-apply-patch', '--codex-run-as-x', '--CODEX-RUN-AS-APPLY-PATCH', '--search --codex-run-as-apply-patch']) {
    it(`refuses ${JSON.stringify(v)}`, () => {
      expect(codexExtraArgsProblem(v)).toMatch(/starts one of Codex's helper programs in place of a conversation$/)
    })
  }
  it('still takes its other options', () => {
    expect(codexExtraArgsProblem('--search --add-dir=docs')).toBeNull()
  })
})

describe('a Codex session\'s refused options each say their family\'s own reason (L16.7)', () => {
  const cases: Array<[string, RegExp]> = [
    ['--model=x', /^"--model=x" sets the model; the app sets it from the config's Model$/],
    ['-m', /^"-m" sets the model/],
    ['-M', /^"-M" is refused beside -m, which sets the model/],
    ['--config=x', /sets one of Codex's settings; the app gives the session its Reasoning effort, its MCP server and its hooks that way/],
    ['-c', /sets one of Codex's settings/], ['--enable=x', /sets one of Codex's settings/], ['--disable=x', /sets one of Codex's settings/],
    ['--sandbox=x', /changes the sandbox, or when Codex asks before it acts; the app sets both from the config's Permissions$/],
    ['--yolo', /changes the sandbox/], ['--full-auto', /changes the sandbox/], ['--dangerously-bypass-approvals-and-sandbox', /changes the sandbox/],
    ['-s', /changes the sandbox/], ['-a', /changes the sandbox/], ['-A', /is refused beside -a, which changes the sandbox/],
    ['--last', /resumes the folder's last conversation; the app picks the conversation a session resumes$/],
    ['--cd=/x', /starts Codex in another folder; the app starts it in the config's Folder,/], ['-C', /^"-C" starts Codex in another folder/],
    ['--worktree', /starts Codex in another folder/],
    ['--profile=x', /changes the settings profile, the model provider or the server Codex runs with; the app runs each session on the config's Codex account$/],
    ['--oss', /changes the settings profile/], ['--local-provider=x', /changes the settings profile/], ['--remote=x', /changes the settings profile/],
    ['-p', /changes the settings profile/], ['-P', /is refused beside -p/], ['-S', /is refused beside -s/],
    ['--mod', /^"--mod" is the start of an option that sets the model/],
  ]
  for (const [v, why] of cases) it(`refuses ${JSON.stringify(v)}`, () => expect(codexExtraArgsProblem(v)).toMatch(why))
  it('no refusal says the old catch-all', () => {
    for (const n of CODEX_REFUSED_LONG) {
      const why = codexExtraArgsProblem(`--${n}`)
      expect(why, n).not.toBeNull()
      expect(why).not.toMatch(/is set by the app, or changes the account, provider or endpoint, or how it runs/)
    }
  })
  it('nothing the earlier rule refused is taken now', () => {
    for (const n of ['model', 'config', 'enable', 'disable', 'sandbox', 'ask-for-approval', 'approve-for-me', 'not-so-yolo', 'full-auto', 'yolo',
      'dangerously', 'last', 'cd', 'worktree', 'profile', 'oss', 'local-provider', 'remote', 'codex-run-as']) {
      expect(CODEX_REFUSED_LONG).toContain(n)
      expect(codexExtraArgsProblem(`--${n}`), n).not.toBeNull()
      expect(codexExtraArgsProblem(`--${n}-x`), n).not.toBeNull()
    }
    for (const s of ['m', 'c', 'p', 's', 'a', 'M', 'C', 'P', 'S', 'A']) expect(codexExtraArgsProblem(`-${s}`), s).not.toBeNull()
  })
})

describe('a word claude would read as a command is refused', () => {
  const words = ['mcp', 'update', 'doctor', 'install', 'setup-token', 'config', 'plugin', 'auth', 'login', 'logout',
    'agents', 'remote-control', 'ultrareview', 'MCP', 'Update', 'up\\date', 'x1-y', '--verbose mcp', '--add-dir docs']
  for (const v of words) {
    it(`refuses ${JSON.stringify(v)}`, () => {
      refused(v)
      expect(claudeExtraArgsProblem(v)).toMatch(/one of its commands/)
    })
  }
  const slash = ['/logout', '/login', '/model', '/plugin:command', '/mcp__server__prompt', '/a_b', '/x.y', '/x=y', '/', '/LOGOUT',
    '\\/logout', '--verbose /logout', '--add-dir /srv']
  for (const v of slash) {
    it(`refuses the slash command shape ${JSON.stringify(v)}`, () => {
      refused(v)
      expect(claudeExtraArgsProblem(v)).toMatch(/one of its commands/)
    })
  }
  it('says the word is the opening prompt, and how to give a folder as the value of --add-dir', () => {
    const m = claudeExtraArgsProblem('--add-dir docs')
    expect(m).toMatch(/opening prompt/)
    expect(m).toMatch(/--add-dir=docs/)
    expect(m).toMatch(/--add-dir \.\/docs/)
    expect(claudeExtraArgsProblem('/srv')).toMatch(/--add-dir \/srv\//)
  })
})

describe('a word that names a server for the session to run on is refused, in any spelling', () => {
  const addresses = [
    'cc://server.example:8443', 'cc+unix:///tmp/s.sock', 'CC://server.example', 'Cc+Unix:///tmp/s.sock',
    // a backslash a POSIX shell drops, anywhere in the scheme or before it
    'cc\\://server.example', 'c\\c://server.example', '\\cc+unix:///tmp/s.sock', 'cc:\\/\\/server.example',
    // anywhere in the list, after an option or another word
    '--add-dir=docs cc://server.example', '--verbose cc+unix:///tmp/s.sock', 'notes.md cc://server.example',
    // any scheme of two or more characters, so a later one is refused too
    'https://example.test/x', 'ws://example.test', 'x1+y.z-w:rest', 'ab:',
  ]
  for (const v of addresses) {
    it(`refuses ${JSON.stringify(v)}`, () => {
      refused(v)
      expect(claudeExtraArgsProblem(v)).toMatch(/starts with an address/)
    })
  }
  it('names the word, and says how to give an option a value', () => {
    expect(claudeExtraArgsProblem('--verbose cc://server.example')).toBe(
      '"cc://server.example": a word that starts with an address (such as name://) can name a server for Claude to run the session on; give an option\'s value after an = sign (--option=value)')
  })
  it('a drive letter is a folder, and a word with no address passes', () => {
    for (const v of ['--verbose C:\\Users\\me\\thing.json', '--verbose C:/Users/me/thing.json', '--verbose c:', '--verbose D:docs', '--verbose c\\:docs', '--add-dir C:\\Users\\me\\project',
      '--add-dir D:/work', '--verbose notes.md', '--tag=ab:c', '--foo=bar:baz', '--add-dir=docs']) taken(v)
  })
})

describe('a word PowerShell would expand is refused', () => {
  for (const v of ['@home', '@args', '--verbose @x', '@']) {
    it(`refuses ${JSON.stringify(v)}`, () => {
      refused(v)
      expect(claudeExtraArgsProblem(v)).toMatch(/PowerShell/)
    })
  }
})

// Review fix round (MINOR, a fault that was already there): zsh, a Mac's
// login shell and many hosts', reads a word that starts with = as the path
// of the program it names (its EQUALS option), or stops the line.
describe('a word zsh would expand is refused', () => {
  for (const v of ['=ls', '--verbose =claude', '=', '--add-dir /srv/a =x', '\\=ls']) {
    it(`refuses ${JSON.stringify(v)}`, () => {
      refused(v)
      expect(claudeExtraArgsProblem(v)).toMatch(/a word may not start with an = sign, as zsh .* reads =name as the path of the program name/)
    })
  }
  it('takes an = sign inside a word, after its option', () => {
    taken('--add-dir=docs')
    taken('--foo=bar=baz')
  })
})

// Review fix round (MINOR): a path value is read on the machine the session
// runs on, so a drive path there is a folder of the session's own on a Mac or
// Linux machine (read from its folder, which a cloned project can fill).
describe('a path value is held to the machine the launch runs on', () => {
  const drive = ['--mcp-config=C:\\Users\\me\\mcp.json', '--plugin-dir=D:/plugins/mine', '--plugin-dir-no-mcp=e:\\p']
  for (const v of drive) {
    it(`refuses ${JSON.stringify(v)} for a Mac or Linux machine, saying why`, () => {
      refused(v, { host: 'posix' })
      expect(claudeExtraArgsProblem(v, { host: 'posix' })).toMatch(/is a Windows drive path, and this session runs on a Mac or Linux machine, which would read it from the session's folder; give the full path of .* there, starting with \/$/)
    })
    it(`takes ${JSON.stringify(v)} for a Windows machine, and when the machine is not known`, () => {
      taken(v, { host: 'windows' })
      taken(v)
    })
  }
  it('takes a POSIX full path on either machine', () => {
    taken('--mcp-config=/home/me/mcp.json', { host: 'posix' })
    taken('--mcp-config=/home/me/mcp.json', { host: 'windows' })
  })
  it('refuses a network path on either machine, and when it is not known', () => {
    for (const host of ['posix', 'windows', undefined] as const) {
      for (const v of ['--mcp-config=\\\\srv\\s\\m.json', '--mcp-config=//srv/s/m.json', '--plugin-dir=\\/srv/p']) {
        expect(claudeExtraArgsProblem(v, { host }), `${v} ${host}`).toMatch(/is a network path/)
      }
    }
  })
  it('refuses a comma in a path on either machine', () => {
    for (const host of ['posix', 'windows'] as const) expect(claudeExtraArgsProblem('--plugin-dir=/a,b', { host })).toMatch(/holds a comma/)
  })
})

describe('a word that starts or ends with a comma is refused; a comma inside a word is the word\'s own', () => {
  const edge = [
    ',--resume', ',--permission-mode=bypassPermissions', ',-p', ',--settings=C:/x.json', ',mcp', ',', ',,', 'x,',
    '--verbose ,--resume', '--add-dir=docs,', 'continue, .', '\\,--resume', ',\\--resume', 'x,\\ --verbose', '--debug=api,hooks ,x',
  ]
  for (const v of edge) {
    it(`refuses ${JSON.stringify(v)}`, () => {
      refused(v)
      expect(claudeExtraArgsProblem(v)).toMatch(/": a word may not start or end with a comma; give a comma only inside a word, such as --allowedTools=Bash,Edit$/)
    })
  }
  it('takes a comma inside a word', () => {
    for (const v of ['--allowedTools=Bash,Edit', '--debug=api,hooks', '--tag a,b,c', '--add-dir=a,b', '--verbose 1,2']) taken(v)
  })
  it('names the word and states the rule, with a word it takes', () => {
    expect(claudeExtraArgsProblem('--verbose ,--resume')).toBe('",--resume": a word may not start or end with a comma; give a comma only inside a word, such as --allowedTools=Bash,Edit')
  })
})

describe('the character guard comes first', () => {
  it('refuses a shell or cmd.exe character, a trailing backslash, a value over the cap and a value that is not text', () => {
    for (const v of ['--add-dir a;b', '--add-dir $HOME', '--add-dir "x y"', '--add-dir a%b', '--add-dir a&b', '--add-dir a|b',
      '--add-dir C:\\x\\', `--add-dir ./${'x'.repeat(520)}`]) {
      expect(claudeExtraArgsProblem(v), JSON.stringify(v)).not.toBeNull()
    }
    expect(extraArgsRefineOk('--verbose \\')).toBe(false)
    for (const v of [7, null, ['--verbose'], {}]) expect(claudeExtraArgsProblem(v), JSON.stringify(v)).not.toBeNull()
  })
})

// A Claude Code channel (an MCP server that pushes
// messages into the session) is taken in the value place of --channels or
// --dangerously-load-development-channels, in Claude Code's own syntax: each
// entry server:<name> or plugin:<name>@<marketplace>, several space-separated,
// or one after an = sign. Nothing else gets looser.
describe('a channel option is taken with its channels', () => {
  const ok = [
    '--dangerously-load-development-channels server:agent-orchestration',
    '--channels plugin:telegram@claude-plugins-official',
    '--channels=plugin:telegram@claude-plugins-official',
    '--dangerously-load-development-channels=server:agent-orchestration',
    '--channels plugin:telegram@claude-plugins-official plugin:discord@claude-plugins-official',
    '--dangerously-load-development-channels server:webhook plugin:yourplugin@yourmarketplace server:Agent_2.v1',
    '--channels server:webhook',
    '--dangerously-load-development-channels plugin:fakechat@claude-plugins-official',
    // with the user's other words around it, the channel option first or last
    '--verbose --dangerously-load-development-channels server:agent-orchestration',
    '--dangerously-load-development-channels server:agent-orchestration --verbose --add-dir=docs',
    '--channels plugin:a@b -d',
    '--channels plugin:a@b --dangerously-load-development-channels server:c',
    // a name of 64 characters, and one that starts with an underscore or a digit
    `--channels server:${'a'.repeat(64)}`, `--channels plugin:${'b'.repeat(64)}@${'c'.repeat(64)}`, '--channels server:_x', '--channels server:9',
  ]
  for (const v of ok) it(`takes ${JSON.stringify(v)}`, () => taken(v))
})

describe('a channel is refused outside the value place, in another shape, or with another spelling of its option', () => {
  const NOT = /is not a channel; a channel is server:<name> or plugin:<name>@<marketplace>, each name up to 64 letters, digits, dots, underscores and hyphens, not starting with a dot or a hyphen$/
  const notChannel: Array<[string, string]> = [
    ['--dangerously-load-development-channels server:', 'server:'],
    ['--channels plugin:x@', 'plugin:x@'],
    ['--channels plugin:a@b@c', 'plugin:a@b@c'],
    ['--channels server:-x', 'server:-x'],
    ['--channels server:.x', 'server:.x'],
    ['--channels plugin:-a@b', 'plugin:-a@b'],
    ['--channels plugin:a@-b', 'plugin:a@-b'],
    ['--channels plugin:a', 'plugin:a'],
    ['--channels server:a@b', 'server:a@b'],
    ['--channels mcp:a', 'mcp:a'],
    ['--channels SERVER:a', 'SERVER:a'],
    ['--channels a', 'a'],
    [`--channels server:${'a'.repeat(65)}`, `server:${'a'.repeat(65)}`],
    [`--channels plugin:a@${'c'.repeat(65)}`, `plugin:a@${'c'.repeat(65)}`],
    // a character the launch line's charset holds but a channel name does not
    ['--channels server:a/b', 'server:a/b'], ['--channels server:a\\b', 'server:a\\b'], ['--channels server:a=b', 'server:a=b'],
    ['--channels server:a,b', 'server:a,b'], ['--channels server:a+b', 'server:a+b'], ['--channels server:a:b', 'server:a:b'],
    // a word after the channels is in the value place too, as Claude Code reads a list
    ['--channels plugin:a@b docs', 'docs'], ['--dangerously-load-development-channels server:a mcp', 'mcp'],
    ['--channels plugin:a@b ,x', ',x'],
    // the = form: one channel, in the same shape
    ['--channels=server:-x', 'server:-x'], ['--channels==server:a', '=server:a'], ['--channels=server:a@b', 'server:a@b'],
  ]
  for (const [v, value] of notChannel) {
    it(`refuses ${JSON.stringify(v)}: ${JSON.stringify(value)} is not a channel`, () => {
      refused(v)
      expect(claudeExtraArgsProblem(v)).toMatch(NOT)
      expect(claudeExtraArgsProblem(v)!.startsWith(`"${value}" after --`)).toBe(true)
    })
  }

  for (const v of ['--channels', '--dangerously-load-development-channels', '--channels --verbose', '--channels -d server:a',
    '--verbose --dangerously-load-development-channels']) {
    it(`refuses the option with no channel after it: ${JSON.stringify(v)}`, () => {
      refused(v)
      expect(claudeExtraArgsProblem(v)).toMatch(/" needs at least one channel after it; a channel is server:<name>/)
    })
  }
  for (const v of ['--channels=', '--dangerously-load-development-channels=']) {
    it(`refuses the = form with nothing after the = sign: ${JSON.stringify(v)}`, () => {
      refused(v)
      expect(claudeExtraArgsProblem(v)).toMatch(/" needs a channel after the = sign; a channel is server:<name>/)
    })
  }

  // A channel with no channel option before it is an address word, as before.
  for (const v of ['server:agent-orchestration', 'plugin:telegram@claude-plugins-official', '--verbose server:a',
    '--channels=plugin:a@b server:c', '--dangerously-load-development-channels=server:a server:b', '--channels plugin:a@b --verbose server:c']) {
    it(`refuses a channel outside the value place: ${JSON.stringify(v)}`, () => {
      refused(v)
      expect(claudeExtraArgsProblem(v)).toMatch(/starts with an address/)
    })
  }

  // Only the exact spelling: another case, a backslash a POSIX shell drops, a
  // shortened or extended --channels.
  for (const v of ['--CHANNELS plugin:a@b', '--Channels=plugin:a@b', '--chan\\nels plugin:a@b', '\\--channels plugin:a@b',
    '--channels\\=server:a', '--Dangerously-Load-Development-Channels server:a', '--dangerously-load-development-channel\\s server:a',
    '--cha plugin:a@b', '--chan', '--channel=server:a', '--channels-x plugin:a@b', '--channels-dev=server:a']) {
    it(`refuses another spelling of a channel option: ${JSON.stringify(v)}`, () => {
      refused(v)
      expect(claudeExtraArgsProblem(v)).toBe(`"${v.split(' ')[0]}": ${SPELLING}`)
    })
  }

  // Every other dangerously- option is refused, each for its own row's reason:
  // --dangerously-skip-permissions is the Permissions row's Bypass, and any other
  // (a later build's too) falls to the `dangerously` row. Only
  // --allow-dangerously-skip-permissions is taken, spelled exactly.
  for (const [v, word, name] of [
    ['--dangerously-skip-permissions', '--dangerously-skip-permissions', 'dangerously-skip-permissions'],
    ['--dangerously', '--dangerously', 'dangerously'], ['--dangerously-', '--dangerously-', 'dangerously'],
    ['--dangerously-anything-else', '--dangerously-anything-else', 'dangerously'], ['--dangerously-s', '--dangerously-s', 'dangerously'],
    ['--dangerously-load-development-channels server:a --dangerously-skip-permissions', '--dangerously-skip-permissions', 'dangerously-skip-permissions'],
    ['--channels plugin:a@b --dangerously-skip-permissions', '--dangerously-skip-permissions', 'dangerously-skip-permissions'],
  ]) {
    it(`still refuses ${JSON.stringify(v)}, for its row's reason`, () => {
      refused(v)
      expect(claudeExtraArgsProblem(v)).toBe(`"${word}" ${WHY(name)}`)
    })
  }
  it('takes --allow-dangerously-skip-permissions beside a channel', () => {
    taken('--channels plugin:a@b --allow-dangerously-skip-permissions')
  })

  // The development option shortened or extended is not taken and is not a
  // permission option: it is told the spelling, not the permission reason.
  for (const v of ['--dangerously-load-development-channel server:x', '--dangerously-load-development-channels-x server:a',
    '--dangerously-load-development-channels-x=server:a', '--dangerously-load-development-channelsx', '--dangerously-load-development',
    '--dangerously-load', '--dangerously-l', '--Dangerously-Load-Development-Channel=server:a']) {
    it(`refuses ${JSON.stringify(v)} as a mis-spelt channel option, not as a permission option`, () => {
      refused(v)
      expect(claudeExtraArgsProblem(v)).toBe(`"${v.split(' ')[0]}": ${SPELLING}`)
    })
  }

  // Shell characters never reach the word rule: the launch line's charset refuses them first.
  for (const c of [';', '&', '|', '$', '`', '(', ')', '<', '>', "'", '"']) {
    const v = `--dangerously-load-development-channels server:a${c}b`
    it(`refuses a channel holding ${JSON.stringify(c)}`, () => {
      refused(v)
      expect(claudeExtraArgsProblem(v)).toBe('they hold a character other than letters, digits, spaces and _ - = . / \\ : @ , +')
    })
  }

  // A value that smuggles another option after a channel: the option is checked as its own word.
  const smuggled: Array<[string, string]> = [
    ['--dangerously-load-development-channels server:a --resume x', `"--resume" ${WHY('resume')}`],
    ['--channels plugin:a@b --permission-mode=bypassPermissions', `"--permission-mode=bypassPermissions" ${WHY('permission-mode')}`],
    ['--channels=plugin:a@b --settings=x.json', `"--settings=x.json" ${WHY('settings')}`],
    ['--channels plugin:a@b -r', `"-r" is short for --resume, which ${WHY('resume')}`],
    ['--channels plugin:a@b --model=x', `"--model=x" ${WHY('model')}`],
    ['--channels plugin:a@b server:c --worktree', `"--worktree" ${WHY('worktree')}`],
    // a backslash before the hyphen: the option's own reason, as it is refused on its own
    ['--channels plugin:a@b \\--resume x', `"\\--resume" ${WHY('resume')}`],
    ['--channels plugin:a@b \\-r', `"\\-r" is short for --resume, which ${WHY('resume')}`],
    ['--dangerously-load-development-channels server:a \\--dangerously-skip-permissions', `"\\--dangerously-skip-permissions" ${WHY('dangerously-skip-permissions')}`],
    ['--channels plugin:a@b \\--channels server:c', `"\\--channels": ${SPELLING}`],
  ]
  for (const [v, why] of smuggled) {
    it(`refuses an option smuggled after a channel: ${JSON.stringify(v)}, for its own reason`, () => {
      refused(v)
      expect(claudeExtraArgsProblem(v)).toBe(why)
    })
  }

  // A backslash before the hyphen of the word that would end a list: a POSIX
  // shell drops it and the list ends; PowerShell keeps it and Claude Code would
  // read the word as one more channel. Refused, whichever shell the line goes to.
  for (const [v, word, option] of [
    ['--channels plugin:a@b \\-d', '\\-d', '--channels'], ['--channels \\-d', '\\-d', '--channels'],
    ['--dangerously-load-development-channels server:a \\--verbose', '\\--verbose', '--dangerously-load-development-channels'],
    ['--channels plugin:a@b plugin:c@d \\-d --add-dir=docs', '\\-d', '--channels'],
    ['--channels plugin:a@b \\-\\-verbose', '\\-\\-verbose', '--channels'],
  ]) {
    it(`refuses a backslash before a hyphen in a channel list: ${JSON.stringify(v)}`, () => {
      refused(v)
      expect(claudeExtraArgsProblem(v)).toBe(BACKSLASH(word, option))
    })
  }
  it('takes the same option written without the backslash', () => {
    taken('--channels plugin:a@b -d')
    taken('--channels plugin:a@b --verbose')
  })
})
