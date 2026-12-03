// 2.1.3-beta.26 (planning #489): the surfaces a user reads say what the route
// does on a machine whose logind ends your processes when you log out, or gave
// the Check no answer (src/main/remote-helper/route.ts): an SSH Persistent tab
// goes through the helper there, not kept (no re-attach), and its next start
// carries on its conversation; every tab there lasts as long as its
// connection. Only a machine last checked before logind was read keeps such
// tabs on the usual SSH path. Before planning #489 each surface said SSH
// Persistent went through the helper ONLY where logind does not end your
// processes. The gap ships with a workaround, so it is a known issue.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { REMOTE_SWITCH_TEXT, REMOTE_ROUTE_POINTS } from '../../../src/shared/remote-machines'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\s+/g, ' ')
const body = (id: string): string => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body)
const EM_DASH = String.fromCharCode(0x2014)
const KNOWN = 'Remote sessions through the session helper (preview): on a Linux machine whose logind ends your processes when you log out (KillUserProcesses), or whose logind gave the Check no answer,'

describe('SSH Persistent where logind ends your processes at logout: what the surfaces say (planning #489)', () => {
  it('the Feature Guide: through the helper too, not kept there, its next start carrying on; only an older Check keeps the usual path', () => {
    const m = body('machines')
    expect(m).toContain('An SSH Persistent tab (the default for a config that never chose a Connection) goes through the helper too. On a machine whose last Check read that logind does not end your processes when you log out, it is kept there until you end it:')
    expect(m).toContain('On a machine whose logind ends your processes when you log out, or gave the Check no answer, it is not kept (no re-attach; the machine\'s card says so): its session ends when you close the tab, quit the app or lose the connection, and its next start carries on with the conversation it was on (see Known issues).')
    expect(m).toContain('A machine last checked by an older version of the app, which did not read logind, keeps such tabs on the usual SSH path until you press Check.')
    expect(m).not.toContain('goes through the helper only on a machine whose last Check read that logind does not end your processes')
  })

  it('a known issue names the gap and its workaround: KillUserProcesses=no or KillExcludeUsers, UsePAM yes where logind gave no answer', () => {
    const k = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body.split('\n\n').map(flat).find((p) => p.startsWith(KNOWN))
    expect(k).toBeDefined()
    expect(k).toContain('a tab through the helper lasts only as long as its connection: an SSH Persistent tab there is not kept (no re-attach)')
    expect(k).toContain('Its next start carries on with the conversation it was on, but not with what was running in it.')
    expect(k).toContain('Turning linger on for your user does not change this.')
    expect(k).toContain('Workaround: ask that machine\'s administrator to set KillUserProcesses=no in its logind settings, or to add your user to KillExcludeUsers, then press Check on the Machines page')
    expect(k).toContain('ask instead for the machine\'s ssh server to make each login a logind session (UsePAM yes in its sshd settings), then press Check.')
    expect(k).not.toContain(EM_DASH)
  })

  it('the Settings switch text and How remote tabs work say it is not kept there, and how it ends', () => {
    const sw = flat(REMOTE_SWITCH_TEXT)
    expect(sw).toContain('An SSH Persistent tab (the default for a config that never chose a Connection) runs through the helper too. On a machine whose logind does not end your processes when you log out, it is kept there until you end it:')
    expect(sw).toContain('On a machine whose logind ends them, or gave the Check no answer, it is not kept (its card says so): it ends when you close it, quit or lose the connection, and its next start carries on with its conversation.')
    expect(sw).not.toContain('runs through the helper too, on a machine whose logind does not end your processes when you log out, and is kept there')
    const points = REMOTE_ROUTE_POINTS.map(flat).join(' ')
    expect(points).toContain('Not on a machine whose logind ends your processes when you log out, or gave the Check no answer (its card says SSH Persistent tabs are not kept there): it ends as an SSH tab does, and its next start carries on with its conversation.')
    expect(sw + points).not.toContain(EM_DASH)
  })

  it('the tip and the user guide say the same', () => {
    const tip = flat(TIPS_LIBRARY.find((t) => t.id === 'tip.remote-sessions-helper')!.variants.primary.body)
    expect(tip).toContain('Where the machine\'s card says SSH Persistent tabs are **not kept** (its logind ends your processes when you log out), such a tab still goes through the helper, ends with its tab or its connection, and its next start carries on with its conversation.')
    expect(tip).not.toContain(EM_DASH)
    const guide = flat(readFileSync(resolve(ROOT, 'docs/USER_GUIDE.md'), 'utf8'))
    expect(guide).toContain('**SSH Persistent where logind ends your processes at logout.**')
    expect(guide).toContain('the machine\'s card says SSH Persistent tabs are not kept (no re-attach): the tab\'s session ends when you close it, quit the app or lose the connection, and its next start carries on with the conversation it was on.')
    expect(guide).toContain('ask the machine\'s administrator to set `KillUserProcesses=no` in its logind settings, or to add your user to `KillExcludeUsers`, then press Check.')
    expect(guide).toContain('(`UsePAM yes` in its sshd settings)')
  })
})
