/**
 * [host] Where a walk of the Feature Guide goes, and how a part it names is found: a button's page, tab or window, a
 * part by file and test id (found on the map by those two, scripts/guide-walks/lib/map.cjs, so the recorder writes its
 * name), a section of a panel and a part of the drawing tool. The rules a walk itself has to keep are
 * tests/unit/architecture/guide-walks.test.ts's.
 */
import { describe, it, expect } from 'vitest'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { GUIDE_NAMES, GUIDE_TOPICS, GUIDE_WALKS, guideRowName, type GuideName, type GuideOpens, type Walk } from '../../../src/shared/guide'
import { CONTENT, MAP, drawn, faults, mapIdOf, opensFaults, parts } from '../../helpers/guide-walk-rules'

describe('where a walk goes and what it names', () => {
  it('a button goes to a page, a tab of Settings or a window the app has', () => {
    expect(GUIDE_NAMES.flatMap((key) => opensFaults(GUIDE_WALKS[key].button.opens).map((f) => `${key}: ${f}`))).toEqual([])
  })

  it('the check finds a button that goes to a name that is not there', () => {
    for (const opens of [{ page: 'nowhere' }, { settings: 'nowhere' }, { popover: 'nowhere' }]) {
      expect(opensFaults(opens as unknown as GuideOpens), JSON.stringify(opens)).not.toEqual([])
    }
  })

  it('the check finds a part that is not there', () => {
    expect(faults({ file: 'src/renderer/components/TitleBar.tsx', testid: 'nothing-like-this' })).not.toEqual([])
    expect(faults({ map: 'no.such.part' })).not.toEqual([])
    expect(faults({ file: 'src/renderer/components/no-such-file.tsx', testid: 'x' })).not.toEqual([])
    expect(faults({ testid: 'x' })).not.toEqual([])
    expect(faults({ file: 'src/renderer/components/TitleBar.tsx', through: 'x' })).not.toEqual([])
    expect(drawn('testid={`${prefix}-menu-item`}', 'model-menu-item')).toBe(true)
    expect(drawn('key={`${a}-${b}`}', 'model-menu-item')).toBe(false)
  })

  it('the check reads every part of a ring round several', () => {
    const walk = { button: { opens: { page: 'logs' } }, steps: [{ acts: [], shows: [{ terminal: 'x', with: [{ map: 'no.such.part' }] }] }] } as unknown as Walk
    expect(parts(walk).flatMap(([, t]) => faults(t))).toEqual(['no.such.part is not on the feature map'])
  })
})

describe('a part named by its file and test id', () => {
  it('is found on the feature map, so its name is written', () => {
    const [id, element] = [...MAP].find(([, e]) => e.anchor.testid && !e.anchor.testid.endsWith('*'))!
    expect(mapIdOf(MAP, { file: element.files[0], testid: element.anchor.testid })).toBeTruthy()
    expect(MAP.get(mapIdOf(MAP, { file: element.files[0], testid: element.anchor.testid })!)!.anchor.testid).toBe(element.anchor.testid)
    expect(id).toBeTruthy()
  })

  it('is found by a map anchor that stands for a family of test ids', () => {
    const family = [...MAP.values()].find((e) => e.anchor.testid?.endsWith('*'))
    if (!family) return
    const testid = `${family.anchor.testid!.slice(0, -1)}one`
    expect(mapIdOf(MAP, { file: family.files[0], testid })).toBeTruthy()
  })

  it('is found when it is a session’s card, which a walk names by its session alone', () => {
    const file = 'src/renderer/components/sidebar/SessionRow.tsx'
    expect(mapIdOf(MAP, { file, session: 'any label' })).toBe('sidebar.cards.card')
    // A part of the card, or anything with a name of its own, is that part and not the card.
    expect(mapIdOf(MAP, { file, session: 'any label', testid: 'no-such-part' })).toBeNull()
    expect(mapIdOf(MAP, { file, session: 'any label', label: 'x' })).toBeNull()
    expect(mapIdOf(MAP, { file })).toBeNull()
  })

  it('is not found in another feature’s file, nor where nothing has that id', () => {
    const element = [...MAP.values()].find((e) => e.anchor.testid && !e.anchor.testid.endsWith('*'))!
    expect(mapIdOf(MAP, { file: 'src/renderer/nowhere.tsx', testid: element.anchor.testid })).toBeNull()
    expect(mapIdOf(MAP, { file: element.files[0], testid: 'no-such-test-id' })).toBeNull()
    expect(mapIdOf(MAP, { file: element.files[0] })).toBeNull()
  })
})

describe('a section of a panel as a part', () => {
  const file = 'src/renderer/components/github/sections/CISection.tsx'
  it('is one its file draws', () => {
    expect(faults({ file, section: 'ci' })).toEqual([])
    expect(faults({ file, section: 'nope' })).toEqual([`${file} draws no section nope`])
  })
})

describe('a part of the drawing tool', () => {
  const file = 'src/renderer/components/ExcalidrawModal.tsx'
  it('is a part where the file holds the drawing tool', () => {
    expect([faults({ file, sketch: 'canvas' }), faults({ file, sketch: 'rectangle' })]).toEqual([[], []])
    expect(faults({ file: 'src/renderer/components/CommandBar.tsx', sketch: 'canvas' })).toEqual(['src/renderer/components/CommandBar.tsx draws no sketch canvas'])
  })
})

describe('the last step of Your first config', () => {
  // The words name the new tab, its card and the strip under the terminal, so the picture it rests on holds them all, at
  // a small size of the page's stage as much as at a large one.
  it('rests with everything it rings in one view, which is taken however small the stage is', () => {
    const walk = GUIDE_WALKS['first-config']
    const last = walk.steps[walk.steps.length - 1]
    expect(last.says).toMatch(/tab and card\. The strip/)
    const shows = last.shows ?? []
    expect(shows.length).toBeGreaterThan(2)
    expect(shows.filter((t) => t.view), 'a ring with a view of its own moves the picture off the others').toEqual([])
    const wide = walk.views![last.view[last.view.length - 1]]
    expect(wide.min, 'the last view named is the one taken where the whole window is too small').toBe(0)
    const ringed = shows.flatMap((t) => [t, ...(t.with ?? [])]).map(({ view: _view, with: _with, ...part }) => part)
    for (const part of ringed) expect(wide.parts).toContainEqual(part)
  })
})

describe('the first step of Session marks', () => {
  // "Every session has a card": the picture rings the whole list, so no card reads as having none.
  it('rings every card of the sample sessions, as one list', () => {
    const shows = GUIDE_WALKS['session-marks'].steps[0].shows ?? []
    expect(shows).toHaveLength(1)
    const ringed = shows.flatMap((t) => [t, ...(t.with ?? [])]).map((t) => t.session)
    expect([...ringed].sort()).toEqual(CONTENT.SESSIONS.map((c) => c.label).sort())
  })
})

// The last three walks name each part by its place on the feature map, where it has one: a part that moves or is
// renamed is then found in one place. The button's own target stays as the app opens it, by its file and mark.
describe('the walks of Ask Conductor, of coming back and of Snap', () => {
  it.each(['ask', 'coming-back', 'snap'] as const)('%s names by its map id every part that has one', (key) => {
    const walk = GUIDE_WALKS[key]
    const named = parts(walk).filter(([at]) => at !== 'button')
    expect(named.filter(([, t]) => t.map === undefined && !!mapIdOf(MAP, t)).map(([at, t]) => `${at}: ${mapIdOf(MAP, t)}`)).toEqual([])
  })
})

// What a sentence says is pressed has to be there for the one who reads it: a press that comes only under a condition
// says the condition, or a person looks for a window or a choice the app never shows them.
describe('a press that comes only under a condition', () => {
  const says = (key: GuideName, title: string) => GUIDE_WALKS[key].steps.find((s) => s.title === title)?.says ?? ''

  // The window that asks for an account comes only where two or more could be meant (utils/sessionLaunch.ts).
  it('every sentence that names Launch says that it comes when the app asks for an account', () => {
    const named = GUIDE_NAMES.flatMap((key) => GUIDE_WALKS[key].steps.filter((s) => /\bLaunch\b/.test(s.says)).map((s) => ({ key, says: s.says })))
    expect(named.length).toBeGreaterThanOrEqual(5)
    expect(named.filter((s) => !s.says.includes('If it asks for an account, press Launch.'))).toEqual([])
  })

  it.each<[GuideName, string, RegExp]>([
    // Open and Reveal, and Delete, are on this computer's files alone (components/memory/memory-tree.ts).
    ['memory', 'One memory', /on this computer/],
    // A tab that is on no conversation is not asked, nor is one whose assistant always keeps it.
    ['switch-account', 'Choose one', /With a Claude Code conversation open/],
    // The list beside New run is drawn for two accounts or more.
    ['insights', 'Choose an account', /With two or more accounts/],
    // The choice of an assistant is there where an account of either can be added, and a Mac adds no second Claude one
    // (components/accounts/AccountsPage.tsx, canAdd).
    ['accounts', 'Add an account', /an assistant where it offers both, .* On a Mac you add Codex accounts only, with Codex on\.$/],
    // A month with no credits used has a line that says so, and nothing to press.
    ['credits', 'What each model used', /With credits used this month/],
    // Submit takes no press until Approve or Reject is chosen.
    ['canvas', 'Send the review', /With Approve or Reject chosen/],
    // The same key is Option+V on a Mac.
    ['excalidraw', 'Paste it into the session', /Option\+V on a Mac/],
    // The account under the terminal is pressed only with a second account of the session's own assistant, and on a
    // Mac never for a Claude Code session on that computer (utils/sessionLaunch.ts, canSwitchAccountForSession).
    ['switch-account', 'Open it from the session', /^With two or more accounts of the session's assistant, .* On a Mac, a local Claude Code session keeps its account\.$/],
    ['switch-account', 'A Codex session too', /With two or more Codex accounts/],
  ])('%s, "%s", names its condition', (key, title, condition) => {
    expect(says(key, title)).toMatch(condition)
  })

  // A session's card shows the machine's name; the mark of its system is on the Machines page.
  it('the card of a session on a machine is said to name it', () => {
    expect(says('remote-sessions', 'The machine on its card')).toBe('Its card names the machine, so you see where it runs while it works.')
  })
})

// The guide's words are read one feature after another, so their marks are the same in each.
describe('the words of the walks', () => {
  const words = (key: GuideName) => [GUIDE_WALKS[key].line, ...GUIDE_WALKS[key].steps.flatMap((s) => [s.title, s.says])]

  it('write an apostrophe and a quotation mark straight', () => {
    expect(GUIDE_NAMES.flatMap((key) => words(key).filter((w) => /[\u2018\u2019\u201C\u201D]/.test(w)).map((w) => `${key}: ${w}`))).toEqual([])
  })

  // With one account there is nothing to choose, and a Mac holds one Claude Code account.
  it('say in the lines of Accounts and of Saved configs what one account or a Mac can do too', () => {
    expect(GUIDE_WALKS.accounts.line).toBe("Sign in to your accounts and see each one's limits.")
    expect(GUIDE_WALKS['saved-configs'].line).toBe('A saved config starts a session just as you set it up.')
  })

  // Its four steps are the update channel, the transcripts, the usage figures and the app's log: none says where the
  // configs are kept.
  it('promise under What is kept, what is sent only what its steps show', () => {
    expect(GUIDE_WALKS['kept-and-sent'].line).toBe('What the app keeps on this computer, and which updates it looks for.')
  })
})

// The list at the left goes by eight topics. The topics and the short names of the rows stand in types.ts, not in the
// walk files: a recorded pack holds its walk file's hash, so a change there would refuse every pack.
describe('the topics of the list', () => {
  const listed = GUIDE_TOPICS.flatMap((t) => [...t.guides]) as GuideName[]

  it('are eight, in the order shown, each with its guides in order', () => {
    expect(GUIDE_TOPICS.map((t) => `${t.id} | ${t.name} | ${t.guides.join(' ')}`)).toEqual([
      'first-steps | First steps | first-config saved-configs session-marks ask tips',
      'in-a-session | In a session | status-line command-buttons restart snap web-page excalidraw',
      'reviewing-work | Reviewing work | canvas code-review github',
      'accounts-and-usage | Accounts and usage | accounts switch-account assistants credits tokenomics',
      'other-machines | Other machines | machines remote-sessions',
      'looking-back | Looking back | transcripts memory insights coming-back',
      'agents-and-automation | Agents and automation | dynamic-workflows orchestration agent-tools sentinel',
      'the-app-itself | The app itself | settings services kept-and-sent',
    ])
  })

  it('hold every guide the app has a walk for exactly once, and GUIDE_NAMES goes in their order', () => {
    const walks = readdirSync(join(__dirname, '..', '..', '..', 'src', 'shared', 'guide', 'walks')).map((f) => f.replace(/\.json$/, ''))
    expect(listed.filter((n, i) => listed.indexOf(n) !== i), 'a guide in two topics').toEqual([])
    expect([...listed].sort(), 'a guide in no topic, or a topic naming one that is not there').toEqual([...walks].sort())
    expect([...GUIDE_NAMES]).toEqual(listed)
    expect(Object.keys(GUIDE_WALKS).sort()).toEqual([...walks].sort())
  })

  it('give ten rows a name shorter than the walk file\'s', () => {
    expect(listed.map((n) => [n, guideRowName(n)] as const).filter(([n, row]) => row !== GUIDE_WALKS[n].name)
      .map(([n, row]) => `${n}: ${row.replace(/\u00a0/g, ' ')}`)).toEqual([
      'saved-configs: Saved configs',
      'status-line: Status line',
      'restart: Restart and resume',
      'web-page: Web page',
      'switch-account: Switch account',
      'credits: AI credits',
      'kept-and-sent: What is kept and sent',
      'coming-back: Sessions after an update',
      'orchestration: Orchestration',
      'agent-tools: Agent tools',
    ].sort((a, b) => listed.indexOf(a.split(':')[0] as GuideName) - listed.indexOf(b.split(':')[0] as GuideName)))
  })

  it('keep a two-word name whose words could part on one line', () => {
    for (const name of ['web-page', 'credits', 'agent-tools'] as const) expect(guideRowName(name), name).toContain('\u00a0')
  })
})
