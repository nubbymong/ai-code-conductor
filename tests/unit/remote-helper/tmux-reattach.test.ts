/**
 * The tmux re-attach (2.1.3-beta.39, lane LEG39, PR 1): a tab whose session an
 * earlier build left running under tmux on its machine is attached to by the
 * session helper, through a fixed step in its launch (tmux-reattach.ts). The
 * step is a frozen copy of the old session code's attach line, so it outlives
 * that code.
 *
 * - The name: the tmux session is `ccc-<safeSid>`, reached only through the
 *   gate (the migration's ender gates it the same way); an id the gate
 *   refuses gets no step, and the tab starts new through the helper.
 * - The step's text, pinned: one exact target (`=ccc-<name>`, quoted: zsh
 *   expands a bare `=word`), the ender's own tmux locations, the options and
 *   the wheel keys the old attach line set, and the attach. Where no location
 *   attaches, the step says so (the none mark) and ends without starting the
 *   CLI: the app starts the tab again through the helper, kept as any new tab.
 * - The two marks main reads from the tab's output, across chunks.
 * - The launch table: the exact argv of each launch shape with the step, and
 *   the launch of every shape without it, unchanged.
 *
 * PURE: no process, no machine. The step on a real shell is
 * tmux-reattach-sh.test.ts (CI only).
 */
import { describe, it, expect } from 'vitest'
import { TMUX_ATTACHED_MARK, TMUX_ATTACHED_OSC, TMUX_NONE_MARK, TMUX_NONE_OSC, TMUX_REATTACH_STEP, TMUX_SID_RE, tmuxMarkScanner, tmuxSidOf } from '../../../src/main/remote-helper/tmux-reattach'
import { CLIP_STAND_IN_WRAPPER, PLAIN_WRAPPER, POST_CONNECT_CLI_WRAPPER, remoteLaunchSpec } from '../../../src/main/remote-helper/session'
import { tmuxKillCommand } from '../../../src/main/upgrade/end-left-tmux'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'

const SHA = 'a'.repeat(64)
const LINUX: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'box.lan', port: 22, user: 'dev', label: 'Box', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
  logind: { kill: 'no', exclude: '', linger: 'no' },
}
const FISH: RemoteMachineRecord = { ...LINUX, shell: '/usr/bin/fish', shellIsSh: false }
const WINDOWS: RemoteMachineRecord = {
  ...LINUX, os: 'Windows', arch: 'AMD64', home: 'C:\\Users\\dev', shell: 'C:\\Windows\\System32\\cmd.exe', shellIsSh: false,
  claudePath: 'C:\\Users\\dev\\AppData\\Roaming\\npm\\claude.cmd', path: '', logind: undefined,
  flavour: 'windows', outerShell: 'cmd', jobReading: 'left', systemRoot: 'C:\\Windows', local: 'C:\\Users\\dev\\AppData\\Local\\aicc',
}
const CLI = { program: '/home/dev/.local/bin/claude', args: ['--model', 'opus'], env: {} }

describe('the name gate', () => {
  it('a session id reaches tmux only as its safe name: letters, digits, _ and -', () => {
    expect(tmuxSidOf('abc-123_XYZ')).toBe('abc-123_XYZ')
    expect(tmuxSidOf('a b;c$(x)`y`')).toBe('a_b_c__x__y_')
    expect(tmuxSidOf('a/../b')).toBe('a____b')
  })

  it('an empty id, or one longer than the gate allows, has no name: nothing is attached to', () => {
    expect(tmuxSidOf('')).toBeNull()
    expect(tmuxSidOf('x'.repeat(128))).toBe('x'.repeat(128))
    expect(tmuxSidOf('x'.repeat(129))).toBeNull()
  })

  it('every name the gate gives matches its pattern, whatever the id', () => {
    for (const id of ['plain', 'with space', "q'uote", 'new\nline', 'ünï', '=ccc-x', '-t', '*', '$HOME']) {
      const sid = tmuxSidOf(id)
      expect(sid, id).not.toBeNull()
      expect(TMUX_SID_RE.test(sid as string), id).toBe(true)
    }
  })
})

describe('the step\'s text, pinned', () => {
  it('takes the name as its first argument, never in its text, and names one exact target, quoted', () => {
    expect(TMUX_REATTACH_STEP.startsWith('n="$1"; shift; ')).toBe(true)
    expect(TMUX_REATTACH_STEP).not.toMatch(/=ccc-[A-Za-z0-9]/)
    // Each -t operand is the exact target, in double quotes (zsh expands a bare =word).
    const targets = [...TMUX_REATTACH_STEP.matchAll(/-t (\S+)/g)].map((m) => m[1])
    expect(targets.length).toBeGreaterThan(5)
    for (const t of targets) expect(t).toMatch(/^"=ccc-\$n:?"$/)
    expect(TMUX_REATTACH_STEP).not.toMatch(/-t ccc-/)
  })

  it('tries the tmux locations the ender tries, in its order', () => {
    const ender = tmuxKillCommand('x').split('; ').filter((p) => p.includes('kill-session')).map((p) => p.split(' ')[0])
    const step = /for t in ([^;]+); do/.exec(TMUX_REATTACH_STEP)![1]!.split(' ')
    expect(step).toEqual(ender)
  })

  it('attaches only a session that exists, leaves copy-mode first, and ends the launch only when the attach itself ended', () => {
    expect(TMUX_REATTACH_STEP).toContain('"$t" has-session -t "=ccc-$n" 2>/dev/null')
    expect(TMUX_REATTACH_STEP).toContain('"$t" send-keys -t "=ccc-$n:" -X cancel 2>/dev/null')
    expect(TMUX_REATTACH_STEP).toContain('"$t" attach -t "=ccc-$n" && exit 0; fi; done; ')
    // The mark goes out once, just before the attach, so the app knows the session is attached.
    expect(TMUX_REATTACH_STEP).toContain(`printf '\\033]7770;${TMUX_ATTACHED_MARK}\\007'; "$t" attach`)
  })

  it('sets the session options the old attach line set (mouse off, no status bar, root key table, emacs keys) and binds the wheel keys', () => {
    for (const option of ['mouse off', 'status off', 'status-interval 0', 'key-table root']) {
      expect(TMUX_REATTACH_STEP).toContain(`"$t" set-option -t "=ccc-$n" ${option} 2>/dev/null`)
    }
    expect(TMUX_REATTACH_STEP).toContain('"$t" set-option -w -t "=ccc-$n:" mode-keys emacs 2>/dev/null')
    expect(TMUX_REATTACH_STEP).toContain('"$t" bind -T root C-M-F10 set -g @ccc-wnoop 1')
    expect(TMUX_REATTACH_STEP).toContain('bind -T copy-mode C-M-F12 send -X -N 3 scroll-up')
    expect(TMUX_REATTACH_STEP).toContain('bind -T copy-mode-vi C-M-F11 send -X -N 3 scroll-down')
    // The last binding enters the scrollback view: any earlier prefix is safe, so it comes last.
    expect(TMUX_REATTACH_STEP.lastIndexOf('bind -T root C-M-F12 copy-mode -e')).toBeGreaterThan(TMUX_REATTACH_STEP.lastIndexOf('bind -T copy-mode-vi'))
  })

  it('where no location attaches it says so and ends: the none mark, then exit 0, so the CLI never starts beside a session it could not attach to', () => {
    expect(TMUX_REATTACH_STEP).toMatch(/done; printf '\\033\]7770;aicc-tmux-none\\007'; exit 0$/)
    expect(TMUX_NONE_MARK).toBe('aicc-tmux-none')
    expect(TMUX_NONE_OSC).toBe('\x1b]7770;aicc-tmux-none\x07')
    // The none mark is printed only after the loop: no location printed it, so a session that attached never says it.
    expect(TMUX_REATTACH_STEP.indexOf(TMUX_NONE_MARK)).toBeGreaterThan(TMUX_REATTACH_STEP.lastIndexOf('done'))
    // Nothing in the step runs the CLI: the text after it is the launch's own, which an exit 0 never reaches.
    expect(TMUX_REATTACH_STEP.endsWith('exit 0')).toBe(true)
  })

  it('is one line with no single quote but the marks\' own, so it rides one argument of the launch', () => {
    expect(TMUX_REATTACH_STEP).not.toContain('\n')
    expect(TMUX_REATTACH_STEP.replace(/printf '[^']*'/g, '')).not.toContain("'")
  })
})

describe('the marks main reads from the tab\'s output', () => {
  it('each mark, whole in one chunk, is read once and in the order it stands', () => {
    expect(tmuxMarkScanner()(`a${TMUX_ATTACHED_OSC}b`)).toEqual(['attached'])
    expect(tmuxMarkScanner()(`a${TMUX_NONE_OSC}b`)).toEqual(['none'])
    expect(tmuxMarkScanner()(`${TMUX_ATTACHED_OSC}${TMUX_ATTACHED_OSC}${TMUX_NONE_OSC}`)).toEqual(['attached', 'attached', 'none'])
    expect(tmuxMarkScanner()(`${TMUX_NONE_OSC}x${TMUX_ATTACHED_OSC}`)).toEqual(['none', 'attached'])
  })

  it('a mark cut at any point across two chunks is read once, whichever chunk holds its end', () => {
    for (const [osc, mark] of [[TMUX_ATTACHED_OSC, 'attached'], [TMUX_NONE_OSC, 'none']] as const) {
      for (let cut = 1; cut < osc.length; cut++) {
        const scan = tmuxMarkScanner()
        const got = [...scan(`out${osc.slice(0, cut)}`), ...scan(`${osc.slice(cut)}more`)]
        expect(got, `${mark} cut at ${cut}`).toEqual([mark])
      }
    }
  })

  it('a mark across three chunks is read, and the bytes kept for the next chunk never read a mark twice', () => {
    const scan = tmuxMarkScanner()
    const osc = TMUX_NONE_OSC
    expect([...scan(osc.slice(0, 3)), ...scan(osc.slice(3, 9)), ...scan(osc.slice(9))]).toEqual(['none'])
    // The chunk after the mark carries what the mark left behind, and finds nothing in it.
    expect(scan('x')).toEqual([])
    expect(scan(TMUX_ATTACHED_OSC.slice(0, 5))).toEqual([])
    const whole = tmuxMarkScanner()
    expect([...whole(TMUX_NONE_OSC), ...whole('a'), ...whole('b')]).toEqual(['none'])
  })

  it('output that merely holds the first bytes of a mark, or another private sequence, is no mark', () => {
    const scan = tmuxMarkScanner()
    expect(scan('\x1b]7770;something-else\x07\x1b]7770;')).toEqual([])
    expect(scan(TMUX_ATTACHED_OSC.slice(0, -1))).toEqual([])
    expect(scan(TMUX_NONE_OSC.slice(0, -1))).toEqual([])
    expect(scan('plain text')).toEqual([])
    expect(TMUX_ATTACHED_MARK).not.toBe(TMUX_NONE_MARK)
  })
})

describe('the launch table: each shape with the step, and without it', () => {
  const sid = 'tab-1'
  const folder = `/home/dev/.aicc/${LINUX.did}/sessions/rm01`

  it('a login shell of the sh family: the step first in its -c text, the name its first argument after the program', () => {
    const spec = remoteLaunchSpec(LINUX, CLI, {}, '~', 100, 30, undefined, undefined, undefined, sid)
    expect(spec.argv).toEqual(['/bin/bash', '-il', '-c', `${TMUX_REATTACH_STEP}; ${PLAIN_WRAPPER}`, CLI.program, sid, ...CLI.args])
  })

  it('with the clipboard stand-in: the step first, then the stand-in\'s own wrapper, its folder after the name', () => {
    const cli = { ...CLI, pictures: 'programs' as const }
    const spec = remoteLaunchSpec(LINUX, cli, {}, '~', 100, 30, folder, undefined, undefined, sid)
    expect(spec.argv).toEqual(['/bin/bash', '-il', '-c', `${TMUX_REATTACH_STEP}; ${CLIP_STAND_IN_WRAPPER}`, CLI.program, sid, `${folder}/bin`, ...CLI.args])
    // Without the step it is the stand-in's launch as it was.
    expect(remoteLaunchSpec(LINUX, cli, {}, '~', 100, 30, folder).argv).toEqual(['/bin/bash', '-il', '-c', CLIP_STAND_IN_WRAPPER, CLI.program, `${folder}/bin`, ...CLI.args])
  })

  it('with a post-connect command: the step first; the command and the CLI follow it, so an attach runs neither', () => {
    const spec = remoteLaunchSpec(LINUX, CLI, {}, '~', 100, 30, folder, { command: 'cd /srv && make env', name: 'Claude Code' }, undefined, sid)
    expect(spec.argv.slice(0, 4)).toEqual(['/bin/bash', '-il', '-c', `${TMUX_REATTACH_STEP}; ${POST_CONNECT_CLI_WRAPPER}`])
    // $0 stays the shell the wrapper's own function starts; the name is the first argument, consumed by the step.
    expect(spec.argv.slice(4, 6)).toEqual(['/bin/bash', sid])
    expect(spec.argv.slice(-CLI.args.length - 1)).toEqual([CLI.program, ...CLI.args])
    expect(spec.env.AICC_POST_CONNECT).toBe('cd /srv && make env')
  })

  it('a login shell outside the sh family: the machine\'s sh runs the step, then starts the program as it started', () => {
    const spec = remoteLaunchSpec(FISH, CLI, {}, '~', 100, 30, undefined, undefined, undefined, sid)
    expect(spec.argv).toEqual(['/bin/sh', '-c', `${TMUX_REATTACH_STEP}; ${PLAIN_WRAPPER}`, CLI.program, sid, ...CLI.args])
    expect(remoteLaunchSpec(FISH, CLI, {}, '~', 100, 30).argv).toEqual([CLI.program, ...CLI.args])
  })

  it('without a name, every shape\'s launch is what it was', () => {
    expect(remoteLaunchSpec(LINUX, CLI, {}, '~', 100, 30).argv).toEqual(['/bin/bash', '-il', '-c', PLAIN_WRAPPER, CLI.program, ...CLI.args])
    const withCommand = remoteLaunchSpec(LINUX, CLI, {}, '~', 100, 30, folder, { command: 'cd /srv', name: 'Claude Code' })
    expect(withCommand.argv[3]).toBe(POST_CONNECT_CLI_WRAPPER)
  })

  it('the environment and the folder are the launch\'s own, step or none', () => {
    const a = remoteLaunchSpec(LINUX, CLI, { TERM_X: '1' }, '~/work', 100, 30)
    const b = remoteLaunchSpec(LINUX, CLI, { TERM_X: '1' }, '~/work', 100, 30, undefined, undefined, undefined, sid)
    expect(b.env).toEqual(a.env)
    expect(b.cwd).toBe(a.cwd)
  })

  it('a name outside the gate is refused before it reaches an argument', () => {
    for (const bad of ['', 'a b', 'a;b', '=ccc-x', 'x'.repeat(129), '$(x)']) {
      expect(() => remoteLaunchSpec(LINUX, CLI, {}, '~', 100, 30, undefined, undefined, undefined, bad), JSON.stringify(bad)).toThrow(/tmux session name/)
    }
  })

  it('a Windows machine has no tmux: a step is refused there', () => {
    expect(() => remoteLaunchSpec(WINDOWS, { program: 'C:\\x\\claude.exe', args: [], env: {} }, {}, '~', 100, 30, undefined, undefined, undefined, sid)).toThrow(/no tmux/)
  })
})
