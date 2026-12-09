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
  it('is the top entry, dated, with highlights and warnings, above beta.31', () => {
    expect(entry).toBeDefined()
    expect(changelog[0]).toBe(entry)
    expect(changelog.filter((e) => e.version === '2.1.3-beta.32')).toHaveLength(1)
    expect(changelog[1]?.version).toBe('2.1.3-beta.31')
    expect(entry!.date).toBe('2026-12-09')
    expect(entry!.highlights).toContain('The Machines page is rebuilt as cards with a bar on the right')
    expect(entry!.highlights).toContain('The Accounts page shows each account as a card, ordered by its week.')
    expect(entry!.warnings?.length ?? 0).toBeGreaterThan(0)
    expect(entry!.changes.length).toBeGreaterThan(0)
    for (const c of entry!.changes) expect(['feature', 'fix', 'improvement']).toContain(c.type)
  })

  it('is the version package.json and its lockfile carry, or the one before it until the cut bumps them', () => {
    // The cut bumps package.json to 2.1.3-beta.32; tighten this to that one then.
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as { version: string }
    const lock = JSON.parse(readFileSync(resolve(ROOT, 'package-lock.json'), 'utf8')) as { version: string, packages: Record<string, { version?: string }> }
    expect(['2.1.3-beta.31', '2.1.3-beta.32']).toContain(pkg.version)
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
    expect(r).toContain('<img src="docs/screenshots/shot-sidebar.png" alt="The session sidebar: Quick Start pins, and session cards with their machine, account and harness pill" width="256">')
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
    expect(knowledge).toContain('A tab the helper does not hold has Go to tab only.')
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

  it('the tip says a row\'s menu offers each action where it applies: a tab the helper does not hold has Go to tab only', () => {
    // MachinesPage.tsx gives a tab row the helper does not hold Go to tab and nothing else; an agent session has no Re-attach.
    const tip = tipText('tip.machines-page')
    expect(tip).not.toContain('**End**, which asks first.')
    expect(tip).toContain('A row\'s menu has **Go to tab**, **Re-attach** and **End**, where each applies (a tab the helper does not hold has **Go to tab** only), and **End** asks first.')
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
