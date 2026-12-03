// @vitest-environment jsdom
//
// 2.1.3-beta.26 (planning #486's review fix round, MINOR): Sign in on a
// machine may now start from a saved SSH config that has a post-connect
// command (signInConfigFor takes such a config, since its tabs go through
// the session helper too). The sign-in tab takes only the config's target:
// never its post-connect command, and never a sudo password saved for it.
// remote-helper/host-accounts-launch.test.ts holds main's side (a sign-in
// spawn that carries a command still starts the CLI's sign-in alone).
//
// PURE: the real stores and openHostSignInTab, no IPC.
import { describe, it, expect, beforeEach } from 'vitest'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { useSessionStore } from '../../../src/renderer/stores/sessionStore'
import { useConfigStore } from '../../../src/renderer/stores/configStore'
import { useAccountProfilesStore } from '../../../src/renderer/stores/accountProfilesStore'
import { openHostSignInTab } from '../../../src/renderer/utils/hostSignIn'

composeRendererProviders()

const SSH = { host: 'rocky.lan', port: 22, username: 'dev', remotePath: '~/proj' }
const ROCKY = { did: 'd'.repeat(32), label: 'Rocky', target: 'dev@rocky.lan:22' }

beforeEach(() => {
  useAccountProfilesStore.setState({ profiles: [{ id: 'p1', name: 'Claude work', accountEmail: 'w@x.io', active: true } as never] })
  useConfigStore.setState({
    configs: [{
      id: 'cfg-rocky', label: 'Rocky', workingDirectory: '', color: '#fff', sessionType: 'ssh',
      sshConfig: { ...SSH, postCommand: 'cd /srv/app && source .venv/bin/activate', hasSudoPassword: true },
    } as never],
  })
  useSessionStore.setState({ sessions: [], activeSessionId: null })
})

describe('a sign-in tab from a config with a post-connect command (planning #486)', () => {
  it('opens on the config\'s target alone: no post-connect command, no saved sudo password', () => {
    const r = openHostSignInTab(ROCKY, 'p1')
    expect(r.ok).toBe(true)
    const tab = useSessionStore.getState().sessions.find((s) => r.ok && s.id === r.sessionId)
    expect(tab).toMatchObject({ remoteAccountSignIn: true, shellOnly: true, transient: true, profileId: 'p1' })
    expect(tab?.sshConfig).toEqual({ ...SSH, detachable: false })
    expect(tab?.sshConfig).not.toHaveProperty('postCommand')
    expect(tab?.sshConfig).not.toHaveProperty('hasSudoPassword')
  })
})
