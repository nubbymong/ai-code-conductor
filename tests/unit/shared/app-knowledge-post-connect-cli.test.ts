/**
 * 2.1.3-beta.26 (planning #486, its review fix round): what the user-facing
 * text says about a Claude Code or Codex tab's post-connect command through
 * the session helper.
 *
 * - MINOR: a command whose last step fails, even for a harmless reason,
 *   starts no assistant through the helper, and Restart runs it again, where
 *   the usual path asks whether to launch anyway. The tab's own line says to
 *   end such a command with `; true` (route-post-connect-cli.test.ts pins
 *   it, post-connect-sh.test.ts runs it), and so do a known issue, the
 *   Machines section, the Settings switch text and the tip.
 * - NIT: the Machines page's route line for a sudo password or a login shell
 *   outside the sh family says what a Codex session does there (it has no usual
 *   path: it starts nothing and says what to change).
 */
import { describe, it, expect } from 'vitest'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { REMOTE_ROUTE_POINTS, REMOTE_SWITCH_TEXT } from '../../../src/shared/remote-machines'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'

const body = (id: string): string => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
const issue = (start: string): string | undefined => body('known-issues').split('\n\n').find((p) => p.startsWith(start))

describe('a post-connect command that fails for a harmless reason (planning #486, review MINOR)', () => {
  it('a known issue says the assistant does not start, that Restart fails the same way, what the usual path does, and the workaround', () => {
    const text = issue('Remote sessions through the session helper (preview): in a Claude Code or Codex session through the helper, an After connecting, run command whose last step fails')
    expect(text, 'the known issue').toBeTruthy()
    expect(text).toContain('starts no assistant')
    expect(text).toContain('Restart runs the command again, so it fails the same way')
    expect(text).toContain('The usual SSH path asks instead whether to start Claude Code anyway')
    expect(text).toContain('Workaround: end the command with ; true in the config')
  })

  it('the Machines section, the Settings switch text, the route line and the tip each give the same workaround', () => {
    expect(body('machines')).toContain('A command that can fail for a harmless reason should end with ; true, so the assistant starts all the same (see Known issues).')
    expect(REMOTE_SWITCH_TEXT).toContain('Claude Code is not started and the tab leaves you at your shell there (end a command that can fail for a harmless reason with ; true).')
    expect(REMOTE_ROUTE_POINTS[0]).toContain('the tab leaves you at your shell there (end a command that can fail for a harmless reason with ; true).')
    const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.terminal-only-ssh')
    expect(tip?.variants.primary.body).toContain('(end a command that can fail for a harmless reason with **; true**)')
  })
})

describe('the Machines page names what a Codex session does where a post-connect command keeps the usual path (planning #486, review NIT)', () => {
  // planning #488's review: a saved sudo password no longer stops a Codex
  // session; one whose command calls no sudo by name goes through the helper
  // all the same (route.ts: a helper-only tab is exempt from sudoNotByName).
  it('a login shell outside the sh family: a Codex session starts nothing and says what to change; with a sudo not called by name it goes through the helper all the same', () => {
    const line = REMOTE_ROUTE_POINTS.find((p) => p.includes('Any tab\'s post-connect command keeps the usual SSH path'))
    expect(line).toContain('A Codex session, which has no usual path, starts nothing on a shell outside the sh family and says what to change; with a sudo not called by name it goes through the helper all the same, and that sudo asks in the terminal.')
    expect(line).not.toContain('then starts nothing')
  })
})
