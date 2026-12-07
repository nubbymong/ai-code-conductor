// A Claude Code session's extra CLI arguments: the rule the session dialog,
// the pty:spawn schema and the restore sanitizer share (src/shared/extra-args.ts).
// Options the app sets, and options that change the conversation, where or how
// it runs, its permission mode or the settings it reads, are refused in any
// spelling, shown in the CLI's help or not; so is a word Claude would read as a
// command, or as a server to run the session on. Option names follow the option
// table of the Claude Code builds in use (2.1.290 to 2.1.293) and the argument
// checks of 2.1.291 to 2.1.293. Pure; nothing is launched.
import { describe, it, expect } from 'vitest'
import { claudeExtraArgsProblem, codexExtraArgsProblem, extraArgsRefineOk } from '../../../src/shared/extra-args'

const refused = (v: string): void => {
  expect(claudeExtraArgsProblem(v), JSON.stringify(v)).not.toBeNull()
  expect(extraArgsRefineOk(v), JSON.stringify(v)).toBe(false)
}
const taken = (v: string): void => {
  expect(claudeExtraArgsProblem(v), JSON.stringify(v)).toBeNull()
  expect(extraArgsRefineOk(v), JSON.stringify(v)).toBe(true)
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
    '--tag a,b,c', '--foo=bar', 'C:\\Users\\me\\thing.json',
    // options near a refused family that change none of those things
    '--plan-mode-instructions=notes', '--replay-user-messages', '--debug-to-stderr', '--prompt-suggestions=false',
    '--advisor=opus', '--ref=main', '--disable-slash-commands', '--system-prompt-snapshot=off', '--version',
  ]
  for (const v of ok) it(`takes ${JSON.stringify(v)}`, () => taken(v))
})

// #544 part 1, item C: every refusal says its own reason, the family's: what
// the option does and, where the app has its own control for the same thing,
// that control by its name on screen. Pinned word for word.
const WHY = {
  model: 'sets the model; the app sets it from Starting model',
  effort: 'sets the effort; the app sets it from Starting effort',
  permission: 'changes the permission mode, or what Claude Code may do without asking; the app sets it from Permission mode',
  files: 'sets the settings, MCP servers, agents or plugins Claude Code loads, in place of or beside the ones the app gives every session, which carry its hooks, status line and tools',
  conversation: 'picks the conversation the session runs, or changes it; the app does that with the resume list a session opens with, and with Restart',
  agent: "runs the session as an agent, or as a teammate in a team, with that agent's own tools and permission mode",
  input: "puts text into the session's input, or lets another program send messages into the conversation",
  where: "changes where the session runs: another folder, the background, another terminal or another machine; the app runs it in the config's Working directory (Remote directory over SSH), connected as Local, SSH or SSH Persistent",
  settingsRead: "changes which settings Claude Code reads, or turns them off, and the app's hooks, status line and tools with them",
  driven: 'makes the session answer once and exit, run its setup and exit, or take its input from a program instead of this terminal',
  helper: "starts one of Claude Code's helpers or commands in place of a conversation",
} as const

// What a channel option written in another spelling is told (the two it takes).
const SPELLING = 'give a channel option exactly as --channels or --dangerously-load-development-channels'
// A word with a backslash before its hyphen, in a channel list, that is refused on no other ground.
const BACKSLASH = (word: string, option: string): string =>
  `"${word}" after ${option}: a backslash before a hyphen ends this list in some shells and not in others; write the next option without the backslash`

describe('every option that changes the conversation, where or how it runs, its permission mode or the settings it reads is refused, shown in the help or not, with its own reason', () => {
  const families: Record<keyof typeof WHY, string[]> = {
    model: ['--model=x', '--model x.y', '--model-x', '--Model=x', '--model\\=x'],
    effort: ['--effort=high'],
    permission: [
      '--permission-mode=plan', '--permission-prompt-tool=x', '--permission-prompts=none', '--dangerously-skip-permissions',
      '--Dangerously-Skip-Permissions', '--dangerously-anything-else', '--allow-dangerously-skip-permissions',
      '--inherit-permission-mode=bypassPermissions', '--enable-auto-mode', '--plan-mode-required',
    ],
    files: [
      '--settings=x.json', '--settings-x', '--se\\tting\\s=x', '--setting-sources=user', '--mcp-config=x.json', '--strict-mcp-config',
      '--agents=x.json', '--plugin-dir=x', '--plugin-dir-no-mcp=x', '--plugin-url=https://example.test/p.zip',
    ],
    conversation: [
      '--resume', '--resume=x', '--RESUME', '--res\\ume', '\\--resume', '--resume-session-at=x', '--resume-drops-turn=x', '--continue',
      '--session-id=11111111-1111-1111-1111-111111111111', '--fork-session', '--from-pr=12', '--teleport', '--rewind-files=x',
      '--reply-on-resume',
    ],
    agent: [
      '--agent', '--agent=reviewer', '--agent-id=x', '--agent-name=x', '--agent-type=x', '--agent-color=red', '--team-name=x',
      '--teammate-mode=tmux', '--parent-session-id=x',
    ],
    input: ['--watch-artifact=x', '--watch-artifact-no-autoreact=x', '--messaging-socket-path=x', '--prefill=x', '--prefill-b64=eA'],
    where: [
      '--worktree', '--worktree=x', '--tmux', '--tmux=classic', '--cloud', '--cloud=x', '--remote', '--remote=x', '--environment=x',
      '--pool=x', '--attach-serve=x', '--background', '--bg', '--routine=x', '--desktop', '--deep-link-origin', '--deep-link-cwd-b64=eA',
      '--Deep-Link-Cwd-B64=eA', '--deep-link-cwd\\-b64=eA', '--deep-link-repo=o/r', '--deep-link-last-fetch=1', '--handle-uri=x',
    ],
    settingsRead: ['--managed-settings=x', '--project-config-root=x', '--client-data-url=https://example.test/c', '--bare', '--safe-mode', '--restricted'],
    driven: [
      '--print', '--print-x', '--output-format=json', '--input-format=stream-json', '--sdk-url=wss://example.test', '--await-claim',
      '--await-initialize', '--session-mirror', '--init', '--init-only', '--maintenance',
    ],
    helper: [
      '--preload', '--bg-spare', '--bg-pty-host', '--daemon-worker', '--eval-mock-server', '--claude-in-chrome-mcp', '--chrome-native-host',
      '--gh-standin', '--update', '--upgrade',
    ],
  }
  for (const [family, words] of Object.entries(families) as Array<[keyof typeof WHY, string[]]>) {
    for (const v of words) {
      it(`refuses ${JSON.stringify(v)} (${family}), naming it and saying why`, () => {
        refused(v)
        expect(claudeExtraArgsProblem(v)).toBe(`"${v.split(' ')[0]}" ${WHY[family]}`)
      })
    }
  }
  it('refuses them anywhere in the list, naming the word refused', () => {
    expect(claudeExtraArgsProblem('--verbose --deep-link-origin')).toBe(`"--deep-link-origin" ${WHY.where}`)
    expect(claudeExtraArgsProblem('--add-dir=docs --safe-mode')).toBe(`"--safe-mode" ${WHY.settingsRead}`)
    expect(claudeExtraArgsProblem('--verbose --prefill-b64=eA')).toBe(`"--prefill-b64=eA" ${WHY.input}`)
    expect(claudeExtraArgsProblem('--verbose --resume=x')).toBe(`"--resume=x" ${WHY.conversation}`)
  })
  it('a leading part of a refused option says which family it starts', () => {
    expect(claudeExtraArgsProblem('--resum')).toBe(`"--resum" is the start of an option that ${WHY.conversation}`)
    expect(claudeExtraArgsProblem('--perm')).toBe(`"--perm" is the start of an option that ${WHY.permission}`)
    expect(claudeExtraArgsProblem('--sett')).toBe(`"--sett" is the start of an option that ${WHY.files}`)
    expect(claudeExtraArgsProblem('--mod')).toBe(`"--mod" is the start of an option that ${WHY.model}`)
    expect(claudeExtraArgsProblem('--dangerously')).toBe(`"--dangerously" ${WHY.permission}`)
    expect(claudeExtraArgsProblem('--upg')).toBe(`"--upg" is the start of an option that ${WHY.helper}`)
  })
  it('no refusal says the old catch-all reason', () => {
    for (const words of Object.values(families)) {
      for (const v of words) expect(claudeExtraArgsProblem(v)).not.toMatch(/is set by the app, or changes the conversation/)
    }
  })
})

describe('a Codex session refuses its CLI\'s helper modes the same way', () => {
  for (const v of ['--codex-run-as-apply-patch', '--codex-run-as-x', '--CODEX-RUN-AS-APPLY-PATCH', '--search --codex-run-as-apply-patch']) {
    it(`refuses ${JSON.stringify(v)}`, () => {
      expect(codexExtraArgsProblem(v)).toMatch(/is set by the app/)
    })
  }
  it('still takes its other options', () => {
    expect(codexExtraArgsProblem('--search --add-dir=docs')).toBeNull()
  })
})

describe('an option the app sets is refused in any spelling', () => {
  const managed = [
    // set by the app
    '--model=x', '--model x.y', '--effort=high', '--permission-mode=plan', '--settings=x.json', '--setting-sources=user',
    '--mcp-config=x.json', '--strict-mcp-config', '--agents=x.json', '--plugin-dir=x', '--plugin-dir-no-mcp=x',
    '--plugin-url=https://example.test/p.zip',
    // the conversation a launch runs, and where it runs
    '--resume', '--resume=x', '--resume-session-at=x', '--resume-drops-turn=x', '--continue',
    '--session-id=11111111-1111-1111-1111-111111111111', '--fork-session', '--from-pr=12', '--teleport', '--rewind-files=x',
    '--worktree', '--worktree=x', '--cloud', '--cloud=x', '--remote', '--remote=x', '--environment=x', '--pool=x',
    '--attach-serve=x', '--background', '--bg', '--desktop',
    // permissions
    '--dangerously-skip-permissions', '--allow-dangerously-skip-permissions', '--dangerously-load-development-channels=x',
    '--dangerously-anything-else', '--permission-prompt-tool=x', '--permission-prompts=none',
    '--inherit-permission-mode=bypassPermissions', '--enable-auto-mode',
    // where settings are read from
    '--managed-settings=x', '--project-config-root=x',
    // a session that answers once and exits
    '--print', '--output-format=json', '--input-format=stream-json', '--sdk-url=wss://example.test',
    // shortened, extended with a hyphen, another case, backslashes
    '--resum', '--res', '--r', '--perm', '--sett', '--mod', '--p', '--agent', '--model-x', '--settings-x', '--print-x',
    '--RESUME', '--Model=x', '--Dangerously-Skip-Permissions', '--res\\ume', '\\--resume', '--se\\tting\\s=x', '--model\\=x',
    // malformed names, and names a shell or the CLI might cut short
    '--', '---resume', '--=x', '--resume.x', '--resume:x', '--resume,x', '--resume+x', '--resume@x', '--resume/x',
    // anywhere in the list, not only first
    '--verbose --resume', '--add-dir=/srv --print', '--ide --session-id=x',
  ]
  for (const v of managed) it(`refuses ${JSON.stringify(v)}`, () => refused(v))

  it('names the option, and says why', () => {
    expect(claudeExtraArgsProblem('--verbose --resume=x')).toBe(`"--resume=x" ${WHY.conversation}`)
    expect(claudeExtraArgsProblem('--ide --session-id=x')).toBe(`"--session-id=x" ${WHY.conversation}`)
    expect(claudeExtraArgsProblem('--add-dir=/srv --print')).toBe(`"--print" ${WHY.driven}`)
  })
})

describe('a managed option\'s one-letter form is refused, and a short option stands alone', () => {
  const shorts = ['-c', '-r', '-p', '-w', '-C', '-R', '-P', '-W', '-\\r', '--verbose -r',
    // clusters and attached values: one letter alone, or the long form
    '-rx', '-r=x', '-cp', '-pc', '-dr', '-r.x', '-d.r', '-', '-1', '-ab']
  for (const v of shorts) it(`refuses ${JSON.stringify(v)}`, () => refused(v))

  it('says how to give a short option', () => {
    expect(claudeExtraArgsProblem('-dr')).toMatch(/short option on its own/)
  })
  it('a one-letter form says the long option it is short for, and its reason', () => {
    expect(claudeExtraArgsProblem('-r')).toBe(`"-r" is short for --resume, which ${WHY.conversation}`)
    expect(claudeExtraArgsProblem('-C')).toBe(`"-C" is short for --continue, which ${WHY.conversation}`)
    expect(claudeExtraArgsProblem('-p')).toBe(`"-p" is short for --print, which ${WHY.driven}`)
    expect(claudeExtraArgsProblem('--verbose -w')).toBe(`"-w" is short for --worktree, which ${WHY.where}`)
    expect(claudeExtraArgsProblem('-\\r')).toBe(`"-\\r" is short for --resume, which ${WHY.conversation}`)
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
    for (const v of ['C:\\Users\\me\\thing.json', 'C:/Users/me/thing.json', 'c:', 'D:docs', 'c\\:docs', '--add-dir C:\\Users\\me\\project',
      '--add-dir D:/work', 'notes.md', '--tag=ab:c', '--foo=bar:baz', '--add-dir=docs']) taken(v)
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
    for (const v of ['--allowedTools=Bash,Edit', '--debug=api,hooks', '--tag a,b,c', '--add-dir=a,b', '1,2']) taken(v)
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

// aicc_planning #544: a Claude Code channel (an MCP server that pushes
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

  // Every other dangerously- option is refused as before, with the permission
  // reason: it is the permission options' stem.
  for (const [v, word] of [
    ['--dangerously-skip-permissions', '--dangerously-skip-permissions'], ['--dangerously', '--dangerously'], ['--dangerously-', '--dangerously-'],
    ['--dangerously-anything-else', '--dangerously-anything-else'], ['--dangerously-s', '--dangerously-s'],
    ['--allow-dangerously-skip-permissions', '--allow-dangerously-skip-permissions'],
    ['--dangerously-load-development-channels server:a --dangerously-skip-permissions', '--dangerously-skip-permissions'],
    ['--channels plugin:a@b --dangerously-skip-permissions', '--dangerously-skip-permissions'],
  ]) {
    it(`still refuses ${JSON.stringify(v)}, with the permission reason`, () => {
      refused(v)
      expect(claudeExtraArgsProblem(v)).toBe(`"${word}" ${WHY.permission}`)
    })
  }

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
    ['--dangerously-load-development-channels server:a --resume x', `"--resume" ${WHY.conversation}`],
    ['--channels plugin:a@b --permission-mode=bypassPermissions', `"--permission-mode=bypassPermissions" ${WHY.permission}`],
    ['--channels=plugin:a@b --settings=x.json', `"--settings=x.json" ${WHY.files}`],
    ['--channels plugin:a@b -r', `"-r" is short for --resume, which ${WHY.conversation}`],
    ['--channels plugin:a@b --model=x', `"--model=x" ${WHY.model}`],
    ['--channels plugin:a@b server:c --worktree', `"--worktree" ${WHY.where}`],
    // a backslash before the hyphen: the option's own reason, as it is refused on its own
    ['--channels plugin:a@b \\--resume x', `"\\--resume" ${WHY.conversation}`],
    ['--channels plugin:a@b \\-r', `"\\-r" is short for --resume, which ${WHY.conversation}`],
    ['--dangerously-load-development-channels server:a \\--dangerously-skip-permissions', `"\\--dangerously-skip-permissions" ${WHY.permission}`],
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
