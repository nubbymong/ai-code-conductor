// The address an account hovers with (utils/accountChip.ts sessionAccountAddress): the one the app knows for the account
// a session runs on, for both assistants, on this computer and on another machine. The pills that show it are
// session-header.test.tsx's, session-status-strip-surface.test.tsx's and codex-account-chip.test.ts's.
import { describe, it, expect } from 'vitest'
import '../../helpers/window-providers'
import { sessionAccountAddress, switchHover } from '../../../src/renderer/utils/accountChip'
import { account, snapshot, work, personal, claudeMain } from './accounts-snapshot-harness'

const profiles = [
  { id: 'p1', accountEmail: 'one@example.com', isPrimary: true },
  { id: 'p2', accountEmail: 'two@example.com' },
]
const keyed = account({ id: 'acc-key', providerId: 'codex', identityId: 'id-work', providerLabel: 'CI key', authMethod: 'apiKey' })
const of = (session: Parameters<typeof sessionAccountAddress>[0]) =>
  sessionAccountAddress(session, { profiles, snapshot: snapshot({ accounts: [work, personal, keyed, claudeMain] }) })

describe('the address an account hovers with', () => {
  it('Claude Code here: what the session read, else its own account\'s, else the primary\'s', () => {
    expect(of({ provider: 'claude', sessionType: 'local', profileId: 'p2', accountEmail: 'now@example.com' })).toBe('now@example.com')
    expect(of({ provider: 'claude', sessionType: 'local', profileId: 'p2' })).toBe('two@example.com')
    expect(of({ sessionType: 'local' })).toBe('one@example.com')
    expect(of({ provider: 'claude', sessionType: 'local', profileId: 'gone' })).toBe('')
  })

  it('Claude Code on another machine: what was read there, else the account it was started on until the machine says otherwise', () => {
    const ssh = { provider: 'claude' as const, sessionType: 'ssh' as const, profileId: 'p2' }
    expect(of({ ...ssh, accountEmail: 'there@example.com', sshRemoteAccount: 'first@example.com' })).toBe('there@example.com')
    expect(of({ ...ssh, sshRemoteAccount: 'first@example.com' })).toBe('first@example.com')
    expect(of(ssh)).toBe('two@example.com')
    expect(of({ ...ssh, profileId: undefined })).toBe('')
    expect(of({ ...ssh, remoteAccountNotShown: 'unreadable' as never })).toBe('')
  })

  it('Codex here: its registry account\'s address, the default\'s where it names none; a key\'s name is no address', () => {
    expect(of({ provider: 'codex', sessionType: 'local', providerAccountId: personal.id })).toBe(personal.providerLabel)
    expect(of({ provider: 'codex', sessionType: 'local' })).toBe(work.providerLabel)
    expect(of({ provider: 'codex', sessionType: 'local', providerAccountId: keyed.id })).toBe('')
  })

  it('Codex on another machine: what its start read there, else its account\'s; never this computer\'s default', () => {
    const ssh = { provider: 'codex' as const, sessionType: 'ssh' as const }
    expect(of({ ...ssh, providerAccountId: personal.id, accountEmail: 'there@example.com' })).toBe('there@example.com')
    expect(of({ ...ssh, providerAccountId: personal.id })).toBe(personal.providerLabel)
    expect(of({ ...ssh, accountEmail: 'own@example.com' })).toBe('own@example.com')
    expect(of(ssh)).toBe('')
  })

  it('the hover: the address, then what a press does on its own line', () => {
    expect(switchHover('one@example.com')).toBe('one@example.com\nSwitch account')
    expect(switchHover('')).toBe('Switch account')
  })
})
