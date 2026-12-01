// @vitest-environment jsdom
// P3.15 round 1 (a review nit): a tip about one operating system is offered
// only there. A tip may name its platforms; the tip store offers it only when
// the app runs on one of them (and a tip that names none, everywhere).
import { describe, it, expect, afterEach } from 'vitest'
import { TIPS_LIBRARY, resolveBody, resolveFocusHint } from '../../../src/renderer/tips-library'
import { countUnseenTips, type UsageTracking } from '../../../src/renderer/stores/tipsStore'
import type { TipPlatform } from '../../../src/renderer/tips-library'

const w = window as unknown as { electronPlatform?: string }
const before = w.electronPlatform
afterEach(() => { w.electronPlatform = before })

/** Every feature any tip requires, done: every tip's content resolves. */
const used = { firstSeenAt: 1, lastUsedAt: 1, count: 1 }
const allDone: UsageTracking = {
  features: Object.fromEntries(TIPS_LIBRARY.flatMap((t) => t.requires ?? []).map((f) => [f, used])),
  tipsShown: {},
  tipsDismissed: {},
  tipsActed: {},
}
/** Whether a tip's content resolves for `allDone` (its requires and excludes). */
const resolves = (t: (typeof TIPS_LIBRARY)[number]): boolean => {
  const done = allDone.features
  if (t.excludes?.some((f) => !!done[f])) return !!t.variants.postUse
  return (t.requires ?? []).every((f) => !!done[f])
}
/** The tips the store should offer on platform `p`. */
const offered = (p: TipPlatform) => TIPS_LIBRARY.filter((t) => resolves(t) && (!t.platforms || t.platforms.includes(p))).length

describe('tips for one operating system', () => {
  it('there is at least one, and each names real platforms', () => {
    const named = TIPS_LIBRARY.filter((t) => t.platforms)
    expect(named.length).toBeGreaterThan(0)
    for (const t of named) {
      expect(t.platforms!.length, t.id).toBeGreaterThan(0)
      for (const p of t.platforms!) expect(['win32', 'darwin', 'linux'], t.id).toContain(p)
    }
  })

  it('is offered only on its platforms', () => {
    w.electronPlatform = 'win32'
    const win = countUnseenTips(allDone)
    w.electronPlatform = 'darwin'
    const mac = countUnseenTips(allDone)
    w.electronPlatform = 'linux'
    const linux = countUnseenTips(allDone)
    expect(win).toBe(offered('win32'))
    expect(mac).toBe(offered('darwin'))
    expect(linux).toBe(offered('linux'))
    expect(mac).toBeLessThan(win)
  })
})

// The resources folder is the user's choice at first-run setup (and since
// 2.1.3-beta.22 the settings follow it, aicc_planning#452), and a new install
// on macOS defaults to AI Code Conductor, not the old Claude Conductor: a Mac
// tip that names one fixed folder is wrong for both. The Windows variants
// already say this.
describe('the macOS tips that name the resources folder', () => {
  // Mutation to prove this can fail: put back either bodyMac's fixed
  // `~/Library/Application Support/Claude Conductor/resources/` path.
  it('say it is your resources folder, and name the new-install folder before the upgraded one', () => {
    for (const id of ['tip.transparency.resources-folder', 'tip.transparency.credential-storage']) {
      const mac = TIPS_LIBRARY.find((t) => t.id === id)!.variants.primary.bodyMac!
      expect(mac, id).toContain('under your resources folder')
      expect(mac, id).toContain('~/Library/Application Support/AI Code Conductor/resources/')
      expect(mac, id).toContain('on a new install, `.../Claude Conductor/...` if you upgraded')
    }
  })
})

// The tip about removing the app is two tips, not one with a Windows variant:
// resolveBody and resolveFocusHint treat every system that is not a Mac as
// Windows once a tip sets bodyWin or focusHintWin, so a single tip with a
// Windows variant showed the Windows uninstaller to a Linux user, and its one
// summary line said "uninstalling" on a Mac and Linux, which have no uninstaller.
describe('the tip about removing the app, on each system', () => {
  // Mutation to prove this can fail: fold the two tips back into one with a
  // bodyWin and a focusHintWin, or drop `platforms` from either: the Linux case
  // then reads the Windows text (or two tips show on one system).
  const REMOVING = TIPS_LIBRARY.filter((t) => t.id.startsWith('tip.removing-the-app'))
  /** What a user on `p` is shown: the tips offered there, with the text TipCard resolves. */
  const shownOn = (p: TipPlatform) =>
    REMOVING.filter((t) => !t.platforms || t.platforms.includes(p)).map((t) => {
      const c = t.variants.primary
      return { id: t.id, shortText: c.shortText, body: resolveBody(c, p === 'darwin'), focus: resolveFocusHint(c, p === 'darwin') ?? '' }
    })

  it('shows exactly one tip on each system', () => {
    for (const p of ['win32', 'darwin', 'linux'] as const) expect(shownOn(p).length, p).toBe(1)
  })

  it('Windows reads the uninstaller\'s Your data page, and says nothing of Mac or Linux folders', () => {
    const [t] = shownOn('win32')
    expect(t.shortText).toBe('Uninstalling asks whether to keep your data')
    expect(t.body).toContain('The Windows uninstaller\'s second page, **Your data**')
    expect(t.body).not.toContain('~/')
    expect(t.focus).toBe('Windows Settings -- Apps, then Uninstall')
  })

  it('Linux reads the Linux folders, never the Windows uninstaller', () => {
    const [t] = shownOn('linux')
    expect(t.shortText).toBe('What removing the app leaves behind')
    expect(t.body).toContain('A Linux install has no uninstaller')
    expect(t.body).toContain('~/.ai-code-conductor')
    expect(t.body).toContain('~/.config/claude-conductor')
    expect(t.body).not.toContain('Windows')
    expect(t.body).not.toContain('Library/Application Support')
    expect(t.focus).toBe('Delete the folders by hand, in a file manager or a terminal')
    expect(t.focus).not.toContain('Windows')
  })

  it('a Mac reads the Library folders, never the Windows uninstaller or the Linux folder', () => {
    const [t] = shownOn('darwin')
    expect(t.shortText).toBe('What removing the app leaves behind')
    expect(t.body).toContain('A Mac has no uninstaller')
    expect(t.body).toContain('~/Library/Application Support/AI Code Conductor')
    expect(t.body).not.toContain('Windows')
    expect(t.body).not.toContain('~/.config/claude-conductor')
    expect(t.focus).toContain('Finder')
  })
})
