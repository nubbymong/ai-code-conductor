/**
 * The ender's frozen builders equal the old session code's (2.1.3-beta.38).
 * The ONLY file that imports the old builders: when beta.39 deletes that
 * code, the parity half goes with it and the pinned text below stays, so
 * the copies cannot drift either way.
 */
import { describe, it, expect } from 'vitest'
import {
  END_SUDO_SENTINEL_PREFIX as OLD_PREFIX,
  buildContainerKillCommand,
  buildRemoteSessionCleanupCommand,
  buildRemoteTmuxKillCommand,
  buildWindowsRemoteSessionCleanupCommand,
  parseEndSudoSentinel,
} from '../../../src/main/providers/claude/ssh-shim'
import { safeSid as oldSafeSid } from '../../../src/main/ssh-tmux'
import {
  END_SUDO_SENTINEL_PREFIX,
  containerKillCommand,
  endSudoSentinelIn,
  safeSid,
  sessionCleanupCommand,
  tmuxKillCommand,
  windowsCleanupCommand,
} from '../../../src/main/upgrade/end-left-tmux'
import type { SshRuntime } from '../../../src/shared/types'

const IDS = ['tab-l1-left', 'a', 'x;rm -rf ~', "it's", '$(id)', '`id`', 'é', '../../etc', 'a b\nc']
const RUNTIMES: Array<SshRuntime | undefined> = [
  undefined,
  { type: 'host' },
  { type: 'container', engine: 'docker', container: 'web', mode: 'exec' },
  { type: 'container', engine: 'podman', container: 'db', mode: 'exec', sudo: true },
  { type: 'container', engine: 'docker', container: 'bad name', mode: 'exec' },
  { type: 'container', engine: 'docker', container: ' web ', mode: 'exec', sudo: true },
]
const NONCES = [undefined, 'abcdef12', 'NOT-A-NONCE']

describe('the frozen builders equal the old code\'s', () => {
  it.each(IDS)('id %j: safeSid, the tmux kill, both clean-ups', (id) => {
    expect(safeSid(id)).toBe(oldSafeSid(id))
    expect(tmuxKillCommand(id)).toBe(buildRemoteTmuxKillCommand(id))
    expect(sessionCleanupCommand(id)).toBe(buildRemoteSessionCleanupCommand(id))
    expect(windowsCleanupCommand(id)).toBe(buildWindowsRemoteSessionCleanupCommand(id))
  })

  it('the container kill, with no sudo password held (the only form the ender runs)', () => {
    for (const id of IDS) for (const runtime of RUNTIMES) for (const sudoProbeNonce of NONCES) {
      expect(containerKillCommand(id, runtime, sudoProbeNonce ? { sudoProbeNonce } : undefined), `${id} ${JSON.stringify(runtime)} ${sudoProbeNonce}`)
        .toBe(buildContainerKillCommand(id, runtime, { hasSudoPassword: false, ...(sudoProbeNonce ? { sudoProbeNonce } : {}) }))
    }
  })

  it('the sudo sentinel', () => {
    expect(END_SUDO_SENTINEL_PREFIX).toBe(OLD_PREFIX)
    for (const out of ['x\nCCC_END_SUDO_NEEDED_abcdef12\n', 'CCC_END_SUDO_NEEDED_abcdef123', 'nothing', 'CCC_END_SUDO_NEEDED abcdef12']) {
      expect(endSudoSentinelIn(out, 'abcdef12'), out).toBe(parseEndSudoSentinel(out, 'abcdef12'))
    }
  })
})

describe('the frozen text, pinned (it outlives the old code)', () => {
  it('the tmux kill', () => {
    expect(tmuxKillCommand('x;rm -rf ~')).toBe(
      "tmux kill-session -t '=ccc-x_rm_-rf__' 2>/dev/null; /opt/homebrew/bin/tmux kill-session -t '=ccc-x_rm_-rf__' 2>/dev/null; /usr/local/bin/tmux kill-session -t '=ccc-x_rm_-rf__' 2>/dev/null; /usr/bin/tmux kill-session -t '=ccc-x_rm_-rf__' 2>/dev/null; \"$HOME/.claude/bin/tmux\" kill-session -t '=ccc-x_rm_-rf__' 2>/dev/null; "
      + 'rm -f ~/.claude/settings-x_rm_-rf__.json ~/.claude/mcp-x_rm_-rf__.json ~/.claude/ccc-status-x_rm_-rf__.url ~/.claude/ccc-attn-x_rm_-rf__.key ~/.claude/ccc-attn-x_rm_-rf__.up 2>/dev/null; true',
    )
  })

  it('the POSIX clean-up', () => {
    expect(sessionCleanupCommand('s1')).toBe('rm -f ~/.claude/settings-s1.json ~/.claude/mcp-s1.json ~/.claude/ccc-status-s1.url ~/.claude/ccc-attn-s1.key ~/.claude/ccc-attn-s1.up\n')
  })

  it('the Windows clean-up', () => {
    const program = "const fs=require('fs'),path=require('path'),os=require('os');const claudeDir=path.join(os.homedir(),'.claude');for(const name of ['settings-s1.json','mcp-s1.json','ccc-status-s1.url']){try{fs.rmSync(path.join(claudeDir,name),{force:true})}catch{}}"
    expect(windowsCleanupCommand('s1')).toBe(`powershell -NoProfile -NonInteractive -Command "[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(program, 'utf-8').toString('base64')}'))|node"`)
  })

  it('the container kill with sudo and its probe', () => {
    const got = containerKillCommand('s1', { type: 'container', engine: 'docker', container: 'web', mode: 'exec', sudo: true }, { sudoProbeNonce: 'abcdef12' })
    expect(got.startsWith("sh -c 'sudo -n docker --version >/dev/null 2>&1' || printf '\\n%s_%s\\n' CCC_END_SUDO_NEEDED abcdef12; sudo -n docker exec web sh -c '")).toBe(true)
    expect(got.endsWith("' 2>/dev/null; true")).toBe(true)
    expect(got).toContain('/settings-s1\\.json')
    expect(got).not.toContain('sudo -S')
  })
})
