/**
 * The plan of the one-row bar, without React: which band, which cluster, which
 * section group, and whether a button can run here (ADR-018 D1, D3-D5, D9).
 * 2.1.3-beta.31: the clusters go agent,
 * page, main shell, partner, the same for every harness; only a shell cluster
 * has a title (its mark); a prompt's title names "the agent", never a
 * harness. Red on b522f332f (the partner before the page, an agent mark
 * titled by the harness, "runs in the Claude terminal"). Command buttons v1
 * (ADR-040, PR 2): the partner's mark is one, Partner terminal; the menu
 * header says a word for each fact, no sentence.
 */
import { describe, it, expect } from 'vitest'
import { planBar, planBand, inapplicability, clusterOf, chipTitle, clusterTitle, pinnedFirst, isShellCluster, CLUSTER_ORDER } from '../../../src/renderer/components/command-bar/layout'
import { sessionCapabilities } from '../../../src/renderer/lib/session-capabilities'
import type { CustomCommand, CommandSection } from '../../../src/renderer/stores/commandStore'

const cmd = (over: Partial<CustomCommand> & { id: string }): CustomCommand => ({ label: over.id, prompt: 'x', scope: 'global', ...over })
const local = sessionCapabilities({ provider: 'claude', sessionType: 'local', configId: 'cfg' } as never)
const codex = sessionCapabilities({ provider: 'codex', sessionType: 'local', configId: 'cfg' } as never)
const term = sessionCapabilities({ provider: 'claude', sessionType: 'local', configId: 'cfg', shellOnly: true } as never)
const ssh = sessionCapabilities({ provider: 'claude', sessionType: 'ssh', configId: 'cfg', sshConfig: { host: 'box' } } as never, 'box')
const noConfig = sessionCapabilities({ provider: 'claude', sessionType: 'local' } as never)

describe('bands', () => {
  it('Global then Session; no Session band without a config', () => {
    expect(planBar([], [], local, 'cfg').map((b) => b.band)).toEqual(['global', 'config'])
    expect(planBar([], [], noConfig, undefined).map((b) => b.band)).toEqual(['global'])
  })
  it('a command sits in the band of its scope, in per-band order, pinned first', () => {
    const all = [
      cmd({ id: 'g2', order: 1 }), cmd({ id: 'g1', order: 0 }), cmd({ id: 'gp', order: 2, pinned: true }),
      cmd({ id: 'c1', scope: 'config', configId: 'cfg', order: 0 }), cmd({ id: 'other', scope: 'config', configId: 'elsewhere' }),
    ]
    const [g, s] = planBar(all, [], local, 'cfg')
    expect(g.chips.map((c) => c.id)).toEqual(['gp', 'g1', 'g2'])
    expect(s.chips.map((c) => c.id)).toEqual(['c1'])
  })
})

describe('a legacy record that carries a secret is a shell line (ADR-009 pass on #386)', () => {
  it('hasSecretArg without a stored kind reads as shell on an agent session and on a terminal-only one', () => {
    // beta.16 allowed a secret on a Global main-shell button of a terminal-only
    // session (no kind stored, target claude). Read as a prompt, the next save
    // would drop hasSecretArg and delete the keychain value.
    expect(clusterOf(cmd({ id: 'l', target: 'claude', hasSecretArg: true }), local)).toBe('main-shell')
    expect(clusterOf(cmd({ id: 'l', target: 'claude', hasSecretArg: true }), term)).toBe('main-shell')
    // A stored kind still wins.
    expect(clusterOf(cmd({ id: 'p', target: 'claude', hasSecretArg: true, kind: 'prompt' }), local)).toBe('agent')
  })
})

describe('cluster order: agent, page, main shell, partner (#538 change 6)', () => {
  it('is the order on the bar, whichever harness the session runs', () => {
    expect(CLUSTER_ORDER).toEqual(['agent', 'page', 'main-shell', 'partner'])
    const all = [
      cmd({ id: 'sh', target: 'partner', order: 0 }),
      cmd({ id: 'pg', kind: 'page', pageUrl: 'http://x', order: 1 }),
      cmd({ id: 'pr', order: 2 }),
    ]
    const kinds = (caps: typeof local) => planBand('global', all, [], caps).clusters.map((c) => c.kind)
    expect(kinds(local)).toEqual(['agent', 'page', 'partner'])
    expect(kinds(codex)).toEqual(kinds(local))
    expect(planBand('global', all, [], codex).clusters.map((c) => c.groups.flatMap((g) => g.chips.map((x) => x.id))))
      .toEqual(planBand('global', all, [], local).clusters.map((c) => c.groups.flatMap((g) => g.chips.map((x) => x.id))))
  })
})

describe('clusters inside a band follow the target, named for THIS session', () => {
  it('local Claude: prompt → agent, partner → partner, page → page', () => {
    expect(clusterOf(cmd({ id: 'p' }), local)).toBe('agent')
    expect(clusterOf(cmd({ id: 's', target: 'partner' }), local)).toBe('partner')
    expect(clusterOf(cmd({ id: 'pg', kind: 'page', pageUrl: 'http://x' }), local)).toBe('page')
  })
  it('terminal-only: a shell line aimed at the main pane IS the main shell; a legacy Global claude-target is a prompt', () => {
    expect(clusterOf(cmd({ id: 'm', target: 'claude', kind: 'shell' }), term)).toBe('main-shell')
    // legacy record without kind: a Session button of the terminal-only config = its shell line
    expect(clusterOf(cmd({ id: 'l', target: 'claude', scope: 'config', configId: 'cfg' }), term)).toBe('main-shell')
    // legacy Global claude-target: a prompt (inert here; it goes to overflow with a reason)
    expect(clusterOf(cmd({ id: 'g', target: 'claude' }), term)).toBe('agent')
  })
  it('only a shell cluster has a mark and a title; the agent and page clusters have none (#538 change 5)', () => {
    expect(isShellCluster('agent')).toBe(false)
    expect(isShellCluster('page')).toBe(false)
    expect(isShellCluster('main-shell')).toBe(true)
    expect(isShellCluster('partner')).toBe(true)
    // Command buttons v1: one mark for the partner's cluster, whichever
    // partner each button types into; each chip says its own place.
    expect(clusterTitle('partner')).toBe('Partner terminal')
    expect(clusterTitle('main-shell')).toBe('This terminal')
  })
  it('sections group chips inside a cluster: unsectioned first, then the band\'s own sections in order', () => {
    const sections: CommandSection[] = [{ id: 'dep', name: 'Deploy', scope: 'global' }, { id: 'cfgsec', name: 'Mine', scope: 'config', configId: 'cfg' }]
    const all = [
      cmd({ id: 'a', target: 'partner', order: 0 }), cmd({ id: 'b', target: 'partner', sectionId: 'dep', order: 1 }),
      cmd({ id: 'c', target: 'partner', order: 2 }), cmd({ id: 'd', target: 'partner', sectionId: 'cfgsec', order: 3 }),
    ]
    const g = planBand('global', all, sections, local)
    const partner = g.clusters.find((c) => c.kind === 'partner')!
    expect(partner.groups.map((gr) => [gr.section?.name ?? null, gr.chips.map((c) => c.id)])).toEqual([
      [null, ['a', 'c', 'd']],   // d's section belongs to the config band, so here it is loose
      ['Deploy', ['b']],
    ])
    expect(g.sections.map((s) => s.id)).toEqual(['dep'])
  })
})

describe('applicability -- computed, never stored', () => {
  it('a prompt button cannot run where there is no agent; it is listed with the reason, not hidden', () => {
    const all = [cmd({ id: 'p' }), cmd({ id: 's', target: 'partner' })]
    const g = planBand('global', all, [], term)
    expect(g.chips.map((c) => c.id)).toEqual(['s'])
    expect(g.inapplicable.map((x) => [x.cmd.id, x.reason])).toEqual([['p', 'No agent in this session to read a prompt']])
  })
  it('a secret-bearing shell button whose shell is remote cannot run; a local partner can', () => {
    expect(inapplicability(cmd({ id: 'r', target: 'claude', kind: 'shell', hasSecretArg: true }), sessionCapabilities({ provider: 'claude', sessionType: 'ssh', shellOnly: true, configId: 'cfg' } as never))?.reason).toBe('this computer only')
    expect(inapplicability(cmd({ id: 'l', target: 'partner', hasSecretArg: true }), local)).toBeNull()
    // #86: an SSH session's partner is a shell on the host now, where main sets no env var
    expect(inapplicability(cmd({ id: 'l', target: 'partner', hasSecretArg: true }), ssh)?.reason).toBe('this computer only')
    // Command buttons v1: this computer's partner of the same tab takes it.
    expect(inapplicability(cmd({ id: 'l', target: 'partner', hasSecretArg: true, place: 'here' }), ssh)).toBeNull()
  })
  it('named secrets only (2.1.3-beta.38): greyed where a secret cannot arrive, as the unnamed one is', () => {
    const named = { kind: 'shell' as const, secrets: [{ id: 'bb22', name: 'API' }] }
    expect(inapplicability(cmd({ id: 'n', target: 'partner', ...named }), ssh)?.reason).toBe('this computer only')
    expect(inapplicability(cmd({ id: 'n', target: 'claude', ...named }), sessionCapabilities({ provider: 'claude', sessionType: 'ssh', shellOnly: true, configId: 'cfg' } as never))?.reason).toBe('this computer only')
    expect(inapplicability(cmd({ id: 'n', target: 'partner', ...named }), local)).toBeNull()
    expect(inapplicability(cmd({ id: 'n', target: 'partner', place: 'here', ...named }), ssh)).toBeNull()
    // An entry that is no secret (an id that fails the id rule) does not grey it.
    expect(inapplicability(cmd({ id: 'n', target: 'partner', kind: 'shell', secrets: [{ id: 'not safe', name: 'API' }] }), ssh)).toBeNull()
  })
  it('a page button always applies', () => {
    expect(inapplicability(cmd({ id: 'pg', kind: 'page', pageUrl: 'http://x' }), term)).toBeNull()
  })
})

describe('chip title = menu header, one string', () => {
  it('says kind, where it runs, where it shows (the dialog\'s words, 2.1.3-beta.38), section and args, a word each', () => {
    const t = chipTitle(cmd({ id: 'Deploy', label: 'Deploy', target: 'partner', defaultArgs: ['-Env prod'] }), ssh, 'Deploy')
    expect(t).toBe('Deploy — Command · box · All configs · Deploy · -Env prod')
    expect(chipTitle(cmd({ id: 'Here', label: 'Here', target: 'partner', place: 'here' }), ssh)).toBe('Here — Command · This computer · All configs')
    expect(chipTitle(cmd({ id: 'Loc', label: 'Loc', target: 'partner', scope: 'config', configId: 'cfg' }), local)).toBe('Loc — Command · This computer · This config only')
    // A button that shows in two or more configs picked from the saved ones.
    expect(chipTitle(cmd({ id: 'Sel', label: 'Sel', target: 'partner', scope: 'config', configId: 'cfg', configIds: ['cfg', 'cfg-2'] }), local)).toBe('Sel — Command · This computer · Selected configs')
  })
  it('a prompt goes to the Agent, the same words for every harness; a page names its url (2.1.3-beta.31)', () => {
    const fix = cmd({ id: 'Fix', label: 'Fix' })
    expect(chipTitle(fix, local)).toBe('Fix — Prompt · Agent · All configs')
    expect(chipTitle(fix, codex)).toBe(chipTitle(fix, local))
    expect(chipTitle(fix, ssh)).toBe(chipTitle(fix, local))
    for (const caps of [local, codex, ssh]) expect(chipTitle(fix, caps)).not.toMatch(/claude|codex/i)
    expect(chipTitle(cmd({ id: 'D', label: 'Docs', kind: 'page', pageUrl: 'https://d/' }), local)).toBe('Docs — Page · https://d/ · All configs')
  })
  it('a broadcast button says Broadcast, and its side when it has one; the same record without the option does not', () => {
    const base = { id: 'Review', label: 'Review all', kind: 'prompt', target: 'claude' } as const
    const on = chipTitle(cmd({ ...base, broadcast: true }), local)
    expect(on).toBe('Review all — Prompt · Agent · All configs · Broadcast')
    expect(chipTitle(cmd({ ...base, broadcast: true, broadcastTo: 'remote' }), local)).toBe('Review all — Prompt · Agent · All configs · Broadcast remote')
    expect(chipTitle(cmd({ ...base, broadcast: true, broadcastTo: 'local' }), local)).toBe('Review all — Prompt · Agent · All configs · Broadcast local')
    // A side that is not one of ours reads as all.
    expect(chipTitle(cmd({ ...base, broadcast: true, broadcastTo: 'both' as never }), local)).toBe(on)
    expect(chipTitle(cmd({ ...base }), local)).not.toContain('Broadcast')
    expect(chipTitle(cmd({ ...base, broadcastTo: 'remote' }), local)).not.toContain('Broadcast')
    // The option on a record that is not a simple prompt does nothing, so the title says nothing.
    expect(chipTitle(cmd({ ...base, broadcast: true, defaultArgs: ['--strict'] }), local)).not.toContain('Broadcast')
  })
  it('pinnedFirst keeps relative order within each half', () => {
    expect(pinnedFirst([cmd({ id: 'a' }), cmd({ id: 'b', pinned: true }), cmd({ id: 'c' }), cmd({ id: 'd', pinned: true })]).map((c) => c.id)).toEqual(['b', 'd', 'a', 'c'])
  })
})

describe('Selected configs (2.1.3-beta.38): a list button in the bands', () => {
  // A button for cfgA and cfg, filed in a section of cfgA's band.
  const listed = cmd({ id: 'l1', scope: 'config', configId: 'cfgA', configIds: ['cfgA', 'cfg'], kind: 'shell', target: 'partner', sectionId: 'secA', order: 0 })
  const sections: CommandSection[] = [
    { id: 'secA', name: 'Ops', scope: 'config', configId: 'cfgA' },
    { id: 'secC', name: 'Build', scope: 'config', configId: 'cfg' },
  ]

  it('sits in the config band of each config it lists, and of no other', () => {
    const all = [listed, cmd({ id: 'c1', scope: 'config', configId: 'cfg', kind: 'shell', target: 'partner', order: 1 })]
    expect(planBar(all, sections, local, 'cfg')[1].chips.map((c) => c.id)).toEqual(['l1', 'c1'])
    expect(planBar(all, sections, local, 'cfgA')[1].chips.map((c) => c.id)).toEqual(['l1'])
    expect(planBar(all, sections, local, 'elsewhere')[1].chips).toEqual([])
    expect(planBar(all, sections, local, 'cfg')[0].chips).toEqual([])
  })

  it('is in its section in the config that holds it, and unsectioned in a config that does not', () => {
    const groups = (c: string) => planBar([listed], sections, local, c)[1].clusters.flatMap((k) => k.groups.map((g) => [g.section?.id ?? null, g.chips.map((x) => x.id)]))
    expect(groups('cfgA')).toEqual([['secA', ['l1']]])
    expect(groups('cfg')).toEqual([[null, ['l1']]])
  })
})
