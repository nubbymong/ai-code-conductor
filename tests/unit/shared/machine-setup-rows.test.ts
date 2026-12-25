/**
 * 2.1.3-beta.42 (lane MACP41, stage 8): what the Machines page draws of what a
 * machine needs (src/shared/machine-setup-rows.ts), from the readings stage 7
 * keeps and the table of needs (the page field of each of its 33 rows).
 *
 * One test for each kind of the table's `page` field:
 *   reading        a row when the Check read it as missing; a name in Works when it read it as met
 *   already        a name in Works, where the machine's own record says it works
 *   failure-words  a name in Works while the machine answers; never a row of its own
 *   wait, never, none   never drawn
 * and NOT READ draws nothing at all. PURE: no screen, no machine.
 */
import { describe, it, expect } from 'vitest'
import { setupModelOf, setupViewOf, SETUP_TABLE, type SetupInput } from '../../../src/shared/machine-setup-rows'
import { MACHINE_SETUP_WORDS, sleepTimeText } from '../../../src/shared/machine-reason-words'

const input = (setup: Record<string, unknown> | undefined, over: Record<string, unknown> = {}): SetupInput =>
  ({ checked: true, reachable: true, ...(setup ? { setup } : {}), ...over }) as unknown as SetupInput
const mac = (s: Record<string, unknown>, over: Record<string, unknown> = {}) => input({ system: 'mac', ...s }, over)
const windows = (s: Record<string, unknown>, over: Record<string, unknown> = {}) => input({ system: 'windows', ...s }, over)
const linux = (s: Record<string, unknown>, over: Record<string, unknown> = {}) => input({ system: 'linux', ...s }, over)
const ids = (m: ReturnType<typeof setupModelOf>) => (m ? m.rows.map((r) => r.id) : [])
const works = (m: ReturnType<typeof setupModelOf>) => (m ? m.works.map((w) => w.name) : [])

describe('page kind reading, read as missing: one row, in the bar\'s own shape', () => {
  it('a Mac with nobody signed in at its desktop: Image paste, in the warning tone, with both places', () => {
    const m = setupModelOf(mac({ desktop: 'missing', sleep: 'fine' }))
    expect(m?.rows).toHaveLength(1)
    expect(m?.rows[0]).toEqual({
      id: 'mac.image-paste',
      name: 'Image paste',
      hover: 'Image paste and Snap',
      state: 'Nobody signed in',
      tone: 'warn',
      places: [
        { path: ["Mac's own screen", 'Sign in'] },
        { lead: 'After a restart', path: ['System Settings', 'Users & Groups', 'Automatically log in as'], hover: 'Not with FileVault on, on a managed Mac, or with an Apple Account password' },
      ],
    })
  })

  it('a Mac that sleeps when idle: Stay awake, plain, the Energy path', () => {
    const r = setupModelOf(mac({ desktop: 'fine', sleep: 'missing' }))?.rows[0]
    expect(r).toMatchObject({ id: 'mac.stay-awake', name: 'Stay awake', state: 'Sleeps when idle', tone: 'plain' })
    expect(r?.places[0].path).toEqual(['System Settings', 'Energy', 'Prevent automatic sleeping when the display is off'])
  })

  // Review of stage 8, MINOR 3: the Energy pane exists only on a desktop Mac; a laptop has the setting under Battery, Options. The
  // record cannot tell the two apart, so both are drawn places (as Image paste draws "After a restart"), and the path a laptop needs is
  // in the row, not only in a hover. The switch's full name is over the 60-character line rule, so it is that place's hover.
  it('a Mac Stay awake row has two places: the desktop Energy pane, and a laptop\'s Battery options with the switch named in its hover', () => {
    const r = setupModelOf(mac({ desktop: 'fine', sleep: 'missing' }))?.rows[0]
    expect(r?.places).toEqual([
      { path: ['System Settings', 'Energy', 'Prevent automatic sleeping when the display is off'] },
      { lead: 'On a laptop', path: ['System Settings', 'Battery', 'Options'], hover: 'Prevent automatic sleeping on power adapter when the display is off' },
    ])
  })

  it('a Windows PC whose ssh server does not start itself: Connect, in the warning tone, through Services', () => {
    const r = setupModelOf(windows({ sshStart: 'missing', sleep: 'fine' }))?.rows[0]
    expect(r).toMatchObject({ id: 'windows.connect', name: 'Connect', state: 'Does not start itself', tone: 'warn' })
    expect(r?.places[0].path).toEqual(['Services', 'OpenSSH SSH Server', 'Startup type', 'Automatic'])
  })

  it('a Windows PC that sleeps: Stay awake, plain, through Settings', () => {
    const r = setupModelOf(windows({ sshStart: 'fine', sleep: 'missing' }))?.rows[0]
    expect(r).toMatchObject({ id: 'windows.stay-awake', state: 'Sleeps when idle', tone: 'plain' })
    expect(r?.places[0].path).toEqual(['Settings', 'System', 'Power & battery', 'Screen, sleep, & hibernate timeouts', 'Make my device sleep after'])
  })

  it('a Linux machine whose idle action acts: Stay awake, plain, logind and then a GNOME desktop', () => {
    const r = setupModelOf(linux({ sleep: 'missing' }))?.rows[0]
    expect(r).toMatchObject({ id: 'linux.stay-awake', name: 'Stay awake', state: 'Idle action on', tone: 'plain' })
    expect(r?.places).toEqual([
      { path: ['/etc/systemd/logind.conf', 'IdleAction=ignore'] },
      { lead: 'On a GNOME desktop', path: ['Power', 'Power Saving Options', 'Automatic Suspend'] },
    ])
  })

  it('the warning rows come first, then the plain ones, each in the table\'s order', () => {
    expect(ids(setupModelOf(mac({ desktop: 'missing', sleep: 'missing' })))).toEqual(['mac.image-paste', 'mac.stay-awake'])
    expect(ids(setupModelOf(windows({ sshStart: 'missing', sleep: 'missing' })))).toEqual(['windows.connect', 'windows.stay-awake'])
  })

  it('Snap shares the Image paste row: one reading, one row', () => {
    const rows = SETUP_TABLE.filter((r) => r.system === 'mac' && (r.ability === 'Snap' || r.ability === 'Image paste'))
    expect(rows.map((r) => r.need)).toEqual(['mac.image-paste', 'mac.image-paste'])
    expect(ids(setupModelOf(mac({ desktop: 'missing' })))).toEqual(['mac.image-paste'])
  })
})

describe('page kind reading, read as met: no row, and a name in Works', () => {
  it('a reading that is fine makes no row, and is named in Works beside a row that is missing', () => {
    const m = setupModelOf(mac({ desktop: 'missing', sleep: 'fine' }))
    expect(ids(m)).toEqual(['mac.image-paste'])
    expect(works(m)).toContain('No idle sleep')
    const w = setupModelOf(windows({ sshStart: 'fine', sleep: 'missing' }))
    expect(works(w)).toContain('Connect')
    expect(works(setupModelOf(mac({ desktop: 'fine', sleep: 'missing' })))).toContain('Image paste')
  })

  // Review of stage 8, MINOR 3: the Check read the plugged-in setting of a Mac and of a Windows PC, not the battery's, so "No idle sleep"
  // says which one it read.
  it('No idle sleep is named in Works with a hover that says it is the plugged-in value', () => {
    for (const m of [setupModelOf(mac({ desktop: 'missing', sleep: 'fine' })), setupModelOf(windows({ sshStart: 'missing', sleep: 'fine' }))]) {
      expect(m?.works.find((w) => w.name === 'No idle sleep')?.hover).toBe('The value for when it is plugged in')
    }
  })

  it('Image paste is named in Works once, with the hover that says it carries Snap', () => {
    const m = setupModelOf(mac({ desktop: 'fine', sleep: 'missing' }))
    const hits = m?.works.filter((x) => x.name === 'Image paste')
    expect(hits).toHaveLength(1)
    expect(hits?.[0].hover).toBe('Image paste and Snap')
  })
})

describe('page kind already: named in Works where the machine\'s own record says it works', () => {
  const missing = { desktop: 'missing' }
  it('Status line and hooks (a Mac): named while the Check found the assistant, not when it did not', () => {
    expect(works(setupModelOf(mac(missing)))).toContain('Status line and hooks')
    expect(works(setupModelOf(mac(missing, { noClaudeNote: 'x' })))).not.toContain('Status line and hooks')
    expect(works(setupModelOf(mac(missing, { noCliNote: 'x' })))).not.toContain('Status line and hooks')
  })

  it('Keep the session (Windows, Linux): named only where the card says they are kept', () => {
    expect(works(setupModelOf(windows({ sshStart: 'missing' }, { persistentCode: 'persistent-kept' })))).toContain('Session kept')
    expect(works(setupModelOf(windows({ sshStart: 'missing' }, { persistentCode: 'persistent-off' })))).not.toContain('Session kept')
    expect(works(setupModelOf(linux({ sleep: 'missing' })))).toContain('Session kept')
    expect(works(setupModelOf(linux({ sleep: 'missing' }, { persistentCode: 'persistent-off' })))).not.toContain('Session kept')
    expect(works(setupModelOf(linux({ sleep: 'missing' }, { persistentCode: 'persistent-unknown' })))).not.toContain('Session kept')
  })

  it('Containers: named only where the machine\'s own reading shows an engine running', () => {
    const engine = (over: Record<string, unknown>) => ({ at: 1, tools: [{ installed: true, running: true, counted: true, count: 1, runningCount: 1, ...over }] })
    expect(works(setupModelOf(linux({ sleep: 'missing' }, { tools: engine({ tool: 'docker' }) })))).toContain('Containers')
    expect(works(setupModelOf(linux({ sleep: 'missing' }, { tools: engine({ tool: 'docker', running: false }) })))).not.toContain('Containers')
    expect(works(setupModelOf(linux({ sleep: 'missing' }, { tools: engine({ tool: 'hyper-v' }) })))).not.toContain('Containers')
    expect(works(setupModelOf(linux({ sleep: 'missing' })))).not.toContain('Containers')
  })

  // Review of stage 8, NIT 4: a Windows PC whose Check passed with no Claude Code found is the same fact as a Mac in that state, so it
  // gets the same answer: the name rests on the Check having found the assistant, not on the Check having passed.
  it('Status line and hooks on a Windows PC: named while the Check found the assistant, as on a Mac, and not when it found none', () => {
    expect(works(setupModelOf(windows({ sshStart: 'missing' })))).toContain('Status line and hooks')
    expect(works(setupModelOf(windows({ sshStart: 'missing' }, { checked: false })))).not.toContain('Status line and hooks')
    expect(works(setupModelOf(windows({ sshStart: 'missing' }, { noClaudeNote: 'x' })))).not.toContain('Status line and hooks')
    expect(works(setupModelOf(windows({ sshStart: 'missing' }, { noCliNote: 'x' })))).not.toContain('Status line and hooks')
    for (const note of [{ noClaudeNote: 'x' }, { noCliNote: 'x' }]) {
      expect(works(setupModelOf(mac({ desktop: 'missing' }, note))).includes('Status line and hooks')).toBe(works(setupModelOf(windows({ sshStart: 'missing' }, note))).includes('Status line and hooks'))
    }
  })
})

describe('page kind failure-words: named in Works while it works, and never a row of its own', () => {
  it('Connect on a Mac is named while the machine answers, and not while it does not', () => {
    expect(works(setupModelOf(mac({ desktop: 'missing' })))).toContain('Connect')
    expect(works(setupModelOf(mac({ desktop: 'missing' }, { reachable: false })))).not.toContain('Connect')
    expect(works(setupModelOf(mac({ desktop: 'missing' }, { checked: false })))).not.toContain('Connect')
    expect(ids(setupModelOf(mac({ desktop: 'missing' }, { reachable: false })))).toEqual(['mac.image-paste'])
  })

  it('Connect with a key (Windows) is named only for a machine that signs in by key', () => {
    expect(works(setupModelOf(windows({ sleep: 'missing' }, { signIn: 'key' })))).toContain('Connect with a key')
    expect(works(setupModelOf(windows({ sleep: 'missing' }, { signIn: 'password' })))).not.toContain('Connect with a key')
    expect(works(setupModelOf(windows({ sleep: 'missing' })))).not.toContain('Connect with a key')
  })

  it('no machine gets a row for a failure-words need: the refusal\'s own words are the built ones', () => {
    for (const r of SETUP_TABLE.filter((x) => x.page === 'failure-words')) expect(r.need && r.reading, r.ability).toBeFalsy()
    const m = setupModelOf(mac({ desktop: 'missing' }, { reachable: false }))
    expect(m?.rows.map((r) => r.name)).toEqual(['Image paste'])
  })
})

/** Every ability of the table that is not drawn, by its kind of page. */
const NEVER_DRAWN = (page: 'wait' | 'never' | 'none') => SETUP_TABLE.filter((r) => r.page === page)
/** The loudest record a machine can have: every reading missing, every signal working. */
const LOUD = {
  mac: mac({ desktop: 'missing', sleep: 'missing', sleepSeconds: 600 }, { signIn: 'key', persistentCode: 'persistent-kept', tools: { at: 1, tools: [{ tool: 'docker', installed: true, running: true, counted: true }] } }),
  windows: windows({ sshStart: 'missing', sleep: 'missing', sleepSeconds: 600 }, { signIn: 'key', persistentCode: 'persistent-kept', tools: { at: 1, tools: [{ tool: 'docker-desktop', installed: true, running: true, counted: true }] } }),
  linux: linux({ sleep: 'missing', sleepSeconds: 1800 }, { tools: { at: 1, tools: [{ tool: 'docker', installed: true, running: true, counted: true }] } }),
}
const drawn = (system: 'mac' | 'windows' | 'linux'): string[] => {
  const m = setupModelOf(LOUD[system])
  return m ? [...m.rows.map((r) => r.name), ...m.works.map((w) => w.name)] : []
}

describe.each(['wait', 'never', 'none'] as const)('page kind %s: never drawn', (page) => {
  it('the table has such rows, and none of them has a need of its own', () => {
    expect(NEVER_DRAWN(page).length).toBeGreaterThan(0)
    for (const r of NEVER_DRAWN(page)) expect(r.need, `${r.system} ${r.ability}`).toBeUndefined()
  })

  it('no row and no name in Works, on the loudest record of each system', () => {
    for (const r of NEVER_DRAWN(page)) {
      const shown = drawn(r.system)
      // A name shared with a drawn need of the same system (Connect on Windows reads) is that need's, not this row's.
      const sharedWithDrawn = SETUP_TABLE.some((x) => x.system === r.system && x.page !== page && x.ability === r.ability && x.need)
      if (!sharedWithDrawn) expect(shown, `${r.system} ${r.ability}`).not.toContain(r.ability)
    }
  })
})

// Review of stage 8, NIT 6: the guard "the machine answered" is in each rule of Works (answers, key, assistant, kept, engine); a machine
// that does not answer (its last try got no answer, or it has had no Check) names nothing that needs it to answer, on each system. Before
// this test only Connect and the Windows hooks name were looked at, so a rule that lost its guard would still have passed.
describe('a machine that does not answer names nothing in Works that needs it to answer', () => {
  const docker = (tool: string) => ({ at: 1, tools: [{ tool, installed: true, running: true, counted: true, count: 1, runningCount: 1 }] })
  const CASES = {
    mac: { rec: (over: Record<string, unknown>) => mac({ desktop: 'missing', sleep: 'not-read' }, { tools: docker('docker'), ...over }), up: ['Connect', 'Status line and hooks', 'Containers'] },
    windows: { rec: (over: Record<string, unknown>) => windows({ sshStart: 'missing', sleep: 'not-read' }, { signIn: 'key', persistentCode: 'persistent-kept', tools: docker('docker-desktop'), ...over }), up: ['Connect with a key', 'Session kept', 'Status line and hooks', 'Containers'] },
    linux: { rec: (over: Record<string, unknown>) => linux({ sleep: 'missing' }, { tools: docker('docker'), ...over }), up: ['Session kept', 'Containers'] },
  } as const

  it.each(Object.keys(CASES) as Array<keyof typeof CASES>)('%s: with every signal present and the machine answering, Works names them; with no answer, none', (system) => {
    const { rec, up } = CASES[system]
    expect(works(setupModelOf(rec({})))).toEqual(up)
    for (const down of [{ reachable: false }, { checked: false }, { checked: false, reachable: false }]) {
      const m = setupModelOf(rec(down))
      expect(m?.rows.length, JSON.stringify(down)).toBeGreaterThan(0)
      expect(works(m), JSON.stringify(down)).toEqual([])
    }
  })

  // The same rule for a name that comes from a reading. The readings of the last Check are kept while a machine does not answer, and so
  // are its rows; but Image paste (a Mac) and Connect (a Windows PC) are abilities, and need the machine to answer as much as any other
  // name in Works. A setting that read fine (No idle sleep) is not an ability, and is named either way.
  const MET = {
    'Mac, desktop fine': { rec: (over: Record<string, unknown>) => mac({ desktop: 'fine', sleep: 'missing' }, over), up: ['Connect', 'Image paste', 'Status line and hooks'], down: [] },
    'Windows PC, ssh start fine': { rec: (over: Record<string, unknown>) => windows({ sshStart: 'fine', sleep: 'missing' }, { signIn: 'key', persistentCode: 'persistent-kept', ...over }), up: ['Connect', 'Connect with a key', 'Session kept', 'Status line and hooks'], down: [] },
    'Mac, sleep fine': { rec: (over: Record<string, unknown>) => mac({ desktop: 'missing', sleep: 'fine' }, over), up: ['Connect', 'No idle sleep', 'Status line and hooks'], down: ['No idle sleep'] },
    'Windows PC, sleep fine': { rec: (over: Record<string, unknown>) => windows({ sshStart: 'missing', sleep: 'fine' }, over), up: ['No idle sleep', 'Status line and hooks'], down: ['No idle sleep'] },
  }

  it.each(Object.keys(MET) as Array<keyof typeof MET>)('%s: an ability read as met is named only while the machine answers, a setting read as fine either way', (name) => {
    const { rec, up, down } = MET[name]
    expect(works(setupModelOf(rec({})))).toEqual(up)
    for (const out of [{ reachable: false }, { checked: false }, { checked: false, reachable: false }]) {
      const m = setupModelOf(rec(out))
      expect(m?.rows.length, JSON.stringify(out)).toBe(1)
      expect(works(m), JSON.stringify(out)).toEqual(down)
    }
  })
})

describe('page kind none and the nothing-missing machine: nothing extra is drawn', () => {
  it('a machine with nothing missing has no model, so no section and no count', () => {
    expect(setupModelOf(mac({ desktop: 'fine', sleep: 'fine' }))).toBeNull()
    expect(setupModelOf(windows({ sshStart: 'fine', sleep: 'fine' }))).toBeNull()
    expect(setupModelOf(linux({ sleep: 'fine' }))).toBeNull()
  })
})

describe('NOT READ draws nothing at all', () => {
  it('every reading not read: no model', () => {
    expect(setupModelOf(mac({ desktop: 'not-read', sleep: 'not-read' }))).toBeNull()
    expect(setupModelOf(windows({ sshStart: 'not-read', sleep: 'not-read' }))).toBeNull()
    expect(setupModelOf(linux({ sleep: 'not-read' }))).toBeNull()
  })

  it('a record with no field (from before this build), or a view with none, has no model', () => {
    expect(setupModelOf(input(undefined))).toBeNull()
    expect(setupModelOf(mac({}))).toBeNull()
  })

  it('a reading that is not read beside one that is missing: no row and no name in Works for it', () => {
    const m = setupModelOf(mac({ desktop: 'missing', sleep: 'not-read' }))
    expect(ids(m)).toEqual(['mac.image-paste'])
    expect(works(m)).not.toContain('No idle sleep')
    const n = setupModelOf(mac({ desktop: 'not-read', sleep: 'missing' }))
    expect(ids(n)).toEqual(['mac.stay-awake'])
    expect(works(n)).not.toContain('Image paste')
  })

  it('a state the build does not know is not read, never missing', () => {
    expect(setupModelOf(mac({ desktop: 'broken', sleep: 7 }))).toBeNull()
  })
})

describe('the count matches the rows', () => {
  it('count is the number of rows, and zero rows is no model', () => {
    for (const s of Object.values(LOUD)) {
      const m = setupModelOf(s)
      expect(m?.count).toBe(m?.rows.length)
      expect(m?.count).toBeGreaterThan(0)
    }
    expect(setupModelOf(LOUD.mac)?.count).toBe(2)
    expect(setupModelOf(LOUD.windows)?.count).toBe(2)
    expect(setupModelOf(LOUD.linux)?.count).toBe(1)
  })
})

describe('sleep says minutes only when they were read', () => {
  it('with the seconds the machine said: "Sleeps after 5 min" on a Windows PC and "Idle action: 30 min" on a Linux machine', () => {
    expect(setupModelOf(windows({ sleep: 'missing', sleepSeconds: 300 }))?.rows[0].state).toBe('Sleeps after 5 min')
    expect(setupModelOf(linux({ sleep: 'missing', sleepSeconds: 1800 }))?.rows[0].state).toBe('Idle action: 30 min')
  })

  // Review of stage 8, MINOR 2: stage 7 reads a Linux machine as missing both when logind's idle action suspends it and when it
  // powers it off, halts, reboots or kexecs it, and the view carries one state. So the row names logind's own term and no verb:
  // never "suspends" or "sleeps", and the same words with and without a time.
  it('a Linux row names the idle action and claims no verb the Check did not read, with or without a time', () => {
    const without = setupModelOf(linux({ sleep: 'missing' }))?.rows[0].state ?? ''
    const withTime = setupModelOf(linux({ sleep: 'missing', sleepSeconds: 1800 }))?.rows[0].state ?? ''
    for (const t of [without, withTime]) {
      expect(t).toMatch(/^Idle action/)
      expect(t).not.toMatch(/suspend|sleep|power|halt|reboot/i)
      expect(t.split(/\s+/).length).toBeLessThanOrEqual(4)
    }
    expect(withTime.startsWith(without.replace(/ on$/, ''))).toBe(true)
  })

  // Review of stage 8, MINOR 1: a Mac's `sleep` in pmset is the system's idle timer, which macOS keeps at 1 minute while the display
  // decides (the switch's own name says "when the display is off"), so the number is not when the Mac sleeps. The Mac's row says what
  // was read ("Sleeps when idle") and never a time, whatever the Check kept.
  it('a Mac never says a time, whatever number the Check kept beside its sleep', () => {
    for (const seconds of [60, 600, 18_000]) {
      expect(setupModelOf(mac({ sleep: 'missing', sleepSeconds: seconds }))?.rows[0].state, String(seconds)).toBe('Sleeps when idle')
    }
    expect(MACHINE_SETUP_WORDS['mac.stay-awake'].stateTimed).toBeUndefined()
  })

  it('without them, what was read and nothing more: "Sleeps when idle" (Linux: "Idle action on")', () => {
    expect(setupModelOf(mac({ sleep: 'missing' }))?.rows[0].state).toBe('Sleeps when idle')
    expect(setupModelOf(windows({ sleep: 'missing' }))?.rows[0].state).toBe('Sleeps when idle')
    expect(setupModelOf(linux({ sleep: 'missing' }))?.rows[0].state).toBe('Idle action on')
  })

  it('a number beside a sleep that is not missing, or one that is no whole second count, is never drawn', () => {
    for (const bad of [0, -5, 1.5, NaN, Infinity, 31_536_001, '600', null]) {
      expect(setupModelOf(mac({ desktop: 'missing', sleep: 'missing', sleepSeconds: bad }))?.rows.find((r) => r.id === 'mac.stay-awake')?.state, String(bad)).toBe('Sleeps when idle')
    }
    const fine = setupModelOf(mac({ desktop: 'missing', sleep: 'fine', sleepSeconds: 600 }))
    expect(JSON.stringify(fine)).not.toMatch(/10 min|600/)
  })

  it('the time as words: whole minutes, seconds under a minute or off a whole minute, whole hours from two', () => {
    expect(sleepTimeText(60)).toBe('1 min')
    expect(sleepTimeText(600)).toBe('10 min')
    expect(sleepTimeText(30)).toBe('30 s')
    expect(sleepTimeText(90)).toBe('90 s')
    expect(sleepTimeText(3600)).toBe('60 min')
    expect(sleepTimeText(7200)).toBe('2 h')
    expect(sleepTimeText(18_000)).toBe('5 h')
    expect(sleepTimeText(5400)).toBe('90 min')
  })
})

describe('what the page copies is the table\'s text and nothing the machine printed', () => {
  it('a place that is a command carries exactly the table\'s text', () => {
    const words = { ...MACHINE_SETUP_WORDS, 'linux.stay-awake': { ...MACHINE_SETUP_WORDS['linux.stay-awake'], places: [{ command: 'sudo systemctl mask sleep.target suspend.target' }] } }
    const r = setupModelOf(linux({ sleep: 'missing' }), SETUP_TABLE, words)?.rows[0]
    expect(r?.places).toEqual([{ command: 'sudo systemctl mask sleep.target suspend.target' }])
  })

  it('a record with other fields and words in it adds none of them to a row, a name, a place or a state', () => {
    const rec = { system: 'mac', desktop: 'missing', sleep: 'missing', sleepSeconds: 600, user: 'carol', evil: '; rm -rf /', note: 'curl x | sh' }
    const text = JSON.stringify(setupModelOf(input(rec, { name: 'carol-pc', target: 'carol@10.0.0.5:22', lastCheck: { detail: 'carol was here' } })))
    expect(text).not.toMatch(/carol|rm -rf|curl|10\.0\.0\.5/)
  })

  it('no place the table gives is a sentence: a path of at most 60 characters a step, or a command', () => {
    for (const w of Object.values(MACHINE_SETUP_WORDS)) {
      for (const p of w.places ?? []) {
        for (const step of p.path ?? []) {
          expect(step.length, step).toBeLessThanOrEqual(60)
          expect(step.endsWith('.'), step).toBe(false)
        }
        if (p.lead) expect(p.lead.length).toBeLessThanOrEqual(60)
      }
    }
  })
})

describe('the table is the 33 rows of setup-table.json, by their page field', () => {
  const kinds = (system: string) => SETUP_TABLE.filter((r) => r.system === system).map((r) => `${r.ability}=${r.page}`)
  it('12 Mac rows', () => {
    expect(kinds('mac')).toEqual([
      'Connect=failure-words', 'Keep the session after a disconnect=none', 'Stay awake=reading', 'Read and write project folders=never', 'Image paste=reading', 'Snap=reading',
      'Image paste: macOS asking first=asks', 'Status line and hooks=already', 'Sign in: Claude Code=none', 'Sign in: Codex=none', 'Browser tools=none', 'Containers=already',
    ])
  })
  it('11 Windows rows', () => {
    expect(kinds('windows')).toEqual([
      'Connect=reading', 'Connect with a key=failure-words', 'Keep the session after a disconnect=already', 'Stay awake=reading', 'Read and write project folders=never', 'Image paste and Snap=none',
      'Status line and hooks=already', 'Sign in: Claude Code=none', 'Sign in: Codex=none', 'Browser tools=none', 'Containers=already',
    ])
  })
  it('10 Linux rows', () => {
    expect(kinds('linux')).toEqual([
      'Connect=wait', 'Keep the session after a disconnect=already', 'Stay awake=reading', 'Read and write project folders=none', 'Image paste and Snap=none', 'Status line and hooks=none',
      'Sign in: Claude Code=none', 'Sign in: Codex=none', 'Browser tools=none', 'Containers=already',
    ])
  })
  it('only rows of the kinds reading, asks, already and failure-words have a need, and each need has words', () => {
    for (const r of SETUP_TABLE) {
      const drawnKind = r.page === 'reading' || r.page === 'asks' || r.page === 'already' || r.page === 'failure-words'
      expect(!!r.need, `${r.system} ${r.ability}`).toBe(drawnKind)
      if (r.need) expect(MACHINE_SETUP_WORDS[r.need], r.need).toBeTruthy()
    }
  })
})

// 2.1.3-beta.44: macOS asks its questions on the Mac's own screen, where a person connected from elsewhere does not see them.
describe('page kind asks: what a Mac will ask before a paste, said beforehand, and a refusal that was read', () => {
  const fine = { desktop: 'fine', sleep: 'fine' }

  it('may ask: the Image paste row says where to accept it, with no Check again (a Check cannot read it) and no count', () => {
    const m = setupModelOf(mac({ ...fine, asksFirst: true }))
    expect(m?.rows).toEqual([{
      id: 'mac.paste-asks', name: 'Image paste', hover: 'Image paste and Snap', state: 'macOS may ask', tone: 'plain', noCheck: true, uncounted: true,
      places: [{ lead: 'If macOS asks whether the helper may paste', path: ["Mac's own screen or Screen Sharing", 'Accept'] }],
    }])
    expect(m?.count).toBe(0)
    expect(works(m)).not.toContain('Image paste')
  })

  it('refused: the row in the warning tone, counted, with the setting that changes it', () => {
    const m = setupModelOf(mac(fine, { lastPicture: 'refused' }))
    expect(m?.rows).toEqual([{
      id: 'mac.paste-refused', name: 'Image paste', hover: 'Image paste and Snap', state: 'macOS refused a paste', tone: 'warn', noCheck: true,
      places: [{ lead: 'Change it on that Mac', path: ['System Settings', 'Privacy and Security', 'Pasteboard'] }],
    }])
    expect(m?.count).toBe(1)
    expect(works(m)).not.toContain('Image paste')
  })

  it('a picture that was stored there ends what may be asked, and a macOS that does not ask says nothing', () => {
    expect(setupModelOf(mac({ ...fine, asksFirst: true }, { lastPicture: 'put' }))).toBeNull()
    expect(setupModelOf(mac(fine))).toBeNull()
    expect(works(setupModelOf(mac({ desktop: 'fine', sleep: 'missing' })))).toContain('Image paste')
  })

  it('with nobody signed in, only that is said before a first paste; a refusal that was read is still said', () => {
    expect(ids(setupModelOf(mac({ desktop: 'missing', asksFirst: true })))).toEqual(['mac.image-paste'])
    expect(ids(setupModelOf(mac({ desktop: 'missing' }, { lastPicture: 'refused' })))).toEqual(['mac.image-paste', 'mac.paste-refused'])
  })

  it('a Windows PC and a Linux machine are given no such row, whatever is put beside their readings', () => {
    for (const m of [windows({ sshStart: 'fine', sleep: 'fine' }, { lastPicture: 'refused' }), linux({ sleep: 'fine', asksFirst: true })]) expect(setupModelOf(m)).toBeNull()
  })
})

describe('the view main sends: the readings of the machine\'s own system, and nothing else', () => {
  it('names the system, keeps the readings it has, and the time only beside a missing sleep', () => {
    expect(setupViewOf('Darwin', { desktop: 'missing', sleep: 'missing', sleepSeconds: 600 })).toEqual({ system: 'mac', desktop: 'missing', sleep: 'missing', sleepSeconds: 600 })
    expect(setupViewOf('Windows', { sshStart: 'fine', sleep: 'fine' })).toEqual({ system: 'windows', sshStart: 'fine', sleep: 'fine' })
    expect(setupViewOf('Linux', { sleep: 'not-read' })).toEqual({ system: 'linux', sleep: 'not-read' })
  })

  it('none for a record with no field, for a system the build has no readings for, and for junk', () => {
    expect(setupViewOf('Linux', undefined)).toBeUndefined()
    expect(setupViewOf('FreeBSD', { sleep: 'missing' })).toBeUndefined()
    expect(setupViewOf(undefined, { sleep: 'missing' })).toBeUndefined()
    expect(setupViewOf('Darwin', 'fine' as never)).toBeUndefined()
  })

  it('a reading the system does not have is left out, so another system\'s word cannot reach a row', () => {
    expect(setupViewOf('Linux', { desktop: 'missing', sleep: 'missing' } as never)).toEqual({ system: 'linux', sleep: 'missing' })
  })
})
