/**
 * 2.1.3-beta.42 (lane PARI42, PR 6, D14, D42): the status line of a Claude Code tab on a machine carries the effort level and the
 * fast mode the CLI posts, as the local line does (providers/claude/statusline.ts). The effort word shows on the strip's pill and
 * the fast mode as the sidebar card's bolt, both on every status, so a /effort or a fast-mode change made in the session reaches the
 * tab at the next status and not only at a hook event. The status is untrusted input from a machine: the effort is kept only when it
 * is one of the words the app knows, the fast mode only when it is true or false; anything else is dropped, and the field stays out.
 */
import { describe, it, expect } from 'vitest'
import { CLAUDE_STATUS_KEEP, claudeRemoteStatusLine } from '../../../src/main/providers/claude/remote-launch'
import { CLAUDE_RECORDED_STATUS, cutToKeep } from '../../wp1/remote-parity-drivers'

const lineOf = (over: Record<string, unknown>) => claudeRemoteStatusLine(cutToKeep({ ...CLAUDE_RECORDED_STATUS, ...over }, CLAUDE_STATUS_KEEP))

describe('D14 and D42: the effort level and the fast mode of a status', () => {
  it('the keep list carries both fields, and nothing else of the effort object', () => {
    expect(CLAUDE_STATUS_KEEP).toContain('effort.level')
    expect(CLAUDE_STATUS_KEEP).toContain('fast_mode')
    const cut = cutToKeep({ ...CLAUDE_RECORDED_STATUS, effort: { level: 'high', secret: 'x' } }, CLAUDE_STATUS_KEEP)
    expect(cut.effort).toEqual({ level: 'high' })
  })

  it('the recorded status gives the effort level and the fast mode on its line', () => {
    const line = lineOf({})
    expect(line?.effortLevel).toBe('high')
    expect(line?.fastMode).toBe(true)
  })

  it('each effort word the app knows is kept', () => {
    for (const w of ['low', 'medium', 'high', 'xhigh', 'max', 'ultracode']) expect(lineOf({ effort: { level: w } })?.effortLevel, w).toBe(w)
  })

  it('a word the app does not know, or anything but a word, is dropped; the rest of the line stays', () => {
    for (const bad of ['extreme', 'HIGH', '', ' high', 'high\n', 'x'.repeat(5000), 7, null, true, ['high'], { level: 'high' }]) {
      const line = lineOf({ effort: { level: bad } })
      expect(line, JSON.stringify(bad)).not.toBeNull()
      expect(line, JSON.stringify(bad)).not.toHaveProperty('effortLevel')
      expect(line?.model).toBeTruthy()
    }
    expect(lineOf({ effort: 'high' })).not.toHaveProperty('effortLevel')
    expect(lineOf({ effort: undefined })).not.toHaveProperty('effortLevel')
  })

  it('the fast mode is true or false; any other value is dropped', () => {
    expect(lineOf({ fast_mode: true })?.fastMode).toBe(true)
    expect(lineOf({ fast_mode: false })?.fastMode).toBe(false)
    for (const bad of ['true', 'false', 1, 0, null, {}, []]) expect(lineOf({ fast_mode: bad }), JSON.stringify(bad)).not.toHaveProperty('fastMode')
    expect(lineOf({ fast_mode: undefined })).not.toHaveProperty('fastMode')
  })
})
