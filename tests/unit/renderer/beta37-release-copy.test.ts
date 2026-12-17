// 2.1.3-beta.37 release copy (the release sweep before the cut). The changelog
// guard checks only that CHANGELOG.md is in sync, and the release-copy tests of
// earlier betas pin what each surface must still say; this pins what the
// beta.37 sweep added on top of the lanes' own surface changes:
//   - the top entry: highlights that name every user-facing lane, and
//     beta.36's warnings carried in the entry's last warning;
//   - the sign-in read: the guide, a tip, the README, PRIVACY.md and the user
//     guide no longer say the app never reads an assistant's sign-in, nor that
//     it reads no token (it reads that file whole and decodes its ID token):
//     they say it decodes who that ID token names and keeps and sends no
//     token;
//   - the tray icon on Windows and the private-window sign-in, each with a tip
//     and a Feature Guide card line (the tray on the Machines card, the
//     private window on the Accounts card), in the words the source uses, and
//     the sign-ins that do not open in a private window named where it is said;
//   - the cards, tips and README lines brought up to date (No reading since
//     reset and Refresh, the group drag, Sentinel's newer-version rule, where
//     a Terminal only SSH tab opens, a throwaway account's day).
// No word of the second assistant is in this file, for the WP1 gate (the
// legacy-assistant manifest lists every file that names it).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { trainingSteps } from '../../../src/renderer/training-steps'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\s+/g, ' ')
const source = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))
const knowledge = APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).join('\n')
const tip = (id: string) => TIPS_LIBRARY.find((t) => t.id === id)
const tipBodies = (id: string): string[] => {
  const p = tip(id)!.variants.primary
  return [p.body, p.bodyMac, p.bodyWin].filter((b): b is string => typeof b === 'string')
}
const card = (id: string): string => flat(JSON.stringify(trainingSteps.find((s) => s.id === id)))

const entry = changelog.find((e) => e.version === '2.1.3-beta.37')
const warnings = (): string[] => entry?.warnings ?? []

describe('the 2.1.3-beta.37 changelog entry', () => {
  it('is above beta.36, once, dated, with highlights, warnings and changes', () => {
    expect(entry).toBeDefined()
    expect(changelog.filter((e) => e.version === '2.1.3-beta.37')).toHaveLength(1)
    // Pins the order, not the place: a later cut puts its own entry on top.
    expect(changelog[changelog.indexOf(entry!) + 1]?.version).toBe('2.1.3-beta.36')
    expect(entry!.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(entry!.highlights?.length ?? 0).toBeGreaterThan(200)
    expect(entry!.changes.length).toBeGreaterThan(0)
    for (const c of entry!.changes) expect(['feature', 'fix', 'improvement']).toContain(c.type)
  })

  it('has highlights that name each user-facing lane', () => {
    const h = entry!.highlights ?? ''
    expect(h).toContain('now says No reading since reset, with the age of its last reading, instead of 0%. Refresh reads that one account now.')
    // "Most": a Claude account's own link from another machine opens in its
    // window in the app, and a browser sign-in the CLI opens itself on Windows
    // and macOS opens the normal browser.
    expect(h).toContain('Most sign-in links the app opens go to a private window of your default browser')
    expect(h).not.toContain('A sign-in link the app opens goes to a private window')
    // The second catch holds once the app has read that account's sign-in
    // (README's Account isolation row says the same). The qualifier names the
    // second sign-in's word again (a backreference), never "the Claude one".
    expect(h).toMatch(/a Claude sign-in on this computer or a (\w+) sign-in that ends as another account is caught \(the \1 one once the app has read that account's sign-in\)\./)
    expect(h).toContain('A saved config starts on the account it last ran on.')
    expect(h).toContain('an icon in the notification area says what became of your sessions when the app stops answering or closes')
    expect(h).toContain('A sidebar group moves by dragging its header, the command bar has a Compact view, a font change reaches the terminals already open')
    expect(h).toContain('a freeze the app never comes back from leaves its own record')
    expect(h).toContain('an approval can be taken back')
    expect(h).toContain('Cloud agents is being replaced in 2.2.')
    expect(h).not.toMatch(/[*`#—]/)
  })

  it('ends its warnings with beta.36\'s carried in one line', () => {
    // beta.36 carried warnings, so the summary after an update repeats them
    // for someone passing over it; the carry line is the entry's last.
    expect(changelog.find((e) => e.version === '2.1.3-beta.36')!.warnings!.length).toBeGreaterThan(0)
    const w = warnings()
    expect(w.length).toBeGreaterThanOrEqual(2)
    expect(w[w.length - 1]).toBe('The warnings of 2.1.3-beta.36 still apply.')
  })

  it('says each change once, with no em dash and no Markdown', () => {
    const lines = [entry!.highlights ?? '', ...warnings(), ...entry!.changes.map((c) => c.description)]
    for (const l of lines) expect(l, l.slice(0, 60)).not.toMatch(/[—*`#]/)
    const descriptions = entry!.changes.map((c) => c.description)
    expect(new Set(descriptions).size).toBe(descriptions.length)
  })
})

describe('what the app reads of a ChatGPT sign-in', () => {
  // The app reads that sign-in file whole (its tokens are in it) and decodes
  // the ID token in it, so "reads no token" is false: each surface says it
  // decodes who the ID token names and keeps and sends no token.
  const READS_NO_TOKEN = ['reads no token', 'names, never a token', 'email address, never a token', 'email address), never a token']

  it('the guide says what it decodes, and no longer that it never reads it or reads no token', () => {
    expect(knowledge).not.toContain('this app never reads it')
    expect(knowledge).not.toContain('the app never reads it')
    for (const s of READS_NO_TOKEN) expect(knowledge, s).not.toContain(s)
    expect(knowledge).toContain('The app keeps and sends no token from it: once')
    expect(knowledge).toContain('the app opens that sign-in, which holds its tokens too, only to decode who its ChatGPT ID token names (the ChatGPT user, the ChatGPT account and the email address), keeps those with the account on this computer, to tell whether a later sign-in is the same account, and logs nothing from it.')
    expect(knowledge).toContain('the app decodes from it only who a ChatGPT sign-in\'s ID token names (the ChatGPT user, the ChatGPT account and the email address) and keeps and sends no token')
  })

  it('the resources folder tip says the same on every system', () => {
    const bodies = tipBodies('tip.transparency.resources-folder')
    expect(bodies).toHaveLength(3)
    for (const b of bodies) {
      expect(b).not.toContain('the app never reads it')
      for (const s of READS_NO_TOKEN) expect(b, s).not.toContain(s)
      expect(b).toContain('the app decodes from it only who a ChatGPT sign-in\'s ID token names, and keeps and sends no token')
    }
  })

  it('the README, PRIVACY.md and the user guide say the same', () => {
    const readme = source('README.md')
    expect(readme).not.toContain('the app never reads the sign-in')
    for (const s of READS_NO_TOKEN) expect(readme, s).not.toContain(s)
    // The accounts bullet and the Account isolation row.
    expect(readme.split('the app decodes only who a ChatGPT sign-in\'s ID token names').length - 1).toBe(2)
    // A sign-in as another ChatGPT account is caught only once the app has
    // that account's sign-in on record (the Feature Guide's known issues).
    expect(readme).not.toContain('so a sign-in as another ChatGPT account is caught. ')
    expect(readme).toContain('so a sign-in as another ChatGPT account is caught once the app has read that account\'s sign-in (see Known issues in the Feature Guide).')
    expect(readme).not.toContain('that ends as another account is caught. ')
    expect(readme).toContain(' one once the app has read that account\'s sign-in; see Known issues in the Feature Guide).')
    expect(readme).toContain('the app decodes only who a ChatGPT sign-in\'s ID token names (the ChatGPT user, the ChatGPT account and the email address) and keeps and sends no token')
    const privacy = source('PRIVACY.md')
    expect(privacy).not.toContain('reads no sign-in file at all')
    expect(privacy).not.toContain('never opens or reads the sign-in')
    expect(privacy).not.toContain('learns no email address')
    for (const s of READS_NO_TOKEN) expect(privacy, s).not.toContain(s)
    expect(privacy).not.toContain('It reads nothing else there')
    expect(privacy).toContain('which holds that sign-in\'s tokens too, only to decode who the ChatGPT ID token in it names: the ChatGPT user, the ChatGPT account and the email address.')
    expect(privacy).toContain('and sends them nowhere. It keeps and sends no token, and logs nothing from that file.')
    expect(privacy).toContain('the app keeps and sends no token: it decodes only who a ChatGPT sign-in\'s ID token names')
    // The helper on a machine decodes that ID token too, and gives back three claims.
    expect(privacy).not.toContain('reads the email address, the plan and the expiry of a')
    expect(privacy).toContain('the session helper there gives this computer only the email address, the plan and the expiry from the ID token of a')
    const guide = source('docs/USER_GUIDE.md')
    expect(guide).not.toContain('CCC never reads the sign-in')
    for (const s of READS_NO_TOKEN) expect(guide, s).not.toContain(s)
    expect(guide).toContain('opens that file, which holds its tokens too, only to decode who its ID token names (the ChatGPT user, the ChatGPT account and the email address)')
  })
})

describe('the tray icon on Windows', () => {
  it('has a tip on Windows alone, with the menu\'s own words', () => {
    const t = tip('tip.helper-tray')!
    expect(t).toBeDefined()
    expect(t.platforms).toEqual(['win32'])
    const body = t.variants.primary.body
    expect(body).toContain('icon sits in the notification area by the clock')
    expect(body).toContain('**Green**')
    expect(body).toContain('**Amber**')
    expect(body).toContain('**Red**')
    // The menu's items, as the helper names them. From 2.1.3-beta.38 the
    // product's name in them is the build's (helper/build.rs reads
    // package.json's build.productName), so the tip names that product.
    const tray = source('helper/src/tray.rs')
    expect(tray).toContain('pub const PRODUCT: &str = env!("AICC_PRODUCT_NAME");')
    expect(tray).toContain('pub const OPEN_ITEM: &str = concat!("Open ", env!("AICC_PRODUCT_NAME"));')
    expect(tray).toContain('pub const END_ALL_ITEM: &str = "End all sessions";')
    const product = JSON.parse(source('package.json')).build.productName as string
    expect(product).toBe('AI Code Conductor')
    expect(body).toContain(`**Open ${product}**`)
    expect(body).toContain('**End all sessions**, which asks first')
  })

  it('is on the Machines card and in the README', () => {
    expect(card('machines')).toContain('an **AI Code Conductor** icon in the notification area stays when the app stops answering or closes')
    expect(source('README.md')).toContain('an icon in the notification area stays when the app stops answering or closes')
  })
})

describe('a sign-in link in a private window', () => {
  it('has a tip that says to close the browser\'s other private windows, and the Normal window word', () => {
    const body = tip('tip.sign-in-private-window')!.variants.primary.body
    expect(body).toContain('goes to a **private window** of your default browser')
    expect(body).toContain('**close the others first**')
    expect(source('src/renderer/components/accounts/words.ts')).toContain('export const NORMAL_WINDOW_WORD = \'Normal window\'')
    expect(body).toContain('**Normal window**')
  })

  it('says, in the tip, the two sign-ins that open elsewhere', () => {
    // src/main/account-web/sign-in-link.ts: a Claude account's own address
    // from a sign-in tab on another machine takes that account's window in
    // the app, unless SSO or an account this computer does not hold; and the
    // Feature Guide's known issue for the browser sign-in the CLI opens itself.
    const body = tip('tip.sign-in-private-window')!.variants.primary.body
    expect(body).toContain('In a sign-in tab on another machine, a Claude account\'s own sign-in link opens in that account\'s own window in the app, when this computer holds the account and it does not sign in with SSO.')
    expect(body).toContain('browser sign-in on this computer opens your normal browser on Windows and macOS, because')
    expect(body).toContain('the device sign-in\'s address, clicked in **Accounts**, opens in a private window.')
  })

  it('is in the README\'s Account isolation row, with the account window exception', () => {
    expect(source('README.md')).toContain('A sign-in link the app opens goes to a private window of your default browser, so it does not start from the browser\'s own sign-in (a Claude account\'s own sign-in link in a sign-in tab on another machine opens in that account\'s own window in the app instead, when this computer holds the account and it does not sign in with SSO)')
  })

  it('is on the Accounts card, qualified, with the Normal window word', () => {
    // It names both assistants (the Feature Guide's filter shows a line that
    // names Claude to someone on the other assistant alone only then).
    const accounts = card('accounts')
    // src/main/account-web/sign-in-link.ts (signInLinkFitsAccountWindow): the
    // account's own window only when this computer holds the account and it
    // does not sign in with SSO; an SSO account's link, and the link of an
    // account this computer does not hold, go to a private window.
    expect(accounts).toContain('Most sign-in links open in a **private window** of your default browser: a Claude account\'s own link from a sign-in tab on another machine opens in that account\'s window in the app (when this computer holds the account and it does not sign in with SSO), and a ')
    expect(accounts).toContain(' browser sign-in on Windows and macOS opens your normal browser; where no private window could open, the tab or dialog says **Normal window**, with the reason on hover')
  })

  it('is qualified on the update screen', () => {
    expect(source('src/renderer/onboarding/WhatsNewV2Step.tsx')).toContain('title: \'Sign-in in a private window.\', desc: \'Most sign-in links the app opens go to a private window of your default browser.\'')
  })
})

describe('the lines brought up to date', () => {
  it('No reading since reset and Refresh: the Accounts card and the README', () => {
    expect(card('accounts')).toContain('says **No reading since reset**, with the age of its last reading, never 0%; **Refresh**')
    const readme = source('README.md')
    expect(readme).not.toContain('There is no Refresh')
    expect(readme).not.toContain('a window past its reset reads 0% used')
    expect(readme).toContain('a window past its reset with no newer reading says No reading since reset, with the age of that reading, never 0%, and **Refresh** on it reads that one account now')
  })

  it('the group drag: Tips & Shortcuts and the README', () => {
    expect(card('tips')).toContain('move the session card, saved config or group header with the focus up or down a place in its own list (or drag it there; a group drags by its header, with everything in it)')
    expect(source('README.md')).toContain('(drag a group by its header to move it, and the tab bar follows)')
  })

  it('a newer version raises no finding by itself: the Sentinel tip and card', () => {
    expect(tip('tip.sentinel')!.variants.primary.body).toContain('A newer version raises no warning by itself: the analysis of its release notes says whether it breaks anything.')
    expect(card('sentinel')).toContain('a version newer than the app was tested with raises no finding by itself')
  })

  it('where a Terminal only SSH tab opens: the tip, and the guide on every system', () => {
    const body = tip('tip.terminal-only-ssh')!.variants.primary.body
    // 2.1.3-beta.38 (the remote cutover, ADR-046): no remote sessions setting, so the words below are the cutover's.
    expect(body).toContain('It goes through the session helper on a machine you added on the **Machines** page (a preview, with no setting from 2.1.3-beta.38), in the config\'s remote folder there (your home folder when that folder is not on the machine)')
    // 2.1.3-beta.40 (lane LEG39, PR 6): the app no longer types an After connecting command at a first shell prompt.
    expect(body).not.toContain('types it for you at the first shell prompt')
    expect(knowledge).not.toContain('With the remote sessions preview on (Windows; see The Machines page)')
    expect(knowledge).not.toContain('(Windows; see The Machines page), a Terminal only tab')
    // 2.1.3-beta.40 (lane LEG39, PR 6): the guide says only how the session helper starts it.
    expect(knowledge).toContain('It goes through the session helper on a Linux machine, a Mac or a Windows machine you added and checked (see The Machines page), in the config\'s remote folder')
  })

  it('a throwaway account becomes inactive on its day, with the exceptions: the tip', () => {
    // src/main/throwaway-expiry.ts: never the primary or the last active
    // account of its store, and a running session is left alone.
    expect(tip('tip.accounts-throwaway')!.variants.primary.body).toContain('on the day it says **Free plan** and becomes inactive (never the primary or your last active account; a running session runs on); make it active again in its details and it stays active.')
  })

  it('the freeze the app never comes back from and Compact view: the README', () => {
    const readme = source('README.md')
    expect(readme).toContain('A freeze the app never comes back from is written down while it lasts, and the next start says **Not responding**')
    expect(readme).toContain('**Compact view**, in the bar\'s right-click menu, draws each command button as its symbol alone')
  })
})
