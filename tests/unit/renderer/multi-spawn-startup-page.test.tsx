// @vitest-environment jsdom
/**
 * Allow Multi Spawn — the post-install startup page (phase 5).
 *
 * Three things are pinned here, and the third is the one that bites:
 *
 *  1. WHEN IT SHOWS. Once ever, on the upgrade into Multi Spawn: never on a
 *     fresh install, never again once any build has stamped the marker (not
 *     even after a later upgrade, 2.1.1-beta.1 to beta.2 or 2.1.0 to 2.1.1),
 *     and silently stamped away when there is nothing to list. The marker's
 *     PRESENCE is what counts. See onboarding/multi-spawn-intro-gate.ts. (The
 *     ORDERING against the release notes lives with the chain that decides it,
 *     in boot-gates.test.ts.)
 *  2. WHERE EACH TOGGLE STARTS. The EFFECTIVE value, not the stored one: a
 *     config the migration is about to enable must not render OFF for the frame
 *     before it is written. This is the helper the whole page is a rendering of,
 *     so its truth table is exhaustive.
 *  3. WHAT CONTINUE WRITES. Un-ticking an auto-enabled row has to store an
 *     explicit `false`. It holds `undefined` on disk at that moment, so the
 *     obvious `resolveAllowMultiSpawnOnSave(false, stored)` resolves back to
 *     `undefined` — "never chosen" — and the next start's migration switches it
 *     straight on again. The decline must survive future migrations, which is
 *     the entire point of phase 4.1.
 */
import React from 'react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
// The build define the real gate reads. Without it `runningVersion()` answers
// '' and the marker is never stamped — which is the correct fail-safe, but it
// would make every assertion below vacuous.
;(globalThis as any).__APP_VERSION__ = '2.1.0'

const CONFIG: any = { configs: [], groups: [], updateConfig: vi.fn() }
const SESSIONS: any = { sessions: [] }
const DETACHED: any = { entries: [] }
const EMPTY_VIEW = { machines: [], waiting: [], taken: [], ended: [], notMade: [] }
const REACH: any = { view: EMPTY_VIEW }
const APP_META: any = {
  meta: {} as Record<string, unknown>,
  update: vi.fn((u: Record<string, unknown>) => { APP_META.meta = { ...APP_META.meta, ...u } }),
}

const store = (state: any) => {
  const hook: any = (sel: any) => sel(state)
  hook.getState = () => state
  return hook
}

vi.mock('../../../src/renderer/stores/configStore', () => ({ useConfigStore: store(CONFIG) }))
vi.mock('../../../src/renderer/stores/sessionStore', () => ({ useSessionStore: store(SESSIONS) }))
vi.mock('../../../src/renderer/stores/detachedRemotesStore', () => ({ useDetachedRemotesStore: store(DETACHED) }))
vi.mock('../../../src/renderer/stores/reachStore', () => ({ useReachStore: store(REACH) }))
vi.mock('../../../src/renderer/stores/appMetaStore', () => ({ useAppMetaStore: store(APP_META) }))
vi.mock('../../../src/renderer/hooks/useThemeController', () => ({ useResolvedTheme: () => 'dark' }))

const { MultiSpawnStartupPage, groupConfigsForStartup } =
  await import('../../../src/renderer/components/MultiSpawnStartupPage')
const { PERSISTENT_TITLE } = await import('../../../src/renderer/components/sidebar/Badges')
const { decideMultiSpawnIntro, markMultiSpawnIntroSeen } =
  await import('../../../src/renderer/onboarding/multi-spawn-intro-gate')
const { multiSpawnStartupRowState, resolveStartupRowSave, resumingSessionCount } =
  await import('../../../src/renderer/utils/multiSpawn')

const cfg = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  label: id,
  workingDirectory: '/x',
  color: '',
  sessionType: 'local',
  provider: 'claude',
  ...over,
}) as any

const sshCfg = (id: string, over: Record<string, unknown> = {}) =>
  cfg(id, {
    sessionType: 'ssh',
    sshConfig: { host: 'pi.local', port: 22, username: 'dev', remotePath: '~/w' },
    ...over,
  })

const sess = (id: string, configId?: string, kind?: string) => ({ id, configId, kind }) as any

const remote = (sessionId: string, configId: string, over: Record<string, unknown> = {}) => ({
  sessionId,
  configId,
  host: 'pi.local',
  username: 'dev',
  remotePath: '~/w',
  mux: 'tmux' as const,
  label: configId,
  detachedAt: 1,
  ...over,
}) as any

// ── 1. the gate ─────────────────────────────────────────────────────────────

describe('decideMultiSpawnIntro: once ever, on the upgrade into Multi Spawn', () => {
  const base = { currentVersion: '2.1.0', configCount: 3 }

  it('shows on an upgrade from an earlier build', () => {
    const d = decideMultiSpawnIntro({ ...base, lastSeenVersion: '2.0.9', lastRunVersion: '2.0.9' })
    expect(d).toEqual({ show: true, markSeen: false, reason: 'due' })
  })

  it('does NOT show on the second start of the same build', () => {
    const d = decideMultiSpawnIntro({
      ...base, lastSeenVersion: '2.1.0', lastRunVersion: '2.1.0', multiSpawnIntroVersion: '2.1.0',
    })
    expect(d).toEqual({ show: false, markSeen: false, reason: 'already-seen' })
  })

  it('any stamp counts as seen, whatever its format and whichever build wrote it', () => {
    // Presence, not comparison: a stamp is read only for whether it exists, so
    // neither `v2.1.0` nor a stamp from another build can re-fire the page.
    for (const stamp of ['v2.1.0', '2.1.0-rc.12', '2.0.9', '2.2.0']) {
      const d = decideMultiSpawnIntro({
        ...base, lastSeenVersion: '2.0.9', lastRunVersion: '2.0.9', multiSpawnIntroVersion: stamp,
      })
      expect(d, stamp).toEqual({ show: false, markSeen: false, reason: 'already-seen' })
    }
  })

  it('NEVER shows on a fresh install — and stamps, so it does not ambush them later on this build', () => {
    // No stored seen-version is what "first install" means to the What's New
    // gate, and the two must agree about whose launch is a first one.
    const d = decideMultiSpawnIntro({ ...base, configCount: 0 })
    expect(d).toEqual({ show: false, markSeen: true, reason: 'fresh-install' })
    // …and still a fresh install even if they somehow already have configs.
    expect(decideMultiSpawnIntro({ ...base, configCount: 5 }).reason).toBe('fresh-install')
  })

  it('no saved configs: stamps SILENTLY rather than showing an empty list', () => {
    const d = decideMultiSpawnIntro({ ...base, configCount: 0, lastSeenVersion: '2.0.9', lastRunVersion: '2.0.9' })
    expect(d).toEqual({ show: false, markSeen: true, reason: 'no-configs' })
  })

  // The three below are the regression for the page coming back on every
  // update: under the old per-build rule (stamp must EQUAL the running
  // version) each of them returned { show: true, reason: 'due' }.
  it('never shows again after a later upgrade: the marker is once-ever, not per-build', () => {
    const d = decideMultiSpawnIntro({
      currentVersion: '2.2.0', configCount: 2, lastSeenVersion: '2.1.0', lastRunVersion: '2.1.0',
      multiSpawnIntroVersion: '2.1.0',
    })
    expect(d).toEqual({ show: false, markSeen: false, reason: 'already-seen' })
  })

  it('the owner case: answered on 2.1.1-beta.1, upgraded to 2.1.1-beta.2, does NOT see it again', () => {
    const d = decideMultiSpawnIntro({
      currentVersion: '2.1.1-beta.2', configCount: 5, channel: 'beta',
      lastSeenVersion: '2.1.1-beta.1', lastRunVersion: '2.1.1-beta.1',
      multiSpawnIntroVersion: '2.1.1-beta.1',
    })
    expect(d).toEqual({ show: false, markSeen: false, reason: 'already-seen' })
  })

  it('the stable path: offered on 2.1.0, upgraded to 2.1.1, does NOT see it again', () => {
    const d = decideMultiSpawnIntro({
      currentVersion: '2.1.1', configCount: 3, channel: 'stable',
      lastSeenVersion: '2.1.0', lastRunVersion: '2.1.0',
      multiSpawnIntroVersion: '2.1.0',
    })
    expect(d).toEqual({ show: false, markSeen: false, reason: 'already-seen' })
  })

  it('no stamp yet on this build (the app closed while the page was up): shows again', () => {
    // Skip and Continue are the only ways out, and both stamp. An app closed
    // with the page still open has no stamp, so the next start offers it again.
    const d = decideMultiSpawnIntro({
      currentVersion: '2.1.1', configCount: 3, lastSeenVersion: '2.1.1', lastRunVersion: '2.1.1',
    })
    expect(d).toEqual({ show: true, markSeen: false, reason: 'due' })
  })

  it('a build with no version define shows nothing and stamps nothing', () => {
    const d = decideMultiSpawnIntro({ currentVersion: '', configCount: 3, lastSeenVersion: '2.0.9' })
    expect(d).toEqual({ show: false, markSeen: false, reason: 'no-version' })
  })

  it('the stamp records the version RUNNING, never the changelog head (#369)', () => {
    APP_META.meta = {}
    markMultiSpawnIntroSeen()
    expect(APP_META.meta.multiSpawnIntroVersion).toBe('2.1.0')
    // And it is its OWN field: stamping this must not claim the release notes
    // were read, nor be satisfied by them having been.
    expect(APP_META.meta.lastSeenVersion).toBeUndefined()
  })
})

// ── 2. the effective initial state ──────────────────────────────────────────

describe('multiSpawnStartupRowState — where each toggle starts', () => {
  // Exhaustive by construction: every arm of the helper appears at least twice
  // with a different expectation, so flipping any one of them fails a case.
  const cases: Array<{
    name: string
    stored: unknown
    copies: number
    auto: string[]
    expect: { enabled: boolean; auto: boolean }
  }> = [
    { name: 'stored true, user set it earlier', stored: true, copies: 0, auto: [], expect: { enabled: true, auto: false } },
    { name: 'stored true with copies but not migrated this start', stored: true, copies: 3, auto: [], expect: { enabled: true, auto: false } },
    { name: 'stored true because THIS start migrated it', stored: true, copies: 2, auto: ['a'], expect: { enabled: true, auto: true } },
    { name: 'migrated this start but a copy has since exited — on, no chip', stored: true, copies: 1, auto: ['a'], expect: { enabled: true, auto: false } },
    { name: 'never chosen, two copies — the migration is about to enable it', stored: undefined, copies: 2, auto: [], expect: { enabled: true, auto: true } },
    { name: 'never chosen, one copy', stored: undefined, copies: 1, auto: [], expect: { enabled: false, auto: false } },
    { name: 'never chosen, no copies', stored: undefined, copies: 0, auto: [], expect: { enabled: false, auto: false } },
    { name: 'EXPLICITLY DECLINED, three copies — off, and no chip', stored: false, copies: 3, auto: [], expect: { enabled: false, auto: false } },
    { name: 'explicitly declined, no copies', stored: false, copies: 0, auto: [], expect: { enabled: false, auto: false } },
    { name: 'hand-edited garbage fails closed', stored: 'yes', copies: 3, auto: [], expect: { enabled: false, auto: false } },
  ]

  for (const c of cases) {
    it(c.name, () => {
      const config = cfg('a', { allowMultiSpawn: c.stored })
      const sessions = Array.from({ length: c.copies }, (_, i) => sess(`s${i}`, 'a'))
      const state = multiSpawnStartupRowState(config, sessions, [], c.auto)
      expect(state.count).toBe(c.copies)
      expect(state.enabled).toBe(c.expect.enabled)
      expect(state.auto).toBe(c.expect.auto)
    })
  }

  it('counts a resumable remote as a copy, like the migration does', () => {
    const state = multiSpawnStartupRowState(sshCfg('a'), [sess('s1', 'a')], [remote('det-1', 'a')])
    expect(state.count).toBe(2)
    expect(state).toMatchObject({ enabled: true, auto: true })
  })
})

describe('resolveStartupRowSave — what Continue writes', () => {
  const rowFor = (stored: unknown, copies: number, auto: string[] = []) =>
    multiSpawnStartupRowState(
      cfg('a', { allowMultiSpawn: stored }),
      Array.from({ length: copies }, (_, i) => sess(`s${i}`, 'a')),
      [], auto,
    )

  it('un-ticking an AUTO-ENABLED row stores an explicit false, not undefined', () => {
    // The bug this exists to prevent: `undefined` means "never chosen", so the
    // next start's migration sees two copies and turns it back on. Forever.
    const row = rowFor(undefined, 2)
    expect(row.enabled).toBe(true)
    expect(resolveStartupRowSave(false, row, undefined)).toBe(false)
  })

  it('un-ticking a row the migration ALREADY wrote also stores false', () => {
    expect(resolveStartupRowSave(false, rowFor(true, 2, ['a']), true)).toBe(false)
  })

  it('leaving an untouched never-chosen row alone keeps it undefined', () => {
    expect(resolveStartupRowSave(false, rowFor(undefined, 1), undefined)).toBeUndefined()
  })

  it('ticking anything stores true', () => {
    expect(resolveStartupRowSave(true, rowFor(undefined, 0), undefined)).toBe(true)
    expect(resolveStartupRowSave(true, rowFor(false, 0), false)).toBe(true)
  })

  it('a standing decline left alone stays a decline', () => {
    expect(resolveStartupRowSave(false, rowFor(false, 3), false)).toBe(false)
  })
})

describe('resumingSessionCount', () => {
  it('adds restored sessions to registry entries', () => {
    expect(resumingSessionCount([sess('s1', 'a'), sess('s2', 'b')], [remote('det-1', 'c')])).toBe(3)
  })

  it('never double-counts a remote whose session came back live', () => {
    expect(resumingSessionCount([sess('det-1', 'a')], [remote('det-1', 'a')])).toBe(1)
  })

  it('skips the config-less Ask Conductor session', () => {
    expect(resumingSessionCount([sess('ask', undefined, 'ask')], [])).toBe(0)
  })

  it('is zero when nothing is coming back', () => {
    expect(resumingSessionCount([], [])).toBe(0)
  })
})

describe('groupConfigsForStartup — the sidebar\'s grouping', () => {
  it('groups in the sidebar\'s order with Ungrouped last', () => {
    const groups = [{ id: 'g1', name: 'Servers' }, { id: 'g2', name: 'Raspberry Pis' }] as any
    const configs = [cfg('loose'), cfg('a', { groupId: 'g1' }), cfg('b', { groupId: 'g2' })]
    expect(groupConfigsForStartup(configs, groups).map((g) => [g.name, g.configs.map((c) => c.id)]))
      .toEqual([['Servers', ['a']], ['Raspberry Pis', ['b']], ['Ungrouped', ['loose']]])
  })

  it('a stale groupId counts as loose, exactly as the sidebar treats it', () => {
    const out = groupConfigsForStartup([cfg('a', { groupId: 'gone' })], [])
    expect(out).toEqual([{ id: null, name: 'Ungrouped', configs: [expect.objectContaining({ id: 'a' })] }])
  })

  it('drops an empty group rather than showing a heading over nothing', () => {
    expect(groupConfigsForStartup([], [{ id: 'g1', name: 'Servers' } as any])).toEqual([])
  })
})

// ── 3. the page itself ──────────────────────────────────────────────────────

describe('MultiSpawnStartupPage — the real page', () => {
  let container: HTMLDivElement
  let root: Root
  let onDone: ReturnType<typeof vi.fn>

  beforeEach(() => {
    CONFIG.configs = []
    CONFIG.groups = []
    CONFIG.updateConfig = vi.fn()
    SESSIONS.sessions = []
    DETACHED.entries = []
    REACH.view = EMPTY_VIEW
    APP_META.meta = {}
    APP_META.update = vi.fn((u: Record<string, unknown>) => { APP_META.meta = { ...APP_META.meta, ...u } })
    onDone = vi.fn()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })
  afterEach(() => { act(() => root.unmount()); container.remove() })

  // The page counts from the restore-time tally App hands it; these cases
  // set the sessions and remotes it tallied.
  const render = (autoEnabledIds: string[] = [], tally: unknown = { sessions: SESSIONS.sessions, detached: DETACHED.entries }) =>
    act(() => root.render(React.createElement(MultiSpawnStartupPage, { autoEnabledIds, tally, onDone } as never)))

  const q = (sel: string) => container.querySelector(sel) as HTMLElement | null
  const rowEl = (id: string) => q(`[data-testid="multi-spawn-startup-row"][data-config-id="${id}"]`)!
  const toggleEl = (id: string) => rowEl(id).querySelector('[role="switch"]') as HTMLElement
  const chipEl = (id: string) => q(`[data-testid="multi-spawn-startup-autochip"][data-config-id="${id}"]`)
  const click = (el: HTMLElement) => act(() => { el.click() })

  it('lists every saved config, grouped, with the hero and the safety note', () => {
    CONFIG.groups = [{ id: 'g1', name: 'Servers' }]
    CONFIG.configs = [cfg('web', { groupId: 'g1' }), cfg('local')]
    render()
    expect(q('h1')!.textContent).toBe('Enable Multi Spawn')
    expect(container.querySelectorAll('[data-testid="multi-spawn-startup-row"]').length).toBe(2)
    expect(Array.from(container.querySelectorAll('[data-testid="multi-spawn-startup-group"]'))
      .map((g) => g.getAttribute('data-group-name'))).toEqual(['Servers', 'Ungrouped'])
    expect(q('[data-testid="multi-spawn-startup-note"]')!.textContent).toContain('Skipping is safe.')
  })

  it('lists no config of an assistant this version does not have, since nothing of it starts (2.1.3-beta.43)', () => {
    CONFIG.configs = [cfg('web'), cfg('future', { provider: 'futureai' })]
    render()
    expect(container.querySelectorAll('[data-testid="multi-spawn-startup-row"]').length).toBe(1)
    expect(rowEl('web')).not.toBeNull()
  })

  it('the subtitle says what Multi Spawn does without claiming it is new in this update', () => {
    // The page can come up on a build that did not bring Multi Spawn in (an
    // app closed with the page open, then updated), so the copy must hold on
    // whichever build shows it.
    CONFIG.configs = [cfg('a')]
    render()
    const subtitle = q('h1')!.nextElementSibling as HTMLElement
    expect(subtitle.textContent).toContain('Launch several copies of a saved config at once.')
    expect(container.textContent).not.toMatch(/new in this update/i)
  })

  it('no resuming sessions: NO strip, and no counts derived from them', () => {
    CONFIG.configs = [cfg('a'), cfg('b', { allowMultiSpawn: true })]
    render()
    expect(q('[data-testid="multi-spawn-startup-resume-note"]')).toBeNull()
    expect(container.querySelectorAll('[data-testid="multi-spawn-startup-autochip"]').length).toBe(0)
  })

  it('sessions resuming: the strip says how many, and it is the number the counts came from', () => {
    CONFIG.configs = [cfg('a')]
    SESSIONS.sessions = [sess('s1', 'a'), sess('s2', 'a')]
    DETACHED.entries = []
    render()
    const strip = q('[data-testid="multi-spawn-startup-resume-note"]')!
    expect(strip.textContent).toContain('2 sessions about to resume')
    // …and the row's own chip agrees with it.
    expect(chipEl('a')!.textContent).toContain('2 copies found')
  })

  it('walk fix N5: counts come from the restore-time tally, not the live sessions (a launch after the restore is not a restored copy)', () => {
    CONFIG.configs = [cfg('a')]
    // Live now: the restored copy plus a fresh launch. Tallied at restore: one.
    SESSIONS.sessions = [sess('s1', 'a'), sess('fresh', 'a')]
    render([], { sessions: [sess('s1', 'a')], detached: [] })
    expect(q('[data-testid="multi-spawn-startup-resume-note"]')!.textContent).toContain('1 session about to resume')
    expect(chipEl('a')).toBeNull()
    // No tally yet: nothing is resuming, whatever is live.
    act(() => root.unmount())
    root = createRoot(container)
    render([], null)
    expect(q('[data-testid="multi-spawn-startup-resume-note"]')).toBeNull()
  })

  it('singular strip copy for a single resuming session', () => {
    CONFIG.configs = [cfg('a')]
    SESSIONS.sessions = [sess('s1', 'a')]
    render()
    expect(q('[data-testid="multi-spawn-startup-resume-note"]')!.textContent).toContain('1 session about to resume')
  })

  it('initial toggle states: stored-true on, migration-enable on + chip, undefined off, declined off with NO chip', () => {
    CONFIG.configs = [
      cfg('stored-on', { allowMultiSpawn: true }),
      cfg('migrating'),
      cfg('untouched'),
      cfg('declined', { allowMultiSpawn: false }),
    ]
    SESSIONS.sessions = [
      sess('m1', 'migrating'), sess('m2', 'migrating'),
      sess('d1', 'declined'), sess('d2', 'declined'), sess('d3', 'declined'),
    ]
    render()
    expect(toggleEl('stored-on').getAttribute('aria-checked')).toBe('true')
    expect(toggleEl('migrating').getAttribute('aria-checked')).toBe('true')
    expect(toggleEl('untouched').getAttribute('aria-checked')).toBe('false')
    expect(toggleEl('declined').getAttribute('aria-checked')).toBe('false')
    expect(chipEl('migrating')!.textContent).toContain('auto · 2 copies found')
    // The decline is the load-bearing one: three copies are live and it still
    // renders OFF with no chip, because the migration promised not to touch it.
    expect(chipEl('declined')).toBeNull()
    expect(chipEl('stored-on')).toBeNull()
  })

  it('a row the migration enabled BEFORE the page mounted still gets its chip', () => {
    // By the time the page opens, App.tsx has already written `true`, so the
    // stored value no longer says who set it — autoEnabledIds does.
    CONFIG.configs = [cfg('a', { allowMultiSpawn: true })]
    SESSIONS.sessions = [sess('s1', 'a'), sess('s2', 'a')]
    render(['a'])
    expect(chipEl('a')!.textContent).toContain('auto · 2 copies found')
  })

  it('Continue persists the tri-state correctly across all four row kinds', () => {
    CONFIG.configs = [
      cfg('turn-off-auto'),                          // undefined + 2 copies => auto-on
      cfg('untouched'),                              // undefined, single copy
      cfg('turn-on'),                                // undefined, user ticks it
      cfg('stored-on', { allowMultiSpawn: true }),   // already true, left alone
    ]
    SESSIONS.sessions = [sess('a1', 'turn-off-auto'), sess('a2', 'turn-off-auto'), sess('u1', 'untouched')]
    render()
    click(toggleEl('turn-off-auto'))
    click(toggleEl('turn-on'))
    click(q('[data-testid="multi-spawn-startup-continue"]')!)

    const written = new Map<string, unknown>(
      CONFIG.updateConfig.mock.calls.map((c: any[]) => [c[0], c[1].allowMultiSpawn]),
    )
    // The decline must be EXPLICIT or the next start's migration undoes it.
    expect(written.get('turn-off-auto')).toBe(false)
    expect(written.get('turn-on')).toBe(true)
    // Untouched rows are not rewritten at all: still `undefined` on disk, still
    // clean, still eligible for grandfathering later.
    expect(written.has('untouched')).toBe(false)
    expect(written.has('stored-on')).toBe(false)
    expect(APP_META.meta.multiSpawnIntroVersion).toBe('2.1.0')
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('Skip persists NOTHING but the seen marker', () => {
    CONFIG.configs = [cfg('auto'), cfg('plain')]
    SESSIONS.sessions = [sess('s1', 'auto'), sess('s2', 'auto')]
    render()
    click(q('[data-testid="multi-spawn-startup-skip"]')!)
    expect(CONFIG.updateConfig).not.toHaveBeenCalled()
    expect(APP_META.meta.multiSpawnIntroVersion).toBe('2.1.0')
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('a flip survives a re-render — user decisions outrank the derived state', () => {
    CONFIG.configs = [cfg('a')]
    SESSIONS.sessions = [sess('s1', 'a'), sess('s2', 'a')]
    render()
    expect(toggleEl('a').getAttribute('aria-checked')).toBe('true')
    click(toggleEl('a'))
    expect(toggleEl('a').getAttribute('aria-checked')).toBe('false')
    // A session finishing its restore re-derives every row; the decline stays.
    SESSIONS.sessions = [...SESSIONS.sessions, sess('s3', 'a')]
    render()
    expect(toggleEl('a').getAttribute('aria-checked')).toBe('false')
  })

  it('reuses the sidebar\'s badges so a config is recognisable by eye', () => {
    CONFIG.configs = [sshCfg('pi', { allowMultiSpawn: true })]
    DETACHED.entries = [remote('det-1', 'pi', { mux: 'helper', did: '0123456789abcdef0123456789abcdef' })]
    // 2.1.3-beta.42 (REACH41 PR 5): the count is what main says: the session was there at the last look.
    REACH.view = { ...EMPTY_VIEW, cards: { ready: ['det-1'], ended: [] } }
    render()
    const row = rowEl('pi')
    expect(row.querySelector('[data-testid="type-badge-claude"]')).toBeTruthy()
    expect(row.querySelector('[data-testid="ssh-persistent-badge"]')).toBeTruthy()
    expect(row.querySelector('[data-testid="ssh-reattach-badge"]')!.textContent).toContain('1')
  })

  it('a row\'s SSH-Persistent chip names what keeps its config\'s sessions, as its Saved row does (2.1.3-beta.19 section 1.2)', () => {
    CONFIG.configs = [sshCfg('pi')]
    DETACHED.entries = [remote('det-1', 'pi', { mux: 'helper', did: '0123456789abcdef0123456789abcdef' })]
    render()
    expect(rowEl('pi').querySelector('[data-testid="ssh-persistent-badge"]')!.getAttribute('title')).toBe(PERSISTENT_TITLE.helper)
  })

  // Phase 6: the page inherits the sidebar's three-way transport chip, so a
  // container config reads the same here as it does in the Saved list.
  it('inherits the CONTAINER badge, replacing the SSH one', () => {
    CONFIG.configs = [sshCfg('rocky', { sshConfig: { host: 'r', port: 22, username: 'u', remotePath: '~', runtime: { type: 'container', container: 'rocky-dev', engine: 'podman' } } })]
    render()
    const row = rowEl('rocky')
    const badge = row.querySelector('[data-testid="ssh-container-badge"]') as HTMLElement
    expect(badge).toBeTruthy()
    expect(badge.title).toContain('Container session over SSH')
    expect(badge.title).toContain('rocky-dev')
    expect(row.querySelector('[data-testid="ssh-badge"]')).toBeNull()
    expect(row.querySelector('[data-testid="ssh-persistent-badge"]')).toBeNull()
  })

  it('a non-detachable, non-container config still reads plain SSH', () => {
    CONFIG.configs = [sshCfg('bare', { sshConfig: { host: 'b', port: 22, username: 'u', remotePath: '~', detachable: false } })]
    render()
    const row = rowEl('bare')
    expect(row.querySelector('[data-testid="ssh-badge"]')).toBeTruthy()
    expect(row.querySelector('[data-testid="ssh-container-badge"]')).toBeNull()
  })
})
