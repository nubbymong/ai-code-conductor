/**
 * 2.1.3-beta.26: what the user-facing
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
import { REMOTE_ROUTE_POINTS } from '../../../src/shared/remote-machines'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'

const body = (id: string): string => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
const issue = (start: string): string | undefined => body('known-issues').split('\n\n').find((p) => p.startsWith(start))

describe('a post-connect command on fish, csh or tcsh: what is not as the sh family has it (LEG39 PR 2, review round 1)', () => {
  const text = issue('An After connecting command on fish, csh or tcsh')

  

  it('the pages that say a stopped command leaves you at your shell name the one exception', () => {
    const points = REMOTE_ROUTE_POINTS.join('\n')
    expect(points).toContain('the tab leaves you at your shell there')
    expect(points).toContain('Debian\'s own csh package (the Berkeley csh, not tcsh), a builtin that fails in the command or a Ctrl-C ends the tab instead')
    expect(body('sessions')).toContain('Debian\'s own csh package, the Berkeley csh, is the exception')
  })
})



describe('the Machines page names what a post-connect command does on each kind of login shell', () => {
  // A saved sudo password no longer stops a Codex
  // session. 2.1.3-beta.38 (the remote cutover): nor any tab: a sudo not
  // called by name goes through the helper all the same for every tab.
  // 2.1.3-beta.39 (lane LEG39, PR 2): a login shell outside the sh family runs the command through the helper (no usual path, no Codex refusal).
  it('a login shell outside the sh family: the command runs there for every tab, in fish, csh and tcsh as that shell reads it and in any other through the machine\'s sh; a sudo not called by name asks in the terminal, for every tab', () => {
    const line = REMOTE_ROUTE_POINTS.find((p) => p.includes('Any tab\'s post-connect command runs in its machine\'s login shell too'))
    expect(line).toContain('fish, csh and tcsh run it as that shell reads it, and any other login shell outside the sh family (bash, zsh, sh, dash, ksh, mksh, ash and yash are in it; nu and xonsh are not) runs it through the machine\'s own sh; a sudo on fish, csh or tcsh asks in the terminal.')
    expect(line).toContain('a sudo that asks after that, or one the command does not call by that name (inside a script, or by its full path (/usr/bin/sudo)), asks in the terminal.')
    expect(line).not.toContain('keeps the usual SSH path')
    expect(line).not.toContain('then starts nothing')
  })
})

describe('a post-connect command that fails for a harmless reason', () => {
  it('the Machines section says the assistant does not start, that Restart tries again, and the way round', () => {
    expect(body('machines')).toContain('Where it fails or you stop it, the assistant is not started, and Restart tries again; add ; true to a command that can fail for a harmless reason.')
  })

  it('the route line and the tip give the same way round', () => {
    expect(REMOTE_ROUTE_POINTS[0]).toContain('the tab leaves you at your shell there (end a command that can fail for a harmless reason with ; true).')
    const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.terminal-only-ssh')
    expect(tip?.variants.primary.body).toContain('End a command that can fail for a harmless reason with `; true`.')
  })
})
