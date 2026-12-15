// 2.1.3-beta.31 release copy (plan v4 section 6, lane L11: the user-facing
// surface sweep). The changelog guard checks only that CHANGELOG.md is in
// sync, so this pins what the beta's entry and the surfaces beside it must
// say, and must not say:
//   - the entry is the top one: the Accounts dashboard, saved views and
//     throwaway accounts (planning #534); Announce and the neutral command row
//     (#538, #539); canvas decisions never dropped (#536); Switch Account's
//     question (#533); reordering the sidebar (#542); drive paths on a
//     Windows machine (#543); channels in extra arguments (#544 part 1);
//   - its warnings say which tabs get a canvas decision at the end of the
//     turn, that image paste is changed and not fixed, and carry beta.30's
//     standing warnings forward;
//   - package.json is bumped at the cut (lane L12), so until then the version
//     may still be the one before.
// Lane L11b (#544 part 2, plan step L16.5, and the lanes merged after L11):
//   - the extra CLI arguments lines: the seven options taken with a check,
//     every refusal its own reason, the channel mark, the note for saved
//     arguments left out at start, nothing typed into Claude Code's
//     development channels warning; each pinned against the rule itself;
//   - the --agent border fix (L16g), the paste hint fix (L7f) and the
//     Accounts page without its explanatory text (L2f).
// beta30-release-copy.test.ts keeps what beta.30's own entry said.
import { describe, it, expect } from 'vitest'
import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { trainingSteps } from '../../../src/renderer/training-steps'
import { CLAUDE_ALLOWED, CLAUDE_ARG_TABLE, claudeExtraArgsProblem } from '../../../src/shared/extra-args'
import { claudeExtraArgsMarks, extraArgsMark, LEFT_OUT_LEAD } from '../../../src/shared/extra-args-marks'
import { readClaudeScreenWhy } from '../../../src/shared/claude-screen'
import { DEV_CHANNELS_WARNING } from '../shared/claude-screens'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\s+/g, ' ')
const read = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))
const section = (id: string): string => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body)
const knowledge = APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).join('\n')
const tipBody = (id: string): string => flat(TIPS_LIBRARY.find((t) => t.id === id)!.variants.primary.body)
const card = (id: string): string => flat(JSON.stringify(trainingSteps.find((s) => s.id === id)!))
/** A JPEG's size, from its first start-of-frame marker (baseline or progressive). */
const jpegSize = (file: string): { width: number, height: number } => {
  const b = readFileSync(resolve(ROOT, file))
  let i = 2
  while (i + 9 < b.length) {
    const marker = b[i + 1]
    if (marker >= 0xc0 && marker <= 0xc3) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) }
    i += 2 + b.readUInt16BE(i + 2)
  }
  throw new Error(`${file}: no start-of-frame marker`)
}

const entry = changelog.find((e) => e.version === '2.1.3-beta.31')!
const previous = changelog.find((e) => e.version === '2.1.3-beta.30')!
const lines = entry.changes.map((c) => c.description)
const warnings = entry.warnings ?? []
const everything = [entry.highlights ?? '', ...warnings, ...lines].join('\n')
const line = (has: string): string => {
  const found = lines.filter((l) => l.includes(has))
  expect(found, has).toHaveLength(1)
  return found[0]
}

describe('the 2.1.3-beta.31 changelog entry', () => {
  it('is dated, with highlights and warnings, above beta.30', () => {
    // 2.1.3-beta.32 (lane L10): the beta.32 entry is on top now, with this
    // one under it; this pins the order, not the place, and the newest
    // beta's test pins the top entry.
    expect(changelog.indexOf(entry)).toBeGreaterThan(0)
    expect(changelog.filter((e) => e.version === '2.1.3-beta.31')).toHaveLength(1)
    expect(changelog[changelog.indexOf(entry) + 1]).toBe(previous)
    expect(entry.date).toBe('2026-12-07')
    expect(entry.highlights).toContain('The Accounts page is now a dashboard')
    expect(entry.highlights).toContain('Announce sends one message to every open session, canvas decisions are never dropped and say why they wait')
    expect(entry.highlights).toContain('a session\'s folder can be a drive path')
    for (const c of entry.changes) expect(['feature', 'fix', 'improvement']).toContain(c.type)
  })

  it('was the version package.json and its lockfile carried, and the two still agree', () => {
    // 2.1.3-beta.31 when it shipped; beta32-release-copy.test.ts pins the
    // top entry, and the version as beta.31 or beta.32 until its cut.
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as { version: string }
    const lock = JSON.parse(readFileSync(resolve(ROOT, 'package-lock.json'), 'utf8')) as { version: string, packages: Record<string, { version?: string }> }
    expect(changelog.map((e) => e.version)).toContain(pkg.version)
    expect(lock.version).toBe(pkg.version)
    expect(lock.packages[''].version).toBe(pkg.version)
  })

  it('warns which tabs get a canvas decision at the end of the turn, and that none is dropped', () => {
    const w = warnings[0]
    expect(w).toContain('reaches the agent at the end of its turn only in a Claude Code tab the session helper holds.')
    expect(w).toContain('a Claude Code tab on this computer that the session helper does not hold, a tab on the usual SSH path')
    expect(w).toContain('until you restart that session once')
    // Fix round 1: a held tab started with the gateway off reads gateway-off
    // (its hooks never switched to its holder), and restarting it with the
    // gateway on does get the decision at the end of the turn; only for any
    // other tab on this computer does the note's advice change nothing.
    expect(w).toContain('a Claude Code tab the session helper holds on this computer that started while the HTTP Hooks Gateway was off, until you turn it on and restart the tab.')
    // Round 2: the held tab is on this computer, as the sentence says; a held
    // tab on another machine keeps its hooks on its holder either way.
    expect(w).not.toContain('a tab the session helper holds that started while the HTTP Hooks Gateway was off')
    expect(w).toContain('That works for a Claude Code tab the session helper holds; for any other tab on this computer it changes nothing in this version.')
    expect(w).not.toContain('in this version that does not change it')
    expect(w).toContain('No decision is dropped any more')
    expect(warnings[1]).toContain('What held four canvas decisions at Claude Code\'s prompt on 6 December is not known yet.')
  })

  it('warns about the account question, and that image paste is changed, not fixed', () => {
    expect(everything).toContain('Switch Account now asks first whether to carry the conversation or start a new one')
    expect(everything).toContain('Exit Claude Code, picked when the question opens, ends the session.')
    expect(everything).toContain('is changed in this version, not fixed')
    expect(everything).not.toMatch(/image paste[^.]* is fixed|fixed image paste|image paste now works/i)
    expect(line('Image paste into a Claude Code tab the session helper holds')).toContain('This is a change, not a fix')
    // Round 2: the screen read from the session helper is new for a held tab on
    // this computer only; a held tab on another machine has had it since beta.21.
    expect(line('Image paste into a Claude Code tab the session helper holds')).toContain('Image paste into a Claude Code tab the session helper holds on this computer now reads that tab\'s screen')
    expect(warnings.find((x) => x.startsWith('Image paste into'))).toContain('Image paste into a Claude Code tab the session helper holds on this computer is changed in this version, not fixed')
  })

  it('carries beta.30\'s standing warnings forward and ends with the go-back line', () => {
    const was = previous.warnings ?? []
    for (const i of [0, 1, 4, 5, 6, 7, 8, 9, 10, 11, 12]) expect(warnings, was[i].slice(0, 60)).toContain(was[i])
    // Where beta.30's preview was tried is beta.30's own record.
    expect(warnings).not.toContain(was[2])
    // The not-tried list loses the one clause the New Session dialog's drive
    // path and the Add fix now cover; the rest is beta.30's words.
    const notTried = warnings.find((x) => x.startsWith('Not tried by the app'))!
    expect(notTried).not.toContain('adding a Windows machine from a session config saved in the app')
    expect(notTried).toContain('a domain account, written')
    expect(warnings[warnings.length - 1]).toMatch(/^To go back to 2\.1\.3-beta\.30, download its installer/)
  })

  it('has a line for each change the beta makes', () => {
    expect(line('The Accounts page is now a dashboard.')).toContain('Available (Not in use before)')
    expect(line('Saved views on the Accounts page.')).toContain('Expires within')
    expect(line('Throwaway accounts:')).toContain('From 7 days out its line counts the days left, and on the day it says Free plan.')
    expect(line('Announce, the megaphone')).toContain('Send announcement to')
    expect(line('Canvas decisions are never dropped.')).toContain('canvas_inbox')
    expect(line('Switch Account on a Claude Code tab')).toContain('Carry this conversation, or Start a new conversation')
    expect(line('Drag a session card')).toContain('Alt+Up and Alt+Down')
    expect(line('--channels')).toContain('load only channels you trust')
    // Lane L11b: the refusal sentence moved to a line of its own, which says
    // every refusal is the option's own reason (L16's table), and names the
    // app's control only where the app has one.
    expect(line('--channels')).not.toContain('a refused argument says what the option does')
    // Round 2: the pills belong to one kind of session (the second assistant's), and a
    // Claude Code session's Model pill was already on the strip. The pin leaves that
    // assistant's name out on purpose: WP1's gate matches any test file that holds it.
    expect(line('look the same on Claude Code and')).toContain('session\'s Permissions and Model pills moved to its status strip, beside Claude Code\'s Model pill')
    expect(line('look the same on Claude Code and')).toMatch(/and a \S+ session's Permissions and Model pills moved/)
    expect(line('look the same on Claude Code and')).not.toContain('and a session\'s Permissions and Model pills')
    expect(line('can now be a drive path')).toContain('add the machine on the Machines page, then change the folder')
    expect(line('there is no reading yet')).toContain('instead of saying it waits for the status line')
    expect(line('whose SSH shell is cmd.exe')).toContain('although ssh had connected')
    // Lane L14 named the swatches of the details, Add account and the
    // identity editor; the session dialog's swatches and the Settings add
    // dialog's are not changed, so the line names where it holds.
    expect(line('A colour swatch for an account')).toContain('In an account\'s details, in Add account on the Accounts page and in its Group and links editor, each colour now says its own name.')
  })

  it('is plain ASCII, with no em dash', () => {
    expect(everything).not.toMatch(/[^\x20-\x7e\n]/)
  })
})

// Lane L11b: each sentence the entry says of Claude Code's extra CLI
// arguments is checked against the rule (src/shared/extra-args.ts) and the
// marks (src/shared/extra-args-marks.ts) as the base has them, so a line
// cannot claim an option the rule refuses, or a mark the tab does not wear.
describe('the 2.1.3-beta.31 entry on extra CLI arguments (#544 part 2)', () => {
  const TAKEN = ['--mcp-config=<file>', '--plugin-dir=<folder>', '--plugin-dir-no-mcp=<folder>', '--strict-mcp-config', '--agent=<name>', '--teammate-mode=in-process', '--allow-dangerously-skip-permissions']
  /** One value each option is taken with, on a Mac or Linux machine. */
  const SAMPLE: Record<string, string> = {
    '--mcp-config=<file>': '--mcp-config=/home/me/mcp.json',
    '--plugin-dir=<folder>': '--plugin-dir=/home/me/my-plugin',
    '--plugin-dir-no-mcp=<folder>': '--plugin-dir-no-mcp=/home/me/my-plugin',
    '--agent=<name>': '--agent=reviewer',
  }

  it('the highlights say channels and seven more options are taken, and every refusal says its own reason', () => {
    expect(entry.highlights).toContain('A Claude Code config\'s extra CLI arguments now take channels and seven more of Claude Code\'s options, each checked, and every option they refuse says its own reason.')
  })

  it('the channels line names the mark on the tab and its row, as the mark says it', () => {
    const channels = line('--channels')
    expect(channels).toContain('A tab that loads a channel, and its row in the sidebar, wear a small inbound-arrow mark: point at it for the channels it loads, and for the reminder that messages can arrive there that nobody typed and that a channel that relays permission prompts can answer them.')
    const mark = extraArgsMark(claudeExtraArgsMarks('--channels server:agent-orchestration', { host: 'posix' }))
    expect(mark?.kind).toBe('channel')
    expect(mark?.label).toContain('Channels: server:agent-orchestration')
    expect(mark?.label).toContain('Messages can arrive in this session that nobody typed. A channel that relays permission prompts can answer them.')
    expect(channels).toContain('Every other option that starts with --dangerously is still refused.')
    for (const row of CLAUDE_ARG_TABLE) {
      for (const n of row.names.filter((x) => x.startsWith('dangerously'))) expect(claudeExtraArgsProblem(`--${n}`), n).not.toBeNull()
    }
  })

  it('the seven options it names are exactly the ones the rule takes, each with the value it shows', () => {
    const taken = line('also take seven more of Claude Code\'s options')
    for (const option of TAKEN) expect(taken, option).toContain(option)
    expect(TAKEN.map((o) => o.replace(/^--/, '').replace(/=.*$/, '')).sort()).toEqual([...CLAUDE_ALLOWED.keys()].sort())
    for (const option of TAKEN) {
      const v = SAMPLE[option] ?? option
      expect(claudeExtraArgsProblem(v, { host: 'posix' }), v).toBeNull()
    }
    expect(taken).toContain('A file or folder is given as its full path on the machine the session runs on.')
    expect(claudeExtraArgsProblem('--mcp-config=mcp.json', { host: 'posix' })).toContain('is not the full path of an MCP config file')
    // Only what the live check started is said to have been started.
    expect(taken).toContain('These were started with the real Claude Code through the session helper on Linux machines; a start on this computer or on the usual SSH path is checked by the app\'s tests only.')
  })

  it('every refusal says its own reason, and the two options the fold-in holds back stay refused with theirs', () => {
    const refused = line('now says its own reason under the field')
    expect(refused).toContain('such as Starting model, Permission mode or the resume list')
    expect(claudeExtraArgsProblem('--model=x')).toContain('Starting model')
    expect(claudeExtraArgsProblem('--permission-mode=plan')).toContain('Permission mode')
    expect(claudeExtraArgsProblem('--resume')).toContain('the resume list')
    expect(claudeExtraArgsProblem('--print')).toContain('in a Terminal only tab')
    // No two refusing rows share a reason: there is no catch-all left.
    const whys = CLAUDE_ARG_TABLE.filter((r) => r.decision !== 'allow' && r.decision !== 'internal').map((r) => r.why)
    expect(new Set(whys).size).toBe(whys.length)
    expect(refused).toContain('--setting-sources and --restricted stay refused for now: the settings file the app gives every session carries your user settings and the hooks of your user, project and local settings files, so neither would keep out what it names.')
    for (const v of ['--setting-sources=project', '--restricted']) {
      expect(claudeExtraArgsProblem(v), v).toContain('the settings file the app gives every session carries your user settings and the hooks of all three')
    }
    expect(everything).not.toMatch(/take[^.]*--(?:setting-sources|restricted)\b/)
  })

  it('saved arguments left out at a start: the note above the terminal and the slashed circle, in the rule\'s words', () => {
    const left = line('are still left out when the session starts')
    expect(left).toContain('a note above the terminal at that start gives the reason, and the tab and its row in the sidebar wear a slashed circle that says why. Before, only the app log said so.')
    const marks = claudeExtraArgsMarks('--model=x', { host: 'posix' })
    expect(marks.leftOut).toBe(`${LEFT_OUT_LEAD} ${claudeExtraArgsProblem('--model=x')}`)
    expect(extraArgsMark(marks)?.kind).toBe('left-out')
  })

  it('ADR-034 records D18 and the way the hook fold-in went', () => {
    const adr = read('architecture/decisions/2026-12-08-adr-034-extra-cli-arguments-are-taken-with-a-check-and-a-mark-or-refused-with-their-own-reason.md')
    expect(adr).toContain('**D18: an extra CLI argument is either made safe and taken (its value checked, and the tab shows it), or it stays refused with its own true reason.**')
    expect(adr).toContain('**The hook fold-in, and why `--setting-sources` and `--restricted` stay refused.**')
    expect(adr).toContain('so the fold-in cannot follow the launch yet. Both options are refused, each with its own reason and a pointer to a Terminal only tab.')
    for (const n of CLAUDE_ALLOWED.keys()) expect(adr, n).toContain(`\`--${n}`)
    expect(adr).not.toMatch(/[^\x20-\x7e]/)
  })

  it('nothing the app types reaches Claude Code\'s development channels warning, which reads as a question of its own', () => {
    const typing = line('only while its prompt box is on the screen')
    expect(typing).toContain('Before, a prompt button typed without a look at the screen')
    expect(typing).toContain('the warning it shows before it loads a development channel, nothing is typed')
    expect(typing).toContain('The app never types into that warning, a canvas decision included: answer it yourself in the tab.')
    expect(readClaudeScreenWhy(DEV_CHANNELS_WARNING).screen).toBe('blocked')
  })

  it('the lanes merged after L11: the --agent border, the paste hint, the Accounts page', () => {
    // Lane L16g's builder wrote this sentence; it is kept as written.
    expect(line('On a tab started with --agent')).toBe('On a tab started with --agent, a right-click on the prompt box\'s border pastes again, and the Watchdog reads the prompt box there as it does on any other tab.')
    expect(entry.changes.find((c) => c.description.startsWith('On a tab started with --agent'))!.type).toBe('fix')
    const paste = line('no longer says the session did not show it when you had already sent it')
    expect(paste).toContain('the hint says the picture may already be at the prompt or sent, to check the prompt or the conversation for [Image #N], and to press Alt+V only if it is not there')
    expect(paste).toContain('while the HTTP Hooks Gateway is on, the hint goes away as soon as you send the prompt.')
    // Not unqualified: with the gateway off, a picture sent within one 150 ms
    // poll still gets the old words (the Feature Guide says so too).
    expect(paste).toContain('except that with the HTTP Hooks Gateway off, a picture sent within a fraction of a second of pasting it can still get that line.')
    expect(warnings.find((x) => x.startsWith('Image paste into'))).toContain('check the prompt for [Image #1], or the conversation if you sent it, and, if it is not there, press Alt+V in the session.')
    const accounts = line('The Accounts page no longer carries explanatory text')
    expect(accounts).toContain('shows one line in that account\'s details, under Running, with What to do.')
    expect(accounts).toContain('What was left out of each launch is written to the app log.')
    // Lane L5r fixed a slowdown lanes of this beta brought in, before any
    // release had it, so the entry says nothing of it.
    expect(everything).not.toMatch(/background tabs no longer slow|while Switch account waits for a sign-in prompt/i)
  })
})

describe('the Feature Guide says what beta.31 changed', () => {
  it('the Accounts page is a dashboard, with no open line, sort or most-room line left', () => {
    const a = section('accounts')
    // 2.1.3-beta.32 (lane L10): the Accounts page shows one card per account (planning #534)
    expect(a).toContain('The Accounts page (Accounts on the left rail, after Machines) shows every Claude Code and ')
    expect(a).toContain(' account as a card, two to a row, or one to a row when the list is narrow')
    expect(a).toContain('Right-click a card, or press the menu key or Shift+F10 on it, for its menu: Open details, Rename, Make active or Make inactive, and Mark as throwaway or Unmark throwaway.')
    expect(a).toContain('A throwaway account is one that drops to the free plan on a day you set')
    expect(a).toContain('Press a view that is showing again to change it')
    for (const gone of ['Click a line to open it', 'Sort the lines', 'Not in use (', 'The line above them names the free account', 'Each line\'s menu', 'with Edit, which opens its editor']) {
      expect(knowledge, gone).not.toContain(gone)
    }
    expect(knowledge).not.toMatch(/open line|line's menu/)
  })

  it('canvas decisions: never dropped, where each tab gets one, and where the gateway note\'s advice works', () => {
    expect(section('canvas-review-model')).toContain('A decision is never dropped.')
    const k = section('known-issues')
    // Fix round 1: the local holder route works on every system (the hook
    // launcher is sh off Windows, and the setting has no platform gate), and
    // the gateway note's advice works for a held tab.
    expect(k).toContain('Only a Claude Code tab the session helper holds, on this computer or on another machine, gets that line at the end of the agent\'s turn.')
    expect(k).not.toContain('(on Windows) or on another machine')
    expect(k).toContain('a Claude Code tab the session helper holds on this computer that started while the HTTP Hooks Gateway switch was off, until you turn the switch on and restart it,')
    expect(k).not.toContain('a tab the session helper holds that started while the HTTP Hooks Gateway switch was off')
    expect(k).toContain('That works for a Claude Code tab the session helper holds; for any other tab on this computer it changes nothing in this release, and the decision still goes in at the idle prompt.')
    expect(k).not.toContain('in this release that does not change it')
    // 2.1.3-beta.38 (the remote cutover, ADR-046): no setting to turn on.
    expect(k).toContain('run it through the session helper: add the machine on the Machines page (from 2.1.3-beta.38 every SSH tab whose machine is added goes through it, but the shapes listed under Remote sessions on the usual SSH path).')
    expect(k).not.toContain('turn on Remote sessions through the session helper')
    expect(k).toContain('Claude Code keeps each conversation with the account that started it, and stops a conversation resumed on another account at its own question')
    const adr = read('architecture/decisions/2026-12-07-adr-033-canvas-decisions-have-one-owner-and-the-helper-pumps-hook-events.md')
    expect(adr).toContain('That advice works for a tab the session helper holds')
    expect(adr).not.toContain('which changes nothing yet')
  })

  it('image paste in a held tab: its known issue is retired, and the Windows entry never carried it', () => {
    // Fix round 1 gave the held-tab paste an entry of its own that every
    // system reads, not a sentence in the Windows entry. 2.1.3-beta.38
    // (SMF38) retired that entry: CI pasted a picture with the real Claude
    // Code into a tab the session helper holds on Windows, macOS and Linux
    // (Linux: X11, in the xclip state), and it showed as [Image #N] with the
    // picture in the turn, as in a direct tab.
    const issues = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body.split('\n\n').map(flat)
    expect(issues.filter((p) => p.startsWith('Image paste: in a Claude Code tab the session helper holds'))).toEqual([])
    expect(issues.filter((p) => p.includes('can still fail to show as [Image #1]'))).toEqual([])
    const windows = issues.find((p) => p.startsWith('Image paste: on Windows, Claude Code reads the clipboard'))!
    expect(windows).not.toContain('In a Claude Code tab the session helper holds, this was changed')
  })

  it('Announce, the neutral row, the pills, line breaks, reordering and drive paths', () => {
    const s = section('sessions')
    expect(s).toContain('Announce, the megaphone at the start of the Global buttons on every command bar but Ask Conductor\'s')
    // 2.1.3-beta.38 (lane PICKM38): that session's Model pill gave way to the
    // Model and Effort every session has on its strip.
    expect(s).toContain('session\'s Permissions pill is on its status strip, beside the Model and Effort every session has there, not on the command bar.')
    expect(s).toMatch(/and a \S+ session's Permissions pill is on its status strip/)
    expect(s).not.toContain('and a session\'s Permissions pill')
    expect(s).not.toContain('Permissions and Model pills')
    expect(s).not.toContain('is typed and left in')
    expect(section('shortcuts')).toContain('press Alt+Up or Alt+Down to move the one with the focus up or down a place.')
    expect(section('machines')).toContain('is a drive path, one that starts with a drive letter and a colon (backslashes and forward slashes both work), or a folder under your home folder there')
    expect(section('machines')).not.toContain('a drive path and a backslash are refused for now')
  })

  it('the command bar no longer keeps the note for a prompt left unsent', () => {
    const bar = read('src/renderer/components/CommandBar.tsx')
    expect(bar).not.toContain('PROMPT_TYPED_REFUSED')
    expect(bar).not.toContain('so it was left in the prompt. Check it, then press Enter.')
  })
})

describe('the tips, the cards, the user guide and README', () => {
  it('new tips for Announce, saved views, throwaway accounts, reordering, drive paths and the account question', () => {
    expect(tipBody('tip.announce')).toContain('**Send announcement to**')
    expect(tipBody('tip.accounts-saved-views')).toContain('**New view**')
    expect(tipBody('tip.accounts-throwaway')).toContain('**Mark as throwaway**')
    expect(tipBody('tip.sidebar-reorder')).toContain('**Alt+Up** or **Alt+Down**')
    expect(flat(TIPS_LIBRARY.find((t) => t.id === 'tip.sidebar-reorder')!.variants.primary.bodyMac!)).toContain('**Option+Up** or **Option+Down**')
    expect(tipBody('tip.remote-windows-drive-path')).toContain('a working folder that is a **drive path**')
    // 2.1.3-beta.33 (the surface sweep): the carry question's answers are Carry conversation and New conversation (planning #550, D48).
    expect(tipBody('tip.switch-account-carry')).toContain('**Carry conversation**')
    // 2.1.3-beta.32 (lane L10): the Accounts page shows one card per account (planning #534)
    expect(tipBody('tip.accounts-page-line')).toContain('**Right-click a card**')
    for (const id of ['tip.announce', 'tip.accounts-saved-views', 'tip.accounts-throwaway', 'tip.sidebar-reorder', 'tip.remote-windows-drive-path', 'tip.switch-account-carry']) {
      expect(TIPS_LIBRARY.find((t) => t.id === id)!.variants.primary.shortText.length, id).toBeLessThan(60)
    }
    const all = TIPS_LIBRARY.map((t) => flat(t.variants.primary.body)).join('\n')
    expect(all).not.toMatch(/open line|Not in use\*\*|Resets soonest|a drive path is not taken yet/)
  })

  it('the channels tip says what its mark means and that the app types nothing into the warning (#544 part 2)', () => {
    const t = TIPS_LIBRARY.find((x) => x.id === 'tip.claude-channels')!
    const body = flat(t.variants.primary.body)
    expect(body).toContain('The app types nothing into that warning: open the tab and answer it.')
    expect(body).toContain('A tab that loads a channel, and its row in the sidebar, wear a small **inbound-arrow mark**. Point at it to see the channels it loads, with the reminder that messages can arrive there that nobody typed and that a channel that relays permission prompts can answer them.')
    const mark = extraArgsMark(claudeExtraArgsMarks('--channels plugin:telegram@claude-plugins-official'))
    expect(mark?.kind).toBe('channel')
    expect(mark?.label).toBe('Channels: plugin:telegram@claude-plugins-official Messages can arrive in this session that nobody typed. A channel that relays permission prompts can answer them.')
  })

  it('a tip for the seven options taken: each passes the rule, and each it says is refused is refused, for the reason it gives (#544 part 2)', () => {
    const t = TIPS_LIBRARY.find((x) => x.id === 'tip.claude-extra-args')!
    expect(t.provider).toBe('claude')
    expect(t.platforms).toBeUndefined()
    const p = t.variants.primary
    expect(p.shortText.length).toBeLessThan(60)
    // A tip is read long after the release: no "more" or "now" that needs one.
    expect(p.shortText).toBe('Extra CLI arguments take seven checked options')
    expect(`${p.shortText} ${p.title}`).not.toMatch(/\bmore\b|\bnow\b/i)
    expect(flat(p.body)).not.toMatch(/\bnow take\b|\bnewly\b/)
    expect(p.focusHint).toBe('Session config -- Session startup, Extra CLI arguments')
    const body = flat(p.body)
    const [taken] = p.body.split('\n\n')[0].split(' Give a file or folder')
    const named = new Set([...taken.matchAll(/`--([a-z-]+)/g)].map((m) => m[1]))
    expect([...named].sort()).toEqual([...CLAUDE_ALLOWED.keys()].sort())
    const sample: Record<string, string> = { '--mcp-config=<file>': '--mcp-config=/srv/mcp.json', '--plugin-dir=<folder>': '--plugin-dir=/srv/plugin', '--plugin-dir-no-mcp=<folder>': '--plugin-dir-no-mcp=/srv/plugin', '--agent=<name>': '--agent=reviewer' }
    for (const [, shown] of taken.matchAll(/`(--[^`]+)`/g)) {
      const v = sample[shown] ?? shown
      expect(claudeExtraArgsProblem(v, { host: 'posix' }), v).toBeNull()
    }
    expect(body).toContain('Give a file or folder as its full path on the machine the session runs on, after the = sign.')
    expect(claudeExtraArgsProblem('--verbose')).toBeNull()
    expect(body).toContain('such as **Starting model** for `--model`, or a **Terminal only** tab for one like `--print`.')
    expect(claudeExtraArgsProblem('--model=x')).toContain('Starting model')
    expect(claudeExtraArgsProblem('--print')).toContain('in a Terminal only tab')
    expect(body).toContain('`--setting-sources` and `--restricted` are refused for now, because the settings file the app gives every session would still carry what they leave out.')
    for (const v of ['--setting-sources=project', '--restricted']) expect(claudeExtraArgsProblem(v), v).toContain('the settings file the app gives every session carries your user settings')
    expect(`${p.shortText}\n${p.title}\n${p.body}\n${p.focusHint}`).toMatch(/^[\x20-\x7e\n]*$/)
  })

  it('the Accounts, Multiple Accounts, Tips and Machines cards', () => {
    // 2.1.3-beta.32 (lane L10): accounts are in the order of their week (planning #564)
    expect(card('accounts')).toContain('**Available** (free to start on)')
    expect(card('accounts')).not.toContain('Most room now')
    // 2.1.3-beta.32 (lane L10): the Accounts page shows one card per account (planning #534)
    expect(card('multi-account')).toContain('shows every account as a card')
    expect(card('tips')).toContain('**Announce**')
    expect(card('tips')).toContain('Alt+Up / Alt+Down')
    expect(card('machines')).toContain('**Carry conversation** or start a **New conversation**')
  })

  it('the cards show no superseded screen: the shell shot is cropped to the session, and the tips card uses it', () => {
    // Fix round 1: v2-shell-hero.jpg showed the command row before Announce,
    // the rail before Machines and Accounts moved, and a 2.1.1-beta.2 footer;
    // it is cropped to the tabs, the session header and the terminal.
    // step-tips.jpg showed the retired Settings tab and an older shortcut
    // list, so the tips card takes the cropped shot until a recapture.
    expect(jpegSize('src/renderer/assets/training/v2-shell-hero.jpg')).toEqual({ width: 1024, height: 648 })
    expect(trainingSteps.find((s) => s.id === 'tips')!.screenshotFilename).toBe('v2-shell-hero.jpg')
    expect(trainingSteps.filter((s) => s.screenshotFilename.startsWith('step-tips'))).toEqual([])
  })

  it('the user guide and README', () => {
    const g = read('docs/USER_GUIDE.md')
    expect(g).toContain('### Announce, and the order of the sidebar')
    expect(g).toContain('### Canvas decisions')
    // Round 2: the pills are one kind of session's, as the changelog line pins.
    // 2.1.3-beta.38 (lane PICKM38): Model and Effort on every session's strip.
    expect(g).toContain('session\'s **Permissions** pill is on its status strip, beside the **Model** and **Effort** every session has there.')
    expect(g).toMatch(/and a \S+ session's \*\*Permissions\*\* pill is on its status strip/)
    expect(g).not.toContain('and a session\'s **Permissions** pill')
    // 2.1.3-beta.32 (lane L10): the Accounts page shows one card per account (planning #534)
    expect(g).toContain('**The Accounts page** (Accounts on the left rail) shows every account as a')
    // Fix round 1: Alt+Up / Alt+Down (Sidebar.tsx) and Jump to session
    // (SettingsPage.tsx, a fixed row) cannot be rebound, so they are not in
    // the table of shortcuts Settings changes, and a Mac presses Option.
    const fixedAt = g.indexOf('These two are fixed: Settings does not change them.')
    expect(fixedAt).toBeGreaterThan(0)
    // 2.1.3-beta.37 lane DR37: the same fixed keys move a group whose header
    // has the focus (GroupHead.tsx), so the row names it too.
    expect(g.indexOf('| Move the focused session card or saved config, or the group whose header has the focus, up or down its list | `Alt+Up` / `Alt+Down` (`Option+Up` / `Option+Down` on a Mac) |')).toBeGreaterThan(fixedAt)
    expect(g.indexOf('| Jump to session 1')).toBeGreaterThan(fixedAt)
    expect(g).toContain('| Repaint terminal | `Ctrl+Alt+R` |')
    expect(g).not.toContain('## Keyboard shortcuts (defaults, rebindable in Settings)')
    expect(g).not.toMatch(/open line|Not in use and Not usable now|Resets soonest/)
    const r = read('README.md')
    // 2.1.3-beta.32 (lane L10): the Accounts page shows one card per account (planning #534)
    expect(r).toContain('account as a card, with its usage, the hours to its reset and its sign-in, grouped In use, Available and Not usable now')
    expect(r).toContain('Remove, or Archive once the account is inactive.')
    // Fix round 1: the usage strip's paragraph described the ledger L2
    // removed, and the Command buttons bullet the retired band labels.
    // 2.1.3-beta.32 (lane L10): the Accounts page shows one card per account (planning #534)
    // 2.1.3-beta.33 (lane V2's Accounts page v2, its words by lane SB): one pie of the week per card.
    expect(r).toContain('account\'s usage at once, one card each: one pie of the week used with its share, a red 5h mark when the 5-hour window is used up and the week is not, and the hours to its reset as one number.')
    // 2.1.3-beta.32 (lane L10): a state is a word or two, its sentence on hover (planning #565)
    expect(r).toContain('while Anthropic rate-limits those checks, the page says so under its contexts, with a countdown to the next one, once for the whole page.')
    expect(r).toContain('**Announce**, the megaphone at the start of the Global buttons')
    expect(r).toContain('**make inactive** the ones you are not using')
    expect(r).not.toMatch(/Not in use and Not usable now|Resets soonest|Most room now|Usage heading|each bar fills|over the line's bar|Click a line to open it|Rows are named for where a button runs|carries a `global` mark|\*\*park\*\*/)
  })

  it('the user guide: the session dialog\'s extra arguments field, and the Accounts page without its foot (#544 part 2, L2f)', () => {
    const g = read('docs/USER_GUIDE.md')
    const at = g.indexOf('### Extra CLI arguments, and channels')
    expect(at).toBeGreaterThan(g.indexOf('### Canvas decisions'))
    const part = g.slice(at, g.indexOf('### Naming the work in each window'))
    const named = new Set([...part.slice(0, part.indexOf('- **Channels.**')).matchAll(/`--([a-z-]+)=?<?[a-z-]*>?`/gi)].map((m) => m[1]))
    for (const n of CLAUDE_ALLOWED.keys()) expect(named, n).toContain(n)
    for (const v of ['--verbose', '--add-dir=docs', '--allowedTools=Bash,Edit']) expect(claudeExtraArgsProblem(v), v).toBeNull()
    expect(part).toContain('the app types nothing into it, so open the tab and answer it, at each start.')
    expect(part).toContain('wear a small inbound-arrow mark: point at it for the channels it loads.')
    // 2.1.3-beta.32 (lane L10): a tab's notices rise as a toast out of its status line (planning #553, lane L19)
    expect(part).toContain('the tab\'s toast says **CLI arguments left out** (point at it for the reason), and the tab and its row wear a slashed circle that says why.')
    expect(part).toContain('`--setting-sources` and `--restricted` are refused for now')
    for (const v of ['--setting-sources=project', '--restricted']) expect(claudeExtraArgsProblem(v), v).not.toBeNull()
    expect(part).not.toMatch(/—/)
    expect(g).toContain('**Accounts** page shows one line in an account\'s details (under Running) when a session was refused or started with something unchecked, and **What to do** there says why and what to change.')
    expect(g).not.toContain('What account isolation changed')
    expect(g).not.toContain('under an account\'s line, when a session was refused')
  })

  it('README\'s animated session shot is encoded as delta frames, not whole ones', () => {
    // Fix round 1: the crop's re-encode wrote each frame's whole changed
    // region and took the file from 394 KB to 1.38 MB; frames that blend
    // only their changed pixels over the frame before bring it to about
    // 250 KB, with the same pixels and timings.
    expect(statSync(resolve(ROOT, 'docs/screenshots/shot-sessions.png')).size).toBeLessThan(500_000)
  })
})
