/**
 * The Snap e2e keeps main's lines about the first
 * Claude Code tab's start (tests/e2e/snap-windows.spec.ts, part one's
 * afterAll) in the job's artifact, which anyone can download from this public
 * repo. The e2e harness cannot run here, so this pins the filter and the
 * scrub it uses (tests/e2e/helpers/launch-evidence.ts, which imports no
 * Playwright): only launch-path lines are kept, each with its time, and no
 * planted credential, user folder or account name survives in what is kept.
 *
 * Touches no file: every value here is made in memory.
 */
import { describe, it, expect } from 'vitest'
import crypto from 'crypto'
import {
  LAUNCH_PATH_PREFIXES, isLaunchPathMessage, appLogRecord, scrubEvidence, launchPathMainLines, launchPathAppLog,
  showsPowerShellPrompt, EVIDENCE_LINE_MAX, SCRUB_INPUT_MAX, scrubText, scrubValue, windowCheckLines, type EvidenceScrub,
} from '../e2e/helpers/launch-evidence'

const DATA = 'C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\ccc-e2e-AbC123'
const SCRUB: EvidenceScrub = {
  folders: [
    { label: '<data>', dir: DATA },
    { label: '<tmp>', dir: 'C:\\Users\\RUNNER~1\\AppData\\Local\\Temp' },
    { label: '<home>', dir: 'C:\\Users\\runneradmin' },
    { label: '<repo>', dir: 'D:\\a\\ai-code-conductor\\ai-code-conductor' },
  ],
  user: 'runneradmin',
}

// Planted values, each the shape of one the app or a user's environment holds.
const MCP_CREDENTIAL = crypto.createHmac('sha256', crypto.randomBytes(32)).update('run:nonce:session', 'utf8').digest('hex')
const INSTALL_SECRET = crypto.randomBytes(32).toString('hex')
const HOOKS_SECRET = crypto.randomUUID()
// Fixed, not random: a random one can lack a digit (this one has none) or a
// symbol, and the scrub must take it all the same.
const BASE64_SECRET = 'q9Xk+Lm2/Pz7Rt5Wv8Yb1Nc4Hd6Jf3Gs0Ae+Ui7Ko2=='
const BASE64URL_SECRET = 'QwErTyUiOpAsDfGhJkLzXcVbNmQwErTyUiOpAs_-QwEr'
const SECRETS = {
  mcp: MCP_CREDENTIAL,
  install: INSTALL_SECRET,
  hooks: HOOKS_SECRET,
  base64: BASE64_SECRET,
  base64url: BASE64URL_SECRET,
  headerValue: 'q7.Zx-Header_Value9',
  bearer: 'bEaReRvalue42xyz',
  envToken: 's3cr3tTokenValue',
  jsonToken: 'v4lueOfStatusToken',
  escapedToken: 'escapedT0kenValue',
  password: 'hunter2hunter2',
  clientSecret: 'cl1entSecretValue',
  apiKeyFlag: 'flagKeyValue77',
  anthropic: `sk-ant-api03-${'A1b2C3d4'.repeat(6)}`,
  github: `ghp_${'aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bD1fH3jL5'}`,
  jwt: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
  aws: 'AKIAIOSFODNN7EXAMPLE',
  userName: 'runneradmin',
  otherUser: 'some.one',
  longUser: 'jane-doe',
}

/** Main's launch-path lines as it writes them, each carrying planted values. */
const PLANTED_MESSAGES = [
  `[profiles] session 0123456789abcdef01234567 account spawn: requestedProfileId=(none) resolvedProfileId=(none/bare-global) shellOnly=false USERPROFILE=${DATA}\\home`,
  `[pty-manager] Launching Claude via shell in PTY: powershell.exe -> ${DATA}\\stand-in-claude\\claude.cmd cwd=${DATA} (resumePicker=false, resume=none)`,
  `[pty] Session 0123456789abcdef01234567: mcp credential ${MCP_CREDENTIAL} install ${INSTALL_SECRET}`,
  `[pty] hooks gateway secret ${HOOKS_SECRET} and a key ${BASE64_SECRET} and ${BASE64URL_SECRET}`,
  `[pty] request headers {"Authorization":"Bearer ${SECRETS.headerValue}"} then Authorization: Bearer ${SECRETS.headerValue}`,
  `[pty] escaped {\\"authorization\\":\\"Basic ${SECRETS.headerValue}\\"} and a lone bearer ${SECRETS.bearer}`,
  `[spawn] env CCC_HOOKS_TOKEN=${SECRETS.envToken} and {"statusToken":"${SECRETS.jsonToken}"} and {\\"mcpToken\\":\\"${SECRETS.escapedToken}\\"}`,
  `[start] password=${SECRETS.password}; client_secret: ${SECRETS.clientSecret}`,
  `[claude-provider] argv --api-key ${SECRETS.apiKeyFlag} --token ${SECRETS.apiKeyFlag}`,
  `[setup] Claude CLI found: ${SECRETS.anthropic} ${SECRETS.github} ${SECRETS.jwt} ${SECRETS.aws}`,
  '[scripts] the scripts folder could not be made this user\'s alone (C:\\Users\\runneradmin\\AppData\\x), so it is skipped',
  '[jank] main loop stalled 1100ms (expected ~100ms) near start of icacls.exe',
  '[path] Added to PATH from the registry: C:\\\\Users\\\\some.one\\\\bin;C:/Users/jane-doe/tools;/home/jane-doe/.local/bin;/Users/some.one/bin',
  `[session-helper] ${'d:\\a\\ai-code-conductor\\ai-code-conductor'}\\out\\main\\index.js under c:/users/runner~1/appdata/local/temp/ccc-e2e-abc123/home`,
]

const allText = (lines: string[]): string => lines.join('\n')
function expectNoneSurvive(text: string): void {
  for (const [name, value] of Object.entries(SECRETS)) {
    expect(text.toLowerCase().includes(value.toLowerCase()), `${name} survived: ${text}`).toBe(false)
  }
  expect(text, 'the runner temp folder survived').not.toMatch(/RUNNER~1/i)
  expect(text, 'a user folder survived').not.toMatch(/Users[\\/]+(?!<user>)[^\\/<\s]/i)
}

describe('which of main\'s lines are kept: the launch path only', () => {
  it('keeps a line with each launch-path prefix', () => {
    for (const p of LAUNCH_PATH_PREFIXES) expect(isLaunchPathMessage(`${p} something`), p).toBe(true)
    // The holds' and the spawn's own prefixes are all among them.
    for (const p of ['[pty]', '[pty-manager]', '[spawn]', '[scripts]', '[start]', '[profiles]', '[session-helper]']) expect(LAUNCH_PATH_PREFIXES).toContain(p)
    // The work inside hardenSpawnFoldersAhead's hold writes under these, not
    // under '[spawn]': ensureCanvasPluginOffThread catches its own failure.
    for (const p of ['[canvas-plugin]', '[acl]']) expect(LAUNCH_PATH_PREFIXES).toContain(p)
    // The PowerShell profile read the app starts at its launch (login-env.ts): its outcome is what a red D1 needs to see.
    expect(LAUNCH_PATH_PREFIXES).toContain('[login-env]')
  })

  it('leaves out every other line, a prefix that only starts like one included', () => {
    for (const m of ['[snap] new engine: cancelled; the helper took 12 ms', '[canvas] served', '[pty-integrity] x', '[ptyx] x', 'pty] x', ' [pty] indented', '[main] createWindow failed', '', 'Error: boom', '[canvas-plugins] x', '[aclx] x', '[canvas-plug] x', '[login-envs] x', '[login-en] x']) {
      expect(isLaunchPathMessage(m), m).toBe(false)
    }
  })

  it('reads an app.log record\'s time, level and message, and nothing from a stack line', () => {
    expect(appLogRecord('[2026-12-03T17:55:00.123Z] [INFO] [pty] x')).toEqual({ at: '2026-12-03T17:55:00.123Z', level: 'INFO', message: '[pty] x' })
    expect(appLogRecord('    at foo (C:\\x.js:1:2)')).toBeNull()
    expect(appLogRecord('[pty] no time first')).toBeNull()
  })
})

// D1 keeps when the tab's own Windows
// PowerShell first showed its prompt (readings.promptSeenAt), so a red D1
// splits between main's part and the shell's start. The texts are the tab's
// rows as terminalText reads them, shaped as the forced red's
// (run 47213083589) and the failing run's (47192226861, the banner alone).
// Mutation to prove this can fail: take the banner for a prompt (match 'PS'
// anywhere), or miss a prompt whose location wraps onto the next row.
describe('the tab\'s Windows PowerShell prompt, as D1 reads it', () => {
  const BANNER = 'Windows PowerShell 5.1\nCopyright (C) Microsoft Corporation. All rights reserved.\n\nInstall the latest PowerShell for new features and improvements! https://aka.ms/PSWindows\n'
  it('the banner alone, an empty screen and the stand-in\'s own screen show no prompt', () => {
    expect(showsPowerShellPrompt(BANNER)).toBe(false)
    expect(showsPowerShellPrompt('')).toBe(false)
    const rule = String.fromCodePoint(0x2500).repeat(40)
    expect(showsPowerShellPrompt(`stand-in Claude Code ready\n\n${rule}\n${String.fromCodePoint(0x276f)}\n${rule}\n  ? for shortcuts\n`)).toBe(false)
  })

  it('the prompt shows, with the launch line typed after it or not, and with its location wrapped onto the next row', () => {
    expect(showsPowerShellPrompt(`${BANNER}\nPS ${DATA}> `)).toBe(true)
    expect(showsPowerShellPrompt(`${BANNER}\nPS ${DATA}> Microsoft.PowerShell.Management\\Set-Location -LiteralPath '${DATA}'; & '${DATA}\\stand-in-claude\\claude.cmd'`)).toBe(true)
    expect(showsPowerShellPrompt(`${BANNER}\nPS C:\\Users\\RUNNER~1\\AppData\\Local\\Te\nmp\\ccc-e2e-AbC123> `)).toBe(true)
  })
})

describe('main\'s console lines: kept with the time the test saw them, scrubbed', () => {
  it('keeps every planted launch-path line, in order, at its time, and none of what was planted in them', () => {
    const lines = [
      { at: 1, text: '[snap] new engine: not kept' },
      ...PLANTED_MESSAGES.map((text, i) => ({ at: 100 + i, text })),
      { at: 999, text: '[canvas] not kept' },
    ]
    const kept = launchPathMainLines(lines, SCRUB)
    expect(kept.map((k) => k.at)).toEqual(PLANTED_MESSAGES.map((_, i) => 100 + i))
    expectNoneSurvive(allText(kept.map((k) => k.line)))
  })

  it('keeps what the work inside the folders hold writes when it fails: [canvas-plugin] and [acl], with their folders put in place', () => {
    const kept = launchPathMainLines([
      { at: 1, text: `[canvas-plugin] could not restrict permissions on ${DATA}\\resources\\canvas-plugin; it keeps whatever access its parent grants` },
      { at: 2, text: "[canvas-plugin] could not materialize the canvas plugin: Error: EPERM: operation not permitted, mkdir 'C:\\Users\\runneradmin\\x'" },
      { at: 3, text: "[acl] folders were not narrowed to you alone: whoami.exe did not say which account the app runs as, so no folder's rights were changed" },
      { at: 4, text: '[canvas] served' },
    ], SCRUB)
    expect(kept).toEqual([
      { at: 1, line: '[canvas-plugin] could not restrict permissions on <data>\\resources\\canvas-plugin; it keeps whatever access its parent grants' },
      { at: 2, line: "[canvas-plugin] could not materialize the canvas plugin: Error: EPERM: operation not permitted, mkdir '<home>\\x'" },
      { at: 3, line: "[acl] folders were not narrowed to you alone: whoami.exe did not say which account the app runs as, so no folder's rights were changed" },
    ])
  })

  it('keeps the PowerShell profile read\'s lines: [login-env], so a red D1 shows whether the read ran, timed out or was not started', () => {
    const lines = [
      '[login-env] the PowerShell profile could not be read in 10 seconds; a Claude Code tab starts through PowerShell until it is',
      '[login-env] the PowerShell profile changes 3 variables',
      '[login-env] no PowerShell profile file: a Claude Code tab starts with no profile difference',
    ]
    const kept = launchPathMainLines([...lines.map((text, i) => ({ at: i + 1, text })), { at: 9, text: '[login-envx] not ours' }], SCRUB)
    expect(kept).toEqual(lines.map((line, i) => ({ at: i + 1, line })))
  })

  it('keeps what a reader needs: prefixes, session ids, the stand-in by name, the times in ms', () => {
    const kept = launchPathMainLines(PLANTED_MESSAGES.map((text, at) => ({ at, text })), SCRUB).map((k) => k.line)
    expect(kept[0]).toBe('[profiles] session 0123456789abcdef01234567 account spawn: requestedProfileId=(none) resolvedProfileId=(none/bare-global) shellOnly=false USERPROFILE=<data>\\home')
    expect(kept[1]).toBe('[pty-manager] Launching Claude via shell in PTY: powershell.exe -> <data>\\stand-in-claude\\claude.cmd cwd=<data> (resumePicker=false, resume=none)')
    expect(kept[2]).toBe('[pty] Session 0123456789abcdef01234567: mcp credential [redacted] install [redacted]')
    expect(kept[4]).toBe('[pty] request headers {"Authorization":"[redacted]"} then Authorization: [redacted]')
    expect(kept[6]).toBe('[spawn] env CCC_HOOKS_TOKEN=[redacted] and {"statusToken":"[redacted]"} and {\\"mcpToken\\":\\"[redacted]\\"}')
    expect(kept[11]).toBe('[jank] main loop stalled 1100ms (expected ~100ms) near start of icacls.exe')
    expect(kept[12]).toBe('[path] Added to PATH from the registry: C:\\\\Users\\\\<user>\\\\bin;C:/Users/<user>/tools;/home/<user>/.local/bin;/Users/<user>/bin')
    expect(kept[13]).toBe('[session-helper] <repo>\\out\\main\\index.js under <data>/home')
  })
})

describe('the app log: launch-path records only, main\'s own times kept, scrubbed', () => {
  const log = [
    '[2026-12-03T17:55:00.001Z] [INFO] [snap] new engine: not kept',
    ...PLANTED_MESSAGES.flatMap((m, i) => [
      `[2026-12-03T17:55:0${i % 10}.${String(100 + i)}Z] [${i % 2 ? 'WARN' : 'INFO'}] ${m}`,
      // The rest of a record's stack: never kept, whatever it holds.
      `    at Object.<anonymous> (C:\\Users\\runneradmin\\x.js:1:2) ${MCP_CREDENTIAL}`,
    ]),
    '[2026-12-03T17:55:09.999Z] [DEBUG] [canvas] not kept',
    '',
  ].join('\r\n')

  it('keeps one line per launch-path record, with its time and level, and none of what was planted', () => {
    const kept = launchPathAppLog(log, SCRUB)
    expect(kept).toHaveLength(PLANTED_MESSAGES.length)
    kept.forEach((line, i) => expect(line.startsWith(`[2026-12-03T17:55:0${i % 10}.${String(100 + i)}Z] [${i % 2 ? 'WARN' : 'INFO'}] [`), line).toBe(true))
    expectNoneSurvive(allText(kept))
    expect(allText(kept)).not.toContain('Object.<anonymous>')
  })

  it('an empty or missing log keeps nothing', () => {
    expect(launchPathAppLog('', SCRUB)).toEqual([])
  })
})

describe('the app log: what the check that the window hears keys said', () => {
  const soon = '[2026-12-26T10:00:01.000Z] [INFO] [window] the page hears keys: 9 ms after its first question, 1 sent'
  const late = '[2026-12-26T10:00:01.000Z] [INFO] [window] the page hears keys: 1400 ms after its first question, 9 sent'
  const again = '[2026-12-26T10:00:01.000Z] [WARN] [window] the page is drawn and heard none of 10 keys in 1100 ms: it is loaded again (1 of 2)'
  const after = '[2026-12-26T10:00:02.000Z] [INFO] [window] the page hears keys: 8 ms after its first question, 1 sent, loaded again 1 time(s)'
  const unknown = '[2026-12-26T10:00:05.000Z] [INFO] [window] whether the page hears keys is not known: 5001 ms, 0 sent, 0 of them to a drawn page'

  it('has no line for a page that heard at once', () => {
    expect(windowCheckLines([soon, '[2026-12-26T10:00:01.000Z] [INFO] [window] the screens changed', ''].join('\r\n'), { folders: [] })).toEqual([])
  })

  it('keeps a page that heard late, was loaded again or is not known, scrubbed', () => {
    expect(windowCheckLines([soon, late, again, after, unknown].join('\n'), { folders: [] })).toEqual([late, again, after, unknown])
    expect(windowCheckLines('[x] [WARN] [window] the check whether the page hears keys failed: C:\\runs\\data\\a', { folders: [{ label: '<data>', dir: 'C:\\runs\\data' }] })[0]).toContain('<data>')
  })
})

describe('the scrub on its own', () => {
  it('puts the data dir in place however it is spelt, and only where the folder ends', () => {
    expect(scrubEvidence(`[pty] ${DATA.replace(/\\/g, '/')}/x and ${DATA.replace(/\\/g, '\\\\')}\\\\y`, SCRUB)).toBe('[pty] <data>/x and <data>\\\\y')
    // A longer folder that starts with the data dir's name is not cut there.
    expect(scrubEvidence(`[pty] ${DATA}9\\x`, SCRUB)).toBe('[pty] <tmp>\\ccc-e2e-AbC1239\\x')
  })

  it('puts the account name in place wherever it shows, and only as a whole word', () => {
    expect(scrubEvidence('[pty] runneradmin ran; RunnerAdmin too; runneradmins is another word', SCRUB)).toBe('[pty] <user> ran; <user> too; runneradmins is another word')
  })

  it('a session id (24 hex digits) and a short hex value stay; 32 or more go', () => {
    expect(scrubEvidence('[pty] 0123456789abcdef01234567 deadbeef', SCRUB)).toBe('[pty] 0123456789abcdef01234567 deadbeef')
    expect(scrubEvidence(`[pty] x_${'a'.repeat(32)}_y`, SCRUB)).toBe('[pty] x_[redacted]_y')
  })

  it('cuts a runaway line, after the scrub', () => {
    const long = `[pty] ${MCP_CREDENTIAL} ${'word '.repeat(2000)}`
    const out = scrubEvidence(long, SCRUB)
    expect(out.length).toBeLessThanOrEqual(EVIDENCE_LINE_MAX + 10)
    expect(out.endsWith('...[cut]')).toBe(true)
    expect(out).not.toContain(MCP_CREDENTIAL)
  })

  describe('a line longer than the scrub reads', () => {
    /** An unlabelled base64 value of 44 characters (33 bytes), the same every run. */
    const planted = (n: number): string => Buffer.concat([
      crypto.createHash('sha256').update(`planted-a-${n}`).digest(),
      crypto.createHash('sha256').update(`planted-b-${n}`).digest(),
    ]).subarray(0, 33).toString('base64')

    /** `[pty]` and values one space apart, laid so that the cut at SCRUB_INPUT_MAX
     *  falls `into` characters inside one of them. */
    function lineCutInside(into: number): { line: string; values: string[] } {
      const first = SCRUB_INPUT_MAX - into
      const pad = (first - 6) % 45
      const at = (first - 6 - pad) / 45
      const values = Array.from({ length: at + 20 }, (_, n) => planted(n))
      const line = `[pty]${' '.repeat(1 + pad)}${values.join(' ')}`
      expect(line.slice(first, first + 44), 'the planted value is where the test says').toBe(values[at])
      expect(line.length).toBeGreaterThan(SCRUB_INPUT_MAX)
      return { line, values }
    }

    it('keeps no piece of the value the cut falls in, whatever is left of the line, and says it cut', () => {
      for (const into of [1, 9, 17, 24, 31]) {
        const { line, values } = lineCutInside(into)
        // Each value is what the shape rule takes: a capital and a small letter in it.
        expect(values.every((v) => /[A-Z]/.test(v) && /[a-z]/.test(v)), 'every planted value has both cases').toBe(true)
        const out = scrubEvidence(line, SCRUB)
        // The redactions are shorter than the keys: what is scrubbed ends well under
        // EVIDENCE_LINE_MAX, so the output cut alone could never have hidden the tail.
        expect(out.length - '...[cut]'.length, `${into}: the redacted line is shorter than what is kept`).toBeLessThan(EVIDENCE_LINE_MAX)
        expect(out.endsWith(' ...[cut]'), `${into}: ends with the cut mark, after the last whole redaction: ...${out.slice(-40)}`).toBe(true)
        const survivors: string[] = []
        for (const v of values) for (let k = 0; k + 8 <= v.length; k++) if (out.includes(v.slice(k, k + 8))) survivors.push(`${into}: ${v.slice(k, k + 8)}`)
        expect(survivors).toEqual([])
      }
    })

    it('keeps no part of an e-mail address the cut falls in, the name before the @ included', () => {
      const address = 'jane.doe@example.com'
      for (const into of [3, 8, 9, 12, 16, 20]) {
        // 88-character values (two of `planted`) one space apart, so that the
        // address begins at SCRUB_INPUT_MAX - into and the redacted line stays
        // well under EVIDENCE_LINE_MAX: the output cut alone could not hide it.
        const first = SCRUB_INPUT_MAX - into
        const n = Math.floor((first - 6) / 89)
        const pad = first - 6 - 89 * n
        const values = Array.from({ length: n }, (_, k) => `${planted(2 * k)}${planted(2 * k + 1)}`)
        const line = `[pty]${' '.repeat(1 + pad)}${values.join(' ')} ${address} and then some more words`
        expect(line.indexOf(address), 'the address is where the test says').toBe(first)
        const out = scrubEvidence(line, SCRUB)
        expect(out.length - '...[cut]'.length, `${into}: the redacted line is shorter than what is kept`).toBeLessThan(EVIDENCE_LINE_MAX)
        expect(out.endsWith('...[cut]'), `${into}: says it cut`).toBe(true)
        expect(out, `${into}: ...${out.slice(-40)}`).not.toMatch(/jane|doe|example|@/i)
      }
    })

    it('a line that is one long run keeps none of it, and says it cut', () => {
      expect(scrubEvidence(`[pty] ${'Ab'.repeat(20_000)}`, SCRUB)).toBe('[pty] ...[cut]')
    })

    it('a line the scrub reads whole, and that stays short, is not marked', () => {
      const line = `[pty] ${planted(1)} and some words`
      expect(line.length).toBeLessThan(SCRUB_INPUT_MAX)
      expect(scrubEvidence(line, SCRUB)).toBe('[pty] [redacted] and some words')
    })
  })

  it('a bare auth or key pair is scrubbed, a key ending in one too, and a word holding one is not', () => {
    expect(scrubEvidence('[spawn] auth=abc123 key: "q1w2" x-auth=zzz ssh_key=hhh {"key":"v1"}', SCRUB))
      .toBe('[spawn] auth=[redacted] key: "[redacted]" x-auth=[redacted] ssh_key=[redacted] {"key":"[redacted]"}')
    const words = '[spawn] author=jane keyboard=us monkey=banana keys=3'
    expect(scrubEvidence(words, SCRUB)).toBe(words)
  })

  it('a value in quotes is taken to its closing quote, spaces and all, whatever the quote and the escaping', () => {
    expect(scrubEvidence('[spawn] {"password": "correct horse battery staple"} and password=\'two words\' next', SCRUB))
      .toBe('[spawn] {"password": "[redacted]"} and password=\'[redacted]\' next')
    expect(scrubEvidence('[spawn] {\\"passwd\\": \\"correct horse battery staple\\"} tail', SCRUB))
      .toBe('[spawn] {\\"passwd\\": \\"[redacted]\\"} tail')
    // An apostrophe inside a double-quoted value does not end it; an empty value takes nothing after it.
    expect(scrubEvidence('[spawn] secret: "it\'s a long phrase" then', SCRUB)).toBe('[spawn] secret: "[redacted]" then')
    expect(scrubEvidence('[spawn] token="" next words', SCRUB)).toBe('[spawn] token="" next words')
  })

  it('a cookie is taken whole, every pair of it, to the end of the line or its quote', () => {
    expect(scrubEvidence('[spawn] Cookie: session=c1; other=c2secretvalue', SCRUB)).toBe('[spawn] Cookie: [redacted]')
    expect(scrubEvidence('[spawn] Set-Cookie: sid=abc123; Path=/; HttpOnly', SCRUB)).toBe('[spawn] Set-Cookie: [redacted]')
    expect(scrubEvidence('[spawn] {"cookie":"session=c1; other=c2secretvalue","x":1}', SCRUB)).toBe('[spawn] {"cookie":"[redacted]","x":1}')
  })

  it('a passphrase is scrubbed as a password is, as a key and as a flag', () => {
    expect(scrubEvidence('[start] passphrase=hunter2 {"ssh_passphrase":"two words"} --passphrase hunter3', SCRUB))
      .toBe('[start] passphrase=[redacted] {"ssh_passphrase":"[redacted]"} --passphrase [redacted]')
  })

  it('auth or key at the end of a name, with no separator before it, is a key; the English words that end in key, and words that only hold one, are not', () => {
    expect(scrubEvidence('[spawn] oauth=abc sshkey=def licenseKey: "lk 1" passkey=h basicauth: z', SCRUB))
      .toBe('[spawn] oauth=[redacted] sshkey=[redacted] licenseKey: "[redacted]" passkey=[redacted] basicauth: [redacted]')
    const words = '[spawn] monkey=banana turkey=1 Hockey=2 donkey=3 jockey=4 whiskey=5 lackey=6 author=jane keyboard=us'
    expect(scrubEvidence(words, SCRUB)).toBe(words)
  })

  it('a user folder and the account name are taken as a URL spells them (%5C, %2F, %3A) too', () => {
    expect(scrubEvidence('[path] C:%5CUsers%5Crunneradmin%5CAppData and C%3A%5CUsers%5Cjane.doe%5Cx and %2Fhome%2Fjane%2Fx and %2FUsers%2Fmary%2Fy', SCRUB))
      .toBe('[path] C:%5CUsers%5C<user> and C%3A%5CUsers%5C<user> and %2Fhome%2F<user> and %2FUsers%2F<user>')
    // The account name where no Users folder names it, and only as a whole word.
    expect(scrubEvidence('[path] D:%5Cprofiles%5Crunneradmin and %2Fsrv%2FRunnerAdmin%2Fx and xrunneradmin and x5Crunneradmin', SCRUB))
      .toBe('[path] D:%5Cprofiles%5C<user> and %2Fsrv%2F<user>%2Fx and xrunneradmin and x5Crunneradmin')
  })

  it('an e-mail address is scrubbed, a scoped package\'s path is not', () => {
    expect(scrubEvidence('[start] mail jane.doe+x@Example.co.uk and <a@b.io> and ssh://git@github.com/x', SCRUB))
      .toBe('[start] mail [redacted] and <[redacted]> and ssh://[redacted]/x')
    const path = '[path] C:\\x\\node_modules\\@types\\node.js and /x/node_modules/@types/node and @mention'
    expect(scrubEvidence(path, SCRUB)).toBe(path)
  })

  it('another user\'s folder is taken whole when the name holds a space, and a following word is not taken for a name', () => {
    expect(scrubEvidence('[path] C:\\Users\\Jane Doe\\bin and C:/Users/Mary Ann Smith/x and C:\\\\Users\\\\Jane Doe\\\\y', SCRUB))
      .toBe('[path] C:\\Users\\<user>\\bin and C:/Users/<user>/x and C:\\\\Users\\\\<user>\\\\y')
    expect(scrubEvidence('[path] cwd=C:\\Users\\bob into D:\\x and C:\\Users\\bob and then /srv/y', SCRUB))
      .toBe('[path] cwd=C:\\Users\\<user> into D:\\x and C:\\Users\\<user> and then /srv/y')
  })

  it('a long run of letters, with a key word in it or many, is scrubbed in bounded time', () => {
    const started = performance.now()
    const out = scrubEvidence(`[pty] ${'x'.repeat(1_500)}token=${'y'.repeat(6_000)}`, SCRUB)
    scrubEvidence(`[pty] ${'token'.repeat(4_000)}`, SCRUB)
    scrubEvidence(`[pty] ${'Ab'.repeat(20_000)}`, SCRUB)
    // The quoted-value, cookie and key-name rules too.
    scrubEvidence(`[pty] ${'token="'.repeat(1_300)} ${'password: "a '.repeat(600)} ${'cookie: a=b; '.repeat(600)}`, SCRUB)
    scrubEvidence(`[pty] ${'sshkey'.repeat(1_300)} ${'oauth'.repeat(1_600)} ${'passphrase'.repeat(800)}`, SCRUB)
    scrubEvidence(`[pty] ${'C%3A%5CUsers%5C'.repeat(500)} ${'%5Crunneradmin '.repeat(500)}`, SCRUB)
    expect(performance.now() - started).toBeLessThan(2_000)
    expect(out).not.toContain('yyyy')
  })
})

// 2.1.3-beta.37, lane STALLDIAG: the app starts' records of the Remote helper e2e (launchWatch in
// tests/e2e/remote-app-machine.spec.ts) keep the main process's own output, the app's log and the
// start's processes, in a file of the artifact anyone can download. scrubEvidence cuts and scrubs
// ONE line, so a record of many lines goes through scrubText, and a whole record through scrubValue.
describe('scrubText and scrubValue: many lines, and a whole record', () => {
  it('scrubs each line of a text on its own, keeps its empty lines, and reads a line end as \\n', () => {
    const text = `[pty] ${DATA}\\x\r\n\r\n[pty] runneradmin said token=${INSTALL_SECRET}\n[pty] last`
    expect(scrubText(text, SCRUB)).toBe('[pty] <data>\\x\n\n[pty] <user> said token=[redacted]\n[pty] last')
  })

  it('a long text is cut line by line, so a line cut does not take the lines after it', () => {
    const out = scrubText(`[pty] ${'word '.repeat(2000)}\n[pty] after the long line\n[pty] ${MCP_CREDENTIAL}`, SCRUB)
    const lines = out.split('\n')
    expect(lines).toHaveLength(3)
    expect(lines[0].endsWith('...[cut]')).toBe(true)
    expect(lines[1]).toBe('[pty] after the long line')
    expect(lines[2]).toBe('[pty] [redacted]')
  })

  it('takes every string in a record, to any depth, and leaves numbers, booleans and null as they are', () => {
    type Snap = { label: string; ms: number; processes?: Array<{ pid: number; ppid: number; args: string }>; appLog?: string; error?: string; flag?: boolean }
    const record: { at: string; steps: Array<{ step: string; ms: number }>; error: string; output: string; appLog: string | null; debugFiles: string[]; snapshots: Snap[] } = {
      at: '2026-12-13T01:23:01.000Z',
      steps: [{ step: 'launch', ms: 12 }, { step: 'shell threw', ms: 4_000 }],
      error: `electron.launch: Timeout 90000ms exceeded.\n  - ${DATA}\\electron-userdata\n  - runneradmin`,
      output: `[stderr] cannot open ${DATA}\\debug\\app.log\n`,
      appLog: null,
      debugFiles: ['app.log'],
      snapshots: [
        { label: '45 s', ms: 45_000, processes: [{ pid: 7, ppid: 1, args: `"C:\\a\\electron.exe" --user-data-dir=${DATA}\\electron-userdata --token ${INSTALL_SECRET}` }], appLog: `[INFO] token=${INSTALL_SECRET}` },
        { label: 'x', ms: 1, error: `spawn ${DATA}\\x ENOENT`, flag: false },
      ],
    }
    const before = JSON.stringify(record)
    const out = scrubValue(record, SCRUB)
    expect(JSON.stringify(record), 'the record itself is not changed').toBe(before)
    expect(out.steps).toEqual(record.steps)
    expect(out.appLog).toBeNull()
    expect(out.snapshots[1].flag).toBe(false)
    expect(out.error).toBe('electron.launch: Timeout 90000ms exceeded.\n  - <data>\\electron-userdata\n  - <user>')
    expect(out.output).toBe('[stderr] cannot open <data>\\debug\\app.log\n')
    expect(out.snapshots[0].processes?.[0].args).toBe('"C:\\a\\electron.exe" --user-data-dir=<data>\\electron-userdata --token [redacted]')
    expect(out.snapshots[0].appLog).toBe('[INFO] token=[redacted]')
    expect(out.snapshots[1].error).toBe('spawn <data>\\x ENOENT')
    const text = JSON.stringify(out)
    for (const planted of [INSTALL_SECRET, 'RUNNER~1', 'runneradmin', 'ccc-e2e-AbC123']) expect(text, planted).not.toContain(planted)
  })

  it('reads only its own enumerable keys: a toJSON that calls it is not called again', () => {
    const rec = { a: `${DATA}\\x` }
    Object.defineProperty(rec, 'toJSON', { value: () => scrubValue(rec, SCRUB), enumerable: false })
    expect(JSON.stringify({ start: rec })).toBe('{"start":{"a":"<data>\\\\x"}}')
  })

  it('does not run away on a record nested past any real one: it stops at a depth and says so', () => {
    let deep: unknown = 'leaf'
    for (let i = 0; i < 200; i++) deep = { next: deep }
    expect(() => scrubValue(deep, SCRUB)).not.toThrow()
    expect(JSON.stringify(scrubValue(deep, SCRUB))).toContain('[too deep]')
  })
})
