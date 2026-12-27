/**
 * The ender's frozen text, pinned (2.1.3-beta.38 made the copy of the old
 * session code's; 2.1.3-beta.40, lane LEG39, PR 6, deleted that code, and with
 * it the half of this file that compared the two). The kill line is pinned as
 * a literal and as one digest of the ids the comparison walked, so it cannot
 * drift: a changed byte there is a changed command on someone's host.
 */
import { createHash } from 'node:crypto'
import { describe, it, expect } from 'vitest'
import { safeSid, tmuxKillCommand } from '../../../src/main/upgrade/end-left-tmux'

const IDS = ['tab-l1-left', 'a', 'x;rm -rf ~', "it's", '$(id)', '`id`', 'é', '../../etc', 'a b\nc']

describe('the frozen builders', () => {
  it('safeSid names the same session for each id', () => {
    expect(IDS.map((id) => safeSid(id))).toEqual(['tab-l1-left', 'a', 'x_rm_-rf__', 'it_s', '__id_', '_id_', '_', '______etc', 'a_b_c'])
  })

  it('the whole list of lines is unchanged (one digest)', () => {
    const lines = IDS.map((id) => tmuxKillCommand(id))
    expect(createHash('sha256').update(JSON.stringify(lines)).digest('hex')).toBe('b2b3c8edba1912ed8d94f4f6a4f1e554781ba2a3b444f2dd414c2cdc138f23db')
  })
})

describe('the frozen text, pinned (it outlives the old code)', () => {
  it('the tmux kill', () => {
    expect(tmuxKillCommand('x;rm -rf ~')).toBe(
      "tmux kill-session -t '=ccc-x_rm_-rf__' 2>/dev/null; /opt/homebrew/bin/tmux kill-session -t '=ccc-x_rm_-rf__' 2>/dev/null; /usr/local/bin/tmux kill-session -t '=ccc-x_rm_-rf__' 2>/dev/null; /usr/bin/tmux kill-session -t '=ccc-x_rm_-rf__' 2>/dev/null; \"$HOME/.claude/bin/tmux\" kill-session -t '=ccc-x_rm_-rf__' 2>/dev/null; "
      + 'rm -f ~/.claude/settings-x_rm_-rf__.json ~/.claude/mcp-x_rm_-rf__.json ~/.claude/ccc-status-x_rm_-rf__.url ~/.claude/ccc-attn-x_rm_-rf__.key ~/.claude/ccc-attn-x_rm_-rf__.up 2>/dev/null; true',
    )
  })
})
