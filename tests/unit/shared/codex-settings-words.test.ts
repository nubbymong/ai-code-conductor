/**
 * 2.1.3-beta.42 (#846, #866): the words about the user's own Codex settings, and
 * the release's sweep of the pages a user reads. Each sentence here is one the
 * code keeps; the settings part itself is tested with the code it describes.
 */
import { describe, it, expect } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { trainingSteps } from '../../../src/renderer/training-steps'
import { changelog } from '../../../src/renderer/changelog'
import { codexDescriptor } from '../../../src/renderer/providers/codex'
import { sandboxFor } from '../../../src/main/providers/codex/permissions'
import type { CodexPermissionsPreset } from '../../../src/shared/types'

const root = path.join(__dirname, '../../..')
const doc = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8').replace(/\s+/g, ' ')
const body = (id: string): string => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)?.body ?? ''
const tip = (id: string): string => TIPS_LIBRARY.find((t) => t.id === id)?.variants.primary.body ?? ''
const card = (id: string): string => JSON.stringify(trainingSteps.find((s) => s.id === id) ?? {})

describe('the Feature Guide on your own Codex settings', () => {
  it('says how a key follows your file again, and that a running tab keeps what it has', () => {
    const codex = body('codex')
    expect(codex).toContain("To have a key follow your file again, give it in the account's file the value your file has now")
    expect(codex).toContain('A tab that is already running keeps what it started with: Restart it to take up a change.')
  })

  it('says why hooks stay out, and that the runs that read no config.toml get none of them', () => {
    const codex = body('codex')
    expect(codex).toContain('hooks (programs that run by themselves), profiles')
    expect(codex).toContain("A code review, Sentinel's analysis and an Insights report do not read config.toml, so none of these settings apply to them.")
    expect(codex).toContain("On a machine you added, the account there uses that machine's own AGENTS.md")
  })

  it('names the switch where the Accounts page is told', () => {
    expect(body('accounts')).toContain('the switch Use the tools from your own Codex settings')
  })

  it('says, for Claude Code only, what a conversation under another organization costs', () => {
    expect(body('accounts')).toContain("When a Claude Code conversation goes on under an account of another organization, Claude Code says it can't use thinking from another organization; the next replies may be slower and use more tokens, and nothing is lost.")
  })
})

describe('the rights sentence names every choice that has the workspace-write sandbox', () => {
  // The choices and their sandbox are read from the code, so a new one of the same sandbox turns this red.
  const names = codexDescriptor.configForm!.permissions
    .filter((row) => row.value !== 'default' && sandboxFor(row.value as CodexPermissionsPreset) === 'workspace-write')
    .map((row) => row.label)
  const sentence = (text: string): string => text.replace(/\s+/g, ' ').split(/(?<=\.) /).find((s) => s.includes('sandbox_workspace_write')) ?? ''

  it.each([
    ['the Feature Guide', (): string => APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join(' ')],
    ['the User Guide', (): string => doc('docs/USER_GUIDE.md')],
    ['the release notes', (): string => changelog.find((e) => e.version === '2.1.3-beta.42')!.changes.map((c) => c.description).join(' ')],
  ])('%s', (_where, text) => {
    const rights = sentence(text())
    expect(names.length).toBeGreaterThan(1)
    for (const name of names) expect(rights, name).toMatch(new RegExp(`\\b${name}\\b`))
  })
})

describe('the known issues of this release', () => {
  const issues = body('known-issues')

  it('hooks of your own settings, with the way round: the account folder is under codex-realms', () => {
    expect(issues).toContain('Hooks in your own Codex settings')
    expect(issues).toContain('under codex-realms in')
    // The easy way to an account's folder: its log folder is opened from Settings, and config.toml is one up.
    const hooks = issues.split('\n').find((line) => line.startsWith('Hooks in your own Codex settings')) ?? ''
    expect(hooks).toContain('Settings, General, App log')
    expect(hooks).toContain('one folder up')
    // Tool connections and notify do come along, and AGENTS.md reaches the account: neither is an issue.
    expect(issues).not.toMatch(/MCP servers, hooks and notify/)
    expect(issues).not.toMatch(/AGENTS\.md does not reach/)
  })

  it('saved tool results on another machine (#862): a Mac or Windows machine with the way round, a Linux one mended', () => {
    expect(issues).toContain('On a Mac or a Windows machine, in a Claude Code tab on an account you added, Claude Code may ask before an agent works with its own saved tool results')
    // Allowing the folder, as the question offers, does not spare a later session (the real-CLI test), so no such way round is told.
    expect(issues).toContain('saved tool results, in auto mode too. Workaround: answer Yes when it asks. On a Linux machine')
    expect(issues).not.toContain('always allow access')
    expect(issues).toContain('On a Linux machine the app gives that account\'s folder a name Claude Code takes as its own')
    // It can still ask there, and the issue says where: a name that is taken already, and a session kept from before.
    expect(issues).toContain('so it does not ask for this there (unless that account\'s folder there already holds something else named .claude)')
    expect(issues).toContain('a session kept there from before can ask until it is restarted')
  })

  it('a tab kept through the update: its mode reads Not known, and no issue says a question open then is not raised again (#871)', () => {
    expect(issues).toContain('A Codex session kept through that update also reads Not known for its mode')
    // A question on the screen of a session taken over raises Needs you (attention-screen.test.ts).
    expect(issues).not.toContain('does not raise Needs you again')
    expect(issues).not.toContain('look at each tab once after the update')
  })

  it('going back to an earlier version', () => {
    expect(issues).toContain('Going back to an earlier version:')
    expect(issues).toContain('your Claude Code accounts still work')
  })

  it('a session kept from an earlier version shows no copy of its limits until it is restarted', () => {
    expect(issues).toContain('A session a machine kept from an earlier version shows no copy of its usage limits until it is restarted')
  })

  it('a dropped link without Persistent is waited for about 95 seconds, as the release notes say', () => {
    for (const s of APP_KNOWLEDGE_SECTIONS) expect(s.body, s.id).not.toMatch(/(connection|link) (returns|comes back|drops).{0,20}within two minutes/)
    expect(card('session-options')).not.toContain('within two minutes')
    // The guided tour is a component: its words are read from its source.
    const tour = doc('src/renderer/components/GuidedTour.tsx')
    expect(tour).not.toContain('within two minutes')
    expect(tour).toContain('a dropped link returns within about 95 seconds')
  })
})

describe('the pages a user reads are true of this release', () => {
  it('a Mac takes pictures: no page says it does not', () => {
    for (const text of [body('remote-sessions'), tip('tip.remote-add-mac'), doc('README.md'), ...TIPS_LIBRARY.map((t) => t.variants.primary.body ?? '')]) {
      expect(text).not.toMatch(/image paste and code reviews are not available/i)
    }
    expect(card('snap')).toContain('a Linux machine, a Mac or a Windows machine')
  })

  it('a Codex session on another machine shows its credits', () => {
    expect(tip('tip.codex-credits')).not.toContain('shows none yet')
  })

  it('the tip names what reaches an added account, and its switch', () => {
    const t = TIPS_LIBRARY.find((x) => x.id === 'tip.codex-own-settings')
    expect(t?.provider).toBe('codex')
    expect(t?.variants.primary.body).toContain('Use the tools from your own Codex settings')
    expect(t?.variants.primary.body).toContain('a token written in your settings is copied with it')
    expect(t?.variants.primary.body).toContain('from its next start, except a tool you changed there')
  })

  it('the privacy page does not say every file stays on this computer, and lists claude.ai and your machines', () => {
    const privacy = doc('PRIVACY.md')
    expect(privacy).not.toContain('Every file the app creates stays on your computer')
    expect(privacy).not.toContain('a session, an agent, a code review')
    expect(privacy).toContain('| `claude.ai`, and the sign-in pages it sends you to |')
    expect(privacy).toContain('| The machines you add, over SSH, and one ping')
    expect(privacy).toContain("On a machine you added, the app writes in its own folders there")
    expect(body('privacy')).not.toContain('Everything stays on your machine')
    // On another machine the override file is not used, and on Windows both folders are chosen in Setup.
    expect(privacy).toContain('not an `AGENTS.override.md` there')
    expect(privacy).toContain('you choose in Setup on Windows, or at first run on a Mac or Linux')
  })

  it('the README and the User Guide say the same of your own settings', () => {
    expect(doc('README.md')).toContain('Your own Codex settings (`config.toml`) and your `AGENTS.md` reach each account you add')
    expect(doc('README.md')).toContain('is not offered the review')
    const guide = doc('docs/USER_GUIDE.md')
    expect(guide).toContain('### Your own Codex settings and instructions')
    expect(guide).toContain('**Hooks in your own Codex settings do not run in an account you added.**')
    expect(guide).not.toContain('or the newest one in the folder when none was named yet')
  })
})
