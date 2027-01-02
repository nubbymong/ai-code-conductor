// The banner above a sign-in tab: a re-auth of
// an existing account no longer says "Setting up a new account". Starting
// Claude Code in that tab renews a sign-in that is still valid by itself;
// only one that has truly expired needs /login, and then as the same account.
//
// The tab starts Claude Code itself
// (signInTabStartsClaude asks main to), so no banner tells the user to type
// `claude`: on Windows PowerShell that name could run npm's claude.ps1, which
// the default script policy refuses.
//
// Whose tab it can be is asked of the renderer's provider registry (each
// descriptor's localSignInTab), composed here as the app composes it, so the
// real descriptors answer.
import { describe, it, expect, beforeEach } from 'vitest'
import { signInBannerText, signInTabStartsClaude } from '../../../src/renderer/utils/signInBanner'
import { composeRendererProviders } from '../../../src/renderer/providers'
import { _resetRendererProviderRegistryForTest, registerRendererProvider, getRendererProvider } from '../../../src/renderer/providers/core'
import { claudeDescriptor } from '../../../src/renderer/providers/claude'

const ALL_BANNERS = (): string[] => [
  signInBannerText(false),
  signInBannerText(true),
  signInBannerText(true, { kind: 'duplicate', account: 'a@example.test', profileIds: ['p2'] }),
  signInBannerText(true, { kind: 'wrong-account', signedInAs: 'a@example.test', labelledAs: 'b@example.test' }),
]

describe('signInBannerText', () => {
  it('a new account\'s tab: Claude Code starts in it, and the user signs in or types /login', () => {
    expect(signInBannerText(false)).toBe("Setting up a new account. Claude Code starts in this tab: sign in when it asks, or type /login, and choose the account. We'll detect it automatically.")
  })

  it('a re-auth tab is about this account, not a new one', () => {
    const text = signInBannerText(true)
    expect(text).not.toMatch(/new account/i)
    expect(text).toMatch(/again/)
    expect(text).toMatch(/this same account/)
    // A still-valid sign-in renews by itself: /login only if it asks.
    expect(text).toMatch(/renews by itself/)
    expect(text).toMatch(/if it asks you to sign in, type \/login/i)
  })

  // #928: the tab opened to sign in again closes once it has; a new account's
  // stays, for Claude Code's own first questions.
  it('says that the tab closes by itself, on each tab that does and on no other', () => {
    const [first, ...again] = ALL_BANNERS()
    for (const said of again) expect(said).toMatch(/ This tab closes by itself once you are signed in\.$/)
    expect(first).not.toMatch(/closes/)
  })

  it('plain words: no dashes standing in for punctuation', () => {
    for (const t of [signInBannerText(true), signInBannerText(false)]) expect(t).not.toMatch(/[–—]/)
  })

  // Mutation to prove this can fail: put "Run claude" back in any banner.
  it('no banner asks the user to run claude: every one says Claude Code starts in the tab', () => {
    for (const t of ALL_BANNERS()) {
      expect(t).not.toMatch(/\brun claude\b/i)
      expect(t).toContain('Claude Code starts in this tab: ')
    }
  })
})

// A duplicate is cleared by signing
// this profile in as its own account, never "this same account" (that keeps
// the duplicate); a wrong-account profile by signing in as its label.
describe('signInBannerText with the reason the card gave', () => {
  it('a duplicate: names the shared account and asks for this profile\'s own, not that one', () => {
    const text = signInBannerText(true, { kind: 'duplicate', account: 'shared@example.test', profileIds: ['p2'] })
    expect(text).toContain('shared@example.test')
    expect(text).toMatch(/the account this profile is for/)
    expect(text).toMatch(/not shared@example\.test/)
    expect(text).not.toMatch(/this same account/)
  })

  it('a wrong account: names both and asks for the labelled one', () => {
    const text = signInBannerText(true, { kind: 'wrong-account', signedInAs: 'other@example.test', labelledAs: 'mine@example.test' })
    expect(text).toMatch(/labelled mine@example\.test/)
    expect(text).toMatch(/signed in as other@example\.test/)
    expect(text).toMatch(/choose mine@example\.test/)
    expect(text).not.toMatch(/this same account/)
  })

  it('no dashes standing in for punctuation in either', () => {
    for (const t of [
      signInBannerText(true, { kind: 'duplicate', account: 'a@example.test', profileIds: ['p2'] }),
      signInBannerText(true, { kind: 'wrong-account', signedInAs: 'a@example.test', labelledAs: 'b@example.test' }),
    ]) expect(t).not.toMatch(/[\u2013\u2014]/)
  })
})

// The banner is true only because the spawn asks main to start Claude Code:
// these are the tabs that ask (TerminalView's localAccountSignIn).
describe('signInTabStartsClaude', () => {
  // As useAddAccount and useReauthAccount make them.
  const addAccountTab = { needsLogin: true, shellOnly: true, sessionType: 'local', provider: 'claude' }

  beforeEach(() => {
    _resetRendererProviderRegistryForTest()
    composeRendererProviders()
  })

  it('the add-account and re-auth tabs ask main to start Claude Code', () => {
    expect(signInTabStartsClaude(addAccountTab)).toBe(true)
    expect(signInTabStartsClaude({ ...addAccountTab, provider: undefined })).toBe(true)
  })

  it('once the account is detected (needsLogin cleared), a Restart opens a plain shell', () => {
    expect(signInTabStartsClaude({ ...addAccountTab, needsLogin: false })).toBe(false)
    expect(signInTabStartsClaude({ ...addAccountTab, needsLogin: undefined })).toBe(false)
  })

  it('never a terminal tab, a Claude tab, an SSH tab or a sign-in on another machine', () => {
    expect(signInTabStartsClaude({ shellOnly: true, sessionType: 'local', provider: 'claude' })).toBe(false)
    expect(signInTabStartsClaude({ ...addAccountTab, shellOnly: false })).toBe(false)
    expect(signInTabStartsClaude({ ...addAccountTab, sessionType: 'ssh' })).toBe(false)
    expect(signInTabStartsClaude({ ...addAccountTab, remoteAccountSignIn: true })).toBe(false)
    expect(signInTabStartsClaude({ ...addAccountTab, provider: 'codex' })).toBe(false)
    expect(signInTabStartsClaude({ ...addAccountTab, provider: 'not-a-provider' })).toBe(false)
    expect(signInTabStartsClaude(undefined)).toBe(false)
    expect(signInTabStartsClaude(null)).toBe(false)
  })

  // The answer is the descriptor's, not a name in the rule: the Claude
  // descriptor says so, the other does not, and a registry that holds no
  // descriptor for the tab's provider asks for nothing.
  it('the provider registry decides: only a descriptor that says its accounts sign in in such a tab', () => {
    expect(getRendererProvider('claude').localSignInTab).toBe(true)
    expect(getRendererProvider('codex').localSignInTab).toBeUndefined()
    _resetRendererProviderRegistryForTest()
    expect(signInTabStartsClaude(addAccountTab)).toBe(false)
    expect(signInTabStartsClaude({ ...addAccountTab, provider: undefined })).toBe(false)
    registerRendererProvider({ ...claudeDescriptor, localSignInTab: undefined })
    expect(signInTabStartsClaude(addAccountTab)).toBe(false)
  })
})
