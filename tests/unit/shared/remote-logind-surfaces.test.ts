// 2.1.3-beta.26: the surfaces a user reads say what the route
// does on a machine whose logind ends your processes when you log out
// (src/main/remote-helper/route.ts): an SSH Persistent tab goes through the
// helper there, not kept (no re-attach), and its next start carries on its
// conversation; every tab there lasts as long as its connection. Before,
// each surface said SSH Persistent went through the helper ONLY
// where logind does not end your processes. The gap ships with a workaround,
// so it is a known issue.
//
// A machine whose logind gave the Check no answer
// kept SSH Persistent on the usual SSH path (a Codex session there was not
// kept); from 2.1.3-beta.38 (the remote cutover) every SSH Persistent tab there
// goes through the helper not kept. The Check reads logind's own settings, not
// the ssh login's session, so no surface names an sshd setting (UsePAM) as a
// workaround.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { REMOTE_ROUTE_POINTS } from '../../../src/shared/remote-machines'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\s+/g, ' ')
const body = (id: string): string => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body)
const EM_DASH = String.fromCharCode(0x2014)
const KNOWN = 'Remote sessions through the session helper (preview): on a Linux machine whose logind ends your processes when you log out (KillUserProcesses),'

describe('SSH Persistent where logind ends your processes at logout: what the surfaces say', () => {
  it('the Feature Guide: through the helper too, not kept there, its next start carrying on; only an older Check keeps the usual path', () => {
    const m = body('machines')
    expect(m).toContain('An SSH Persistent tab (one whose config has Persistent on, the default) goes through the helper too. On a machine whose last Check read that logind does not end your processes when you log out, it is kept there until you end it:')
    // 2.1.3-beta.32 (lane L10): the Machines page as cards with a right bar (lane L6)
    expect(m).toContain('On a machine whose logind ends your processes when you log out, it is not kept (no re-attach; the machine\'s bar says so under Connection, and so do the tab\'s SSH pill in its header and its config\'s SSH Persistent chip when you point at them): its session ends when you close the tab, quit the app or lose the connection, and its next start carries on with the conversation it was on, by that conversation\'s own id, never another tab\'s in the same folder and never just the newest one there: a tab with no conversation of its own to carry on with begins a new conversation and says Conversation not found, with Pick one, except a tab the app heard begin its conversation and that sent no message in it, which starts anew with no word, since nothing is lost.')
    // 2.1.3-beta.38 (the remote cutover, ADR-046): no answer goes through the helper not kept; an older Check starts nothing.
    expect(m).toContain('On a Linux machine whose logind gave the Check no answer (no loginctl there, or no logind), it goes through the helper not kept, as a Codex session there does, and its tab says Not kept (see Known issues).')
    expect(m).toContain('A machine last checked by an older version of the app, which did not read logind, starts no such tab until you press Check: the tab says Not checked, with Check.')
    expect(m).not.toContain('goes through the helper only on a machine whose last Check read that logind does not end your processes')
  })

  it('a known issue names the gap and its workaround: KillUserProcesses=no or KillExcludeUsers; where logind gave no answer, every SSH Persistent tab not kept, and no sshd setting', () => {
    const k = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body.split('\n\n').map(flat).find((p) => p.startsWith(KNOWN))
    expect(k).toBeDefined()
    expect(k).toContain('a tab through the helper lasts only as long as its connection: an SSH Persistent tab there is not kept (no re-attach)')
    expect(k).toContain('Its next start carries on with the conversation it was on, but not with what was running in it.')
    expect(k).toContain('Turning linger on for your user does not change this.')
    expect(k).toContain('Workaround: ask that machine\'s administrator to set KillUserProcesses=no in its logind settings, or to add your user to KillExcludeUsers, then press Check on the Machines page')
    // 2.1.3-beta.38 fix round (the remote cutover's review, MAJOR): no tab
    // there keeps the usual SSH path any longer, as the Not kept entry says.
    expect(k).toContain('On a machine whose logind gave the Check no answer (no loginctl there, or no logind, as on one that does not run systemd), an SSH Persistent tab goes through the helper not kept, a Claude Code tab and a Codex session alike, and its tab says Not kept:')
    expect(k).toContain('The Check reads logind\'s own settings, so no setting of the machine\'s ssh server changes that answer (see the Not kept entry below for its workaround).')
    expect(k).not.toContain('keep the usual SSH path')
    expect(k).not.toContain('where tmux keeps them')
    expect(k).not.toContain(EM_DASH)
  })

  // 2.1.3-beta.38 (the remote cutover): the Settings switch text went with
  // the switch; where logind gave no answer a tab goes through the helper
  // not kept, and where no Check of this build read it, nothing starts.
  it('How remote tabs work says it is not kept there, and how it ends', () => {
    const points = REMOTE_ROUTE_POINTS.map(flat).join(' ')
    expect(points).toContain('Not on a machine whose logind ends your processes when you log out (its card says SSH Persistent tabs are not kept there): it ends when you close it, quit or lose the connection, and its next start carries on with its conversation. On one whose logind gave the Check no answer, it goes through the helper not kept; on one whose logind no Check of this build read, it starts nothing until you press Check.')
    expect(points).not.toContain(EM_DASH)
  })

  it('the tip and the user guide say the same', () => {
    const tip = flat(TIPS_LIBRARY.find((t) => t.id === 'tip.remote-sessions-helper')!.variants.primary.body)
    // 2.1.3-beta.30 (lane L9 fix round, 7 Dec 2026): the tip names a Windows
    // machine's reason beside a Linux machine's (beta30-release-copy.test.ts).
    // 2.1.3-beta.32 (lane L10): the Machines page as cards with a right bar (lane L6)
    expect(tip).toContain('Where the machine\'s bar reads **Off** for SSH Persistent, under **Connection** (a Linux machine whose logind ends your processes when you log out, or a Windows machine that ends a session when its connection closes), such a tab still goes through the helper, ends with its tab or its connection, and its next start carries on with its conversation.')
    expect(tip).not.toContain(EM_DASH)
    const guide = flat(readFileSync(resolve(ROOT, 'docs/USER_GUIDE.md'), 'utf8'))
    expect(guide).toContain('**SSH Persistent where logind ends your processes at logout.**')
    // 2.1.3-beta.32 (lane L10): the Machines page as cards with a right bar (lane L6)
    expect(guide).toContain('the machine\'s bar says SSH Persistent tabs are not kept there, under Connection (no re-attach), as do the tab\'s SSH pill and its config\'s SSH Persistent chip when you point at them: the tab\'s session ends when you close it, quit the app or lose the connection, and its next start carries on with the conversation it was on, by that conversation\'s own id, never another tab\'s in the same folder and never just the newest one there; a tab with no conversation of its own to carry on with begins a new conversation and says Conversation not found, with Pick one, except a tab the app heard begin its conversation and that sent no message in it, which starts anew with no word, since nothing is lost.')
    expect(guide).toContain('ask the machine\'s administrator to set `KillUserProcesses=no` in its logind settings, or to add your user to `KillExcludeUsers`, then press Check.')
    expect(guide).toContain('On a Linux machine where the Check got no answer from logind (no loginctl there, or no logind), SSH Persistent tabs go through the helper not kept, as a Codex session there does, and the tab says *Not kept* (before 2.1.3-beta.38 they took the usual SSH path, where tmux kept them); the Check reads logind\'s own settings, so no setting of the machine\'s ssh server changes that answer.')
  })

  // The Check reads the logind manager's own
  // settings (scripts.ts LOGIND_READS: show-session with no session named),
  // so an sshd's UsePAM changes nothing it reads, and the CI job's UsePAM no
  // sshd read `off`. No surface may offer it as a workaround, or name an ssh
  // login that is no logind session as why a Check got no answer.
  it('no surface names UsePAM, or a login that is no logind session, as a cause or a workaround', () => {
    const texts: Array<[string, string]> = [
      ['the Feature Guide', APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).join(' ')],
      ['How remote tabs work', REMOTE_ROUTE_POINTS.map(flat).join(' ')],
      ['the tips', TIPS_LIBRARY.map((t) => flat(JSON.stringify(t))).join(' ')],
      ['the user guide', flat(readFileSync(resolve(ROOT, 'docs/USER_GUIDE.md'), 'utf8'))],
    ]
    for (const [where, text] of texts) {
      expect(text, where).not.toMatch(/UsePAM/i)
      expect(text, where).not.toMatch(/(not|no) logind sessions?\b(?! of)/i)
      expect(text, where).not.toMatch(/make each login a logind session/i)
    }
  })
})
