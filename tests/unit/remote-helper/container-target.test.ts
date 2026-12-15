/**
 * 2.1.3-beta.39 (containers under machines, PR 2): the container a saved SSH
 * config runs in, read once from the config and its machine's entries
 * (container-target.ts). Three ways in, one answer; nothing of it is a secret
 * or an id.
 *
 * Mutants this must catch: an entry kept with an id field (the answer holds
 * the entry's checked fields only); a runtime read as a container when it is
 * saved as host beside a docker line; the machine's entry ignored when the
 * runtime names the same container; a docker line left as a post-connect
 * command beside the entry it makes; a name the rule refuses read as a
 * container.
 */
import { describe, it, expect } from 'vitest'
import { containerTargetOf } from '../../../src/main/remote-helper/container-target'
import type { ContainerEntry } from '../../../src/shared/container-entries'
import type { SSHOptions } from '../../../src/main/ssh-options'

const ENTRY: ContainerEntry = { name: 'maps-dev', engine: 'podman', sudo: true, mode: 'start', shell: 'sh', image: 'alpine:3.20', addedAt: 7 }
const MACHINE = { containers: [ENTRY] }
const BASE: SSHOptions = { host: 'box.lan', port: 22, username: 'dev', remotePath: '~/work', detachable: false }
const cfg = (more: Partial<SSHOptions>): SSHOptions => ({ ...BASE, ...more })

describe('a config that names an entry of its machine (containerRef)', () => {
  it('reads the entry, the config\'s folder and its own post-connect command', () => {
    expect(containerTargetOf(cfg({ containerRef: 'maps-dev', postCommand: 'cd /srv' }), MACHINE)).toEqual({ kind: 'entry', entry: ENTRY, from: 'ref', folder: '~/work', postCommand: 'cd /srv' })
  })
  it('a blank post-connect command is none', () => {
    expect(containerTargetOf(cfg({ containerRef: 'maps-dev', postCommand: '  ' }), MACHINE)).toEqual({ kind: 'entry', entry: ENTRY, from: 'ref', folder: '~/work' })
  })
  it('a name the machine keeps no entry for is not found; one the name rule refuses is unread', () => {
    expect(containerTargetOf(cfg({ containerRef: 'other' }), MACHINE)).toEqual({ kind: 'notFound' })
    expect(containerTargetOf(cfg({ containerRef: 'maps-dev' }), { containers: [] })).toEqual({ kind: 'notFound' })
    expect(containerTargetOf(cfg({ containerRef: 'maps-dev' }), undefined)).toEqual({ kind: 'notFound' })
    for (const bad of ['bad name', 'a;b', '.hidden', '', '-x', ' maps-dev', 'a'.repeat(256), 5, null, {}]) {
      expect(containerTargetOf(cfg({ containerRef: bad } as never), MACHINE), JSON.stringify(bad)).toEqual({ kind: 'unread' })
    }
  })
  it('the answer holds the entry\'s checked fields and nothing else: no id, no secret', () => {
    const t = containerTargetOf(cfg({ containerRef: 'maps-dev', sudoPassword: 'hunter2' } as never), MACHINE)
    expect(JSON.stringify(t)).not.toContain('hunter2')
    expect(Object.keys((t as { entry: object }).entry).sort()).toEqual(['addedAt', 'engine', 'image', 'mode', 'name', 'shell', 'sudo'])
  })
})

describe('a config whose Runtime is a container (read through the field map)', () => {
  const runtime = { type: 'container' as const, container: 'web', engine: 'docker' as const, mode: 'exec' as const, sudo: false, containerDir: '/srv/app' }
  it('with no entry on its machine: the entry the runtime makes (exec is join, bash by default)', () => {
    expect(containerTargetOf(cfg({ runtime }), { containers: [] })).toEqual({
      kind: 'entry', from: 'runtime', folder: '/srv/app',
      entry: { name: 'web', engine: 'docker', sudo: false, mode: 'join', shell: 'bash', addedAt: 0 },
    })
  })
  it('start stays start, podman and sudo and sh are read as saved', () => {
    const t = containerTargetOf(cfg({ runtime: { type: 'container', container: 'web', engine: 'podman', mode: 'start', sudo: true, shell: 'sh' } }), undefined)
    expect(t).toMatchObject({ kind: 'entry', entry: { engine: 'podman', mode: 'start', sudo: true, shell: 'sh' } })
  })
  it('the machine\'s entry of that name wins: the one every config naming it can run on', () => {
    const t = containerTargetOf(cfg({ runtime: { type: 'container', container: 'maps-dev' } }), MACHINE)
    expect(t).toMatchObject({ kind: 'entry', from: 'runtime', entry: ENTRY })
  })
  it('a name or folder the app does not accept, or a kind it does not know, is unread', () => {
    expect(containerTargetOf(cfg({ runtime: { type: 'container', container: 'web;rm -rf' } }), MACHINE)).toEqual({ kind: 'unread' })
    expect(containerTargetOf(cfg({ runtime: { type: 'container', container: 'web', containerDir: '/srv;id' } }), MACHINE)).toEqual({ kind: 'unread' })
    expect(containerTargetOf(cfg({ runtime: { type: 'Container' } as never }), MACHINE)).toEqual({ kind: 'unread' })
    expect(containerTargetOf(cfg({ runtime: { type: 'container' } }), MACHINE)).toEqual({ kind: 'unread' })
    expect(containerTargetOf(cfg({ runtime: { type: 'container', container: 'a'.repeat(256) } }), MACHINE)).toEqual({ kind: 'unread' })
  })
  it('carries the config\'s own post-connect command beside it', () => {
    expect(containerTargetOf(cfg({ runtime, postCommand: 'source venv/bin/activate' }), undefined)).toMatchObject({ kind: 'entry', postCommand: 'source venv/bin/activate' })
  })
  it('a runtime saved as host is no container', () => {
    expect(containerTargetOf(cfg({ runtime: { type: 'host' } }), MACHINE)).toEqual({ kind: 'none' })
  })
})

describe('a 2.1.2 docker or podman exec line in the post-connect command', () => {
  it('with no runtime: the entry the line makes, the line consumed', () => {
    const t = containerTargetOf(cfg({ postCommand: 'sudo podman exec -it -w /work dev-box sh' }), { containers: [] })
    expect(t).toEqual({ kind: 'entry', from: 'line', folder: '/work', entry: { name: 'dev-box', engine: 'podman', sudo: true, mode: 'join', shell: 'sh', addedAt: 0 } })
    expect((t as { postCommand?: string }).postCommand).toBeUndefined()
  })
  it('beside a runtime saved as host the line is the host\'s text, no container', () => {
    expect(containerTargetOf(cfg({ runtime: { type: 'host' }, postCommand: 'docker exec -it dev bash' }), MACHINE)).toEqual({ kind: 'none' })
  })
  it('a line that is not one the app reads is a post-connect command, no container', () => {
    expect(containerTargetOf(cfg({ postCommand: 'cd /srv && docker exec -it dev bash' }), MACHINE)).toEqual({ kind: 'none' })
    expect(containerTargetOf(cfg({ postCommand: 'tmux attach' }), MACHINE)).toEqual({ kind: 'none' })
  })
})

describe('a config with none', () => {
  it('reads as none', () => {
    expect(containerTargetOf(cfg({}), MACHINE)).toEqual({ kind: 'none' })
  })
})
