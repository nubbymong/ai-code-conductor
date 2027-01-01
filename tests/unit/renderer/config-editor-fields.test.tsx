// @vitest-environment jsdom
/**
 * The config editor's keep-list (2.1.3-beta.39, lane CFG39 PR 1): nothing the
 * old session dialog let a user set is lost. Four proofs:
 *   (a) every field of a saved config has a place: the table is closed over
 *       the config's type and over each harness's own options, at run time as
 *       well as in the typechecker;
 *   (b) every one of the dialog's 41 fields has a named row (its Section field
 *       went with the sections in 2.1.3-beta.44), and every row the
 *       editor says applies to a harness on this computer or on a machine is
 *       drawn, none else;
 *   (c) the rows and groups each harness draws on each place, by the one rule;
 *   (d) each group's one line is a pure function of the draft, and says the
 *       approved mockup's own words.
 * No harness is named here: harnesses come from the registry's own list.
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { PROVIDER_IDS } from '../../../src/shared/providers'
import { listRendererProviders, optionPlacesOf, permissionRow, takesAccount, tryGetRendererProvider } from '../../../src/renderer/providers/core'
import { composeRendererProviders } from '../../../src/renderer/providers'
import {
  FIELDS, NEW_ROWS, ROWS, GROUP_IDS, groupsFor, groupOf, placeTable, rowsFor, type Harness, type Where,
} from '../../../src/renderer/components/config-editor/places'
import { openDraft, type Draft } from '../../../src/renderer/components/config-editor/draft'
import { summaries, holdsValue } from '../../../src/renderer/components/config-editor/summaries'
import { firstChoosable, harnessTabs } from '../../../src/renderer/components/config-editor/harness'
import { mountEditor, stubBridge, resetStores, savedConfig, buildBox, gateSettings } from '../../helpers/config-editor'

composeRendererProviders()

const HARNESSES: Harness[] = [...PROVIDER_IDS, 'terminal']
const PLACES: Where[] = ['local', 'machine']
const REGISTRY = { models: [], families: [], schemaVersion: 1 } as never
const names = { groupName: (id: string) => (id === 'maps' ? 'Maps' : undefined) }

const draftOf = (over: Partial<Draft> = {}, harness: Harness = HARNESSES[0]): Draft => ({
  ...openDraft(undefined, { registry: REGISTRY, firstChoosable: harness }), harness, label: 'Maps', ...over,
})

describe('FIELDS (a): every field of a saved config has a place', () => {
  it('the table names every top-level field, the SSH block, its runtime and the terminal options', () => {
    const t = placeTable()
    for (const k of ['label', 'workingDirectory', 'identityColorKey', 'sessionType', 'shellOnly', 'groupId', 'sectionId', 'pinned', 'allowMultiSpawn', 'multiSpawnCount', 'machineName', 'providerAccountId', 'provider']) {
      expect(t.has(k), k).toBe(true)
    }
    for (const k of ['host', 'port', 'username', 'remotePath', 'hasPassword', 'postCommand', 'hasSudoPassword', 'detachable', 'containerRef', 'dockerContainer', 'remoteOs']) {
      expect(t.has(`sshConfig.${k}`), `sshConfig.${k}`).toBe(true)
    }
    for (const k of ['type', 'engine', 'container', 'mode', 'sudo', 'containerDir', 'shell']) expect(t.has(`sshConfig.runtime.${k}`), k).toBe(true)
    for (const k of ['command', 'args', 'hasSecretArg', 'elevated']) expect(t.has(`terminalOptions.${k}`), k).toBe(true)
  })

  it('each harness names every field of its own options', () => {
    const t = placeTable()
    for (const id of PROVIDER_IDS) {
      const form = tryGetRendererProvider(id)?.configForm
      expect(form, `${id} has an editor part`).toBeDefined()
      for (const k of Object.keys(optionPlacesOf(form!))) expect(t.has(`${id}Options.${k}`), `${id}Options.${k}`).toBe(true)
    }
  })

  // Mutant: optionPlacesOf leaves out the fields a harness carries.
  it('each field a harness carries, set by no row, is in the table as carried, with why', () => {
    const t = placeTable()
    let seen = 0
    for (const id of PROVIDER_IDS) {
      for (const [k, why] of Object.entries(tryGetRendererProvider(id)!.configForm!.carried)) {
        expect(t.get(`${id}Options.${k}`), `${id}Options.${k}`).toEqual({ carried: why })
        seen++
      }
    }
    expect(seen).toBeGreaterThan(0)
  })

  it('every place is a row the editor has, or a carried field that says where it is written', () => {
    for (const [leaf, place] of placeTable()) {
      if ('row' in place) expect(Object.keys(ROWS).concat(['harness', 'field-model', 'field-effort', 'field-account']), leaf).toContain(place.row)
      else expect(place.carried.length, leaf).toBeGreaterThan(3)
    }
  })

  it('a harness and a carried field are never dropped: the retired ones are named carried', () => {
    const carried = [...placeTable()].filter(([, p]) => 'carried' in p).map(([k]) => k)
    for (const k of ['partnerTerminalPath', 'partnerElevated', 'legacyColor', 'sshConfig.remoteOs', 'sshConfig.containerRef', 'profileId']) expect(carried, k).toContain(k)
  })
})

describe('FIELDS (c): the rows and groups each harness draws on each place', () => {
  it('there are 41 fields in the keep-list, each with a row the editor has', () => {
    const withAccount = PROVIDER_IDS.filter((id) => takesAccount(tryGetRendererProvider(id)?.configForm)).length
    const total = FIELDS.reduce((n, f) => n + (f.each ? PROVIDER_IDS.length : f.account ? withAccount : 1), 0)
    expect(total).toBe(41)
    for (const f of FIELDS) expect(Object.keys(ROWS), f.name).toContain(f.row)
  })

  it('the three rows that were set elsewhere have a row of their own', () => {
    expect(NEW_ROWS.map((r) => r.name)).toEqual(['Copies', 'Auto memory', 'Quick Start'])
    for (const r of NEW_ROWS) expect(Object.keys(ROWS), r.name).toContain(r.row)
  })

  it('every field of the keep-list is drawn by some harness on some place', () => {
    for (const f of FIELDS) {
      const drawn = HARNESSES.some((h) => PLACES.some((w) => rowsFor(h, w).has(f.row)))
      expect(drawn, f.name).toBe(true)
    }
  })

  it('a group with no row for the harness and the place is not drawn', () => {
    for (const h of HARNESSES) for (const w of PLACES) {
      for (const g of groupsFor(h, w)) expect([...rowsFor(h, w)].some((r) => groupOf(r) === g)).toBe(true)
      for (const g of GROUP_IDS.filter((x) => !groupsFor(h, w).includes(x))) expect([...rowsFor(h, w)].every((r) => groupOf(r) !== g), `${h}/${w}/${g}`).toBe(true)
    }
  })

  it('the container rows, the SSH secrets and After connecting are machine-only; the Terminal secret argument is this computer only', () => {
    for (const h of HARNESSES) {
      for (const r of ['container-runs', 'container-sudo', 'secret-ssh', 'secret-sudo', 'startup-after-connecting', 'session-persistent']) {
        expect(rowsFor(h, 'local').has(r), `${h} local ${r}`).toBe(false)
        expect(rowsFor(h, 'machine').has(r), `${h} machine ${r}`).toBe(true)
      }
    }
    expect(rowsFor('terminal', 'local').has('secret-arg')).toBe(true)
    expect(rowsFor('terminal', 'machine').has('secret-arg')).toBe(false)
    for (const id of PROVIDER_IDS) expect(rowsFor(id, 'local').has('secret-arg')).toBe(false)
  })

  it('Model and Effort are the agent harnesses\' rows, not Terminal\'s; Permissions has a row for every harness', () => {
    for (const w of PLACES) {
      expect(rowsFor('terminal', w).has('field-model')).toBe(false)
      expect(rowsFor('terminal', w).has('field-effort')).toBe(false)
      for (const id of PROVIDER_IDS) { expect(rowsFor(id, w).has('field-model')).toBe(true); expect(groupsFor(id, w)).toContain('permissions') }
      expect(groupsFor('terminal', 'local')).toContain('permissions')
    }
  })

  it('Index transcripts is a row of each agent harness, and Auto memory only where its member draws it', () => {
    for (const id of PROVIDER_IDS) {
      const form = tryGetRendererProvider(id)!.configForm!
      expect(rowsFor(id, 'local').has('session-logs')).toBe(true)
      expect(rowsFor(id, 'local').has('session-auto-memory')).toBe(form.rows.some((r) => r.row === 'session-auto-memory'))
    }
  })

  it('the tabs are the registry\'s providers, then Terminal; a held tab is held, not hidden', () => {
    const tabs = harnessTabs(gateSettings(false))
    expect(tabs.map((t) => t.key)).toEqual([...listRendererProviders().filter((d) => d.configForm).map((d) => d.id), 'terminal'])
    expect(tabs.filter((t) => t.key !== 'terminal').every((t) => !!t.held)).toBe(true)
    expect(firstChoosable(tabs)).toBe('terminal')
  })
})

describe('FIELDS (d): the one line of each group', () => {
  it('is the mockup\'s own words for the example config', () => {
    const d = draftOf({ multi: true, copies: 2, pinned: true, groupId: 'maps', termArgs: '' })
    const s = summaries(d, names)
    expect(s.permissions).toBe(permissionRow(tryGetRendererProvider(PROVIDER_IDS[0])!.configForm)!.choices.find((p) => p.value === d.values[PROVIDER_IDS[0]].permission)!.label)
    expect(s.session).toBe('Multi spawn ×2 · transcripts indexed · Quick Start pin')
    expect(s.organise).toBe('Group: Maps')
  })

  it('names the first harness\'s default permission "Ask each time"', () => {
    expect(summaries(draftOf(), names).permissions).toBe('Ask each time')
  })

  it('counts arguments and names the command that runs after connecting', () => {
    const d = draftOf({ where: 'machine', host: 'build-box', user: 'builder', postCommand: 'source env.sh' })
    d.values[PROVIDER_IDS[0]] = { ...d.values[PROVIDER_IDS[0]], extraArgs: '--add-dir=docs --verbose' }
    expect(summaries(d, names).startup).toBe('2 arguments · after connecting: source env.sh')
  })

  it('says None or Default while nothing in a group is set', () => {
    const s = summaries(draftOf(), names)
    expect(s.secrets).toBe('None')
    expect(s.startup).toBe('Default')
    expect(s.organise).toBe('None')
  })

  it('names the secret a group holds without its value', () => {
    const d = draftOf({ where: 'machine', storedPassword: true, sudoPassword: 'x' })
    expect(summaries(d, names).secrets).toBe('SSH password · Sudo password')
    expect(summaries(draftOf({ secretArg: 'hunter2' }, 'terminal'), names).secrets).toBe('Secret')
    expect(JSON.stringify(summaries(draftOf({ secretArg: 'hunter2' }, 'terminal'), names))).not.toContain('hunter2')
  })

  it('is a pure function: the same draft, the same lines', () => {
    const d = draftOf({ multi: true, copies: 3 })
    expect(summaries(d, names)).toEqual(summaries(structuredClone(d), names))
  })
})

describe('New conversation each time', () => {
  it('has a row for every harness with a conversation, on both places, and none for a plain terminal', () => {
    for (const w of PLACES) {
      for (const id of PROVIDER_IDS) expect(rowsFor(id, w).has('session-new-conversation'), `${id} ${w}`).toBe(true)
      expect(rowsFor('terminal', w).has('session-new-conversation')).toBe(false)
    }
    expect(placeTable().has('alwaysNewConversation')).toBe(true)
  })

  it('is read from a config, and named on the Session line while it is on', () => {
    const on = openDraft(savedConfig({ alwaysNewConversation: true } as never), { registry: REGISTRY, firstChoosable: HARNESSES[0] })
    expect(on.alwaysNew).toBe(true)
    expect(openDraft(savedConfig({} as never), { registry: REGISTRY, firstChoosable: HARNESSES[0] }).alwaysNew).toBe(false)
    expect(summaries(draftOf({ alwaysNew: true }), names).session).toBe('New conversation each time · transcripts indexed')
    expect(summaries(draftOf({ alwaysNew: true }, 'terminal'), names).session).toBe('Default')
  })
})

describe('New conversation each time: what a save stores', () => {
  beforeEach(() => { stubBridge(); resetStores() })

  it('true once switched on, nothing once switched off', async () => {
    for (const [stored, saved] of [[undefined, true], [true, undefined]] as const) {
      const m = await mountEditor({ initial: savedConfig(stored ? { alwaysNewConversation: stored } as never : {}) })
      m.press('session-new-conversation-switch')
      await m.save()
      expect(m.onConfirm, String(stored)).toHaveBeenCalledTimes(1)
      expect((m.onConfirm.mock.calls[0][0] as Record<string, unknown>).alwaysNewConversation).toBe(saved)
      m.unmount()
    }
  })
})

describe('FIELDS (b): every row the editor says applies is drawn, and none else', () => {
  beforeEach(() => { stubBridge(); resetStores() })

  for (const h of HARNESSES) for (const w of PLACES) {
    it(`draws exactly the rows ${h} has on ${w === 'local' ? 'this computer' : 'a machine'}`, async () => {
      const tab = harnessTabs(gateSettings(true)).findIndex((t) => t.key === h)
      const initial = savedConfig({
        provider: h === 'terminal' ? undefined : h, shellOnly: h === 'terminal', sessionType: w === 'local' ? 'local' : 'ssh',
        // Multi spawn on and a container on the machine: Copies and the container rows are drawn only then.
        allowMultiSpawn: true,
        sshConfig: w === 'machine' ? { host: 'build-box', port: 22, username: 'builder', remotePath: '~', hasPassword: true, hasSudoPassword: true, runtime: { type: 'container', engine: 'docker', container: 'dev-build', mode: 'exec', shell: 'bash' } } : undefined,
        terminalOptions: h === 'terminal' && w === 'local' ? { hasSecretArg: true } : undefined,
      } as never)
      const m = await mountEditor({ initial, machines: w === 'machine' ? [buildBox()] : [] })
      expect(tab).toBeGreaterThanOrEqual(0)
      const drawn = new Set(m.uxIds())
      // account-confirm is a row of a NEW config whose account asks to be confirmed: the ACCOUNT test holds it.
      for (const r of rowsFor(h, w)) if (r !== 'account-confirm') expect(drawn.has(r), `${h}/${w}: ${r} drawn`).toBe(true)
      for (const r of Object.keys(ROWS)) if (!rowsFor(h, w).has(r)) expect(drawn.has(r), `${h}/${w}: ${r} not drawn`).toBe(false)
      m.unmount()
    })
  }
})

describe('the config editor checks the host and user name when you save', () => {
  beforeEach(() => { resetStores(); stubBridge() })
  const onMachine = (host: string, username: string) => savedConfig({
    sessionType: 'ssh', sshConfig: { host, port: 22, username, remotePath: '~' },
  } as never)

  it.each([
    ['-box', 'builder', 'Host refused'],
    ['two words', 'builder', 'Host refused'],
    ['box', '-builder', 'User name refused'],
  ])('host %j, user %j: said under Machine, and Save waits', async (host, username, word) => {
    const m = await mountEditor({ initial: onMachine(host, username) })
    expect(m.state('field-machine')).toBe(word)
    expect(m.ux('state-field-machine')!.getAttribute('data-tone')).toBe('danger')
    expect(m.ux('state-field-machine')!.getAttribute('title')).toBeTruthy()
    await m.save()
    expect(m.onConfirm).not.toHaveBeenCalled()
    m.unmount()
  })

  it('a machine its config names Windows takes the Windows rule: a name only that rule refuses is said', async () => {
    const windows = savedConfig({ sessionType: 'ssh', sshConfig: { host: 'box', port: 22, username: 'CORP+builder', remotePath: '~', remoteOs: 'windows' } } as never)
    const m = await mountEditor({ initial: windows })
    expect(m.state('field-machine')).toBe('User name refused')
    await m.save()
    expect(m.onConfirm).not.toHaveBeenCalled()
    m.unmount()
  })

  it.each([
    ['box', 'builder'],
    ['box', ''],
    ['box', 'CORP+builder'],
  ])('host %j, user %j: nothing is said, and Save goes', async (host, username) => {
    const m = await mountEditor({ initial: onMachine(host, username) })
    expect(m.state('field-machine')).toBeNull()
    await m.save()
    expect(m.onConfirm).toHaveBeenCalledTimes(1)
    m.unmount()
  })
})

describe('FIELDS (e): the More line, shut, names the groups that hold a set value', () => {
  beforeEach(() => { composeRendererProviders() })

  // Mutant: the permissions group never holds a value.
  it('the permissions group holds a value when the mode is not the one a config with none starts on', () => {
    for (const id of PROVIDER_IDS) {
      const list = permissionRow(tryGetRendererProvider(id)!.configForm!)!
      const other = list.choices.find((c) => c.value !== list.absent)!
      const fresh = draftOf({}, id)
      const on = (permission: string): Draft => ({ ...fresh, values: { ...fresh.values, [id]: { ...fresh.values[id], permission } } })
      expect(holdsValue(on(list.absent), 'permissions'), id).toBe(false)
      expect(holdsValue(on(other.value), 'permissions'), `${id} ${other.value}`).toBe(true)
    }
  })
})
