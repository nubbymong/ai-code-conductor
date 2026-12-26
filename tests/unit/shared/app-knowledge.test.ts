/**
 * The rules `app-knowledge.ts` states about itself, enforced.
 *
 * This file is the SINGLE SOURCE for two user-facing surfaces: the in-app
 * Feature Guide, and the documentation folder the Ask Conductor session is
 * launched in. So its contents are read by users and pasted into a Claude
 * session's context, and its header lays down rules accordingly: user
 * documentation only, no internal paths, no build secrets, no architecture
 * internals, no em dashes. None of that was checked by anything.
 */
import { describe, it, expect, vi } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { APP_NAME } from '../../../src/shared/app-name'
import { REVIEW_TIMEOUT_MS, TIMEOUT_SECONDS_MIN, TIMEOUT_SECONDS_MAX } from '../../../src/main/review-request'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { trainingSteps } from '../../../src/renderer/training-steps'
import { changelog } from '../../../src/renderer/changelog'
import { AGENT_TOOL_ROWS } from '../../../src/main/conductor-tools-groups'
import { CODEX_PREALLOWED_TOOLS } from '../../../src/main/providers/codex/session-flags'
import { codexModelOptions, codexNewConfigModel } from '../../../src/renderer/codex-models'
import type { ModelRegistry } from '../../../src/shared/model-registry'
import { TERMINAL_SCROLLBACK_LINES } from '../../../src/shared/terminal-scrollback'
import { REMOTE_ROUTE_POINTS } from '../../../src/shared/remote-machines'
import registryJson from '../../../resources/model-registry.json'
import { escapeRegExp } from '../../helpers/escape-regexp'
import { claudeExtraArgsProblem, CLAUDE_ALLOWED } from '../../../src/shared/extra-args'
import { claudeExtraArgsMarks, claudeTabArgMarks, BYPASS_IN_CYCLE_WARNING } from '../../../src/shared/extra-args-marks'
import { readClaudeScreenWhy } from '../../../src/shared/claude-screen'
import { PROGRAM_COPY_GESTURE_MS, PROGRAM_COPY_MAX_BYTES } from '../../../src/shared/program-clipboard'
import { PICTURE_ROWS } from '../../../src/shared/picture-words'
import { HELPER_CODEX_NO_PLACEHOLDER_NOTE } from '../../../src/main/paste/helper-route'
import { PARTNER_NOT_TYPED } from '../../../src/renderer/lib/tab-toast-words'
import { CODEX_ANALYSIS_QUIET_FROM } from '../../../src/main/providers/codex/cli-runner'
import { DEV_CHANNELS_WARNING } from './claude-screens'

describe('app knowledge is publishable', () => {
  it('has unique, stable-looking ids and a title and body for every section', () => {
    const ids = APP_KNOWLEDGE_SECTIONS.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const s of APP_KNOWLEDGE_SECTIONS) {
      expect(s.id, `${s.id} id shape`).toMatch(/^[a-z][a-z0-9-]*$/)
      expect(s.title.trim().length, `${s.id} has a title`).toBeGreaterThan(0)
      expect(s.body.trim().length, `${s.id} has a body`).toBeGreaterThan(80)
    }
  })

  it('uses no em dashes', () => {
    // The file's own rule. They read badly in the terminal-rendered Feature
    // Guide and this text is public-facing.
    for (const s of APP_KNOWLEDGE_SECTIONS) {
      expect(`${s.title} ${s.body}`, `${s.id} em dash`).not.toMatch(/—/)
    }
  })

  it('leaks no absolute or personal paths', () => {
    // A Windows drive path, a POSIX absolute path or a home reference here
    // would be one developer's machine, shipped to every user and pasted into
    // an agent's context.
    //
    // Checked by SEGMENT as well as by separator, because a Windows path
    // pasted into a JS string loses its backslashes to escape processing:
    // 'C:\Users\you' is the four characters C, :, U... at runtime. Matching
    // only on a separator misses exactly the mistake someone would make.
    for (const s of APP_KNOWLEDGE_SECTIONS) {
      const text = `${s.title} ${s.body}`
      expect(text, `${s.id} drive path`).not.toMatch(/[A-Za-z]:[\\/]/)
      expect(text, `${s.id} mangled drive path`).not.toMatch(/\b[A-Za-z]:[\\/]?(Users|home|Documents)/i)
      expect(text, `${s.id} home path`).not.toMatch(/(^|\s)~[\\/]/)
      expect(text, `${s.id} users path`).not.toMatch(/[\\/](home|Users)[\\/]/)
      expect(text, `${s.id} windows profile dir`).not.toMatch(/AppData|Roaming|ProgramData/i)
      // A generic POSIX absolute path, which the checks above do not cover.
      // Two segments minimum, so the slash commands this text legitimately
      // names (/config) are not false positives.
      expect(text, `${s.id} posix absolute path`).not.toMatch(/(^|\s)\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+/)
    }
  })

  it('names no source files or internal modules', () => {
    // "architecture internals" in practice means naming the code. A user
    // cannot act on `src/main/…`, and Ask Conductor quoting it is worse.
    for (const s of APP_KNOWLEDGE_SECTIONS) {
      const text = `${s.title} ${s.body}`
      expect(text, `${s.id} source path`).not.toMatch(/\bsrc\//)
      expect(text, `${s.id} source file`).not.toMatch(/\.tsx?\b/)
    }
  })

  it('carries no "not affiliated with Anthropic" line (#383)', () => {
    // Owner call 2026-08-22: the disclaimer is gone from the app and docs, and
    // this text is pasted into the Ask Conductor session, so it must not keep
    // repeating it from there.
    for (const s of APP_KNOWLEDGE_SECTIONS) {
      expect(`${s.title} ${s.body}`, `${s.id} affiliation line`).not.toMatch(/affiliated|endorsed by/i)
    }
  })

  it('explains which settings file wins, and that a running session keeps its own', () => {
    // The concept behind #314: a setting that appears to do nothing is
    // usually being overridden, and a change never reaches a session that is
    // already running. Both have to be findable by asking in plain English.
    const section = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'settings-scope')
    expect(section, 'settings-scope section exists').toBeTruthy()
    const body = section!.body

    // The precedence chain, weakest to strongest, each named.
    for (const file of ['settings.local.json', 'settings.json', 'organisation']) {
      expect(body, `mentions ${file}`).toContain(file)
    }
    expect(body, 'says the nearest one wins').toMatch(/nearest|strongest|wins/i)
    expect(body, 'says /config writes the project-local file').toContain('/config')
    // Both halves of "when it takes effect", asserted separately: an
    // alternation passed here even with the running-session claim deleted,
    // because "starts" appears elsewhere in the same paragraph.
    expect(body, 'says settings are read at session start').toMatch(/when a session starts/i)
    expect(body, 'says a running session is unaffected').toMatch(/already running/i)

    // The multi-account wrinkle, which is ours and documented nowhere else.
    expect(body, 'says the personal file is copied per account').toMatch(/copied|copy/i)
    expect(body, 'says which things are shared instead').toMatch(/shared/i)
  })
})

// P3.10 round 1 (S2): the Feature Guide and Ask Conductor say what P3.10 made
// true: the Session Watchdog covers local Codex sessions too, under the one
// switch, without the safeguard check; and Codex's one-time Hooks need review
// step is explained where a user would look (what to choose, what declining
// costs, how to trust later).
describe('app knowledge after P3.10 (round 1, S2)', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body

  it('the Session Watchdog covers Codex sessions under the one switch, and says what differs', () => {
    const w = body('session-watchdog')
    expect(w).not.toMatch(/only for Claude sessions/i)
    expect(w).not.toMatch(/never a plain terminal, a Codex session/i)
    expect(w).toMatch(/for Codex sessions/)
    expect(w).toMatch(/one Session Watchdog switch in Settings covers both assistants/)
    expect(w).toMatch(/safeguard check does not apply to Codex/)
    // Round 4 (P6): the overload backoff as the defaults and What's New give it.
    expect(w).toMatch(/from 30 seconds up to 5 minutes/)
    expect(w).toMatch(/gives up after two hours of waiting in all/)
    expect(w).not.toMatch(/capped number of attempts/)
  })

  it('still said: the newer model Codex may offer in a first session, and what each answer does', () => {
    expect(body('remote-sessions')).toContain("Codex may also offer a newer model in an account's first session: Try new model moves the session to it, and Use existing model keeps the model the session was set up with.")
  })
})

// P3.11 (row 62): a Codex config takes extra CLI arguments; the Feature Guide
// and Ask Conductor say how they reach Codex and what the app refuses, and how
// to give a folder named with a plain word. Round 1 (S3, B2, Q1): the rule on
// its own terms; the dialog says why and Save waits; a saved value that is
// refused is dropped when the session starts (it starts without it).
describe('app knowledge after P3.11', () => {
  it('says a Codex config takes extra CLI arguments, one argument per word, and what is refused', () => {
    const s = APP_KNOWLEDGE_SECTIONS.find((x) => x.id === 'sessions')!.body
    expect(s).toMatch(/For Codex, each word of the extra CLI arguments reaches Codex as one argument/)
    expect(s).toMatch(/the model, -c and the other settings flags, the permission and working-folder flags/)
    expect(s).toMatch(/a profile, another provider or endpoint/)
    expect(s).toMatch(/one of its commands/)
    expect(s).toMatch(/--add-dir=docs/)
    expect(s).toMatch(/What the app sets, or what changes the account, is refused: the model/)
    expect(s).toMatch(/the row says why on hover, and Save waits until it is fixed/)
    expect(s).toMatch(/a saved value that is refused is dropped when the session starts, and the session starts without it/)
    expect(s).toMatch(/--add-dir \.\/docs/)
    expect(s).not.toMatch(/does not start/)
    expect(s).not.toMatch(/as the app.s own flags are for Claude Code/)
  })
})

// #846: the switch for a Codex account's tools takes out what was brought, but never a tool the account changed.
describe('app knowledge on your own Codex settings in an added account', () => {
  it('says a tool changed in the account stays when the switch is off', () => {
    const codex = APP_KNOWLEDGE_SECTIONS.find((x) => x.id === 'codex')!.body
    expect(codex).toContain('what was brought is taken out at the account\'s next start, except a tool you changed in that account, which stays.')
  })

  // #852: a new session starts on Default, which follows the account's config.toml, the user's own choices included.
  it('says Default follows the sandbox and approval choice of your own settings, full access included', () => {
    const codex = APP_KNOWLEDGE_SECTIONS.find((x) => x.id === 'codex')!.body
    expect(codex).toContain('on Default a session on an added account also follows the sandbox and approval choice of your own settings, full access included.')
  })
})

// P3.12 (rows 31, 32, 65): the Logs page indexes a local Codex session's
// conversation (from its own account folder); a Codex session's name is kept
// next to a conversation the app knows for certain, with the rename
// workaround in Known issues; the GitHub Session Context reads its own
// conversation. Nothing still says Codex conversations are not indexed.
describe('app knowledge after P3.12', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
  it('says the Transcripts page indexes Codex conversations, each from its own account folder, with the per-config switch', () => {
    expect(body('codex')).toMatch(/The Transcripts page indexes a local Codex session's conversation as it does a Claude session's/)
    expect(body('codex')).toMatch(/read from that session's own Codex account folder, never another account's/)
    expect(body('codex')).toMatch(/the Index transcripts switch in a Codex config's Session behaviour group turns it off for that config/)
    expect(body('codex')).toMatch(/A Codex session's GitHub Session Context reads its own conversation too/)
    expect(body('pages')).toMatch(/Transcripts \(called Logs in older versions\) is a list of your Claude and Codex conversations, with one open beside it and full-text search\. Its switch, Indexing \(called Logging in older versions\), is in Settings, General, Transcripts\./)
    expect(body('privacy')).toMatch(/reads Claude's and Codex's own transcript files locally/)
  })
  // 2.1.3-beta.40, lane LOGS40 PR 1: the Logs page (Transcripts since 2.1.3-beta.42) lists conversations; what it says is what is built.
  it('says the Transcripts page lists conversations five ways, with the outline, the search matches in the list and Delete', () => {
    const pages = body('pages')
    expect(pages).toMatch(/five ways \(Recent, Projects, Machines, Accounts, Dates\)/)
    expect(pages).toMatch(/A conversation that was resumed into a new file is one conversation, and the copy is hidden/)
    expect(pages).toMatch(/outline beside it: a tick for each of your prompts, a longer one where it was resumed and a line for each new day/)
    expect(pages).toMatch(/Search shows its matches in the list, with the word marked/)
    expect(pages).toMatch(/Delete is off while a conversation is live/)
    expect(pages).not.toMatch(/timeline rail/)
  })

  // 2.1.3-beta.44 (UNI44 PR 4): a conversation of another machine is read now, so it is no known limit, and the guide says how.
  it('says how a conversation of another machine is read, and no longer lists it as missing', () => {
    expect(body('known-issues')).not.toMatch(/A conversation on another machine is not in Transcripts yet/)
    expect(body('machines')).toMatch(/copied to this computer as each turn ends/)
    expect(body('pages')).toMatch(/another machine/)
  })
  // 2.1.3-beta.44 (UNI44 PR 4): a machine removed and added again is a new one, so what was deleted here does not hold for it.
  it('says, beside what removing a machine does, that adding it again reads its conversations from the start', () => {
    const said = 'Remove a machine and add it again, and it counts as a new machine: its conversations are read from the start.'
    expect(body('machines')).toContain(said)
    for (const file of [['docs', 'USER_GUIDE.md'], ['PRIVACY.md']]) {
      expect(fs.readFileSync(path.resolve(__dirname, '..', '..', '..', ...file), 'utf8').replace(/\s+/g, ' '), file.join('/')).toContain(said)
    }
  })
  // 2.1.3-beta.40 (issue 806, the release sweep) listed a gap that shipped with a live workaround: Restart to Update on a far
  // tab that had ended attached to the old program. 2.1.3-beta.42 (PARI42 PR 4) fixes it: a Restart on a tab with no link ends
  // the program its machine still keeps first, so an update is applied there too. A known issue says what is true now, so the
  // entry is gone; the beta.40 changelog line stays as that release said it.
  it('no longer lists Restart to Update on a far tab that had ended as attaching to the old program (issue 806 is fixed)', () => {
    const issues = body('known-issues')
    expect(issues).not.toMatch(/Restart to Update on a tab on another machine that had ended/)
    expect(issues).not.toMatch(/attaches to the program still running there, so it keeps the old version and the app does not say Updated/)
    expect(issues).not.toMatch(/once the tab runs again, press Restart on it/)
  })

  it('no longer says Codex conversations are not indexed', () => {
    for (const s of APP_KNOWLEDGE_SECTIONS) {
      expect(s.body, s.id).not.toMatch(/does not index Codex|Codex conversations are not indexed/)
    }
  })

  it('still said: says a Codex session\'s name is kept with a conversation the app knows for certain, and the rename workaround', () => {
    expect(body('codex')).toMatch(/is kept next to that conversation, so the list still shows it after the tab is closed/)
  })
})

// P3.14 (row 17): a Codex account on paid credits shows its balance on its
// Usage card, in Codex credits (a count, not money). The known issue that said
// the row was missing is gone.
describe('app knowledge after P3.14', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body

  it('says the Account usage page shows a Codex balance in Codex credits, under the bars, from the newest main report that states them', () => {
    // 2.1.3-beta.31 (#534): the dashboard has no bars; the balance is on the
    // Credits row of the account's details.
    expect(body('accounts')).toMatch(/A Codex account on paid credits shows its balance on the Credits row of its details, in Codex credits \(a count, not money\)/)
    expect(body('accounts')).toMatch(/taken from the newest main report that states them, so a newer report that says the account has no credits takes the row away and one that says nothing about credits leaves the older figure/)
    expect(body('accounts')).not.toMatch(/taken from the same report as its main bars/)
    expect(body('accounts')).toMatch(/Unlimited/)
    // Round 1: no claim about the balance's age beyond that.
    expect(body('accounts')).not.toMatch(/carries the same age/)
  })
  it('says a conversation moved with Switch Account shows none of the earlier account\'s limits, plan or credits on the new account\'s card until it reports', () => {
    // 2.1.3-beta.32 (lane L10): the Accounts page shows one card per account
    expect(body('accounts')).toMatch(/A conversation you move to another Codex account with Switch account brings the earlier account's history with it, so the new account's card counts only what that account reports after the move/)
    expect(body('accounts')).toMatch(/until its session reports, the card shows none of the earlier account's limits, plan or credits/)
    // Round 3: while that note cannot be read or written, the move and Sign in again still go on.
    // The VM saw the earlier account's figures for the whole run with the note unreadable
    // from the start, so the sentence says how long, not that it is brief.
    // 2.1.3-beta.32 (lane L10): the Accounts page shows one card per account
    expect(body('accounts')).toMatch(/If the app cannot read or write its note of which conversations were moved, the move and Sign in again still go on, with the note kept in memory until it can be written; a conversation moved in an earlier run may then show the earlier account's figures on the new account's card until that account's session reports or the note can be read, which may be the whole run\./)
    expect(body('accounts')).not.toMatch(/it will not carry a conversation then/)
    expect(body('accounts')).not.toMatch(/it shows no last-seen Codex figures until it can/)
  })
})

// P3.15 (rows 70, 71): what the VM run showed. Alt+V with the terminal focused
// goes to the assistant, which pastes the image itself; with focus elsewhere
// the app saves the image and types its path (the tip said it always pasted a
// path into Claude's prompt; from 2.1.3-beta.16, X1.2, a Claude Code session on
// this computer gets it as its own pasted image). Codex's Windows sandbox: only the administrator
// setup lets Codex edit on its own; the non-admin one, or none, asks before
// every edit on Standard and fails on Auto; an elevated app stalls it. Codex's
// own behaviour, given as a known issue with its workaround, and a tip.
describe('app knowledge and tips after P3.15', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
  const tip = (id: string) => TIPS_LIBRARY.find((t) => t.id === id)!.variants.primary
  it('the Alt+V tip says what happens with the session focused and with focus elsewhere, for both assistants', () => {
    const t = tip('tip.paste-image')
    expect(t.body).not.toMatch(/Claude.s prompt/)
    // ADR-032 (2.1.3-beta.21): the assistant's own clipboard paste, in a session on this computer or a helper tab; no path typed anywhere.
    // 2.1.3-beta.43 (the tips): three sentences; how the picture travels is the guide's to say.
    expect(t.body).toMatch(/Press \*\*Alt\+V\*\* \(Option\+V on a Mac\) in a Claude Code or Codex session/)
    expect(t.body).toMatch(/Click into the session first, or the app also sends a short sentence and presses Enter/)
    expect(t.body).toMatch(/It works on a session on another machine as well/)
    // 2.1.3-beta.39: every SSH tab runs through the session helper, so the fetch request over the connection is no way in any more.
    expect(t.body).not.toMatch(/does not run through the session helper|fetch the image over the connection/)
    expect(t.body).not.toMatch(/saves the image and sends it|types a line with the image's path/)
    const guide = trainingSteps.flatMap((s) => s.highlights ?? []).find((l) => l.startsWith('Alt+V'))!
    expect(guide).not.toMatch(/Claude.s prompt/)
    expect(guide).toMatch(/the app presses the assistant.s own paste key, so the image shows as \[Image #1\] and no path is typed; with focus outside the terminal it also sends a short sentence and Enter/)
    expect(guide).toMatch(/Ctrl\+V pastes a picture too when the clipboard holds only a picture/)
    // The card without Claude Code says the same for Codex.
    const codexGuide = (trainingSteps.find((s) => s.id === 'tips')!.withoutClaude?.highlights ?? []).find((l) => l.startsWith('Alt+V'))!
    expect(codexGuide).toMatch(/the app presses Codex.s own paste key, so the image shows as \[Image #1\] and no path is typed/)
    expect(codexGuide).not.toMatch(/Claude/)
  })

  // #854 (ADR-069): a program's copy from another machine is taken, by one rule
  // the guide states whole, and what is still not taken is a known issue.
  it('a copy made on another machine: the guide states the rule, and the old known issue is gone', () => {
    const all = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')
    expect(all).not.toContain("does not reach this computer's clipboard yet")
    expect(all).toContain('A program in a terminal can also copy for you, by sending the text to the terminal (OSC 52).')
    expect(all).toContain('only from the tab in front of its focused window, and only within two seconds of your own click or right press there that the program is given, or of Ctrl+C or, in a Codex session, Ctrl+O: text only, at most 100,000 bytes')
    expect(all).toContain('A program is given your clicks only while it uses the mouse, and never a press with Shift (Option on a Mac), which selects in the app. A right-click counts, also where it opens the app\'s menu, unless Shift is held or text is selected in the app.')
    expect(all).toContain('No program can read your clipboard this way.')
    expect(all).toContain('a tab on another machine then says Copy not taken, once')
    // What telling Codex it is reached over the network also changes, where a
    // user can meet it.
    expect(all).toContain('a sign-in Codex asks for from inside that tab (a company gateway\'s, say) shows a code to approve in a browser anywhere, where the gateway offers it, rather than opening a browser on that machine')
    expect(PROGRAM_COPY_GESTURE_MS).toBe(2_000)
    expect(PROGRAM_COPY_MAX_BYTES).toBe(100_000)
  })

  it('round 2 (J6): the command named is the one both supported CLIs list in their slash popup', () => {
    for (const v of ['0.153.4', '0.155.1']) {
      const popup = fs.readFileSync(path.resolve(__dirname, '..', '..', 'fixtures', 'codex', 'cli', v, 'tui-slash-popup.txt'), 'utf8')
      expect(popup, v).toMatch(/^ +\/setup-default-sandbox +set up elevated agent sandbox\s*$/m)
    }
  })
  it('a tip for Codex users says the same in short', () => {
    const t = TIPS_LIBRARY.find((x) => x.id === 'tip.codex-windows-sandbox')!
    // Shown to the users the other Codex tips are shown to.
    expect(t.requires).toEqual(TIPS_LIBRARY.find((x) => x.id === 'tip.codex-restart-pick')!.requires)
    expect(t.requires?.length).toBe(1)
    // Round 1 (a nit): offered on Windows only.
    expect(t.platforms).toEqual(['win32'])
    const p = t.variants.primary
    expect(p.shortText.length).toBeLessThan(60)
    // 2.1.3-beta.43 (the tips): which of the three sandboxes, and the toast's buttons, are the guide's to say.
    expect(p.body).toMatch(/On Windows the app picks Codex's sandbox for each session/)
    expect(p.body).toMatch(/Codex asks before every edit on Standard, and edits fail on Auto/)
    expect(p.body).toMatch(/Do not run the app as administrator/)
    expect(p.body).not.toMatch(/Set up default sandbox/)
    expect(`${p.title} ${p.body}`).not.toMatch(/\u2014/)
  })
})

// P3.16 (the PR 3 user-facing sweep): what PR 3 made true is said where a user
// looks (the Feature Guide, Ask Conductor, the tips, the guide cards and What's
// New), the known issues it ships with have their workarounds, and nothing still
// says what PR 3 made untrue (a Codex Restart starts a new conversation, the
// Logs page does not index Codex, the gpt-5 list, the assistant-only Alt+V).
describe('the PR 3 user-facing sweep (P3.16)', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body
  const tip = (id: string) => TIPS_LIBRARY.find((t) => t.id === id)!
  // The Codex tips by title, as the P3.15 block finds them: their ids, and the
  // feature id they wait on, would name a dotted codex path in this file.
  const titled = (title: string) => TIPS_LIBRARY.find((t) => t.variants.primary.title === title)!
  const codexTipGate = TIPS_LIBRARY.find((t) => t.id === 'tip.codex-restart-pick')!.requires
  const stepText = (id: string) => JSON.stringify(trainingSteps.find((s) => s.id === id)!)
  // The 2.1.1-beta.2 entry, found by its highlight so that a later release's
  // entry above it moves nothing here.
  const top = changelog.find((e) => e.highlights?.startsWith('Codex becomes a full second assistant'))!
  const readme = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'README.md'), 'utf8')
  // The pins match the facts by key phrases, so a copy edit that keeps the fact
  // keeps them green.

  // Gate 3 (spec item 3, F2): the count includes the first analysis, so an
  // update is analysed at most three times in all, not three times again.
  it('Sentinel (P3.9 round 4): an update whose findings cannot be matched is analysed at most three times in all', () => {
    const s = body('sentinel')
    expect(s).toMatch(/analysed again at the next start, at most three analyses in all, after which it is recorded as checked with a note saying so/)
    expect(s).not.toMatch(/up to three times/)
  })

  // Fixer 11 (ADR-009 lens D round 2 finding 5, gate 3 F11): the start-up
  // check no longer analyses a downgrade, for either assistant; a Re-run does.
  // Fixer 12 (gate 3 F14 and F15, ADR-009 lens D round 3 NIT 1, R3-1): the rule
  // goes by the newest version checked, and a Re-run makes the installed
  // version the newest one checked; the changelog says it of Claude Code, the
  // assistant that had Sentinel before this release.
  it('Sentinel (fixers 11 and 12): at start only a version newer than the newest checked is analysed; a downgrade runs no analysis; Re-run resets the newest checked', () => {
    const s = body('sentinel')
    // Fixer 13 (gate 3 F16, fixer 12 quality NIT 1): the Re-run moves the
    // newest checked once its analysis is done, and an unmatched one of a
    // version no start analyses asks for another Re-run.
    expect(s).toMatch(/At start it analyses only a version newer than the newest one it has checked, so going back to an older version runs no analysis and the panel names the version installed\. Re-run analyses the installed version and, once that analysis is done, makes it the newest one checked, so a newer version you go back to afterwards is an update again, with the same limit of three analyses\. When a version no start analyses has a finding that cannot be matched, use Re-run again; Copy report carries the note\./)
    expect(s).not.toMatch(/the last one it checked/)
    const all = top.changes.map((c) => c.description).join('\n')
    expect(all).toMatch(/Sentinel no longer runs an analysis at start when you go back to an older Claude Code version \(Codex works the same way\): it analyses only a version newer than the newest one it has checked/)
    expect(all).toMatch(/Re-run in the Sentinel panel analyses the installed version and, once that analysis is done, makes it the newest one checked\./)
    expect(all).not.toMatch(/the last one it checked|older Claude Code or Codex version/)
  })

  it("accounts (P3.2, P3.3): Edit on an account's line opens the identity editor; Sign in again works while signed in, and what it leaves", () => {
    const a = body('accounts')
    // The editor opens from the
    // account's line on the Accounts page, no longer from a chip in Settings.
    // 2.1.3-beta.31 (#534): the editor opens from Group and links in the
    // account's details, in the dashboard's right bar.
    expect(a).toMatch(/Group and links opens its editor/)
    expect(a).not.toMatch(/with Edit, which opens its editor/)
    expect(a).not.toMatch(/round chip/)
    expect(a).not.toMatch(/All \/ Active \/ Inactive/)
    // Any two accounts on different identities can be linked, two Codex ones too.
    expect(a).toMatch(/Link another account to tie it to another of your accounts, Claude or Codex/)
    expect(a).not.toMatch(/your account of the other assistant/)
    // 2.1.3-beta.31: the account's details in the right bar.
    expect(a).toMatch(/its details name each of them with Go to/)
    const c = body('codex')
    expect(c).toMatch(/listed in Settings, Accounts under Archived, each with Restore/)
    expect(c).toMatch(/still signed in signs in again inside a new folder/)
    expect(c).toMatch(/moves there, with its earlier conversations, only once the new sign-in is verified/)
    // The kept old sign-in shows after a move that worked, and the account can
    // still be used; only one signed in a different way or as another account is held back.
    // 2.1.3-beta.32 (lane L10): a state is a word or two, its sentence on hover
    expect(c).toMatch(/Once the account has moved, its sign-in reads Needs attention, and its details say Old sign-in left/)
    expect(c).toMatch(/can still be picked for sessions/)
    expect(c).toMatch(/one signed in a different way or as another account cannot be picked until you confirm it/)
    expect(c).toMatch(/An inactive account, or one signed in a different way or as another account, is greyed/)
    expect(c).not.toMatch(/one that needs attention/)
    expect(c).toMatch(/archiving the account removes it/)
    // 2.1.1-beta.3 (F11): the retired sign-in has no Sign in again.
    expect(c).toMatch(/Sign in again is not offered on it\./)
    expect(c).not.toMatch(/When a Codex account is signed out or expired, Sign in again/)
    expect(c).not.toMatch(/The app never signs in to it for you/)
    const recovery = tip('tip.codex-check-sign-in').variants.primary.body
    expect(recovery).not.toMatch(/signs a signed-out or expired account back in/)
  })

  it('Alt+V (ADR-032): no path is typed anywhere; a plain terminal and a partner shell get the key; the copied-file route; in the Feature Guide, the tip and the guide card', () => {
    const k = body('shortcuts')
    expect(k).toMatch(/Alt\+V pastes a picture from the clipboard into a Claude Code or Codex session, with the focus in the session or anywhere else in the app \(on a Mac, Option\+V\)\. The app never types the picture's path\./)
    expect(k).toMatch(/In a plain terminal, or in a session's partner shell while its partner view is shown, Alt\+V goes to the program there as a key and no path is typed, and Ctrl\+V with only a picture on the clipboard says there is nothing to paste/)
    expect(k).toMatch(/That includes an SSH session's partner shell \(it runs on the host\)\. A terminal that is not running gets nothing, and the hint says so/)
    // The copied-file route reads File Explorer's and Finder's clipboard only.
    expect(k).toMatch(/an image file you copied in File Explorer or Finder/)
    expect(k).toMatch(/Codex reads the file itself on Windows and macOS, and for Claude Code the app first puts the file's picture on the clipboard, so the copied file is replaced there by its picture/)
    expect(k).not.toMatch(/file manager/)
    // The path routes are gone from the text.
    expect(k).not.toMatch(/quoted for the shell|types only the image's path|where the image was saved|sh, bash, zsh, dash or ksh/)
    const t = tip('tip.paste-image').variants.primary.body
    expect(t).not.toMatch(/file manager|quoted for the shell|sh, bash, zsh, dash or ksh/)
    const guide = trainingSteps.flatMap((s) => s.highlights ?? []).find((l) => l.startsWith('Alt+V'))!
    expect(guide).toMatch(/In a plain terminal, or a session's partner shell in a partner view, Alt\+V goes to the program there as a key/)
    expect(guide).not.toMatch(/quoted path|sh, bash, zsh, dash or ksh/)
  })

  it('privacy: what is written while indexing is off is never indexed, for both; the Codex name file', () => {
    const p = body('privacy')
    expect(p).toMatch(/while indexing was off is never indexed later, for Claude and Codex alike/)
    expect(p).toMatch(/kept in a small file beside its conversation/)
  })

  it('the tips a user would not find alone (P3.2, P3.6, P3.8), and the corrected ones', () => {
    const editor = tip('tip.account-identity-editor').variants.primary.body
    // Edit on the account's line.
    // 2.1.3-beta.31: the line opens the account's details,
    // where Name and Colour are edited; Group and links opens the editor.
    // 2.1.3-beta.43 (the tips): an account is a card, and the tip says so in two sentences.
    expect(editor).toMatch(/Click an account on the \*\*Accounts\*\* page to change its name and colour in the right bar/)
    expect(editor).toMatch(/Use Group and links there to give two accounts one name, colour and group/)
    expect(editor).not.toMatch(/choose \*\*Edit\*\* beside its name/)
    expect(editor).not.toMatch(/round chip/)
    expect(editor).not.toMatch(/your account of the other assistant/)
    // Shown to the users the other Codex tips are shown to.
    expect(codexTipGate?.length).toBe(1)
    const switching = TIPS_LIBRARY.find((t) => t.id === 'tip.codex-switch-account')!
    expect(switching.requires).toEqual(codexTipGate)
    expect(switching.variants.primary.body).toMatch(/Click the \*\*account\*\* on a Codex session\'s status line/)
    expect(switching.variants.primary.body).toMatch(/Conversation not carried/)
    expect(tip('tip.codex-plan-compact').variants.primary.body).toMatch(/A config can also start in Plan mode/)
    expect(TIPS_LIBRARY.find((t) => t.id === 'tip.codex-plan-compact')!.requires).toEqual(codexTipGate)
    // The overload backoff as the Watchdog has it since P3.10 round 3.
    expect(tip('tip.session-watchdog').variants.primary.body).not.toMatch(/with capped attempts/)
    const net = tip('tip.transparency.network-activity').variants.primary.body
    expect(net).toMatch(/current Claude and Codex model pricing/)
    expect(net).toMatch(/`status\.openai\.com` while Codex is on/)
    // Sentinel's reads (Codex's release notes among them) and Codex's own usage
    // check are on the list too.
    expect(net).toMatch(/\*\*Sentinel\*\* \(off by default\)/)
    expect(net).toMatch(/Codex's public release notes \(`api\.github\.com`\)/)
    expect(net).toMatch(/\*\*Codex usage check\*\* \(`chatgpt\.com`/)
    // 2.1.3-beta.43 (the tips): a Codex session's switch is tip.codex-switch-account's to say.
    expect(tip('tip.multi-account').variants.primary.body).toMatch(/choose Switch account/)
  })

  it('the guide cards: the Codex card, the Transcripts card and the cards that name both assistants', () => {
    const codex = stepText('codex-provider')
    expect(codex).not.toMatch(/gpt-5\.4|gpt-5 series|Six gpt-5 models/)
    expect(codex).not.toMatch(/does not index Codex conversations yet/)
    expect(codex).toMatch(/the Transcripts page indexes Codex conversations as it does Claude/)
    expect(codex).toMatch(/Switch Account/)
    expect(codex).toMatch(/Plan mode/)
    // The model list is read from the Codex that is
    // installed; the list shipped with the app is offered only without it.
    expect(codex).toMatch(/the models your installed Codex offers, permission presets/)
    expect(codex).toMatch(/Your installed Codex's own \*\*model list\*\*/)
    expect(codex).not.toMatch(/the supported Codex versions offer|The supported Codex versions' \*\*model list\*\*/)
    expect(readme).toMatch(/the models your installed Codex offers in the Model menu/)
    expect(readme).not.toMatch(/the supported Codex versions offer/)
    expect(stepText('logs')).toMatch(/a local Codex session's conversation \(from its Codex account's sessions folder\)/)
    expect(stepText('logs')).not.toMatch(/tool calls, and thinking/)
    // 2.1.3-beta.20: one grid of every account, not a section per assistant.
    // 2.1.3-beta.26 (#509): the app renews no sign-in; Claude Code renews it when a session opens.
    // 2.1.3-beta.26 (#507, #510): the bars fill as the allowance is used, the cards sit in three
    // groups, and the sort is Room, Weekly or Name, as the page and USER_GUIDE.md say;
    // Resets soonest came later.
    // 2.1.3-beta.31: the dashboard; no sort, one figure a line.
    // 2.1.3-beta.32 (lane L10): the Accounts page shows one card per account
    expect(stepText('multi-account')).toMatch(/shows every account as a card, grouped In use, Available and Not usable now and in the order of the week, each saying how much of its week is used/)
    expect(stepText('multi-account')).not.toMatch(/Resets soonest|each bar filling/)
    // 2.1.3-beta.32 (lane L10): the Accounts page shows one card per account
    expect(fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'docs', 'USER_GUIDE.md'), 'utf8').replace(/\s+/g, ' ')).toContain('one card each, grouped In use, Available and Not usable now, each group in the order of the week. Each card shows its usage and the hours to its reset')
    expect(stepText('multi-account')).not.toMatch(/saying what is left|5h left|Weekly left/)
    expect(stepText('multi-account')).not.toMatch(/in a section per assistant when both are/)
    expect(stepText('multi-account')).toMatch(/The app never renews a sign-in itself: Claude Code \*\*renews it when you open a session\*\* on the account/)
    expect(stepText('multi-account')).not.toMatch(/renews itself|Refreshing meanwhile/)
    expect(stepText('multi-account')).not.toMatch(/shows every Claude and Codex account/)
    // 2.1.3-beta.31: the line opens the account's details.
    // 2.1.3-beta.32 (lane L10): the Accounts page shows one card per account
    expect(stepText('multi-account')).toMatch(/The Accounts page \(click an account's card for its details: its name and colour, and Group and links\)/)
    expect(stepText('multi-account')).not.toMatch(/->/)
    const accounts = stepText('provider-accounts')
    // The accounts are on the Accounts page.
    expect(accounts).toMatch(/are on the Accounts page; an assistant that is off shows one line there saying so/)
    // 2.1.3-beta.31: Group and links, in the account's details.
    expect(accounts).toMatch(/\*\*Group and links\*\* sets its group or links it to another of your accounts, Claude or Codex/)
    // 2.1.3-beta.32 (lane L10): a state is a word or two, its sentence on hover
    expect(accounts).toMatch(/whose sign-in reads \*\*Needs attention\*\* \(point at it for why\)/)
    expect(stepText('ai-usage-meter')).toMatch(/rate-limit windows of this run's sessions/)
    // The popover shows only the assistants that are on (row 14, OD27 M1 D5).
    expect(stepText('ai-usage-meter').match(/side by side when both are on/g) ?? []).toHaveLength(3)
    expect(tip('tip.github.ai-usage-meter').variants.primary.body).toMatch(/a click shows the split by model and your assistants' limits/)
  })

  it('What\'s New (2.1.1-beta.2): a Codex Restart keeps its conversation, and PR 3\'s changes are listed', () => {
    expect(top, 'the entry whose highlight starts "Codex becomes a full second assistant"').toBeDefined()
    expect(top.highlights).toMatch(/Sentinel watches Codex too/)
    const all = top.changes.map((c) => c.description).join('\n')
    expect(all).not.toMatch(/Restart starts a new conversation/)
    expect(all).toMatch(/Restart carries on with the same conversation/)
    for (const said of [
      /a Codex session moves to another one as a Claude session does/,
      /A Codex session's status line shows Lines changed/,
      /Codex models and efforts match Codex's own/,
      /A Codex config can start in Plan mode/,
      /Sentinel covers Codex/,
      /Allow Multi Spawn and Quick Start work for Codex configs/,
      /shows its credits under its bars on the Usage page/,
      /Click an account's round chip to edit its name, colour and group/,
      /link it to another of your accounts, Claude or Codex/,
      /an account signed in a different way than before cannot be picked until you confirm it/,
      /Sign in again works on a Codex account that is still signed in/,
      /a Codex pill, read from OpenAI's public status page/,
      /a local Codex session keeps its scrollback/,
      /Alt\+V with focus outside the terminal types only the image's path into a plain terminal/,
      /On macOS and Linux it types it only into an sh, bash, zsh, dash or ksh shell; with any other shell there, or over SSH, it types nothing/,
      /the app now finds its conversation for Logs/,
      // P3.16 final-head VM findings D1 to D3.
      /A new Claude conversation now appears in Logs and in search from its first message/,
      /The AI usage popover now opens above its chip in the session status strip/,
      /The Services panel no longer lists an ended session again/,
    ]) expect(all).toMatch(said)
    expect(all).not.toMatch(/come from Codex itself|your account of the other assistant|retries a Claude session again/)
    for (const text of [top.highlights ?? '', ...top.changes.map((c) => c.description)]) expect(text, text.slice(0, 40)).not.toMatch(/\u2014/)
  })

  it('still said elsewhere: Codex sessions (P3.5 to P3.8, P3.13): models, Plan mode, Compact, the model pill, the status line and Multi Spawn', () => {
    const checks = 'whenever you press Re-run in Sentinel\'s panel or the app checks for Codex and finds it: Check again or Add it to PATH for me, the Set up Codex page opening or your return to it from its terminal, the end of a Codex install or update tab, the app\'s own update of Codex, and the Codex row in Settings, Accounts looking again by itself while it shows Codex as not found'
    const policy = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'PRIVACY.md'), 'utf8').replace(/\s+/g, ' ')
    expect(policy).toContain(`Right after that account's usage check, at most once every 6 hours for each account; and, in one idle account, ${checks}. Never for an API-key account`)
    expect(policy).not.toContain('and when you press Re-run in Sentinel\'s panel, or Check again for Codex, in one idle account')
    const change = changelog.find((e) => e.version === '2.1.3-beta.42')!.changes.find((x) => x.description.startsWith('New Codex sessions start on Default'))!.description
    expect(change.split(/(?<=\.)\s+/).length, change).toBeLessThanOrEqual(3)
    expect(change).not.toMatch(/\d+\.\d+\.\d+/)
    expect(change).toMatch(/restarts as Standard\.$/)
  })

  it('still said: Codex sessions (P3.5 to P3.8, P3.13): models, Plan mode, Compact, the model pill, the status line and Multi Spawn', () => {
    const c = body('codex')
    expect(c).toMatch(/The model list is the one bundled in your installed Codex, read from it when the app finds it/)
    expect(c).toMatch(/with the models a signed-in Codex account's own list offers laid over it \(the list OpenAI gives that account, which Codex's own picker shows\)/)
    expect(c).toMatch(/An account that always has a session open is never read/)
    expect(c).toMatch(/Both work on a model on no list too/)
    expect(c).toMatch(/Model and Effort show the model and its reasoning level as Codex's status line names them/)
    expect(c).toMatch(/the session card shows the same model, with a level only once Codex has shown or reported one/)
    expect(c).toMatch(/only the effort levels it runs/)
    expect(c).toMatch(/Default, Read-only, Standard, Plan mode, Approve for me, Auto and Unrestricted, and a new config starts on Default/)
    expect(c).toMatch(/On Default, a conversation that is already there keeps how it asks, and full access if it was given that in Codex, and takes its sandbox from config\.toml at each restart/)
    expect(c).toMatch(/a settings file with full access therefore gives full access\. Pick a named choice to fix it whatever the file says/)
    expect(c).toMatch(/A tab you move from Unrestricted to Default restarts as Standard, every time/)
    expect(c).toMatch(/on another machine the list is Codex's own, so every conversation picked there on Default starts as Standard/)
    expect(c).toMatch(/also a tab you left on another machine and open again from Left running/)
    expect(c).toMatch(/and from Resume on the Transcripts page, that holds for a conversation that last had full access/)
    expect(c).toMatch(/In a folder that is not a project, a newer Codex on Default does not ask before it refuses a command its sandbox blocks; pick Standard if you want to be asked/)
    expect(c).toMatch(/Compact on the status line types Codex's own \/compact/)
    expect(c).toMatch(/On a session that is not running, both list Default first, and a pick is saved on the session for its next start; a saved level the new model cannot run goes back to Default\./)
    expect(body('statusline')).toContain('and on a model that runs none it is greyed and says Not on this model')
    expect(body('statusline')).toContain('An effort level shows on Effort only once it was actually sent.')
    expect(body('statusline')).toMatch(/lines changed \(counted from the edits Codex makes\)/)
    expect(body('statusline')).toMatch(/carried on across restarts/)
    expect(body('sessions')).toMatch(/works the same for a Codex config/)
    expect(body('session-watchdog')).toMatch(/errors in the current turn only/)
  })

  it('still said: an account\'s own list of models is read from OpenAI when the guide says, and only names and levels are kept', () => {
    expect(body('codex')).toMatch(/in an account no session is open on, right after that account's usage check and at most once every 6 hours for each account, and whenever you press Re-run in Sentinel's panel or the app checks for Codex and finds it \(see Privacy and data\); it keeps the models it lists for 7 days, never which account listed them/)
    const checks = 'whenever you press Re-run in Sentinel\'s panel or the app checks for Codex and finds it: Check again or Add it to PATH for me, the Set up Codex page opening or your return to it from its terminal, the end of a Codex install or update tab, the app\'s own update of Codex, and the Codex row in Settings, Accounts looking again by itself while it shows Codex as not found'
    expect(body('privacy')).toContain(`Right after such a check, at most once every 6 hours for each account, and in one account no session is open on ${checks}, Codex is also asked in that folder`)
    expect(body('privacy')).toMatch(/Codex is also asked in that folder for the account's own list of models, which it fetches from OpenAI with that account's sign-in unless it fetched it in the last few minutes; the app keeps only the models' names and levels, for 7 days, never which account listed them\./)
  })
})

// [host] PR 4 ADR-009 round 2: a log_dir folder is shown selected in the
// folder that holds it, never opened, so the Feature Guide says so.
describe('app knowledge after PR 4 (ADR-009 round 2)', () => {
  it('says the log_dir folder is shown in the folder that holds it, not opened', () => {
    const body = APP_KNOWLEDGE_SECTIONS.find((x) => x.id === 'troubleshooting')!.body
    expect(body).toMatch(/the log_dir folder when one is set, which the app shows selected in the folder that holds it rather than opening it/)
    expect(body).toMatch(/the app says so when it will not open or show it/)
    expect(body).not.toMatch(/The app opens only a plain folder/)
  })
})

// [host] P4.11 (row 54, the PR 4 user-facing sweep): the Codex "Beta" labels
// come off in the release where parity lands (recorded 2026-09-26), in the
// Feature Guide, Ask Conductor's documentation, the README and the user guide.
describe('the PR 4 user-facing sweep (P4.11)', () => {
  const root = path.resolve(__dirname, '..', '..', '..')
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8')
  const guide = fs.readFileSync(path.join(root, 'docs', 'USER_GUIDE.md'), 'utf8')

  it('no surface labels Codex Beta', () => {
    for (const s of APP_KNOWLEDGE_SECTIONS) {
      expect(s.title, s.id).not.toMatch(/beta/i)
      expect(s.body, s.id).not.toMatch(/Codex \(Beta\)|Codex support is Beta|\(Codex support is Beta\)/)
    }
    expect(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'codex')!.title).toBe('Codex: sessions and accounts')
    for (const s of APP_KNOWLEDGE_SECTIONS) expect(s.body, s.id).not.toMatch(/see Codex \(Beta\)/)
    expect(readme).not.toMatch(/Still marked Beta/)
    expect(guide).not.toMatch(/\*\*Codex\*\* \(Beta\)/)
  })

  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body
  const tip = (id: string) => TIPS_LIBRARY.find((t) => t.id === id)!.variants.primary
  // The policy wraps its lines, so phrases are matched with the wrapping undone.
  const privacy = fs.readFileSync(path.join(root, 'PRIVACY.md'), 'utf8').replace(/\s+/g, ' ')

  // 2.1.3-beta.45 (GUIDE45): the page lists every feature; it filters none by assistant.
  it('what the Feature Guide lists is said where Ask Conductor reads it', () => {
    expect(body('providers')).toContain('The Feature Guide lists every feature, whichever assistants you use.')
    expect(body('providers')).not.toContain('The Feature Guide shows the cards')
  })

  it('Artifacts: shown for an SSH Claude session signed in as a local account too, not only a local one', () => {
    expect(body('draw')).toMatch(/it appears for a Claude session signed into one of your accounts here, a local session or an SSH session signed in as an account you also use on this computer, and uses that account/)
    expect(body('draw')).not.toMatch(/appears for a local Claude session signed into an account/)
  })

  it('the tips for features that now work for both say so (P4.1, P4.2, P4.4, P4.5)', () => {
    expect(tip('tip.vision-system').shortText).toBe('Give your assistant a browser to use')
    expect(tip('tip.vision-system').body).toMatch(/turn on Vision so Claude Code and Codex can open pages, click and take screenshots/)
    expect(tip('tip.vision-system').body).not.toMatch(/gives Claude a real browser|that Claude can drive|showing Claude/)
    // 2.1.3-beta.34 (lane MB): the Memory page v2 is Claude Code's memory, on every machine.
    expect(tip('tip.memory-visualiser').shortText).toBe('See what Claude Code remembers, on every machine')
    expect(tip('tip.codex-sessions').body).toMatch(/then pick Codex in a config/)
    // 2.1.3-beta.37: cloud agents is retired (replaced in 2.2), and its tip with it.
    expect(TIPS_LIBRARY.filter((t) => t.id === 'tip.cloud-agents' || /Cloud Agents|cloud-agents/.test(JSON.stringify(t))).map((t) => t.id)).toEqual([])
    expect(tip('tip.transparency.vision-mcp').body).toMatch(/give your sessions a browser, the \*\*Agent Canvas\*\* and reviews/)
  })

  it('the README says what PR 3 and PR 4 made true', () => {
    expect(readme).not.toMatch(/Ask Conductor, Cloud Agents and Insights are unavailable/)
    // 2.1.3-beta.37: cloud agents is retired, and replaced in a later version.
    expect(readme).toMatch(/With Claude Code off, Insights runs for Codex accounts only, Ask Conductor runs on Codex, and Terminal only configs still run/)
    expect(readme).not.toMatch(/Cloud Agents runs Codex agents only|dispatch headless agents|cloud-agent dispatch/)
    // 2.1.3-beta.39: its page is the Orchestration preview (orchestration-preview-surfaces.test.ts reads the rest).
    expect(readme).toMatch(/Cloud agents is being replaced in a later version with new features: in this version no agent starts, and the agents you saved are kept for it/)
    expect(readme).not.toMatch(/Insights is unavailable/)
    expect(readme).toMatch(/Ask Conductor opens a real session, on Claude Code or Codex,/)
    expect(readme).not.toMatch(/review what Claude built|giving Claude eighteen|dispatch headless Claude|notices when Claude Code updates|straight into Claude|sends a prompt to Claude|driven by Claude's own hooks/)
    expect(readme).toMatch(/notices when Claude Code or Codex updates/)
    // 2.1.3-beta.34 (lane MB): the Memory page v2 is Claude Code's memory only;
    // the dashboard's KPI strip, reading drawer and Codex accounts' list are gone.
    expect(readme).toMatch(/Codex accounts' own memories are not on this page/)
    expect(readme).not.toMatch(/KPI strip|reading drawer|write missing frontmatter|each Codex account's own memories/)
    expect(readme).toMatch(/Your agent, Claude or Codex, renders a design mockup/)
  })

  it('the user guide: what runs with Claude Code off, and the Codex known issues PR 4 ships with', () => {
    expect(guide).not.toMatch(/Ask Conductor, Cloud Agents and Insights are\s+unavailable/)
    // 2.1.3-beta.37: cloud agents is retired, and replaced in a later version.
    expect(guide).toMatch(/With Claude Code off, Insights runs for Codex accounts only and Ask Conductor runs\s+on Codex\. \*\*Terminal only\*\* configs still run\./)
    expect(guide).not.toMatch(/Cloud Agents runs Codex agents only|its cloud agents, a code review/)
    expect(guide.replace(/\s+/g, ' ')).toMatch(/Cloud agents is being replaced in a later version with new features: in this version no agent starts, and the agents you saved are kept\./)
    expect(guide).not.toMatch(/for Claude Code also Insights|Insights is unavailable/)
    expect(guide).not.toMatch(/for Claude Code also cloud agents and Insights/)
    // The guide wraps its lines, so a phrase is matched across a line break.
    const known = guide.slice(guide.indexOf('## Known issues with Codex'), guide.indexOf('## Transcripts viewer')).replace(/\s+/g, ' ')
    for (const said of [/On the Auto preset, Codex refuses the app's own tools/, /CCC copies its three canvas skills into your own Codex skills folder/, /cannot pass on emoji/, /documentation folder cannot be rebuilt/]) expect(known).toMatch(said)
    expect(known).not.toMatch(/cloud agent/i)
    // 2.1.3-beta.35 (CXSB fix round, review MINOR): the old advice to choose
    // Codex's administrator setup is gone from the guide.
    expect(known).not.toMatch(/choose \*1\. Set up default sandbox\*/)
    expect(known).toMatch(/On Windows, CCC picks Codex's sandbox for each session\./)
  })

  it('privacy: the staged skills, the copies in your own Codex folder and the record of it, the Memory page and log folders, and cloud agents', () => {
    expect(privacy).toMatch(/under `skills\/`/)
    const said = privacy.replace(/\s+/g, ' ')
    expect(said).toMatch(/it writes the same ones into your own Codex folder, under `skills\/`/)
    expect(said).toMatch(/removes them when you turn Codex or the built-in tools off/)
    expect(said).toMatch(/notes that folder's path, and nothing else, in a small file in its own data folder/)
    expect(said).not.toMatch(/developer instructions|the app writes nothing there/)
    // 2.1.3-beta.34 (lane MB): the Memory page v2 reads Claude Code's memory only,
    // and no longer reads the Logs index.
    expect(privacy).toMatch(/\*\*App log, in Settings, reads each Codex account's own folders\.\*\*/)
    expect(said).toMatch(/The Memory page reads Claude Code's memory and rules/)
    expect(said).toMatch(/never a note's name or a file's text/)
    expect(said).toMatch(/the time the Memory page last read each machine/)
    expect(said).not.toMatch(/Memory page's recent sessions|The Memory page and Debug Logging|memory files Codex keeps/)
    // 2.1.3-beta.37: cloud agents is retired (replaced in 2.2), so none runs.
    expect(said).toMatch(/Cloud agents is being replaced in 2\.2 with new features, and no cloud agent runs in this version\./)
    expect(said).not.toMatch(/A cloud agent works the same way|`codex exec` run/)
  })
})

// [host] P4.11: the 2.1.1 entry lists what PR 4 and its sweep shipped, found
// by its highlight as the P3.16 block finds it.
describe('What\'s New after PR 4 (P4.11)', () => {
  const top = changelog.find((e) => e.highlights?.startsWith('Codex becomes a full second assistant'))!
  it('the 2.1.1 entry lists PR 4\'s features and the sweep\'s fixes, in plain ASCII', () => {
    expect(top.highlights).toMatch(/The Agent Canvas, Vision and the in-app browser, Ask Conductor, Cloud Agents and the Memory page work for Codex too, and Codex is no longer marked Beta\./)
    const all = top.changes.map((c) => c.description).join('\n')
    for (const said of [
      /The Agent Canvas works in Codex sessions as in Claude ones/,
      /Vision and the push to the in-app browser work in Codex sessions too/,
      /Cloud Agents run on Codex too/,
      /The Memory page lists each Codex account's own memories/,
      /Codex is no longer marked Beta/,
      /The Feature Guide and its tour show the cards for the assistants you use/,
      /with Claude Code alone, Code review is not shown, since it needs both/,
      /Claude Opus 5\.5, Claude Sonnet 5\.5 and Claude Haiku 5\.5 are in the model picker/,
      /The Usage page's Updated line now ages while the page stays open/,
      /now says 1 note, not 1 notes/,
    ]) expect(all).toMatch(said)
    for (const text of [top.highlights ?? '', ...top.changes.map((c) => c.description)]) expect(text, text.slice(0, 40)).toMatch(/^[\x20-\x7e]*$/)
  })

  // [host] The P4.11 copy review (P411C-2, -3, -5, -7, -8, -9): every line
  // says only what is true of what ships.
  it('the 2.1.1 lines claim no parity beyond the label, carry the Auto caveat, and list no fix for what never shipped', () => {
    const all = top.changes.map((c) => c.description).join('\n')
    expect(all).not.toMatch(/it now does what Claude Code does across the app/)
    expect(all).toMatch(/Codex is no longer marked Beta: the label is gone from setup, Settings, Accounts and the Feature Guide\./)
    const canvas = top.changes.find((c) => c.description.startsWith('The Agent Canvas works in Codex sessions'))!.description
    expect(canvas).toMatch(/On the Auto preset Codex refuses the canvas render and the canvas's other tools apart from the snapshot and review, because Auto cannot ask before them; use Standard or Unrestricted \(see Known issues\)\./)
    expect(all).not.toMatch(/Retry agent|Start session/)
    expect(all).toMatch(/Debug Logging opens each Codex account's log folder too, and shows a log_dir folder its settings name selected in the folder that holds it/)
    expect(all).toMatch(/A Codex session's right-click menu no longer offers Claude's account items \(Open artifacts, Authenticate claude\.ai and Sign in to Claude Code\), which acted on your primary Claude account, and its browser pane's start page no longer offers that account's claude\.ai\./)
    expect(all).not.toMatch(/A Codex tab's right-click menu/)
    const root = path.resolve(__dirname, '..', '..', '..')
    const surfaces = [
      all,
      fs.readFileSync(path.join(root, 'README.md'), 'utf8'),
      ...APP_KNOWLEDGE_SECTIONS.map((s) => s.body),
      ...TIPS_LIBRARY.map((t) => t.variants.primary.body),
      ...trainingSteps.map((s) => JSON.stringify(s)),
    ]
    for (const s of surfaces) expect(s).not.toMatch(/read-only for now/)
  })
})

// [host] The P4.11 copy review (P411C-1, -4, -6).
describe('the P4.11 review: images, privacy and the first-launch session', () => {
  const root = path.resolve(__dirname, '..', '..', '..')
  const read = (...p: string[]) => fs.readFileSync(path.join(root, ...p), 'utf8')
  it('the README shows no superseded Memory page, and the release record names the README images WP2 changed', () => {
    expect(read('README.md')).not.toMatch(/shot-memory\.png/)
    const rq = read('docs', 'wp1', 'evidence', 'release-qualification.md').replace(/\s+/g, ' ')
    expect(rq).not.toMatch(/shows a surface WP2 changed, so all references stay/)
    // The record says what was done: the images recaptured on the 2.1.1-beta.2 candidate and
    // approved by the owner, the Memory image not recaptured, and the macOS variants recaptured
    // on a macOS build of that candidate and approved too, with no line left calling them owed.
    for (const img of ['shot-tokenomics.png', 'shot-sessions.png', 'shot-canvas.png']) expect(rq).toMatch(new RegExp('`docs/screenshots/' + escapeRegExp(img) + '` \\| [^|]+ \\| Recaptured on the 2\\.1\\.1-beta\\.2 candidate and approved by the owner on 2026-10-07'))
    expect(rq).toMatch(/`docs\/screenshots\/shot-memory\.png` \| [^|]+ \| Not recaptured: the README shows no Memory image/)
    expect(rq).not.toMatch(/\| Recaptured at the final head|being recaptured with the README|await the owner's approval/)
    expect(rq).toMatch(/The six README images and the four Feature Guide images \(`v2-shell-hero\.jpg`, `step-session-options\.jpg`, `step-tokenomics\.jpg`, `step-vision\.jpg`\) were then recaptured on the 2\.1\.1-beta\.2 candidate and approved by the owner on 2026-10-07\./)
    expect(rq).toMatch(/Their macOS variants `step-session-options-mac\.jpg`, `step-tokenomics-mac\.jpg` and `step-vision-mac\.jpg` were then recaptured on a macOS build of the 2\.1\.1-beta\.2 candidate, made on a Mac from a later head of this branch, and approved by the owner on 2026-10-07\./)
    expect(rq).toMatch(/`src\/renderer\/assets\/training\/step-vision\.jpg` \| [^|]+ \| [^|]*Its macOS variant `step-vision-mac\.jpg` was recaptured on a macOS build of the same candidate and approved by the owner on 2026-10-07 too\. \|/)
    expect(rq).not.toMatch(/-mac\.jpg`?[^.|]*(?:not yet recaptured|remain owed)|owed, on a Mac/)
  })

  it('privacy: when the staged skills are written and removed, in a managed account\'s folder and in your own (question 5, answered C)', () => {
    const p = read('PRIVACY.md').replace(/\s+/g, ' ')
    expect(p).toMatch(/Last updated: 26 December 2026/)
    // LEFT44 (c): each skill follows its own switch, so the browser one is said to need Vision too.
    expect(p).toMatch(/while the built-in tools are on, the Conductor browser one only while Vision is on too, and removes each at that account's next launch with its switch off/)
    expect(p).not.toMatch(/whichever of them are on|while the matching built-in tool is on/)
    expect(p).toMatch(/For a Codex session on a machine you added, it writes the same ones into that machine's own `\.codex` folder, under `skills\/`; a Codex session starting there with a switch off removes them, and so do a Check of the machine while Codex is off in the app and removing the machine\./)
    expect(p).toMatch(/In either folder it rewrites or removes only the skill folders it marked as its own, never through a link, and never a skill of yours with the same name\./)
    // Option A's settings scan is gone, and PRIVACY no longer lists it.
    expect(p).not.toMatch(/cloud-config-bundle-cache\.json|without reading them|ProgramData\\OpenAI\\Codex/)
  })

  it('still said: the user guide carries the known issue of the first session in a new folder', () => {
    expect(read('docs', 'USER_GUIDE.md').replace(/\s+/g, ' ')).toMatch(/\*\*The first Codex session in a new folder may not stay read-only\.\*\*/)
  })
})

// [host] WP2 PR 4, P4.7 (row 68): what the app says about Insights for Codex,
// and row 58's signed artifacts record (decision A, item 4).
describe('Insights for Codex, said where Ask Conductor reads it (P4.7)', () => {
  const privacy = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'PRIVACY.md'), 'utf8').replace(/\s+/g, ' ')
  const sec = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body
  const tipOf = (id: string) => TIPS_LIBRARY.find((t) => t.id === id)!
  it('the pages section says how a Codex report is made, and what Run all covers', () => {
    expect(sec('pages')).toMatch(/Insights builds a qualitative digest of how your Claude Code and Codex sessions have been going/)
    expect(sec('pages')).toMatch(/for a Codex account the app makes the report itself: it counts that account's own Codex sessions, then asks Codex to write the cards, read-only and with no tools, on that account's own allowance/)
    expect(sec('pages')).toMatch(/every account of both assistants in one roll-up/)
    expect(sec('pages')).not.toMatch(/how your Claude sessions have been going/)
  })
  it('an Insights report keeps either assistant in use, and runs for Codex with Claude Code off', () => {
    expect(sec('providers')).toMatch(/a sign-in, a Sentinel check or analysis, or an Insights report\./)
    expect(sec('providers')).toMatch(/With Claude Code off, Insights runs for Codex accounts only/)
    expect(sec('providers')).not.toMatch(/for Claude Code also Insights|Insights is unavailable/)
  })
  it("the Insights tip is no longer Claude Code's alone", () => {
    expect(tipOf('tip.insights').provider).toBeUndefined()
    expect(tipOf('tip.insights').variants.primary.body).toMatch(/Claude Code's or Codex's/)
    expect(tipOf('tip.insights').variants.primary.body).not.toMatch(/Claude-powered|Claude usage/)
  })
  it("row 58's signed record: the Feature Guide and the artifacts tip name Codex's /export", () => {
    expect(sec('draw')).toMatch(/Codex has no artifacts of its own: in a Codex session, Codex's \/export saves the conversation as Markdown/)
    expect(tipOf('tip.artifacts-button').variants.primary.body).toMatch(/in a Codex session, Codex's `\/export` saves the conversation as Markdown/)
  })
  it('the privacy policy says what a Codex report reads and sends', () => {
    expect(privacy).toMatch(/A report on a Codex account reads that account's own conversation files \(its sessions folder\) on this computer/)
    expect(privacy).toMatch(/to Codex's model, as one read-only run of the Codex command-line tool with no tools, on that account's own sign-in and allowance/)
    expect(privacy).toMatch(/the previous report's figures as numbers only/)
  })
  it("the privacy policy says what Run all's written analysis is sent, in both directions, and where that run is kept", () => {
    expect(privacy).toMatch(/It is sent the comparison the app computed, and nothing else: each account's name as the roll-up shows it \(which can be its email\), its reporting period, its figures, and the first three items of each of its top lists\./)
    expect(privacy).toMatch(/its most-used tool and MCP server names \(a name that is not a plain identifier is sent as "other"\), its languages, and the short goal summaries Codex wrote for its report\./)
    expect(privacy).toMatch(/when the analysis runs on Claude Code, all of it, the Codex accounts' part included, goes to Anthropic under that Claude Code account/)
    expect(privacy).toMatch(/when it runs on a Codex account, all of it, the other accounts' goal summaries and MCP server names included, goes to OpenAI under that Codex account/)
    expect(privacy).toMatch(/On Claude Code it runs with no tools, keeps no transcript and loads none of your own settings or instruction files/)
    expect(privacy).toMatch(/Codex keeps it in that account's sessions folder, as it keeps a report's run\./)
    expect(privacy).not.toMatch(/and no conversation text, the same way/)
  })
})

// 2.1.3-beta.34 (TK3): Tokenomics reads this computer only. It used to say
// SSH sessions were listed as Not recorded, but a session on another machine
// is not in the index at all; and the tip called the page a dashboard for
// every session. Both now say what is counted, as the header does.
// 2.1.3-beta.44 (UNI44 PR 4): the app's tabs on the machines added are counted too, and both say so.
describe('Tokenomics says what it counts: this computer and the tabs on the machines added (TK3)', () => {
  const pages = () => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'pages')!.body
  it('the Feature Guide: what is counted, as the header says; a session started outside the app on a machine is not, and is never said to be Not recorded', () => {
    expect(pages()).toMatch(/Tokenomics counts the sessions on this computer and the Claude Code and Codex tabs on the machines you added/)
    expect(pages()).toMatch(/Its header says This computer, or This computer and machines once usage of a machine is counted\. A session started on a machine outside the app is not counted\./)
    expect(pages()).not.toMatch(/SSH sessions[^.]*listed as Not recorded/)
    expect(pages()).toMatch(/Older usage, sessions run outside the app and sessions with no account profile are listed as Not recorded/)
  })
  it('the tip says the same, and no longer claims every session', () => {
    const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.tokenomics')!.variants.primary.body
    expect(tip).toMatch(/what Claude Code and Codex on this computer cost/)
    expect(tip).toMatch(/Tabs on the machines you added are counted too\./)
    expect(tip).not.toMatch(/every Claude and Codex session/)
  })
  // TK9 (#565): the page and Settings say states only; the explanation they
  // carried is here.
  it('the Feature Guide says what the page\'s states leave out (TK9)', () => {
    expect(pages()).toMatch(/A transcript the index could not read is counted above the figures, for example 2 transcripts not read, and its usage is missing from them\./)
    expect(pages()).toMatch(/a notice names it and its tokens/)
    expect(pages()).toMatch(/with a notice while it runs; the totals are complete throughout\./)
  })
  // The Rescan button and its question say one phrase; how long it takes and
  // that nothing is removed are said here.
  it('the Feature Guide says what Rescan costs and keeps, which its button and question no longer do (TK9)', () => {
    expect(pages()).toMatch(/Rescan, which asks first and then reads every transcript again from the start \(it can take a while on a large history and uses disk and processor time while it runs\): nothing is removed and the totals do not double/)
  })
})

// [host] Usage track MP10: which account Claude usage counts under, said
// exactly, a resumed session included.
describe('Claude usage by account, said where Ask Conductor reads it (MP10)', () => {
  const pages = () => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'pages')!.body
  const guide = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'docs', 'USER_GUIDE.md'), 'utf8').replace(/\s+/g, ' ')
  it('a resumed session moves on to its new profile, and a Not recorded one resumed under a profile takes that account for its earlier usage', () => {
    expect(pages()).toMatch(/a session resumed under another account profile counts toward that one from then on, and what it used before keeps its account\./)
    expect(pages()).toMatch(/with one exception: when a local session listed as Not recorded is later resumed in the app under an account profile, its earlier usage moves to that profile's account too\./)
    expect(guide).toMatch(/A session resumed under another account profile counts toward that one from then on; what it used before keeps its account\./)
    expect(guide).toMatch(/with one exception: when a local session that reads \*Not recorded\* is later resumed in the app under an account profile, its earlier usage moves to that profile's account too\./)
  })
})

// [host] The 2.1.1-beta.2 entry states the hardening this release ships, one
// line per guarantee, found by its highlight as the blocks above find it. The
// pins match key phrases, so a copy edit that keeps the guarantee keeps them.
describe('What\'s New (2.1.1-beta.2): the hardening it ships, as guarantees', () => {
  const top = changelog.find((e) => e.highlights?.startsWith('Codex becomes a full second assistant'))!
  const all = () => top.changes.map((c) => c.description).join('\n')
  it('lists each guarantee, in plain ASCII', () => {
    for (const said of [
      /When the app's settings cannot be read, the built-in tools stay off until they can\./,
      /refused once their session ends; an SSH Persistent session that stays running on its host keeps its own across a restart of the app\./,
      /A Codex review now runs without the Codex settings file or the rules files of the account it runs on\./,
      /Failure text from a review, a Codex Insights run, a Codex cloud agent or a Sentinel analysis that runs on Codex hides credentials written inside URLs and session values\./,
      /cloud agent that runs on Codex, keeps its Codex account in use until anything it left running has been ended\./,
      /On Windows a Codex session's PATH keeps only absolute folders/,
      /On Windows a Claude session's PATH keeps only absolute folders too, and so does the PATH of the terminals in which the app sets up Claude Code, runs its \/insights command or runs an install or update command you confirmed, and of a cloud agent, a Sentinel or Insights run, a Claude review or the check of whether one can run, the sign-in check, the Claude Code version check during onboarding, the list of versions to pin and a pinned version's install\./,
      /only in the folders PATH names or in the Windows system folder, never in the current folder\./,
      /A Claude Code or Codex session in a network folder that its claude\.cmd, claude\.bat or codex\.cmd launcher cannot start from is refused, with the reason \(see Known issues in the Feature Guide\)\./,
      /Ask Conductor's conversation list stays inside its help folder/,
      /Names and paths shown from outside the app drop more invisible characters\./,
      /Sentinel's proposed model entries follow the same name rule as the model picker\./,
      /A Claude Code config's extra CLI arguments are now held to a rule of the same shape as a Codex config's/,
      /and so is a word Claude Code would read as a command or as a server to run the session on, or that starts or ends with a comma\./,
      /extra CLI arguments now come after the app's own options on its start line\. On Windows each word reaches a local Claude Code session as one argument, exactly as typed\./,
      /With Claude Code on Windows installed as claude\.cmd \(npm's launcher\) or claude\.bat, the resume list hands options to Claude Code exactly as written, or starts nothing and says why \(see Known issues in the Feature Guide\)\./,
      /starts under your login shell when it is sh, bash, zsh, dash or ksh/,
      /finds Claude Code where that shell finds it when asked to run a command, so a PATH change made only in interactive shells, such as nvm\.fish's default node, is not seen \(see Known issues in the Feature Guide\)\./,
      /On macOS and Linux, a terminal tab whose shell is outside the sh family, such as fish or PowerShell, opens in its folder, and the app types no folder line into it\./,
      /A session's status bar shows only its own status updates\./,
      /the log says why, and a status line of your own still shows/,
      /starts nothing and says so; it never runs on another account in its place\./,
      /Closing or ending an SSH session removes the files the app last wrote for it from the host it wrote them to, when the app can reach that host with a key or a saved password/,
      /answer only the app's own window\./,
      /an account's sign-in is written only into folders the app has made readable by you alone and checked/,
      /A web sign-in you cancel or leave unfinished never stays signed in after a restart/,
      /only right after your own click, tap, Enter or Space in the view\./,
      /Signing in to chatgpt\.com inside the app reaches the sign-in pages of one more sign-in method\./,
      /Insights keeps its reports only in its own folder/,
      /Insights shows no report, rather than waiting, when a report cannot be read\./,
      /The cross-account roll-up's written analysis is shown as plain text\./,
      /The app starts normally even when the Insights catalogue cannot be updated or has been edited into another shape\./,
    ]) expect(all()).toMatch(said)
    for (const c of top.changes) expect(c.description, c.description.slice(0, 40)).toMatch(/^[\x20-\x7e]*$/)
    // No control has set agent templates since 2.1, so What's New (the entry's highlights and its
    // change lines) does not offer them.
    expect(`${top.highlights ?? ''}\n${all()}`).not.toMatch(/agent templates?/i)
  })

  it('the review line names only what the review leaves out by its own flags, and no handler line claims more than its own channels', () => {
    expect(all()).not.toMatch(/review[^.]*without[^.]*hooks/i)
    expect(all()).not.toMatch(/as the others do/)
  })
})

// [host] On Windows the npm commands the app runs, or shows to copy, start
// with npm.cmd: in PowerShell a plain npm runs npm.ps1, which the default
// script policy refuses. What's New and the Feature Guide say so.
describe('npm.cmd on Windows, in What\'s New (2.1.1-beta.2) and the Feature Guide', () => {
  const top = changelog.find((e) => e.highlights?.startsWith('Codex becomes a full second assistant'))!
  it('What\'s New says only the npm commands (Claude Code\'s install, Codex\'s install and update) start with npm.cmd on Windows', () => {
    const said = top.changes.map((c) => c.description).join('\n')
    expect(said).toMatch(/On Windows the npm commands \(Claude Code's install, Codex's install and update\), whether the app runs them or shows them to copy, start with npm\.cmd, so they work where PowerShell's script policy blocks npm\./)
    // Claude Code has no npm update command (its recipes install only).
    expect(said).not.toMatch(/npm install and update commands, for Claude Code and Codex alike/)
    // The publishers' own installers come first and are not npm commands.
    expect(said).not.toMatch(/the Codex install and update commands[^.]*start with npm\.cmd/)
  })

  it('the Feature Guide gives the Codex npm commands as npm.cmd on Windows', () => {
    const s = APP_KNOWLEDGE_SECTIONS.find((x) => x.id === 'providers')!.body
    expect(s).toMatch(/On Windows the npm commands start with npm\.cmd instead of npm \(npm\.cmd install -g @openai\/codex\), which runs in PowerShell even where its script policy blocks npm\./)
  })
})

// [host] What the 2.1.1-beta.2 hardening adds where Ask Conductor and the
// Feature Guide read it: the extra CLI arguments rule for Claude Code, a
// session whose account is gone, and each known issue it ships with, with
// its workaround.
describe('app knowledge for the 2.1.1-beta.2 hardening', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body
  it('says what a Claude Code config\'s extra CLI arguments refuse, and how to give a folder or a value', () => {
    const s = body('sessions')
    // 2.1.3-beta.31 (lane L11b): one table decides
    // every option, each taken with a check or refused with its own reason,
    // in place of the families this release refused them by.
    expect(s).toMatch(/For Claude Code, the extra CLI arguments come after the app's own options, and they start with an option/)
    expect(s).toMatch(/Each of Claude Code's options, whether its help lists it or not, is either taken, with its value checked, or refused with its own reason on hover/)
    expect(s).toMatch(/--session-id, --watch-artifact, --project-config-root, --managed-settings and --client-data-url are refused outright\./)
    expect(s).not.toMatch(/--session-id, --bare, --safe-mode and --plugin-url are refused too/)
    expect(s).not.toMatch(/--cloud, --bare and --safe-mode among them\./)
    expect(s).toMatch(/a word that starts with an address, a name and a colon as a web address does, which Claude Code can read as a server to run the session on: give a folder as --add-dir=docs, and an option's value after an = sign\./)
    expect(s).toMatch(/an option's value after an = sign\. So is a word that starts or ends with a comma: give a comma only inside a word, such as --allowedTools=Bash,Edit\./)
  })

  it('says a Claude session whose account is gone starts nothing, in the words the app shows', () => {
    expect(body('accounts')).toMatch(/starts nothing and says so: This session's Claude account is no longer set up here\. Choose an account for it and start it again\. It never runs on another account in its place\./)
  })

  // A new account's Claude Code asks for the sign-in on its
  // own first start, and a sign-in that is still valid renews by itself, so
  // the sign-in tab is not "you only type /login" (signInBanner.ts says the same).
  it('says how a sign-in tab is used, as its banner does, and what one whose account is gone says', () => {
    const a = body('accounts')
    expect(a).toMatch(/in which Claude Code starts under that account: sign in when it asks, or type \/login, and choose the account\. The app notices the sign-in on its own\./)
    expect(a).not.toMatch(/only type \/login/)
    expect(a).toMatch(/A sign-in tab whose account is no longer set up here, because it was removed while the tab was open for example, starts nothing and says to add the account again on the Accounts page\./)
  })
})

// [host] Installing from setup (owner decisions D1 to D4, 2026-10-10;
// ADR-024): both tools can be installed or updated with Run it for me or
// Copy, the publisher's own installer first and npm second, and the app
// finds a new install without a restart. What's New and the Feature Guide
// say so, in the words the app shows.
describe('installing from setup, in What\'s New (2.1.1-beta.2) and the Feature Guide', () => {
  const top = changelog.find((e) => e.highlights?.startsWith('Codex becomes a full second assistant'))!
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body

  it('What\'s New says both tools install from setup with Run it for me or Copy, the publisher\'s installer first, found without a restart', () => {
    const said = top.changes.map((c) => c.description).join('\n')
    expect(said).toMatch(/Claude Code and Codex can both be installed from setup\. Every install or update command has Run it for me, which runs it in a visible terminal once you confirm it, and Copy\./)
    expect(said).toMatch(/The tool's own installer comes first \(Anthropic's from claude\.ai, OpenAI's from chatgpt\.com\), and its confirmation says it downloads a script from there and runs it; npm comes second, and says so when Node\.js is not found\./)
    expect(said).toMatch(/Setup checks again when the command ends, also when it fails or you press Ctrl\+C on Windows, and finds the new install without restarting the app\./)
    expect(said).toMatch(/Settings, Accounts and the CLI help at the foot of the window offer the same\. The setup screens where you choose the app's folders and install and set up Claude Code have Exit; the pages after them do not\./)
    expect(said).not.toMatch(/The first-run setup screens that check for Claude Code have Exit/)
    expect(said).not.toMatch(/Every setup screen has Exit/)
  })

  it('the Feature Guide says how the install commands run, in order, and when the app looks again', () => {
    const p = body('providers')
    expect(p).toMatch(/When Claude Code or Codex is missing, or Codex is too old, its row lists the install or update commands from the publisher's own instructions, each with Run it for me and Copy\./)
    expect(p).toMatch(/The publisher's own installer comes first \(for Claude Code, Anthropic's native installer from claude\.ai; for Codex, OpenAI's installer from chatgpt\.com\), then npm/)
    expect(p).toMatch(/Run it for me asks first, and for an installer it says that it downloads a script from that site and runs it; then it types the command into a visible terminal tab, never with administrator rights, and checks again when the command ends\./)
    expect(p).toMatch(/An npm command needs Node\.js: when Node\.js is not found, it says so and its Run it for me is off, while Copy still works\./)
    expect(p).toMatch(/On Windows, Check again and the check after an install first read the PATH Windows now gives new programs, so a tool installed while the app was open is found without restarting it\./)
    expect(p).not.toMatch(/the app never runs them/)
  })

  it('the Feature Guide says the setup installs each assistant from its row, with Stop and Try again, and that one of them must be ready', () => {
    // 2.1.3-beta.45: the one short setup took the place of the setup screens, and is told in first-run alone.
    const p = body('first-run')
    expect(p).toContain('Your assistants: Claude Code and Codex, each on its own row with Install and Sign in. One of them must be ready, installed and signed in, before you can go on')
    expect(p).toContain("Install runs the maker's own installer and shows its lines, with Stop; one that fails says why on the row, with Try again.")
    expect(p).toMatch(/have the window's own minimize, maximize and close at the top right on Windows and Linux/)
    const t = body('troubleshooting')
    expect(t).not.toMatch(/the pages after them do not/)
    expect(t).not.toMatch(/The first-run setup screens that check for Claude Code have Exit/)
    expect(t).not.toMatch(/Every setup screen has Exit/)
    expect(t).not.toMatch(/restart the app so it picks up the new PATH/)
    expect(t).not.toMatch(/gives you the install command to copy/)
    expect(t).not.toContain('Use Codex only')
  })
})

// The PATH finding of the first-run test (2026-10-10; ADR-024): Anthropic's
// installer leaves Claude Code in its own folder, off PATH. What's New, the
// Feature Guide, the tips and Known issues say what the app does
// then, in the words it shows, and none still says the commands are only to
// copy.
describe("an installer's folder off PATH, in What's New, the Feature Guide, the tour, the tips and Known issues", () => {
  const top = changelog.find((e) => e.highlights?.startsWith('Codex becomes a full second assistant'))!
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body

  it("What's New says setup names the folder and adds it to PATH on Windows, or shows the line elsewhere", () => {
    const said = top.changes.map((c) => c.description).join('\n')
    expect(said).toMatch(/Anthropic's installer does not put its folder on your PATH: setup then says Claude Code is installed there, and on Windows Add it to PATH for me adds that one folder to your PATH; on a Mac or Linux it shows the line to add to your shell file\./)
    expect(said).not.toMatch(/install or update commands from OpenAI's own instructions to copy/)
    expect(said).not.toMatch(/can run the npm or Homebrew install or update command/)
  })

  it('the Feature Guide names the folder, Add it to PATH for me and Not now, the shell line, and when a restart helps', () => {
    const p = body('providers')
    expect(p).toMatch(/Anthropic's native installer puts Claude Code in %USERPROFILE%\\\.local\\bin on Windows \(~\/\.local\/bin on a Mac or Linux\) and does not add that folder to your PATH\./)
    // 2.1.1-beta.3 (F5): Copy gives a command to run once.
    expect(p).toMatch(/on Windows, Add it to PATH for me adds that one folder to the end of your PATH for your Windows account and checks again, and Not now leaves your PATH as it is; on a Mac or Linux it shows a command to run once in a terminal, with Copy, which adds the folder to the shell file your login shell reads; the app never changes that file itself\./)
    expect(p).toMatch(/The app advises quitting and starting it again only when that would help/)
  })

  it('the tour and the tips say each command has Run it for me and Copy, not only Copy', () => {
    const highlights = trainingSteps.flatMap((t) => (t as { highlights?: string[] }).highlights ?? []).join('\n')
    expect(highlights).toMatch(/Its row lists the install or update commands, the publisher's own installer first, each with \*\*Run it for me\*\* and \*\*Copy\*\*/)
    expect(highlights).not.toMatch(/install or update commands to copy, then \*\*Check again\*\*/)
    const tips = JSON.stringify(TIPS_LIBRARY)
    expect(tips).toMatch(/each with \*\*Run it for me\*\* and Copy\./)
    expect(tips).not.toMatch(/install or update command to copy, then \*\*Check again\*\*/)
  })

  it('still said: Known issues carries the live workarounds this ships with', () => {
    expect(body('troubleshooting')).toContain('On macOS and Linux a Claude Code session asks your own shell for node, so a Node.js set up by nvm or Homebrew in your shell files is found, a lazy nvm loader included; a node that is only a shell alias does not count.')
  })
})

// The 2.1.1-beta.3 surface sweep: what the beta.3 fixes made true is said where
// Ask Conductor and the Feature Guide read it, the retired Codex sign-in is
// described only as something a 2.1.1-beta.2 user may still have, and every
// known issue it ships with carries its workaround.
describe('app knowledge after the 2.1.1-beta.3 sweep', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body

  // F19: "plain" means Terminal only. An SSH session is named by
  // what a dropped link does to it, never as a plain one.
  it('no entry calls an SSH or remote session plain', () => {
    for (const s of APP_KNOWLEDGE_SECTIONS) {
      expect(`${s.title} ${s.body}`, s.id).not.toMatch(/\bplain (ssh|remote|session)\b/i)
    }
  })

  it('a Codex account is always added in the app; the computer\'s own sign-in is only a beta.2 leftover with no Sign in again', () => {
    expect(body('providers')).not.toMatch(/or lets you use the Codex sign-in already on this computer/)
    const c = body('codex')
    expect(c).not.toMatch(/can be used too, but the app never takes it in on its own/)
    expect(c).toMatch(/a Codex account is always one you add in the app/)
    // Said as the exception it is, after "does not use": an account of an older version's, which no screen adds now.
    expect(c).toMatch(/The one exception is an account listed as This computer's Codex, which cannot be added any more: it uses that sign-in and keeps working\. A sign-in this app did not create must be confirmed at each launch/)
    expect(c).not.toMatch(/An older version offered|If you chose it/)
    expect(c).toMatch(/Replace this sign-in with a Codex account/)
    expect(c).toMatch(/Sign in again is not offered on it\./)
    expect(c).not.toMatch(/signs it in again in place/)
    expect(c).toMatch(/Sign Codex out on this computer\.\.\., at the end, signs the Codex CLI out everywhere on this computer/)
  })

  // Owner decision 3 (2026-10-11): a 2.1.0 Codex user adds an app-managed
  // account once, and is told only what really reaches the earlier history.
  it('a 2.1.0 Codex user adds a Codex account once, and codex resume in a terminal reaches the earlier conversations', () => {
    const c = body('codex')
    expect(c).toMatch(/a 2\.1\.0 Codex user adds a Codex account once, in the app/)
    expect(c).toMatch(/run codex resume/)
    expect(c).toMatch(/for the Codex CLI to resume, not the app/)
  })

  it('an SSH session\'s partner runs on the host, and Alt+V types no path into it', () => {
    expect(body('sessions')).toMatch(/On an SSH session it is a plain shell on the session's host/)
    expect(body('shortcuts')).toMatch(/an SSH session's partner shell \(it runs on the host\)/)
  })

  // The installer (O4): what it asks, that it asks for no data or resources folder,
  // and that an upgrade preselects every page rather than skipping any.
  it('says what the Windows installer asks, in order, and that an upgrade preselects each page', () => {
    const p = body('providers')
    expect(p).toMatch(/On Windows the installer opens with a Welcome page, then asks whether to install for you or for everyone, and where\./)
    expect(p).toMatch(/It asks for no data or resources folder/)
    expect(p).toMatch(/On an upgrade, every one of those pages comes up with the earlier install's choices already selected\./)
    expect(p).not.toMatch(/unless an earlier install already settled it/)
  })

  it('still said: the other beta.3 known issues carry their workarounds', () => {
    expect(body('troubleshooting')).toMatch(/Without Node\.js a new session starts Claude Code or Codex directly, with no resume list\./)
  })
})

// The 2.1.1-beta.3 tips: none offers the computer's own Codex sign-in or Sign
// in again on it, the Feature Guide tip describes What's New as it now works,
// and the partner and SSH marks are worded as the code behaves.
describe('tips after the 2.1.1-beta.3 sweep', () => {
  const tip = (id: string) => TIPS_LIBRARY.find((t) => t.id === id)!.variants.primary
  const titled = (title: string) => TIPS_LIBRARY.find((t) => t.variants.primary.title === title)!.variants.primary
  it('no tip offers the Codex sign-in already on this computer, or Sign in again on it', () => {
    const all = JSON.stringify(TIPS_LIBRARY)
    expect(all).not.toMatch(/already on this computer \(in `~\/\.codex`/)
    expect(all).not.toMatch(/on its row, which first signs out every app that uses that sign-in/)
  })
  it("the Feature Guide tip says an update shows a short summary, and the full notes stay in What's New", () => {
    const b = titled('Feature Guide').body
    expect(b).not.toMatch(/the same notes you are shown after an update/)
    // Owner rule (2026-10-11): every prerelease of a release shows its whole
    // story, so the tip says so, as the Feature Guide and the README do.
    expect(b).toMatch(/After an update you see a short summary of what is new since the version you came from, and every prerelease of a release shows that release's whole story/)
    expect(b).not.toMatch(/since your last version/)
    const top = changelog.find((e) => e.version === '2.1.1-beta.3')!
    expect(top.highlights).toMatch(/What's New shows what is new since the release you came from, and every prerelease of 2\.1\.1 shows the whole 2\.1\.1 story\./)
    expect(top.highlights).not.toMatch(/only what is new since the version you came from/)
  })
  it('the remote attention tip names the machines it covers and how the signal comes', () => {
    const b = tip('tip.remote-attention').body
    // 2.1.3-beta.39: one way for every machine, the session helper; a tab still under tmux is the one that has no signal.
    expect(b).toContain('A session on another machine lights its tab when it waits for you, on a Linux machine, a Mac or a Windows machine, as a local one does.')
    expect(b).toContain('It follows the HTTP Hooks Gateway switch in Settings, Hooks. A tab that says **Under tmux** has no light until you end it and start it again.')
    expect(b).not.toContain('the usual SSH path')
    expect(b).not.toMatch(/over the session's own terminal|Windows hosts are not covered yet/)
  })
  it('the partner, SSH and Node.js tips say what the code does', () => {
    expect(tip('tip.partner-terminal').body).toContain("On a session on another machine it runs on that machine, in the config's folder there (your home folder if that folder is not there), and a second one can run on This computer.")
    expect(tip('tip.partner-terminal').body).not.toMatch(/home for SSH sessions/)
    expect(tip('tip.ssh-persistence').body).not.toMatch(/for a plain one/)
    expect(tip('tip.resume-list-needs-node').body).toMatch(/Without Node\.js the session starts Claude Code or Codex directly instead/)
    expect(tip('tip.claude-powershell-profile').body).toMatch(/restart the app so it looks again/)
  })
  it('the partner card says an SSH session\'s partner runs on the host, and the What\'s New marks line names SSH by its kind', () => {
    const card = JSON.stringify(trainingSteps.find((s) => s.id === 'combined-mode')!)
    expect(card).not.toMatch(/at home over SSH/)
    expect(card).toContain("on an SSH session it runs on the host, in the config's folder there")
    const src = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'renderer', 'onboarding', 'WhatsNewV2Step.tsx'), 'utf8')
    expect(src).not.toMatch(/Plain SSH, persistent and container sessions/)
  })
})

// The 2.1.1-beta.3 README and user guide: the computer's own Codex sign-in is
// no longer offered, Node.js is optional, the pages after setup have the
// window's own buttons, and codex resume reaches the earlier Codex history.
describe('README and user guide after the 2.1.1-beta.3 sweep', () => {
  const root = path.resolve(__dirname, '..', '..', '..')
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8')
  const guide = fs.readFileSync(path.join(root, 'docs', 'USER_GUIDE.md'), 'utf8').replace(/\s+/g, ' ')
  it('the README no longer offers the computer\'s own Codex sign-in, and says Node.js is optional', () => {
    expect(readme).not.toMatch(/can be used too, confirmed at each launch/)
    expect(readme).not.toMatch(/used only after you choose \*\*Use this sign-in\*\*/)
    expect(readme).toMatch(/Codex accounts are always added in the app, as Claude accounts are/)
    expect(readme).toMatch(/`codex resume` in a terminal picks them up/)
    expect(readme).toMatch(/\| \*\*Node\.js\*\* \(optional\) \|/)
  })
  it('the README security table and remote paragraph say no more than is true', () => {
    // A session on an account 2.1.1-beta.2 registered for ~/.codex does sign in
    // from it once the launch is confirmed, so "never used for sign-in" was false.
    expect(readme).not.toMatch(/`~\/\.codex` is never used for sign-in/)
    expect(readme).toMatch(/Your own `~\/\.codex` is no longer offered as an account; one that 2\.1\.1-beta\.2 registered for it is used for a session only when you confirm that launch, and never for a review/)
    // Windows remotes report status like the others but do not raise attention yet.
    expect(readme).not.toMatch(/macOS remotes all behave identically/)
    expect(readme).toMatch(/Windows, Linux and macOS remotes all report status identically/)
  })
  it('the user guide: window buttons after setup, no Sign in again on the retired sign-in, and codex resume', () => {
    expect(guide).not.toMatch(/the pages after them do not/)
    expect(guide).toMatch(/all have the window's own minimize, maximize and close at the top right on Windows and Linux/)
    expect(guide).toMatch(/\*\*Sign in again\*\* is not offered on it\./)
    expect(guide).toMatch(/run `codex resume`/)
    expect(guide).toMatch(/Node\.js is optional for running sessions\./)
  })
})

// The 2.1.1-beta.3 text pass before the code freeze. Each case pins one of
// its changes.
describe('surfaces after the 2.1.1-beta.3 text pass', () => {
  const root = path.resolve(__dirname, '..', '..', '..')
  const all = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')
  const tip = (id: string) => TIPS_LIBRARY.find((t) => t.id === id)!.variants.primary
  const guide = fs.readFileSync(path.join(root, 'docs', 'USER_GUIDE.md'), 'utf8').replace(/\s+/g, ' ')
  const when = 'on the Claude Code row in Settings, Accounts when it shows one'
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body

  const beta3 = () => changelog.find((e) => e.version === '2.1.1-beta.3')!.changes
  it("What's New for 2.1.1-beta.3 says the gh fallback of the update check finds new releases", () => {
    expect(beta3()).toContainEqual({ type: 'fix', description: 'Update checks that fall back to the GitHub command-line tool (gh) now find new releases.' })
  })

  it("still said elsewhere: What's New for 2.1.1-beta.3 says a folder path holding %, ! or a backtick is saved as chosen, and the status line limit stays", () => {
    expect(beta3()).toContainEqual({ type: 'fix', description: 'On Windows, a data or resources folder whose path holds a percent sign (%), an exclamation mark (!) or a backtick is now saved exactly as you chose it. Before, the app left those characters out when it saved the folder, so after a restart it could look in a different folder.' })
  })

  it('still said: the restart after installing Node.js, in troubleshooting and in its tip', () => {
    expect(tip('tip.resume-list-needs-node').body).toContain(`On Windows, restart the app after installing (or press Check again ${when}), then open a new session to get the list back.`)
    expect(all).toContain(`after you install Node.js, restart the app before you open a new session (or press Check again ${when})`)
  })
})

// The 2.1.1-beta.3 fixes: one coherent pass over the user-facing text of
// every fix since that text pass. The What's New entry is grouped by area,
// every note lands where Ask Conductor reads it, two corrections hold (no
// Skip during connect, and a project file the app does not add is never said
// not to run), and each known issue that ships carries its workaround.
describe('surfaces after the 2.1.1-beta.3 fixes', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body
  const all = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')
  const rows = () => changelog.find((e) => e.version === '2.1.1-beta.3')!.changes.map((c) => c.description)
  const at = (re: RegExp) => rows().findIndex((d) => re.test(d))
  const together = (re: RegExp) => {
    const hits = rows().map((d, i) => (re.test(d) ? i : -1)).filter((i) => i >= 0)
    expect(hits.length, String(re)).toBeGreaterThan(0)
    expect(hits[hits.length - 1] - hits[0] + 1, `${re} rows sit together`).toBe(hits.length)
  }

  it("What's New for 2.1.1-beta.3 lists the fixes, in plain ASCII", () => {
    for (const said of [
      "An SSH session's status line no longer misses an update that arrives split across two reads.",
      'On an SSH session, terminal output that follows an incomplete status line marker is now shown at once',
      "On Windows, a new session's resume list now always starts the Node.js the app found, or skips the list and says why in the app's log",
      'On Windows, Claude Code now starts in a project folder whose name holds [ or ] (for example app[v2]).',
      'First-run setup no longer moves on as if a folder were set when it was not saved. If a folder is empty, is not a full path, or cannot be created or saved, the folder step stays open and says which folder',
      "the resume picker resumes a worktree's conversation in the folder that was checked when the session started",
      'and does not resume one in a worktree whose folder was missing when the session started (see Known issues in the Feature Guide).',
      "an SSH session to a Linux or macOS host now also gets the remote project's own Claude Code hooks added to its settings file",
      "a session now adds to its settings file the project's Claude Code hooks from the same files Claude Code reads for it",
      'Claude Code hooks in a settings file saved with a UTF-8 byte-order mark, or as UTF-16LE, now run in sessions the app starts',
      'An SSH session now reads your ~/.claude/settings.json on a Linux, macOS or Windows host as Claude Code does',
      'A Claude Code verdict still waiting when its session ends or restarts gets that notice too',
      "in a Claude Code cloud agent's error output and in an Insights run's terminal output, as other failure text does, also when one arrives split across two reads.",
      'When you quit the app, a check or run that is waiting on that first run, or asks for one then, no longer goes on to start.',
      'Once the app has started quitting, the Claude Code setup terminal, background Claude Code runs, cloud agents and the account sign-in check no longer start',
      'on Windows, when another program, such as a sync, backup or antivirus tool, has the old copy open, the app writes the new contents into that copy instead',
      "The app's status line, the resume list and Codex's hooks now start only from the app's own copy of their scripts.",
      'or in place of the lib folder the Codex resume list loads its helper from',
      'A Claude Code version pinned in an older release is no longer used; sessions and cloud agents start your installed Claude Code.',
      "It opens in the config's remote folder once it recognises the host's first shell prompt",
    ]) expect(rows().some((d) => d.includes(said)), said).toBe(true)
    for (const gone of [
      /found walking up/,
      /The app holds it until the turn ends, and only sends it early if two minutes pass/,
      /Once the app is quitting, nothing that is waiting on that first run/,
      /now always stops the setup terminal/,
      /The app's log line for a Claude Code cloud agent's error output/,
      /SSH sessions now also run the remote project's own Claude Code hooks \(from its/,
      /\(on Windows\) its path cannot be saved in the registry/,
      /set to an older Claude Code version now runs that version/,
    ]) expect(rows().some((d) => gone.test(d)), String(gone)).toBe(false)
    for (const d of rows()) expect(/^[\x20-\x7e]*$/.test(d), `non-ASCII: ${d.slice(0, 60)}`).toBe(true)
  })

  it("What's New for 2.1.1-beta.3 is grouped by area", () => {
    const sentinel = /^(Sentinel |The same goes for Codex model notices|A copied Sentinel |A Sentinel model notice|With Codex on and no Codex check|When Sentinel's )/
    expect(rows().filter((d) => sentinel.test(d)).length).toBe(6)
    together(sentinel)
    together(/^Agent Canvas:/)
    together(/partner/i)
    together(/Claude Code hooks|settings\.json/)
    together(/helper scripts|their scripts/)
    together(/^Managed (sessions|accounts)/)
    // The folder-saving row sits with first-run setup, not at the end.
    expect(at(/is now saved exactly as you chose it/) + 1).toBe(at(/^First-run setup no longer moves on as if a folder were set/))
    expect(at(/^Codex accounts are now always added in the app/)).toBe(0)
    expect(at(/fall back to the GitHub command-line tool/)).toBe(rows().length - 1)
  })

  // 2.1.3-beta.39: the partner on another machine is the session helper's own terminal there (kind 'away'), so it opens in the folder with
  // nothing typed into it, whatever the prompt, the shell or the sign-in. The issues of a line typed at a prompt are gone with that line.
  it("the partner on another machine: the Feature Guide says it opens in the config's folder through the session helper, and no issue speaks of a prompt it must recognise", () => {
    expect(body('sessions')).toContain("On an SSH session it is a plain shell on the session's host, through the session helper there: it opens in the config's folder (in your home folder when that folder is not on the machine), with nothing typed into it, and it ends when you close the tab or quit (see The Machines page).")
    expect(all).not.toContain("An SSH session's partner shell is a connection of its own to the host")
    expect(all).not.toContain("An SSH session's partner shell opens in your home folder there")
    for (const s of APP_KNOWLEDGE_SECTIONS) {
      expect(s.body, s.id).not.toMatch(/recognises the host's first shell prompt|types (its|that) folder line|a password typed by hand counts/)
      // The UI offers no Skip while a partner connects.
      expect(s.body, s.id).not.toMatch(/After Skip|press(es|ed)? Skip during connect/)
    }
  })

  it('a command button aimed at the partner on another machine: what the press says, as the command bar says it', () => {
    expect(body('sessions')).toContain("A command button aimed at the partner on another machine types nothing while that partner has not started: the press opens it and the tab says Not typed: partner connecting. Press the button again and its line is typed; it does not wait for the shell's prompt, and the shell runs the line once it is up. If the session helper started no partner there, the tab says Not typed: partner not started, and the partner view says why.")
    expect(PARTNER_NOT_TYPED.connecting.text).toBe('Not typed: partner connecting')
    expect(PARTNER_NOT_TYPED.nothingStarted.text).toBe('Not typed: partner not started')
  })

  it("local project hooks: the checkout's own file is the only parent folder file said to be read, and the host's log is named one way", () => {
    const row = rows().find((d) => d.startsWith('While the HTTP Hooks Gateway switch is on, a session now adds to its settings file'))!
    expect(row).toContain("the checkout's own .claude/settings.local.json (for a worktree, the main checkout's). No other file in a parent folder's .claude is added, as Claude Code does not read those either")
    expect(row).not.toMatch(/Hooks in a parent folder's \.claude are not added/)
    const scope = body('settings-scope')
    expect(scope).toContain("No other file in a parent folder's .claude is read (Claude Code does not read those either)")
    expect(scope).not.toMatch(/A parent folder's \.claude is never read/)
    for (const sec of APP_KNOWLEDGE_SECTIONS) expect(sec.body, sec.id).not.toMatch(/conductor-shim\.log in the remote's Claude folder/)
    expect(rows().some((d) => d.includes('~/.claude/conductor-shim.log on the host'))).toBe(false)
    expect(rows().find((d) => d.startsWith('An SSH session now reads your ~/.claude/settings.json'))).toContain("noted in conductor-shim.log in the host's Claude folder (~/.claude; inside the container for a container session).")
  })

  it("the partner tip and the Combined Mode card say an SSH partner opens in the config's folder there, with no prompt to recognise", () => {
    const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.partner-terminal')!.variants.primary.body
    expect(tip).toContain("in the config's folder there (your home folder if that folder is not there)")
    expect(tip).not.toMatch(/recognise|password typed by hand/)
    const card = JSON.stringify(trainingSteps.find((st) => st.id === 'combined-mode')!)
    expect(card).not.toMatch(/recognises the host's shell prompt/)
  })

  // 2.1.3-beta.37 (canvas merge check NIT): an approval that was a mistake is
  // undone from chat (canvas_version_verdict reopen with the completed
  // canvas's id, canvas-mcp-tool.ts reopenCompleted); with another canvas of
  // the session open, the agent refuses and names Reopen, then Open, on the
  // canvas's row in the Library (reopenRefusal), the page's own name.
  it('the Agent Canvas card says how to undo an approval that was a mistake, from chat or from the Library', () => {
    const m = body('canvas-review-model')
    const signOff = m.indexOf('approving signs the artefact off and it moves to the project Library, where other sessions can view it read-only.')
    const undo = m.indexOf('If the approval was a mistake, tell the agent in chat which version to go back to: it brings the canvas back with that version open for review. With another canvas of the session open, bring it back yourself with Reopen on its row in the Library, then Open, and tell the agent again.')
    expect(signOff).toBeGreaterThan(-1)
    expect(undo).toBeGreaterThan(signOff)
    // The card's rule on notes and rounds still holds beside it.
    expect(m).toContain('only you can reopen a note or a whole round, never the agent.')
  })

  it('the scripts folder: what the app will not run, and how to clear what sits in a script\'s place or the lib folder\'s', () => {
    const t = body('troubleshooting')
    expect(t).toContain("A session may open without the resume list or the app's status line, or a Codex session without hooks, and the app log then names a script file or folder. The app runs its status line, the resume list and a Codex session's hooks only from its own copy of each script")
    expect(t).toContain('the app never deletes what a folder holds.')
    expect(t).toContain('the app log says the scripts/lib folder is not a real folder.')
    expect(t).toContain('close the app, move that file or folder out of the scripts folder, and start the app again.')
  })

  it('still said: remote project hooks: the lookup is described as it is, and a file the app does not add is never said not to run', () => {
    const r = body('remote-sessions')
    const scope = body('settings-scope')
    expect(r).toContain("The session helper on the machine runs the assistant's hooks and passes each event to the app; nothing is written to the session's terminal and nothing is put in your Claude Code folder there (~/.claude).")
    expect(r).toContain("Your own hooks on that machine, and the project's, run as well (see Which Claude Code hooks the app adds to a session).")
    expect(scope).toContain("on a machine you added a .git folder or file nearer the session's folder than the checkout git names marks the checkout, both as Claude Code does.")
    expect(scope).toContain('On a Windows machine you added, it adds one only when your account or the Administrators group owns the folder and the file, neither is a link, and no one else may write them. When the app does not add a project folder or file, the reason (owner, mode, link or type) is in the app log.')
    expect(scope).toContain("In every case Claude Code still reads the project's own settings files itself")
    expect(scope).toContain('so is your user settings file. A session on this computer while the switch is off or the gateway is not running does not get this merge. The HTTP Hooks Gateway,')
  })

  it('still said: canvas decisions: the Feature Guide and the known issue say where each tab gets one, and that none is dropped', () => {
    const m = body('canvas-review-model')
    expect(m).toContain('In a Claude Code tab the session helper holds, the helper keeps the decision and hands it to the agent at the end of its turn.')
    expect(m).toContain('A decision is never dropped.')
    expect(m).toContain('its canvas_inbox tool')
  })

  it('still said: Compact, model and effort: the screens on which nothing is typed, and vim mode in the Claude controls known issue', () => {
    expect(body('statusline')).toContain("or the screen is one the app does not recognise (for example an earlier Claude Code screen left above a shell, or vim mode's visual mode), nothing is typed")
  })

  it('still said: Windows launch: [ or ] in a path, node for the npm Claude Code, and a folder setup cannot save', () => {
    expect(body('first-run')).toContain('A folder that cannot be used, or that holds something else, is refused on that page')
    expect(body('known-issues')).toContain('The setup page What the app keeps can say a folder could not be saved, or after the restart that the app cannot write to it.')
  })

  it('still said: a script the app could not bring up to date at start, and what to do', () => {
    expect(all).toContain("If the app could not bring one of these scripts up to date at start (for example another program held the old copy open), it does not run that copy: the log says the script could not be brought up to date this run, and sessions start without what it serves until the app starts again. Close the other program, or let it finish, then restart the app.")
  })
})

// The last user-facing pass for 2.1.1-beta.3: the notes of the fixes that
// came last. The partner's folder line, the settings and
// config files the SSH setup leaves as they are, the folder step on every
// platform, the scripts folder made private at start, the project's new home,
// and the known issues each of them ships with. New rows and entries are
// pinned whole, so a later change to any of them is made here on purpose too.
describe('surfaces for the last 2.1.1-beta.3 fixes', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body
  const all = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')
  const entries = APP_KNOWLEDGE_SECTIONS.flatMap((s) => s.body.split('\n'))
  const rows = () => changelog.find((e) => e.version === '2.1.1-beta.3')!.changes.map((c) => c.description)

  it("What's New for 2.1.1-beta.3: the new rows read exactly as written, and the partner row says typing first keeps it at home", () => {
    for (const exact of [
      "On a Linux or macOS SSH host, the session's setup now keeps your ~/.claude.json's owner and links when it marks the session folder as trusted: the file keeps its owner (a new one is created 0600, as Claude Code creates it), and a ~/.claude.json that is a link stays a link, with the file it points at updated. A ~/.claude.json it could not change in place (for example one that is read-only, has a second name (a hard link), or belongs to another user) is left as it is and noted in conductor-shim.log in the host's Claude folder (~/.claude; inside the container for a container session), and Claude Code then asks once whether you trust the folder (see Known issues in the Feature Guide).",
      'At each start the app now makes the folder its session scripts run from private to your account. The scripts are the status line, the resume lists and the Codex hooks. If it cannot, sessions start without those extras and the app log says why (see Known issues in the Feature Guide).',
      'The project now lives at github.com/nubbymong/ai-code-conductor, and old links to it redirect there. The app finds updates there on its own; if no update shows, restart the app once.',
      "First-run setup no longer moves on as if a folder were set when it was not saved. If a folder is empty, is not a full path, or cannot be created or saved, the folder step stays open and says which folder, so you can choose another one.",
    ]) expect(rows(), exact.slice(0, 60)).toContain(exact)
    const partner = rows().find((d) => d.startsWith("The partner terminal of an SSH session now opens on the session's host"))!
    expect(partner).toContain('as long as you have not typed anything in the partner before then (a password typed by hand counts), and in your home folder there otherwise')
    const settings = rows().find((d) => d.startsWith('An SSH session now reads your ~/.claude/settings.json'))!
    expect(settings).toContain('A file it cannot read as JSON, or could not change in place (for example one that is read-only, has a second name (a hard link), or on a Linux or macOS host belongs to another user), is left as it is')
    expect(settings).toContain('on a Linux or macOS host it also keeps its permission bits and owner, and on a Windows host it takes the permissions of its folder (~/.claude)')
    // The new rows sit with their areas: the trust flag row right after the
    // settings row, the scripts folder row after the scripts rows, and the
    // new home row just before the update check row, which stays last.
    const at = (start: string) => rows().findIndex((d) => d.startsWith(start))
    expect(at('On a Linux or macOS SSH host, the session\'s setup now keeps your ~/.claude.json')).toBe(at('An SSH session now reads your ~/.claude/settings.json') + 1)
    expect(at('At each start the app now makes the folder its session scripts run from private')).toBe(at("The app's status line, the resume list and Codex's hooks now start only") + 1)
    expect(at('The project now lives at github.com/nubbymong/ai-code-conductor')).toBe(rows().length - 2)
    for (const d of rows()) expect(/^[\x20-\x7e]*$/.test(d), `non-ASCII: ${d.slice(0, 60)}`).toBe(true)
  })

  it('the local project hooks row keeps the home folder rule apart from where to put hooks for every session, and says writable by', () => {
    const row = rows().find((d) => d.startsWith('While the HTTP Hooks Gateway switch is on, a session now adds to its settings file'))!
    expect(row).toContain("No other file in a parent folder's .claude is added, as Claude Code does not read those either; put hooks meant for every session in the session folder's .claude or in ~/.claude/settings.json. Project hooks are never taken from your home folder or a folder above it.")
    expect(row).toContain("writable by your own per-user group is fine, but not by a group other accounts share, such as macOS's staff group.")
    expect(row).not.toMatch(/a folder above it: put hooks/)
    expect(body('settings-scope')).toContain('see the known issues about project hooks if one does not run in an app session.')
  })

  it("conductor-shim.log is placed inside the container for a container session, wherever the changelog's history names the host's Claude folder; the Feature Guide names it nowhere", () => {
    // 2.1.3-beta.39: the old route wrote that log; a tab through the session helper says what was not read in the app log.
    expect(all).not.toContain('conductor-shim.log')
    let named = 0
    for (const t of rows()) {
      let i = t.indexOf("conductor-shim.log in the host's Claude folder (~/.claude")
      while (i >= 0) {
        named++
        const after = t.slice(i + "conductor-shim.log in the host's Claude folder (~/.claude".length)
        expect(after.startsWith('; inside the container for a container session)'), t.slice(i, i + 120)).toBe(true)
        i = t.indexOf("conductor-shim.log in the host's Claude folder (~/.claude", i + 1)
      }
    }
    expect(named).toBeGreaterThanOrEqual(3)
  })

  it('what a remote session changes on its machine: its own settings file in the helper folder, and neither of your files', () => {
    const r = body('remote-sessions')
    expect(r).toContain("What a remote session changes on its machine. It reads your Claude Code settings there (~/.claude/settings.json) to build the session's own settings file, which goes into the session helper's folder there (~/.aicc, or aicc in your local application data on a Windows machine) and is removed once the session ends. Your settings.json and .claude.json there are not changed. Claude Code asks once whether you trust a folder it has not run in: answer it in the tab.")
    expect(r).not.toContain('marks the session\'s folder as trusted')
  })

  it('the folder step is described for every platform, with no example path that could be one machine\'s', () => {
    expect(body('first-run')).toContain("a full path, for example one with a drive letter or a network share (\\\\server\\share) on Windows, or one starting with / on macOS and Linux.")
    expect(body('providers')).toContain("Windows saves the folders in the registry; macOS and Linux save them in the app's settings file in your home folder.")
    expect(body('first-run')).toContain('After setup the data folder cannot be changed.')
  })

  // A Claude account's Make reviewer is a menu item, as a Codex account's is
  // (the menu on its line on the Accounts page), so the User Guide says so too.
  it('the User Guide names Make reviewer in the account\'s menu for both providers, as the Feature Guide does', () => {
    const root = path.resolve(__dirname, '..', '..', '..')
    const guide = fs.readFileSync(path.join(root, 'docs', 'USER_GUIDE.md'), 'utf8').replace(/\s+/g, ' ')
    expect(guide).toContain("Set it with **Make reviewer** in the account's menu, for a Codex or a Claude account.")
    expect(guide).toContain("so *This computer's Codex* (the account kept for a 2.1.1-beta.2 **Use this sign-in**) never does.")
    expect(guide).not.toMatch(/on a Claude account's row/)
    expect(guide).not.toMatch(/this computer's own Codex sign-in never does/)
  })

  it('still said: the scripts folder known issues and the reviewer menu read as the app behaves', () => {
    expect(body('code-review')).toContain("Choose it with Make reviewer in the account's menu, for a Codex or a Claude account, on the Accounts page.")
  })

  it('still said: the README says which drive the resources folder needs', () => {
    const readme = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'README.md'), 'utf8')
    expect(readme).toContain('| **Resources folder** | On a drive that keeps file permissions (NTFS on Windows), not a FAT or exFAT drive or a network share that does not keep them; otherwise the app\'s status line, the resume list and the Codex hooks are not used |')
  })
})

// The Codex reviewer is sent the change itself and runs no commands; the
// ~/.claude.json owner-only row joins the trust flag row; the Combined Mode
// card carries the partner's typing-first rule, as the tip and Known issues do.
describe('surfaces for the Codex review fix and the last 2.1.1-beta.3 text', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body
  const rows = () => changelog.find((e) => e.version === '2.1.1-beta.3')!.changes.map((c) => c.description)
  const at = (start: string) => rows().findIndex((d) => d.startsWith(start))

  it("What's New for 2.1.1-beta.3: the Codex review row and the ~/.claude.json owner-only row read exactly as written, the latter right after the trust flag row", () => {
    expect(rows()).toContain('Codex code reviews now receive the change itself and run no commands, so they work on Windows too, where a Codex review could not look at the change and asked for it instead. Uncommitted changes to tracked files and a range arrive as the git diff, as they do for a Claude review, and files you name arrive with their content. A change larger than 512 KB is refused, never cut.')
    const ownerOnly = "An SSH session's setup now keeps ~/.claude.json on a Linux or macOS host readable only by you, and sets it back to that if its permissions were widened."
    expect(rows().find((d) => d.startsWith(ownerOnly))).toBe(`${ownerOnly} On every connect, permissions on that file for its group or for other users are removed and yours are kept (0644 becomes 0600), with a line in conductor-shim.log in the host's Claude folder (~/.claude; inside the container for a container session). A ~/.claude.json with a second name (a hard link), or that belongs to another user, is left as it is.`)
    expect(at(ownerOnly)).toBe(at("On a Linux or macOS SSH host, the session's setup now keeps your ~/.claude.json") + 1)
    expect(rows().join('\n')).not.toContain('the file keeps its permission bits and owner')
  })

  it('the Feature Guide says what each reviewer is sent and that the Codex reviewer runs no commands', () => {
    const cr = body('code-review')
    expect(cr).toContain('The app sends the reviewer the change itself: the git diff of the uncommitted changes to tracked files, or of a range you name. For files you name, the Codex reviewer is sent their content, and the Claude reviewer reads them in the project. A change larger than 512 KB is refused, never cut.')
    expect(cr).toContain("The Codex reviewer runs no commands and cannot read or change files: it reviews what it is sent, plus the AGENTS.md files Codex loads by itself, where there are any: the reviewer account's, which holds your own instructions unless that account has its own, and the project's. The Claude reviewer can also read other files in the project.")
    expect(cr).not.toMatch(/Codex reviewer (reads|runs git)/)
  })

  it('the Feature Guide says your own Codex instructions go before every run on an added account (#866)', () => {
    const codex = body('codex')
    expect(codex).toContain("Before every Codex run on such an account (a session, a code review, Sentinel's analysis or an Insights report), the app copies your AGENTS.md")
    // Cloud agents is retired: no Codex agent starts, so no surface says one does.
    for (const s of APP_KNOWLEDGE_SECTIONS) expect(s.body, s.id).not.toMatch(/Codex agents|a session, an agent|session or agent/)
    expect(codex).toContain("So each of these runs follows your instructions, as it does on your own sign-in. It follows your file at the account's next run and goes when you remove yours.")
    // A copy put there by hand is followed from then on: the guide and the changelog line both say so.
    const clause = 'says the same as yours follows yours from then on, and goes when yours goes.'
    expect(codex).toContain(`A copy there that ${clause}`)
    expect(changelog.find((e) => e.version === '2.1.3-beta.42')!.changes.find((c) => c.description.includes('(AGENTS.md)'))!.description).toContain(`a copy there that ${clause}`)
  })

  // 2.1.3-beta.8: a Codex review passes no model, so the card names none.
  // The asking session can choose the model and
  // the effort; unset, the defaults below; every review names what it ran on.
  it("the Feature Guide says what a review runs on: the asking session's choice from the reviewer's lists, else the defaults, and that every review names it; it names no model", () => {
    const cr = body('code-review')
    expect(cr).toContain('The session that asks for a review can choose the model and the effort it runs on, from the models and levels that reviewer offers')
    expect(cr).toContain('Any other choice is refused with the list of what it can choose, and nothing runs.')
    // Review round 1 (M1): a Codex review left unset names no model, as before.
    expect(cr).toContain("Left unset, a Codex review runs on the reviewer account's default Codex model at medium effort.")
    expect(cr).not.toMatch(/first model your installed Codex lists/)
    expect(cr).toContain("A Claude review left unset runs on Claude Code's own default model and effort for the reviewer account, or on the ones ANTHROPIC_MODEL and CLAUDE_CODE_EFFORT_LEVEL set in the app's environment; while CLAUDE_CODE_EFFORT_LEVEL is set, a chosen effort is refused, because Claude Code would not use it.")
    expect(cr).toContain("Every review ends with a line that names the model and the effort it ran on, and where each came from: the asking session's choice, the default, or the app's environment.")
    // Review round 1 (m1, n3): what nothing confirms is said as requested.
    expect(cr).toContain("Where nothing confirms a value, the line says it was requested, not confirmed: a Claude review's effort (Claude Code does not report it), a Claude review's model when Claude Code reports none, and a Codex review's effort when no model was chosen.")
    expect(cr).toContain("A Codex review with no model chosen says its model is the account's default, not named. When Claude Code reports more than one model, the line lists them all.")
    expect(cr).not.toMatch(/gpt/i)
  })

  it("the Combined Mode card no longer says typing first keeps the partner at home: nothing is typed into it", () => {
    const card = JSON.stringify(trainingSteps.find((st) => st.id === 'combined-mode')!)
    expect(card).toContain("Opens in the working directory locally; on an SSH session it runs on the host, in the config's folder there")
    expect(card).not.toContain('if you have not typed in it first')
  })
})

// S18 (2026-10-12): GPT-6-Sol and GPT-6-Luna join the Codex model picker for
// Codex 0.156.1, and GPT-5.5 retires from Codex with ChatGPT sign-in on
// October 14, 2026 (OpenAI's Codex models page, read 2026-10-12). The What's New
// row and the known issue are pinned whole. The models and the picker choice
// they name must be ones the Codex picker offers under those labels, so this
// text needs the registry entries that add the two models.
describe('surfaces for GPT-6-Sol and GPT-6-Luna, and the GPT-5.5 retirement', () => {
  const beta3 = () => changelog.find((e) => e.version === '2.1.1-beta.3')!.changes
  const rows = () => beta3().map((c) => c.description)
  const ROW = 'GPT-6-Sol and GPT-6-Luna are in the Codex model picker. Codex lists both from version 0.156.1, the newest Codex this release is tested with. OpenAI names them as the replacements for GPT-5.5, which retires from Codex with ChatGPT sign-in on October 14, 2026 (see Known issues in the Feature Guide).'
  const ENTRY = 'GPT-5.5 retires from Codex with ChatGPT sign-in on October 14, 2026, OpenAI says; the retirement does not apply to the OpenAI API. Codex itself still lists GPT-5.5, so it stays in the model picker, but from that date a Codex config set to GPT-5.5 on an account signed in with ChatGPT needs another model. Workaround: edit the config and pick a model your account offers: GPT-6-Sol, which OpenAI names as the replacement on Plus, Pro, Business, Enterprise and Edu plans when available, or "Default: follows Codex".'

  it("What's New for 2.1.1-beta.3 has the row, read exactly as written, in plain ASCII, right after the Codex review row", () => {
    expect(rows()).toContain(ROW)
    expect(ROW).toMatch(/^[\x20-\x7E]+$/)
    expect(rows().indexOf(ROW)).toBe(rows().findIndex((d) => d.startsWith('Codex code reviews now receive the change itself')) + 1)
    expect(beta3().find((c) => c.description === ROW)!.type).toBe('improvement')
  })

  it('names models and a choice the Codex picker offers, under the labels it shows, GPT-5.5 still among them', () => {
    const labels = codexModelOptions(registryJson as unknown as ModelRegistry).map((o) => o.label)
    for (const l of ['GPT-6-Sol', 'GPT-6-Luna', 'GPT-5.5', 'Default: follows Codex']) expect(labels, l).toContain(l)
  })

  it('still said elsewhere: Known issues has the GPT-5.5 retirement, read exactly as written, in plain ASCII, after the Codex on another machine entry', () => {
    expect(ENTRY).toMatch(/^[\x20-\x7E]+$/)
  })
})

// The 2.1.1 stable release text, written for someone coming from 2.1.0: one
// What's New entry for everything since 2.1.0 (the beta entries stay as the
// history), whose known issues each carry a workaround and each have a Known
// issues entry in the Feature Guide, which Ask Conductor also reads.
describe('2.1.1: the stable entry and its known issues', () => {
  const stable = () => changelog.find((e) => e.version === '2.1.1')!
  const rows = () => stable().changes.map((c) => c.description)
  const knownIssues = () => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body
  const paraStarting = (start: string) => knownIssues().split('\n').find((p) => p.startsWith(start))

  it('is the newest entry of the 2.1.1 line, under the bare version, and still leaves every 2.1.1 beta entry in place', () => {
    // Later releases (2.1.2 on) sit above it; no 2.1.1 prerelease does.
    expect(changelog.find((e) => e.version === '2.1.1' || e.version.startsWith('2.1.1-'))).toBe(stable())
    for (const v of ['2.1.1-beta.3', '2.1.1-beta.2', '2.1.1-beta.1', '2.1.0']) expect(changelog.some((e) => e.version === v), v).toBe(true)
  })

  it('names each known issue as one, with what to do, and the pinned version as a notice', () => {
    const issue = (re: RegExp) => rows().filter((d) => d.startsWith('Known issue: ') && re.test(d))
    for (const [re, todo] of [
      [/Up to date when a newer release is out/, /restart the app once while online/],
      [/Up to date when it cannot reach GitHub/, /Releases page on GitHub/],
      [/a Mac on 2\.1\.0 is not offered 2\.1\.1/, /On macOS 12, stay on 2\.1\.0\./],
      [/shell is zsh/, /Type cd and the folder/],
      [/if you used Codex in 2\.1\.0/, /Add Codex account in Settings, Accounts/],
      [/GPT-5\.5 retires from Codex/, /pick one your account offers/],
      [/newer than 0\.156\.1/, /install Codex 0\.156\.1/],
      [/plain English letter, a digit or ordinary punctuation/, /run the installer again/],
      [/debug port 9222 is in use/, /Sign out of Windows and back in, or restart the computer; Vision then starts as usual./],
    ] as const) {
      const found = issue(re)
      expect(found, String(re)).toHaveLength(1)
      expect(found[0], String(re)).toMatch(todo)
    }
    const notice = rows().filter((d) => d.startsWith('Notice: '))
    expect(notice).toHaveLength(1)
    expect(notice[0]).toMatch(/Claude Code version .* is no longer used/)
  })

  // 2.1.3-beta.11 raised the newest tested Codex past
  // 0.156.1. The 2.1.1 What's New row is history and keeps the version 2.1.1
  // was tested with; the Feature Guide entry, which Ask Conductor reads today,
  // follows the version the app checks.
  it('names the Codex version this release is tested with, as the app checks it', async () => {
    const { CODEX_MAX_TESTED_VERSION } = await import('../../../src/main/providers/codex/cli-contract')
    expect(rows().some((d) => d.includes('newer than 0.156.1,'))).toBe(true)
    expect(paraStarting(`This release is tested with Codex up to version ${CODEX_MAX_TESTED_VERSION}.`)).toBeDefined()
  })

  it('never presents 2.1.1 itself as a beta, and stays plain ASCII with no em dash', () => {
    for (const text of [stable().highlights ?? '', ...rows()]) {
      expect(text, text.slice(0, 60)).toMatch(/^[\x20-\x7E]+$/)
      expect(text, text.slice(0, 60)).not.toMatch(/this beta|2\.1\.1 beta|pre-?release of 2\.1\.1/i)
    }
  })

  it('every line that names the macOS 13 floor says what a Mac on macOS 12 does', () => {
    const texts = [stable().highlights ?? '', ...rows()].filter((t) => /macOS 13/.test(t))
    expect(texts.length).toBeGreaterThanOrEqual(3)
    for (const t of texts) expect(t, t.slice(0, 60)).toMatch(/on macOS 12, stay on 2\.1\.0\./i)
  })

  it('the summary sends readers to the Known issues section by its title, and claims no more than it holds', () => {
    const section = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!
    expect(stable().highlights).toContain(`${section.title} in the Feature Guide has the full list`)
    expect(stable().highlights).not.toMatch(/every known issue with its workaround/)
  })

  it('the non-English folder line keeps the beta.3 condition that the new folder is on this computer\'s own disk', () => {
    const disk = "on this computer's own disk (not a USB drive, a FAT or exFAT drive or a network share)"
    const row = rows().find((d) => d.startsWith('Known issue: on Windows, the app does not find its data or resources folder'))
    expect(row).toBeDefined()
    expect(row).toContain(`a new folder ${disk} whose full path holds only plain English letters`)
  })

  // 2.1.3-beta.40 (lane LEG39, PR 6): the 2.1.1 What's New rows keep what they said; the Feature Guide paragraphs they pointed at (the remote
  // attention hook, the zsh partner) described the old SSH path and are gone, so the guide no longer carries those limits.
  it('the 2.1.1 SSH rows are still there, and the Feature Guide no longer carries the old path\'s limits', () => {
    const ssh = rows().find((d) => d.startsWith('SSH: '))
    expect(ssh).toContain('(Linux and macOS hosts; an SSH Persistent session started before the update gets it once you End it and start it again)')
    // 2.1.3-beta.39: the guide's own entries went with the route they were about; the rows here are history.
    expect(paraStarting('Remote attention needs the Claude that is running to have started')).toBeUndefined()
    const zsh = rows().find((d) => d.startsWith('Known issue: on an SSH host whose shell is zsh'))
    expect(zsh).toContain('and possibly on another host whose shell is zsh, at least when the app runs on Windows, the SSH session')
  })

  it('still said elsewhere: the newer-Codex entry says it runs with no notice, as a newer Claude Code does, and what Sentinel\'s version check reads', () => {
    const src = (...p: string[]) => fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', ...p), 'utf8')
    const entry = paraStarting('This release is tested with Codex up to version')
    const models = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'renderer', 'codex-models.ts'), 'utf8')
    expect(models).toContain("label: 'Default: follows Codex'")
  })

  it('still said: has a Known issues entry with a workaround for each issue new in the stable text', () => {
    const updates = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'updates')!.body
    expect(updates).toContain('On macOS 12, stay on 2.1.0.')
    expect(paraStarting('This release is tested with Codex up to version')).toContain('Workaround, if anything misbehaves with it: install Codex')
  })

  it('still said: the newer-Codex entry says it runs with no notice, as a newer Claude Code does, and what Sentinel\'s version check reads', () => {
    const section = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
    const entry = paraStarting('This release is tested with Codex up to version')
    expect(entry).toContain("A newer Codex runs with no notice, as a newer Claude Code does; Sentinel (when it is on) shows it in Codex's row, whose version check reads newer, or untested until Sentinel has checked that version.")
    expect(entry).toContain("A closed Codex account's allowance is read on a newer Codex too: an answer the app cannot read gives no figure, and the account keeps the last one, with its age.")
    expect(section('sentinel')).toContain('A newer version of either assistant raises no finding by itself: the analysis of its release notes says whether it breaks anything. A Codex older than the app supports is a breaking finding (Codex sessions will not start with it); it closes once Codex is updated and Sentinel checks again.')
    expect(section('providers')).toContain('Codex needs version 0.153.4 or newer. ')
    expect(entry).toContain("A model a newer Codex adds shows up in the model picker by itself: the picker lists the installed Codex's own models.")
  })

  it('still said: the user guide and the README say a newer Codex runs with no notice', () => {
    const read = (...p: string[]) => fs.readFileSync(path.resolve(__dirname, '..', '..', '..', ...p), 'utf8')
    expect(read('docs', 'USER_GUIDE.md')).toContain('(0.180.0) runs with no notice')
    expect(read('README.md')).toContain("tested up to 0.180.0 (a newer one runs with no notice; Sentinel's Codex row shows the version found against the newest tested)")
  })
})

// 2.1.3-beta.39: persistence is the session helper's, not tmux's, and a host it has no build for starts nothing and says No helper build.
// So the 2.1.3-beta.5 entry about a host with no tmux copy to fetch is gone.
it('no issue says a 32-bit ARM or FreeBSD host runs an SSH Persistent session without tmux', () => {
  const k = APP_KNOWLEDGE_SECTIONS.find((x) => x.id === 'known-issues')!.body
  expect(k).not.toContain('without tmux persistence')
  expect(APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')).toContain('No helper build')
})

// The saved configs paragraph and the training card say what a dropped link does: the app's own tries (about 95 seconds, the release notes' words), or Persistent.
it('a session on a machine is not said to end when the connection drops unless Persistent is on', () => {
  const sessions = APP_KNOWLEDGE_SECTIONS.find((x) => x.id === 'sessions')!.body
  expect(sessions).not.toContain('ends when the connection drops, unless Persistent is on')
  expect(sessions).toContain('A session on a machine comes back by itself when a dropped connection returns within about 95 seconds, and ends after that, or when you close its tab or quit; with Persistent on in the Session behaviour group the machine keeps it until you end it, and the app goes on trying the machine however long the link is down. A machine that cannot keep sessions')
  expect(sessions).toContain('ends one when the connection drops, Persistent or not.')
  const card = trainingSteps.find((x) => x.id === 'session-options')!.summary
  expect(card).not.toContain('survives a dropped link')
  expect(card).toContain('with **Persistent** on, a machine that can keep sessions holds it until you end it, and the app goes on trying the machine after a dropped link; without it, the session comes back when the link returns within about 95 seconds')
})

// 2.1.3-beta.6 user-facing sweep: the Machines page and the session helper
// (#693, #697) and Codex resume by real folder (#696), said where a user looks,
// so a later edit cannot drop them silently.
describe('the 2.1.3-beta.6 sweep', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
  const tip = (id: string) => TIPS_LIBRARY.find((t) => t.id === id)!.variants.primary.body
  const card = (id: string) => (trainingSteps.find((s) => s.id === id)!.highlights ?? []).join('\n')
  const entry = changelog.find((e) => e.version === '2.1.3-beta.6')!

  it('the Services section says This computer\'s card reads failed or not installed and turns the pill Down', () => {
    const s = body('services')
    expect(s).toContain('session helper')
    // 2.1.3-beta.32 (lane L10 pass 2): the Services overlay v3 draws This computer's helper as a card that reads failed or not installed, and off.
    expect(s).toContain('It reads failed or not installed, with the reason, while the helper has failed or is not installed, and Services in the title bar then reads Down')
    expect(s).not.toContain('holder')
  })

  it('the Codex section says a conversation in a linked folder resumes by the folder the link leads to', () => {
    expect(body('codex')).toContain('reached through a link (a symbolic link, or a junction on Windows) counts as the folder the link leads to')
  })

  it('the tips name the Session helper card and what the setting does', () => {
    // 2.1.3-beta.43 (#850): the overlay is one card for each machine; its session helper is one of its blocks.
    expect(tip('tip.services-panel')).toContain('one card for each machine, This computer first, with everything that runs there')
    expect(tip('tip.services-panel')).not.toContain('holder')
  })

  it('the Settings card says the session helper has no switch, and no card names one', () => {
    expect(card('settings')).toContain('Session helper -- it has no switch')
    expect(card('combined-mode')).toContain('as the session helper holds it')
    for (const id of ['settings', 'combined-mode']) expect(card(id), id).not.toContain('through the session helper**')
  })

  it('the Settings card names what the session helper does not hold, beside what it does', () => {
    const line = card('settings').split('\n').find((l) => l.startsWith('Session helper -- '))!
    expect(line).toContain('it holds every terminal on this computer (not a terminal run as administrator, the partner terminal of a tab on another machine, or the tabs the app opens for a sign-in or to install or update a program), so on Windows')
  })

  it('the release warning names what stays outside the helper, the job case and the way back', () => {
    const w = entry.warnings!.join('\n')
    expect(w).toContain('is a preview and is off by default')
    expect(w).toContain('SSH tabs and their partner terminals, a terminal run as administrator')
    expect(w).toContain("Where the Machines page says Windows keeps the helper inside the app's own job, such a terminal ends with the app instead.")
    expect(w).toContain('surviving a crash is not promised there yet')
    expect(w).toContain('To go back to 2.1.3-beta.5')
    const services = entry.changes.find((c) => c.description.startsWith('The Services panel has a sixth card'))!.description
    expect(services).toContain('so the Services pill reads Down')
    expect(services).not.toContain('holder')
  })
})

// 2.1.3-beta.7 user-facing sweep: Claude Code and Codex sessions through the
// session helper (#705) named everywhere the plain-terminal switch is, its two
// known issues, the uninstall clean-up and installer look (#707), and the
// release's own lines, so a later edit cannot drop them silently.
describe('the 2.1.3-beta.7 sweep', () => {
  const AGENT_SWITCH = 'Claude Code and Codex sessions through the session helper'
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
  const tipOf = (id: string) => TIPS_LIBRARY.find((t) => t.id === id)!
  const step = (id: string) => trainingSteps.find((s) => s.id === id)!
  const entry = changelog.find((e) => e.version === '2.1.3-beta.7')!

  it('the Services section counts the held sessions and names no switch', () => {
    const s = body('services')
    expect(s).toContain('Claude Code and Codex sessions included.')
    expect(s).not.toContain('reads off')
    expect(s).not.toContain(AGENT_SWITCH)
    expect(s).not.toContain('holder')
  })

  it('the installer paragraph says the uninstaller removes the helper folder and the pages share one look', () => {
    const p = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).find((b) => b.includes('On Windows the installer opens with a Welcome page'))!
    // 2.1.3-beta.18 section 7.1: the uninstall also removes the Codex pick folders.
    expect(p).toContain("removes the session helper's own folder, and the folders a Codex session's resume list left in your temp folder when that temp folder is inside your user folder; an update leaves all of them in place")
    expect(p).toContain('Every page of the installer and the uninstaller has the same light look')
  })

  it('the sessions-through-the-helper tip names no switch and opens the Machines page', () => {
    const t = tipOf('tip.agent-sessions-helper')
    expect(t.variants.primary.shortText.length).toBeLessThan(60)
    expect(t.variants.primary.actionTarget).toBe('machines')
    expect(t.variants.primary.body).not.toContain(AGENT_SWITCH)
    expect(t.variants.primary.body).not.toMatch(/On by default|Turn it off|their own switch/)
    // 2.1.3-beta.38 (RECP3 PR 2): ended after a crash on a Mac or Linux only.
    expect(t.variants.primary.body).toContain('On a Mac or Linux it is ended after a crash and its tab resumes the conversation.')
    expect(t.provider).toBeUndefined()
    expect(`${t.variants.primary.title} ${t.variants.primary.body}`).not.toMatch(/\u2014/)
  })

  it('the Settings and Machines cards name no switch for the session helper', () => {
    expect((step('settings').highlights ?? []).join('\n')).not.toContain(AGENT_SWITCH)
    const machines = step('machines')
    expect(machines.summary).not.toContain(AGENT_SWITCH)
    expect(machines.howToTrigger!.map((h) => h.value).join('\n')).not.toMatch(/session helper/)
    expect(machines.bullets.join('\n')).toContain('Every terminal on this computer is held by the session helper')
  })

  it('the README says the helper holds every terminal, and names no switch', () => {
    const readme = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'README.md'), 'utf8')
    const line = readme.split('\n').find((l) => l.startsWith('- **Machines and the session helper**'))!
    expect(line).toContain('It holds every terminal on this computer')
    expect(line).not.toContain('through the session helper**')
    expect(line).not.toContain(AGENT_SWITCH)
  })

  it('the release warning names the preview, the crash end, the Windows whole-tree end and the way back', () => {
    const w = entry.warnings!.join('\n')
    expect(w).toContain("This beta series begins moving the app's background services")
    expect(w).toContain(`${AGENT_SWITCH} (Settings, General, under Terminal) is a preview and is off by default`)
    expect(w).toContain('when you open the app again, it is ended and its tab resumes the conversation')
    expect(w).toContain('ending such a session also ends every program it started')
    expect(w).toContain('To go back to 2.1.3-beta.6')
    const all = entry.changes.map((c) => c.description).join('\n')
    for (const said of [
      `New in Settings, General, under Terminal: ${AGENT_SWITCH}`,
      'now gets the Ctrl+C its terminal sends',
      'no longer keeps any of the app\'s open files or network ports',
      'terminal text is drawn in JetBrains Mono again',
      'the Saved and Running tabs now fit',
      'no longer shows a Desktop notifications (coming soon) box',
      'while an Insights report runs no longer leaves Claude Code running',
      'no longer leaves a console host (conhost.exe) running',
      'Usage bars no longer redraw on every status update from every session',
      'update their terminal once a second',
      'now keep one light look on every page',
      'Uninstalling on Windows now ends the terminals and sessions the session helper still holds',
    ]) expect(all).toContain(said)
    for (const text of [entry.highlights ?? '', ...entry.warnings!, ...entry.changes.map((c) => c.description)]) expect(text, text.slice(0, 40)).not.toMatch(/—/)
    // #706 and #708 measured no CPU gain, so no line claims the app does less work.
    expect(`${entry.highlights}\n${all}`).not.toMatch(/less work/i)
  })

  it('still said: the Machines section says there is no switch, names the agent rows and their End, and no longer says agents never start through it', () => {
    expect(body('pages')).toContain('and the Claude Code and Codex sessions it holds, each with End')
  })
})

// 2.1.3-beta.8 user-facing sweep: on Windows an update with Save sessions keeps the
// terminals the session helper holds (#713, #717), held Claude Code sessions
// send their hooks through the helper (#718, off by default), the helper's
// wait for its program (#710) and its own C runtime (#719), the Codex review's
// model (#712) and the vision browser's two fixes (#715), so a later edit
// cannot drop them silently.
describe('the 2.1.3-beta.8 sweep', () => {
  const PLAIN_SWITCH = 'Plain terminals through the session helper'
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
  const tipOf = (id: string) => TIPS_LIBRARY.find((t) => t.id === id)!
  const step = (id: string) => trainingSteps.find((s) => s.id === id)!
  const entry = changelog.find((e) => e.version === '2.1.3-beta.8')!
  const readme = () => fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'README.md'), 'utf8')

  it('the installer paragraph says the app check closes only your own copy and waits at its save dialog (#720)', () => {
    const p = body('providers')
    expect(p).toContain('If your own copy of AI Dev Conductor is still running from the folder being installed, the installer asks it to close')
    expect(p).toContain("while the app shows its save dialog, the installer waits, so answer the dialog, and choose Retry if the installer's box is showing")
  })

  it('no surface says the helper needs the Visual C++ runtime, or that Save sessions at an update ends a terminal a crash kept', () => {
    const all = [
      ...APP_KNOWLEDGE_SECTIONS.map((s) => s.body),
      ...TIPS_LIBRARY.map((t) => t.variants.primary.body),
      JSON.stringify(trainingSteps),
      readme(),
    ].join('\n')
    expect(all).not.toMatch(/Visual C\+\+|VCRUNTIME/i)
    expect(all).not.toMatch(/Re-attach it first to keep it/i)
    // The update dialog's buttons are Keep running and Close all: no surface tells a person to choose "Save".
    const notes = [entry.highlights ?? '', ...entry.warnings!, ...entry.changes.map((c) => c.description)].join('\n')
    expect(`${all}\n${notes}`).not.toMatch(/\bchoos(?:e|ing) (?:\*\*)?Save\b(?! sessions)/)
  })

  it('the one-time Codex question is put before the sessions, never after the release notes', () => {
    // 2.1.3-beta.42 (WAIT42 PR 7, #825): the question decides how a session starts, so it comes before the sessions; the release notes come after them.
    const userGuide = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'docs', 'USER_GUIDE.md'), 'utf8').replace(/\s+/g, ' ')
    const guide = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join(' ')
    expect(guide).toContain('After updating, the app asks you once whether you use Codex, before your sessions come back: Yes, set up Codex, or No')
    expect(userGuide).toContain('After updating, before your sessions come back, CCC asks you once **Do you use Codex?**:')
    expect(`${guide} ${userGuide}`).not.toMatch(/after the release notes,? (?:the app|CCC) asks/i)
  })

  it('a Windows tip for Save sessions at an update, and the cards and the README say it', () => {
    const t = tipOf('tip.update-keeps-terminals')
    expect(t.platforms).toEqual(['win32'])
    expect(t.provider).toBeUndefined()
    expect(t.variants.primary.shortText.length).toBeLessThan(60)
    // 2.1.3-beta.44: there is no switch to open.
    expect(t.variants.primary.actionTarget).toBeUndefined()
    expect(t.variants.primary.body).not.toContain('switch')
    // 2.1.3-beta.32 (lane L10): the update dialog's buttons are Keep running and Close all (lane L15)
    expect(t.variants.primary.shortText).toContain('Keep running')
    expect(t.variants.primary.body).toContain('Choose **Keep running** when the app asks before an update')
    expect(t.variants.primary.body).toContain('then finish the installer soon')
    // 2.1.3-beta.32 (lane L10): the update dialog's buttons are Keep running and Close all (lane L15)
    expect(t.variants.primary.body).toContain('Close all ends them instead.')
    expect(`${t.variants.primary.title} ${t.variants.primary.body}`).not.toMatch(/—/)
    const machines = (step('machines').highlights ?? []).join('\n')
    // 2.1.3-beta.32 (lane L10): the update dialog's buttons are Keep running and Close all (lane L15)
    expect(machines).toContain('On Windows, choose **Keep running** when you update the app and each held Terminal or Partner terminal keeps running')
    // Agent sessions the helper holds end after a crash (#713); since
    // 2.1.3-beta.17 B1 Save sessions keeps them on Windows.
    // 2.1.3-beta.38 (RECP3): on Windows it outlives a crash; on macOS and Linux it is still ended.
    expect(machines).toContain('A Claude Code or Codex session has **End** only. After a crash on Windows it waits 30 minutes for the app')
    // After an update with Save sessions the new version
    // reopens the tabs by itself (no Resume to press); fix round 4: main hears
    // at the start which tabs come back, so there is no five-minute limit.
    // 2.1.3-beta.32 (lane L10): the update dialog's buttons are Keep running and Close all (lane L15)
    expect(machines).toContain('On Windows, **Keep running** at an update keeps it running: the new version reopens its tab by itself, with nothing asked, once the pages that decide how a session starts are done (the release notes come after the sessions are back), and the tab shows the same session again, however long those pages stay open')
    // 2.1.3-beta.38 (RECP3): it waits 30 minutes for the new version, not a terminal's two.
    expect(t.variants.primary.body).toContain('a Claude Code or Codex session waits 30 minutes for the new version, a plain terminal two minutes')
    expect([machines, t.variants.primary.body].join(' ')).not.toMatch(/five minutes/)
    expect([machines, t.variants.primary.body].join(' ')).not.toMatch(/resume your sessions within/)
    // 2.1.3-beta.32 (lane L10): the update dialog's buttons are Keep running and Close all (lane L15)
    expect((step('settings').highlights ?? []).join('\n')).toContain('or through an update when you choose **Keep running**')
    // Combined Mode reads the same for either assistant, so it names no provider.
    // 2.1.3-beta.32 (lane L10): the update dialog's buttons are Keep running and Close all (lane L15)
    expect((step('combined-mode').highlights ?? []).join('\n')).toContain('On Windows it also keeps running through an app update when you choose **Keep running**')
    const line = readme().split('\n').find((l) => l.startsWith('- **Machines and the session helper**'))!
    // 2.1.3-beta.32 (lane L10): the update dialog's buttons are Keep running and Close all (lane L15)
    expect(line).toContain('On Windows they also keep running through an app update when you choose Keep running')
    // The update dialog's button is named exactly, as every other surface names it.
    const dialog = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'renderer', 'components', 'KeepRunningDialog.tsx'), 'utf8')
    expect(dialog).toContain("keepRunning: 'Keep running'")
  })

  // QWARN40 recheck 2 (NIT): "Closing asks each session to exit and stops what still runs after 5 seconds" is not true of
  // every row. A working SSH session its host does not keep is a row too, and at a close it gets no exit keys and no 5
  // seconds: gracefulExitPty closes its connection at once, as session-input types into no SSH tab. The Feature Guide and
  // What's New say so in the same words.
  it('the Feature Guide and What\'s New say that a close asks the sessions on this computer to exit, and disconnects an SSH session its host does not keep at once', () => {
    const sessions = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'sessions')!.body
    const said = changelog.find((e) => e.version === '2.1.3-beta.40')!.changes.find((c) => c.description.startsWith('Closing or updating the app now lists'))!.description
    const WORDS = 'Closing asks each session on this computer to exit and stops what still runs after 5 seconds; an SSH session its host does not keep is disconnected at once; an update ends the sessions it does not keep at once.'
    expect(sessions).toContain(WORDS)
    expect(said).toContain(WORDS)
    expect(sessions).not.toContain('Closing asks each session to exit')
    expect(said).not.toContain('Closing asks each session to exit')
  })

  it('the release notes carry the update warning, the way back and every change line', () => {
    const w = entry.warnings!.join('\n')
    expect(w).toContain("This beta series begins moving the app's background services")
    expect(w).toContain('the update to this version still ends the held terminals open in tabs')
    expect(w).toContain('the version you update from decides what an update does')
    expect(w).toContain('To go back to 2.1.3-beta.7')
    const all = entry.changes.map((c) => c.description).join('\n')
    for (const said of [
      'choosing Save sessions on the update dialog now keeps the terminals the helper holds running through an app update',
      'on a PC without it the helper could not start, and terminals started the usual way',
      'A held terminal that no tab shows, such as one a crash left, keeps running too',
      'Close sessions ends them, as before',
      'a Claude Code session the helper holds now sends its hook events to the app through the session helper',
      'a preview, off by default',
      'no longer wakes about 40 times a second',
      "no longer needs Microsoft's Visual C++ runtime",
      "runs on your reviewer account's default Codex model",
      'multi_agent_v2, sleep_tool and the agents setting',
      "the vision browser no longer keeps the app's files open after the app ends",
      'closed on every way the app exits, including an update install',
      'the installer now closes only your own copy of AI Code Conductor that runs from the folder being installed',
      'In a normal install it asks the app to close first, and while the app shows its save dialog the installer waits for you instead of ending it',
    ]) expect(all).toContain(said)
    for (const text of [entry.highlights ?? '', ...entry.warnings!, ...entry.changes.map((c) => c.description)]) expect(text, text.slice(0, 40)).not.toMatch(/—/)
    // #710 measured no CPU figure, so no line claims one.
    expect(`${entry.highlights}\n${all}`).not.toMatch(/less work|faster|% CPU/i)
  })

  it('still said: the Feature Guide and the README say what the dialog says, and that an update with Save sessions asks nothing', () => {
    const sessions = body('sessions')
    expect(sessions).toContain('Closing or updating with sessions open. The app asks first, under Close the app, or Update and restart for an update: a chip for each running session (its assistant\'s logo, its name and its machine\'s own name; counts by assistant and by machine when there are many), how many run and how many are kept, and Keep running, Close all and Cancel.')
    expect(sessions).toContain('At a quit, with Keep running, the Claude Code and Codex sessions stop and pick up their conversations at the next launch, except over SSH: an SSH Persistent session keeps running on its host and reconnects, and another SSH session stops and starts again then.')
    expect(sessions).toContain('A tab the app opened to sign in on a machine you added, or to install or update a program, is never saved: it closes and does not come back.')
    expect(body('updates')).toContain('each session carries on as it was, on the account it was on.')
    expect(body('accounts')).toContain('each session carries on as it was, on the account it was on.')
  })
})

// 2.1.3-beta.9 user-facing sweep: an Insights report for a Claude Code account
// through the session helper (#722, off by default), the installer's reasons,
// the files an uninstall left and the elevated check (#725), console hosts a
// run ended from outside left (#725), the helper folder held terminals run
// from (#727), the vision browser a run could not end (#727), the SSH start's
// lookup of ssh.exe (#724) and the app's own typing in one place (#723, #726),
// so a later edit cannot drop them silently.
describe('the 2.1.3-beta.9 sweep', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
  const step = (id: string) => trainingSteps.find((s) => s.id === id)!
  const entry = changelog.find((e) => e.version === '2.1.3-beta.9')!
  const notes = () => [entry.highlights ?? '', ...entry.warnings!, ...entry.changes.map((c) => c.description)]

  it('the installer paragraph says the elevated install checks, why a copy was not ended, and what an uninstall left (#725)', () => {
    const p = body('providers')
    expect(p).toContain('An install for everyone that you approve with your own administrator account runs the same check before it writes any file.')
    expect(p).toContain('After an uninstall for everyone from the Program Files folder, those files are removed when Windows next restarts, and until then an install for everyone into that folder stops and says to restart Windows first.')
    // The #720 sentences are still there, unchanged.
    expect(p).toContain("and choose Retry if the installer's box is showing")
  })

  it('troubleshooting says the next start ends the console hosts a run ended from outside left (#725)', () => {
    const t = body('troubleshooting')
    expect(t).toContain('On Windows, when the app was ended from outside (in Task Manager, for example) or crashed, a console host of one of its terminals (Console Window Host in Task Manager) can stay behind.')
    expect(t).toContain("The next start of the app ends the console hosts that run left, once, soon after it opens; it ends nothing of another user's or of a run that is still going.")
  })

  it('troubleshooting says a terminal whose program ended by itself has its console host ended while the app runs', () => {
    const t = body('troubleshooting')
    expect(t).toContain("While the app runs, when the program of a terminal on this computer ends by itself and its tab stays open (exit typed in a Terminal only tab, or Claude Code quit from inside), the app ends that terminal's console host too, once the program has ended and no sooner than about 6 seconds after the terminal started; a terminal whose program still runs keeps its console host.")
    expect(t).toContain("This does not yet cover an SSH tab's terminal: its console host stays until you quit the app.")
  })

  it('the release notes carry the series warning, the two minutes, the way back and every change line', () => {
    const w = entry.warnings!.join('\n')
    expect(w).toContain("This beta series begins moving the app's background services")
    expect(w).toContain('only if the new version opens within two minutes of the old one closing')
    expect(w).toContain('To go back to 2.1.3-beta.8')
    expect(entry.highlights).toContain('and an install for everyone asks the running app to close first.')
    const all = entry.changes.map((c) => c.description).join('\n')
    for (const said of [
      'an Insights report for a Claude Code account now runs inside the session helper too',
      'a preview, off by default',
      "A Codex account's report, and every report with the setting off, runs as before",
      'Every place the app types into a session by itself',
      "a quit now stops typing its keys into a session's terminal once a new terminal has replaced it, after a restart for example",
      'an SSH session start no longer waits on a slow folder in PATH, such as a network share, once the app has looked for ssh.exe in the background soon after it starts',
      'its details now say why: the copy had already exited, access was denied, or the Windows error number',
      'the uninstaller now names the files it could not remove from the install folder',
      'until then an install for everyone into that folder stops and asks you to restart Windows first',
      'an install for everyone that you approve with your own administrator account now asks your running copy of the app to close before it writes any file',
      'are now ended at the next start',
      'they keep running from their own helper folder: the new version no longer removes it at start',
      'On Windows, the vision browser is now ended at quit and at the next start also for a user whose sign-in cannot read the process list through WMI. A vision browser the app could not end at quit is ended the next time the app starts.',
    ]) expect(all).toContain(said)
    for (const text of notes()) {
      expect(text, text.slice(0, 40)).not.toMatch(/—/)
      expect(text, text.slice(0, 40)).not.toMatch(/\bCodex tab\b/)
    }
  })

  it('still said elsewhere: the Machines section says an Insights report for a Claude Code account runs inside the helper (#722)', () => {
    const settingsPage = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'renderer', 'components', 'SettingsPage.tsx'), 'utf8')
    expect(settingsPage).not.toContain('sessions through the session helper')
    expect(settingsPage).not.toContain("Insights' Claude Code report runs this way too.")
  })
})

// 2.1.3-beta.10 user-facing sweep: a command bar prompt button sends on every
// session by one rule, with the Type it only setting (#729); a Codex installed
// with npm off PATH on Windows is offered Add it to PATH for me (#732); a Codex
// prompt that starts with / (#746; from 2.1.3-beta.44 it is sent, so no known
// issue is left of it); a Codex retry is not typed once its limit has cleared
// (#746); and the release notes, so a later edit cannot drop them silently.
describe('the 2.1.3-beta.10 sweep', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
  const step = (id: string) => trainingSteps.find((s) => s.id === id)!
  const src = (...parts: string[]) => fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', ...parts), 'utf8')
  const entry = changelog.find((e) => e.version === '2.1.3-beta.10')!
  const notes = () => [entry.highlights ?? '', ...entry.warnings!, ...entry.changes.map((c) => c.description)]

  it('the sessions section says how a prompt button sends, by one rule, and names the Type it only setting (#729)', () => {
    const s = body('sessions')
    expect(s).toContain("A prompt button sends its text to the session's Claude Code or Codex, by one rule on this computer and over SSH: the text goes in first, and Enter follows as a key of its own.")
    // 2.1.3-beta.32 (lane L10): a tab's notices rise as a toast out of its status line (lane L19)
    // 2.1.3-beta.42 (#853): a prompt goes into a working Codex too, so the sentence that said it waited for the empty prompt is gone.
    expect(s).toContain("On Codex the prompt goes in at Codex's empty prompt, and while Codex works too, into the running turn")
    expect(s).toContain('On Windows, where the session was started with a Codex older than 0.174.0 or one the app does not know, a prompt that holds a digit, a tab or a line break waits for the turn to end and is sent then: the toast says Waiting for Codex, then Prompt sent.')
    // 2.1.3-beta.44: such a prompt is sent, so the section sends nobody to a known issue about it.
    expect(s).not.toContain('for a prompt that starts with /')
    expect(s).toContain('if Codex shows a question of its own, or text is already in the box, a toast out of the tab\'s status line says so in a few words and nothing is typed')
    expect(s).not.toContain('On Codex the prompt goes in only once Codex waits at its empty prompt')
    // 2.1.3-beta.31 (lane L11): a line break or an emoji
    // is no longer left in Codex's prompt; it goes in one paste and is sent,
    // and on Windows the bar counts what Codex dropped. The old sentence and
    // the bar's note behind it are gone.
    expect(s).toContain("A prompt that holds a line break goes into Codex's prompt in one paste, line breaks and all, and is sent.")
    // 2.1.3-beta.32 (lane L19, from lane L18's hand-over): the
    // note is a state in the tab's toast, in the words the bar raises.
    expect(s).toContain('the tab says how many characters were left out, for example Sent without 1 character.')
    expect(src('renderer', 'lib', 'tab-toast-words.ts')).toContain('`Sent without ${characters(n)}`')
    expect(src('renderer', 'components', 'CommandBar.tsx')).toContain('if (leftOut > 0) return sentWithout(leftOut)')
    expect(s).not.toContain('could not take (an emoji, say)')
    expect(s).not.toContain("is typed and left in Codex's prompt for you to check and send with Enter")
    expect(src('renderer', 'components', 'CommandBar.tsx')).not.toContain('so it was left in the prompt. Check it, then press Enter.')
    expect(s).toContain('Pressing a button twice quickly sends its prompt once.')
    expect(s).toContain('choose Type it only beside Prompt buttons in Settings, Custom Commands; Send the prompt is the default.')
    expect(s).toContain('That choice applies to every session, on this computer and over SSH, and shell line buttons always run.')
    // The setting's own words, and the tab it is on.
    const tab = src('renderer', 'components', 'settings', 'CustomCommandsTab.tsx')
    for (const words of ['Prompt buttons:', "'Send the prompt'", "'Type it only'", 'Applies to every session, on this computer and over SSH. Shell line buttons always run.']) expect(tab, words).toContain(words)
    expect(src('renderer', 'components', 'SettingsPage.tsx')).toContain("{ id: 'commands', label: 'Custom Commands' }")
  })

  it('one tip and the Settings card name the setting (#729)', () => {
    const t = TIPS_LIBRARY.find((x) => x.id === 'tip.prompt-buttons-type-only')!
    expect(t.provider).toBeUndefined()
    expect(t.variants.primary.shortText.length).toBeLessThan(60)
    expect(t.variants.primary.body).toContain('Set **Prompt buttons** to Type it only in Settings, Custom Commands')
    expect(t.variants.primary.body).toContain('Shell line buttons always run.')
    expect((step('settings').highlights ?? []).join('\n')).toContain('Custom Commands -- every command button across your configs, and what a prompt button does in every session: **Send the prompt** (the default) or **Type it only**')
  })

  it('the providers section says a Codex that npm installed off PATH on Windows is offered Add it to PATH for me (#732)', () => {
    const p = body('providers')
    expect(p).toContain('On Windows it does the same for a Codex installed with npm. npm puts it in a folder of each Windows account, and the Node.js installer adds that folder to PATH only for the account that installed Node.js.')
    // In place of the not-found words and the commands, and on a row's first
    // view with nothing pressed (the beta.10 VM smoke).
    expect(p).toContain('On another account the Codex row in Settings, Accounts says Codex is installed but its folder is not on PATH, and offers Add it to PATH for me. A row in Settings, Accounts that shows Claude Code or Codex as not found checks once by itself when you first see it, so a message like this one shows there without pressing Check again. The app advises')
  })

  // 2.1.3-beta.44: it is sent, as one of Codex's commands, so no such known issue is left.
  it('known issues: nothing says a Codex prompt button or retry that starts with / is left unsent (#746)', () => {
    expect(body('known-issues')).not.toContain('a command bar prompt button whose text starts with /')
    expect(body('known-issues')).not.toContain('A Watchdog retry message that starts with /')
  })

  it('the Watchdog section says a Codex retry is not typed once its limit has cleared (#746)', () => {
    expect(body('session-watchdog')).toContain('presses Enter only once the retry shows there. If the limit clears before the retry can be typed, it is not typed. The safeguard check does not apply to Codex')
  })

  it('the release notes carry the series warning, the two minutes, the way back and every change line', () => {
    const w = entry.warnings!.join('\n')
    expect(w).toContain("This beta series begins moving the app's background services")
    expect(w).toContain('only if the new version opens within two minutes of the old one closing')
    expect(w).toContain('To go back to 2.1.3-beta.9')
    expect(entry.highlights).toContain('Command bar prompt buttons now send their prompt on every session')
    const all = entry.changes.map((c) => c.description).join('\n')
    for (const said of [
      'A command bar prompt button now sends its prompt on every session, on this computer and over SSH, for Claude Code and for Codex.',
      'Pressing a button twice quickly sends its prompt once. Shell line buttons run as before.',
      'New setting in Settings, Custom Commands: Prompt buttons, Send the prompt (the default) or Type it only.',
      'With Codex 0.157.1, canvas notes, Ask Conductor questions, Watchdog retries and the app\'s Codex commands',
      'are typed into a Codex session again',
      'Plan mode at launch, and the line Alt+V types for an image)',
      'That Codex shows "? for shortcuts" on a line under its prompt',
      'npm\'s own folder (%APPDATA%\\npm)',
      'now say Codex is installed but its folder is not on PATH, and offer Add it to PATH for me',
      'A Watchdog retry on a Codex session is now typed the way canvas notes and Ask Conductor questions are',
      'so it no longer clears text you typed there meanwhile',
      'A retry message that starts with /, such as /compact, is now typed but not sent: press Enter in the session. The default message, continue, is not affected.',
      'Nothing uses it yet, and nothing changes in this release.',
      "Release dates in What's New and in the Feature Guide's release history no longer show a day early on a computer whose time zone is behind UTC",
      'a row that shows Codex or Claude Code as not found now checks once by itself when you first see it',
    ]) expect(all).toContain(said)
    for (const text of notes()) {
      expect(text, text.slice(0, 40)).not.toMatch(/—/)
      expect(text, text.slice(0, 40)).not.toMatch(/\bCodex tab\b/)
    }
  })
})

// 2.1.3-beta.11 user-facing sweep: Sign in again on a Codex account asks which
// account you mean, with nothing chosen; the four newest
// Codex models are listed and a new config starts on one every supported Codex
// lists; the Code review row names Codex's own sign-in;
// a held session's tools go through the session helper,
// with a known issue and its workaround; and the release
// notes, so a later edit cannot drop them silently.
describe('the 2.1.3-beta.11 sweep', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
  const src = (...parts: string[]) => fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', ...parts), 'utf8')
  const entry = changelog.find((e) => e.version === '2.1.3-beta.11')!
  const notes = () => [entry.highlights ?? '', ...entry.warnings!, ...entry.changes.map((c) => c.description)]

  it('the Codex section and the tip say Sign in again asks which account, with nothing chosen, in the dialog\'s own words', () => {
    const c = body('codex')
    expect(c).toContain("Sign in again, in the Sign-in part of a Codex account's details, first asks which account you are signing in to: The same account as before, or A different account (add it as a new account). Neither is chosen for you, and no sign-in starts until you pick one. A different account is added as a new account, and this one stays as it is.")
    expect(c).not.toContain('after you confirm it is the same account as before')
    const dialog = src('renderer', 'components', 'settings', 'accounts', 'AddProviderAccountDialog.tsx')
    for (const words of ['Which account are you signing in to?', "'The same account as before'", "'A different account (add it as a new account)'"]) expect(dialog, words).toContain(words)
  })

  it('the Codex section names the model a new config starts on, with and without the installed list, as the code picks it', () => {
    expect(body('codex')).toContain('A new Codex config starts on the first model of that list. If the app cannot read the list (Codex not found, or the read failed), it offers the models it shipped with, and a new config then starts on the first of them that every supported Codex offers (GPT-6-Astra).')
    const reg = registryJson as unknown as ModelRegistry
    expect(codexModelOptions(reg).slice(1, 6).map((o) => o.label)).toEqual(['GPT-6.3-Astra', 'GPT-6.2-Sol', 'GPT-6.2-Astra', 'GPT-6.1 Terra', 'GPT-6.1-Sol'])
    expect(codexNewConfigModel(reg)).toBe('gpt-6-astra')
  })

  it('the Code review section names Codex\'s own sign-in and where a Codex account is added', () => {
    // 2.1.3-beta.39 (page v2): the row says No account; its fix is Add account on the Accounts page.
    expect(body('code-review')).toContain("If Codex is signed in on this computer outside the app but you have added no Codex account, the Codex review switch stays off and reads No account: Codex's own sign-in on this computer cannot run reviews, so add a Codex account with Add account on the Accounts page.")
  })

  it('the release notes carry the series warning, the two minutes, the way back and every change line', () => {
    const w = entry.warnings!.join('\n')
    expect(w).toContain("This beta series begins moving the app's background services")
    expect(w).toContain('only if the new version opens within two minutes of the old one closing')
    expect(w).toContain('To go back to 2.1.3-beta.10')
    expect(entry.highlights).toContain('Codex up to version 0.171.0 now counts as tested')
    // The row gives no reason, so the highlights promise none: they say what the row says.
    expect(entry.highlights).toContain("the Code review row says that Codex's own sign-in on this computer cannot run reviews")
    expect(entry.highlights).not.toContain('says why')
    const all = entry.changes.map((c) => c.description).join('\n')
    for (const said of [
      'Codex up to version 0.171.0 now counts as tested.',
      'Before, any Codex newer than 0.156.1 got that notice.',
      'The Codex model picker now offers GPT-6.2-Sol, GPT-6.2-Astra, GPT-6.1 Terra and GPT-6.1-Sol',
      'A new Codex config still starts on GPT-6-Astra, the first model every supported Codex lists',
      'Pro (Max), Academic Researchers or Academic Researchers Plus.',
      'now asks which account you are signing in to, the same account as before or a different one, with neither chosen',
      "the Codex row now says that Codex's own sign-in on this computer (~/.codex) cannot run reviews",
      'Settings, General, Check for Updates now names the version on offer in full, for example v2.1.3-beta.12 or v2.1.3-rc.1',
      "reaches the Conductor's tools through the session helper instead of the app's local port",
      'until you type /mcp in Claude Code or restart the tab (in Known issues).',
    ]) expect(all).toContain(said)
    for (const text of notes()) {
      expect(text, text.slice(0, 40)).not.toMatch(/—/)
      expect(text, text.slice(0, 40)).not.toMatch(/\bCodex tab\b/)
    }
  })
})

// 2.1.3-beta.12 known issues: a held terminal shown again once its earlier
// output is no longer held, and the three Codex screens
// the reader still refuses after it learned the hint rows
// and the warning count (2.1.3-beta.17 C7), each with its
// workaround, so a later edit cannot drop one silently.
describe('the 2.1.3-beta.12 known issues', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
  const para = (start: string) => body('known-issues').split('\n\n').find((x) => x.startsWith(start))
  const src = (...parts: string[]) => fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', ...parts), 'utf8')
  const held = 'A terminal the session helper holds keeps only the last 2 MiB of what it printed.'
  // 2.1.3-beta.18 section 7.4: Codex 0.172.0's footer wraps
  // the same way after a long first prompt (its recording hold read it), so the entry names it.
  // 2.1.3-beta.19 section 4: the reader takes the title run onto a
  // second row, so the entry names that and keeps only the shapes it still refuses.
  // 2.1.3-beta.35 (lane CXSB review round 4): the reader also takes the folder
  // cut after a slash or at a hyphen, or moved whole onto the second row, at an empty composer too.
  const twoRows = 'With Codex 0.170.0 or later, the app can type nothing into a Codex session while the line under'
  const warningCount = 'While Codex shows a warning count on the line under its prompt'
  const movedKey = 'With Codex 0.157.1 or 0.170.0, when your Codex config moves the shortcuts key'

  it('the Resources folder is no longer made with a skills folder, so it is no known issue (2.1.3-beta.43)', () => {
    expect(body('known-issues')).not.toContain('is created with a skills folder inside it')
  })
})

// 2.1.3-beta.12 user-facing sweep: the Machines section says what a held
// terminal shows when its earlier output is no longer held
// and that a held session's tools keep working through a dropped connection
// to the helper, in the relay's own words;
// and the release notes, so a later edit cannot drop them
// silently.
describe('the 2.1.3-beta.12 sweep', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
  const root = (...parts: string[]) => fs.readFileSync(path.resolve(__dirname, '..', '..', '..', ...parts), 'utf8')
  const entry = changelog.find((e) => e.version === '2.1.3-beta.12')!
  const notes = () => [entry.highlights ?? '', ...entry.warnings!, ...entry.changes.map((c) => c.description)]
  const updating = () => root('helper', 'src', 'relay.rs').match(/pub const UPDATING: &str = "([^"]+)";/)![1]
  // How long the relay holds a call for the app, from the same file, so the
  // Guide and the notes cannot keep saying 30 seconds after HOLD changes.
  const holdSeconds = () => root('helper', 'src', 'relay.rs').match(/pub const HOLD: Duration = Duration::from_secs\((\d+)\);/)![1]

  it('the release notes carry the series warning, the two minutes, the way back and every change line', () => {
    const w = entry.warnings!.join('\n')
    expect(w).toContain("This beta series begins moving the app's background services")
    expect(w).toContain('only if the new version opens within two minutes of the old one closing')
    expect(w).toContain('To go back to 2.1.3-beta.11')
    expect(entry.highlights).toContain('With Plain terminals through the session helper on, a terminal shown again after the helper no longer holds its earlier output now says so in one line')
    expect(entry.highlights).toContain("keeps the Conductor's tools when the app's connection to the session helper drops and comes back")
    expect(entry.highlights).toContain('With Codex 0.170.0, the app now types into a Codex session while Codex shows its usual hint line under the prompt.')
    const all = entry.changes.map((c) => c.description).join('\n')
    for (const said of [
      'With Plain terminals through the session helper on (Settings, General, under Terminal; off by default)',
      'It now first shows one line saying its earlier output is no longer held, and its program, if it is still running, is asked to draw its screen again.',
      'A full-screen program that started before those last 2 MiB is then drawn on the normal screen until you start it again, and the line after the notice can start part-way (in Known issues).',
      'With Claude Code and Codex sessions through the session helper on (Settings, General, under Terminal; off by default)',
      `A tool call made while the connection is down waits up to ${holdSeconds()} seconds for the app, and if the app is not back by then, it gets the answer "AI Code Conductor is updating, try again shortly".`,
      'Before, that session\'s tools stopped working until you typed /mcp in Claude Code or restarted the tab.',
      'are now typed into a Codex session while Codex shows its usual hint line under the prompt.',
      'with Codex 0.157.1 or 0.170.0, for that line when your Codex config moves the shortcuts key to F6.',
      'canvas notes, Ask Conductor questions, command bar prompt buttons, the app\'s own Codex commands and a Watchdog retry are now typed',
      'It still types nothing when the shortcuts key is moved to any other key. Known issues lists that and three more cases where it types nothing, or takes its text back.',
    ]) expect(all).toContain(said)
    expect(entry.highlights).toContain('asks its program, if it is still running, to draw its screen again.')
    // Each switch is named with its default, so no line says more than shipped.
    expect(entry.changes.filter((c) => c.description.includes('off by default'))).toHaveLength(2)
    for (const text of notes()) {
      expect(text, text.slice(0, 40)).not.toMatch(/—/)
      expect(text, text.slice(0, 40)).not.toMatch(/\bCodex tab\b/)
    }
  })
})

// 2.1.3-beta.15 sweep (ADR-030 S14): a quit's exit keys
// come from each provider package, so the Guide and the Terminal only SSH tip
// say whose keys go where; and the release notes, so a later edit cannot drop
// them silently.
describe('the 2.1.3-beta.15 sweep', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
  const entry = changelog.find((e) => e.version === '2.1.3-beta.15')!
  const notes = () => [entry.highlights ?? '', ...entry.warnings!, ...entry.changes.map((c) => c.description)]

  it('the quit paragraph names each assistant\'s exit keys, and no longer says every session gets /exit', () => {
    const quit = body('sessions').split('\n\n').find((x) => x.startsWith('Quitting the app.'))!
    expect(quit).toContain('by typing that assistant\'s exit keys into it (Escape, Ctrl-C and /exit for Claude Code; Escape, Ctrl-C and a second Ctrl-C a moment later for Codex)')
    expect(quit).not.toContain('by typing Escape, Ctrl-C and /exit into it')
    const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.terminal-only-ssh')!.variants.primary
    expect(tip.body).not.toContain('Escape, Ctrl-C and /exit')
  })

  it('the release notes carry the series warning, the two minutes, the way back and every change line', () => {
    const w = entry.warnings!.join('\n')
    expect(w).toContain("This beta series begins moving the app's background services")
    expect(w).toContain('only if the new version opens within two minutes of the old one closing')
    expect(w).toContain('To go back to 2.1.3-beta.14')
    const all = entry.changes.map((c) => c.description).join('\n')
    for (const said of [
      'On Windows, a terminal at its prompt that you make larger now keeps its last lines.',
      'Not changed: a resize while a program has the cursor hidden or draws its own screen, such as Claude Code, or while a command longer than one row is typed at the prompt. (Measured on Windows 11 build 22621; other Windows builds were not measured.)',
      'at the tab\'s own size, not in the background at 80 columns',
      'With both session helper switches off, a start now removes the helper copies that earlier updates left behind.',
      'Quitting the app with a Codex session open could wait five seconds and then force-close Codex; it no longer does.',
      '(measured with Codex CLI 0.157.1 on Windows 11 build 22621)',
      'On macOS, the session helper no longer fails when a connection has already closed before it is set up.',
    ]) expect(all).toContain(said)
    expect(entry.changes).toHaveLength(5)
    for (const text of notes()) {
      expect(text, text.slice(0, 40)).not.toMatch(/—/)
      expect(text, text.slice(0, 40)).not.toMatch(/\bCodex tab\b/)
    }
  })
})

// 2.1.3-beta.20 final review, round 1.
describe('the 2.1.3-beta.20 final review', () => {
  const root = path.resolve(__dirname, '..', '..', '..')
  const flat = (...p: string[]) => fs.readFileSync(path.join(root, ...p), 'utf8').replace(/\s+/g, ' ')
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body

  // F-1, as it stands from 2.1.3-beta.44: Adopt is offered from the Accounts
  // page only (useAccountsPageActions asks it; a refused start and Switch
  // Account open the one list, which offers none), so the Feature Guide gives
  // that one next step and no other.
  it('after Adopt, the Feature Guide gives the one next step, for the Accounts page, the one place Adopt is offered (F-1)', () => {
    const machines = body('machines')
    // 2.1.3-beta.32 (lane L10): Adopt sits in an account's Machines row on the Accounts page (lane L7)
    expect(machines).toContain('After Adopt, restart a tab on that account.')
    expect(machines).not.toContain('After Adopt, Restart the tab.')
    expect(machines).not.toContain('From a refused start, Restart the tab')
    expect(machines).not.toContain('From a Switch Account notice')
  })

  it('still said: the user guide says the app renews no sign-in', () => {
    expect(flat('docs', 'USER_GUIDE.md')).toContain('The app never renews a sign-in itself either: Claude Code renews an account\'s sign-in when a session opens on it.')
  })
})

// 2.1.3-beta.21 (ADR-032): every picture goes in through the assistant's own
// clipboard paste, so the beta.20 known issue about a very busy Windows
// computer (R-3: the path of a Snap or an Alt+V picture reaching Codex as
// text) is gone, and the Snap section no longer points at it. The new known
// issues say what is not covered, each with its workaround.
describe('the 2.1.3-beta.21 image paste, remote review and send-to-all text', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
  const issue = (start: string) => body('known-issues').split('\n\n').find((p) => p.startsWith(start))
  const NEW_ISSUES = [
    'Code review (preview): a review asked for from a Claude Code tab through the session helper runs on that tab',
    'Code review (preview): a review on a machine uses that machine',
    'Image paste (preview): Alt+V and Snap into a Claude Code tab through the session helper',
    'Image paste (preview): an SSH Persistent tab that came back to a session its machine kept',
    'Image paste: on Linux, Claude Code reads the clipboard with xclip',
    'Image paste: on Windows, Claude Code reads the clipboard by starting Windows PowerShell',
    'Image paste: on a Mac or Linux computer, pasting a picture is checked on test computers only',
  ]

  it('the beta.20 known issue about a very busy Windows computer is gone, and the Snap section does not point at it', () => {
    const k = body('known-issues')
    expect(k).not.toContain('when the computer is very busy, a picture you Snap into a Codex session')
    expect(k).not.toMatch(/reach Codex as text naming the picture's file|A fix that pastes through the clipboard is planned/)
    const snap = body('draw')
    expect(snap).not.toContain('very busy Windows computer')
    expect(snap).not.toMatch(/as its file path|naming the file instead/)
  })

  it('the Snap section says the clipboard route: the assistant\'s own paste key, no path, the picture stays on the clipboard', () => {
    const snap = body('draw')
    expect(snap).toContain("Snap puts its picture on this computer's clipboard and presses the assistant's own paste key, so the picture arrives as that assistant's own pasted image ([Image #1]); the app then sends a short sentence about it and presses Enter.")
    // Said once, in the useful shortcuts.
    expect(body('shortcuts')).toContain("The app never types the picture's path.")
    expect(snap).toContain('The picture stays on your clipboard afterwards, as a Snipping Tool picture does, so you can paste it elsewhere. It is an ordinary clipboard item, so Windows clipboard history and sync follow your own Windows settings.')
    // 2.1.3-beta.39 (lane LEG39, PR 5): no tab takes the usual SSH path, so the sentence about a Snap into one is gone.
    expect(snap).not.toContain('a tab on the usual SSH path')
  })

  it('the Agent tools card no longer says code review runs in local sessions only, and names the helper tab review on Linux x86-64', () => {
    const tools = body('tools')
    expect(tools).not.toContain('Code review runs in local sessions only')
    expect(tools).toContain('Code review runs in sessions on this computer, and is skipped when the config working directory is missing or resolves to your home folder; a Claude Code tab through the session helper on a Linux x86-64 machine can also ask for a Codex review, and a Codex session through it for a Claude review, each run on that machine (see Code review between Claude and Codex).')
  })

  it('the Feature Guide says Broadcast from a right-click, and where it is greyed out', () => {
    const k = body('shortcuts')
    expect(k).toContain('right-click it and choose Broadcast: it works for any prompt button with no arguments that is not set to send to every session, whichever configs it shows in, and asks in the same way, on All.')
    expect(k).toContain('Where it cannot send, for example for a button with arguments or in Ask Conductor, the item is greyed out, with its reason under it.')
    const tipText = TIPS_LIBRARY.find((x) => x.id === 'tip.command-broadcast-shift-click')!.variants.primary
    expect(tipText.body).toContain('right-click one that is not set to send to every session and choose Broadcast')
    expect(tipText.body).toContain('the button does not change')
  })

  // The right-click item is not offered on a button already set to send to
  // every session (layout.ts sendToAllOffer), so no surface says "any".
  it('no surface says the right-click Broadcast works on any prompt button', () => {
    const b21 = changelog.find((e) => e.version === '2.1.3-beta.21')!
    const item = b21.changes.find((c) => c.description.includes('choose Send to all sessions'))!.description
    expect(item).toMatch(/^Right-click a prompt button that is not set to send to every session and choose Send to all sessions/)
    const lines = JSON.stringify(trainingSteps).match(/Right-click a prompt button, then Broadcast[^"]*/g) ?? []
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) expect(line).toContain('the same for any prompt button with no arguments that is not set to send to every session')
    const readme = fs.readFileSync(path.resolve(__dirname, '../../../README.md'), 'utf8')
    expect(readme).toContain('Right-click a prompt button with no arguments that is not set to send to every session and choose Broadcast')
    expect(readme).not.toContain('Right-click any prompt button')
  })

  // Codex sessions stay off the helper; a review asked for from a Claude Code
  // tab through the helper runs on the machine, on x86-64 so far
  // (codex-review-remote.ts REMOTE_REVIEW_PROVEN), so the bare word no longer
  // ends the list. A Codex session cannot ask for a review, so the text never
  // reads as one asking (C-12).
  // 2.1.3-beta.23: the card note is the Machines page's
  // How remote tabs work now; its last point says what the preview lacks.
  // 2.1.3-beta.25 plan phase 2: Codex sessions are no
  // longer on the not-yet list; a Codex config runs through the helper only.
  // 2.1.3-beta.38 (the remote cutover, ADR-046): the Settings switch text this
  // case also read went with the switch; its words on what a Codex config
  // has there went with it, and How remote tabs work keeps the rest.
  it('the How remote tabs work note says a Codex config runs through the helper only, and the review that runs on the machine', () => {
    const notYet = REMOTE_ROUTE_POINTS.find((p) => p.startsWith('Not through the helper yet: '))!
    for (const text of [notYet]) {
      // Phase 4 merge review (finding 4): a Claude review asked for from a Codex
      // session there runs on the machine too (claude-review-remote.ts, the same proof).
      // 2.1.3-beta.29 (plan steps L4.1 and L4.7): Macs go through the helper, so only Windows machines are on the list.
      // 2.1.3-beta.30 (plan section 7, L9): a Windows machine goes through the helper, so only a review off Linux x86-64 is on the list.
      expect(text).toContain('and a code review on any machine but a Linux x86-64 one (a Codex review asked for from a Claude Code tab through the helper, and a Claude review asked for from a Codex session there, run on the machine, on Linux x86-64 so far).')
      expect(text).not.toContain('and Windows machines (')
      expect(text).not.toContain('macOS')
      expect(text).not.toContain('through the helper runs on the machine, on Linux x86-64 so far')
      expect(text).not.toContain('and Codex sessions')
      expect(text).not.toContain('a Codex review asked for from such a tab')
      expect(text).not.toMatch(/and Codex\.(\s|$)/)
    }
    for (const text of [REMOTE_ROUTE_POINTS[REMOTE_ROUTE_POINTS.length - 1]]) {
      // 2.1.3-beta.25 plan phase 4: on its Codex account signed in there.
      expect(text).toContain("A Codex config runs through the helper only, on its Codex account signed in on the machine (with no account, on the machine's own Codex sign-in)")
      expect(text).toContain('nothing starts and the tab says what to change')
    }
    for (const text of [...REMOTE_ROUTE_POINTS]) expect(text).not.toMatch(/\bCodex tab\b|—/)
  })

  it('the summary lines limit a review on a machine to Linux x86-64', () => {
    const b21 = changelog.find((e) => e.version === '2.1.3-beta.21')!
    expect(b21.highlights).toContain('and a Codex review asked for from it runs on that machine (Linux x86-64 so far).')
    const whatsNew = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/onboarding/WhatsNewV2Step.tsx'), 'utf8')
    // 2.1.3-beta.38 release sweep: remote sessions are no longer a Windows
    // preview behind a setting, so the line names neither.
    // 2.1.3-beta.43: a tab on a Mac or a Windows machine takes pictures too (since beta.42); only the review is Linux's own.
    expect(whatsNew).toContain('Remote sessions: a tab takes pictures; on a Linux machine its Codex review runs there too (x86-64 so far).')
    expect(TIPS_LIBRARY.find((x) => x.id === 'tip.review-on-machine')!.variants.primary.shortText).toBe('A review from a Linux x86-64 tab runs there')
  })

  it('the new tips exist: Ctrl+V with a picture, Send to all sessions, and a review on a machine', () => {
    const ids = TIPS_LIBRARY.map((x) => x.id)
    for (const id of ['tip.paste-image', 'tip.command-broadcast-shift-click', 'tip.review-on-machine']) expect(ids, id).toContain(id)
    const ctrl = TIPS_LIBRARY.find((x) => x.id === 'tip.paste-image')!.variants.primary.body
    expect(ctrl).toContain('with only a picture there, Ctrl+V (Cmd+V on a Mac) does it too')
  })

  it('none of the new text uses an em dash, says Codex tab, or names a typed path for a picture', () => {
    const texts = [
      body('draw'), body('shortcuts'), body('machines'), body('code-review'), body('codex'), body('remote-sessions'),
      ...NEW_ISSUES.map((s) => issue(s) ?? ''),
      ...['tip.paste-image', 'tip.command-broadcast-shift-click', 'tip.review-on-machine', 'tip.remote-account-sign-in'].map((id) => TIPS_LIBRARY.find((x) => x.id === id)!.variants.primary.body),
    ]
    for (const text of texts) {
      expect(text, text.slice(0, 40)).not.toMatch(/—/)
      expect(text, text.slice(0, 40)).not.toMatch(/\bCodex tab\b/)
    }
    for (const text of [body('draw'), body('shortcuts'), ...NEW_ISSUES.map((s) => issue(s) ?? '')]) {
      expect(text, text.slice(0, 40)).not.toMatch(/(?<!never )types? (a line with )?the (image|picture)'s path|its file path typed/)
    }
  })

  it('still said elsewhere: the helper-tab image paste known issue says what takes no picture through the helper, and the usual SSH path workaround', () => {
    expect(PICTURE_ROWS['no-placeholder'].noteThere).toContain('the session did not show it. Press Alt+V in the session')
    expect(HELPER_CODEX_NO_PLACEHOLDER_NOTE).toContain('Codex did not show it within 10 seconds')
    expect(HELPER_CODEX_NO_PLACEHOLDER_NOTE).toContain('ommand Codex is running may be reading its clipboard')
  })

  it('still said elsewhere: Codex runs on another machine through the session helper only, on its own sign-in there; a review from a helper tab still runs on its machine; the rest is a known issue', () => {
    expect(TIPS_LIBRARY.find((x) => x.id === 'tip.codex-restart-pick')!.variants.primary.body).toContain("On another machine, Codex's own list opens instead, and Claude Code there offers the same choice.")
  })

  it('still said: the helper-tab image paste known issue says what takes no picture through the helper, and the usual SSH path workaround', () => {
    expect(body('remote-sessions')).toContain("Its status line, and its card in the sidebar, also name the Codex account it runs on there: the name of your Codex account it runs on, with the email Codex there is signed in as when you point at it, or, on the machine's own Codex sign-in, that email, read at each start from Codex's own sign-in file there (that one field, never the whole file).")
  })

  it('still said: says a review from a helper tab runs on its machine, on Linux x86-64, and what is refused', () => {
    const review = body('code-review')
    expect(review).toContain("uses that machine's own Codex sign-in, not one of your Codex accounts")
    expect(review).toContain("that review runs on the tab's machine, not on this computer")
    expect(review).toContain("A Codex session through the session helper on a Linux machine can ask for a Claude review the same way, and that review runs on the session's machine too.")
    expect(review).toContain("The review uses that machine's own Claude Code sign-in, not one of your Claude accounts signed in there")
    expect(review).toContain('the last Check of that machine found Claude Code there')
    expect(review).toContain('Nothing falls back to this computer')
  })

  it('still said: Codex runs on another machine through the session helper only, on its own sign-in there; a review from a helper tab still runs on its machine; the rest is a known issue', () => {
    const all = APP_KNOWLEDGE_SECTIONS.map((x) => x.body).join('\n')
    const guide = fs.readFileSync(path.resolve(__dirname, '../../../docs/USER_GUIDE.md'), 'utf8').replace(/\s+/g, ' ')
    expect(body('codex')).toContain('A Codex review asked for from a Claude Code tab through the session helper on a Linux x86-64 machine runs on that machine instead')
    expect(body('remote-sessions')).toContain('A Codex config on another machine runs through the session helper the same way, and only that way')
    expect(body('remote-sessions')).toContain('A machine with Codex and no Claude Code passes its Check too: a Claude Code tab for it starts nothing and says Launch not made, with Check, and one whose session the session helper keeps starts nothing and says to install Claude Code there.')
    expect(body('remote-sessions')).toContain('With its hooks trusted, Restart, an SSH Persistent session started again after its machine lost it, and a tab the app brings back when it starts again carry on with the conversation it was on.')
    expect(body('codex')).toContain("where you type a number to pick one or n for a new one (on another machine, Codex's own list there instead; see Remote sessions)")
    expect(all).toContain('Where the version of Claude Code there did not read at that Check, or is older than the app runs, the review is refused and the reply says why, with nothing run')
    expect(guide).toContain('A Codex review asked for from a Claude Code tab through the session helper on a Linux x86-64 machine (a preview) runs on that machine instead, and so does a Claude review asked for from a Codex session there; see Code review between Claude and Codex.')
  })
})

// The uninstaller's Your data page, what every real
// uninstall removes, and what stays on each system. The page wording itself
// is held word for word by installer-branding-guard.test.ts.
describe('the Feature Guide says what an uninstall removes and what stays on each system', () => {
  const installer = () => APP_KNOWLEDGE_SECTIONS.map((s) => s.body).find((b) => b.includes('On Windows the installer opens with a Welcome page'))!
  const stays = () => APP_KNOWLEDGE_SECTIONS.flatMap((s) => s.body.split(/\n\n/)).find((p) => p.startsWith('What stays after removing the app.'))
  const read = (...f: string[]) => fs.readFileSync(path.resolve(__dirname, '..', '..', '..', ...f), 'utf8')

  it('the installer paragraph names what every uninstall removes, the Your data page and its two answers, the administrator prompt, and the silent and update rules', () => {
    const p = installer()
    expect(p).toContain("Uninstalling always removes the program, the updates the app downloaded, the in-app browser's temporary files, and any copy of the installer left in the claude-conductor-updater folder")
    expect(p).toContain('Its second page, Your data, names your data and resources folders and asks whether to keep them, which is the default, or remove them.')
    expect(p).toContain('so the next install opens on first-run setup and accounts you added in the app need signing in again')
    // What the app made in its default data folder goes too whenever the data
    // folder is another one, however it got there: the condition
    // CccRemoveUserData tests (CccDefaultDataFolder against the data folder).
    expect(p).toContain('If your data folder is not the default one, what the app made in its default data folder (AI Code Conductor in your local app data folder) goes too: what a first start wrote there before you chose folders, and any sessions and logs from before you moved your data.')
    expect(p).not.toContain('If you chose other folders at first-run setup')
    expect(p).toContain('and so do your own Claude Code, Codex and SSH folders')
    // Where Windows asks for administrator rights (the pinned electron-builder
    // templates: the /allusers in Windows' own uninstall entry elevates before
    // any page, and only a start with no switch while both installs exist
    // asks later), and the elevated copy that will not act on another Windows
    // user's Remove them (customUnInit), which now says so in a message.
    expect(p).toContain('An uninstall for everyone needs administrator rights, and Windows asks for them before the first page; the pages then show the folders of the Windows user who signed in at that prompt.')
    expect(p).toContain('If an install just for you exists too and you start the uninstaller from its own folder, Windows asks later, after Your data. If it then runs as a different Windows user from the one who chose Remove them, it removes none of the data and tells you so before it finishes.')
    // Said once, here: what the last message names.
    expect(p).toContain("Before it finishes, the uninstaller names in one message any folder it kept: whichever you chose, one with a downloaded update or the in-app browser's profile it could not remove")
    expect(p).not.toContain('If you also have an install just for you, Windows asks after Your data')
    expect(p).not.toContain('its details say so')
    // The flag removes what Remove them removes and no more: electron-builder's
    // own step for it finds no flag (CccClearCommandLine).
    expect(p).toContain('A silent uninstall keeps your data unless it is given --delete-app-data, which then removes what Remove them removes and nothing more, and an update never removes any of it.')
    // Only a folder named after the app loses the names another program could
    // use (CccIsOwnFolder), and what was kept is said before the end, with the
    // registry key kept when a whole folder was (CccRemoveUserDataIfAsked):
    // whatever the choice, a downloaded update or browser profile still there
    // (RemoveUserCaches), and after Remove them a folder where something
    // stayed, a generic name kept and a folder that could not be read included.
    expect(p).toContain('from a folder that is not named after AI Code Conductor, such as one you chose, only what no other program makes is removed, and names another program could also use (sessions, logs, CONFIG, scripts, skills and the like) stay, whatever else is in it.')
    expect(p).not.toContain('from a folder you chose that also holds things of yours')
    expect(p).toContain("Before it finishes, the uninstaller names in one message any folder it kept: whichever you chose, one with a downloaded update or the in-app browser's profile it could not remove (a file still in use, say), and after Remove them, any folder where something of the app's stayed, such as a file still in use, a name another program could also use in a folder not named after AI Code Conductor, or a folder it could not read, such as one on a drive that is not connected.")
    expect(p).toContain('When it left a whole data or resources folder as it is, its settings in the registry stay too, so a reinstall finds that folder again. A silent uninstall shows no message.')
    expect(p).not.toContain("If you chose Remove them and something of the app's could not be removed safely")
    const nshText = read('build', 'installer.nsh')
    expect(nshText).toContain('MessageBox MB_OK|MB_ICONINFORMATION "Some of your data was kept because it could not be removed safely:')
    expect(nshText).toContain(`DetailPrint "Kept \${PRODUCT_NAME}'s settings in the registry, because a data or resources folder was left as it is, so a reinstall finds it again."`)
    // The CONFIG question it replaced is gone, here and in the uninstaller.
    expect(p).not.toContain('the uninstaller asks whether to remove that too')
    const nsh = read('build', 'installer.nsh')
    expect(nsh).not.toMatch(/Also remove user configuration data/)
    // The names the page and the paragraph share.
    expect(nsh).toContain('!insertmacro MUI_HEADER_TEXT "Your data" ""')
    expect(nsh).toContain('"Keep them."')
    expect(nsh).toContain('"Remove them."')
  })

  it('says what stays on Windows, and which folders to delete by hand on a Mac and on Linux', () => {
    const p = stays()
    expect(p, 'a paragraph that starts What stays after removing the app.').toBeDefined()
    expect(p).toContain('after an uninstall that keeps your data, the data and resources folders')
    // The uninstaller's own copy: Windows removes it at the next restart only
    // for an uninstall started as administrator (a delete set for the next
    // restart needs one), so it never promises that for the default per-user one.
    expect(p).toContain('stays behind, because a running program cannot delete itself: Windows removes it at the next restart only when the uninstall was started as administrator, and otherwise it stays until your temp folder is cleaned.')
    expect(p).not.toContain('stays until Windows next restarts')
    // What the message names, not a details list nobody is shown.
    expect(p).not.toContain("The uninstaller's details name anything else it could not remove.")
    expect(p).toContain('A Mac and Linux have no uninstaller')
    expect(p).toContain('On a Mac they are AI Code Conductor and claude-conductor, both in Library, Application Support in your home folder, and the hidden .ai-code-conductor folder in your home folder')
    expect(p).toContain('(platform-config.json)')
    expect(p).toContain('On Linux they are the hidden .ai-code-conductor folder in your home folder, which holds your data and that settings file, and claude-conductor in the hidden .config folder there.')
    expect(p).toContain('stays in the system temp folder until the system clears it')
    // The folders it names are the ones the app uses.
    const paths = read('src', 'main', 'data-paths.ts')
    expect(paths).toContain("brand: path.join(appSupport, 'AI Code Conductor')")
    expect(paths).toContain("brand: path.join(homedir(), '.ai-code-conductor', 'data')")
    const store = read('src', 'main', 'platform-config-store.ts')
    expect(store).toContain("const BRAND_DIR = join(homedir(), '.ai-code-conductor')")
    expect(store).toContain("const FILENAME = 'platform-config.json'")
    expect(JSON.parse(read('package.json')).name).toBe('claude-conductor')
  })

  it('the user guide lists the same folders and the same two answers', () => {
    const guide = read('docs', 'USER_GUIDE.md').replace(/\r\n/g, '\n')
    const at = guide.indexOf('## Removing the app')
    expect(at, 'a Removing the app section').toBeGreaterThan(-1)
    const section = guide.slice(at, guide.indexOf('\n## ', at + 1))
    for (const t of [
      '**Keep them** (the default)',
      '**Remove them**',
      '--delete-app-data',
      '`~/Library/Application Support/AI Code Conductor`',
      '`~/Library/Application Support/claude-conductor`',
      '`~/.ai-code-conductor/data`',
      '`~/.config/claude-conductor`',
      '`platform-config.json`',
      '`%APPDATA%\\claude-conductor`',
      '`%LOCALAPPDATA%\\claude-conductor-updater`',
      '`%LOCALAPPDATA%\\AI Code Conductor`',
    ]) {
      expect(section, t).toContain(t)
    }
    // The same promise about the uninstaller's own copy as the Feature Guide.
    const flat = section.replace(/\s+/g, ' ')
    expect(flat).toContain('Windows removes it at the next restart only when the uninstall was started as administrator, and otherwise it stays until your temp folder is cleaned.')
    expect(flat).not.toContain('stays until Windows next restarts')
    // The same default data folder condition, and the same administrator
    // prompt and refusal, as the Feature Guide.
    expect(flat).toContain('If your data folder is not the default one, what CCC made in its default data folder (`%LOCALAPPDATA%\\AI Code Conductor`) goes too: what a first start wrote there before you chose folders, and any sessions and logs from before you moved your data.')
    expect(flat).not.toContain('If you chose other folders at first-run setup')
    expect(flat).toContain('An uninstall for everyone needs administrator rights, and Windows asks for them before the first page; the pages then show the folders of the Windows user who signed in at that prompt.')
    expect(flat).toContain('If an install just for you exists too and you start the uninstaller from its own folder, Windows asks later, after **Your data**. If it then runs as a different Windows user from the one who chose **Remove them**, it removes none of the data and tells you so before it finishes.')
    expect(flat).not.toContain('its details list says so')
    // The same folder rule, message, registry rule and flag as the Feature Guide.
    expect(flat).toContain('From a folder that is not named after AI Code Conductor, such as one you chose, only what no other program makes is removed: names another program could also use (`sessions`, `logs`, `CONFIG`, `scripts`, `skills` and the like) stay there, and so does the folder, whatever else is in it.')
    expect(flat).toContain("Before it finishes, the uninstaller names in one message any folder it kept. Whichever you chose, that covers a downloaded update or the in-app browser's profile it could not remove (a file still in use, say). If you chose **Remove them**, it also covers any folder where something of CCC's stayed: a file still in use, a name another program could also use in a folder not named after CCC, or a folder it could not read, such as one on a drive that is not connected. When it left a whole data or resources folder as it is, the registry key stays too, so a reinstall finds that folder again. A silent uninstall shows no message.")
    expect(flat).not.toContain("The uninstaller's details list names anything else it could not remove.")
    expect(flat).toContain('A silent uninstall (`/S`) keeps your data unless you add `--delete-app-data`, which then removes what **Remove them** removes and nothing more.')
  })

  it('none of the new text uses an em dash or says Codex tab', () => {
    for (const text of [installer(), stays() ?? '']) {
      expect(text).not.toMatch(new RegExp(String.fromCharCode(0x2014)))
      expect(text).not.toMatch(/\bCodex tab\b/)
    }
  })
})

/**
 * 2.1.3-beta.24: a held terminal or session outlives an
 * app that froze but kept running, and a tab whose held terminal was lost
 * all the same starts again on its own, once a minute at most, saying so.
 * The Feature Guide (and Ask Conductor) says both, for plain terminals and
 * for Claude Code and Codex sessions.
 */
describe('a held terminal and a frozen app', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body

  it('the sessions-through-the-helper tip says a lost session starts again once a minute at most, and one lost again within that minute is not restarted, the note pointing to Restart', () => {
    const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.agent-sessions-helper')!.variants.primary
    // 2.1.3-beta.32 (lane L10): a tab's notices rise as a toast out of its status line (lane L19)
    expect(tip.body).toContain("If a tab's session was lost all the same, the tab starts it again by itself, at most once a minute, with nothing said, and a Claude Code tab resumes its conversation. Lost again within that minute, it is not restarted: its status line says **Disconnected**, with **Reconnect**.")
  })
})

/**
 * 2.1.3-beta.25: a classic right-click with nothing
 * selected pastes only on the input line; anywhere else in the terminal it
 * opens the terminal menu. The Feature Guide (and Ask Conductor) says so, as
 * the Settings help line does.
 */
describe('right-click paste only on the input line', () => {
  const shortcuts = () => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === 'shortcuts')!.body
  it('the shortcuts section says where a right-click pastes and that anywhere else opens the menu', () => {
    expect(shortcuts()).toContain('With nothing selected, a right-click on the input line pastes the clipboard\'s text straight in: the row the cursor is on, or any row of the box an assistant draws around its prompt, borders included.')
    expect(shortcuts()).toContain('A right-click anywhere else in the terminal (the output above, a blank row, the pane\'s edge or its scrollbar) never pastes, except in a Codex session (see below); it opens the terminal menu, with Copy, Paste and Repaint terminal, so Paste there is one more click.')
  })
  // Several lines open the menu only when the program has NOT turned on
  // bracketed paste (blindPasteNeedsMenu); bash, zsh and fish turn it on at their
  // prompt, so they paste straight in. The old wording said "a plain shell
  // prompt", which is false for those shells.
  it('the shortcuts section ties the several-lines menu to bracketed paste, not to a plain shell', () => {
    expect(shortcuts()).toContain('Text of several lines going to a prompt that would run each line as it arrives (one that has not turned on bracketed paste) opens the menu first, so nothing runs unasked.')
    expect(shortcuts()).not.toContain('going to a plain shell prompt')
  })
  // #875 (2.1.3-beta.43): the switch is named for what it does, and its help cut to what a user must know.
  it('the Settings help line for the copy and paste switch says the same, and no longer that any right-click pastes', () => {
    const settings = fs.readFileSync(path.join(__dirname, '../../../src/renderer/components/SettingsPage.tsx'), 'utf8')
    expect(settings).toContain('Select and right-click to copy, instead of the assistant taking the mouse')
    expect(settings).toContain('With nothing selected, a right-click pastes on the input line and opens the menu anywhere else.')
    // One sentence under the switch: that clicking to expand is off with it on is the guide's to say.
    expect(settings).not.toContain('Clicking to expand')
    expect(shortcuts()).toContain('select text and right-click to copy it. With it on, clicking to expand in Claude Code is off.')
    expect(settings).not.toContain('right-click with nothing selected to paste')
    expect(shortcuts()).toContain('That switch, Clickable question options, Disable background tasks and, on Windows, Start in PowerShell are for Claude Code, and with Codex in use a line under each says so: Codex takes the mouse itself, unless its own /tui is set to Scrollback (a right-click in its tab then follows the first switch), has no clickable answers, does not move a session into the background, and starts directly.')
  })
})

// 2.1.3-beta.26: the app renews no
// sign-in, opening the Usage page reads nothing (Claude Code's or Codex's),
// and one slow background check reads the usage of idle accounts still signed
// in: one request at a time, at least 10 minutes apart, each account at most
// once every 3 hours, a 429 pausing the whole queue (15 minutes doubling to 4
// hours when Anthropic names no wait). Every surface a user reads says so.
describe('the #509 follow-up: no renewal, one slow background check of idle accounts', () => {
  const root = path.resolve(__dirname, '..', '..', '..')
  const flat = (...p: string[]) => fs.readFileSync(path.join(root, ...p), 'utf8').replace(/\s+/g, ' ')
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
  const issue = (start: string) => body('known-issues').split('\n\n').find((p) => p.startsWith(start))
  const tip = (id: string) => TIPS_LIBRARY.find((x) => x.id === id)!.variants.primary.body
  const EM_DASH = String.fromCharCode(0x2014)
  // 2.1.3-beta.45 (#904): how often an idle account is read, in the same words wherever it is said.
  const PACE = 'at most once every 3 hours, or, after a run the app itself made on that account, once 10 minutes have passed since its last reading; and when you press Refresh'
  const times = (text: string) => text.split(PACE).length - 1

  it('every text that says how often an idle account is read says the same, a run of the app\'s own and Refresh included', () => {
    const readme = flat('README.md')
    const privacy = flat('PRIVACY.md')
    const guide = flat('docs', 'USER_GUIDE.md')
    const net = tip('tip.transparency.network-activity')
    expect(times(readme), 'README').toBe(2)
    expect(times(privacy), 'PRIVACY.md').toBe(2)
    expect(times(guide), 'the user guide').toBe(1)
    expect(times(net), 'the network tip').toBe(2)
    expect(times(body('accounts')), 'the Accounts section').toBe(1)
    expect(times(body('privacy')), 'the privacy topic').toBe(2)
    expect(times(body('known-issues')), 'the known issues').toBe(2)
    for (const text of [readme, privacy, guide, net, ...APP_KNOWLEDGE_SECTIONS.map((s) => s.body)]) {
      expect(text).not.toMatch(/once every (3|few) hours(?!, or, after)/)
      expect(text).not.toMatch(/account at most every 3 hours/)
      // The read is not the background check's alone.
      expect(text).not.toMatch(/[Oo]nly in the app's slow background check|which runs only in the app/)
    }
    expect(privacy).toContain('The Codex usage check runs as part of the app\'s background check of idle accounts, whether or not the Accounts page is open, and when you press Refresh;')
    expect(readme).toContain('**Refresh** on it reads that one account now, at most once a minute, as it does on a reading more than 6 hours old')
  })

  it('the Account usage page section gives the pace, the back-off and who is read', () => {
    const a = body('accounts')
    expect(a).toContain(`A slow background check reads idle accounts to catch use made elsewhere, and reads their usage only: one request at a time, at least 10 minutes apart. Each account is read ${PACE}.`)
    expect(a).toContain('It reads a Claude Code account only while the sign-in stored for it is still valid.')
    expect(a).toContain('for the time Anthropic names or, when it names none, for a wait that starts at 15 minutes and doubles up to 4 hours')
    expect(a).toContain('A check that fails for another reason is tried again 3 hours later, never over and over; an account whose sign-in Anthropic refused is not checked again until it is signed in again')
    expect(a).not.toContain('about 2 minutes and doubles up to 30')
    expect(a).not.toContain('at most one every few minutes')
    expect(a).not.toContain('refresh is in flight')
    // Owner, 12 Dec 2026: Refresh reads one account in No reading since reset.
    expect(a).toContain('The page asks for no reading itself, from Anthropic or through Codex, except Refresh (below)')
    expect(a).toContain('Refresh, on a card and in its details (with an old reading, or none since its reset), reads that one account now: at most once a minute, never while a rate limit holds its host, and never renewing a sign-in')
    // 2.1.3-beta.45 (#904): an old reading says its age and can be read again.
    expect(a).toContain('Once that reading is more than 6 hours old, its card says the age where the hours to the reset sit')
    expect(a).toContain('A run the app makes itself on an account with no session open (a Codex or Claude code review, an Ask Conductor answer in place, a Sentinel analysis, an Insights report) makes that account due at once')
    // No cloud agent runs in this version, so the sentence names none.
    expect(a).not.toMatch(/a cloud agent, an Insights report/)
  })

  it('the app renews no sign-in, and a lapsed account is shown as an estimate', () => {
    const a = body('accounts')
    expect(a).toContain('The app never renews a Claude Code sign-in itself, and reading usage never changes the file that holds it: Claude Code renews a sign-in that is still valid when you next open a session on the account')
    // #517: the line marks the figures "~"; since 2.1.3-beta.31 (#534) the
    // account's details say why (the dashboard has no open line).
    expect(a).toContain('its figures are marked ~, and its details say Last reading, how long ago, and estimate, with each limit past its reset saying No reading since reset; Refresh on it says Sign-in lapsed and offers Sign in.')
    expect(a).not.toContain('claude auth status')
    expect(a).not.toContain('renews it with no window')
    expect(a).not.toContain('A renewal that fails')
    expect(body('privacy')).toContain('The app itself never renews a sign-in.')
    // A machine's own usage question is one of the app's network calls (PRIVACY.md's table, the network tip).
    expect(body('privacy')).toContain('On a machine you added, Claude Code there asks for its account\'s allowance itself, with the sign-in kept there, which the app never sees')
    expect(body('privacy')).not.toContain('platform.claude.com')
  })

  it('idle Codex accounts are read by the same check, never on opening the page; no card has Read usage again', () => {
    const a = body('accounts')
    expect(a).toContain('the same slow background check asks Codex to run its own usage check, in that account\'s folder, in turn with the Claude Code accounts and at the same pace')
    expect(a).toContain('Opening the page asks Codex for nothing.')
    expect(a).toContain('After a Codex check fails, the next Codex check waits 15 minutes, a wait that doubles up to 4 hours while they keep failing')
    // A Codex account's menu holds Make default, Make reviewer, Sign out and
    // Archive; it has no Sign in again now. Since 2.1.3-beta.31 (#534) the
    // menu is the details' menu, not a line's.
    expect(a).toContain("Sign in again, in its details' menu, opens a tab for it, and Claude Code starts in that tab")
    expect(a).not.toContain('a Codex card has no menu.')
    expect(body('privacy')).toContain('the app\'s slow background check of idle accounts can ask Codex to run its own usage check in that account\'s folder')
    expect(body('privacy')).toContain(`That happens for each account ${PACE}.`)
    expect(body('known-issues')).toContain(`For an account with no session open, the app\'s slow background check reads it again, ${PACE}.`)
    expect(body('known-issues')).toContain(`the background check reads each idle account ${PACE}.`)
    for (const s of APP_KNOWLEDGE_SECTIONS) expect(s.body).not.toContain('Read usage again')
  })

  it('the tips say the same', () => {
    const usage = TIPS_LIBRARY.find((x) => x.variants.primary.title === 'Account usage, without the extra calls')!.variants.primary.body
    expect(usage).toContain('a slow check reads idle accounts')
    expect(usage).not.toMatch(/renews itself|Read usage again|refreshes a signed-in account/)
    const net = tip('tip.transparency.network-activity')
    expect(net).toContain('at most once every 5 minutes for each account, only when statusline is enabled, and on this computer none while the app waits out a rate limit.')
    expect(net).toContain('(one request at a time, at least 10 minutes apart) reads each')
    expect(net).toContain(`in the app\'s slow background check of idle accounts, each account ${PACE}`)
    expect(net).not.toMatch(/Read usage again|once per Claude Code command/)
    // platform.claude.com was the renewal's host; since #844 it is named once,
    // for the public model list Sentinel reads.
    expect(net.split('platform.claude.com')).toHaveLength(2)
    expect(net).toContain('Anthropic\'s public list of Claude models (`platform.claude.com`)')
  })

  it('README, PRIVACY.md and the user guide name no renewal and no read on opening the page', () => {
    const readme = flat('README.md')
    const privacy = flat('PRIVACY.md')
    const guide = flat('docs', 'USER_GUIDE.md')
    expect(readme).toContain('The app never renews a sign-in itself: Claude Code renews an account\'s sign-in when you open a session on it')
    expect(readme).toContain(`the app checks the usage of idle accounts still signed in, Claude Code\'s and Codex\'s, in the background, one at a time and at least 10 minutes apart, each account ${PACE}`)
    expect(readme).toContain('which runs in the app\'s slow background check of idle accounts, for each Codex account you added')
    expect(privacy).toContain('at most once every 5 minutes for each account, and on this computer none while the app waits out a rate limit')
    expect(privacy).toContain(`in the app\'s slow background check (one request at a time, at least 10 minutes apart), each account ${PACE}. Only while the account\'s stored sign-in is still valid`)
    expect(privacy).toContain(`| In the app\'s slow background check of idle accounts (one request at a time, at least 10 minutes apart), each account ${PACE}. About a second each.`)
    expect(guide).toContain('that CCC\'s slow background check of idle accounts asks Codex to run in that account\'s own folder')
    for (const text of [readme, privacy, guide]) {
      expect(text).not.toContain('Read usage again')
      expect(text).not.toContain('renews its sign-in by itself')
    }
    // platform.claude.com was the renewal's host. Since #844 it is named again,
    // once each, for one other thing: the public model list Sentinel reads.
    expect(guide).not.toContain('platform.claude.com')
    for (const text of [readme, privacy]) expect(text.split('platform.claude.com')).toHaveLength(2)
    expect(readme).toContain('Anthropic\'s public list of Claude models from `platform.claude.com`')
    expect(privacy).toContain('| `platform.claude.com`, `raw.githubusercontent.com`, `api.github.com` | Sentinel (off by default)')
  })

  it('the beta.26 release note names the Account usage page as the app does and says what changed', () => {
    const e = changelog.find((x) => x.version === '2.1.3-beta.26')!
    const all = e.changes.map((c) => c.description).join(' ')
    expect(all).toContain('the app no longer renews a Claude Code sign-in itself: Claude Code renews it when you next open a session on the account')
    expect(all).toContain('a limit past its reset reads 0% used')
    expect(all).toContain('one request at a time, at least 10 minutes apart, and each account at most every 3 hours')
    expect(all).toContain('for the time it names or for a wait that grows from 15 minutes to 4 hours')
    expect(all).toContain('say Rate limited, with a countdown to the next check')
    // The page is named as the app names it: its rail label and title read Account usage. The
    // Accounts name belongs to Settings, Accounts. The Codex line says no "either".
    expect(all).toContain('Opening the Account usage page now asks Anthropic and Codex for nothing')
    expect(all).not.toContain('Usage page')
    expect(all).not.toContain('asks Codex for a reading either')
    expect(all).not.toContain('Accounts page')
    expect(all).not.toContain('renews a lapsed sign-in')
    expect(all).not.toContain('about 2 minutes to 30')
    // A lapsed account is not checked: the old line that said it was checked again every few
    // minutes is gone.
    expect(all).not.toContain('checked again every few minutes')
    expect(all).toContain('is not checked: its card says Last reading, how long ago, and estimate')
  })

  it('still said elsewhere: the Accounts page as #517 built it, as the beta.31 dashboard says it: the rate limit once, the estimate marked', () => {
    const tour = JSON.stringify(trainingSteps)
    expect(tour).toContain('its details name the tabs running on it, under **Running**')
    expect(tour).not.toContain('says how many tabs run on it')
    expect(tour).not.toContain('open line')
    const usageTip = TIPS_LIBRARY.find((x) => x.variants.primary.title === 'Account usage, without the extra calls')!.variants.primary.body
    expect(usageTip).not.toContain('Resets soonest')
    const usage = TIPS_LIBRARY.find((x) => x.variants.primary.title === 'Account usage, without the extra calls')!.variants.primary.body
    expect(usage).not.toContain('countdown on the lines')
    expect(usage).toContain('A figure marked ~ is an estimate, because that sign-in has lapsed.')
  })

  it('still said: the Accounts page as #517 built it, as the beta.31 dashboard says it: the rate limit once, the estimate marked', () => {
    const a = body('accounts')
    expect(a).toContain("the page says Rate limited, retries in, with a countdown, under its contexts (Background check rate limited, when you point at it), once for the whole page, while each idle card keeps its last reading; an account's details say Rate limited, with Next check in and the same countdown")
    expect(a).toContain('A limit whose reset time has passed with no newer reading is not known, never 0%: it says No reading since reset, with the age of the last reading')
    expect(a).toContain("the card shows the account's last reading with its figures marked ~, and its details say it is waiting for its session's first reading")
    expect(body('settings-scope')).toContain("A session that was refused, or that started with its project settings unchecked, shows one line in that account's details on the Accounts page (under Running), and What to do there says why and what to change. What was left out for each launch is written to the app log.")
  })

  it('still said: an idle account whose sign-in has lapsed has its own known issue', () => {
    expect(issue('An idle Claude Code account whose sign-in has lapsed is not read in the background')).toBeDefined()
  })
})

// Review F3, F19: each account is on the
// Accounts page now. Every sentence that sends the reader to one account
// names the page; "Settings, Accounts" stays only for what is still there
// (the Providers card, Code reviews, the two web-page choices, archived and
// unfinished accounts, Resuming sessions).
describe('the Accounts page sweep', () => {
  const all = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')
  const stepText = (id: string) => JSON.stringify(trainingSteps.find((s) => s.id === id)!)

  it('every sentence about one account names the Accounts page', () => {
    for (const said of [
      "shows one line in that account's details on the Accounts page (under Running)",
      'Turn Codex on in Settings, Accounts (the Providers card), and add one or more Codex accounts with Add account on the Accounts page',
      // 2.1.3-beta.31: the account's details in the right bar
      // hold its sign-ins and its menu.
      'so add a Codex account with Add account on the Accounts page.',
      // 2.1.3-beta.36 (lane SVS): one Account for each assistant under Sentinel.
      'or to add a Codex account with Add account on the Accounts page and choose it there.',
      'the Accounts page lists your Codex accounts and whether each is signed in',
      // 2.1.3-beta.32 (lane L10): a state is a word or two, its sentence on hover
      // 2.1.3-beta.32 (lane L10): the Accounts page shows one card per account
    ]) expect(all, said).toContain(said)
    expect(all).not.toContain("line's menu")
    expect(all).not.toContain('open line')
    for (const gone of [
      'under Settings, Accounts.',
      'and add one or more Codex accounts in Settings, Accounts:',
      'your Codex accounts are in the Codex section below it',
      'its Accounts link opens Settings, Accounts.',
      'in Settings, Accounts with Add Codex account',
      'In Settings, Accounts, such an account shows as not checked',
      'Check Settings, Accounts, then try again.',
      'or use Make active on the account in Settings, Accounts.',
      '(Settings, Accounts), then Restart the tab.',
      'Settings, Accounts says plainly when a session was refused',
      'add a Codex account in Settings, Accounts',
    ]) expect(all, gone).not.toContain(gone)
  })

  // Round 2, F2: the page has lines and menus, not cards. A sentence that sends
  // the reader to "its card" or "its row" for an account sends them nowhere.
  it('no sentence sends the reader to an account card, or an account row, that the page does not have', () => {
    const root = path.resolve(__dirname, '..', '..', '..')
    const flat = (...p: string[]) => fs.readFileSync(path.join(root, ...p), 'utf8').replace(/\s+/g, ' ')
    const tipBody = TIPS_LIBRARY.find((t) => t.id === 'tip.account-usage-reuse')!.variants.primary.body
    const guide = flat('docs', 'USER_GUIDE.md')
    const readme = flat('README.md')
    for (const gone of ['from its card', "first account's card", 'the card shows the last reading', 'its card shows its last reading', 'its row reads', 'Check sign-in on its row', 'shows the answer on the row', 'The row then reads']) {
      expect(all, gone).not.toContain(gone)
      expect(tipBody, gone).not.toContain(gone)
      expect(guide, gone).not.toContain(gone)
    }
    for (const gone of ['A card says', 'otherwise the card shows']) expect(tipBody, gone).not.toContain(gone)
    // 2.1.3-beta.32 (lane L10): the Accounts page shows one card per account
    // 2.1.3-beta.31: the line keeps its sign-in state (the
    // Sign-in column, ledger.ts signInCellOf); Check sign-in's answer and the
    // account's menu are in its details (AccountDetails.tsx).
    expect(all).toContain("its details show the last reading from the account's latest session")
    expect(all).toContain('so its details read Confirm each launch and Cannot run reviews')
    expect(all).toContain('then Check sign-in in its details.')
    // 2.1.3-beta.32 (lane L10): a state is a word or two, its sentence on hover
    expect(all).toContain('its sign-in reads Needs attention')
    expect(all).toContain("shows the answer in the account's details as a state")
    expect(all).toContain('Its sign-in then reads Needs attention (point at it for why)')
    expect(guide).toContain("your Codex accounts are on the **Accounts** page, and *Test connection* is now **Check sign-in**, in the Sign-in part of each account's details.")
    expect(guide).toContain('a Codex account you added with **Add account** on the Accounts page.')
    expect(guide).toContain('the account kept for a 2.1.1-beta.2 **Use this sign-in**')
    expect(guide).toContain('its details read **Confirm each launch**')
    expect(guide).toContain('**Check sign-in** in its details.')
    expect(guide).toContain("shows the answer in the account's details (for example")
    // 2.1.3-beta.32 (lane L10): a state is a word or two, its sentence on hover
    expect(guide).toContain('its sign-in reads **Needs attention** and its details say')
    expect(guide).not.toContain('a Codex account you added in Settings, Accounts')
    expect(readme).toContain("The old Settings Codex tab's switch is now on the Providers card in **Settings → Accounts**, and its accounts are on the **Accounts** page.")
    expect(readme).not.toContain('The old Settings Codex tab is now part of **Settings → Accounts**.')
  })

  it('the training steps: adding an account, the Providers and Accounts card, and a card for the page', () => {
    expect(stepText('multi-account')).toContain('run /login in a session, or Add account on the Accounts page')
    expect(stepText('multi-account')).not.toMatch(/Settings → Accounts → Add/)
    const providers = stepText('provider-accounts')
    // 2.1.3-beta.31: a line opens the account's details in
    // the right bar; their menu holds the rest.
    // 2.1.3-beta.32 (lane L10): the Accounts page shows one card per account
    expect(providers).toContain("Click an account's card on the **Accounts** page for its details")
    expect(providers).not.toMatch(/round \*\*chip\*\*|Each Codex account has a menu|A row reading|choose \*\*Edit\*\*/)
    expect(providers).toContain('their menu (the three dots) has **Make default**, **Make reviewer**, **Sign out of Codex** and, once the account is inactive, **Archive**')
    const page = stepText('accounts')
    expect(page).toContain('**person icon** on the left rail')
    expect(page).toContain('Three groups: **In use**')
    // 2.1.3-beta.32 (lane L10): accounts are in the order of their week
    expect(page).toContain('**Available** (free to start on)')
    expect(page).toContain('**Not usable now**')
    // 2.1.3-beta.32 (lane L10): the Accounts page shows one card per account
    expect(page).toContain('Click a card for its **details** in the right bar')
    expect(page).toContain("**Add account**, in the page's header")
    expect(page).not.toContain('**Not in use**')
    expect(page).not.toContain('Open two lines at once')
    expect(page).not.toContain('one line is open at a time')
    // Its place in the Feature Guide: after the Providers and Accounts card.
    const ids = trainingSteps.map((s) => s.id)
    expect(ids.indexOf('accounts')).toBe(ids.indexOf('provider-accounts') + 1)
  })

  // Round 3, F1: a Codex line's menu holds Make default, Make reviewer, Sign out
  // of Codex and Archive (only once the account is inactive); Sign in again,
  // Check sign-in and Make active or inactive are on the open line
  // (LedgerRow.tsx, SignInLayers.tsx). The Accounts page's button is Add account.
  it('no sentence puts an action in a Codex account\'s menu that its open line holds (round 3, F1)', () => {
    const root = path.resolve(__dirname, '..', '..', '..')
    const guide = fs.readFileSync(path.join(root, 'docs', 'USER_GUIDE.md'), 'utf8').replace(/\s+/g, ' ')
    const bullets = trainingSteps.find((s) => s.id === 'provider-accounts')!.bullets
    for (const gone of ['The menu on each account row', "Sign in again in a Codex account's menu", 'Its menu lists Make inactive', 'listed under Archived']) {
      expect(all, gone).not.toContain(gone)
    }
    for (const gone of ['Its menu lists **Make inactive**', 'choose **Add Codex account**']) expect(guide, gone).not.toContain(gone)
    expect(bullets.join('\n')).not.toContain('**Add Codex account**')
    // 2.1.3-beta.31: the details' menu (AccountDetails.tsx)
    // holds Make default, Make reviewer, Sign out of Codex and Archive; the
    // details hold Sign in again, Check sign-in and the Active switch.
    expect(all).toContain("The menu in each account's details on the Accounts page (its three dots) sets them (Make default, Make reviewer) and also has Sign out of Codex, and Archive once the account is inactive; the details also hold Sign in again, Check sign-in, and the Active switch that makes the account inactive or active.")
    expect(all).toContain('Archived accounts are listed in Settings, Accounts under Archived, each with Restore.')
    expect(all).toContain('and it is listed in Settings, Accounts under Archived with no Restore.')
    expect(all).toContain("Sign in again, in the Sign-in part of a Codex account's details, first asks which account you are signing in to:")
    expect(all).toContain("Make inactive is its Active switch, and its details' menu then lists Archive first; Sign Codex out on this computer...,")
    expect(guide).toContain("**Make inactive** is its **Active** switch, and its details' menu then lists **Archive** first;")
    expect(guide).toContain('choose **Add account** on the Accounts page, choose **Make default**')
    expect(bullets).toContain('**Add account** for Codex, with ChatGPT or an API key')
  })

  // Round 3, F4: one complete sweep of the surfaces the branch touches for the
  // old page name, card, row and menu wording.
  it('no surface keeps a menu that lists what it does not hold, or the retired Account usage page (round 3, F4)', () => {
    const root = path.resolve(__dirname, '..', '..', '..')
    const flat = (...p: string[]) => fs.readFileSync(path.join(root, ...p), 'utf8').replace(/\s+/g, ' ')
    const guide = flat('docs', 'USER_GUIDE.md')
    const readme = flat('README.md')
    const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.accounts-page-line')!.variants.primary.body
    const highlights = (trainingSteps.find((s) => s.id === 'provider-accounts')!.highlights ?? []).join('\n')
    // Archive is in a Codex line's menu only once the account is inactive (canOfferArchive).
    // 2.1.3-beta.31: the details' menu says Sign out of Codex.
    expect(all).toContain('Make default, Make reviewer, Sign out of Codex and, once the account is inactive, Archive for a Codex account.')
    expect(all).not.toContain('Make default, Make reviewer, Sign out and Archive for a Codex account.')
    expect(guide).toContain('**Sign out of Codex** and, once the account is inactive, **Archive**. The details also hold **Sign in again**')
    expect(guide).not.toContain('**Sign out** and **Archive**. Open the line for')
    expect(readme).toContain('Remove, or Archive once the account is inactive.')
    expect(readme).not.toContain('Remove or Archive.')
    expect(highlights).toContain('**Sign out of Codex** and, once the account is inactive, **Archive**')
    expect(highlights).not.toContain('**Sign out** and **Archive**')
    expect(tip).not.toContain('holds the rest: **Make default**, **Make reviewer**, **Remove** or **Archive**.')
    // Settings, General: the per-limit toggles' hint named a view that is gone.
    const settings = flat('src', 'renderer', 'components', 'SettingsPage.tsx')
    expect(settings).not.toContain('open the account usage view')
    expect(settings).toContain('once your usage limits load (start a session once).')
  })

  // Round 4, X1: the reviewer choice moved to the Accounts page (Make reviewer, and
  // Make default when no reviewer is set). The Code reviews lines that stay in
  // Settings, Accounts only show it (accounts-ui.tsx ReviewerLineBlock has no
  // control), so no sentence sends a reader there to change it. The Built-in
  // Tools note already reads 'Changes here or in Accounts apply to sessions
  // started after them.' (CodeReviewTools).
  it('the Code review sentence sends a change of reviewer to the Accounts page, not to Settings, Accounts (round 4, X1)', () => {
    const root = path.resolve(__dirname, '..', '..', '..')
    const guide = fs.readFileSync(path.join(root, 'docs', 'USER_GUIDE.md'), 'utf8').replace(/\s+/g, ' ')
    const knowledge = all.replace(/\s+/g, ' ')
    const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.review-switches')!.variants.primary.body.replace(/\s+/g, ' ')
    const NEW = 'Changes there, or to the reviewer account on the Accounts page, apply to sessions started after them.'
    expect(knowledge).not.toContain('Changes there or in Settings, Accounts apply')
    expect(tip).not.toContain('Changes there or in Settings, Accounts apply')
    expect(guide).not.toContain('Changes there or in Settings → Accounts apply')
    expect(knowledge).toContain(NEW)
    expect(tip).toContain(NEW)
    expect(guide).toContain(NEW)
  })

  it("still said: the chatgpt.com row signs out, and says who it is signed in as (F19, F1)", () => {
    expect(all).toContain('Sign out on that row clears it, and archiving the account clears it first')
    expect(all).toContain("Choose Sign in on the chatgpt.com row of the account's details on the Accounts page,")
  })
})

// A Claude Code config's extra CLI arguments take a
// channel right after --channels or --dangerously-load-development-channels.
// The Feature Guide (and Ask Conductor, which reads the same text) said a word
// that starts with an address is refused, with no exception, so it would have
// told a user channels cannot be used. What it says now, and a tip for a
// feature a user would not find alone (neither option is in claude --help).
// Every example either gives is checked against the rule itself, so the text
// cannot advertise a value the dialog refuses.
describe('channels in a Claude Code session, where the Feature Guide, Ask Conductor and a tip read them (#544)', () => {
  const sessions = () => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'sessions')!.body
  const tip = () => TIPS_LIBRARY.find((t) => t.id === 'tip.claude-channels')
  const SAID = [
    'A word that starts with an address is taken in one place: right after --channels or --dangerously-load-development-channels, where it names a Claude Code channel.',
    'A channel is an MCP server that can push messages into the conversation, so messages can arrive in the session that nobody typed; load only channels you trust.',
    "Give each one as server:<name> (a server in the session's MCP settings) or plugin:<name>@<marketplace>, several separated by spaces, such as --channels plugin:telegram@claude-plugins-official, or one after an = sign.",
    "--channels loads channels on the approved list (Anthropic's, or your organisation's where it sets one); --dangerously-load-development-channels also loads ones that are not, such as a server of your own, and Claude Code then shows its own warning when the session starts and waits until you choose to go on or to exit.",
    "Claude Code's startup notice lists the channels you gave it, and says why when one does not load.",
    'Either channel option is taken only spelled exactly so, and every other option that starts with --dangerously, such as --dangerously-skip-permissions, is still refused.',
    'Point at Argument refused for why: what that option does and, where the app has its own control for the same thing, which one to use instead, such as Model, Effort, Permissions, the Folder, or the resume list a session opens with and Restart.',
  ]

  it('the Sessions section says where a channel goes, what it does, the development option\'s warning, and that a refusal says why', () => {
    const s = sessions()
    for (const said of SAID) expect(s).toContain(said)
    // The exception follows the rule it is an exception to, before the
    // sentence both assistants share.
    const rule = s.indexOf('a word that starts with an address, a name and a colon as a web address does')
    const exception = s.indexOf(SAID[0])
    expect(rule).toBeGreaterThan(-1)
    expect(exception).toBeGreaterThan(rule)
    expect(s.indexOf('For either assistant, a value its rule refuses is not saved')).toBeGreaterThan(exception)
    expect(s).not.toMatch(/—/)
  })

  it('every channel the Sessions section gives as an example is one the rule takes, and what it says stays refused is refused', () => {
    const s = sessions()
    const example = /such as (--channels \S+?), or one after an = sign\./.exec(s)
    expect(example).not.toBeNull()
    const [option, channel] = example![1].split(' ')
    for (const v of [
      example![1],
      `${option}=${channel}`, // one after an = sign
      `${option} ${channel} plugin:discord@claude-plugins-official`, // several separated by spaces
      '--dangerously-load-development-channels server:agent-orchestration', // a server of your own
    ]) expect(claudeExtraArgsProblem(v), v).toBeNull()
    // Taken in one place only, spelled exactly, and every other --dangerously option refused.
    for (const v of [channel, `--verbose ${channel}`, `--Channels ${channel}`, '--dangerously-skip-permissions']) {
      expect(claudeExtraArgsProblem(v), v).not.toBeNull()
    }
  })

  it('each app control the Sessions section says a refusal names is one a refusal does name', () => {
    const s = sessions()
    for (const [control, refused] of [
      ['Model', '--model=x'],
      ['Effort', '--effort=high'],
      ['Permissions', '--permission-mode=plan'],
      ['Folder', '--worktree'],
      ['the resume list a session opens with', '--resume'],
      ['Restart', '--continue'],
    ] as const) {
      expect(s).toContain(control)
      expect(claudeExtraArgsProblem(refused), refused).toContain(control)
    }
  })

  it('a tip says how to load a channel, carries the Claude Code mark and is offered on every system, in the same words', () => {
    const t = tip()
    expect(t).toBeDefined()
    expect(t!.provider).toBe('claude')
    expect(t!.platforms).toBeUndefined()
    expect(t!.requires).toBeUndefined()
    const p = t!.variants.primary
    for (const k of ['bodyMac', 'bodyWin', 'focusHintMac', 'focusHintWin'] as const) expect(p[k], k).toBeUndefined()
    for (const said of [
      "in a config's Arguments, under More, Startup, to let that channel send messages into the session.",
      'Load only channels you trust: messages can arrive that nobody typed, and a channel that relays permission prompts can answer them.',
    ]) expect(p.body).toContain(said)
    expect(`${p.shortText}\n${p.title}\n${p.body}\n${p.focusHint}`).toMatch(/^[\x20-\x7e\n]*$/)
    // Its focus hint names the dialog's own section and field.
    expect(p.focusHint).toBe('Edit config: More, Startup, Arguments')
    const groups = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'renderer', 'components', 'config-editor', 'groups.tsx'), 'utf8')
    const places = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'renderer', 'components', 'config-editor', 'places.ts'), 'utf8')
    expect(places).toMatch(/startup: 'Startup'/)
    expect(groups).toContain('name="Arguments"')
  })

  it('every channel the tip gives as an example is one the rule takes', () => {
    const examples = [...tip()!.variants.primary.body.matchAll(/`(--(?:channels|dangerously-load-development-channels) [^`]+)`/g)].map((m) => m[1])
    expect(examples.length).toBeGreaterThanOrEqual(1)
    for (const v of examples) expect(claudeExtraArgsProblem(v), v).toBeNull()
  })
})

// 2.1.3-beta.31, plan step L16.5, lane L11b: lane
// L16 made one table of every option of Claude Code's, each taken with a
// check or refused with its own reason, and the Feature Guide (which Ask
// Conductor reads too) still listed --mcp-config, --agent and --plugin-dir as
// refused. Each sentence it says now is checked against the rule and the
// marks themselves; Known issues says what was not started for real, the
// warning the app does not answer, and the path limits, each with what to do.
describe('extra CLI arguments by the table, where the Feature Guide and Ask Conductor read them (#544 part 2)', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body
  const issue = (start: string) => {
    const found = body('known-issues').split('\n\n').filter((p) => p.startsWith(start))
    expect(found, start).toHaveLength(1)
    return found[0]
  }
  const problem = (v: string, host?: 'posix' | 'windows') => claudeExtraArgsProblem(v, host ? { host } : {})

  it('names exactly the options the rule takes, and each one passes the rule as the text writes it', () => {
    const s = body('sessions')
    const taken = /Taken, each spelled exactly, with its value after an = sign\. (.*?) For that last one/.exec(s)
    expect(taken).not.toBeNull()
    const named = new Set([...taken![1].matchAll(/--([a-z]+(?:-[a-z]+)*)/g)].map((m) => m[1]))
    expect([...named].sort()).toEqual([...CLAUDE_ALLOWED.keys()].sort())
    for (const v of ['--mcp-config=/srv/mcp.json', '--plugin-dir=/srv/plugin', '--plugin-dir-no-mcp=/srv/plugin', '--strict-mcp-config', '--agent=reviewer', '--teammate-mode=in-process', '--allow-dangerously-skip-permissions']) {
      expect(problem(v, 'posix'), v).toBeNull()
    }
    expect(problem('--mcp-config=C:\\mcp\\mcp.json', 'windows')).toBeNull()
    expect(problem('--teammate-mode=tmux')).toContain('in tmux or iTerm2 panes outside this tab')
    // What a taken option does, as the tab's tooltip and the dialog say it.
    expect(s).toContain('--mcp-config=<file> adds MCP servers beside the app\'s own, and --strict-mcp-config loads only those and the app\'s, not the project\'s or your own.')
    expect(claudeExtraArgsMarks('--strict-mcp-config').lines.join(' ')).toContain('only the app\'s MCP servers and any extra MCP config file load; the project\'s and your own do not')
    expect(s).toContain('whose definition can set its own tools, model and permission mode')
    expect(claudeExtraArgsMarks('--agent=reviewer').lines.join(' ')).toContain('whose definition can set its own tools, model and permission mode')
    expect(s).toContain('the row says Bypass in cycle: Bypass skips every permission prompt, including file writes and shell commands, and with this option Claude Code can also run most edits and commands in plan mode before a plan is approved.')
    expect(BYPASS_IN_CYCLE_WARNING).toContain('which skips every permission prompt, including file writes and shell commands. With this option Claude Code can also run most edits and commands in plan mode before a plan is approved.')
  })

  it('says how a path is given, and each limit it names is one the rule applies', () => {
    const s = body('sessions')
    expect(s).toContain('A file or folder is given as its full path on the machine the session runs on, starting with / or a drive letter: a relative path is read from the session\'s folder, which a cloned project can fill.')
    expect(problem('--mcp-config=mcp.json', 'posix')).toContain('a relative path is read from the session\'s folder, which a cloned project can fill')
    expect(problem('--plugin-dir=//server/share/plugin', 'windows')).toContain('is a network path')
    expect(problem('--plugin-dir=/srv/a,b', 'posix')).toContain('holds a comma')
    expect(problem('--plugin-dir=C:/plugins/x', 'posix')).toContain('is a Windows drive path, and this session runs on a Mac or Linux machine')
    for (const v of ['--plugin-dir=/srv/caf\u00e9', '--plugin-dir=/srv/it\'s', '--plugin-dir=~/plugin']) expect(problem(v, 'posix'), v).not.toBeNull()
    expect(s).toContain('a path with a space, an accented letter, an apostrophe or ~ cannot be given here: copy the file to a folder whose path has none of them')
  })

  it('each option it names as refused is refused, with the reason it gives', () => {
    const s = body('sessions')
    for (const [v, control] of [
      ['--model=x', 'Model'], ['--effort=high', 'Effort'], ['--permission-mode=plan', 'Permissions'],
      ['--dangerously-skip-permissions', 'Permissions'], ['--resume', 'the resume list a session opens with, and with Restart'],
      ['--continue', 'the resume list a session opens with, and with Restart'],
    ] as const) {
      expect(s, v).toContain(v.split('=')[0])
      expect(problem(v), v).toContain(control)
    }
    for (const v of ['--print', '--cloud', '--background', '--desktop']) {
      expect(s, v).toContain(v)
      expect(problem(v), v).toContain('in a Terminal only tab')
    }
    for (const v of ['--fork-session', '--from-pr', '--teleport', '--init']) {
      expect(s, v).toContain(v)
      expect(problem(v), v).toContain('every start, Restart included')
    }
    expect(problem('--agent-id=x')).toContain('not one to type')
    expect(s).toContain('--settings: put your settings in the project\'s .claude/settings.local.json.')
    expect(problem('--settings=x')).toContain('put settings of your own in the project\'s .claude/settings.local.json')
    expect(s).toContain('--agents: put each agent in a file in the project\'s .claude/agents folder, and run one with --agent=<name>.')
    expect(problem('--agents=x')).toContain('put each agent in a file in the project\'s .claude/agents folder, and run one with --agent=<name>')
    expect(s).toContain('--worktree: make the worktree first and set it as the Folder.')
    expect(problem('--worktree')).toContain('Make the worktree first, and set it as the Folder')
    // Every kept option the Feature Guide names: [the option as typed, the
    // guide's words for what to do, the words of the rule's own reason].
    const switchesOff = '--bare, --safe-mode, --setting-sources and --restricted would switch off, or not keep out, what the app gives every session: run claude with them in a Terminal only tab.'
    const outright = '--session-id, --watch-artifact, --project-config-root, --managed-settings and --client-data-url are refused outright.'
    const kept: ReadonlyArray<readonly [string, string, string]> = [
      ['--tmux', '--tmux: turn Persistent on for a session on a machine.', 'to keep a session running on a host, connect as SSH Persistent'],
      ['--session-id=x', outright, 'its resume and its status line follow'],
      ['--prefill=x', '--prefill: a prompt button set to Type it only does it.', 'where the app expects an empty prompt to type into; a prompt button set to Type it only puts its text in the prompt without sending it'],
      ['--prefill-b64=x', '--prefill: a prompt button set to Type it only does it.', 'where the app expects an empty prompt to type into'],
      ['--bare', switchesOff, "so the app's hooks and status line do not run"],
      ['--safe-mode', switchesOff, 'run claude --safe-mode in a Terminal only tab'],
      ['--plugin-url=x', '--plugin-url: download the plugin once and give its folder with --plugin-dir=<folder>.', 'download it once, and give its folder with --plugin-dir=<folder>'],
      ['--messaging-socket-path=x', '--messaging-socket-path: a channel does that in the open.', 'a channel does that in the open'],
      ['--watch-artifact=x', outright, 'text nobody in the session typed'],
      ['--project-config-root=x', outright, "reads the project's settings and .mcp.json from another folder"],
      ['--managed-settings=x', outright, 'gives policy settings, which only a program that starts Claude Code for its own use passes'],
      ['--client-data-url=x', outright, 'loads a signed configuration document from a web address, and stops the start when it cannot'],
    ]
    for (const [v, guide, rule] of kept) {
      expect(s, v).toContain(guide)
      expect(problem(v, 'posix'), v).toContain(rule)
    }
    expect(s).not.toContain('are refused too.')
    expect(s).toContain(switchesOff)
    for (const v of ['--setting-sources=project', '--restricted']) {
      expect(problem(v), v).toContain('the settings file the app gives every session carries your user settings and the hooks of all three')
      expect(problem(v), v).toContain('in a Terminal only tab')
    }
    expect(problem('--restricted')).toContain('so a project\'s hooks would still run in it')
    expect(s).toContain('they start with an option: Claude Code would read a first word that is not one as one more of the app\'s MCP config files.')
    expect(problem('docs/notes --verbose')).toContain('one more of the app\'s MCP config files')
    expect(s).toContain('So is a word that starts with an = sign, which zsh, a Mac\'s shell, reads as the path of a program.')
    expect(problem('--verbose =ls')).toContain('zsh')
    // Other options are the user's own, taken as typed.
    for (const v of ['--verbose', '--add-dir=docs', '--allowedTools=Bash,Edit']) expect(problem(v), v).toBeNull()
    expect(s).not.toMatch(/--mcp-config, --agent and --agents, --plugin-dir/)
  })

  it('the channel mark, the tooltip lines, the note for arguments left out, and the prompt box a prompt button waits for', () => {
    const s = body('sessions')
    expect(s).toContain('A tab that loads a channel, and its row in the sidebar, wear a small inbound-arrow mark: point at it for the channels it loads (one loaded by the development option is marked development), with the reminder that messages can arrive in the session that nobody typed and that a channel that relays permission prompts can answer them.')
    const dev = claudeExtraArgsMarks('--dangerously-load-development-channels server:agent-orchestration')
    expect(dev.lines[0]).toBe('Channels: server:agent-orchestration (development)')
    expect(dev.lines[1]).toBe('Messages can arrive in this session that nobody typed. A channel that relays permission prompts can answer them.')
    expect(s).toContain('A Claude Code tab\'s tooltip also lists the other options it takes that change what the session reads or may do: an agent, Strict MCP, a plugin folder, an extra MCP config file, and Bypass in the Shift+Tab cycle.')
    const lines = claudeExtraArgsMarks('--agent=reviewer --strict-mcp-config --plugin-dir=/srv/plugin --mcp-config=/srv/mcp.json --allow-dangerously-skip-permissions --teammate-mode=in-process', { host: 'posix' }).lines
    expect(lines).toEqual([
      'Runs as the agent reviewer, whose definition can set its own tools, model and permission mode.',
      'Strict MCP: only the app\'s MCP servers and any extra MCP config file load; the project\'s and your own do not.',
      'Plugin folder: /srv/plugin',
      'Extra MCP config file: /srv/mcp.json',
      'Bypass is in the Shift+Tab cycle.',
    ])
    // 2.1.3-beta.32 (lane L10): a tab's notices rise as a toast out of its status line (lane L19)
    expect(s).toContain('For Claude Code, that start says so in its tab\'s toast, CLI arguments left out (point at it for the reason), and the tab and its row in the sidebar wear a slashed circle that says why.')
    expect(claudeExtraArgsMarks('--model=x').leftOut).toMatch(/^The saved extra CLI arguments were left out at start: "--model=x" sets the model; the app sets it from Model$/)
    // 2.1.3-beta.32 (lane L10): a tab's notices rise as a toast out of its status line (lane L19)
    expect(s).toContain('On Claude Code it goes in only while Claude Code\'s prompt box is on the screen, ready or working on a turn (Claude Code queues a prompt sent while it works); while Claude Code shows a question of its own in its place, such as folder trust, an approval, or the warning it shows before it loads a development channel, a toast out of the tab\'s status line says so in a few words and nothing is typed. The same goes for Type it only and for Announce.')
    expect(s).toContain('The app types nothing into that warning: open the tab and answer it yourself, at each start.')
    expect(readClaudeScreenWhy(DEV_CHANNELS_WARNING).screen).toBe('blocked')
  })

  it('still said elsewhere: Known issues: what was not started for real, the warning the app does not answer, the path limits, and arguments left out', () => {
    expect(CLAUDE_ALLOWED.size).toBe(7)
    expect(claudeTabArgMarks({ extraArgs: '--mcp-config=C:\\mcp\\mcp.json', sessionType: 'ssh', sshConfig: { host: 'box', user: 'me' } as never }, 'win32')).not.toBeNull()
    expect(claudeTabArgMarks({ extraArgs: '--mcp-config=C:\\mcp\\mcp.json', sessionType: 'ssh', sshConfig: { host: 'box', user: 'me' } as never }, 'win32')?.leftOut).toBeNull()
    expect(claudeExtraArgsMarks('--mcp-config=C:\\mcp\\mcp.json', { host: 'posix' }).leftOut).toContain('is a Windows drive path, and this session runs on a Mac or Linux machine')
  })
})

// 2.1.3-beta.31 (lane L11b): the owner's hand test of image paste over the
// session helper on a Raspberry Pi 5 (arm64), on 2.1.3-beta.30; lane L7f's
// paste hint for a picture that may already be at the prompt or sent; lane
// L2f's sentences for the Accounts page without its explanatory text.
describe('image paste and the Accounts entry after the lanes merged after L11', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body
  const issue = (start: string) => {
    const found = body('known-issues').split('\n\n').filter((p) => p.startsWith(start))
    expect(found, start).toHaveLength(1)
    return found[0]
  }

  it('the Accounts entry: the email is the account, and settings are shared less what picks the account', () => {
    const a = body('accounts')
    expect(a).toContain('Logins never mix between accounts, while memory, projects, history and your settings are shared (less, on an account you added, anything that could change which account a session signs in as; see Which settings apply where), so switching never loses your place.')
    expect(a).toContain('Your existing login becomes the primary account. It is the one this computer itself is signed in to, and a session on it on this computer also takes your own settings file and shell profile as they stand, as Claude Code does outside the app.')
    expect(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'settings-scope')!.title).toBe('Which settings apply where')
    expect(a).toContain('For a Claude Code account, the email is the account; its name is only a label you can change.')
    const all = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')
    expect(all).not.toContain('What account isolation changed')
    expect(all).not.toContain('under the account\'s line, when a session was refused')
  })
})

// 2.1.3-beta.43: which account starts from its copy of the settings, and which keeps the person's own, is said the same
// way on the Feature Guide (and Ask Conductor) and in the user guide.
describe('which account takes which settings (2.1.3-beta.43)', () => {
  const all = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')
  const guide = fs.readFileSync(path.join(__dirname, '../../../docs/USER_GUIDE.md'), 'utf8').replace(/\s+/g, ' ')

  it('no sentence says the rule of an added account of every account', () => {
    for (const text of [all, guide]) {
      expect(text).not.toMatch(/\((?:in a session )?on an account, not what decides/)
      expect(text).not.toMatch(/a session on an account starts from/)
      expect(text).not.toContain('a session launched as one account runs in that account\'s own home and signs in from')
    }
  })

  it('still said: an added account starts from its copy; the first account also takes your own settings file and shell profile', () => {
    expect(all).toContain('On an account you added, one your shell or PowerShell profile sets on this computer is left out too; on the first account your profile applies, as it does outside the app.')
    expect(guide).toContain('On an account you added, one your shell or PowerShell profile sets on this computer does not win either; on the first account your profile applies, as it does outside the app.')
  })
})

// 2.1.3-beta.34 (the approved "Restart session" mockup v2): the Feature Guide
// and Ask Conductor say what the one Restart does, on every kind of tab, and
// the old Restart menu, its one-click offer and the workaround for Codex's
// update are gone.
describe('the one Restart and the harness updates (2.1.3-beta.34)', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
  it('the status line section says what Restart does, its warning, and how an update is applied', () => {
    const t = body('statusline')
    expect(t).toContain('Restart, at the right of every session\'s status line, on this computer and on another machine alike:')
    expect(t).toContain('Every press opens a short warning first, Restart session')
    expect(t).not.toContain('restarts by itself')
    expect(t).toContain('installs the update where the session runs (this computer, or the machine, through the session helper)')
    expect(t).toContain('An update that fails ends nothing: the toast says Update failed and why, with Retry, and Restart without update in its More menu.')
    // Recheck round RSr3: a helper that did not answer is Disconnected too, not a lost session.
    expect(t).toContain('When that link keeps dropping, or the helper does not answer when the tab attaches again, the tab says Disconnected and Reconnect is the one control that takes a press: it attaches to the session again, as it runs, and ends nothing.')
  })

  it('no surface describes the old Restart menu or its one-click update offer', () => {
    const all = APP_KNOWLEDGE_SECTIONS.map((x) => x.body).join('\n')
    expect(all).not.toContain('has a Restart menu in its status strip')
    expect(all).not.toContain('the strip offers that in one click')
    expect(all).not.toContain("choose Restart Codex in the status strip's Restart menu")
    expect(body('remote-sessions')).toContain('Beside it, a tab whose machine keeps its session has Reconnect')
    const tip = TIPS_LIBRARY.find((x) => x.id === 'tip.restart-on-machine')!.variants.primary.body
    expect(tip).not.toContain('Restart** menu')
    expect(tip).toContain('Reconnect only attaches to a session the machine kept.')
  })

  it('still said: a known issue names the update a machine cannot take yet, with its workaround', () => {
    expect(body('statusline')).toContain('its update is advertised only where its install step can run')
    expect(body('statusline')).toContain('the warning says newer than tested beside it')
  })
})

// 2.1.3-beta.36 (lane SVS), Sentinel beside Services: the account each
// assistant is checked on is its own, and a row whose check could not run
// still names the findings it counts (the UX review of the shots, 12 Dec).
describe('Sentinel: its account and its counts (2.1.3-beta.36)', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body

  it('Ask Conductor\'s choice is Ask Conductor\'s alone: no surface says Sentinel follows it', () => {
    expect(body('ask-conductor')).toContain('turning one of them off never changes what it is set to. While both are on')
    const surfaces = [
      ...APP_KNOWLEDGE_SECTIONS.map((x) => x.body),
      ...TIPS_LIBRARY.flatMap((x) => Object.values(x.variants).map((v) => v.body)),
      ...trainingSteps.map((x) => JSON.stringify(x)),
    ].join('\n')
    expect(surfaces).not.toMatch(/Sentinel's analysis follows/)
    expect(surfaces).not.toMatch(/Sentinel follows (the same choice|it)/)
  })

  it('when a check could not run the findings still count: the row names them first, and says not checked alone only with none', () => {
    const sentinel = body('sentinel')
    expect(sentinel).toContain('When a check could not run, a finding that reaches your setup')
    expect(sentinel).toContain('stays listed and counted, so the row names it first (N breaking or N warnings), its mark and the dot keep their colour, and its Checks say not checked where the time stands')
    expect(sentinel).toContain('The row says not checked alone only when it has none of them.')
    // The old reading, a not-checked row beside a red mark, is gone.
    expect(sentinel).not.toContain('A row that says not checked can still carry a count and a mark')
    expect(sentinel).toContain('and Setting unread when a Re-run found the app could not read whether the assistant is on')
  })

  it('the Sentinel tip names the title bar as well as Settings', () => {
    const tip = TIPS_LIBRARY.find((x) => x.id === 'tip.sentinel')!.variants.primary
    expect(tip.focusHint).toBe('Title bar: Sentinel. Settings, General: Sentinel')
  })

  it('the Sentinel count tip says amber is for warnings and names no one cause: the model checks raise amber too (SENT39)', () => {
    const tip = TIPS_LIBRARY.find((x) => x.id === 'tip.sentinel-mark')!.variants.primary
    expect(tip.body).toContain('means something that breaks, and an amber one a warning.')
    expect(tip.body).not.toContain('what the analysis of a new version finds')
  })
})

// Command buttons v1 (2.1.3-beta.36, ADR-040): a session on another machine has a
// second partner terminal, on This computer. What the knowledge and the Feature
// Guide say about it is what the code does (a review of the first build found the
// session helper text and a Restart sentence saying otherwise).
describe('the second partner terminal (Command buttons v1)', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
  const guide = () => JSON.stringify(trainingSteps)

  it('no sentence promises a Restart of the partner in view: the Retry of the connection screen, and the session\'s Restart, are what exist', () => {
    const k = body('sessions')
    expect(k).not.toContain('Restart in the partner view restarts the partner in view')
    expect(k).toContain('Retry on the connection screen over the machine\'s partner starts that partner again, and only it; Restart on the session ends both partners with it, and the ones you had open start again.')
  })
})

// A Codex sign-in that names a ChatGPT account already another live account here
// is held, and Still my account cannot clear it (reconcileAccountSignIn refuses
// it as a conflict). That covers an account signed in again in its own folder
// (signed out or expired) as another of your accounts, not only two accounts an
// earlier build set up on one sign-in; so no surface says the hold lasts "until
// you press Still my account" without naming the case where it does not.
describe('a Codex account held because its sign-in is already another account here', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
  const all = () => APP_KNOWLEDGE_SECTIONS.map((x) => x.body).join('\n')
  const issue = (start: string) => body('known-issues').split('\n').find((p) => p.startsWith(start))!
  const guide = () => fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'docs', 'USER_GUIDE.md'), 'utf8').replace(/\s+/g, ' ')
  const tip = () => TIPS_LIBRARY.find((x) => x.id === 'tip.codex-check-sign-in')!.variants.primary.body
  const step = () => trainingSteps.find((s) => s.id === 'provider-accounts')!.highlights!.join('\n')
  const adr = () => fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'architecture', 'decisions', '2026-12-12-adr-043-a-sign-in-link-opens-in-a-private-window-and-a-local-sign-in-is-checked-against-its-account.md'), 'utf8').replace(/\s+/g, ' ')
  const row = () => changelog.find((e) => e.version === '2.1.3-beta.37')!.changes.map((c) => c.description)
    .find((d) => d.startsWith('A Codex sign-in is now checked against its account by the ChatGPT account it names'))!

  it('the tip, the training step, the guide and the changelog say the same', () => {
    expect(tip()).toContain('nothing runs on it until you confirm it with Still my account.')
    expect(step()).toContain('checks it again and confirms it, unless that sign-in is already another account here (see Known issues in the Feature Guide)')
    expect(guide()).toContain('records the new sign-in; that is the only way to clear it, and it refuses a sign-in that is already another account here (ask about the way out in the Feature Guide).')
    expect(row()).toContain('is held until you confirm it (a sign-in that is already another account here cannot be confirmed: see Known issues in the Feature Guide).')
    expect(row()).toContain('that first reading is taken as the account, unless it is already another account here: Check sign-in then holds the account, and Sign in again goes by the new sign-in.')
    expect(row()).not.toContain('or held when it is already another account here')
  })

  it('ADR-043 says a first reading another live account holds is recorded by no Sign in again', () => {
    expect(adr()).toContain('first runs a status check in its own realm and records that reading (one another live account holds records nothing, and the new sign-in decides), so the decision compares against who the account is.')
  })

  it('ADR-043 lists both unchecked cases that can name an account already here: held when signed out, refused when signed in', () => {
    // A still-signed-in account set up before this version whose own sign-in
    // is already another account here: recordFirstSignInReading records
    // nothing, so decideReauth takes a sign-in as a ChatGPT account not here
    // as the account (rebind) and refuses one already here (conflict).
    expect(adr()).toContain('It also covers an account set up before this version that is signed out when it is signed in again, and one still signed in whose own sign-in is already another account here (decision 6).')
    expect(adr()).toContain('In all of these, the sign-in is taken as the account and its reading is recorded from then on, except, in the last two cases, one that names a ChatGPT account already here: held in the signed-out case, refused in the signed-in one.')
    expect(adr()).not.toContain('except, in the last case, one that names a ChatGPT account already here, which is held.')
  })

  it('the guide\'s still-signed-in bullet of Sign in again names what a sign-in as another ChatGPT account does', () => {
    expect(guide()).toContain('A sign-in that fails or is cancelled leaves the account with the sign-in it had; so does one that turns out to be another ChatGPT account, which is added as a new account for you to name, or refused when it is already another account here (for an account set up before this version, ask about it in the Feature Guide).')
  })

  it('still said: each hold sentence in the Feature Guide points to it, and the no-record clause says it is held', () => {
    expect(all()).toContain('which checks it again and records the new sign-in, unless that sign-in is already another account here (see Known issues and workarounds).')
  })
})

// 2.1.3-beta.39: a Terminal only tab on another machine, and the partner beside an SSH tab, are the session helper's own terminals there,
// opened in the config's folder as their launch folder (remote-helper/index.ts plainTerminalPty). The Feature Guide (and so Ask Conductor)
// says that and nothing about a line typed at the first prompt, which only the old route did.
describe('a Terminal only tab on another machine opens in its config\'s folder there', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body

  it('no known issue speaks of where such a tab or a partner opens', () => {
    const k = body('known-issues')
    expect(k).not.toContain("A Terminal only SSH tab on the usual SSH path opens in the config's remote folder")
    expect(k).not.toContain("An SSH session's partner shell opens in your home folder there")
  })

  it('still said: a Terminal only tab and a partner go through the session helper, with no cd line typed', () => {
    expect(body('remote-sessions')).toContain("A Terminal only SSH tab, and the partner terminal beside an SSH tab, go through the session helper on such a machine too: the machine's login shell, in the config's folder there with no cd line typed into it (in your home folder when that folder is not on the machine; a Terminal only tab whose config runs in a container is that container's login shell), ended when you close the tab. A Claude Code tab's After connecting command goes with it: it runs first, in its login shell in your home folder,")
  })
})

// 2.1.3-beta.38, crash recovery phase 3, RECP3 PR 2 (the helper says so): on
// Windows a Claude Code or Codex session the helper holds outlives a crash
// for 30 minutes (PR 1), the tray's states run on that clock (amber while
// sessions are held and the app is closed or not answering, red once the
// first ends within five minutes), and a notice window says so once. The
// Feature Guide (and Ask Conductor), the tips and the user guide say it in
// the helper's own words, and Known issues says what still ends a session
// and what to do. No line says that opening the app ends them.
describe('sessions outlive the app and the helper says so (2.1.3-beta.38)', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body
  const tip = (id: string) => TIPS_LIBRARY.find((t) => t.id === id)!.variants.primary
  const ROOT = path.resolve(__dirname, '../../..')
  const source = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n')
  const ENDS = `On Windows, a Claude Code or Codex session the helper holds outlives a crash, or the app being ended in Task Manager, and the next start takes it back in its tab. These still end one: the app staying closed for 30 minutes (the tray icon and its notice count them down); End all sessions on the tray icon's menu; a normal quit, and closing or restarting its tab; ending its keeper in Task Manager (${APP_NAME} session keeper, the program aicc-helper.exe); and restarting the PC or signing out. On a Mac or Linux such a session does not outlive a crash yet: when you open the app again, the session the helper held is ended and its tab resumes the conversation, as one started the usual way would; until it is gone, the Machines page lists it as No tab, ending. Rarely, the helper cannot end an earlier session in time. The tab then says why in one line and starts nothing, so that two copies of Claude Code or Codex never work on one conversation. Workaround: open the app within the 30 minutes, with Open app on the notice, Open ${APP_NAME} on the tray icon's menu, or the Start menu; a session that was ended comes back with its conversation resumed instead. If a tab says it started nothing, restart it a few minutes later, or end that session on the Machines page first and then restart the tab.`
  const TRAY = `The tray icon (Windows). The session helper shows an ${APP_NAME} icon in the notification area, by the clock (Windows may put it behind the arrow there at first). It stays when the app stops answering or closes, so you can still see what became of the Claude Code and Codex sessions the helper holds; point at it for one line that says so. The first time it starts, one quiet Windows notification from it says Sessions are kept here: If ${APP_NAME} crashes or updates, your sessions keep running for 30 minutes. Quitting ends them. Grey: it has just started. Green: the app is running (${APP_NAME}: 5 sessions running). Amber: sessions are held and the app is not there for them. Either it is still open but has sent nothing to the sessions it had open for over a minute (${APP_NAME} is not responding. 5 sessions still running), or it has closed, crashed or been ended in Task Manager (${APP_NAME} closed. 5 sessions held, 27 minutes left). It turns amber the same way, with no session held as with some, when the app's window or its page stops answering for a few seconds (${APP_NAME} is not responding); otherwise, with no session held, it stays green while the app runs. Red: the app is gone and the first held session ends within 5 minutes. Each held Claude Code or Codex session waits 30 minutes for the app, counted down in whole minutes (under a minute at the last); open the app before then and its tab takes the session back. Click or right-click the icon for its menu: Open ${APP_NAME} starts the app as the Start menu does, and End all sessions ends every held Claude Code and Codex session once you confirm End 5 sessions (Cancel is the default, and Escape cancels). It counts the Claude Code and Codex sessions of your tabs only: a plain terminal, and an Insights report the app runs, are neither counted nor ended there. The icon goes by itself once the app has closed with no session held, and at a normal quit once the quit has ended its sessions.`
  const NOTICE = `The notice (Windows). When the app closes, crashes or is ended while the helper holds Claude Code or Codex sessions, a small window at the lower right of the screen says so once: ${APP_NAME} closed, then how many sessions are still running and how many minutes they wait for the app, with Open app, which starts the app as the icon's menu does, and Close. When the app stops answering (its window or its page, with or without sessions held, or the sessions it had open for over a minute), the tray icon turns amber, and once it has been silent for 20 seconds the same window says ${APP_NAME} is not responding, then Your 5 sessions are safe. Give it a minute before ending it. (with none held, Give it a minute before ending it.), with Close only. If you end a frozen app in Task Manager, end ${APP_NAME} alone, not the ${APP_NAME} session keeper entries: those hold your sessions for its next start. The notice never takes the keyboard from what you are typing in. It is dark, with a dark title bar, while Windows' apps are in dark mode and light otherwise, changes with that setting while it is open, and follows Windows' high contrast colours. It updates in place, goes by itself once the app is back or answers (or, once it has closed, nothing is held), and Close hides it until the app next closes or stops answering. It does not come up after a normal quit, after the PC wakes from sleep, or while an update restarts the app, unless the app is still gone two minutes later.`
  const K1 = 'On Windows such a session outlives a crash, or the app being ended in Task Manager: it waits 30 minutes for the app, and at the next start its tab comes back on the same running session, on the same account, with nothing asked (Known issues and workarounds lists what still ends one).'
  const REOPEN = 'On Windows, a tab whose Claude Code or Codex session the session helper still holds is not reopened at all: it comes back on that same running session.'
  const TRAY_TIP = `An **${APP_NAME}** icon sits in the notification area by the clock, and stays while sessions are held after the app closes. Green means running, amber means the app is not answering or sessions are waiting for it, and red means one ends within 5 minutes. Right-click it to open the app, or to end all sessions, which asks first.`
  const AGENT_TIP = 'On Windows such a session outlives a crash: it waits 30 minutes for the app, and when you open it again the tab comes back on the same running session. On a Mac or Linux it is ended after a crash and its tab resumes the conversation.'
  // Fix round (review finding 1): a tab's agent hold on Windows waits 30
  // minutes whatever closed the app, an update included (manager.ts
  // AGENT_AWAY_SECS); one a version before beta.38 started keeps two.
  const UPDATE_K1 = 'On Windows it does survive an app update, when its Conductor tools go through the helper, you choose Keep running on the update dialog and the new version opens within 30 minutes of the old one closing (two minutes for a session that a version before 2.1.3-beta.38 started): the new version\'s restored tab takes over the same running session, with no resume and nothing typed into it.'
  const UPDATE_ISSUE = 'A Claude Code or Codex session the helper keeps through an app update waits 30 minutes; one that a version before 2.1.3-beta.38 started waits the same two minutes, and if it ends, its tab resumes its conversation in a new session.'
  const UPDATE_TIP = 'With **Claude Code and Codex sessions through the session helper** on as well, a Claude Code or Codex session is kept too, and waits **30 minutes** for the new version: the new version reopens your tabs by itself'
  // Review finding 10: the notice's buttons and a screen reader, with the way round.
  const READER = `On Windows, a screen reader reads the session helper's notice's Open app and Close as named items, not as buttons, and the keyboard cannot reach them, because the notice never takes the keyboard from what you are typing in. Workaround: open the tray icon's menu from the keyboard (Windows key+B, then the arrow keys to the ${APP_NAME} icon, and Enter): Open ${APP_NAME} there does what Open app does, and the notice goes by itself once the app is back.`
  // Review finding 7: the Feature Guide's Machines card says the same.
  const TOUR_CRASH = 'On Windows a Claude Code or Codex session outlives a crash too: it waits 30 minutes for the app, and the next start takes it back in its tab; on macOS and Linux it is ended after a crash, and its tab resumes the conversation.'
  const TOUR_TRAY = 'green while the app runs, amber when it has sent its sessions nothing for over a minute or has closed while Claude Code or Codex sessions are held, with how long until they end, and red once the first of them ends within 5 minutes'
  const TOUR_HELD = 'A Claude Code or Codex session has **End** only. After a crash on Windows it waits 30 minutes for the app, and the next start takes it back in its tab; on macOS and Linux it is ended, reading **No tab, ending** until it is gone, and its tab resumes the conversation.'
  const OLD = ['or when it opens', 'until it opens', 'opening ends', 'opening the app ends them', 'just under two minutes', 'end in 1 min', 'does not survive an app crash yet', 'does not survive a crash yet', 'or at once when you open it again']

  it('reopening after a crash says a held tab comes back on its running session', () => {
    const all = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')
    const para = all.split('\n').find((l) => l.startsWith('Reopening after a crash.'))!
    expect(para).toBeDefined()
    expect(para.endsWith(REOPEN)).toBe(true)
  })

  it('the tips say the same, the tray tip on Windows alone', () => {
    const t = TIPS_LIBRARY.find((x) => x.id === 'tip.helper-tray')!
    expect(t.platforms).toEqual(['win32'])
    expect(tip('tip.helper-tray').body).toBe(TRAY_TIP)
    expect(tip('tip.agent-sessions-helper').body).toContain(AGENT_TIP)
  })

  it('the user guide\'s tray section says the same, with the notice', () => {
    const guide = source('docs/USER_GUIDE.md')
    const at = guide.indexOf('### The tray icon (Windows)')
    expect(at).toBeGreaterThan(0)
    const section = guide.slice(at, guide.indexOf('\n### ', at + 1)).replace(/\s+/g, ' ')
    expect(section).toContain('**Amber**: sessions are held and the app is not there for them')
    expect(section).toContain(`(*${APP_NAME} closed. 5 sessions held, 27 minutes left.*)`)
    expect(section).toContain('**Red**: the app is gone and the first held session ends within 5 minutes.')
    expect(section).toContain('waits 30 minutes for the app')
    expect(section).toContain('**The notice.**')
    expect(section).toContain('**Open app**')
    expect(section).toContain(`*${APP_NAME} is not responding*`)
    for (const old of OLD) expect(section, old).not.toContain(old)
  })

  it('the notice\'s words are the helper\'s own', () => {
    const notice = source('helper/src/notice.rs')
    expect(notice).toContain('pub const OPEN_BUTTON: &str = "Open app";')
    expect(notice).toContain('pub const CLOSE_BUTTON: &str = "Close";')
    expect(notice).toContain('"{PRODUCT} is not responding"')
    expect(notice).toContain('"{PRODUCT} closed"')
  })

  it('the guided tour\'s Machines card says a session outlives a crash on Windows, and the tray\'s states as they are', () => {
    const card = trainingSteps.find((s) => s.id === 'machines')!
    const all = [card.proTip ?? '', ...(card.highlights ?? [])].join('\n')
    expect(card.proTip).toContain(TOUR_CRASH)
    expect(all).toContain(TOUR_TRAY)
    expect(all).toContain(TOUR_HELD)
    expect(all).not.toContain('does not survive a crash yet on any system')
    expect(all).not.toContain('red when it has closed while Claude Code or Codex sessions are held')
    expect(all).not.toContain('After a crash it is ended, reading')
  })

  it('nothing new says that opening the app ends the sessions, uses an em dash or says Codex tab', () => {
    const texts = [body('known-issues'), body('machines'), tip('tip.helper-tray').body, tip('tip.agent-sessions-helper').body, ENDS, TRAY, NOTICE, REOPEN, TRAY_TIP, AGENT_TIP, UPDATE_K1, UPDATE_ISSUE, UPDATE_TIP, READER, TOUR_CRASH, TOUR_TRAY, TOUR_HELD]
    for (const text of texts) {
      for (const old of OLD) expect(text, old).not.toContain(old)
      expect(text).not.toMatch(/\u2014/)
      expect(text).not.toMatch(/Codex tab\b/)
    }
  })

  it('still said elsewhere: Known issues says what still ends a held session and what to do, in one entry', () => {
    expect(ENDS).toMatch(/^[\x20-\x7E]+$/)
  })

  it('still said elsewhere: the stall form\'s words, the first notice and the app\'s own stall are the helper\'s, everywhere they are told', () => {
    const notice = source('helper/src/notice.rs')
    const tray = source('helper/src/tray.rs')
    expect(tray).toContain('pub const FIRST_TITLE: &str = "Sessions are kept here";')
    expect(tray).toContain('format!("If {PRODUCT} crashes or updates, your sessions keep running for 30 minutes. Quitting ends them.")')
  })

  it('still said elsewhere: Known issues says how a screen reader reads the notice, and the way round', () => {
    expect(READER).toMatch(/^[\x20-\x7E]+$/)
  })
})

// 2.1.3-beta.38 (MENU38): the Services overlay's menus say Copy report (it
// said Copy diagnostics and Copy details). The Feature Guide, and so Ask
// Conductor, teaches the word the app shows.
// Mutation to prove this can fail: the guide's sentence as it was ("The overlay's own menu has Copy diagnostics and Open logs").
describe('the Services overlay menus are named as they are drawn (MENU38)', () => {
  it('no section teaches Copy diagnostics or Copy details; the overlay has the Open logs folder button, and its own menu Copy report', () => {
    const all = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')
    expect(all).not.toContain('Copy diagnostics')
    expect(all).not.toContain('Copy details')
    // #850 (2.1.3-beta.43): Open logs left the menu for a button of the overlay.
    expect(all).toContain("The overlay has a button, Open logs folder, which opens that folder, and its own menu has Copy report.")
  })
})

// 2.1.3-beta.38: the Conductor MCP page became Agent tools. The Feature
// Guide's tools card names the page and what it shows; the Start and Stop
// browser buttons went with the old page to the Services MCP server row's
// menu, and nothing points at a button on the page.
describe('2.1.3-beta.38: the Agent tools page', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body

  // 2.1.3-beta.40: the Host screenshots tool and its row are gone with the
  // old SSH path, so the guide names four rows and no Host screenshots. (What's
  // New for beta.38 keeps its own line: it says what that build did.)
  it('the tools card names the page, its rows and its switches, and no Host screenshots row', () => {
    const t = body('tools')
    // 2.1.3-beta.39 (page v2): one tray, the master in its top row, five rows.
    expect(t).toContain('The Agent tools page (the spanner on the rail) is one tray. Its top row has the master switch, which turns all of them on or off, with On or Off beside it.')
    expect(t).toContain('Under it are four rows: Vision, the Agent Canvas, Codex review and Claude review.')
    // The Agent Canvas is always on while Agent tools are on, so its row has no switch.
    expect(t).toContain('except the Agent Canvas, which is always on while Agent tools are on, reads Always on and has no switch.')
    // A chip is the machine's mark and name; the count is in its hover.
    expect(t).toContain("each a chip with the machine's mark and name, This computer for this one; point at one for how many sessions")
    expect(t).toContain('A review switch that cannot be on reads why in one word (Checking, Codex off, Claude off, Not set up, No account or Unavailable), and pointing at it says the whole reason.')
    expect(t).not.toMatch(/host screenshot/i)
    // One home for every switch: none is left in Settings.
    expect(t).not.toContain('Settings, General, Built-in Tools')
    expect(t).not.toContain('each with the count of its sessions there')
    expect(t).not.toContain('Host screenshots has no switch')
    expect(t).not.toContain('Toggle them in Settings')
    const b38 = changelog.find((e) => e.version === '2.1.3-beta.38')!
    expect((b38.warnings ?? []).join('\n')).not.toMatch(/Host screenshots/)
    expect(b38.changes.map((c) => c.description).join('\n')).toContain('The Vision row also has the Host screenshots switch, which keeps an off you saved in Settings or onboarding.')
  })

  it('the Services card names the MCP server row\'s Port, Up and Restarts, and says what the services do is in app.log, with no log on the page', () => {
    const s = body('services')
    expect(s).toContain('The MCP server row keeps Port, Up (after its last start) and Restarts (its relaunches that worked).')
    expect(s).toContain("What the services do (starts, failures with their reason, restarts, a helper's first report and its reports gone or back) is in app.log, not on this page.")
    // #849: the Services page's event log, PTY integrity and Session Watchdog blocks and Show log went.
    expect(s).not.toMatch(/Show log|Event log|PTY integrity|Session Watchdog's list/)
  })

  // Only the page was renamed: where the guide says Conductor MCP it means
  // the server, in every section, its title included.
  it('Conductor MCP is only ever the server, never a page, in any section', () => {
    const asPage = APP_KNOWLEDGE_SECTIONS.flatMap((s) =>
      [...`${s.title}\n${s.body}`.matchAll(/conductor mcp(?! server)/gi)].map((m) => `${s.id}: ${`${s.title}\n${s.body}`.slice(m.index!, m.index! + 60)}`),
    )
    expect(asPage, 'Conductor MCP used as a page name').toEqual([])
  })

  // 2.1.3-beta.39: Vision's switch governs its browser (off stops it), and the
  // guide the app answers from says so, in the services card (the browser's own
  // rules) and the tools card (the switch's). 2.1.3-beta.42 (#787): on lets it
  // run, and it starts at the first vision call and ends 15 minutes after the last.
  it('Vision on lets its browser run and off stops it; Start browser says which switch is off', () => {
    const s = body('services')
    expect(s).toContain('While Vision and Agent tools are on, the app starts the browser when an agent first uses a vision tool. It ends it 15 minutes after the last vision call, once no session that holds a page in it is working, and starts it again if it stops by itself, up to four times in a row.')
    expect(s).toContain('it is refused while a switch is off (Vision is off, Agent tools are off)')
    expect(s).not.toContain('(the app starts it when it starts')
    expect(s).not.toContain('the app starts it when it starts,')
    expect(body('tools')).toContain('Vision on lets its browser run: it starts when a session first uses a vision tool')
    expect(body('tools')).toContain('Vision off stops the browser (so does turning Agent tools off)')
  })

  it('the rail pages list names Agent tools and what it shows', () => {
    const p = body('pages')
    expect(p).toContain('Agent tools has a master switch and one row each for Vision, the Agent Canvas, Codex review and Claude review: the machines whose sessions are using it now, its state and its switch (the Agent Canvas is always on and has none).')
    expect(p).not.toContain('browser connection')
  })

  it('still said elsewhere: Vision\'s browser has Start and Stop again, on the MCP server row\'s menu; no known issue or warning says it has none', () => {
    const b38 = changelog.find((e) => e.version === '2.1.3-beta.38')!
    expect((b38.warnings ?? []).join('\n')).not.toMatch(/Start or Stop/)
  })
})

// CXF38 part 2 (2.1.3-beta.38): a Codex session's credits on its status line
// and on the Accounts page, its header's refresh, Pick a conversation as a
// choice in the Restart warning (the header's caret is gone), and the one
// gap that ships with a workaround: a session on another machine shows no
// credits. Every surface that pointed at the caret says the new place.
describe('the 2.1.3-beta.38 Codex credits, refresh and Pick a conversation text (CXF38 part 2)', () => {
  const flatten = (s: string) => s.replace(/\s+/g, ' ')
  const body = (id: string) => flatten(APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body)
  const issue = (start: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === 'known-issues')!.body.split('\n\n').find((p) => p.startsWith(start))
  const file = (f: string) => flatten(fs.readFileSync(path.resolve(__dirname, '../../..', f), 'utf8'))

  it('the status line and the Codex section say the credits, the refresh and the warning\'s choice; none points at a caret', () => {
    expect(body('statusline')).toContain("Then come the account's credits where a Claude session shows extra usage (credits: 1,250, or credits: Unlimited; a count of Codex credits, never money)")
    expect(body('statusline')).toContain('with neither window, the strip shows the credits alone, or Limits: not reported')
    expect(body('statusline')).toContain("A Codex session's warning also offers Pick a conversation: with it on, Restart opens Codex's own list of recent conversations in the terminal")
    expect(body('codex')).toContain('Its warning offers Pick a conversation: with it on, Restart lists the session\'s recent conversations in the terminal')
    expect(body('codex')).toContain("The Codex CLI part of its header has the same refresh as a Claude session's: it checks the account's Codex sign-in and its chatgpt.com sign-in again.")
    for (const id of ['statusline', 'codex', 'remote-sessions']) expect(body(id), id).not.toMatch(/caret/i)
  })

  it('the tip, the cards, the onboarding pages, the user guide and the README say the warning\'s Pick a conversation', () => {
    const tip = TIPS_LIBRARY.find((x) => x.id === 'tip.codex-restart-pick')!.variants.primary
    expect(tip.body).toContain('its warning offers Pick a conversation: with it on, Restart lists the session\'s recent conversations in the terminal')
    expect(`${tip.body} ${tip.focusHint}`).not.toMatch(/caret/i)
    expect(JSON.stringify(trainingSteps)).not.toMatch(/caret in the session header/)
    for (const f of ['README.md']) expect(file(f), f).not.toMatch(/caret/i)
    expect(file('docs/USER_GUIDE.md')).toContain("Its warning offers **Pick a conversation**: with it on, Restart lists the session's recent conversations in the terminal")
    expect(file('docs/USER_GUIDE.md')).not.toMatch(/conversation caret|caret in its header/)
    expect(file('README.md')).toContain("use **Pick a conversation**, in a Codex session's Restart warning, to go back to an earlier conversation")
  })

  it('the changelog has one line for all three', () => {
    // The 2.1.3-beta.38 entry by its version: a later entry above it does not move this.
    const lines = changelog.find((e) => e.version === '2.1.3-beta.38')!.changes.filter((c) => /credits/.test(c.description) && /refresh/.test(c.description) && /Pick a conversation/.test(c.description))
    expect(lines).toHaveLength(1)
    expect(lines[0].description).toContain('Pick a conversation is now a choice in the Restart warning')
  })
})

// 2.1.3-beta.40 (lane LEG39, PR 6): the old SSH start is deleted, so the Feature Guide holds none of its words: not the hook, the key
// files and the settings tidy its setup wrote on a host, not the tmux the app fetched or pushed, and not the typed cd or the typed
// After connecting command. A tab still under tmux (an older version left it) keeps its own entries, which the tests above pin.
describe('2.1.3-beta.40: the Feature Guide holds no word of the old SSH start', () => {
  const all = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body

  it("names none of the old setup's hook, key files, logs or settings tidy, and no SSH host merging project hooks", () => {
    for (const gone of ['ccc-attn-', 'conductor-ssh-attention', 'conductor-shim.log', 'claude-json-left', 'user-settings-left', 'attn-fail', 'project-hooks-skipped', "What an SSH session's setup does"]) {
      for (const sec of APP_KNOWLEDGE_SECTIONS) expect(sec.body, `${sec.id}: ${gone}`).not.toContain(gone)
    }
    expect(all).not.toContain("an SSH session to a Linux or macOS host also gets the remote project's own Claude Code hooks added to its settings file")
    expect(body('settings-scope')).not.toMatch(/SSH host|SSH session/)
  })

  it("has no entry on tmux's scrollback view, a host with no tmux copy, a tmux the app fetches or pushes, or the mouse wheel in SSH Persistent", () => {
    expect(all).not.toContain("tmux's scrollback view")
    expect(all).not.toContain('without tmux persistence')
    expect(all).not.toContain('fetch or push a tmux')
    expect(all).not.toContain('fetch a verified copy')
    expect(all).not.toContain('Mouse wheel scrolling inside an SSH Persistent session')
  })

  it('no entry says a partner or a Terminal only tab types a folder line, or asks Run post-connect command? first', () => {
    const k = body('known-issues')
    expect(k).not.toContain('on an SSH host where git is not installed')
    expect(k).not.toContain("An SSH session's partner shell opens in your home folder there, not in the config's remote folder")
    expect(k).not.toContain('A Terminal only SSH config with an After connecting command is asked first')
    expect(body('sessions')).not.toContain('types cd and that folder')
    expect(body('sessions')).not.toContain('Run post-connect command?')
  })
})

// 2.1.3-beta.40, the release sweep: four limits that ship with a workaround, and what Keep for does after a gap (ADR-063),
// said the same in the three places that say it.
describe('2.1.3-beta.40 (the release sweep): known issues with a workaround, and Keep for after a gap', () => {
  const issues = () => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body.split('\n\n')

  // 2.1.3-beta.42 (REACH41 PRs 3 and 4): Reconnect never starts a program, so the known issue that it did (beta.40) is gone, and what replaced it is
  // said in the sessions paragraph: a session that is over reads Ended, Restart starts it on its conversation, and the tab says Conversation resumed.
  it('no known issue says that Reconnect starts a program anew, and the sessions paragraph says Ended, Restart and Conversation resumed', () => {
    expect(issues().filter((p) => /^Reconnect on a tab on another machine/.test(p))).toEqual([])
    const sessions = APP_KNOWLEDGE_SECTIONS.find((s) => s.body.includes('Reconnect on a tab attaches it again to the session its machine keeps'))!.body
    for (const must of ['it never starts a program', 'Conversation resumed', 'A press on a card in Left running, and Re-attach, only attach too', 'an update the machine answered and failed keeps Retry']) expect(sessions, must).toContain(must)
  })

  it('Keep for counts from when the app was last open, and a gap of more than 60 days waits again', () => {
    const flat = (s: string) => s.replace(/\s+/g, ' ')
    const line = changelog.find((e) => e.version === '2.1.3-beta.40')!.changes.find((c) => c.description.startsWith('Keep for removes'))!.description
    const guide = flat(fs.readFileSync(path.resolve(__dirname, '../../../docs/USER_GUIDE.md'), 'utf8'))
    for (const text of [line, flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'privacy')!.body), guide]) {
      expect(text).toMatch(/[Ww]hen the app was last open more than a week ago, or the computer's clock has gone back/)
      expect(text).toContain('a gap of more than 60 days between two starts waits again')
      expect(text).not.toContain('when the last start was more than a week ago')
    }
  })

  it('still said: a press on a Left running card that reads Checking does nothing', () => {
    const all = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')
    expect(all).toContain('A click on a card that reads Checking does nothing')
  })
})

// 2.1.3-beta.40, lane WINPS40: this merge's CI read the cold-cache cost of a first Windows PowerShell 5.1 start on windows-11-arm
// (a runner with 103 Az modules and 54 in Program Files): 26.6 s, and 0.3 s on windows-2025, whose image ships a cache. A machine
// like the first pays it at each step start until PowerShell has been open there for about 10 s, so the Feature Guide names it with its workaround.
describe('2.1.3-beta.40 (lane WINPS40): the known issue of a Windows machine with a very large set of PowerShell modules', () => {
  const issues = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body
  const entry = issues.split('\n\n').filter((para) => para.includes('a very large set of modules'))

  it('is told in What\'s New as a warning of 2.1.3-beta.40, in the words of the entry\'s workaround', () => {
    const w = changelog.find((e) => e.version === '2.1.3-beta.40')!.warnings ?? []
    const mine = w.filter((line) => line.includes('a very large set of modules'))
    expect(mine).toHaveLength(1)
    expect(mine[0]).toContain('open Windows PowerShell on that machine once, run any command in it and leave it open for about 10 seconds')
    // The same condition as the entry's, and only a step run in Windows PowerShell: a shell of cmd.exe, PowerShell 7 or Git Bash is not concerned.
    expect(mine[0]).toContain('has not yet stayed open there for about 10 seconds since its modules last changed')
    expect(mine[0]).toContain('a step the app runs there in Windows PowerShell')
    expect(mine[0]).toContain('Once it has stayed open that long, steps there start in about a second')
    expect(mine[0]).not.toContain('lately')
  })
})

// 2.1.3-beta.42 (PARI42 PR 4): a tab on a machine carries on by its conversation's id or the user's pick, never by being the newest in its
// folder; the guides say so, and no sentence says the old thing.
describe('a tab on a machine and its conversation (2.1.3-beta.42, PARI42 PR 4)', () => {
  const all = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')
  const guide = flattenGuide(fs.readFileSync(path.resolve(__dirname, '../../..', 'docs/USER_GUIDE.md'), 'utf8'))
  function flattenGuide(t: string): string { return t.replace(/\r\n/g, '\n').replace(/\s*\n\s*/g, ' ') }

  it('no sentence says a tab with no message sent carries on with the newest conversation in its folder', () => {
    expect(all).not.toMatch(/carries on with the newest conversation in its folder/)
    expect(guide).not.toMatch(/carries on with the newest conversation in its folder/)
    expect(all).not.toMatch(/reconnecting resumes via --continue/)
  })

  it('says Pick one and Restart and pick a conversation work on a machine for both assistants, kept there or not', () => {
    expect(all).toContain('A session on another machine offers the same choice for Claude Code and Codex alike, kept there or not: Restart then ends the assistant there first and opens its own list there')
    expect(all).toContain('Conversation not found is said by a Claude Code tab on this computer, or a tab running Claude Code or Codex on a machine,')
    // Review of PARI42 PR 4: a plain Restart on a machine carries no pick and says the word, so the status line's list is a local tab's.
    expect(all).toContain('A tab on this computer that you restart from its status line opens that list instead.')
    expect(all).not.toContain('A tab you restart from its status line opens that list instead.')
  })

  it('says the dialogs name the SSH session a machine does not keep as one that picks up its conversation', () => {
    expect(all).toContain('one its machine does not keep, and any other SSH session, restarts')
  })

  it('What\'s New of 2.1.3-beta.42 says the three changes, once each, in plain words', () => {
    const lines = changelog.find((e) => e.version === '2.1.3-beta.42')!.changes.map((c) => c.description)
    const mine = (re: RegExp) => lines.filter((l) => re.test(l))
    expect(mine(/no longer carries on with the newest conversation in its folder/)).toHaveLength(1)
    // Review of PARI42 PR 4: only a Claude Code tab on this computer says Conversation not found; the line compares with that tab, not a Codex one.
    expect(mine(/no longer carries on with the newest conversation in its folder/)[0]).toContain('as a Claude Code tab on this computer does')
    expect(mine(/no longer carries on with the newest conversation in its folder/)[0]).not.toContain('as a tab on this computer does')
    expect(mine(/Restart on a tab on another machine whose terminal is not running/)).toHaveLength(1)
    expect(mine(/The update and quit dialogs now say that an SSH Persistent session its machine does not keep restarts and picks up its conversation/)).toHaveLength(1)
    for (const l of [...mine(/newest conversation in its folder/), ...mine(/whose terminal is not running/), ...mine(/The update and quit dialogs now say that an SSH Persistent/)]) {
      expect(l).not.toMatch(/\u2014|\u2013/)
      expect(l.length).toBeGreaterThan(80)
    }
  })
})

// 2.1.3-beta.42 (#845): the warning Codex 0.179.0 shows for the two keys the app passes with -c (the Effort and,
// for a permissions choice other than Default, who answers Codex's questions), and what Sentinel says.
describe('the startup warning of Codex 0.179.0 about the effort and the permissions choice (#845)', () => {
  it('the Sentinel entry says a handled change raises no warning, and a deprecation that still works is listed as info', () => {
    const sentinel = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'sentinel')!.body
    // The finding's note is quoted word for word: it says what was read.
    expect(sentinel).toContain('A deprecation of something the app passes or reads that still works is listed as info, and its details read: "The release notes call this a deprecation that still works. An update of the app moves off it once there is another way."')
    expect(sentinel).not.toContain('there is nothing to do')
    expect(sentinel).toContain('raises no warning, and a warning already listed closes at the next start')
    expect(sentinel).not.toContain('raises no finding, and one already listed closes')
  })
})

// 2.1.3-beta.43 (FLT43 PR 7): the known issues follow the lane's mends.
describe('2.1.3-beta.43: known issues after the fault fixes', () => {
  const k = () => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body

  it('no longer tells anyone to move a folder whose path holds accents: it is found', () => {
    expect(k()).not.toContain('the app does not find its data or resources folder')
    expect(k()).not.toContain('see the entry above about such folder paths')
    const guide = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'docs', 'USER_GUIDE.md'), 'utf8')
    expect(guide).not.toContain('look missing after a start (Windows)')
  })

  // 2.1.3-beta.43: a question not sent is kept on either assistant, and told in the Ask tab while the card cannot be seen.
  it('says for both assistants that a question to an open Ask tab that was not sent is kept', () => {
    const body = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'ask-conductor')!.body
    expect(body).toContain('could not be sent, on Claude Code as on Codex, stays on the Ask Conductor card with Send again and Copy')
    expect(body).toContain("the Ask tab's own notice says it instead")
  })
})

// 2.1.3-beta.45: off Windows the app finds Claude Code in its installer's folder
// itself and runs it from there (claude-cli-probe.ts), so no text may still send
// a Mac or Linux user to their shell file for that; and a saved folder a start
// does not use is said at that start (first-setup-folder.ts startFolderLine).
describe('the setup of beta.45: what a Mac or Linux needs, and a saved folder that is not used', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body
  const doc = (...file: string[]) => fs.readFileSync(path.resolve(__dirname, '..', '..', '..', ...file), 'utf8').replace(/\s+/g, ' ')

  it('troubleshooting asks for no line in a shell file where the app finds the program itself', () => {
    const t = body('troubleshooting')
    expect(t).not.toContain('or a command to run once that adds it to your shell file on a Mac or Linux')
    expect(body('first-run')).toContain('Where the installer\'s folder is not on your PATH, on Windows the row offers Add to PATH; on a Mac or Linux the app looks in that folder itself.')
  })

  it('the user guide\'s first step says the setup installs and signs in the assistants, not that claude is on your PATH', () => {
    const guide = doc('docs', 'USER_GUIDE.md')
    expect(guide).toContain('**Your assistants** (Claude Code and Codex, each installed and signed in on its row; one must be ready to go on)')
    expect(guide).not.toContain('checks that the `claude` CLI is on your PATH')
    expect(guide).not.toContain('ensure `claude` is on your PATH')
  })

  it('the decision record says no line has to be added on macOS and Linux', () => {
    const adr = doc('architecture', 'decisions', '2026-10-10-adr-024-vendor-installers-may-run-after-confirmation.md')
    expect(adr).toContain('**On macOS and Linux no line has to be added for an installed tool to be found.**')
  })

  it('the Feature Guide says that a start names the folder it uses in place of a saved one', () => {
    expect(body('providers')).toContain('when nothing of the app\'s is there it is not used, and the default folder is. The app then says so at start, and names the folder it uses instead.')
  })
})

// 2.1.3-beta.45 (GUIDE45): what goes with a question answered in place, and what the assistant's own program adds to it.
describe('2.1.3-beta.45: what goes with a question answered in place', () => {
  it('says what the app gives the assistant, and what the assistant\'s own program adds', () => {
    const body = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'ask-conductor')!.body
    expect(body).toContain("The app gives the assistant only your question, the guide text picked for it, the app's version, your system and which assistants are on")
    expect(body).toContain("The assistant's own program may add a short note of its own, such as the empty folder it runs in, and Codex also sends the AGENTS.md in its account's folder, if there is one.")
    expect(body).not.toContain('With the question go only')
  })

  // Below the release the app can leave it out from, the list of skills goes along too.
  it('says which list an older Codex also sends', () => {
    const body = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'ask-conductor')!.body
    expect(body).toContain(`Before Codex ${CODEX_ANALYSIS_QUIET_FROM} the request also carries the list of the account folder's skills with where they are kept.`)
  })

  // The box answers one question from the guide: covering the assistant too is the session's.
  it('says on the tour card, in both lists, that covering the assistant is what a session does', () => {
    const card = trainingSteps.find((x) => x.id === 'ask-conductor')!
    for (const lines of [card.highlights, card.withoutClaude!.highlights!]) {
      expect(lines.filter((l) => l.startsWith('As a session it covers **both** the Conductor and the assistant it runs on'))).toHaveLength(1)
      expect(lines.filter((l) => l.startsWith('Covers '))).toEqual([])
    }
  })
})

describe('app knowledge after the PR 4 VM checkpoint (F1)', () => {
  const k = () => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === 'known-issues')!.body

  it('says Codex on Auto cannot ask before most app tools, and names Standard or Unrestricted', () => {
    expect(k()).toContain('On the Auto preset, Codex refuses most app tools (canvas render, Vision, in-app browser, Claude review), since it cannot ask before them; only canvas snapshot, review and inbox run. Use Standard or Unrestricted')
  })

  it('the tools the line says still run are the ones Auto lets run, and the ones it names are refused', () => {
    const offered = ['claude_review', 'open_in_app_browser', ...AGENT_TOOL_ROWS.canvas, ...AGENT_TOOL_ROWS.vision]
    const refused = offered.filter((n) => !CODEX_PREALLOWED_TOOLS.includes(n))
    expect(refused.length).toBeGreaterThan(20)
    for (const tool of ['canvas_render', 'open_in_app_browser', 'claude_review']) expect(refused).toContain(tool)
    for (const tool of CODEX_PREALLOWED_TOOLS) expect(['canvas_snapshot', 'canvas_review', 'canvas_inbox']).toContain(tool)
  })
})

describe('2.1.3-beta.44: the texts on signing in on a machine name the setup token', () => {
  it('still said: says what account isolation does on another machine, the token included', () => {
    const all = () => APP_KNOWLEDGE_SECTIONS.map((x) => x.body).join('\n')
    expect(all()).toContain('signed in on that machine from the Accounts page (see The Machines page, Accounts on a machine); a config with no account starts on the one account ticked or signed in there where that account is what would sign it in, asks which when there are two or more, and otherwise uses the machine\'s own sign-in.')
  })

  it('still said: the user guide says a Claude Code account can use its setup token there, a preview', () => {
    const guide = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'docs', 'USER_GUIDE.md'), 'utf8').replace(/\s+/g, ' ')
    expect(guide).toContain('A Claude Code account can also use its setup token there, a preview (see Setup token below).')
    expect(guide).toContain('without signing in on each one. It is a preview.')
  })
})

describe('the sessions paragraphs on quitting and on Restart open with the words a person asks with', () => {
  const s = () => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === 'sessions')!.body

  it('quitting: the opening asks what happens when you quit the app', () => {
    expect(s()).toContain('Quitting the app. What happens when you quit the app: it closes down each Claude Code or Codex session it started on this computer')
  })

  it('a card\'s Restart: the opening names the Restart session warning', () => {
    expect(s()).toContain('A session card\'s right-click menu has Restart too: the same Restart session warning as the status line\'s Restart')
  })
})

describe('the time a code review is given, and the account an Ask Conductor answer counts on', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body

  it('a review: the default time and the range the code takes', () => {
    expect(body('code-review')).toContain(`A review is stopped after ${REVIEW_TIMEOUT_MS / 60_000} minutes, unless the assistant asking for it sets another limit, from ${TIMEOUT_SECONDS_MIN} to ${TIMEOUT_SECONDS_MAX} seconds.`)
  })

  it('an answer: the reviewer account of the assistant, and its allowance', () => {
    expect(body('ask-conductor')).toContain('by the assistant Ask Conductor runs on. That counts on its reviewer account\'s allowance.')
  })
})

// 2.1.3-beta.45, where the one short setup meets the knowledge: the first start is told once, in first-run, as the
// setup's pages draw it (src/renderer/setup), and nothing tells of the screens that went with the old setup.
describe('the first start is told once, as the one short setup does it', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body
  const all = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')

  it('first-run names each page and what its buttons do, as they stand on screen', () => {
    const t = body('first-run')
    for (const heading of ['Your assistants', 'Your sessions', 'What the app adds', 'What the app keeps', 'There is a lot more', 'Permissions on this Mac', 'Name this computer', 'Your first session']) {
      expect(t, heading).toContain(heading)
    }
    expect(t).toContain("Install runs the maker's own installer and shows its lines, with Stop; one that fails says why on the row, with Try again.")
    expect(t).toContain("Where the installer's folder is not on your PATH, on Windows the row offers Add to PATH")
    expect(t).toContain('reads Too old for this app, with Update')
    expect(t).toContain('Change picks another data folder: a full path')
    expect(t).toContain('A folder that cannot be used, or that holds something else, is refused on that page')
    expect(t).toContain('After setup the data folder cannot be changed.')
    expect(t).toContain('GitHub and other machines are only told here, marked Later.')
    expect(t).toContain('minimize, maximize and close at the top right on Windows and Linux')
  })

  it("nothing tells of the old setup's screens, and the facts other topics still hold are said for the new one", () => {
    expect(all).not.toMatch(/Use Codex only|Which assistants will you use\?|first setup screen|Setup's first step|Choosing Codex during setup/)
    expect(all).not.toMatch(/A setup page, Title bar statuses|one of them is Title bar statuses|Title bar statuses page|first-run Review page|first-run setup terminal/)
    expect(all).not.toMatch(/setup stays on that step|setup says so|Claude CLI Setup|The folders page|Stop it and continue|right after first setup|If the app stops during setup|First setup checks/)
    // An update no longer opens pages of its own for what is new: the release notes, and the Machines page where one is due.
    expect(all).not.toMatch(/pages that are new (after|since) your version/)
    expect(body('providers')).toContain("The app data folder holds the app's settings, configs and transcript index.")
    expect(body('known-issues')).toContain('The setup page What the app keeps can say a folder could not be saved')
    expect(all).toContain("as do, beside the app's name in their top bar, the setup's pages, the release notes page and the one-time pages shown after an upgrade, which cover the title bar too.")
  })
})
