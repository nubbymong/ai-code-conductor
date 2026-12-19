/**
 * The ender's frozen text, pinned (2.1.3-beta.38 made the copies, equal to the
 * old session code's; 2.1.3-beta.40, lane LEG39, PR 6, deleted that code and
 * its builders, and with them the half of this file that compared the two).
 * What the comparison covered is pinned here as literals and as one digest of
 * the whole matrix the comparison walked (nine ids, six runtimes, three
 * nonces), so the ender's line cannot drift: it is the line an update runs on
 * a machine an older build left a session on, and a changed byte there is a
 * changed command on someone's host.
 */
import { createHash } from 'node:crypto'
import { describe, it, expect } from 'vitest'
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

describe('the frozen builders, where the old code and they were equal', () => {
  it('safeSid names the same session for each id', () => {
    expect(IDS.map((id) => safeSid(id))).toEqual(['tab-l1-left', 'a', 'x_rm_-rf__', 'it_s', '__id_', '_id_', '_', '______etc', 'a_b_c'])
  })

  it('the sudo sentinel prefix, and what reads as the sentinel', () => {
    expect(END_SUDO_SENTINEL_PREFIX).toBe('CCC_END_SUDO_NEEDED')
    const read = ['x\nCCC_END_SUDO_NEEDED_abcdef12\n', 'CCC_END_SUDO_NEEDED_abcdef123', 'nothing', 'CCC_END_SUDO_NEEDED abcdef12'].map((out) => endSudoSentinelIn(out, 'abcdef12'))
    expect(read).toEqual([true, false, false, false])
  })

  it('the whole matrix of lines the comparison walked is unchanged (one digest)', () => {
    const lines: string[] = []
    for (const id of IDS) {
      lines.push(tmuxKillCommand(id), sessionCleanupCommand(id), windowsCleanupCommand(id))
      for (const runtime of RUNTIMES) for (const sudoProbeNonce of NONCES) {
        lines.push(containerKillCommand(id, runtime, sudoProbeNonce ? { sudoProbeNonce } : undefined))
      }
    }
    expect(createHash('sha256').update(JSON.stringify(lines)).digest('hex')).toBe('7f327e3258c9a8392f0fb308a9a5af34b455fedcbb4263bbe2378c380ed60103')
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
