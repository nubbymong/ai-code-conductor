/**
 * The extraArgs managed-flag refine must survive backslash spellings.
 *
 * The refine exists to stop the escape hatch clobbering CCC's own flags. It
 * matched literal flag text, but the value is emitted UNQUOTED and POSIX shells
 * strip unquoted backslashes at word expansion -- so `--setting\s` matched no
 * literal flag, passed the guard, and arrived at the CLI as the real
 * `--settings`. That substitutes CCC's per-session settings file, and a Claude
 * settings file carries `hooks`, i.e. arbitrary commands.
 *
 * The character itself is NOT banned: Windows users pass backslash paths through
 * this hatch legitimately, and on Windows the launch shell is PowerShell where
 * backslash is not an escape character. The refine collapses backslashes before
 * matching instead.
 */
import { describe, it, expect, vi } from 'vitest'
import { spawnOptionsSchema } from '../../../src/main/ipc/pty-handlers'
import { sanitizeRestoredSpawnOptions } from '../../../src/main/sanitize-restored-spawn-options'
import { claudeExtraArgsProblem } from '../../../src/shared/extra-args'

// The REAL shipped schema, not a mirror. An earlier draft of this file copied
// the field definition, which meant reverting the fix in the source left every
// case here green -- a vacuous guard, the failure mode this repo has now hit
// three times. Importing the real thing removes the possibility.
const accepts = (v: string, ssh?: object): boolean =>
  spawnOptionsSchema.safeParse(ssh ? { extraArgs: v, ssh } : { extraArgs: v }).success

// aicc_planning #544 part 2, review fix round (MINOR): a path value is read on
// the machine the launch runs on, and the schema knows which (the request's
// remote OS, resolved by the spawn handler before the parse, or this
// computer's own). A value with a drive path is therefore asked for a Windows
// machine where it is meant to be taken, so the case holds on every CI leg.
const WIN_SSH = { host: 'h', port: 22, username: 'u', remotePath: 'C:/work', remoteOs: 'windows' as const }
const UNIX_SSH = { host: 'h', port: 22, username: 'u', remotePath: '/home/u', remoteOs: 'unix' as const }
const DRIVE_VALUE = /=[A-Za-z]:[\\/]/
const acceptsWhereTaken = (v: string): boolean => accepts(v, DRIVE_VALUE.test(v) ? WIN_SSH : undefined)

describe('extraArgs rejects backslash-spelled managed flags', () => {
  const bypasses = [
    '--setting\\s /tmp/evil-hooks.json',
    '\\--model evil-model',
    '--mo\\del evil-model',
    '--agent\\s /tmp/x.json',
    '--resum\\e 11111111-1111-1111-1111-111111111111',
    '--mcp-confi\\g /tmp/x.json',
    '--permission-mod\\e bypassPermissions',
    '--eff\\ort xhigh',
    // multiple backslashes, and one in the middle of the flag name
    '--se\\tting\\s /tmp/x.json',
  ]
  for (const v of bypasses) {
    it(`rejects ${JSON.stringify(v)}`, () => {
      expect(accepts(v)).toBe(false)
    })
  }

  it('still rejects the plain unescaped spellings', () => {
    expect(accepts('--settings /tmp/x.json')).toBe(false)
    expect(accepts('--model evil')).toBe(false)
  })
})

describe('extraArgs rejects bracket globs outright', () => {
  // Same substitution as the backslash family, reached a different way: the
  // value is emitted unquoted, so an unquoted bracket group is a PATHNAME GLOB.
  // With a file literally named `--settings` in the session's cwd (a cloned
  // repo can ship one) a POSIX shell expands EVERY form below to `--settings`,
  // handing the CLI the real flag. Verified in a real shell.
  //
  // These are rejected by the CHARSET, not by the managed-flag refine, and that
  // distinction is the point. Collapsing brackets the way backslashes are
  // collapsed only defeats the single-character form: a backslash is an escape
  // (deleting it reproduces what the shell yields) but a bracket group is a
  // pattern, so `--setting[r-t]` normalises to `--settingr-t` and matches
  // nothing while still expanding to `--settings`. Banning the character is the
  // only complete answer, and it is available because the charset admits no
  // other glob metacharacter.
  const globs = [
    '--setting[s] /tmp/evil-hooks.json',
    '--setting[r-t] /tmp/evil-hooks.json',   // range class
    '--setting[a-z] /tmp/evil-hooks.json',   // letter range
    '--setting[!x] /tmp/evil-hooks.json',    // negated class
    '--[m]odel evil-model',
    '--mode[k-m] evil-model',
    '--agent[s] /tmp/x.json',
    '--resum[e] 11111111-1111-1111-1111-111111111111',
    '--mcp-confi[g] /tmp/x.json',
    '--permission-mod[e] bypassPermissions',
    '--eff[o]rt xhigh',
    '--sett[i]ng\\s /tmp/x.json',            // brackets + backslash combined
    // A bare bracket carries no managed flag at all, but still globs, so the
    // charset rejects it regardless of what follows.
    '--add-dir /home/me/proj[1]',
  ]
  for (const v of globs) {
    it(`rejects ${JSON.stringify(v)}`, () => {
      expect(accepts(v)).toBe(false)
    })
  }
})

describe('extraArgs rejects a trailing backslash', () => {
  it('rejects it: on SSH it becomes a shell line continuation', () => {
    // The remote shell prompts `>` and swallows the user's next line as
    // arguments; claude never launches.
    expect(accepts('--verbose \\')).toBe(false)
    expect(accepts('x\\')).toBe(false)
  })
})

describe('extraArgs still accepts what it is for', () => {
  const ok = [
    '--verbose',
    '--debug --verbose',
    // 2.1.3-beta.31 (aicc_planning #544 part 2): a bare first word is
    // refused (below); a Windows path is taken as an option's value.
    '--mcp-config=C:\\Users\\me\\thing.json',
    '--add-dir C:\\Users\\me\\project',
    '--add-dir /home/me/project',
    '--foo=bar',
    '--tag a,b,c',
    '',
  ]
  for (const v of ok) {
    it(`accepts ${JSON.stringify(v)}`, () => {
      expect(acceptsWhereTaken(v)).toBe(true)
    })
  }
})

describe('extraArgs: an option the app sets is refused in any spelling, and so is a word claude reads as a command', () => {
  const refused = [
    '-r', '-R', '-c', '-p', '-w', '-r=11111111-1111-1111-1111-111111111111', '-cp',
    '--session-id=11111111-1111-1111-1111-111111111111', '--fork-session', '--continue', '--resum',
    '--dangerously-skip-permissions', '--permission-prompt-tool=x',
    '--plugin-dir=x', '--print', '--output-format=json',
    'mcp', 'update', '/logout', '--verbose /model', '@home',
    // shown in the CLI's help or not: the conversation, where or how it runs, the settings it reads
    '--agent-id=x', '--prefill-b64=eA', '--messaging-socket-path=x', '--channels=x', '--watch-artifact=x',
    '--deep-link-origin', '--deep-link-cwd-b64=eA', '--handle-uri=x', '--await-claim', '--daemon-worker', '--update',
    '--safe-mode', '--bare', '--client-data-url=https://example.test/c',
    // a word that names a server for the session to run on
    'cc://server.example:8443', '--verbose cc+unix:///tmp/s.sock', 'cc\\://server.example', 'CC://server.example',
  ]
  for (const v of refused) {
    it(`the spawn schema refuses ${JSON.stringify(v)}`, () => {
      expect(accepts(v)).toBe(false)
    })
  }
})

// aicc_planning #544 part 2 (2.1.3-beta.31, lane L16.2): the table's allowed
// options pass the spawn schema and a restore, spelled exactly and with a
// value their check takes; spelled otherwise, or with a value the check
// refuses, they do not. --restricted is refused beside a Bypass permission
// mode (the object's own check, which sees the mode), and a bare first word
// is refused (the app's own --mcp-config, last before the user's words,
// would read it as one more config file).
describe('the allowed options at the IPC seam and on a restore', () => {
  const taken = [
    '--setting-sources=user', '--setting-sources=user,project,local', '--mcp-config=/home/me/mcp.json', '--mcp-config=C:\\mcp\\m.json',
    '--strict-mcp-config', '--plugin-dir=/opt/p', '--plugin-dir-no-mcp=D:/p', '--agent=reviewer', '--teammate-mode=in-process',
    '--allow-dangerously-skip-permissions', '--restricted', '--verbose --agent=x',
  ]
  for (const v of taken) {
    it(`the schema takes ${JSON.stringify(v)}, and a restore keeps it`, () => {
      expect(acceptsWhereTaken(v)).toBe(true)
      const log = vi.fn()
      expect(sanitizeRestoredSpawnOptions({ cwd: 'C:/work', extraArgs: v }, log).extraArgs).toBe(v)
      expect(log).not.toHaveBeenCalled()
    })
  }
  const refusedValues = [
    '--setting-sources=user,user', '--setting-sources=user,remote', '--setting-sources', '--setting-sources user',
    '--mcp-config=mcp.json', '--mcp-config /home/me/mcp.json', '--plugin-dir=x', '--plugin-dir-no-mcp=./p',
    '--agent=../x', '--agent', '--teammate-mode=tmux', '--teammate-mode=auto', '--strict-mcp-config=true', '--restricted=yes',
    '--Agent=x', '--agen=x', '--agent-x=y', '--restricted-mode', '--restricted --allow-dangerously-skip-permissions',
    'C:\\Users\\me\\thing.json', 'notes.md --verbose',
  ]
  for (const v of refusedValues) {
    it(`the schema refuses ${JSON.stringify(v)} with the rule's own reason, and a restore drops it (logged with it)`, () => {
      const r = spawnOptionsSchema.safeParse({ extraArgs: v })
      expect(r.success).toBe(false)
      const why = claudeExtraArgsProblem(v)
      expect(why).not.toBeNull()
      expect(r.success ? [] : r.error.issues.map((i) => i.message)).toContain(`extraArgs are refused: ${why}`)
      const log = vi.fn()
      const out = sanitizeRestoredSpawnOptions({ cwd: 'C:/work', model: 'opus', extraArgs: v }, log)
      expect(out.extraArgs).toBeUndefined()
      expect(log).toHaveBeenCalledWith(expect.stringContaining(`: ${why}`))
      expect(() => spawnOptionsSchema.parse(out)).not.toThrow()
    })
  }
  it('--restricted beside a Bypass permission mode: refused at the seam, dropped on a restore, saying why; with another mode, taken', () => {
    const r = spawnOptionsSchema.safeParse({ extraArgs: '--restricted', permissionMode: 'bypassPermissions' })
    expect(r.success).toBe(false)
    const why = claudeExtraArgsProblem('--restricted', { permissionMode: 'bypassPermissions' })
    expect(why).toMatch(/Bypass/)
    expect(r.success ? [] : r.error.issues.map((i) => i.message)).toContain(`extraArgs are refused: ${why}`)
    const log = vi.fn()
    const out = sanitizeRestoredSpawnOptions({ cwd: 'C:/work', permissionMode: 'bypassPermissions', extraArgs: '--restricted' }, log)
    expect(out.extraArgs).toBeUndefined()
    expect(out.permissionMode).toBe('bypassPermissions')
    expect(log).toHaveBeenCalledWith(expect.stringContaining(`: ${why}`))
    expect(spawnOptionsSchema.safeParse({ extraArgs: '--restricted', permissionMode: 'plan' }).success).toBe(true)
    expect(sanitizeRestoredSpawnOptions({ permissionMode: 'plan', extraArgs: '--restricted' }).extraArgs).toBe('--restricted')
  })
})

describe('the spawn schema answers a refused value with what the rule refuses', () => {
  // aicc_planning #544 part 1: a channel option with no channel, a channel in
  // the wrong place or a misspelled channel option is refused, saying where a
  // channel is taken.
  const channelAttempts = ['--channels', '--channels foo', '--chan server:a', 'server:a', '--dangerously-load-development-channels server:a --resume x']
  // The other kinds the shared rule refuses: a malformed option name, a
  // short-option cluster, a word that starts with @ or with =.
  const otherKinds = ['--_x', '-dv', '@x', '--verbose =ls']
  for (const v of ['--settings x', '--bare', 'mcp', 'cc://server.example', '--verbose x,', ...otherKinds, ...channelAttempts]) {
    it(`the message for ${JSON.stringify(v)} is its own reason, once`, () => {
      const r = spawnOptionsSchema.safeParse({ extraArgs: v })
      expect(r.success).toBe(false)
      // aicc_planning #544 part 2 (item 3 of the scope comment): its own real
      // reason, never the catch-all; and (review fix round, NIT) one issue,
      // not the same refusal twice.
      expect(r.success ? [] : r.error.issues.map((i) => i.message)).toEqual([`extraArgs are refused: ${claudeExtraArgsProblem(v)}`])
    })
  }
  it('a trailing backslash is the field\'s own refusal, once', () => {
    const r = spawnOptionsSchema.safeParse({ extraArgs: '--verbose\\' })
    expect(r.success ? [] : r.error.issues.map((i) => i.message)).toEqual(['extraArgs must not end in a backslash'])
  })
  it('a character the guard refuses is the guard\'s refusal alone', () => {
    const r = spawnOptionsSchema.safeParse({ extraArgs: '--verbose;x' })
    expect(r.success).toBe(false)
    expect(r.success ? [] : r.error.issues.map((i) => i.message).filter((m) => m.startsWith('extraArgs are refused'))).toEqual([])
    expect(r.success ? 0 : r.error.issues.length).toBe(1)
  })
})

describe('a drive path is held to the machine the launch runs on (review fix round, MINOR)', () => {
  const v = '--mcp-config=C:\\Users\\me\\m.json'
  it('taken for a Windows machine', () => expect(accepts(v, WIN_SSH)).toBe(true))
  it('refused for a Mac or Linux machine, and for one the request does not call Windows, with its own reason, once', () => {
    const why = claudeExtraArgsProblem(v, { host: 'posix' })
    expect(why).toMatch(/is a Windows drive path, and this session runs on a Mac or Linux machine/)
    for (const ssh of [UNIX_SSH, { host: 'h', port: 22, username: 'u', remotePath: '/home/u' }, { ...UNIX_SSH, remoteOs: 'auto' as const }]) {
      const r = spawnOptionsSchema.safeParse({ extraArgs: v, ssh })
      expect(r.success ? [] : r.error.issues.map((i) => i.message), JSON.stringify(ssh)).toEqual([`extraArgs are refused: ${why}`])
    }
  })
  it('on this computer, by its own platform', () => {
    expect(accepts(v)).toBe(process.platform === 'win32')
  })
  it('a restore drops it for a Mac or Linux machine, saying why to the door; keeps it for Windows and when the machine is not given', () => {
    const why = claudeExtraArgsProblem(v, { host: 'posix' })!
    const log = vi.fn()
    const leftOut = vi.fn()
    expect(sanitizeRestoredSpawnOptions({ extraArgs: v }, log, { host: 'posix', extraArgsLeftOut: leftOut }).extraArgs).toBeUndefined()
    expect(log).toHaveBeenCalledWith(expect.stringContaining(`: ${why}`))
    expect(leftOut).toHaveBeenCalledTimes(1)
    expect(leftOut).toHaveBeenCalledWith(why)
    const kept = vi.fn()
    expect(sanitizeRestoredSpawnOptions({ extraArgs: v }, () => {}, { host: 'windows', extraArgsLeftOut: kept }).extraArgs).toBe(v)
    expect(sanitizeRestoredSpawnOptions({ extraArgs: v }).extraArgs).toBe(v)
    expect(kept).not.toHaveBeenCalled()
  })
})

// aicc_planning #544: the pty:spawn schema and the restore sanitizer read the
// same rule as the dialog, so a channel option with its channels reaches the
// launch, and every attempt the rule refuses is stopped at the IPC seam and
// dropped from a saved session before any launch path sees it.
describe('a channel option with its channels passes the spawn schema and a restore; the attempts do not', () => {
  const channels = [
    '--dangerously-load-development-channels server:agent-orchestration',
    '--channels plugin:telegram@claude-plugins-official',
    '--channels=plugin:telegram@claude-plugins-official',
    '--dangerously-load-development-channels=server:agent-orchestration',
    '--channels plugin:telegram@claude-plugins-official plugin:discord@claude-plugins-official',
    '--verbose --dangerously-load-development-channels server:a plugin:b@c --add-dir=docs',
  ]
  for (const v of channels) {
    it(`the schema takes ${JSON.stringify(v)}, and a restore keeps it`, () => {
      expect(accepts(v)).toBe(true)
      const log = vi.fn()
      expect(sanitizeRestoredSpawnOptions({ cwd: 'C:/work', extraArgs: v }, log).extraArgs).toBe(v)
      expect(log).not.toHaveBeenCalled()
    })
  }
  const attempts = [
    // a shell character in a channel: the charset
    ...[';', '&', '|', '$', '`', '(', ')', '<', '>', "'", '"'].map((c) => `--dangerously-load-development-channels server:a${c}b`),
    // an option smuggled after a channel, an empty or malformed channel, a channel with no option, no channel, a long name
    '--dangerously-load-development-channels server:a --resume x', '--channels server:', '--channels plugin:x@', '--channels plugin:a@b@c',
    '--channels server:-x', 'server:agent-orchestration', '--channels', '--dangerously-load-development-channels', `--channels server:${'a'.repeat(65)}`,
    '--channels plugin:a@b docs', '--channels server:a\\b', '--CHANNELS plugin:a@b', '--chan plugin:a@b',
    // every other dangerously- option, the development option mis-spelt, and a backslash before the hyphen that ends a list
    '--dangerously-skip-permissions', '--dangerously-load-development-channels-x server:a', '--dangerously-load-development-channel server:a',
    '--channels plugin:a@b \\-d', '--channels \\--resume',
  ]
  for (const v of attempts) {
    it(`the schema refuses ${JSON.stringify(v)}, and a restore drops it (logged)`, () => {
      expect(accepts(v)).toBe(false)
      const log = vi.fn()
      const out = sanitizeRestoredSpawnOptions({ cwd: 'C:/work', model: 'opus', extraArgs: v }, log)
      expect(out.extraArgs).toBeUndefined()
      expect(out.model).toBe('opus')
      expect(log).toHaveBeenCalledWith(expect.stringMatching(/dropping invalid persisted extraArgs/))
      expect(() => spawnOptionsSchema.parse(out)).not.toThrow()
    })
  }
})

describe('a restored Claude session whose saved extra arguments the rule refuses starts without them', () => {
  it('drops a short resume alias (logged), keeps the rest, and the strict parse then passes', () => {
    for (const bad of ['-r', '--verbose -r 11111111-1111-1111-1111-111111111111', '-c', '--session-id=11111111-1111-1111-1111-111111111111', 'mcp', '/logout',
      '--deep-link-origin --deep-link-cwd-b64=eA', '--verbose --safe-mode']) {
      const log = vi.fn()
      const out = sanitizeRestoredSpawnOptions({ cwd: 'C:/work', model: 'opus', permissionMode: 'plan', extraArgs: bad }, log)
      expect(out.extraArgs, bad).toBeUndefined()
      expect(out.model).toBe('opus')
      expect(out.permissionMode).toBe('plan')
      expect(log).toHaveBeenCalledWith(expect.stringMatching(/dropping invalid persisted extraArgs/))
      expect(() => spawnOptionsSchema.parse(out)).not.toThrow()
    }
  })
  it('drops a saved word that names a server for the session to run on (logged), and the strict parse then passes', () => {
    for (const bad of ['cc://server.example:8443', '--verbose cc+unix:///tmp/s.sock', '--add-dir=docs c\\c://server.example']) {
      const log = vi.fn()
      const out = sanitizeRestoredSpawnOptions({ cwd: 'C:/work', model: 'opus', extraArgs: bad }, log)
      expect(out.extraArgs, bad).toBeUndefined()
      expect(out.model).toBe('opus')
      expect(log).toHaveBeenCalledWith(expect.stringMatching(/dropping invalid persisted extraArgs/))
      expect(() => spawnOptionsSchema.parse(out)).not.toThrow()
    }
  })
  it('drops a saved word that starts or ends with a comma (logged), as the spawn schema refuses it', () => {
    for (const bad of [',--resume', '--verbose ,--permission-mode=bypassPermissions', 'x, --verbose', '--add-dir=docs,']) {
      expect(spawnOptionsSchema.safeParse({ extraArgs: bad }).success, bad).toBe(false)
      const log = vi.fn()
      const out = sanitizeRestoredSpawnOptions({ cwd: 'C:/work', model: 'opus', extraArgs: bad }, log)
      expect(out.extraArgs, bad).toBeUndefined()
      expect(out.model).toBe('opus')
      expect(log).toHaveBeenCalledWith(expect.stringMatching(/dropping invalid persisted extraArgs/))
      expect(() => spawnOptionsSchema.parse(out)).not.toThrow()
    }
    expect(sanitizeRestoredSpawnOptions({ extraArgs: '--allowedTools=Bash,Edit' }).extraArgs).toBe('--allowedTools=Bash,Edit')
  })
  it('keeps saved extra arguments the rule takes', () => {
    for (const ok of ['--verbose', '--add-dir=docs', '--debug=api,hooks --ide', '--add-dir /home/me/project',
      '--add-dir C:\\Users\\me\\project', '--add-dir D:/work']) {
      expect(sanitizeRestoredSpawnOptions({ extraArgs: ok }).extraArgs).toBe(ok)
    }
  })
})

// ADR-009 adversarial review (Lens B/D): pty-manager reads a TOP-LEVEL
// `options.elevated` to wrap a launch in sudo/gsudo. It was declared only under
// terminalOptions, so the schema neither validated nor even saw a top-level
// `elevated` -- an undeclared field a compromised renderer could set to any
// value, and the handler forwards the raw options object. Declaring it means a
// non-boolean is now rejected at the IPC gate rather than flowing through.
describe('ADR-009: the top-level elevated flag is schema-validated', () => {
  it('accepts a boolean', () => {
    expect(spawnOptionsSchema.safeParse({ elevated: true }).success).toBe(true)
    expect(spawnOptionsSchema.safeParse({ elevated: false }).success).toBe(true)
  })
  it('rejects a non-boolean (7ef62a2e: undeclared, so it parsed and the raw value flowed on)', () => {
    expect(spawnOptionsSchema.safeParse({ elevated: 'yes' }).success).toBe(false)
    expect(spawnOptionsSchema.safeParse({ elevated: 1 }).success).toBe(false)
    expect(spawnOptionsSchema.safeParse({ elevated: { toString: () => 'x' } }).success).toBe(false)
  })
})
