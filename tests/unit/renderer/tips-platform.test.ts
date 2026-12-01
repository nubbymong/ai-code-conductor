// @vitest-environment jsdom
// P3.15 round 1 (a review nit): a tip about one operating system is offered
// only there. A tip may name its platforms; the tip store offers it only when
// the app runs on one of them (and a tip that names none, everywhere).
import { describe, it, expect, afterEach, vi } from 'vitest'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { TIPS_LIBRARY, resolveBody, resolveFocusHint } from '../../../src/renderer/tips-library'
import { countUnseenTips, useTipsStore, type UsageTracking } from '../../../src/renderer/stores/tipsStore'
import type { TipContent, TipPlatform } from '../../../src/renderer/tips-library'

// The tip card stamps the tip it shows; nothing here may write config.
vi.mock('../../../src/renderer/utils/config-saver', () => ({ saveConfigNow: vi.fn() }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const { default: TipCard } = await import('../../../src/renderer/components/TipCard')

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
// its short text and title differ by system too, and a platform variant
// replaces only the body and the focus hint. One tip with a Windows variant
// once showed the Windows uninstaller to a Linux user (until
// aicc_planning#477 the Windows text went to every system but a Mac), and its
// one summary line said "uninstalling" on a Mac and Linux, which have no
// uninstaller.
describe('the tip about removing the app, on each system', () => {
  // Mutation to prove this can fail: fold the two tips back into one with a
  // bodyWin and a focusHintWin, or drop `platforms` from either: the Linux case
  // then reads the Windows short text (or two tips show on one system).
  const REMOVING = TIPS_LIBRARY.filter((t) => t.id.startsWith('tip.removing-the-app'))
  /** What a user on `p` is shown: the tips offered there, with the text TipCard resolves. */
  const shownOn = (p: TipPlatform) =>
    REMOVING.filter((t) => !t.platforms || t.platforms.includes(p)).map((t) => {
      const c = t.variants.primary
      return { id: t.id, shortText: c.shortText, body: resolveBody(c, p), focus: resolveFocusHint(c, p) ?? '' }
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

// aicc_planning#477: resolveBody and resolveFocusHint gave every system that
// was not a Mac the Windows text, and TipCard passed them only whether it ran
// on a Mac. On Linux the Credential Storage tip said passwords were protected
// by Windows DPAPI, and the Resources Folder tip gave a %LOCALAPPDATA% path.
// The Windows text now goes to Windows alone, and `body` is the Linux text.
const SYSTEMS = ['linux', 'win32', 'darwin'] as const

describe('the platform rule, on a tip with text for every system', () => {
  // Mutation to prove this can fail: give resolveBody alone, or
  // resolveFocusHint alone, back the old rule (the Windows text on every
  // system that is not a Mac). No tip in the library sets focusHintWin today,
  // so this made-up tip is the only check that catches the second.
  const ALL: TipContent = {
    shortText: 'Short text',
    title: 'Title',
    body: 'Plain body',
    bodyMac: 'Mac body',
    bodyWin: 'Windows body',
    focusHint: 'Plain hint',
    focusHintMac: 'Mac hint',
    focusHintWin: 'Windows hint',
  }

  const CASES: { system: string; platform: string | undefined; body: string; hint: string }[] = [
    { system: 'Windows', platform: 'win32', body: 'Windows body', hint: 'Windows hint' },
    { system: 'A Mac', platform: 'darwin', body: 'Mac body', hint: 'Mac hint' },
    { system: 'Linux', platform: 'linux', body: 'Plain body', hint: 'Plain hint' },
    { system: 'A system the app does not know', platform: 'freebsd', body: 'Plain body', hint: 'Plain hint' },
    { system: 'No platform at all', platform: undefined, body: 'Plain body', hint: 'Plain hint' },
  ]
  for (const { system, platform, body, hint } of CASES) {
    it(`${system} reads its own body and focus hint`, () => {
      expect(resolveBody(ALL, platform)).toBe(body)
      expect(resolveFocusHint(ALL, platform)).toBe(hint)
    })
  }
})

describe('every tip, resolved as TipCard resolves it on each system', () => {
  // Mutation to prove this can fail: give resolveBody back the old rule, the
  // Windows text on every system that is not a Mac. (No tip sets focusHintWin
  // today, so the focus hint checks here cannot catch that rule in
  // resolveFocusHint: the made-up tip above does.)
  /** Every variant of every tip offered on `p`, with the text shown there. */
  const shownOn = (p: TipPlatform) =>
    TIPS_LIBRARY.filter((t) => !t.platforms || t.platforms.includes(p)).flatMap((t) =>
      (Object.entries(t.variants) as [string, TipContent | undefined][])
        .filter((e): e is [string, TipContent] => !!e[1])
        .map(([variant, c]) => ({ id: `${t.id} (${variant})`, c, body: resolveBody(c, p), focus: resolveFocusHint(c, p) })),
    )
  /** Text only ever true on Windows: an environment variable such as
   *  %LOCALAPPDATA%, a drive letter such as C:\, or a backslash between two
   *  parts of a path (resources\CONFIG). A lone backslash, such as a markdown
   *  escape, is not Windows text. */
  const WINDOWS_ONLY = [/%[A-Za-z_]+%/, /\b[A-Za-z]:\\/, /\w\\\w/]

  it('the Windows-only check catches each kind of Windows text, and not a lone backslash', () => {
    const caught = (s: string) => WINDOWS_ONLY.some((re) => re.test(s))
    expect(caught('open %LOCALAPPDATA% first')).toBe(true)
    expect(caught('the folder C:\\Users')).toBe(true)
    expect(caught('`...\\AI Code Conductor\\resources\\CONFIG\\`')).toBe(true)
    expect(caught('a literal \\*star\\* in markdown')).toBe(false)
    expect(caught('`~/.ai-code-conductor/data/resources/`')).toBe(false)
  })

  it('there are tips with Windows text, so the checks below have something to catch', () => {
    const win = TIPS_LIBRARY.filter((t) => Object.values(t.variants).some((c) => c?.bodyWin || c?.focusHintWin))
    const onLinux = win.filter((t) => !t.platforms || t.platforms.includes('linux')).map((t) => t.id)
    expect(onLinux).toEqual(expect.arrayContaining(['tip.transparency.credential-storage', 'tip.transparency.resources-folder']))
  })

  it('Linux is never shown a tip\'s Windows or Mac text', () => {
    for (const { id, c, body, focus } of shownOn('linux')) {
      expect(body, id).toBe(c.body)
      expect(focus, id).toBe(c.focusHint)
    }
  })

  it('Windows is shown each tip\'s Windows text, and a Mac its Mac text', () => {
    for (const { id, c, body, focus } of shownOn('win32')) {
      expect(body, id).toBe(c.bodyWin ?? c.body)
      expect(focus, id).toBe(c.focusHintWin ?? c.focusHint)
    }
    for (const { id, c, body, focus } of shownOn('darwin')) {
      expect(body, id).toBe(c.bodyMac ?? c.body)
      expect(focus, id).toBe(c.focusHintMac ?? c.focusHint)
    }
  })

  it('no tip shows Windows-only text on Linux or a Mac', () => {
    for (const p of SYSTEMS.filter((s) => s !== 'win32')) {
      for (const { id, body, focus } of shownOn(p)) {
        for (const re of WINDOWS_ONLY) {
          expect(body, `${p} ${id}`).not.toMatch(re)
          expect(focus ?? '', `${p} ${id}`).not.toMatch(re)
        }
      }
    }
  })
})

describe('the two transparency tips, read on Linux', () => {
  // Mutation to prove this can fail: put back either tip's old `body`, which
  // named DPAPI for Windows, or gave no Linux folder.
  const linux = (id: string) => resolveBody(TIPS_LIBRARY.find((t) => t.id === id)!.variants.primary, 'linux')

  it('Credential Storage names the Linux keyring and folder, never DPAPI or Keychain', () => {
    const body = linux('tip.transparency.credential-storage')
    expect(body).toContain('libsecret')
    expect(body).toContain('KWallet')
    expect(body).toContain('`~/.ai-code-conductor/data/resources/CONFIG/` on a new install')
    expect(body).not.toContain('DPAPI')
    expect(body).not.toContain('Windows')
    expect(body).not.toContain('Keychain')
  })

  it('Resources Folder names the Linux folders, for a new install and an upgrade', () => {
    const body = linux('tip.transparency.resources-folder')
    expect(body).toContain('`~/.ai-code-conductor/data/resources/` on a new install, `~/.claude-conductor/data/resources/` if you upgraded')
    expect(body).not.toContain('LOCALAPPDATA')
    expect(body).not.toContain('Library/Application Support')
    expect(body).not.toContain('DPAPI')
    expect(body).not.toContain('Keychain')
  })
})

// What the Credential Storage tip says about the stored values must match
// the code on every system. credential-store.ts keeps SSH and sudo passwords
// and the secret arguments in CONFIG/ssh-credentials.json, as plain base64
// with no prefix; the GitHub tokens are kept in CONFIG/github-config.json
// (auth-profile-store.ts). The app encrypts no other account tokens.
describe('Credential Storage, read on each system', () => {
  // Mutation to prove this can fail: put back "with an `enc:` prefix" in
  // bodyMac or bodyWin, or put back any variant's old text, which named
  // ssh-credentials.json as the home of "SSH passwords and OAuth account
  // tokens".
  const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.transparency.credential-storage')!.variants.primary

  it('never claims a prefix the app does not write', () => {
    for (const p of SYSTEMS) expect(resolveBody(tip, p), p).not.toContain('enc:')
  })

  it('names the file each kind of secret is kept in', () => {
    for (const p of SYSTEMS) {
      const body = resolveBody(tip, p)
      expect(body, p).toContain('the passwords and secret arguments in `ssh-credentials.json`')
      expect(body, p).toContain('the GitHub tokens in `github-config.json`')
      expect(body, p).not.toContain('OAuth account tokens')
    }
  })
})

// What the Resources Folder tip lists must match the folders the app makes
// there, on every system. Nothing writes a logs folder inside the resources
// folder: the old file logs lived in the data folder and are deleted
// (logs-wipe.ts), and the Logs page's index is transcripts.db in the data
// folder (index.ts), which holds resources by default (data-paths.ts). The
// encrypted notes are in secret_notes (notes-handlers.ts), and the app makes
// more folders there than the tip lists, so the list says it is not complete.
describe('the Resources Folder tip, read on each system', () => {
  // Mutation to prove this can fail: put back any variant's old text, which
  // listed a `logs` folder of per-session JSONL logs, left out secret_notes,
  // and said the app stores everything in the resources folder.
  const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.transparency.resources-folder')!.variants.primary

  it('lists no logs folder, and says where the Logs page\'s index is kept', () => {
    for (const p of SYSTEMS) {
      const body = resolveBody(tip, p)
      expect(body, p).not.toMatch(/`logs[/\\]`/)
      expect(body, p).not.toContain('JSONL')
      expect(body, p).toContain('kept outside it, in `transcripts.db` in the app\'s data folder')
    }
  })

  it('names the folder the encrypted notes are kept in', () => {
    for (const p of SYSTEMS) expect(resolveBody(tip, p), p).toMatch(/`secret_notes[/\\]` -- your notes; each note's text is encrypted/)
  })

  it('does not claim to list everything the app keeps there', () => {
    expect(tip.shortText).not.toContain('everything')
    for (const p of SYSTEMS) {
      const body = resolveBody(tip, p)
      expect(body, p).toContain('Inside it, among others:')
      expect(body, p).not.toContain('everything')
    }
  })
})

describe('the Notes tip, read on Linux', () => {
  // Mutation to prove this can fail: put back tip.notes' old body, which named
  // only DPAPI and Keychain, and said the renderer never sees a note's text
  // (the note dialog shows it while the note is open).
  const body = resolveBody(TIPS_LIBRARY.find((t) => t.id === 'tip.notes')!.variants.primary, 'linux')

  it('names the Linux keyring', () => {
    expect(body).toContain('libsecret')
    expect(body).toContain('KWallet')
  })

  it('says when a note\'s text reaches the app window', () => {
    expect(body).toContain('a note\'s text reaches the app window only while you have that note open')
    expect(body).not.toContain('never sees plaintext')
  })
})

describe('the tip card shows the text for the system it runs on', () => {
  // Mutation to prove this can fail: have TipCard pass resolveBody whether it
  // runs on a Mac (a true or false) instead of the platform.
  const EMPTY: UsageTracking = { features: {}, tipsShown: {}, tipsDismissed: {}, tipsActed: {} }
  /** The card's text with `id` showing on platform `p`. */
  const cardText = (p: TipPlatform, id: string): string => {
    w.electronPlatform = p
    useTipsStore.setState({ tracking: EMPTY, currentTipId: id, silencedUntilRestart: false, isLoaded: true })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    act(() => { root.render(React.createElement(TipCard, { onClose: () => {} })) })
    const text = host.textContent ?? ''
    act(() => { root.unmount() })
    host.remove()
    return text
  }

  it('Credential Storage reads DPAPI on Windows, Keychain on a Mac, and the keyring on Linux', () => {
    const id = 'tip.transparency.credential-storage'
    expect(cardText('win32', id)).toContain('Windows DPAPI')
    expect(cardText('darwin', id)).toContain('Keychain')
    const linux = cardText('linux', id)
    expect(linux).toContain('libsecret')
    expect(linux).not.toContain('DPAPI')
    expect(linux).not.toContain('LOCALAPPDATA')
  })

  it('Resources Folder gives each system its own folder', () => {
    const id = 'tip.transparency.resources-folder'
    expect(cardText('win32', id)).toContain('%LOCALAPPDATA%')
    expect(cardText('darwin', id)).toContain('~/Library/Application Support/AI Code Conductor/resources/')
    const linux = cardText('linux', id)
    expect(linux).toContain('~/.ai-code-conductor/data/resources/')
    expect(linux).not.toContain('LOCALAPPDATA')
  })
})
