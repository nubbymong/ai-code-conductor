// 2.1.3-beta.32 release copy, pass 1 (lane L10: the user-facing surface
// sweep). The changelog guard checks only that CHANGELOG.md is in sync, and
// the release-copy tests of earlier betas pin what each surface must still
// say; this pins what beta.32 took away and put in:
//   - README: no shot of the old sidebar, Machines or Accounts UI; the one
//     sidebar shot is this beta's CI shot, with no text chunk in the file;
//     every picture it names is in the tree;
//   - the user guide: the Machines page, notices, copying and pictures;
//   - the tips: one for each new thing a user would not find alone;
//   - no surface names the update dialog's old button or the picture copy
//     Snap no longer keeps.
// Fix round 1 of pass 1 (the independent review):
//   - the entry is the top one, above beta.31, and package.json is beta.31
//     or beta.32 until the cut bumps it (the earlier betas' tests now pin
//     only their own entry's place below it);
//   - no tip signs an account in from a machine's card, and no hint points
//     at a card for what is in its bar; a Running row is said as it is
//     drawn; the screenshots folder is what earlier versions kept; the
//     three dots are only on a notice with a line to copy; the VMs known
//     issue says what helps in each case; ADR-036 gives the true reason
//     L5.5 is not in it.
// Fix round 2 (the independent recheck): Running is said to list each open tab
//   on this computer and what the helper holds that no tab shows (not only what
//   the helper holds), only an agent session's row names an account, and the
//   one pin that could never fail is the tip's own text, bold markers included.
// Fix round 3 (the second recheck): the README says a terminal names no account
//   (Terminal or Partner terminal instead), and the tip says what a row's menu
//   offers where each applies (a tab the helper does not hold has Go to tab only).
// Pass 2 (after L5.5, L17b, F4 and F5): see the two describe blocks at the end.
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { trainingSteps } from '../../../src/renderer/training-steps'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\s+/g, ' ')
const read = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))
const knowledge = APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).join('\n')
const tips = TIPS_LIBRARY.map((t) => flat(JSON.stringify(t.variants))).join('\n')
const cards = trainingSteps.map((s) => flat(JSON.stringify(s))).join('\n')
const card = (id: string): string => flat(JSON.stringify(trainingSteps.find((s) => s.id === id)!))
const tipText = (id: string): string => flat(JSON.stringify(TIPS_LIBRARY.find((t) => t.id === id)!.variants))

const entry = changelog.find((e) => e.version === '2.1.3-beta.32')
const entryText = (): string => [entry?.highlights ?? '', ...(entry?.warnings ?? []), ...(entry?.changes ?? []).map((c) => c.description)].join('\n')

describe('the 2.1.3-beta.32 changelog entry', () => {
  it('is dated, with highlights and warnings, above beta.31', () => {
    // 2.1.3-beta.33 (the surface sweep): the beta.33 entry is on top now, with
    // this one under it; this pins the order, not the place, and the newest
    // beta's test pins the top entry.
    expect(entry).toBeDefined()
    expect(changelog.indexOf(entry!)).toBeGreaterThan(0)
    expect(changelog.filter((e) => e.version === '2.1.3-beta.32')).toHaveLength(1)
    expect(changelog[changelog.indexOf(entry!) + 1]?.version).toBe('2.1.3-beta.31')
    expect(entry!.date).toBe('2026-12-09')
    expect(entry!.highlights).toContain('The Machines page is rebuilt as cards with a bar on the right')
    expect(entry!.highlights).toContain('The Accounts page shows each account as a card, ordered by its week.')
    expect(entry!.warnings?.length ?? 0).toBeGreaterThan(0)
    expect(entry!.changes.length).toBeGreaterThan(0)
    for (const c of entry!.changes) expect(['feature', 'fix', 'improvement']).toContain(c.type)
  })

  it('package.json and its lockfile carry a version the changelog has', () => {
    // 2.1.3-beta.33 (the surface sweep): the newest beta's test pins the version.
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as { version: string }
    const lock = JSON.parse(readFileSync(resolve(ROOT, 'package-lock.json'), 'utf8')) as { version: string, packages: Record<string, { version?: string }> }
    expect(changelog.map((e) => e.version)).toContain(pkg.version)
    expect(lock.version).toBe(pkg.version)
    expect(lock.packages[''].version).toBe(pkg.version)
  })

  it('gives the three dots only to a notice with a line to copy', () => {
    expect(entryText()).not.toContain('Its three dots copy the line.')
    expect(entryText()).toContain('A prompt or announcement that was not sent, and a canvas decision, have three dots with Copy line.')
  })
})

describe('README: the pictures are of the UI this beta ships', () => {
  const readme = (): string => read('README.md')

  it('shows the new sidebar from its CI shot and no shot of the old UI', () => {
    const r = readme()
    // 2.1.3-beta.38 surface sweep: the beta.32 shot is off the page (its rail
    // predates Agent tools), and the README's comment says a current one is owed.
    expect(r).not.toContain('<img src="docs/screenshots/shot-sidebar.png"')
    expect(r).toContain('Taken off this page at the 2.1.3-beta.38 surface sweep')
    for (const old of ['hero-banner.png', 'shot-sessions.png', 'shot-canvas.png', 'shot-tokenomics.png', 'shot-logs.png', 'shot-insights.png']) {
      expect(r, old).not.toContain(`docs/screenshots/${old}`)
    }
  })

  it('names only pictures that are in the tree', () => {
    const named = [...readme().matchAll(/src="(docs\/screenshots\/[^"]+)"/g)].map((m) => m[1])
    expect(named.length).toBeGreaterThan(0)
    for (const file of named) expect(existsSync(resolve(ROOT, file)), file).toBe(true)
  })

  it('the sidebar shot is a small PNG with no text chunk (nothing but the picture)', () => {
    const file = resolve(ROOT, 'docs/screenshots/shot-sidebar.png')
    expect(statSync(file).size).toBeLessThan(200_000)
    const b = readFileSync(file)
    expect(b.subarray(1, 4).toString('latin1')).toBe('PNG')
    const kinds: string[] = []
    for (let i = 8; i + 8 <= b.length;) {
      const len = b.readUInt32BE(i)
      kinds.push(b.toString('latin1', i + 4, i + 8))
      i += 12 + len
    }
    expect(kinds[0]).toBe('IHDR')
    expect(kinds.at(-1)).toBe('IEND')
    expect(kinds.filter((k) => ['tEXt', 'iTXt', 'zTXt', 'eXIf'].includes(k))).toEqual([])
  })

  it('says what is built: the card, the Accounts page as cards, Keep running, and no picture kept', () => {
    const r = readme()
    expect(r).toContain('Each session card carries the whole picture: one pill at its top right for how it connects and the state it is in')
    expect(r).toContain('a session that needs you pulses three times, then holds, and its card glows amber from its right edge')
    expect(r).toContain('the Machines page on the left rail shows every machine as a card')
    expect(r).toContain('capped at 1920px, with no copy kept on disk.')
    expect(r).not.toMatch(/when you choose Save sessions|with a JPEG copy saved|green \*\*working\*\* pill|one line each with one figure|folded to one line until you open it/)
  })
})

describe('the user guide: the Machines page, notices, copying and pictures', () => {
  it('has the two new sections and says what each control does', () => {
    const g = read('docs/USER_GUIDE.md')
    expect(g).toContain('### The Machines page')
    expect(g).toContain('### Notices, copying and pictures')
    expect(g).toContain('**Shift+right-click** a selection (on a Mac, **Shift+Ctrl+click** too) for the terminal menu with the selection kept: **Copy one line** joins every selected line with single spaces, and **Copy as shown** copies exactly what is on screen.')
    expect(g).toContain('**Settings, General, Terminal, Start in PowerShell** and restart the tab.')
    expect(g).toContain('Snap and image paste keep no copy of the picture on disk.')
    expect(g).not.toMatch(/a note above the terminal|is a dashboard\.|its line reads \*Needs attention|This is still my account/)
  })
})

describe('the tips, the cards and the Feature Guide', () => {
  it('a tip for each new thing a user would not find alone', () => {
    for (const id of ['tip.machines-rename', 'tip.copy-one-line', 'tip.helper-update-kept-session', 'tip.claude-direct-start', 'tip.tab-toast']) {
      expect(TIPS_LIBRARY.some((t) => t.id === id), id).toBe(true)
    }
  })

  it('no surface names the update dialog\'s old button or a picture copy Snap no longer keeps', () => {
    for (const [name, text] of [['knowledge', knowledge], ['tips', tips], ['cards', cards]] as const) {
      expect(text, name).not.toMatch(/Save sessions|JPEG copy|Delete screenshots automatically/)
    }
  })

  it('the Machines card does not show the old Machines page', () => {
    expect(trainingSteps.find((s) => s.id === 'machines')!.screenshotFilename).not.toBe('step-machines.jpg')
  })

  // 2.1.3-beta.40: its picture showed the page before the conversations list ("0 slots indexed", "Clear all").
  it('the Logs card does not show the old Logs page', () => {
    expect(trainingSteps.find((s) => s.id === 'logs')!.screenshotFilename).not.toBe('step-logs.jpg')
  })
})

describe('the Machines and Accounts pages as merged, in the tips, the cards and the Feature Guide', () => {
  it('no tip signs an account in from a machine\'s card, and no hint points at a card for what is in its bar', () => {
    expect(tips).not.toMatch(/on its card, press \*\*Sign in\*\*/)
    const signIn = TIPS_LIBRARY.filter((t) => flat(JSON.stringify(t.variants)).includes('choose **Sign in on** the machine in its **Machines** row\'s menu'))
    expect(signIn.length).toBeGreaterThanOrEqual(2)
    const hints = TIPS_LIBRARY.flatMap((t) => Object.values(t.variants).map((v) => v?.focusHint ?? ''))
    for (const h of hints) expect(h).not.toMatch(/machine's card, (Check|Accounts)/)
    expect(hints).toContain('The Accounts page -- an account\'s details, Machines')
  })

  it('a Running row is said as the bar draws it: its name, a dot, its account or its connection', () => {
    expect(tips).not.toMatch(/lists them as \*\*Claude Code\*\*/)
    expect(card('machines')).not.toContain('when it started')
    expect(card('machines')).toContain('its name, a dot that is solid while a tab shows it, and the account it runs on (a terminal on no account says **Terminal** or **Partner terminal** instead)')
    expect(knowledge).toContain('one row each: its name, a dot that is solid while a tab of the app shows it, and the account it runs on, named and coloured as on the Accounts page (a terminal on no account says Terminal or Partner terminal there instead). Point at the dot for what it is doing:')
  })

  // Fix round 2 of pass 1 (the independent recheck): MachinesPage builds This computer's rows from the
  // helper's held sessions plus every live local tab the helper does not hold (shell-only tabs included),
  // so with the helper's previews off Running still lists every open local tab.
  it('says Running lists each open tab on this computer and what the helper holds that no tab shows, and not only what the helper holds', () => {
    const named = 'the terminals and sessions on this computer, each open tab and what the helper holds that no tab shows'
    expect(knowledge).not.toContain('the helper holds, one row each')
    expect(knowledge).toContain(`${named}, one row each: its name,`)
    expect(knowledge).not.toContain('When the helper is ready and holds nothing')
    expect(knowledge).toContain('When nothing runs there, Running says No sessions; while the helper is starting or has failed, it says Not available, so an empty list there does not mean none are held.')
    // 2.1.3-beta.33 (lane V2's Machines change, its words by lane SB): a tab the helper does not
    // hold has End too, asked once.
    expect(knowledge).toContain('A tab the helper does not hold has Go to tab and End, which asks once.')
    expect(tips).not.toContain('the terminals and sessions the helper holds, each with the account')
    expect(tipText('tip.machines-page')).toContain(`the terminals and sessions on this computer (each open tab, and what the helper holds that no tab shows), each with the account it runs on, or **Terminal** or **Partner terminal** for a terminal on none`)
    const machines = card('machines')
    expect(machines).not.toContain('Each held terminal or session on one row')
    expect(machines).toContain('Each terminal or session on this computer on one row, under **Running** in This computer\'s bar, each open tab and what the helper holds that no tab shows: its name,')
    expect(read('README.md')).not.toContain('lists the terminals and sessions the helper holds')
    expect(read('README.md')).toContain('lists the terminals and sessions on it, each open tab and what the helper holds that no tab shows')
  })

  it('only an agent session row names an account: a held terminal does not', () => {
    // MachinesPage.tsx gives a held row an account only when its kind is an agent; every other
    // held row gets the Terminal or Partner terminal pill (the card's line above says so too).
    const machines = card('machines')
    expect(machines).not.toContain('each held terminal names the account')
    expect(machines).toContain('session under **Running** names its account, as the Accounts page names and colours it')
    // The README says the same (fix round 3): a terminal on no account says Terminal or Partner terminal instead.
    const readme = read('README.md')
    expect(readme).not.toContain('naming the account it runs on, with Go to tab')
    expect(readme).toContain('naming the account it runs on (a terminal on no account says Terminal or Partner terminal instead), with Go to tab, Re-attach and End where each applies')
  })

  it('the tip says a row\'s menu offers each action where it applies: a tab the helper does not hold has Go to tab and End', () => {
    // MachinesPage.tsx gives a tab row the helper does not hold Go to tab and End (2.1.3-beta.33); an agent session has no Re-attach.
    const tip = tipText('tip.machines-page')
    expect(tip).not.toContain('**End**, which asks first.')
    expect(tip).toContain('A row\'s menu has **Go to tab**, **Re-attach** and **End**, where each applies (a tab the helper does not hold has **Go to tab** and **End**), and **End** asks first.')
  })

  it('the screenshots folder holds what earlier versions kept, in every system\'s words', () => {
    expect(tips).not.toMatch(/captured by Snap/)
    const folder = tipText('tip.transparency.resources-folder')
    expect(folder.split('pictures earlier versions kept, until you press **Clear** in Settings, Custom Commands, Snap').length - 1).toBe(3)
  })

  it('what a machine\'s bar holds is said to be in its bar, not on its card', () => {
    expect(knowledge).not.toMatch(/as its card on the Machines page says|its card can leave one of them out|its card says its sessions last only/)
    expect(knowledge).toContain('an SSH Persistent tab there is not kept (no re-attach), as its bar on the Machines page says under Connection')
    expect(knowledge).toContain('or its bar\'s Software can leave one of them out')
    // The tip's own text before the fix, bold markers included: the variants are stringified as they are written.
    expect(tips).not.toContain('The machine\'s card on the **Machines** page names the versions')
    expect(cards).not.toContain('where its card says such tabs are kept')
  })

  it('gives the three dots only to a notice with a line to copy', () => {
    expect(knowledge).not.toContain('Its three dots hold Copy line and Dismiss.')
    expect(knowledge).toContain('A prompt or announcement that was not sent, and a canvas decision, have three dots with Copy line and Dismiss')
    expect(tips).not.toContain('its **three dots** copy the line')
    expect(tipText('tip.tab-toast')).toContain('A prompt or announcement that was not sent, and a canvas decision, have **three dots** with **Copy line**.')
  })

  it('the VMs and containers known issue says what helps when Refresh does not', () => {
    expect(knowledge).not.toContain('whatever the session helper settings are. Workaround: press Refresh.')
    expect(knowledge).toContain('Workaround: press Refresh; if it still reads Not read, reinstall the app (its helper file may be missing).')
  })
})

describe('the ADRs of this beta', () => {
  it('records the direct start, machines by address, and no picture on disk', () => {
    expect(read('architecture/decisions/2026-12-09-adr-035-a-native-claude-code-tab-on-windows-starts-directly.md')).toMatch(/^# ADR-035: A native Claude Code tab on Windows starts directly/)
    const adr036 = read('architecture/decisions/2026-12-09-adr-036-a-machine-is-added-by-its-address-with-its-own-name-and-sign-in.md')
    expect(adr036).toMatch(/^# ADR-036: A machine is added by its address/)
    // Fix round 1: L5.5 had its approved mockup; it merged after this record's base.
    expect(adr036).not.toContain('waits for its mockup')
    expect(adr036).toContain('merged after the base this record describes')
    const adr032 = read('architecture/decisions/2026-11-28-adr-032-images-reach-every-cli-through-its-own-clipboard-paste.md')
    expect(adr032).toContain('## Amendment, 2.1.3-beta.32: declared exception 13')
    expect(adr032).toContain('becomes: "Snap and vision keep no picture on disk. The only files are (a) the old SSH path\'s fetch file')
  })
})

// Pass 2 (lane L10, after steps L5.5, L17b and rounds F4 and F5 merged): a key
// file and a password in Add a machine, the Services overlay v3 with every
// machine's session helper, Open machine, the amber pill with no word, and the
// view kept as chosen; their known issues, each with its workaround.
describe('pass 2: a key file and a password in Add a machine', () => {
  const machines = (): string => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'machines')!.body)

  it('the changelog says what the Key file and Saved password sides take', () => {
    expect(entryText()).toContain('With Key file, type the path of a key or Browse for it; left empty, your own SSH keys are used. A tab on the usual SSH path does not use that key file')
    expect(entryText()).toContain('With Saved password, type the password, or leave it empty and answer ssh\'s own question when the app first connects')
    expect(entryText()).not.toContain('A machine added with Saved password asks for the password when it first connects')
  })

  it('the Feature Guide says the key file, Browse, the password typed and the config\'s saved password', () => {
    expect(machines()).toContain('With Key file, type the path of a key file, or press Browse to pick one')
    expect(machines()).toContain('Left empty, ssh asks in its own question the first time the app connects')
    expect(machines()).toContain('A form filled from a saved config that keeps a password for the same user, address and port uses that config\'s saved password when you type none (the field reads From config)')
    expect(machines()).not.toContain('With Saved password, the app asks for the password in ssh\'s own question the first time it connects')
  })

  // 2.1.3-beta.39 (lane LEG39, PR 5): no tab takes the usual SSH path, so the known issue about it is gone.
  it('the known issues no longer say a tab on the usual SSH path ignores the key file', () => {
    expect(knowledge).not.toContain('but not by a tab on the usual SSH path')
    expect(knowledge).not.toContain('Workaround: name the key as that host\'s IdentityFile in your SSH configuration (~/.ssh/config), or load it into your ssh agent.')
  })

  it('the tip and the Machines card say Browse and the usual SSH path', () => {
    const tip = tipText('tip.remote-sessions-helper')
    expect(tip).toContain('With **Key file**, type a key\'s path or **Browse** for it; left empty, your own SSH keys are used.')
    expect(tip).not.toContain('**IdentityFile**')
    expect(tip).not.toContain('the usual SSH path does not use')
    expect(tip).not.toContain('the app asks for the password the first time it connects and keeps it in its credential store')
    expect(card('machines')).toContain('With **Key file**, type a key\'s path or **Browse** for it (empty: your own SSH keys).')
    expect(card('machines')).not.toContain('a tab on the usual SSH path')
  })

  it('the user guide and the README say the key file and the password', () => {
    const g = read('docs/USER_GUIDE.md')
    expect(g).toContain('type a key\'s path or press **Browse**; left empty, the app uses your own SSH keys. With **Saved password**')
    expect(g).not.toContain('A tab on the usual SSH path does not use that key file')
    expect(g).not.toContain('the app asks for the password the first time it connects and')
    expect(read('README.md')).toContain('(a key file of its own, typed or picked with Browse, or the password typed when you add it)')
  })

  it('ADR-036 records the key file and the password the Connect request carries', () => {
    const adr036 = read('architecture/decisions/2026-12-09-adr-036-a-machine-is-added-by-its-address-with-its-own-name-and-sign-in.md')
    expect(adr036).toContain('8. **A key file of the machine\'s own** (D41, step L5.5).')
    expect(adr036).toContain('the Connect request carries it from the app window to main')
    expect(adr036).not.toContain('never sent in the Connect request')
  })
})

describe('pass 2: the Services overlay v3', () => {
  const services = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'services')

  it('the changelog has the overlay, Open machine, the remembered view and the amber pill', () => {
    expect(entry!.highlights).toContain('The Services overlay shows the session helper on every machine, with its health and use.')
    expect(entryText()).toContain('The Services overlay is rebuilt.')
    expect(entryText()).toContain('The overlay opens in the view you chose last.')
    expect(entryText()).toContain('a card\'s menu has Open machine, which shows that machine on the Machines page.')
    expect(entryText()).toContain('The Services pill in the title bar turns amber, with no word, while the helper on a machine you added needs you; point at it for which one.')
  })

  // Review round (L10b2n): the amber pill is for a machine you added (This
  // computer's failed or missing helper turns it red, Down, and red outranks
  // amber), and only a failed helper here has Start, only a machine that needs
  // you has Reconnect (a not installed card has no action).
  it('the changelog says which card has Start, which has Reconnect, and that the amber pill is for a machine you added', () => {
    expect(entryText()).toContain('A failed helper on this computer has Start, a machine that needs you has Reconnect, and a card\'s menu has Open machine')
    expect(entryText()).not.toContain('has its one action, Start or Reconnect')
    expect(entryText()).not.toContain('while a session helper card needs you')
  })

  it('the Feature Guide leads a card\'s menu with Start only for This computer and Reconnect only for a machine', () => {
    const s = flat(services!.body)
    expect(s).toContain('A card\'s menu leads with Start while This computer\'s helper has failed or is starting, and with Reconnect while a machine needs you or is reconnecting; otherwise with Check now, then has Open machine,')
    expect(s).not.toContain('leads with Start or Reconnect while the card is not healthy')
  })

  it('the changelog entry keeps the indent of its neighbours on every change line', () => {
    const source = readFileSync(resolve(ROOT, 'src/renderer/changelog.ts'), 'utf8').replace(/\r\n/g, '\n')
    const top = source.slice(source.indexOf("version: '2.1.3-beta.32'"), source.indexOf("version: '2.1.3-beta.31'"))
    const lines = top.split('\n').filter((l) => /^\s*\{ type: '(feature|fix|improvement)'/.test(l))
    expect(lines.length).toBeGreaterThan(0)
    for (const l of lines) expect(l, l.slice(0, 60)).toMatch(/^ {6}\{ type: /)
  })

  it('the Feature Guide says what v3 draws, and nothing of the panel before it', () => {
    expect(services!.title).toBe('The Services overlay')
    const s = flat(services!.body)
    expect(s).toContain('The overlay has two views, Simple and Advanced, chosen at its top, and it opens in the one you chose last.')
    expect(s).toContain('then has Open machine, which closes the overlay and shows that machine on the Machines page')
    // 2.1.3-beta.33 (lane V3, finding 21): the pill's hover is the state in
    // words now; the card is named in the overlay, not on the pill.
    // Moved (STAT40, 2.1.3-beta.40): the dot no longer turns amber or beats for a card that needs you; a lost machine is its own part of the bar, only while a tab is open on it.
    expect(s).toContain('A session helper that needs you no longer turns the Services dot or makes it beat. A machine whose link is lost is a part of its own, first in the group:')
    expect(s).toContain('It shows only while a tab is open on that machine; with none open, the machine\'s card in the overlay says so and the bar says nothing. Point at the pill and it says the state in words (Services: down, Services: slow, and so on); the overlay shows which card.')
    expect(s).not.toContain('and the dot beats a few times, with no word')
    expect(s).not.toContain('point at the pill for which card')
    expect(s).not.toMatch(/one card for each service|Restart on a card|The Session logging card/)
    expect(knowledge).not.toMatch(/Services panel|with the card showing disabled/)
    expect(knowledge).toContain('and the Services overlay offers no restart for it: its Restart says Off in Settings.')
  })

  it('the known issues say No report, the empty chart and the two minutes, each with its workaround', () => {
    expect(knowledge).toContain('a session helper from before this version (earlier than 0.3.0) sends no report')
    expect(knowledge).toContain('Workaround: restart that tab; it starts on this version\'s helper, which reports.')
    expect(knowledge).toContain('shows an empty chart, because it reports one reading a minute. Workaround: wait a minute')
    expect(knowledge).toContain('reads reconnecting for about two minutes before it reads unreachable')
    expect(knowledge).toContain('Workaround: choose Reconnect in its card\'s menu, which checks the machine at once.')
  })

  it('the tip names the amber pill and Open machine, and the cards say the overlay', () => {
    const tip = tipText('tip.services-panel')
    expect(TIPS_LIBRARY.find((t) => t.id === 'tip.services-panel')!.variants.primary.title).toBe('The Services Overlay')
    // 2.1.3-beta.33 (the surface sweep): v8 draws the Services part's dot, not a pill, amber.
    // Moved (STAT40, 2.1.3-beta.40): a lost machine shows in the title bar only while a tab is open on it; the dot no longer beats.
    expect(tip).toContain('A machine you added that is unreachable shows in the title bar, with its session and **Reconnect**, only while a tab is open on it')
    expect(tip).not.toContain('beats a few times')
    expect(tip).toContain('A card\'s menu has **Open machine**')
    expect(tip).toContain('**Simple** or **Advanced** stays as you left it')
    expect(tips).not.toMatch(/Services panel|Services Panel/)
    expect(card('settings')).toContain('and one card for each machine, with everything that runs there and **Open machine** in its menu.')
    // Moved (STAT40, 2.1.3-beta.40): the Settings card says the title bar's unreachable-machine part, not an amber dot.
    expect(card('settings')).toContain('A machine you added that is unreachable shows in the title bar, with **Reconnect**, only while a tab is open on it')
    expect(card('settings')).not.toContain('Its dot turns amber')
    expect(card('settings')).not.toContain('session helper) with its real state')
    // 2.1.3-beta.33 (the surface sweep's review): Services is named the one way everywhere, a part of the title bar's first group.
    expect(card('machines')).toContain('Title bar -> Services (first group) -> the machine\'s card')
  })

  it('the user guide and the README say the overlay', () => {
    const g = read('docs/USER_GUIDE.md')
    expect(g).toContain('### The Services overlay')
    expect(g).toContain('The overlay opens in the view you chose last.')
    expect(g).toContain('**A card\'s menu** has **Open machine**, which shows that machine on the Machines page')
    // 2.1.3-beta.33 (lane V3, the surface sweep's review): the Services dot's hover names no machine.
    // Moved (STAT40, 2.1.3-beta.40): the guide says the title bar's machine part in place of an amber dot.
    expect(g).toContain('A failed helper on this computer has **Start**, and Services in the title bar reads **Down** in red; a machine that needs you has **Reconnect**. While a tab is open on it, the title bar also shows the machine')
    expect(g).not.toContain('the Services dot then turns amber')
    expect(g).not.toContain('point at it for which card')
    expect(g).not.toContain('with its one action')
    const r = read('README.md')
    // Moved (STAT40, 2.1.3-beta.40): the README says the title bar's lost-machine part, not an amber dot.
    // Moved (2.1.3-beta.43, #850): one card for each machine, so the README says what a machine's card holds.
    expect(r).toContain('on every other machine its session helper and its sessions. A machine you added that is unreachable shows in the title bar, with its session, only while a tab is open on it or a session you left running waits for it.')
    expect(r).not.toContain('has a card for each background service')
  })
})
