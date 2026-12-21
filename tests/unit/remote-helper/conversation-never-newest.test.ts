/**
 * A start on another machine carries on a conversation by its id, or the user
 * picks it; never by being the newest one in the folder (2.1.3-beta.42, PARI42
 * PR 4, D4). `--continue` (Claude Code) and `resume --last` (Codex) are gone
 * from every launch there: with no conversation of the tab's own known, the
 * start begins a new one and says so (conversation-word.test.ts).
 *
 * What reaches a command line on a machine from here is one of three things: a
 * flag of the package's own (`--resume`, `resume`), the id of the tab's own
 * conversation, or nothing. The id is untrusted text (a hook event, a status
 * and a saved tab record all carry it, and a machine wrote the first two), so
 * each package checks it against its CLI's own form first, and anything else is
 * no id at all (ADR-009: the attack list is in this file).
 *
 * Mutants this must catch: `--continue` or `resume --last` back for a reconnect
 * with none known; the id put on the line without its form checked (a leading
 * dash, a space, a quote, a path, a newline, an over-long string, a second
 * word); a pick that falls back to the newest. Not asserted in this file:
 * another tab's id handed to a tab that has none (that lives in the tab's own
 * conversations record), and the newest chosen after a pick returned nothing
 * (a pick launches the CLI's own list as the whole launch, so there is no
 * choice of ours to test here).
 */
import { describe, it, expect } from 'vitest'
import type { RemoteLaunchOptions } from '../../../src/main/providers/types'
import { claudeRemoteLaunch, claudeRemoteResume } from '../../../src/main/providers/claude/remote-launch'
import { codexRemoteArgs, codexRemoteLaunch, codexRemoteResume } from '../../../src/main/providers/codex/remote-launch'
import { remoteLaunchOf } from '../../../src/main/remote-helper'
import { remoteSessionId } from '../../../src/main/remote-helper/session'
import type { RemoteMachineRecord } from '../../../src/main/remote-helper/machines'
import type { SSHOptions } from '../../../src/main/ssh-options'

const SHA = 'a'.repeat(64)
const MACHINE: RemoteMachineRecord = {
  did: '0123456789abcdef0123456789abcdef', host: 'rocky.lan', port: 22, user: 'dev', label: 'Rocky', addedAt: 1,
  os: 'Linux', arch: 'x86_64', home: '/home/dev', shell: '/bin/bash', shellIsSh: true, claudePath: '/home/dev/.local/bin/claude',
  codex: { path: '/home/dev/.local/bin/codex', version: '0.157.1' },
  path: '/home/dev/.local/bin:/usr/bin:/bin', lang: null, helper: { path: 'linux-x64/aicc-helper', version: '0.1.0', sha256: SHA, folder: `0.1.0-${SHA.slice(0, 12)}` }, check: { at: 1, ok: true },
}
const SSH_TAB: SSHOptions = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
const CLAUDE_ID = '0f8fad5b-d9cb-469f-a165-70867728950e'
const CODEX_ID = '019dd000-0001-7000-8000-0000000000c1'
const HELPER = {
  helperPath: '/home/dev/.aicc/0123456789abcdef0123456789abcdef/helper/0.1.0-0123456789ab/aicc-helper',
  store: '/home/dev/.aicc/0123456789abcdef0123456789abcdef/store',
  sid: 'sid',
  folder: '/home/dev/.aicc/0123456789abcdef0123456789abcdef/sessions/sid',
}
type Resume = Pick<RemoteLaunchOptions, 'conversation' | 'reconnect' | 'pickConversation'>

/** Every id of another form the attack list names, for each package's own check. */
const HOSTILE: ReadonlyArray<readonly [string, string]> = [
  ['a leading dash (a flag of the CLI)', '--dangerously-skip-permissions'],
  ['the flag this PR removes', '--continue'],
  ['Codex\'s `--last`', '--last'],
  ['a space and a second word', `${CLAUDE_ID} --dangerously-skip-permissions`],
  ['a trailing newline', `${CLAUDE_ID}\n`],
  ['a quote', `"${CLAUDE_ID}"`],
  ['a single quote and a command', `${CLAUDE_ID}';rm -rf ~;'`],
  ['a path', '../../etc/passwd'],
  ['a path of the machine', `/home/dev/.claude/projects/x/${CLAUDE_ID}.jsonl`],
  ['an over-long string', `${CLAUDE_ID}${'a'.repeat(4096)}`],
  ['the empty string', ''],
]

describe('the resume arguments of both packages: an id, a pick, or nothing', () => {
  const claude = (o: Partial<Resume>): string[] => claudeRemoteResume({ reconnect: false, ...o })
  const codex = (o: Partial<Resume>): string[] => codexRemoteResume({ reconnect: false, ...o })

  it('a start meant to carry on with no id known has no resume argument at all (no --continue, no --last)', () => {
    expect(claude({ reconnect: true })).toEqual([])
    expect(codex({ reconnect: true })).toEqual([])
  })

  it('with an id of the CLI\'s own form it resumes that one, by id', () => {
    expect(claude({ reconnect: true, conversation: CLAUDE_ID })).toEqual(['--resume', CLAUDE_ID])
    expect(codex({ reconnect: true, conversation: CODEX_ID })).toEqual(['resume', CODEX_ID])
  })

  for (const [what, id] of HOSTILE) {
    it(`${what}: no id, so no resume argument either (Claude Code and Codex), never the newest`, () => {
      expect(claude({ reconnect: true, conversation: id }), 'claude').toEqual([])
      expect(codex({ reconnect: true, conversation: id }), 'codex').toEqual([])
      expect(codex({ conversation: id }), 'codex, no reconnect').toEqual([])
    })
  }

  it('the pick opens the CLI\'s own list whatever else is known, and never falls back to the newest', () => {
    expect(claude({ pickConversation: true, reconnect: true, conversation: CLAUDE_ID })).toEqual(['--resume'])
    expect(codex({ pickConversation: true, reconnect: true, conversation: CODEX_ID })).toEqual(['resume'])
    expect(claude({ pickConversation: true })).toEqual(['--resume'])
    expect(codex({ pickConversation: true })).toEqual(['resume'])
  })
})

describe('what core puts on a launch line for a start that is meant to carry on', () => {
  const claudeLine = (launchAs: Partial<Resume>): string[] =>
    remoteLaunchOf(claudeRemoteLaunch, MACHINE, { ssh: SSH_TAB, model: 'opus' }, null, () => true, remoteSessionId('t'), 100, 30, false, true, launchAs).spec.argv
  const codexLine = (launchAs: Partial<Resume>): string[] =>
    remoteLaunchOf(codexRemoteLaunch, MACHINE, { ssh: SSH_TAB, provider: 'codex', codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' } }, null, () => true, remoteSessionId('t'), 100, 30, false, true, launchAs).spec.argv

  it('a Claude Code launch with none known carries neither --continue nor --resume', () => {
    const argv = claudeLine({})
    expect(argv).not.toContain('--continue')
    expect(argv).not.toContain('--resume')
  })

  it('a Codex launch with none known carries neither `resume --last` nor a resume', () => {
    const argv = codexLine({})
    expect(argv).not.toContain('--last')
    expect(argv).not.toContain('resume')
  })

  it('a launch given an id the CLI does not know the form of carries no id and no newest (the attack list)', () => {
    for (const [what, id] of HOSTILE) {
      const c = claudeLine({ conversation: id })
      const x = codexLine({ conversation: id })
      for (const argv of [c, x]) {
        expect(argv, what).not.toContain(id)
        expect(argv, what).not.toContain('--continue')
        expect(argv, what).not.toContain('--last')
      }
      if (id !== '') expect(c.join('\n'), what).not.toContain(id)
    }
  })

  it('Codex\'s own arguments: the resume is the first, a new one has none', () => {
    const opts = (over: Partial<RemoteLaunchOptions>): RemoteLaunchOptions => ({ codexOptions: { model: 'gpt-5.5', permissionsPreset: 'standard' }, reconnect: false, cwd: '/home/dev/proj', settings: null, tools: true, ...over })
    const fresh = codexRemoteArgs(opts({}), HELPER)
    expect(codexRemoteArgs(opts({ reconnect: true }), HELPER)).toEqual(fresh)
    expect(codexRemoteArgs(opts({ reconnect: true, conversation: CODEX_ID }), HELPER)).toEqual(['resume', CODEX_ID, ...fresh])
  })
})
