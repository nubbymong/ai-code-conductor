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
import { PASTE_MAY_BE_SENT_NOTE } from '../../../src/shared/clipboard-paste'
import { PROGRAM_COPY_GESTURE_MS, PROGRAM_COPY_MAX_BYTES } from '../../../src/shared/program-clipboard'
import { HELPER_CODEX_NO_PLACEHOLDER_NOTE, HELPER_NO_PLACEHOLDER_NOTE } from '../../../src/main/paste/helper-route'
import { PARTNER_NOT_TYPED } from '../../../src/renderer/lib/tab-toast-words'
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

  it('Codex\'s hooks review is explained: what to choose, what declining costs, how to trust later', () => {
    const k = body('known-issues')
    expect(k).toMatch(/Hooks need review/)
    expect(k).toMatch(/Trust all and continue/)
    expect(k).toMatch(/Continue without trusting/)
    expect(k).toMatch(/attention dot does not light up/)
    expect(k).toMatch(/To trust them later/)
    // Round 2 (R9): it says the hooks send the app each event's details, as Claude Code's do.
    expect(k).toMatch(/sends the app, on this computer only, the details Codex gives each of these events, as Claude Code.s hooks do/)
    // Round 3 (F8): a tool that has run sends its result too, and the hooks also feed the notification rules.
    expect(k).toMatch(/or has run \(the same, and what it returned\)/)
    expect(k).toMatch(/for the attention dot, for its notification rules and to follow which conversation/)
    expect(k).not.toMatch(/only tells the app/)
    // 2.1.3-beta.25: the first session can show a second Codex screen, an offer of a newer model.
    // 2.1.3-beta.26: either answer reaches the prompt there now, so the copy
    // says what each does instead of steering to one.
    expect(k).toContain("Codex may also offer a newer model in an account's first session: Try new model moves the session to it, and Use existing model keeps the model the session was set up with.")
    expect(k).not.toContain('choose Use existing model')
    expect(k).not.toContain('either choice works')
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
    expect(s).toMatch(/the dialog says why under the field, and Save waits until it is fixed/)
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
    expect(body('pages')).toMatch(/Transcripts \(called Logs before 2\.1\.3\) is a list of your Claude and Codex conversations, with one open beside it and full-text search\. Its switch, Indexing \(called Logging before 2\.1\.3\), is in Settings, General, Transcripts\./)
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
  it('says the first start builds the conversations once, in the background, and the known limits of it', () => {
    const issues = body('known-issues')
    expect(issues).toMatch(/Transcripts, right after the update \(from 2.1.3-beta.40\): the first start builds the list of conversations once, in the background/)
    expect(issues).toMatch(/Nothing is lost and nothing is asked/)
    expect(issues).toMatch(/listed as a conversation of its own, not joined to the older one/)
    expect(issues).not.toMatch(/the timeline beside an older conversation can be empty/)
  })
  it('says a conversation on another machine is not in Transcripts yet, as a known limit and not only in the pages entry', () => {
    expect(body('known-issues')).toMatch(/A conversation on another machine is not in Transcripts yet\./)
    expect(body('pages')).toMatch(/another machine/)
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
  it('says a Codex session\'s name is kept with a conversation the app knows for certain, and the rename workaround', () => {
    expect(body('codex')).toMatch(/is kept next to that conversation, so the list still shows it after the tab is closed/)
    expect(body('known-issues')).toMatch(/A Codex conversation's name can drop out of Pick a conversation after its tab is closed/)
    expect(body('known-issues')).toMatch(/Rename the session again once it has settled on its conversation/)
  })
  it('no longer says Codex conversations are not indexed', () => {
    for (const s of APP_KNOWLEDGE_SECTIONS) {
      expect(s.body, s.id).not.toMatch(/does not index Codex|Codex conversations are not indexed/)
    }
  })
})

// P3.14 (row 17): a Codex account on paid credits shows its balance on its
// Usage card, in Codex credits (a count, not money). The known issue that said
// the row was missing is gone.
describe('app knowledge after P3.14', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
  it('no longer says a Codex account on paid credits has no credits row', () => {
    for (const s of APP_KNOWLEDGE_SECTIONS) {
      expect(s.body, s.id).not.toMatch(/no credits row yet/i)
      expect(s.body, s.id).not.toMatch(/Codex accounts on paid credits show their allowance/)
    }
    // Claude's own credits-row known issue is a different thing and stays.
    expect(body('known-issues')).toMatch(/The credits row can be missing for an account on extra usage while one of its sessions is open/)
  })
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
    expect(body('accounts')).toMatch(/A conversation you move to another Codex account with Switch Account brings the earlier account's history with it, so the new account's card counts only what that account reports after the move/)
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
    expect(t.body).toMatch(/Press \*\*Alt\+V\*\* in a Claude Code or Codex session, with the focus in the session or anywhere else in the app \(\*\*Option\+V\*\* on a Mac\)\. The app never types the image's path: it presses the assistant's own paste key, and the assistant reads the clipboard itself, so the image shows as \[Image #1\] in its prompt/)
    expect(t.body).toMatch(/Click into the session first and only \[Image #1\] appears, so you can go on writing\. With focus elsewhere in the app, the app also sends a short sentence and presses Enter/)
    // 2.1.3-beta.25 plan phase 5: a Codex session there too
    // (release review: a preview in the app on Windows only).
    // 2.1.3-beta.30 (plan section 7, L9): in the app on every system, and to a Windows machine too.
    expect(t.body).toMatch(/A Claude Code tab or a Codex session through the session helper on a Linux machine or a Windows machine you added \(a preview\) works the same way: the image goes to the machine first/)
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
  // 2.1.3-beta.35 (CXSB): the app chooses Codex's Windows sandbox for each
  // launch; the known issue says how, what the non-admin sandbox does, the
  // tab's toast for a setup, and never an elevated app.
  it('the known issue says the app chooses the Windows sandbox, in its order, and what each does', () => {
    const k = body('known-issues')
    expect(k).toMatch(/On Windows, the app chooses Codex's sandbox for each Codex session it starts on this computer, so Codex no longer asks how to set one up and no session waits on that question\./)
    expect(k).toMatch(/It gives the MXC sandbox where the installed Codex is 0\.162\.0 or later and the app's own check of it on this computer passed/)
    // Fix round (review MINOR): the check's answer is kept by Codex and the
    // Windows version, not asked once for each Codex version.
    expect(k).toMatch(/its answer is kept for that Codex and this version of Windows: a check that passed is not run again until Codex or Windows is updated, and one that did not pass runs again at the app's next start/)
    expect(k).not.toMatch(/once for each Codex version/)
    expect(k).toMatch(/Otherwise it gives the administrator sandbox where one is already set up for that Codex account/)
    expect(k).toMatch(/sandbox = "unelevated" under \[windows\] in its config\.toml/)
    expect(k).toMatch(/Otherwise it gives the non-admin sandbox, which needs no setup: the app never starts a new administrator setup\./)
    expect(k).toMatch(/An administrator sandbox already set up for a Codex account is left in place, and the app does not remove it/)
    expect(k).toMatch(/on Standard Codex asks before every edit/)
    expect(k).toMatch(/on Auto every edit fails/)
    expect(k).toMatch(/the tab's toast says Sandbox setup with how many minutes it has run, and its Stop ends the session/)
    // Fix round (review MAJOR): a command MXC could not run.
    expect(k).toMatch(/If Codex could not run a command in the MXC sandbox, the toast says Sandbox unavailable with Restart/)
    // Review round 4 (NIT 4): a take-over of an MXC run reads no refusal, so
    // the words say which session shows no toast, and what to do.
    expect(k).toMatch(/A Codex session that kept running through the session helper while the app restarted or updated, and re-attached, does not show Sandbox unavailable: restart that session, and its next start reads it\./)
    expect(k).toMatch(/Nothing is typed into those screens\./)
    // Fix round (review MINOR): /setup-default-sandbox is the user's own
    // choice, can be long, and opens most of the user folder to reads.
    expect(k).toMatch(/\/setup-default-sandbox command \(set up elevated agent sandbox\)\. Running it is your own choice, and the app never runs it/)
    expect(k).toMatch(/it can take a long time on a large user folder/)
    expect(k).toMatch(/it gives Codex's sandbox accounts read access to most of your user folder/)
    expect(k).toMatch(/Do not run the app as administrator/)
    expect(k).toMatch(/run on the non-admin sandbox, here and on a Windows machine through the session helper/)
    // The old advice is gone: the app answers the question Codex no longer asks.
    expect(k).not.toMatch(/Choose 1\. Set up default sandbox/)
    expect(k).not.toMatch(/the app does not change Codex's sandbox settings/)
  })

  // Fix round (review MAJOR): a Windows machine through the session helper
  // is given the non-admin sandbox whatever it has set up (the app reads no
  // sandbox there yet), with the workaround.
  it('the known issue for a Codex session on another Windows machine, with its workaround', () => {
    const k = body('known-issues')
    expect(k).toMatch(/A Codex session on another Windows machine through the session helper \(preview\) runs on the non-admin sandbox, even where that machine has the MXC sandbox or an administrator sandbox set up for its Codex: the app does not read that machine's sandbox yet/)
    expect(k).toMatch(/Workaround: to use the sandbox already set up on that machine, run Codex in a terminal on the machine itself\./)
  })

  // Fix round (review MAJOR): codex sandbox uninstall (cli/src/
  // sandbox_uninstall.rs, from rust-v0.162.0) keeps the account folder (no
  // home is passed to its clean-up, windows-sandbox-rs uninstall_windows.rs),
  // so the marker the app reads stays and the app keeps giving the
  // administrator sandbox: the known issue says so, and the saved choice
  // the app honours is the step that ends it.
  it('the known issue for removing an administrator sandbox: the uninstall, then the saved choice', () => {
    const k = body('known-issues')
    expect(k).toMatch(/codex sandbox uninstall \(Codex 0\.162\.0 or later, run in a terminal opened as administrator with every Codex session closed\) removes the sandbox's Windows accounts and network rules but leaves the Codex account folder as it is, and the app reads the sandbox from that folder, so it keeps giving that account the administrator sandbox\./)
    // Review round 2 (MAJOR): Codex's own setup writes windows.sandbox =
    // "elevated" there (rust-v0.153.4 tui/src/config_update.rs
    // build_windows_sandbox_mode_edits), so the step CHANGES that line; a
    // second key is a TOML duplicate that stops Codex from loading the file.
    expect(k).toMatch(/Workaround: after the uninstall, open that account's config\.toml .+ and change the line sandbox = "elevated" under \[windows\], which Codex's own setup wrote there, to sandbox = "unelevated"\./)
    expect(k).toMatch(/Change that line rather than adding another: a second sandbox line, or a second \[windows\] table, stops Codex from starting with that account\. Add sandbox = "unelevated" under \[windows\] only if there is no such line\./)
    expect(k).not.toMatch(/after the uninstall, add sandbox = "unelevated"/)
    expect(k).toMatch(/the account's next session may ask Windows for administrator permission at its first command, because Codex tries to set its sandbox up again: answer No/)
    expect(k).not.toMatch(/so the app can still read the sandbox there as set up/)
  })

  // #854 (ADR-069): a program's copy from another machine is taken, by one rule
  // the guide states whole, and what is still not taken is a known issue.
  it('a copy made on another machine: the guide states the rule, and the old known issue is gone', () => {
    const all = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')
    expect(all).not.toContain("does not reach this computer's clipboard yet")
    expect(all).toContain('A program in a terminal can also copy for you, by sending the text to the terminal (OSC 52).')
    expect(all).toContain('only from the tab in front of its focused window, and only within two seconds of your own click or right press there that the program is given, or of Ctrl+C or, in a Codex session, Ctrl+O: text only, at most 100,000 bytes')
    expect(all).toContain('A program is given your clicks only while it uses the mouse, and never a press with Shift (Option on a Mac), which selects in the app. A right-click counts, also where it opens the app\'s menu, unless Shift is held or text is selected in the app.')
    expect(all).toContain('It never lets a program read your clipboard.')
    expect(all).toContain('a tab on another machine then says Copy not taken, once')
    // What telling Codex it is reached over the network also changes, where a
    // user can meet it.
    expect(all).toContain('a sign-in Codex asks for from inside that tab (a company gateway\'s, say) shows a code to approve in a browser anywhere, where the gateway offers it, rather than opening a browser on that machine')
    expect(PROGRAM_COPY_GESTURE_MS).toBe(2_000)
    expect(PROGRAM_COPY_MAX_BYTES).toBe(100_000)
  })
  it('the known issues for the copies still not taken on another machine, with Shift and drag as the way', () => {
    const issues = body('known-issues').split('\n\n')
    const typed = issues.find((x) => x.startsWith('A copy made without a click or a copy key, in a session on another machine, may not be taken'))
    expect(typed).toContain('a typed command such as /copy, Enter on a selection, or a key in Codex\'s status card or copy picker')
    expect(typed).toContain('The tab says Copy not taken, once.')
    expect(typed).toMatch(/Workaround: select with Shift and drag \(Option and drag on a Mac\), then right-click: the app copies the selection itself\./)
    const shell = issues.find((x) => x.startsWith('A program in a Terminal only tab on a Linux or Mac machine may not know that it is reached over the network'))
    expect(shell).toMatch(/Workaround: select with Shift and drag \(Option and drag on a Mac\), then right-click; or run export SSH_TTY=\$\(tty\) in the tab before you start the program\./)
  })

  it('the known issue for a background process in the MXC sandbox, with its workaround', () => {
    const k = body('known-issues')
    expect(k).toMatch(/In the MXC sandbox, a process a Codex command starts in the background ends with that command/)
    expect(k).toMatch(/Workaround: start a long-running server outside Codex, in a terminal of your own/)
  })
  it('round 3: the known issue for a tab that stays open after Codex quits, with its workaround (the VM at 98455d52)', () => {
    const k = body('known-issues')
    expect(k).toMatch(/On Windows, a Codex session's tab can stay open after Codex has quit/)
    expect(k).toMatch(/a command Codex started in the background is still running/)
    expect(k).toMatch(/Close the tab: that ends the command too/)
  })
  it('round 2 (J6): the command named is the one both supported CLIs list in their slash popup', () => {
    for (const v of ['0.153.4', '0.155.1']) {
      const popup = fs.readFileSync(path.resolve(__dirname, '..', '..', 'fixtures', 'codex', 'cli', v, 'tui-slash-popup.txt'), 'utf8')
      expect(popup, v).toMatch(/^ +\/setup-default-sandbox +set up elevated agent sandbox\s*$/m)
    }
  })
  it('a tip for Codex users says the same in short', () => {
    const t = TIPS_LIBRARY.find((x) => x.variants.primary.title === 'Codex Sandbox on Windows')!
    // Shown to the users the other Codex tips are shown to.
    expect(t.requires).toEqual(TIPS_LIBRARY.find((x) => x.variants.primary.title === 'Restart a Codex Session')!.requires)
    expect(t.requires?.length).toBe(1)
    // Round 1 (a nit): offered on Windows only.
    expect(t.platforms).toEqual(['win32'])
    const p = t.variants.primary
    expect(p.shortText.length).toBeLessThan(60)
    expect(p.body).toMatch(/On Windows the app picks Codex's sandbox for each session: \*\*MXC\*\* where Codex 0\.162\.0 or later passed the app's check on this computer, else the \*\*administrator sandbox\*\* already set up for that Codex account, else the \*\*non-admin sandbox\*\*, which needs no setup/)
    expect(p.body).toMatch(/on \*\*Standard\*\* Codex asks before every edit, and on \*\*Auto\*\* edits fail/)
    expect(p.body).toMatch(/the tab's toast says \*\*Sandbox setup\*\* with \*\*Stop\*\*/)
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
  const codexTipGate = titled('Restart a Codex Session').requires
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
    expect(a).toMatch(/Group and links, which opens its editor/)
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
    expect(c).toMatch(/moves there only once the new sign-in is verified/)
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
    const recovery = titled('Check Sign-in and Sign In Again').variants.primary.body
    expect(recovery).toMatch(/signs in inside a new folder and moves there only once that sign-in works/)
    expect(recovery).not.toMatch(/signs a signed-out or expired account back in/)
  })

  it('Codex sessions (P3.5 to P3.8, P3.13): models, Plan mode, Compact, the model pill, the status line and Multi Spawn', () => {
    const c = body('codex')
    // CXF38: the list's source as it is (the one bundled in the installed
    // Codex, not the list OpenAI gives the account), a model on no list, and
    // what the model pill and the session card show.
    expect(c).toMatch(/The model list is the one bundled in your installed Codex, read from it when the app finds it/)
    // CXF38 (ADR-052): the account's own list is read now, laid over the
    // bundled one, and the limit is said (an account always in use).
    expect(c).not.toMatch(/is not read\)/)
    expect(c).toMatch(/with the models a signed-in Codex account's own list offers laid over it \(the list OpenAI gives that account, which Codex's own picker shows\)/)
    // CXF38 merge (recheck): the forced read hangs off every check that finds
    // Codex, not only the user's own Check again, so the notice names each
    // (accounts-service checkAgain; codex-usage-read.test.ts pins the rule).
    expect(c).toMatch(/in an account no session is open on, right after that account's usage check and at most once every 6 hours for each account, and whenever you press Re-run in Sentinel's panel or the app checks for Codex and finds it \(see Privacy and data\); it keeps the models it lists for 7 days, never which account listed them/)
    expect(c).not.toMatch(/and when you press Check again for Codex or Re-run in Sentinel's panel/)
    const checks = 'whenever you press Re-run in Sentinel\'s panel or the app checks for Codex and finds it: Check again or Add it to PATH for me, the Set up Codex page opening or your return to it from its terminal, the end of a Codex install or update tab, the app\'s own update of Codex, and the Codex row in Settings, Accounts looking again by itself while it shows Codex as not found'
    expect(body('privacy')).toContain(`Right after such a check, at most once every 6 hours for each account, and in one account no session is open on ${checks}, Codex is also asked in that folder`)
    const policy = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'PRIVACY.md'), 'utf8').replace(/\s+/g, ' ')
    expect(policy).toContain(`Right after that account's usage check, at most once every 6 hours for each account; and, in one idle account, ${checks}. Never for an API-key account`)
    expect(policy).not.toContain('and when you press Re-run in Sentinel\'s panel, or Check again for Codex, in one idle account')
    expect(c).toMatch(/An account that always has a session open is never read \(see Known issues\)/)
    const limit = body('known-issues').split('\n\n').find((p) => p.startsWith('A Codex model that OpenAI offers an account before your installed Codex carries it'))
    expect(limit).toMatch(/An account that always has a session open is never read/)
    expect(limit).toMatch(/Workaround: close that account's sessions for a moment, then press Check again for Codex in Settings, Accounts/)
    // The beta.38 Codex parity merge check: a press reads one idle account,
    // the one read longest ago, so the workaround says to press once more.
    expect(limit).toContain('press Check again for Codex in Settings, Accounts (once more if you have several idle Codex accounts; each press reads the one read longest ago); or update Codex')
    expect(limit).not.toContain('which reads the list of a Codex account no session is open on')
    expect(body('privacy')).toMatch(/Codex is also asked in that folder for the account's own list of models, which it fetches from OpenAI with that account's sign-in unless it fetched it in the last few minutes; the app keeps only the models' names and levels, for 7 days, never which account listed them\./)
    expect(c).not.toMatch(/offers in its own picker/)
    expect(c).toMatch(/Both work on a model on no list too/)
    // 2.1.3-beta.38 (lane PICKM38; ADR-053): the Codex model pill is gone;
    // Model and Effort show what it showed, and apply a pick from 0.164.0.
    expect(c).toMatch(/Model and Effort show the model and its reasoning level as Codex's status line names them/)
    expect(c).not.toMatch(/model pill/)
    expect(c).toMatch(/the session card shows the same model, with a level only once Codex has shown or reported one/)
    expect(body('known-issues')).toMatch(/that prompt must also name it, the model the config names, or a model the app's model list names/)
    expect(c).toMatch(/only the effort levels it runs/)
    // 2.1.3-beta.42 (#852): the seven choices, what Default leaves to Codex,
    // the tab that leaves Unrestricted, and the folder with no project.
    expect(c).toMatch(/Default, Read-only, Standard, Plan mode, Approve for me, Auto and Unrestricted, and a new config starts on Default/)
    expect(c).toMatch(/On Default, a conversation that is already there keeps how it asks, and full access if it was given that in Codex, and takes its sandbox from config\.toml at each restart/)
    expect(c).toMatch(/a settings file with full access therefore gives full access\. Pick a named choice to fix it whatever the file says/)
    expect(c).toMatch(/A tab you move from Unrestricted to Default restarts as Standard, every time/)
    expect(c).toMatch(/on another machine the list is Codex's own, so every conversation picked there on Default starts as Standard/)
    // The same tab opened again from its card, and Resume on the Transcripts page.
    expect(c).toMatch(/also a tab you left on another machine and open again from Left running/)
    expect(c).toMatch(/and from Resume on the Transcripts page, that holds for a conversation that last had full access/)
    expect(c).toMatch(/In a folder that is not a project, a newer Codex on Default does not ask before it refuses a command its sandbox blocks; pick Standard if you want to be asked/)
    expect(c).not.toMatch(/For new conversations/)
    const change = changelog.find((e) => e.version === '2.1.3-beta.42')!.changes.find((x) => x.description.startsWith('New Codex sessions start on Default'))!.description
    expect(change.split(/(?<=\.)\s+/).length, change).toBeLessThanOrEqual(3)
    expect(change).not.toMatch(/\d+\.\d+\.\d+/)
    expect(change).toMatch(/restarts as Standard\.$/)
    expect(c).toMatch(/Compact on the status line types Codex's own \/compact/)
    expect(c).toMatch(/On Codex 0\.164\.0 or later a pick in Model or Effort types Codex's \/model line with the model and its reasoning level, so it applies at once; on an older Codex, or one whose version the app did not read \(a session kept through the update to 2\.1\.3-beta\.42, until its next Restart, or one on a machine whose last Check read none\), either opens Codex's own model and effort picker \(see Known issues\)/)
    expect(c).toMatch(/On a session that is not running, both list Default first, and a pick is saved on the session for its next start; a saved level the new model cannot run goes back to Default\./)
    const older = body('known-issues').split('\n\n').find((p) => p.startsWith('On a Codex older than 0.164.0, Model and Effort on the status line both open Codex\'s own model and effort picker instead of their menus'))
    expect(older).toMatch(/So does a Codex session kept through the update to 2\.1\.3-beta\.42, until its next Restart/)
    expect(older).toMatch(/and the mode there opens Codex's own \/permissions menu/)
    expect(older).toMatch(/Workaround: pick in Codex's picker, or update Codex and Restart the session\./)
    const wrapped = body('known-issues').split('\n\n').find((p) => p.startsWith('With Codex 0.177.4, when the line under Codex\'s prompt wraps'))
    expect(wrapped).toMatch(/Model and Effort can keep showing the model and level they showed before a pick that Codex applied/)
    expect(wrapped).toMatch(/On macOS a Model pick can also be refused, with its reason on the status line/)
    expect(wrapped).toMatch(/Workaround: widen the pane or use a shorter working folder, or pick in Codex itself \(type \/model\)\./)
    expect(body('statusline')).toContain('Model and Effort, on the status line of every session, are each a menu.')
    expect(body('statusline')).toContain('and on a model that runs none it is greyed and says Not on this model')
    expect(body('statusline')).toContain('An effort level shows on Effort only once it was actually sent.')
    expect(c).toMatch(/Restart carries on with the same conversation/)
    expect(body('statusline')).toMatch(/lines changed \(counted from the edits Codex makes\)/)
    expect(body('statusline')).toMatch(/carried on across restarts/)
    expect(body('sessions')).toMatch(/works the same for a Codex config/)
    expect(body('session-watchdog')).toMatch(/errors in the current turn only/)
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
    expect(t).toMatch(/In a plain terminal, or a session's partner shell, \*\*Alt\+V\*\* goes to the program there as a key and no path is typed/)
    expect(t).toMatch(/an image file you copied in File Explorer or Finder/)
    expect(t).not.toMatch(/file manager|quoted for the shell|sh, bash, zsh, dash or ksh/)
    const guide = trainingSteps.flatMap((s) => s.highlights ?? []).find((l) => l.startsWith('Alt+V'))!
    expect(guide).toMatch(/In a plain terminal, or a session's partner shell in a partner view, Alt\+V goes to the program there as a key/)
    expect(guide).not.toMatch(/quoted path|sh, bash, zsh, dash or ksh/)
  })

  it('known issues (P3.10, P3.16a): the Codex lock screen, the Windows folder spelling and vision in one copy, each with its workaround', () => {
    const k = body('known-issues')
    expect(k).toMatch(/one tab at a time write to a conversation/)
    expect(k).toMatch(/with Codex 0\.155\.1, Codex shows its own lock screen/)
    expect(k).toMatch(/close the tab that shows the lock screen/)
    expect(k).toMatch(/give a Claude config its working folder as Windows spells it/)
    expect(k).toMatch(/with the folder picker, or type it exactly as File Explorer shows it/)
    expect(k).toMatch(/drive letter in upper case/)
    // Vision: only copies run from source can share a vision browser (the
    // installed app runs one copy, and a copy run from source has a browser of
    // its own beside it).
    expect(k).toMatch(/one copy of the app at a time when you run the app from source/)
    expect(k).toMatch(/Two copies run from source at once/)
    expect(k).toMatch(/starting vision in one copy can close the browser the other copy opened/)
    expect(k).toMatch(/The installed app is not affected/)
    // 2.1.3-beta.38: Start browser went from the Conductor MCP page to the MCP
    // server row's menu in Services, and the workaround says where.
    expect(k).toMatch(/quit the other copy and press Start browser in the MCP server row's menu in Services/)
    expect(k).not.toMatch(/restart this one/)
    expect(k).not.toMatch(/Start browser on /)
    expect(k).not.toMatch(/another build beside the installed one/)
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
    expect(editor).toMatch(/click an account\'s line, Claude or Codex, to open its details in the right bar/)
    expect(editor).toMatch(/\*\*Group and links\*\* opens its editor/)
    expect(editor).not.toMatch(/choose \*\*Edit\*\* beside its name/)
    expect(editor).not.toMatch(/round chip/)
    expect(editor).toMatch(/ties it to another of your accounts, Claude or Codex/)
    expect(editor).not.toMatch(/your account of the other assistant/)
    // Shown to the users the other Codex tips are shown to.
    expect(codexTipGate?.length).toBe(1)
    const switching = titled('Switch a Codex Session\'s Account')
    expect(switching.requires).toEqual(codexTipGate)
    expect(switching.variants.primary.body).toMatch(/click the \*\*account pill\*\* at the far left of its status line/)
    expect(switching.variants.primary.body).toMatch(/inactive, or signed in a different way or as another account, is greyed/)
    expect(titled('Codex\'s Own Commands, From the App').requires).toEqual(codexTipGate)
    expect(titled('Codex\'s Own Commands, From the App').variants.primary.body).toMatch(/start in \*\*Plan mode\*\*/)
    // The overload backoff as the Watchdog has it since P3.10 round 3.
    expect(tip('tip.session-watchdog').variants.primary.body).toMatch(/from 30 seconds up to 5 minutes/)
    expect(tip('tip.session-watchdog').variants.primary.body).toMatch(/gives up after two hours of waiting in all/)
    expect(tip('tip.session-watchdog').variants.primary.body).not.toMatch(/with capped attempts/)
    const net = tip('tip.transparency.network-activity').variants.primary.body
    expect(net).toMatch(/current Claude and Codex model pricing/)
    expect(net).toMatch(/`status\.openai\.com` while Codex is on/)
    // Sentinel's reads (Codex's release notes among them) and Codex's own usage
    // check are on the list too.
    expect(net).toMatch(/\*\*Sentinel\*\* \(off by default\)/)
    expect(net).toMatch(/Codex's public release notes \(`api\.github\.com`\)/)
    expect(net).toMatch(/\*\*Codex usage check\*\* \(`chatgpt\.com`/)
    expect(tip('tip.multi-account').variants.primary.body).toMatch(/moves between your Codex accounts the same way/)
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
    expect(tip('tip.github.ai-usage-meter').variants.primary.body).toMatch(/5h \/ 7d rate-limit windows, side by side when both are on/)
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

  it('[host] says where the canvas skills go for this computer\'s own Codex sign-in, when they leave, and what a same-named skill of the user\'s own gets (question 5, answered C)', () => {
    const all = APP_KNOWLEDGE_SECTIONS.map((x) => x.body).join('\n')
    expect(all).toMatch(/The app copies its three canvas skills into your own Codex folder for an account 2\.1\.1-beta\.2 registered for the Codex sign-in already on this computer\./)
    expect(all).toMatch(/That account gets them in your own Codex skills folder \(~\/\.codex\/skills, or the skills folder inside the folder CODEX_HOME names\), where Codex lists them for every session that uses that folder, however it is started\./)
    expect(all).toMatch(/they are removed when you turn Codex or Agent tools off, and kept up to date while both are on\./)
    expect(all).toMatch(/A skill of your own with the same name \(agent-canvas, canvas-plan or conductor-vision\) is never touched/)
    // Option A's words are gone: no developer instructions, no picker clause.
    expect(all).not.toMatch(/developer_instructions|Through the resume picker, the guidance/)
  })
})

// [host] PR 4 VM checkpoint (F1): under the Auto preset Codex runs with
// `--ask-for-approval never`, so it cannot ask before a conductor tool that
// needs approval and refuses the call. Claude's Auto mode gets no per-tool
// approval for these tools from the app either, so Auto gets no keys (fail
// closed, OR4 decides) and the Feature Guide says so, with the workaround.
describe('app knowledge after the PR 4 VM checkpoint (F1)', () => {
  it('says Codex on Auto cannot ask before the canvas render, the Vision tools or the in-app browser, and names Standard or Unrestricted', () => {
    const k = APP_KNOWLEDGE_SECTIONS.find((x) => x.id === 'known-issues')!.body
    expect(k).toMatch(/On the Auto preset, Codex cannot use the app's built-in tools other than the canvas snapshot and review: the Agent Canvas render, [^.]*the Vision tools, the push to the in-app browser/)
    expect(k).toMatch(/Auto starts Codex with no prompts at all, so it cannot ask before these tools and refuses each call instead/)
    expect(k).toMatch(/The canvas snapshot and review tools still run on Auto/)
    expect(k).toMatch(/The workaround: use the Standard preset, where Codex asks before each of these tools, or Unrestricted, where they run without asking/)
  })

  // [host] PR 4 review (RVMFIX-1): every tool a Codex connection may be
  // offered is refused on Auto but the two the app lets run on every preset
  // (canvas_snapshot and canvas_review: CODEX_PREALLOWED_TOOLS, pinned in
  // spawn-canvas.test.ts), so the line names each of the others. A tool added
  // to the Codex list without a phrase here fails.
  it('the Auto line names every tool offered to Codex that Auto refuses: all but the canvas snapshot and review', () => {
    const k = APP_KNOWLEDGE_SECTIONS.find((x) => x.id === 'known-issues')!.body
    const line = /On the Auto preset, Codex cannot use [^.]*\./.exec(k)?.[0] ?? ''
    const named: Record<string, RegExp> = {
      canvas_render: /the Agent Canvas render/, canvas_resolve: /resolving notes/, canvas_verdict: /verdicts/,
      canvas_version_verdict: /verdicts/, canvas_pick: /recording which option you chose/, canvas_complete: /marking a plan complete/,
      open_in_app_browser: /the push to the in-app browser/,
      claude_review: /the Claude review/,
    }
    // 2.1.3-beta.31: the pre-allowed list (canvas_inbox joined
    // it), so a tool Auto lets run is not asked a phrase here.
    // What a Codex connection is offered (conductor-mcp-provider-binding.test.ts
    // holds the server to it).
    const offered = ['claude_review', 'open_in_app_browser', ...AGENT_TOOL_ROWS.canvas, ...AGENT_TOOL_ROWS.vision]
    const refused = offered.filter((n) => !CODEX_PREALLOWED_TOOLS.includes(n))
    expect(refused.length).toBeGreaterThan(20)
    for (const tool of refused) expect(line, tool).toMatch(named[tool] ?? (tool.startsWith('vision_') ? /the Vision tools/ : /a phrase for this tool/))
    expect(line).toMatch(/other than the canvas snapshot and review/)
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

  it('the Feature Guide filter is said where Ask Conductor reads it (review P411C-10, P411-2)', () => {
    expect(body('providers')).toMatch(/The Feature Guide and its tour show the cards for the assistants you use: with Codex alone, the cards for features that need Claude Code \(Dynamic Workflows and Multiple Accounts\) and Code review are not shown, and with Claude Code alone, Code review is not shown, since it needs both\./)
  })

  it('Artifacts: shown for an SSH Claude session signed in as a local account too, not only a local one', () => {
    expect(body('draw')).toMatch(/it appears for a Claude session signed into one of your accounts here, a local session or an SSH session signed in as an account you also use on this computer, and uses that account/)
    expect(body('draw')).not.toMatch(/appears for a local Claude session signed into an account/)
  })

  it('the tips for features that now work for both say so (P4.1, P4.2, P4.4, P4.5)', () => {
    expect(tip('tip.vision-system').shortText).toBe('Give your agent a browser to drive')
    expect(tip('tip.vision-system').body).toMatch(/gives your Claude and Codex sessions a real browser they can control/)
    expect(tip('tip.vision-system').body).not.toMatch(/gives Claude a real browser|that Claude can drive|showing Claude/)
    // 2.1.3-beta.34 (lane MB): the Memory page v2 is Claude Code's memory, on every machine.
    expect(tip('tip.memory-visualiser').shortText).toBe('See what Claude Code remembers, on every machine')
    expect(TIPS_LIBRARY.find((t) => t.variants.primary.title === 'Codex Sessions')!.variants.primary.body).toMatch(/The Agent Canvas, Vision and the push to the Browser pane work in Codex sessions too./)
    // 2.1.3-beta.37: cloud agents is retired (replaced in 2.2), and its tip with it.
    expect(TIPS_LIBRARY.filter((t) => t.id === 'tip.cloud-agents' || /Cloud Agents|cloud-agents/.test(JSON.stringify(t))).map((t) => t.id)).toEqual([])
    expect(tip('tip.transparency.vision-mcp').body).toMatch(/is offered the same vision, browser push and canvas tools, with `claude_review` in place of `codex_review`/)
  })

  it('the README says what PR 3 and PR 4 made true', () => {
    expect(readme).not.toMatch(/Ask Conductor, Cloud Agents and Insights are unavailable/)
    // 2.1.3-beta.37: cloud agents is retired, and replaced in 2.2.
    expect(readme).toMatch(/With Claude Code off, Insights runs for Codex accounts only, Ask Conductor runs on Codex, and Terminal only configs still run/)
    expect(readme).not.toMatch(/Cloud Agents runs Codex agents only|dispatch headless agents|cloud-agent dispatch/)
    // 2.1.3-beta.39: its page is the Orchestration preview (orchestration-preview-surfaces.test.ts reads the rest).
    expect(readme).toMatch(/Cloud agents is being replaced in 2\.2 with new features: in 2\.1\.3 no agent starts, and the agents you saved are kept for 2\.2/)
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
    // 2.1.3-beta.37: cloud agents is retired, and replaced in 2.2.
    expect(guide).toMatch(/With Claude Code off, Insights runs for Codex accounts only and Ask Conductor runs\s+on Codex\. \*\*Terminal only\*\* configs still run\./)
    expect(guide).not.toMatch(/Cloud Agents runs Codex agents only|its cloud agents, a code review/)
    expect(guide.replace(/\s+/g, ' ')).toMatch(/Cloud agents is being replaced in 2\.2 with new features: in this version no agent starts, and the agents you saved are kept\./)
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
    expect(said).toMatch(/it writes the same three into your own Codex folder, under `skills\/`/)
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
    expect(p).toMatch(/Last updated: 22 December 2026/)
    expect(p).toMatch(/while the built-in tools are on, whichever of them are on, and removes them at that account's next launch with the built-in tools off/)
    expect(p).not.toMatch(/while the matching built-in tool is on/)
    expect(p).toMatch(/In either folder it rewrites or removes only the skill folders it marked as its own, never through a link, and never a skill of yours with the same name\./)
    // Option A's settings scan is gone, and PRIVACY no longer lists it.
    expect(p).not.toMatch(/cloud-config-bundle-cache\.json|without reading them|ProgramData\\OpenAI\\Codex/)
  })

  it('the first session on a new Codex account or folder: a neutral known issue with its workaround, in both places', () => {
    const k = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body
    expect(k).toMatch(/The first Codex session in a new folder may not stay read-only\. In the session in which Codex asks its first-launch question \(whether you trust the folder\), Codex runs as on the Standard preset even when the session was started on Read-only: it can edit files in the folder, and commands you approve can run outside its sandbox\. This is Codex's own behaviour, and later sessions keep the preset you chose\. The workaround: once you have answered it, Restart the session before relying on Read-only\./)
    const guide = read('docs', 'USER_GUIDE.md').replace(/\s+/g, ' ')
    expect(guide).toMatch(/\*\*The first Codex session in a new folder may not stay read-only\.\*\*/)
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
describe('Tokenomics says what it counts: this computer only (TK3)', () => {
  const pages = () => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'pages')!.body
  it('the Feature Guide: this computer only, as the header says; another machine is not counted, and is never said to be Not recorded', () => {
    expect(pages()).toMatch(/Tokenomics counts the sessions on this computer only, as its header says \(This computer\): a session on another machine, over SSH or through the session helper, is not counted\./)
    expect(pages()).not.toMatch(/SSH sessions[^.]*listed as Not recorded/)
    expect(pages()).toMatch(/Older usage, sessions run outside the app and sessions with no account profile are listed as Not recorded/)
  })
  it('the tip says the same, and no longer claims every session', () => {
    const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.tokenomics')!.variants.primary.body
    expect(tip).toMatch(/spend dashboard for the Claude and Codex sessions on this computer/)
    expect(tip).toMatch(/Its header says so: \*\*This computer\*\*\. A session on another machine, over SSH or through the session helper, is not counted\./)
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
    expect(s).toMatch(/Each of Claude Code's options, whether its help lists it or not, is either taken, with its value checked, or refused with its own reason under the field/)
    expect(s).toMatch(/--session-id sets the conversation's id, which the app gives each session itself and its resume and status line follow, --prefill and --prefill-b64 put text in the prompt/)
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

  it('each known issue it ships with carries its workaround', () => {
    const k = body('known-issues')
    for (const said of [
      /cannot start through its claude\.cmd or claude\.bat launcher, or through a codex\.cmd or codex\.bat other than the one a global npm or pnpm install writes, so the app refuses it and says why \(a global npm or pnpm install of Codex starts there\)\. Workaround: open the folder from a mapped drive letter, or install the native Claude Code or the standalone Codex\./,
      /a Codex session that 2\.1\.3-beta\.42 or earlier started with a global npm or pnpm install of Codex does not run on through the update to a newer version: the update ends it, and its tab resumes its conversation in a new session\./,
      /Workaround: let Codex finish what it is doing before you update\./,
      /a Codex started through a codex\.cmd or codex\.bat other than the one a global npm or pnpm install writes \(Volta's, one in a project's node_modules, or one of your own\) starts through cmd\.exe, so its Conductor tools do not go through the session helper: an app update ends the session and its tab resumes its conversation\. Workaround: install Codex globally with npm or pnpm, or use the standalone Codex\./,
      /Ask Conductor cannot start, on either assistant, when the resources folder's path holds a ; on Windows \(a : on macOS and Linux\) or a control character; it says so and starts nothing\. Workaround: choose a resources folder whose path has none\./,
      /With Claude Code on Windows installed as claude\.cmd \(npm's launcher\) or claude\.bat, a session that opens the resume list cannot pass an option that holds a % sign or a control character/,
      /holds a % sign or a control character: it starts nothing, and names the option where it can\. Workaround: remove the % sign, or install the native Claude Code\./,
      /other variables set only in that shell's own configuration are not passed on\. Workaround: set them in \.zshenv \(macOS\) or \.bashrc \(Linux\) in your home folder as well\./,
      /a folder added to PATH only in interactive fish shells, such as nvm\.fish's default node version, is not seen, and a Claude Code installed with npm under that node reads as not found\./,
      /Workaround: add the line nvm use --silent \$nvm_default_version to your config\.fish outside any is-interactive block\./,
      /also add Claude Code's folder to PATH in \.zprofile \(macOS\) or \.profile \(Linux; \.bash_profile if you have one\) in your home folder; until then the app may report Claude Code as not found/,
      /add the folder that holds it \(for Claude Code, the folder with claude\.exe, claude\.cmd or claude\.bat\) to your PATH as a full path, then restart the app\./,
      /only when you name it with \.\\ in front \(\.\\build\.cmd rather than build\.cmd\)\. Terminal tabs you open are unchanged\./,
      /a status line of your own still shows\. Workaround: choose a resources folder whose path has none of these\./,
      /give an option's value after an = sign when the value starts with letters and a colon/,
      /and write a list with no space after its commas \(--allowedTools=Bash,Edit rather than --allowedTools=Bash, Edit\)\./,
      /that account cannot be used and nothing is written there\. Workaround: make your Windows user the owner of AI Code Conductor's resources folder/,
      /resources folder \(the folder chosen for its data when it was set up\) and of everything in it \(in the folder's Properties, choose Security, then Advanced, change the owner and tick Replace owner on subcontainers and objects\), or move that folder to an NTFS disk, then restart the app\./,
      /make sure Windows PowerShell, whoami and icacls are allowed to run for your user/,
      /Insights runs only when the insights folder in your resources folder is a real folder, not a link or junction/,
      /and on macOS and Linux one you own whose permissions let only you write to it\./,
      /On macOS the app keeps your accounts' sign-in folders in your resources folder to you alone, and the Insights and Sentinel folders there writable only by you, through their owner and permissions\. That holds when the resources folder and the folder that holds it are on a volume that honours ownership/,
      /Workaround: keep the resources folder on your Mac's own disk, or on a drive whose Get Info has Ignore ownership on this volume turned off/,
      /On Windows, an account cannot be used when a file, folder or link directly in its own folder, its Claude Code folder or its identity copy belongs to another Windows account and the app can neither make it yours nor copy that folder into a new one of yours/,
      /but never a link, a sign-in file \(\.credentials\.json or \.claude\.json\) or a file with a second name \(a hard link\)\. Workaround: take ownership of it or remove it, then restart the app\./,
    ]) expect(k).toMatch(said)
    // Sessions start through node (the resume picker), so the native installer
    // alone does not help a user whose only node is an interactive-only one.
    expect(k).not.toMatch(/native Claude Code installer, which needs no node/)
  })

  it('says on macOS that the sign-in folders stay yours only while only you can write to the resources folder, and how to keep it so', () => {
    const k = body('known-issues')
    expect(k).toMatch(/That holds when the resources folder and the folder that holds it are on a volume that honours ownership, only you can write to them, and no access entry on them, or passed down to them from a folder above, lets another user in\./)
    expect(k).toMatch(/Ignore ownership on this volume turned off, as a folder only you can write to, and not inside a folder you have opened to other users with access entries/)
  })

  it('names each Windows program the sign-in folder check starts, so a check that gets no answer points at the right one', () => {
    const k = body('known-issues')
    expect(k).toMatch(/If the app cannot check those folders \(Windows PowerShell, or whoami or icacls, which the app starts when Windows PowerShell gives it no answer, did not answer in time or is not allowed to run\), it writes nothing there and says so/)
    expect(k).toMatch(/make sure Windows PowerShell, whoami and icacls are allowed to run for your user, since the app uses them to check those folders' rights\./)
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

  it('the Feature Guide says the setup screen installs Claude Code and carries on, with Check again and Exit, and never a restart that cannot help', () => {
    expect(body('providers')).toMatch(/If Claude Code is not installed, the first setup screen says so and lists its install commands, Anthropic's native installer first and npm second, each with Run it for me and Copy: Run it for me runs the command in a terminal on that screen once you confirm it, and setup checks again when it ends and carries on as soon as Claude Code is found\./)
    const t = body('troubleshooting')
    expect(t).toMatch(/The page lists the install commands, each with Run it for me and Copy, says which check it ran, and has Check again; setup checks again by itself when a command it ran ends, and carries on once Claude Code is found\./)
    // 2.1.1-beta.3: the pages after the setup screens have the window's own buttons.
    expect(t).toMatch(/The setup screens where you choose the app's folders and install and set up Claude Code have Exit, which closes the window \(and quits the app on Windows and Linux\)\. These screens and the pages after them/)
    expect(t).toMatch(/all have the window's own minimize, maximize and close at the top right on Windows and Linux/)
    expect(t).not.toMatch(/the pages after them do not/)
    expect(t).not.toMatch(/The first-run setup screens that check for Claude Code have Exit/)
    expect(t).not.toMatch(/Every setup screen has Exit/)
    expect(t).not.toMatch(/restart the app so it picks up the new PATH/)
    expect(t).not.toMatch(/gives you the install command to copy/)
  })
})

// The PATH finding of the first-run test (2026-10-10; ADR-024): Anthropic's
// installer leaves Claude Code in its own folder, off PATH. What's New, the
// Feature Guide, the tour, the tips and Known issues say what the app does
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

  it('Known issues carries the live workarounds this ships with', () => {
    const k = body('known-issues')
    expect(k).toMatch(/On a Mac or Linux, an npm install command can say Node\.js was not found when Node\.js is set up only in your interactive shell file/)
    expect(k).toMatch(/Workaround: press Copy and run the command in a terminal, or use the installer listed first, which does not need Node\.js\./)
    expect(k).toMatch(/On a Mac or Linux, pressing Ctrl\+C in an install tab can leave that tab at a shell prompt, so the app does not check again by itself\. Workaround: press Check again, or type exit in the tab\./)
  })

  it('the tour and the tips say each command has Run it for me and Copy, not only Copy', () => {
    const highlights = trainingSteps.flatMap((t) => (t as { highlights?: string[] }).highlights ?? []).join('\n')
    expect(highlights).toMatch(/Its row lists the install or update commands, the publisher's own installer first, each with \*\*Run it for me\*\* and \*\*Copy\*\*/)
    expect(highlights).not.toMatch(/install or update commands to copy, then \*\*Check again\*\*/)
    const tips = JSON.stringify(TIPS_LIBRARY)
    expect(tips).toMatch(/each with \*\*Run it for me\*\* and \*\*Copy\*\*\. Run it for me checks again when the command ends/)
    expect(tips).not.toMatch(/install or update command to copy, then \*\*Check again\*\*/)
  })

  it('the known issue for Codex review on the sign-in already on this computer says where the app explains it, and keeps its workaround', () => {
    const k = body('known-issues')
    expect(k).toMatch(/Until you add a Codex account, Claude sessions have no Codex review\. The Codex review row on the Agent tools page says why, and so does Settings, Accounts, under Code reviews, with the next step\./)
    expect(k).not.toMatch(/so does the Codex section of Settings, Accounts, under Code reviews use, with the next step\./)
    expect(k).toMatch(/The workaround: add a Codex account on the Accounts page \(Add account\), then choose Make reviewer in its details' menu if the sign-in already on this computer is still your default\./)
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
    expect(c).toMatch(/Only 2\.1\.1-beta\.2 offered Use this sign-in/)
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

  it('these known issues ship with their workarounds', () => {
    const k = body('known-issues')
    expect(k).toMatch(/With indexing turned off, a restored tab can come back to the resume picker instead of its own conversation\. Pick the conversation there, or run \/resume in the tab\./)
    // 2.1.3-beta.39: a partner through the session helper is waited for by its start, never by its prompt, so the banner with a box is no issue.
    expect(k).not.toMatch(/partner command buttons type nothing/)
    expect(k).toMatch(/After a crash, the app's Something went wrong page has no minimize, maximize or close buttons on Windows and Linux/)
    expect(k).toMatch(/Press Try to recover to go back to the app, or close the window with Alt\+F4 or from the taskbar\./)
  })

  it('the other beta.3 known issues carry their workarounds', () => {
    const k = body('known-issues')
    for (const said of [
      /type the command at the prompt yourself: \/compact, \/model followed by the model, or \/effort followed by the level\./,
      /Constrained Language Mode/,
      /A restored tab of a Codex session that ran on the Codex sign-in already on this computer/,
      /choose Start in that confirmation instead, then use Switch account on the running session/,
      /when node is only a shell alias \(for example alias node=nodejs\)/,
      /PowerShell profile that takes more than about 10 seconds to load/,
    ]) expect(k).toMatch(said)
    // 2.1.3-beta.39 (lane LEG39, PR 5): no tab takes the usual SSH path, so the attention issue that was the usual SSH path's alone is gone.
    expect(k).not.toContain('A Windows host on the usual SSH path')
    expect(body('troubleshooting')).toMatch(/Without Node\.js a new session starts Claude Code or Codex directly, with no resume list\./)
  })

  // The installer (O4): where the Data and Resources folders are chosen,
  // and that an upgrade preselects every page rather than skipping any.
  it('says what the Windows installer asks, in order, and that an upgrade preselects each page', () => {
    const p = body('providers')
    expect(p).toMatch(/On Windows the installer opens with a Welcome page, then asks for the Data folder \(sessions, logs and configuration data\) and the Resources folder/)
    expect(p).toMatch(/On an upgrade, every one of those pages comes up with the earlier install's choices already selected\./)
    expect(p).not.toMatch(/unless an earlier install already settled it/)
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
    expect(titled('Check Sign-in and Sign In Again').body).toMatch(/\*\*Sign in again\*\* is not offered on it\./)
    expect(titled('Hello Codex, Again').body).not.toMatch(/does not count/)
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
    expect(b).toContain('A session on another machine lights the attention indicator when it is waiting on you, just like a local one: a Linux machine, a Mac or a Windows machine.')
    expect(b).toContain('The signal comes through the session helper on the machine, so there is nothing to set up there. (A tab that says **Under tmux** has none until you end it and start it again.)')
    expect(b).not.toContain('the usual SSH path')
    expect(b).not.toMatch(/over the session's own terminal|Windows hosts are not covered yet/)
  })
  it('the partner, SSH and Node.js tips say what the code does', () => {
    expect(tip('tip.partner-terminal').body).toContain("On an SSH session it is a plain shell on the host, in the config's folder there (your home folder if that folder is not there), and a second one on **This computer** sits beside it")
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

  // The Claude Code row offers Check again only while Claude Code is missing,
  // unchecked or unusable (ProvidersCard offersCheckAgain), so wherever Claude
  // Code is found the step is a restart, and Check again is only conditional.
  it('restart the app is the step where Claude Code is found, and Check again only where the row shows one', () => {
    const p = tip('tip.claude-powershell-profile').body
    expect(p).not.toMatch(/After you change the profile, press \*\*Check again\*\* in \*\*Settings, Accounts\*\*/)
    expect(p).toMatch(/After you change the profile, restart the app so it looks again \(or press \*\*Check again\*\* on the Claude Code row in \*\*Settings, Accounts\*\* when it shows one\)\./)
    const n = tip('tip.resume-list-needs-node').body
    expect(n).not.toMatch(/press Check again on a setup page/)
    expect(n).toContain(`On Windows, restart the app after installing (or press Check again ${when}), then open a new session to get the list back.`)
    expect(all).not.toMatch(/restart the app or press Check again on a setup page \(or in Settings\)/)
    expect(all).not.toMatch(/until you press Check again in Settings, Accounts \(or restart the app\)/)
    expect(all).not.toMatch(/If you change your profile, press Check again\./)
    expect(all).not.toMatch(/Check again on a setup page/)
    expect(all).toContain(`add the folder that holds node.exe to your PATH for your Windows account, then restart the app (or press Check again ${when}), or in a Claude Code session type /resume.`)
    expect(all).toContain(`after you install Node.js, restart the app before you open a new session (or press Check again ${when})`)
    expect(all).toContain('It asks once and keeps the answer until you restart the app or press Check again')
    expect(all).toContain(`If you change your profile, restart the app (or press Check again ${when}).`)
    expect(all).toContain(`Sessions keep using the Claude Code the app found until you restart the app (or press Check again ${when}).`)
    expect(guide).not.toMatch(/It asks once: press \*\*Check again\*\* after you change your profile\./)
    expect(guide).not.toMatch(/or press \*\*Check again\*\* on a setup page before opening a new session/)
    expect(guide).toContain('It asks once: after you change your profile, restart CCC (or press **Check again** on the Claude Code row in Settings, Accounts when it shows one).')
    expect(guide).toContain('On Windows, after you install Node.js, restart CCC before opening a new session (or press **Check again** on the Claude Code row in Settings, Accounts when it shows one).')
  })

  // A Codex account has no second try with new folders, so its sentence must
  // not follow the Claude-only one with "the same applies".
  it('the Codex account folder sentence stands on its own, after the Claude Code rebuild sentence', () => {
    expect(all).not.toMatch(/The same applies to a Codex account's folder/)
    expect(all).toContain("only when that fails too is the account refused, and it cannot sign in until the folders are fixed as above. If the app cannot make a Codex account's new sign-in folder readable by you alone, adding the account, or signing it in again, stops with The account folder could not be prepared., and the app's log says which folder could not be made private and why.")
  })

  const beta3 = () => changelog.find((e) => e.version === '2.1.1-beta.3')!.changes
  it("What's New for 2.1.1-beta.3 says the gh fallback of the update check finds new releases", () => {
    expect(beta3()).toContainEqual({ type: 'fix', description: 'Update checks that fall back to the GitHub command-line tool (gh) now find new releases.' })
  })

  // 2.1.1-beta.2 already saved a drive root whole; what changed is that %, !
  // and a backtick are no longer taken out. Saving the folder is not the
  // status line setup, whose own limit on those characters still stands.
  it("What's New for 2.1.1-beta.3 says a folder path holding %, ! or a backtick is saved as chosen, and the status line limit stays", () => {
    expect(beta3()).toContainEqual({ type: 'fix', description: 'On Windows, a data or resources folder whose path holds a percent sign (%), an exclamation mark (!) or a backtick is now saved exactly as you chose it. Before, the app left those characters out when it saved the folder, so after a restart it could look in a different folder.' })
    const savingRows = beta3().filter((c) => /saved exactly as you chose it|now saves correctly/.test(c.description))
    expect(savingRows).toHaveLength(1)
    for (const c of savingRows) expect(c.description).not.toMatch(/drive root/i)
    expect(all).toContain("The app's status line is not set up when the path of the resources folder or of your home folder holds a $, a backtick, a double quote or a control character, or a % or ! on Windows, or a backslash on macOS and Linux; the log says so, and a status line of your own still shows. Workaround: choose a resources folder whose path has none of these. A home folder path that holds one has no workaround yet.")
  })

  // tmux's scrollback view keeps an offset from the bottom,
  // not a place in the history, so it drifts while output arrives. A local
  // session holds still, so "exactly as local" was not true.
  it('scrolling back while output arrives: an issue of a tab still under tmux only, with its workaround', () => {
    expect(all).not.toMatch(/exactly as it scrolls local history/)
    expect(all).not.toContain('Mouse wheel scrolling inside an SSH Persistent session')
    expect(all).toContain("Scrolling back in a tab that says Under tmux while output is still arriving does not hold your place. The wheel there scrolls tmux's own history, which stays the same number of lines from the bottom, so the text you were reading slides away as new output comes in. Nothing is lost: it is further up. Workaround: let the output finish before you scroll back, or press Restart, which starts a new session with the terminal's own scrollback.")
  })

  // The dialogs check the command and each argument field on their own, but
  // the launch fills in the joined line, so a backslash in one field leaves a
  // {secret} in another unfilled with no warning at save.
  it('a {secret} left unfilled by a backslash or backtick in another field is a known issue with its workaround', () => {
    expect(body('known-issues')).toContain('A {secret} in a terminal config\'s command, or a command button\'s command, is left as written when another field of the same command (its arguments) holds a backslash or a backtick, or the other way round, and the dialog does not warn when you save. Workaround: use forward slashes in paths, and no backticks, anywhere in the command and its arguments.')
  })

  // F16: macOS and Linux share one rule (secureFoldersPosix, the 0700
  // sign-in folders, the Insights and Sentinel owner checks): the folder's
  // own owner and permissions. So both say only when that holds, never more.
  it('says on Linux, as on macOS, only when the sign-in folders are yours alone, with the folder that holds the resources folder in the condition', () => {
    const k = body('known-issues')
    expect(k).toContain('That holds when the resources folder and the folder that holds it are on a volume that honours ownership, only you can write to them, and no access entry on them, or passed down to them from a folder above, lets another user in.')
    expect(k).toContain("On Linux the app keeps your accounts' sign-in folders in your resources folder to you alone, and the Insights and Sentinel folders there writable only by you, through their owner and permissions. That holds when the resources folder and the folder that holds it are on a volume that honours file ownership and permissions, and only you can write to them. Workaround: keep the resources folder on a Linux file system, in a folder only you can write to (inside your home folder, for example), not on a FAT, exFAT or NTFS drive or a network share mounted without file permissions.")
    expect(k.indexOf('On Linux the app keeps')).toBeGreaterThan(k.indexOf('On macOS the app keeps'))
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

  // These rows and entries were reworded for beta.3. Pin them whole, so a later
  // change to any of them is made here on purpose too.
  it("What's New for 2.1.1-beta.3: the Windows launch, resume picker and helper script rows, and their known issues, read exactly as approved", () => {
    for (const exact of [
      "On Windows, a new session's resume list now always starts the Node.js the app found, or skips the list and says why in the app's log, and a session that uses the npm-installed Claude Code looks for Node.js only in the folders PATH names by their full path, even after your PowerShell profile has changed PATH.",
      "On Windows, Claude Code now starts in a project folder whose name holds [ or ] (for example app[v2]). When Claude Code itself is installed in a folder whose path holds [ or ], a session that starts it directly stops and says why; install Claude Code in a folder without them.",
      "Managed accounts: the resume picker resumes a worktree's conversation in the folder that was checked when the session started, also when the worktree is reached through a link, and does not resume one in a worktree whose folder was missing when the session started (see Known issues in the Feature Guide).",
      "At start, each of the app's helper scripts in the resources folder is brought up to date on its own, so one that cannot be put in place no longer holds the others back. A changed script is put in place as a new file; on Windows, when another program, such as a sync, backup or antivirus tool, has the old copy open, the app writes the new contents into that copy instead, so it is still brought up to date. On macOS and Linux a copy whose permissions were loosened is replaced with one only you can read.",
      "The app's status line, the resume list and Codex's hooks now start only from the app's own copy of their scripts. If something else sits in the scripts folder in a script's place, or in place of the lib folder the Codex resume list loads its helper from, the session starts directly, without the app's status line, or without hooks, and the app log names the file or folder.",
    ]) expect(rows(), exact.slice(0, 60)).toContain(exact)
    const entries = APP_KNOWLEDGE_SECTIONS.flatMap((s) => s.body.split('\n'))
    for (const exact of [
      "On Windows, a folder path that holds [ or ] limits how a Claude Code session can start. When Claude Code is installed in such a folder, a session that starts it directly stops and says why; a session that opens the resume list is not affected. When the Node.js found on PATH is in such a folder, a new Claude Code session starts Claude Code directly, without the resume list, and the app log says so. Workaround: install Claude Code and Node.js in folders without [ or ].",
      "On Windows, the npm-installed Claude Code can say node is not recognized when your PowerShell profile adds Node.js to PATH only by a relative folder (such as node_modules\\.bin or .): a session that starts it looks for Node.js only in the folders PATH names by their full path. Workaround: add the Node.js folder to PATH by its full path (such as the nodejs folder in Program Files), or install the native Claude Code.",
      "A new session opened without the resume list or the app's status line, or a Codex session had no hooks, and the log names a script file or folder. The app runs its status line, the resume list and a Codex session's hooks only from its own copy of each script in the scripts folder inside your resources folder. If something else sits there in a script's place (a folder, a symbolic link or junction, or a second name for the same file), the app does not run it: the session starts directly, without the app's status line, or without hooks, and the app log has one line naming the file. The app puts its own copy back at the next start on its own, a copy marked read-only included, except where a folder that is not empty sits in a script's place: the app never deletes what a folder holds. To fix it, close the app, move that folder out of the scripts folder, and start the app again.",
      "The same goes for the lib folder inside the scripts folder, which a Codex session's resume list loads a helper from: if anything other than a plain folder sits there (a symbolic link, a junction or a file), the resume list is skipped, Codex starts directly, and the app log says the scripts/lib folder is not a real folder. At the next start the app removes a link there (never what it points to) and puts a plain folder in its place, and the resume list is back from the start after that: restart the app once more if it is still missing. A file there, or a folder it cannot replace, it leaves alone, and the log says the lib folder could not be made a real folder: close the app, move that file or folder out of the scripts folder, and start the app again.",
      "If the app could not bring one of these scripts up to date at start (for example another program held the old copy open), it does not run that copy: the log says the script could not be brought up to date this run, and sessions start without what it serves until the app starts again. Close the other program, or let it finish, then restart the app.",
    ]) expect(entries, exact.slice(0, 60)).toContain(exact)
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

  // 2.1.3-beta.39: every remote tab runs through the session helper, so what the old route's setup wrote on a host (its attention key, the
  // trust flag, the clean-up of the user's settings) is not what happens there any more. The hooks' lookup is the two reads scripts'
  // (remote-helper/scripts.ts and scripts-windows.ts, the checkout by git with a nearer .git first) and the merge is
  // providers/claude/remote-launch.ts claudeRemoteSettings, on every machine, Windows included, whatever the gateway switch says.
  it('remote project hooks: the lookup is described as it is, and a file the app does not add is never said not to run', () => {
    const r = body('remote-sessions')
    expect(r).not.toMatch(/found walking up from the session's folder|one-time value|ccc-attn-|user-settings-left|claude-json-left|conductor-shim\.log/)
    expect(r).toContain("The session helper on the machine runs the assistant's hooks and passes each event to the app; nothing is written to the session's terminal and nothing is put in your Claude Code folder there (~/.claude).")
    expect(r).toContain("Your own hooks on that machine, and the project's, run as well (see Which Claude Code hooks the app adds to a session).")
    const scope = body('settings-scope')
    expect(scope).toContain("Which Claude Code hooks the app adds to a session. While the HTTP Hooks Gateway switch is on, the app gives a Claude Code session it starts on this computer a settings file whose hooks are your user hooks (~/.claude/settings.json), the project hooks Claude Code itself would read for its folder, and the app's own hooks, merged in that order with exact duplicates dropped. A Claude Code tab on a machine you added (Linux, macOS or Windows) gets the same merge from the files on that machine, whatever the switch says: there the switch only decides whether the app takes the events its own hooks send.")
    expect(scope).toContain("on a machine you added a .git folder or file nearer the session's folder than the checkout git names marks the checkout, both as Claude Code does.")
    expect(scope).toContain('On a Windows machine you added, it adds one only when your account or the Administrators group owns the folder and the file, neither is a link, and no one else may write them. When the app does not add a project folder or file, the reason (owner, mode, link or type) is in the app log.')
    expect(scope).toContain("In every case Claude Code still reads the project's own settings files itself")
    const k = body('known-issues')
    expect(k).toContain("On Linux and macOS, on this computer and on a machine you added, the app does not add a project's hooks to the session's settings file when its .claude folder or settings file")
    // 2.1.3-beta.39 (lane LEG39, PR 5): no tab takes the usual SSH path, so the entry about a Windows host on it is gone.
    expect(k).not.toContain('An SSH session to a Windows host on the usual SSH path')
    // The same entry also said a session on THIS computer gets no merge while the switch is off or the gateway is not running, and that
    // still holds (providers/claude/local-launch.ts calls injectHooks, the only step that merges the project's hooks, only while the
    // gateway listens), so it stays as its own entry, and the settings-scope text's pointer to the known issues about project hooks lands on it.
    expect(k).toContain("A session on this computer does not get the project's hooks added to its settings file by the app while the HTTP Hooks Gateway switch is off or the gateway is not running. When your user settings (~/.claude/settings.json) have hooks of their own, the session's settings file carries them.")
    expect(k).toContain("Workaround, if the project's own hooks (its .claude/settings.json and settings.local.json) then do not run in that session: turn the HTTP Hooks Gateway switch on, or copy them into your user settings (~/.claude/settings.json), where they run for every session.")
    // Pinned whole: a tail of it read as a sentence of its own once and said the opposite for a machine's tab.
    expect(scope).toContain('so is your user settings file. A session on this computer while the switch is off or the gateway is not running does not get this merge. The HTTP Hooks Gateway,')
    expect(k).toContain("On a machine you added where git is not installed, a Claude Code session started in a subfolder of a git checkout, or in a linked git worktree, does not get hooks from the checkout's own .claude/settings.local.json")
    for (const s of APP_KNOWLEDGE_SECTIONS) {
      expect(s.body, s.id).not.toMatch(/project's hooks are skipped when/i)
      expect(s.body, s.id).not.toMatch(/project's own hooks \([^)]*\) do not run there/i)
    }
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

  // 2.1.3-beta.31 (plan D9): a decision is never dropped.
  // The 2.1.1-beta.3 sentences (two minutes then not sent, 32 kept and the
  // rest dropped without a notice, a Codex decision dropped at its session's
  // end) are false now and are pinned absent; the new ones are pinned here.
  it('canvas decisions: the Feature Guide and the known issue say where each tab gets one, and that none is dropped', () => {
    const m = body('canvas-review-model')
    expect(m).toContain('In a Claude Code tab the session helper holds, the helper keeps the decision and hands it to the agent at the end of its turn.')
    expect(m).toContain('A decision is never dropped.')
    expect(m).toContain('its canvas_inbox tool')
    expect(m).not.toContain('the canvas says on that review that it was not sent')
    const k = body('known-issues')
    expect(k).not.toMatch(/A canvas verdict can still be missed while the agent is mid-answer/)
    expect(k).not.toMatch(/its own interface can swallow that line/)
    expect(k).not.toContain('A canvas verdict can reach the agent late, or not at all.')
    expect(k).not.toContain('only the latest 32 are kept, and the others are dropped without a notice.')
    expect(k).not.toContain("one already waiting for Codex's prompt when its session ends is dropped without that notice.")
    expect(k).toContain('A canvas decision can reach the agent later than the end of its turn.')
    expect(k).toContain('Every other tab gets it at the session\'s idle prompt instead')
    // 2.1.3-beta.31 lane L11 fix round 1: the note's advice works for a tab
    // the session helper holds, and changes nothing for any other tab here.
    expect(k).toContain('That works for a Claude Code tab the session helper holds; for any other tab on this computer it changes nothing in this release, and the decision still goes in at the idle prompt.')
    expect(k).toContain('What held four decisions at Claude Code\'s prompt on 6 December is not known yet')
    // 2.1.3-beta.37 (canvas decisions lane, recheck MAJOR): a session with no
    // turn events gets no turn's end, so nothing sends the line again there.
    expect(k).toContain('The exception is a Codex session that has sent no turn events (its hooks not trusted for the account, or the HTTP Hooks Gateway switch off): nothing sends the line again there, and the Agent Canvas says so; press Send again, or type it into the session yourself.')
    // 2.1.3-beta.37 (recheck round 4): a Codex session's wait holds the line until
    // the agent's turn ends, so text typed in its input box is not "as soon as
    // the prompt reads ready"; a Claude Code session's is.
    expect(k).toContain('the tab and the Agent Canvas say why. In a Claude Code session the line still goes in as soon as the prompt reads ready.')
    expect(k).toContain("In a Codex session that sends turn events the line is written again when the agent's turn ends, so text typed in its input box or a question on screen holds it until then: clear the input box or answer the question, then press Send again.")
    // 2.1.3-beta.37 (recheck round 5): a question that came up just after the
    // line was typed leaves it in the input box, and it is not written again.
    expect(k).toContain('If a question came up just after the line was typed, the line may still be in the input box, and it is not written again: send it or clear it in the session.')
    expect(k).not.toContain('say why, and the line still goes in as soon as the prompt reads ready')
    expect(k).toContain('say it in chat ("I approved version 4", or "I sent version 4 back, there are 3 notes")')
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

  it('Compact, model and effort: the screens on which nothing is typed, and vim mode in the Claude controls known issue', () => {
    expect(body('statusline')).toContain("or the screen is one the app does not recognise (for example an earlier Claude Code screen left above a shell, or vim mode's visual mode), nothing is typed")
    const k = body('known-issues')
    expect(k).toContain('A canvas decision waits in the same case; if the agent has not picked it up, say it in chat (see the canvas verdict entry above).')
    expect(k).toContain("If your own Claude Code settings hide vim mode's indicator, its VISUAL mode looks like the ready prompt too.")
    expect(k).toContain('Press i to go to INSERT mode first, or type the command yourself.')
  })

  it('the resume picker: a missing worktree folder, the folder it starts in, and short 8.3 names as a known issue with its workaround', () => {
    const k = body('known-issues')
    expect(k).toContain('or in any worktree (including the one the session last ran in) whose folder was not there when the session started, saying so if you pick one')
    expect(k).toContain('A conversation it does resume starts in the folder that was checked, also when the worktree is reached through a link).')
    expect(k).toContain('If the folder of the worktree the session last ran in is not there when the session starts, the session starts in its configured folder')
    // Owner question 17 (mandatory known issue), after the working folder entry it builds on.
    const short = 'On Windows, the resume picker cannot resume a conversation from a worktree that git lists with a short 8.3 folder name in its path (such as PROGRA~1).'
    expect(k).toContain(short)
    expect(k).toContain('Workaround: to avoid this for new conversations, add worktrees with their full folder names, as File Explorer shows them')
    const anchor = k.indexOf('On Windows, give a Claude config its working folder as Windows spells it.')
    expect(anchor).toBeGreaterThanOrEqual(0)
    expect(k.indexOf(short)).toBeGreaterThan(anchor)
    expect(all).not.toMatch(/this computer's own Claude Code sign-in/)
  })

  it('Windows launch: [ or ] in a path, node for the npm Claude Code, and a folder setup cannot save', () => {
    const k = body('known-issues')
    expect(k).toContain('On Windows, a folder path that holds [ or ] limits how a Claude Code session can start.')
    expect(k).toContain('Workaround: install Claude Code and Node.js in folders without [ or ]')
    expect(k).toContain('(such as node_modules\\.bin or .): a session that starts it looks for Node.js only in the folders PATH names by their full path.')
    expect(k).toContain('Setup can say a folder could not be saved. Check that the folder is a full path.')
    expect(k).toContain('type a network share with backslashes (\\\\server\\share), not forward slashes.')
    expect(k).toContain('If that file cannot be written, for example because the home folder is read-only or full, setup says the folder could not be saved. Workaround: free some space, or make the home folder writable, then press Continue again.')
    expect(body('providers')).toContain("Setup's first step saves two folders: the data directory and the resources directory.")
    expect(body('providers')).toContain('If either folder is empty, is not a full path, cannot be created or cannot be saved, setup stays on that step and says which folder could not be saved.')
    expect(all).not.toMatch(/\(on Windows\) its path cannot be saved in the registry/)
    expect(all).not.toMatch(/Setup can say a folder could not be saved on Windows\./)
  })

  it('a Claude Code version pinned in an older release: the Feature Guide and the known issue say the installed one starts, with the workaround', () => {
    expect(body('sessions')).toContain('A config set in an older release to a particular Claude Code version starts the installed Claude Code, as every other config does (see Known issues and workarounds).')
    expect(body('known-issues')).toContain('If a saved config was set, in an older release, to use a particular Claude Code version, that setting is no longer used')
    expect(body('known-issues')).toContain('Workaround: to run a particular Claude Code version, install that version yourself and make it the only Claude Code in the folders PATH names')
    expect(all).not.toMatch(/runs that version everywhere it starts/)
    expect(all).not.toMatch(/for an older Claude Code version the app keeps/)
  })

  it('the scripts folder: what the app will not run, and how to clear what sits in a script\'s place or the lib folder\'s', () => {
    const t = body('troubleshooting')
    expect(t).toContain("A new session opened without the resume list or the app's status line, or a Codex session had no hooks, and the log names a script file or folder. The app runs its status line, the resume list and a Codex session's hooks only from its own copy of each script")
    expect(t).toContain('the app never deletes what a folder holds.')
    expect(t).toContain('the app log says the scripts/lib folder is not a real folder.')
    expect(t).toContain('close the app, move that file or folder out of the scripts folder, and start the app again.')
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
    expect(body('providers')).toContain("Each must be a full path, for example one with a drive letter or a network share (\\\\server\\share) on Windows, or one starting with / on macOS and Linux.")
    expect(body('providers')).toContain("Windows saves the folders in the registry; macOS and Linux save them in the app's settings file in your home folder.")
    expect(body('providers')).toContain('Continue, the folder fields and Browse wait while the folders are being saved.')
  })

  it('the scripts folder known issues and the reviewer menu read as the app behaves', () => {
    for (const exact of [
      'Status line, resume list or Codex hooks missing when the resources folder is on a FAT drive or a network share that cannot keep file permissions. At each start the app makes the scripts folder inside your resources folder private to your account, and it runs session scripts only from there. A FAT or exFAT drive cannot keep those permissions, and some network shares cannot either. Then the app does not use its status line, the resume list or the Codex hooks, and sessions start without them. The app log has a line starting "[scripts] the scripts folder in the resources folder could not be made this user\'s alone". If the reason in that line is a time limit rather than the drive, restart the app first: the check runs again at each start. Workaround: choose a resources folder on a local drive that keeps file permissions (NTFS on Windows), for example one inside your user folder, then restart the app. On Windows, if the name of your user folder holds a character other than a plain English letter, a digit or ordinary punctuation, choose a folder outside it instead (see the entry above about such folder paths).',
      'A tab restored at start opened without the status line or the resume list. At each start the app checks its scripts folder before sessions use it, and a session that starts meanwhile waits up to 5 seconds for that check. On a slow or busy computer the check can take longer. A tab restored at start then runs that session without the app\'s status line, the resume list or the Codex hooks, and the app log has a line saying the scripts folder is still being checked. Workaround: restart the tab once the app has finished starting. If restarting the tab does not bring them back, restart the app.',
      "A resources folder chosen in the app's first-run setup gets its scripts folder checked, and the app's session scripts put in it, only at the app's next start. Until then, new sessions start without the app's status line, the resume list and the Codex hooks. Workaround: once setup is done, quit the app and start it again.",
    ]) expect(entries, exact.slice(0, 60)).toContain(exact)
    expect(body('code-review')).toContain("Choose it with Make reviewer in the account's menu, for a Codex or a Claude account, on the Accounts page.")
    expect(all).not.toMatch(/on a Claude account's row/)
  })

  it('the npm launcher resume through a link to a share, and a slow share at start, each with its workaround; the settings files the app no longer touches on a host are no issue', () => {
    for (const exact of [
      'On Windows, when the app manages your Claude accounts (see Multiple Claude accounts) and Claude Code is installed through npm (claude.cmd) or as claude.bat, the resume picker cannot resume a conversation from a worktree reached through a folder link (a symbolic link or a junction) to a network share: it starts nothing and says it cannot start Claude Code in a network folder through its npm launcher. Workaround: start the session again and begin a new conversation, reach the worktree through a mapped drive letter rather than a folder link, or install the native Claude Code.',
    ]) expect(entries, exact.slice(0, 60)).toContain(exact)
    expect(all).not.toContain('If your user settings on an SSH host (~/.claude/settings.json) still hold entries')
    expect(all).not.toContain("could not change Claude Code's config file (~/.claude.json) in place")
    expect(body('known-issues')).toContain('A worktree folder on a network share that answers too slowly while the session starts can be treated the same way: resuming there is refused and the session says to start it again, which works once the share answers in time.')
  })

  // A share that keeps file permissions works as a resources folder, so the
  // scripts folder entry and the README say only that a share which cannot
  // keep them fails, as the share entries in Known issues already do.
  it('a resources folder on a network share is said to fail only when the share cannot keep file permissions', () => {
    const root = path.resolve(__dirname, '..', '..', '..')
    const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8')
    expect(readme).toContain('| **Resources folder** | On a drive that keeps file permissions (NTFS on Windows), not a FAT or exFAT drive or a network share that does not keep them; otherwise the app\'s status line, the resume list and the Codex hooks are not used |')
    expect(readme).not.toMatch(/not a network share or a FAT or exFAT drive/)
    expect(all).not.toMatch(/A network share, or a FAT or exFAT drive, cannot keep those permissions\./)
    expect(all).not.toMatch(/missing when the resources folder is on a network share or a FAT drive\./)
    expect(body('known-issues')).toContain('A resources folder on a network share that cannot be made owner-only is refused the same way.')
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
    expect(cr).toContain("Left unset, a Codex review runs on the reviewer account's default Codex model, as before, at medium effort.")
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

// VM row 4.10 (2.1.1-beta.3 qualification): on Windows, a data or resources
// folder whose full path holds a character outside plain English letters,
// digits and ordinary punctuation is not found at start, and the app starts
// without what it holds. Until the fix ships, the known issue says who is hit
// (the default folders too, under a user folder with such a name), what they
// see, and the way out, in the words the app and the installer show. The
// entry is pinned whole, so any change to it is made here on purpose too.
describe('known issue: a Windows data or resources folder path outside plain English letters (VM row 4.10)', () => {
  const root = path.resolve(__dirname, '..', '..', '..')
  const read = (...p: string[]) => fs.readFileSync(path.join(root, ...p), 'utf8')
  const k = () => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body
  const ENTRY = "On Windows, the app does not find its data or resources folder when the full path of that folder holds a character other than a plain English letter, a digit or ordinary punctuation, such as an accented letter (an e with an acute accent, for example), a curly apostrophe, or Chinese or Japanese characters. That includes the default folders, which the installer puts inside your Windows user folder, when the name of that folder (usually your Windows user name) holds such a character. macOS and Linux are not affected. It happens at every start. The app does not ask for its folders again, but your saved configs, accounts and sessions can look missing: the app either says Your configuration could not be loaded or starts as if it were new, and it can show the Claude CLI Setup screen and the onboarding pages that follow setup on a new install. Everything in the folder you chose is still there, and setting the app up again while it starts this way does not bring it back. Workaround: note the version that Settings, About shows, then close the app and make a new folder whose full path holds only plain English letters, digits, spaces, dots, hyphens and underscores, on this computer's own disk (not a USB drive, a FAT or exFAT drive or a network share). If the name of your Windows user folder holds none of those other characters, a folder inside it will do; if it holds one, make the new folder outside it, for example a folder named AICC-data at the top of your C: drive. Move what is inside the affected folder into the new one (with the default folders, what is inside the data folder, which holds the resources folder); the app does not move anything for you. Then download the installer for that version, or a newer one, from the Releases page on GitHub (the release marked Latest there can be older than yours), run it, and on its Data folder and Resources folder pages choose the folders in their new place. This is being fixed in a later release."
  // The paragraph as Known issues and workarounds holds it, found by its
  // opening words, so the cases after the first read the text the app ships
  // and not ENTRY: they still hold if the exact match is ever loosened.
  const para = () => {
    const p = k().split('\n').find((x) => x.startsWith('On Windows, the app does not find its data or resources folder '))
    expect(p, 'the entry is in Known issues and workarounds').toBeDefined()
    return p!
  }
  // The body of one NSIS Function, up to its FunctionEnd.
  const nsisFunction = (nsh: string, name: string) => {
    const from = nsh.indexOf(`\nFunction ${name}\n`)
    expect(from, `Function ${name} is in the installer script`).toBeGreaterThan(-1)
    return nsh.slice(from, nsh.indexOf('\nFunctionEnd', from))
  }

  it('is one known-issues paragraph, read exactly as written, in plain ASCII, right after the entry for a folder setup cannot save', () => {
    const paras = k().split('\n')
    const at = paras.indexOf(ENTRY)
    expect(at, 'the entry is in Known issues and workarounds').toBeGreaterThan(-1)
    expect(paras[at - 1]).toBe('')
    expect(paras[at - 2]).toMatch(/^Setup can say a folder could not be saved\./)
    expect(ENTRY).toMatch(/^[\x20-\x7E]+$/)
  })

  it('names the notice, the setup screen, the version to download and the installer pages by the words the app and the installer show', () => {
    const p = para()
    expect(p).toContain('the app either says Your configuration could not be loaded or starts as if it were new')
    expect(read('src', 'renderer', 'components', 'ConfigLoadFailedNotice.tsx')).toContain('>Your configuration could not be loaded<')
    expect(p).toContain('it can show the Claude CLI Setup screen')
    expect(read('src', 'renderer', 'components', 'SetupDialog.tsx')).toContain('title="Claude CLI Setup"')
    const settings = read('src', 'renderer', 'components', 'SettingsPage.tsx')
    expect(settings).toContain("{ id: 'about', label: 'About' }")
    expect(settings).toContain('<span className="text-sm text-text">Version</span>')
    const nsh = read('build', 'installer.nsh').replace(/\r\n/g, '\n')
    expect(nsh).toContain('MUI_HEADER_TEXT "Data folder"')
    expect(nsh).toContain('MUI_HEADER_TEXT "Resources folder"')
    // Both pages show on every run of the installer by hand, an install over
    // the same version included. Each skips itself only for an update the app
    // started (--ccc-update, recorded by preInit as $cccIsUpdated) whose folder
    // is already recorded: its one Abort sits under that answer, ahead of
    // anything the page draws, and nothing a person starts Setup with reaches it.
    expect(nsh).toContain('\nPage custom DataDirPage DataDirPageLeave\n')
    expect(nsh).toContain('\nPage custom ResourcesDirPage ResourcesDirPageLeave\n')
    for (const page of ['DataDirPage', 'ResourcesDirPage']) {
      const body = nsisFunction(nsh, page)
      expect(body.match(/\bAbort\b/g), page).toHaveLength(1)
      expect(body, page).toMatch(/\$\{If\} \$cccIsUpdated == 1\n[^\n]*ReadUserPath[^\n]*\n[^\n]*\$\{If\} \$1 != ""\n\s*Abort\n/)
      expect(body.indexOf('Abort'), page).toBeLessThan(body.indexOf('nsDialogs::Create'))
    }
    // The installer's fresh-install defaults sit in the user's own local app
    // data folder, which is why the default folders are named as affected.
    expect(nsh).toContain('StrCpy $1 "$LOCALAPPDATA\\AI Code Conductor"')
    expect(nsh).toContain('StrCpy $1 "$LOCALAPPDATA\\AI Code Conductor\\resources"')
  })

  // What a start into an empty folder can show: the setup screen for Claude
  // Code, then the onboarding pages (the guide's own name for them). Not the
  // setup's first page (its folder step, which does not come back), and not
  // the Welcome tour, which opens only when asked for.
  it('says the onboarding pages can show, by the name the guide gives them, and not a welcome page or the Welcome tour', () => {
    const p = para()
    expect(p).toContain('it can show the Claude CLI Setup screen and the onboarding pages that follow setup on a new install')
    expect(p).not.toMatch(/welcome (page|tour)/i)
    expect(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'troubleshooting')!.body).toContain('(the onboarding pages, ')
  })

  // The workaround closes the app, so the version is read from it first.
  it('has the version read in Settings, About before the app is closed, and the installer downloaded for that version', () => {
    const p = para()
    const w = p.slice(p.indexOf('Workaround: '))
    expect(w).toMatch(/^Workaround: note the version that Settings, About shows, then close the app and make a new folder /)
    expect(w).toContain('Then download the installer for that version, or a newer one, from the Releases page on GitHub')
    expect(w.match(/Settings, About/g)).toHaveLength(1)
  })

  // Who is hit is decided by the name of the user FOLDER, and the workaround
  // decides where the new folder goes by that same name: a Windows user
  // renamed later keeps the old folder name, and with a Microsoft sign-in the
  // folder is named from the email address, so the two names can differ.
  it('decides where the new folder goes by the name of the Windows user folder, the same name that sets the issue off', () => {
    const p = para()
    expect(p).toContain('when the name of that folder (usually your Windows user name) holds such a character')
    expect(p).toContain('If the name of your Windows user folder holds none of those other characters, a folder inside it will do; if it holds one, make the new folder outside it, ')
    expect(p).not.toMatch(/If your Windows user name holds/)
  })

  it("puts the new folder on this computer's own disk, as the entries for the scripts folder and the sign-in folders need", () => {
    expect(para()).toContain("on this computer's own disk (not a USB drive, a FAT or exFAT drive or a network share)")
    expect(k()).toContain('A FAT or exFAT drive cannot keep those permissions, and some network shares cannot either.')
    expect(k()).toContain('A resources folder on a network share that cannot be made owner-only is refused the same way.')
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

  it('Known issues has the GPT-5.5 retirement, read exactly as written, in plain ASCII, after the Codex on another machine entry', () => {
    const paras = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body.split('\n')
    const at = paras.indexOf(ENTRY)
    expect(at, 'the entry is in Known issues and workarounds').toBeGreaterThan(-1)
    expect(ENTRY).toMatch(/^[\x20-\x7E]+$/)
    expect(paras[at - 1]).toBe('')
    // 2.1.3-beta.25 plan phase 2: the entry that said Codex does not run over SSH now says what Codex on another machine has yet.
    expect(paras[at - 2]).toMatch(/^Codex on another machine \(preview\): /)
  })

  it('names models and a choice the Codex picker offers, under the labels it shows, GPT-5.5 still among them', () => {
    const labels = codexModelOptions(registryJson as unknown as ModelRegistry).map((o) => o.label)
    for (const l of ['GPT-6-Sol', 'GPT-6-Luna', 'GPT-5.5', 'Default: follows Codex']) expect(labels, l).toContain(l)
  })

  // Lane review (MINOR): OpenAI's page names GPT-6-Sol for Plus, Pro, Business,
  // Enterprise and Edu "when available", and GPT-6-Luna for Free and Go only
  // "in the desktop app when available". The known issue says no more than the
  // page: Sol keeps its qualifier, and Luna is not offered as a pick for the
  // Codex this app runs.
  it('the known issue keeps the page\'s "when available" on GPT-6-Sol and does not offer GPT-6-Luna, which the page names only for its desktop app', () => {
    const para = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body.split('\n').find((p) => p.startsWith('GPT-5.5 retires from Codex'))!
    expect(para).toContain('GPT-6-Sol, which OpenAI names as the replacement on Plus, Pro, Business, Enterprise and Edu plans when available')
    expect(para).not.toContain('GPT-6-Luna')
    expect(para).toContain('pick a model your account offers')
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

  it('has a Known issues entry with a workaround for each issue new in the stable text', () => {
    // The two update-check issues of 2.1.1 (Up to date after the move, and Up
    // to date when GitHub cannot be reached) are fixed in 2.1.3-beta.36: a
    // check reads the old name through GitHub's redirect, and a check that
    // could not ask says Couldn't check. The entry, which Ask Conductor reads
    // today, says what the app does now; the 2.1.1 rows above stay as history.
    const update = paraStarting('Check for Updates says Up to date only when GitHub answered.')
    expect(update).toBeDefined()
    expect(update).toContain("it says Couldn't check, with the reason in a word or two.")
    expect(update).toContain('Workaround: check again later, or press Releases beside it to see the newest release on the Releases page on GitHub.')
    expect(update).not.toContain('restart the app once while online')
    expect(update).not.toContain('also says Up to date when it cannot reach GitHub')
    const mac = paraStarting('A Mac on 2.1.0 is not offered 2.1.1 in the app')
    expect(mac).toBeDefined()
    expect(mac).toContain('On macOS 12, stay on 2.1.0.')
    const codex210 = paraStarting('If you used Codex in 2.1.0, add your Codex account once in the app.')
    expect(codex210).toBeDefined()
    expect(codex210).toContain('Workaround: choose Yes, set up Codex on that page')
    expect(paraStarting('This release is tested with Codex up to version')).toContain('Workaround, if anything misbehaves with it: install Codex')
  })

  it('the FAT or share entry does not send a user whose user folder name is affected into that folder', () => {
    const k = knownIssues()
    const fat = k.indexOf('Status line, resume list or Codex hooks missing when the resources folder is on a FAT drive')
    const nonAscii = k.indexOf('On Windows, the app does not find its data or resources folder when the full path of that folder holds')
    expect(fat).toBeGreaterThan(-1)
    expect(nonAscii).toBeGreaterThan(-1)
    // "the entry above" in the FAT or share entry points at the non-ASCII one.
    expect(nonAscii).toBeLessThan(fat)
    expect(paraStarting('Status line, resume list or Codex hooks missing when the resources folder is on a FAT drive')).toContain('choose a folder outside it instead (see the entry above about such folder paths)')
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
    expect(paraStarting('On Windows, the app does not find its data or resources folder')).toContain(disk)
  })

  it('the 2.1.0 Codex line says to turn Codex on before Add Codex account, which only shows while Codex is on', () => {
    const step = 'turn Codex on and choose Add Codex account in Settings, Accounts'
    const row = rows().find((d) => d.startsWith('Known issue: if you used Codex in 2.1.0'))
    expect(row).toContain(`or later ${step}.`)
    // The guide says where Add account is now;
    // the 2.1.1 release note keeps its words.
    expect(paraStarting('If you used Codex in 2.1.0, add your Codex account once in the app.')).toContain('or later turn Codex on in Settings, Accounts and choose Add account on the Accounts page.')
  })

  // 2.1.3-beta.37 (SENTVER, the owner's call of 13 Dec): Codex is judged as
  // Claude Code is, by a minimum alone, so a newer Codex raises no notice of
  // its own: the Providers card reads ready and Set up Codex Version
  // supported, and the entry says only what Sentinel's version check shows.
  // The 2.1.1 row is history and keeps its words.
  it('the newer-Codex entry says it runs with no notice, as a newer Claude Code does, and what Sentinel\'s version check reads', () => {
    const src = (...p: string[]) => fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', ...p), 'utf8')
    const section = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
    expect(src('renderer', 'stores', 'providerAccountsStore.ts')).not.toContain('is newer than the versions this app was tested with')
    expect(src('renderer', 'onboarding', 'CodexSetupStep.tsx')).not.toContain('Newer than the versions this app was tested with')
    // The words that said otherwise elsewhere (review round): the user guide,
    // the npm update recipe's note and a header comment.
    const guide = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'docs', 'USER_GUIDE.md'), 'utf8')
    expect(guide).not.toContain('still runs, with a note saying so')
    expect(guide).toContain('(0.177.1) runs with no notice')
    // The README's requirements row says the same (2.1.3-beta.37 merge check).
    const readme = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'README.md'), 'utf8')
    expect(readme).not.toContain('a newer one still runs, with a notice')
    expect(readme).toContain("tested up to 0.177.1 (a newer one runs with no notice; Sentinel's Codex row shows the version found against the newest tested)")
    expect(src('main', 'providers', 'codex', 'install-recipes.ts')).not.toContain('checked against the tested range afterwards')
    expect(src('main', 'ipc', 'program-update-handlers.ts')).not.toContain('as the supported range warns at launch')
    const row = rows().find((d) => d.startsWith('Known issue: with a Codex newer than'))
    expect(row).toContain('the Providers card in Settings, Accounts, the Set up Codex page and Sentinel (when it is on) show a notice.')
    expect(row).toContain('; in PowerShell on Windows, npm.cmd install -g @openai/codex@')
    const entry = paraStarting('This release is tested with Codex up to version')
    expect(entry).toContain("A newer Codex runs with no notice, as a newer Claude Code does; Sentinel (when it is on) shows it in Codex's row, whose version check reads newer, or untested until Sentinel has checked that version.")
    expect(entry).not.toMatch(/Providers card|Set up Codex|will still be used/)
    expect(entry).toContain("A closed Codex account's line on the Accounts page then shows its last reading (see the entry below on a closed account's allowance).")
    expect(section('sentinel')).toContain('A newer version of either assistant raises no finding by itself: the analysis of its release notes says whether it breaks anything. A Codex older than the app supports is a breaking finding (Codex sessions will not start with it); it closes once Codex is updated and Sentinel checks again.')
    expect(section('sentinel')).not.toContain('newer than it was tested with')
    expect(section('providers')).toContain('Codex needs version 0.153.4 or newer. ')
    expect(section('providers')).not.toContain('with a note saying so')
    const k = knownIssues()
    expect(k.indexOf("If Codex cannot check a closed account's allowance")).toBeGreaterThan(k.indexOf('This release is tested with Codex up to version'))
    expect(row).toContain('such as GPT-6.1-Sol, and Sentinel then says it is not in the model picker: choose Default: follows Codex in the config')
    // An earlier fix put GPT-6.1-Sol in the picker, so the entry names no
    // example any more; the 2.1.1 row above is history and keeps it. From
    // the model-list fix the picker lists the installed Codex's own models, so
    // a newer Codex's model is no longer missing from it.
    expect(entry).toContain("A model a newer Codex adds shows up in the model picker by itself: the picker lists the installed Codex's own models.")
    expect(entry).not.toContain('Sentinel then says that model is not in the picker')
    const models = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'renderer', 'codex-models.ts'), 'utf8')
    expect(models).toContain("label: 'Default: follows Codex'")
    const vision = paraStarting('After an in-app update on Windows (from 2.1.0, or from 2.1.1-beta.1 to beta.3),')
    expect(vision).toContain("Vision's browser may not start, and the app's log says its debug port 9222 is in use.")
    expect(vision).toContain('Workaround: sign out of Windows and back in, or restart the computer; Vision then starts as usual.')
    expect(k.indexOf('After an in-app update on Windows (from 2.1.0')).toBeGreaterThan(k.indexOf('Vision works in one copy of the app at a time'))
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

  it('the Codex lines say Codex is local only, and that a Claude session could already ask for a Codex review in 2.1.0', () => {
    expect(rows()[0]).toMatch(/^Codex is a full assistant beside Claude Code/)
    expect(rows()[0]).toContain('Codex sessions and reviews run on this computer only, not over SSH.')
    // 2.1.3-beta.25 plan phase 2: the known issue now says what Codex on another machine has yet (the 2.1.1 entry is history, unchanged).
    expect(paraStarting('Codex on another machine (preview): ')).toBeDefined()
    expect(paraStarting('Codex does not run over SSH in this release.')).toBeUndefined()
    expect(rows().find((d) => d.startsWith('Code review now works both ways:'))).toContain('a Codex session can ask for a Claude review, as a Claude session already could for a Codex review')
  })
})

// 2.1.3-beta.39: persistence is the session helper's, not tmux's, and a host it has no build for starts nothing and says No helper build.
// So the 2.1.3-beta.5 entry about a host with no tmux copy to fetch is gone.
it('no issue says a 32-bit ARM or FreeBSD host runs an SSH Persistent session without tmux', () => {
  const k = APP_KNOWLEDGE_SECTIONS.find((x) => x.id === 'known-issues')!.body
  expect(k).not.toContain('without tmux persistence')
  expect(APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')).toContain('No helper build')
})

// What a user of a host with no helper build finds in the guide: the two systems named, what the tab and Add say, and a way round.
it('a known issue names a FreeBSD host and a 32-bit Arm Linux machine, what Add and the tab say, and a workaround', () => {
  const issue = APP_KNOWLEDGE_SECTIONS.find((x) => x.id === 'known-issues')!.body.split(/\r?\n\r?\n/).find((p) => p.includes('a FreeBSD or another BSD host or a 32-bit Arm Linux machine'))!
  expect(issue).toBeDefined()
  expect(issue).toContain('cannot be added on the Machines page')
  expect(issue).toContain('Add says what system and architecture it is and lists the machines this build adds')
  expect(issue).toContain('its tab says Needs helper, with Install')
  expect(issue).toContain('says No helper build instead')
  expect(issue).toContain('Workaround: ')
  expect(issue).toContain('a Terminal only config on This computer and set its Command (More, Startup) to ssh user@host')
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

// A Restart under tmux whose End the machine did not answer leaves the old session on the machine; the known issue says so and how to end it.
it('the Under tmux known issue says a Restart can leave the old session on the machine, and how to end it there', () => {
  const issue = APP_KNOWLEDGE_SECTIONS.find((x) => x.id === 'known-issues')!.body.split(/\r?\n\r?\n/).find((p) => p.includes('a tab attached to its session under tmux'))!
  expect(issue).toContain('If the machine does not answer when a Restart asks tmux to end the old session, the new session starts all the same and the old one is left running on the machine, with nothing in the app that lists it')
  expect(issue).toContain('tmux ls lists it with a name that starts ccc-')
  expect(issue).toContain('tmux kill-session -t followed by that name ends it')
})

// 2.1.3-beta.6 user-facing sweep: the Machines page and the session helper
// (#693, #697) and Codex resume by real folder (#696), said where a user looks,
// so a later edit cannot drop them silently.
describe('the 2.1.3-beta.6 sweep', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
  const tip = (id: string) => TIPS_LIBRARY.find((t) => t.id === id)!.variants.primary.body
  const card = (id: string) => (trainingSteps.find((s) => s.id === id)!.highlights ?? []).join('\n')
  const entry = changelog.find((e) => e.version === '2.1.3-beta.6')!

  it('the known issues cover a terminal that starts the usual way, a Failed helper and the folder an uninstall leaves', () => {
    const k = body('known-issues')
    expect(k).toContain('two variables whose names differ only in capitals')
    expect(k).toContain('(more than 1024 variables, a name over 255 characters, or a value over 32767 characters)')
    // 2.1.3-beta.33 (lane V3): Services is a part of the title bar's first group, not a pill of its own.
    expect(k).toContain('the Machines page can read Failed, with the reason, and Services in the title bar then reads Down, in red')
    expect(k).toContain('or that it failed its own self-test')
    // 2.1.3-beta.32 (lane L10 pass 2): the Services overlay v3 draws This computer's helper as a card that reads failed or not installed, and off.
    expect(k).toContain("and This computer's card in the Services overlay reads failed, with the same reason")
    expect(k).toContain('press Run self-test on the Machines page to test it again')
    expect(k).toContain("leaves the session helper's own folder")
    expect(k).toContain('delete only that helper folder. Leave the AI Code Conductor folder around it in place')
  })

  it('the Services section says This computer\'s card reads failed or not installed and turns the pill Down', () => {
    const s = body('services')
    expect(s).toContain('Session helper')
    // 2.1.3-beta.32 (lane L10 pass 2): the Services overlay v3 draws This computer's helper as a card that reads failed or not installed, and off.
    expect(s).toContain('it reads failed or not installed, with the reason, while the helper has failed or is not installed, and Services in the title bar then reads Down')
    expect(s).not.toContain('holder')
  })

  it('the Machines section says which terminals start inside the helper and which never do', () => {
    const m = body('machines')
    // Command buttons v1 (ADR-040): This computer's partner of a session on another machine is a plain shell here, so it starts inside the helper too.
    expect(m).toContain('a Terminal only tab on this computer, the partner terminal beside a session on this computer, and This computer\'s partner terminal beside a session on another machine start inside the session helper')
    expect(m).toContain('SSH sessions and the partner terminal on their machine, a terminal run as administrator')
    expect(m).toContain("Where Windows keeps the session helper inside the app's own job")
  })

  it('the Codex section says a conversation in a linked folder resumes by the folder the link leads to', () => {
    expect(body('codex')).toContain('reached through a link (a symbolic link, or a junction on Windows) counts as the folder the link leads to')
  })

  it('the tips name the Session helper card and what the setting does', () => {
    // 2.1.3-beta.32 (lane L10 pass 2): the overlay v3 lists the helpers under Session helpers, a card for each machine.
    expect(tip('tip.services-panel')).toContain('under **Session helpers** a card for the session helper on each machine')
    expect(tip('tip.services-panel')).not.toContain('holder')
    expect(tip('tip.machines-page')).toContain('Terminal only tabs and partner terminals on this computer then keep running if the app crashes on Windows')
  })

  it('the Settings and Combined Mode cards name the setting', () => {
    expect(card('settings')).toContain('Plain terminals through the session helper')
    expect(card('settings')).toContain('local Terminal only tabs and local partner terminals')
    expect(card('combined-mode')).toContain('Plain terminals through the session helper')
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

  it('the known issues cover a held session after a crash, the Windows whole-tree end, and what an uninstall now removes', () => {
    const k = body('known-issues')
    // 2.1.3-beta.38 (RECP3 PR 2): on Windows such a session outlives a crash
    // now; the entry says what still ends one, and a Mac or Linux as before.
    expect(k).toContain('On a Mac or Linux such a session does not outlive a crash yet')
    expect(k).toContain('the session the helper held is ended and its tab resumes the conversation')
    expect(k).toContain('The tab then says why in one line and starts nothing')
    expect(k).toContain('end that session on the Machines page first and then restart the tab')
    expect(k).toContain('ending such a session ends every program it started, even one it opened in a window of its own')
    expect(k).toContain('Workaround: start a program that must keep running in a terminal outside that session')
    expect(k).toContain('Removing the app on a Mac or Linux leaves the session helper\'s own folder')
    expect(k).toContain('Uninstalling on Windows now ends the terminals and sessions the helper still holds for you and removes that folder')
    // 2.1.3-beta.38 (RECP3 PR 2): on Windows a held session outlives a
    // crash as a held plain terminal does, so the entry no longer sets them apart.
    expect(k).toContain('a Claude Code or Codex session the helper holds outlives a crash, or the app being ended in Task Manager')
    expect(k).not.toContain('unlike a plain terminal the helper holds on Windows')
    expect(k).toContain('an update keeps it')
    expect(k).not.toContain('Uninstalling or removing the app leaves')
  })

  it('the Services section counts the held sessions and names both switches', () => {
    const s = body('services')
    // 2.1.3-beta.32 (lane L10 pass 2): the Services overlay v3 draws This computer's helper as a card that reads failed or not installed, and off.
    expect(s).toContain('Claude Code and Codex sessions included, and reads off while both session helper switches are off and it holds nothing')
    expect(s).toContain(AGENT_SWITCH)
    expect(s).not.toContain('holder')
  })

  it('the Machines section names both switches, the agent rows and their End, and no longer says agents never start through it', () => {
    const m = body('machines')
    expect(m).toContain(AGENT_SWITCH)
    expect(m).toContain('either one switches the session helper on')
    expect(m).toContain('Claude Code and Codex sessions have their own setting, below.')
    expect(m).toContain('A Claude Code or Codex session has End and no Re-attach')
    expect(m).toContain('reads No tab, ending')
    expect(m).toContain('also ends every program it started, even one it opened in a window of its own')
    expect(m).not.toContain('Claude Code sessions, Codex sessions, SSH sessions')
    expect(body('pages')).toContain('and the Claude Code and Codex sessions it holds, each with End')
  })

  it('the installer paragraph says the uninstaller removes the helper folder and the pages share one look', () => {
    const p = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).find((b) => b.includes('On Windows the installer opens with a Welcome page'))!
    // 2.1.3-beta.18 section 7.1: the uninstall also removes the Codex pick folders.
    expect(p).toContain("removes the session helper's own folder, with its copies and records, and the folders a Codex session's resume list left in your temp folder when that temp folder is inside your user folder; an update leaves all of them in place")
    expect(p).toContain('Every page of the installer and the uninstaller has the same light look')
  })

  it('a tip for the new switch, and the Machines tip names both switches', () => {
    const t = tipOf('tip.agent-sessions-helper')
    expect(t.variants.primary.shortText.length).toBeLessThan(60)
    expect(t.variants.primary.actionTarget).toBe('settings')
    expect(t.variants.primary.body).toContain(`**Settings, General, Terminal, ${AGENT_SWITCH}**`)
    // 2.1.3-beta.38 (RECP3 PR 3): on by default, and an off stays off.
    expect(t.variants.primary.body).toContain('**On by default** from 2.1.3-beta.38')
    expect(t.variants.primary.body).not.toContain('**off by default**')
    // 2.1.3-beta.38 (RECP3 PR 2): ended after a crash on a Mac or Linux only.
    expect(t.variants.primary.body).toContain('On a Mac or Linux it is ended after a crash and its tab resumes the conversation.')
    expect(t.provider).toBeUndefined()
    expect(`${t.variants.primary.title} ${t.variants.primary.body}`).not.toMatch(/—/)
    expect(tipOf('tip.machines-page').variants.primary.body).toContain(`**${AGENT_SWITCH}**`)
  })

  it('the Settings and Machines cards name the new switch; Combined Mode points to it without naming a provider', () => {
    expect((step('settings').highlights ?? []).join('\n')).toContain(`**${AGENT_SWITCH}**`)
    // Combined Mode reads the same for either assistant (feature-guide-provider-filter), so it says where the switch is, not its name.
    expect((step('combined-mode').highlights ?? []).join('\n')).toContain("The assistant's own session has a switch of its own, just below it in Settings, General")
    const machines = step('machines')
    expect(machines.summary).toContain(`**${AGENT_SWITCH}**`)
    expect(machines.howToTrigger!.map((h) => h.value)).toContain(`Settings -> General -> ${AGENT_SWITCH}`)
    expect(machines.bullets.join('\n')).toContain(`**${AGENT_SWITCH}**`)
  })

  it('the README names the new switch next to the plain-terminal one', () => {
    const readme = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'README.md'), 'utf8')
    const line = readme.split('\n').find((l) => l.startsWith('- **Machines and the session helper**'))!
    expect(line).toContain('Plain terminals through the session helper')
    expect(line).toContain(AGENT_SWITCH)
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
    expect(p).toContain('If your own copy of AI Code Conductor is still running from the folder being installed, the installer asks it to close')
    expect(p).toContain("while the app shows its save dialog, the installer waits, so answer the dialog, and choose Retry if the installer's box is showing")
  })

  it('the Machines section says an update with Save sessions keeps held terminals on Windows, and what still ends them', () => {
    const m = body('machines')
    // 2.1.3-beta.32 (lane L10): the update dialog's buttons are Keep running and Close all (lane L15)
    expect(m).toContain('On Windows an app update keeps them when you choose Keep running on the update dialog')
    expect(m).toContain('or lists it on this page if no tab shows it, as after a crash. Close all ends them.')
    expect(m).toContain('The new version has the same two minutes, counted from when the old one closed')
    expect(m).toContain('Re-attach is refused and says the app is being updated')
    expect(m).toContain('On a Mac or Linux an update still ends them')
    // 2.1.3-beta.17 B1: kept through an update only on Windows, behind the agent sessions' setting.
    expect(m).toContain('Claude Code and Codex sessions are kept through an update only on Windows, with Claude Code and Codex sessions through the session helper on (below); any other one is not kept, and its tab resumes the conversation.')
    expect(m).toContain('why a held terminal can still end during an update')
  })

  it('the Machines section says a held Claude Code or Codex session sends its hooks through the helper, PreToolUse included, off by default', () => {
    const m = body('machines')
    // 2.1.3-beta.18 section 5: a held Codex session's hooks go through its holder too.
    expect(m).toContain('a Claude Code or Codex session the helper holds sends its hook events to the app through the session helper')
    expect(m).toContain('through the session helper, the check before each tool runs (PreToolUse) included')
    expect(m).not.toContain('still goes to the HTTP Hooks Gateway')
    expect(m).not.toContain('a Codex session sends its hooks as it did')
    // The update gap: a held Codex session's events wait in the helper; one a beta.17 or earlier started does not.
    expect(m).toContain("A Codex session's hook events made during the update wait in the session helper and reach the app when the new version starts, as a Claude Code session's do.")
    expect(m).toContain('A Codex session that 2.1.3-beta.17 or earlier started still sends them the old way, at the update from that version and at any later update it is kept through')
    expect(m).toContain('may leave its tab unmarked. Open the tab to see it.')
    // It names its own setting: the HTTP Hooks Gateway just before it is on by default.
    expect(m).toContain('With Claude Code and Codex sessions through the session helper off (it is on by default from 2.1.3-beta.38), every session sends its hooks to the gateway as before')
    expect(m).not.toContain('With the setting off, which is the default')
  })

  it('a known issue says the two minutes run through the installer, with its workaround', () => {
    const k = body('known-issues')
    expect(k).toContain("The installer's pages count toward those two minutes, so a held terminal ends if the installer is left open longer")
    // 2.1.3-beta.32 (lane L10): the update dialog's buttons are Keep running and Close all (lane L15)
    expect(k).toContain("Workaround: after you choose Keep running, finish the installer's pages promptly, within two minutes")
    // An older version's update ended only the terminals the app was attached to (#717).
    expect(k).toContain("An update from 2.1.3-beta.7 or earlier runs that version's own update, which still ends the held terminals open in tabs, as before")
    expect(k).not.toContain('which still ends every held terminal')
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
    // The update dialog's button is "Save sessions", so no surface calls it "Save".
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

  it('a Windows tip for Save sessions at an update, and the cards, the Settings note and the README say it', () => {
    const t = tipOf('tip.update-keeps-terminals')
    expect(t.platforms).toEqual(['win32'])
    expect(t.provider).toBeUndefined()
    expect(t.variants.primary.shortText.length).toBeLessThan(60)
    expect(t.variants.primary.actionTarget).toBe('settings')
    expect(t.variants.primary.body).toContain(`**${PLAIN_SWITCH}**`)
    // 2.1.3-beta.32 (lane L10): the update dialog's buttons are Keep running and Close all (lane L15)
    expect(t.variants.primary.shortText).toContain('Keep running')
    expect(t.variants.primary.body).toContain('choose **Keep running** when the app asks before an update')
    expect(t.variants.primary.body).toContain('Finish the installer within **two minutes**')
    // 2.1.3-beta.32 (lane L10): the update dialog's buttons are Keep running and Close all (lane L15)
    expect(t.variants.primary.body).toContain('**Close all** ends them instead')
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
    expect(t.variants.primary.body).toContain('a Claude Code or Codex session is kept too, and waits **30 minutes** for the new version: the new version reopens your tabs by itself, with nothing asked, once the pages that decide how a session starts are done (the release notes come after the sessions are back), and each tab shows the same session, on the same account, with no resume, however long those pages stay open.')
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
    const settingsPage = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'renderer', 'components', 'SettingsPage.tsx'), 'utf8')
    expect(settingsPage).toContain('On Windows they also keep running through an app update when you choose Save sessions, if the new version opens within two minutes.')
    // The update dialog's button is named exactly, as every other surface names it.
    const dialog = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'renderer', 'components', 'CloseDialog.tsx'), 'utf8')
    expect(dialog).toContain('>Save sessions</DialogButton>')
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

  it('the Feature Guide and the README say what the dialog says, and that an update with Save sessions asks nothing', () => {
    const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body
    const sessions = body('sessions')
    // 2.1.3-beta.32 (lane L10): the update dialog's buttons are Keep running and Close all (lane L15)
    expect(sessions).toContain('Closing or updating with sessions open. The app asks first, under Close the app, or Update and restart for an update: a chip for each running session (its assistant\'s logo, its name and its machine\'s own name; counts by assistant and by machine when there are many), how many run and how many are kept, and Keep running, Close all and Cancel.')
    expect(sessions).toContain('At a quit, with Keep running, the Claude Code and Codex sessions stop and pick up their conversations at the next launch, except over SSH: an SSH Persistent session keeps running on its host and reconnects, and another SSH session stops and starts again then.')
    expect(sessions).toContain('keep running through the update and come back in the same tabs (on Windows, the sessions the session helper holds, with Plain terminals through the session helper or Claude Code and Codex sessions through the session helper on)')
    expect(sessions).toContain('the other Claude Code and Codex tabs on this computer restart and pick up their conversations')
    // 2.1.3-beta.32 (lane L10): the update dialog's buttons are Keep running and Close all (lane L15)
    expect(sessions).toContain('A tab that reads Not started (its provider is off, or its start was refused) runs nothing: it comes back as it is, at an update and at a quit alike, and Close all has nothing to end in it.')
    // Fix round 4: only a transient tab is never saved (a local sign-in tab
    // from Add account or Sign in again is saved, as a Terminal only tab).
    expect(sessions).toContain('A tab the app opened to sign in on a machine you added, or to install or update a program, is never saved: it closes and does not come back.')
    expect(sessions).not.toMatch(/sign-in or install tab/)
    // Fix round 4: an update made with the resume prompt unanswered saves the
    // tabs it offers unmarked, so the next start asks.
    expect(sessions).toContain('A quit, a crash, or the same version starting again still asks with the resume prompt. So does the start after an update made while the resume prompt was still unanswered: the tabs that prompt offered are saved with the rest, and nobody has said whether to open them.')
    // Fix round 5: the mark is written by the version updated FROM, and
    // 2.1.3-beta.27 and earlier write none, so the first update onto this
    // build still asks once. Every surface that says an update asks nothing
    // in the Feature Guide names that start.
    expect(sessions).toContain('So does the start after an update from 2.1.3-beta.27 or earlier, once: the version you update from marks the tabs it saves, and those versions do not.')
    expect(body('accounts')).toContain('each session carries on as it was, on the account it was on. An update from 2.1.3-beta.27 or earlier still asks, once, as opening the app again does.')
    // 2.1.3-beta.32 (lane L10): the update dialog's buttons are Keep running and Close all (lane L15)
    expect(sessions).toContain('Close all ends every session and closes its tab')
    expect(sessions).toContain('each session carries on as it was, on the account it was on.')
    expect(body('accounts')).toContain('each session carries on as it was, on the account it was on.')
    expect(body('machines')).toContain('The new version reopens your tabs by itself, with nothing asked, once the pages that decide how a session starts are done (the release notes come after the sessions are back), and each kept session waits for its tab however long those pages stay open.')
    expect(body('machines')).toContain('If the new version asks with the resume prompt instead (an update made while the resume prompt was still unanswered, or an update from 2.1.3-beta.27 or earlier), a kept session whose tab is not restored within five minutes of the new version opening is ended.')
    const line = readme().split('\n').find((l) => l.startsWith('- **Machines and the session helper**'))!
    expect(line).toContain('the new version reopens your tabs with nothing asked (no resume prompt, no account picker)')
    // The wording the review replaced is gone from every surface.
    const settingsPage = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'renderer', 'components', 'SettingsPage.tsx'), 'utf8')
    const surfaces = [
      APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n'),
      TIPS_LIBRARY.map((t) => t.variants.primary.body).join('\n'),
      trainingSteps.flatMap((s) => [...(s.highlights ?? []), ...(s.withoutClaude?.highlights ?? [])]).join('\n'),
      readme(),
      settingsPage,
    ].join('\n')
    for (const gone of [
      /back in (?:their|its) tabs? straight away/,
      /with its switches on/,
      /carries on as it was, on its own account/,
      /nothing to answer/,
      /within five minutes of it opening/,
      /for up to two minutes until the new version opens/,
      /Applies when the app reopens your sessions/,
      /Close them within (?:\*\*)?five minutes/,
    ]) expect(surfaces).not.toMatch(gone)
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

  it('the Machines section says an Insights report for a Claude Code account runs inside the helper with the agent setting on (#722)', () => {
    const m = body('machines')
    expect(m).toContain('While this setting is on, an Insights report for a Claude Code account also runs inside the session helper: this page lists it as Insights report while it runs, with End')
    expect(m).toContain('a report the app could not end, after a crash for example, is ended at the next start')
    expect(m).toContain("A Codex account's report runs as before.")
    // 2.1.3-beta.38 (RECP3 PR 3): the Settings row says only the default and
    // what is kept, in a few words; the Insights line is the Machines
    // section's (above) and the tour's (below).
    const settingsPage = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'renderer', 'components', 'SettingsPage.tsx'), 'utf8')
    expect(settingsPage).toContain('On by default. On Windows: kept 30 minutes after a crash or an update. Quitting ends them.')
    expect(settingsPage).not.toContain("Insights' Claude Code report runs this way too.")
    expect((step('machines').highlights ?? []).join('\n')).toContain('an Insights report for a Claude Code account runs inside the helper too, and is listed as **Insights report** while it runs, with **End** only')
  })

  it('the installer paragraph says the elevated install checks, why a copy was not ended, and what an uninstall left (#725)', () => {
    const p = body('providers')
    expect(p).toContain('An install for everyone that you approve with your own administrator account runs the same check before it writes any file.')
    expect(p).toContain('When the installer cannot end a copy, its details say why: the copy had already exited, access was denied, or the Windows error number.')
    expect(p).toContain("The uninstaller's details name each file it could not remove from the install folder")
    expect(p).toContain('After an uninstall for everyone from the Program Files folder, those files are removed when Windows next restarts, and until then an install for everyone into that folder stops and says to restart Windows first.')
    // The #720 sentences are still there, unchanged.
    expect(p).toContain("and choose Retry if the installer's box is showing")
  })

  it('known issues name the elevated install that cannot see your copy and the restart before a reinstall, each with its workaround (#725)', () => {
    const k = body('known-issues')
    expect(k).toContain("When you install from a standard account and type an administrator's name and password into the approval box, the installer runs as that administrator and does not see your running copy of AI Code Conductor as its own, so it neither asks it to close nor shows a box.")
    expect(k).toContain('The same goes for a copy running from a folder you choose on the folder page instead of the one the installer first shows.')
    expect(k).toContain('Workaround: quit AI Code Conductor before you run the installer for everyone.')
    // The box's own words (build/installer.nsh).
    expect(k).toContain('an install for everyone into the same folder stops with Restart Windows before you install AI Code Conductor in this folder again, and installs nothing')
    expect(k).toContain('Workaround: restart Windows, then run the installer again.')
    const nsh = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'build', 'installer.nsh'), 'utf8')
    expect(nsh).toContain('"Restart Windows before you install AI Code Conductor in this folder again.')
  })

  it('the vision known issue applies to an update from 2.1.3-beta.8 or earlier, and later ones end the recorded browser at the next start (#727)', () => {
    const k = body('known-issues')
    const vision = k.split('\n\n').find((p) => p.startsWith('After an in-app update on Windows (from 2.1.0'))!
    expect(vision).toContain('The same can happen after a later in-app update from 2.1.3-beta.8 or earlier on that computer, and the same workaround applies.')
    const added = 'From 2.1.3-beta.9 on, the app keeps a record of the vision browser it starts, and a browser it could not end at quit or during an update is ended at its next start.'
    expect(vision).toContain(added)
    expect(vision).not.toContain('The same can happen after a later in-app update on that computer')
  })

  it('troubleshooting says the next start ends the console hosts a run ended from outside left (#725)', () => {
    const t = body('troubleshooting')
    expect(t).toContain('On Windows, when the app was ended from outside (in Task Manager, for example) or crashed, a console host of one of its terminals (Console Window Host in Task Manager) can stay behind.')
    expect(t).toContain("The next start of the app ends the console hosts that run left, once, soon after it opens; it ends nothing of another user's or of a run that is still going.")
  })

  it('troubleshooting says a terminal whose program ended by itself has its console host ended while the app runs', () => {
    const t = body('troubleshooting')
    expect(t).toContain("While the app runs, when the program of a terminal on this computer ends by itself and its tab stays open (exit typed in a Terminal only tab, or Claude Code quit from inside), the app ends that terminal's console host too, once the program has ended and no sooner than about 6 seconds after the terminal started; a terminal whose program still runs keeps its console host.")
    expect(t).toContain("This does not yet cover an SSH tab's terminal or the first-run setup terminal: their console host stays until you quit the app.")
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
})

// 2.1.3-beta.10 user-facing sweep: a command bar prompt button sends on every
// session by one rule, with the Type it only setting (#729); a Codex installed
// with npm off PATH on Windows is offered Add it to PATH for me (#732); a Codex
// prompt that starts with / is typed but not sent, a known issue with its
// workaround (#746); a Codex retry is not typed once its limit has cleared
// (#746); and the release notes, so a later edit cannot drop them silently.
describe('the 2.1.3-beta.10 sweep', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((x) => x.id === id)!.body
  const step = (id: string) => trainingSteps.find((s) => s.id === id)!
  const src = (...parts: string[]) => fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', ...parts), 'utf8')
  const entry = changelog.find((e) => e.version === '2.1.3-beta.10')!
  const notes = () => [entry.highlights ?? '', ...entry.warnings!, ...entry.changes.map((c) => c.description)]

  it('the sessions section says how a prompt button sends, by one rule, and names the Type it only setting (#729)', () => {
    const s = body('sessions')
    expect(s).toContain("A prompt button sends its text to the session's Claude Code or Codex, by one rule on this computer and over SSH: the text goes in first, and Enter follows about a third of a second later as a key of its own.")
    // 2.1.3-beta.32 (lane L10): a tab's notices rise as a toast out of its status line (lane L19)
    // 2.1.3-beta.42 (#853): a prompt goes into a working Codex too, so the sentence that said it waited for the empty prompt is gone.
    expect(s).toContain("On Codex the prompt goes in at Codex's empty prompt, and from 2.1.3-beta.42 while Codex works too, into the running turn")
    expect(s).toContain('On Windows a prompt that holds a digit, a tab or a line break waits for the turn to end and is sent then: the toast says Waiting for Codex, then Prompt sent.')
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
    expect(t.variants.primary.body).toContain('In **Settings > Custom Commands**, set **Prompt buttons** to **Type it only**.')
    expect(t.variants.primary.body).toContain('**Shell line** buttons always run.')
    expect((step('settings').highlights ?? []).join('\n')).toContain('Custom Commands -- every command button across your configs, and what a prompt button does in every session: **Send the prompt** (the default) or **Type it only**')
  })

  it('the providers section says a Codex that npm installed off PATH on Windows is offered Add it to PATH for me (#732)', () => {
    const p = body('providers')
    expect(p).toContain('On Windows it does the same for a Codex installed with npm, which npm, unless its prefix is set to another folder, puts in a folder of its own for each Windows account: the Node.js installer adds that folder to the PATH of the account that installed Node.js only')
    // In place of the not-found words and the commands, and on a row's first
    // view with nothing pressed (the beta.10 VM smoke).
    expect(p).toContain('so on another account the Set up Codex page and the Codex row in Settings, Accounts say Codex is installed but its folder is not on PATH, in place of the not-found message and the install commands, and offer Add it to PATH for me. A row in Settings, Accounts that shows Claude Code or Codex as not found checks once by itself when you first see it, so a message like this one shows there without pressing Check again. The app advises')
  })

  it('known issues: a Codex prompt button that starts with / is typed but not sent, with its workaround (#746)', () => {
    const k = body('known-issues')
    const para = k.split('\n\n').find((x) => x.startsWith('On a Codex session, a command bar prompt button whose text starts with / (for example /compact)'))!
    expect(para).toContain("is typed into Codex's prompt but not sent.")
    expect(para).toContain("A Watchdog retry message that starts with / is left in Codex's prompt the same way, with no note.")
    expect(para).not.toContain('The same goes for a Watchdog retry message')
    expect(para).toContain('Workaround: press Enter in the session to send it.')
    // The command bar's own words for that case (a state and an action since
    // 2.1.3-beta.32).
    expect(src('renderer', 'components', 'CommandBar.tsx')).toContain("'not-drawn': 'Not sent: check the prompt',")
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
    const t = TIPS_LIBRARY.find((x) => x.id === 'tip.codex-check-sign-in')!
    expect(t.variants.primary.body).toContain('**Sign in again** first asks which account you are signing in to, with nothing chosen: **The same account as before** signs it in again (close its sessions first), and **A different account** adds the sign-in as a new account.')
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

  // beta.11 shipped a known issue for a held session's tools after a dropped
  // connection to the helper. From 2.1.3-beta.12 a tool
  // stream waits for the app, so the
  // entry is gone, and the Machines section no longer points to it.
  it('known issues: the entry for a held session\'s tools after a dropped connection to the helper is gone once a tool stream waits for the app', () => {
    const k = body('known-issues')
    expect(k).not.toContain("that session's tool server has ended")
    expect(k).not.toContain('type /mcp and reconnect the conductor server')
    // The Machines section still says the tools' route changed too, not only the hooks'.
    const m = body('machines')
    // From 2.1.3-beta.12 the sentence on a dropped connection sits between
    // these two (the 2.1.3-beta.12 sweep pins it).
    expect(m).toContain("A Claude Code or Codex session the helper holds can also reach the Conductor's tools through the session helper.")
    // 2.1.3-beta.38 (RECP3 PR 2): on Windows such a session outlives a crash now.
    expect(m).toContain('On Windows such a session outlives a crash, or the app being ended in Task Manager: it waits 30 minutes for the app, and at the next start its tab comes back on the same running session, on the same account, with nothing asked (Known issues and workarounds lists what still ends one).')
    expect(m).not.toContain('Such a session does not survive a crash yet.')
    expect(m).not.toContain("what to do when such a session's Conductor tools stop working")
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
  const held = 'With Plain terminals through the session helper on, a terminal the helper holds keeps only the last 2 MiB of what it printed.'
  // 2.1.3-beta.18 section 7.4: Codex 0.172.0's footer wraps
  // the same way after a long first prompt (its recording hold read it), so the entry names it.
  // 2.1.3-beta.19 section 4: the reader takes the title run onto a
  // second row, so the entry names that and keeps only the shapes it still refuses.
  // 2.1.3-beta.35 (lane CXSB review round 4): the reader also takes the folder
  // cut after a slash or at a hyphen, or moved whole onto the second row, at an empty composer too.
  const twoRows = 'With Codex 0.170.0 or later, the app can type nothing into a Codex session while the line under Codex\'s prompt wraps in a way the app does not read.'
  const warningCount = 'While Codex shows a warning count on the line under its prompt'
  const movedKey = 'With Codex 0.157.1 or 0.170.0, when your Codex config moves the shortcuts key to a key other than F6, the app types nothing into a Codex session'

  it('a held terminal shown again from the middle of its output quotes the notice the app writes, then the last of the output the tab keeps, with its workaround', () => {
    const p = para(held)!
    const notice = src('main', 'session-helper', 'helper-pty.ts').match(/const EARLIER_OUTPUT_NOT_SHOWN = '([^']+)'/)![1]
    // The tab's scrollback is what helper-pty.ts shows of the replay after the notice.
    expect(p).toContain(`its tab first shows the line ${notice}, then the last of the output the helper still holds that the tab can keep (a tab keeps ${TERMINAL_SCROLLBACK_LINES.toLocaleString('en-US')} lines), and the program in it, if it is still running, is asked to draw its screen again.`)
    // A program started inside what is held keeps its screen and modes across the trim (replay-tail.ts), so only an earlier one is drawn on the normal screen.
    expect(p).toContain('A full-screen program in it, such as an editor, that started before the output the helper still holds is then drawn on the terminal\'s normal screen instead of its own full screen until you start it again')
    // Narrowed in 2.1.3-beta.13: at the terminal's size the first kept line is whole.
    // 2.1.3-beta.15: a tab that does not get to that size has the kept output
    // written at it, then is fitted to its own; the shapes the console repaint aligner leaves as before are named.
    expect(p).toContain('On Windows, the tab first takes the size the terminal had (it waits up to about 3 seconds for that); when it does not get there (the window\'s size changed between the two runs), the kept output is written at that size and the tab is then fitted to its own.')
    expect(p).toContain('Either way the first kept line starts at the start of a line, right under the notice, and a Windows console\'s long lines come back whole, unless the program in it has the cursor hidden or draws its own screen, or a command longer than one row is typed at its prompt (measured on Windows 11 build 22621).')
    expect(p).not.toContain('can come back broken')
    expect(p).not.toContain('The line right after the notice can start part-way')
    // 2.1.3-beta.13 fix round: the cases where the first line starts part-way at any size, on any system.
    expect(p).toContain('The line right after the notice can still start part-way, with a few stray characters, on any system: when the output the helper still holds takes fewer rows than the tab keeps (nothing is cut then, and it is shown from the first character still held), when a single line is longer than the tab keeps, or when the notice shows in a terminal that was already showing output because the app fell behind.')
    expect(p).toContain('Workaround: quit the full-screen program and start it again.')
    expect(body('machines')).toContain('what a held terminal shows when its earlier output is no longer held')
  })

  it('Known issues says the notice also shows under either setting when the app falls behind', () => {
    expect(para(held)).toContain('The same line shows in any terminal or session the helper holds, under either setting, when the app falls so far behind its output that the helper no longer holds what it missed.')
  })

  it('the three Codex screens the reader still refuses each say what is not typed and give a workaround', () => {
    expect(para(twoRows)).toContain('Workaround: widen the pane, or use a shorter working folder.')
    // 2.1.3-beta.42 (#845): three rows and more are read, each row running on from the one above.
    expect(para(twoRows)).toContain('From 2.1.3-beta.42 the app reads it over two rows or more, where each row runs on from the one above: the title runs on, or the folder does, cut after a slash or at a hyphen, after the drive letter of a folder outside your user folder on Windows (such as F:), or between the two backslashes that start a network folder, or the whole folder moves onto the second row (on Windows, a folder under your user folder with no hyphen or space), with the title after it once there is one.')
    expect(para(twoRows)).toContain('It does not read the line when a part of the folder is longer than a row, when the pane is too narrow for the model, the level and the dot after them on one row, when it wraps at a space inside the folder or between the dot and the title, when the folder holds characters other than letters (accented ones too), digits and ordinary punctuation (such as Chinese or Japanese characters, or a long dash) and is cut beside one, or when it holds two spaces in a row')
    expect(para(twoRows)).not.toContain('three rows or more (')
    expect(para(twoRows)).not.toContain('after its first prompt')
    expect(para(twoRows)).not.toContain('when the folder or the whole title runs onto the second row')
    // Narrowed to macOS in 2.1.3-beta.13: the title spinner is the busy sign on Windows and Linux.
    expect(para('On macOS, text the app types into a Codex session while Codex writes a reply')).toContain('Workaround: send it again once the reply ends.')
    expect(para('Text the app types into a Codex session while Codex writes a reply')).toBeUndefined()
    // 2.1.3-beta.17 C7: the reader takes the warning count, so
    // its entry is gone (Compact with the count measured sent on the VM).
    expect(para(warningCount)).toBeUndefined()
    expect(para(movedKey)).toContain('Workaround: move the shortcuts key back to ? or to F6, or type the note into the Codex session yourself.')
  })

  it('a command bar prompt button that sends its prompt is named where the reader types nothing, as the release line names it', () => {
    for (const start of [twoRows, movedKey]) {
      // 2.1.3-beta.32 (lane L10): a tab's notices rise as a toast out of its status line (lane L19)
      expect(para(start), start).toContain('A command bar prompt button that sends its prompt types nothing either, and a toast out of the tab\'s status line says the prompt was not sent.')
    }
  })

  it('the Resources folder skills folder that nothing reads is a known issue with its workaround (2.1.3-beta.13, S41)', () => {
    expect(body('known-issues')).toContain('The Resources folder the installer and the Setup dialog offer is created with a skills folder inside it, but the app reads no skills from it, so a skill put there is never loaded. Workaround: put the skill in the skills folder of your Claude folder (~/.claude/skills).')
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

  it('the Machines section says a held terminal shown again past the last 2 MiB shows one line, then the last of its output the tab keeps, and is asked to redraw', () => {
    expect(body('machines')).toContain('nothing is typed into it again. When it printed more than the last 2 MiB the helper keeps, the tab first shows one line saying its earlier output is no longer held, then the last of its output that the tab can keep, and its program, if it is still running, is asked to draw its screen again.')
  })

  it('the Machines section says a held session keeps its tools through a dropped connection, with the relay\'s own answer', () => {
    const m = body('machines')
    expect(m).toContain(`can also reach the Conductor's tools through the session helper. If the app's connection to the session helper drops and comes back, those tools keep working: a tool call made while the connection is down waits up to ${holdSeconds()} seconds for the app, and if the app is not back by then, it gets the answer "${updating()}".`)
    expect(m).toContain('A call the app was already answering when the connection dropped gets that answer at once and is not sent again, because a tool may not be safe to run twice. On Windows such a session outlives a crash, or the app being ended in Task Manager')
  })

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
    expect(tip.body).toContain('The app types **the assistant\'s exit keys** only into sessions where it started the assistant itself.')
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

  // F-1: Adopt's result says the next step by where Adopt was chosen
  // (adoptNextText): a Restart after a Switch Account notice would start the
  // tab on its old account, so the Feature Guide says the same three steps.
  it('after Adopt, the next step follows where it was chosen, as its result says (F-1)', () => {
    const machines = body('machines')
    // 2.1.3-beta.32 (lane L10): Adopt sits in an account's Machines row on the Accounts page (lane L7)
    expect(machines).toContain('After Adopt, the next step depends on where you chose it. From a refused start, Restart the tab. From a Switch Account notice, switch the tab to that account again, because a Restart starts it on its old account. From the Accounts page, restart a tab on that account.')
    expect(machines).not.toContain('After Adopt, Restart the tab.')
  })

  // F-2: a sign-in was renewed by the Usage page, and by a helper tab's status
  // line (at most once a minute), for an account nothing on THIS computer uses.
  // One trigger was left first, the background check;
  // then that went too: the app renews no sign-in at all, and
  // Claude Code renews one when a session opens on the account.
  it('says the app renews no sign-in: Claude Code renews it when a session opens (F-2, #509)', () => {
    const guide = flat('docs', 'USER_GUIDE.md')
    expect(guide).toContain('The app never renews a sign-in itself either: Claude Code renews an account\'s sign-in when a session opens on it.')
    const known = body('known-issues')
    expect(known).toContain('The app never renews a sign-in itself either: Claude Code renews an account\'s sign-in when a session opens on it (see Multiple Claude accounts).')
    for (const said of [guide, known]) {
      expect(said).not.toContain('The one exception is renewal')
      expect(said).not.toContain('renews a sign-in that is still valid, at the address')
      expect(said).not.toContain('for a Claude Code account that nothing is using')
      expect(said).not.toContain('at most once a minute')
    }
    const privacy = flat('PRIVACY.md')
    expect(privacy).not.toContain('| `platform.claude.com` |')
    expect(privacy).not.toContain('claude auth status')
    expect(privacy).not.toContain('press Refresh')
    expect(privacy).not.toContain('so the Usage page can read the account\'s allowance')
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
    expect(snap).toContain("Snap puts its picture on this computer's clipboard and presses the assistant's own paste key, so the picture arrives as that assistant's own pasted image ([Image #1]); the app then sends a short sentence about it and presses Enter. No file path is typed.")
    expect(snap).toContain('The picture stays on your clipboard afterwards, as a Snipping Tool picture does, so you can paste it elsewhere. It is an ordinary clipboard item, so Windows clipboard history and sync follow your own Windows settings.')
    // 2.1.3-beta.39 (lane LEG39, PR 5): no tab takes the usual SSH path, so the sentence about a Snap into one is gone.
    expect(snap).not.toContain('a tab on the usual SSH path')
  })

  it('the new known issues are in Known issues and workarounds, and the ones with a fix give a workaround', () => {
    for (const start of NEW_ISSUES) expect(issue(start), start).toBeDefined()
    // The ones a user can act on end with their workaround.
    for (const start of NEW_ISSUES.filter((s) => !/test computers only|a review on a machine uses/.test(s))) {
      expect(issue(start)!, start).toMatch(/Workaround: /)
    }
  })

  it('the helper-tab image paste known issue says what takes no picture through the helper, and the usual SSH path workaround', () => {
    const k = issue('Image paste (preview): Alt+V and Snap into a Claude Code tab through the session helper')!
    // 2.1.3-beta.25 plan phase 5: a Codex session there takes pictures now.
    // 2.1.3-beta.30 (plan section 7, L9): from the app on every system, and to a Windows machine through its clipboard; a Mac took none then, and takes pictures from 2.1.3-beta.42 (lane MACP41).
    expect(k).toContain('Alt+V and Snap into a Claude Code tab through the session helper, and into a Codex session there, work from the app on Windows, macOS or Linux to a Linux machine, and to a Windows machine, where the session helper puts the picture on that machine\'s clipboard.')
    expect(k).toContain('On a Mac you added, Apple silicon or Intel, a paste or Snap into a tab through the helper goes the same way from 2.1.3-beta.42, with the session helper putting the picture on that Mac\'s clipboard; a whole paste into Claude Code and Codex was run on an Apple silicon Mac with macOS 26 (see Image paste into a tab on a Mac you added).')
    // Lane MACP41 stage 3: the live paste checks ran on each system, and say how far.
    expect(k).toContain('was run in the app\'s tests on a Linux x86-64 machine and on a Linux arm64 machine, a Windows x64 machine, a Windows arm64 machine, and an Apple silicon Mac with macOS 26, each one reached over SSH from the same type of computer: in one tab; in two Claude Code tabs at once, and in a Claude Code tab and a Codex session at once; and, in a Claude Code tab, after the link was cut between two pastes.')
    // The review of stage 3: a Codex session idle at its prompt was three times not read as ready (twice on Windows arm64, once on x64), by a spinner title left standing; mended, and said so.
    expect(k).toContain('Twice on a Windows arm64 machine and once on a Windows x64 machine in those tests, Codex sat idle at its empty prompt for three minutes without the app reading it as ready; on the x64 machine its window title was recorded, and held one spinner frame set after the turn had ended.')
    // Fix round 2: said as what main's door does and no more (the beta.41 release went out without this lane, so it is 2.1.3-beta.42), the renderer's own readings named as unchanged, and that no run has met the stale title since.
    // Fix round 3: the clock holds the moment the title was SET (the app saw it set). A session kept while the app was away is timed from when the app took it back (its run's opening, or its replay when that carries titles): the first read stamps nothing, so the 15 seconds are not counted from it.
    // #859: a single frame after the title at rest is held for 2 seconds (CODEX_TITLE_LONE_MS), any other for 15.
    expect(k).toContain('From 2.1.3-beta.42, when the app types into a Codex session, for a paste, a Snap, a message or a command, it takes a spinner title as a turn running only while the session keeps setting its title: a single spinner title after the title at rest, which is how the end of a turn was seen to leave it, for 2 seconds, and any other until 15 seconds have passed since the last one was set; for a session kept while the app was away, the 15 seconds count from when the app took it back.')
    // 2.1.3-beta.42 (#853): Compact and Plan mode at launch are main's to type on this computer too, so only the warnings still read the title as before.
    expect(k).toContain('The close and Restart warnings still read the title as before, so they may call such a session working.')
    // The merge's own CI run (the Windows arm64 leg) met a stale title: the third wait at the Codex prompt set it aside (6.7 s), and the Codex paste next was sent whole.
    expect(k).toContain('One run has met a stale title since this change, on a Windows arm64 machine, where the app set it aside and the paste into the Codex session went through; apart from that run, it rests on a replay of the titles that were recorded.')
    expect(k).not.toContain('No run has met a stale title')
    expect(k).toContain('If it happens again in a form the app cannot tell from a turn that runs, such as more than one spinner title after the title at rest, a paste with its sentence into that Codex session says Not pasted: session busy and types nothing until 15 seconds have passed counted that way; the hint under that, to press the paste key, was not tried there.')
    expect(k).not.toContain('have passed since the title was set;')
    expect(k).toContain('A turn that runs for more than 15 seconds without setting its title, or one that sets a single spinner title and then none for 2 seconds while it shows no busy row, was not seen; the app would read it as idle, and a message typed then is queued by Codex.')
    expect(k).not.toContain('is still giving output')
    expect(k).not.toContain('15 seconds of silence')
    expect(k).not.toContain('From 2.1.3-beta.41 the app takes a spinner title')
    expect(k).not.toContain('counts from the first time the app read it')
    expect(k).not.toContain('The cause was not found.')
    expect(k).not.toContain('a Windows x64 machine and a Windows arm64 machine')
    expect(k).toContain('A paste from a Windows computer into a Linux machine ran too, on a Linux in WSL version 1 on one Windows computer.')
    expect(k).toContain('so the real delays of a network were not part of it, and Snap\'s own screen capture ran on Windows only.')
    expect(k).toContain('A paste from any other kind of computer to another kind, such as a Mac to a Linux machine, or any computer to a Windows machine or a Mac of another type, has not been tried.')
    expect(k).not.toContain('a whole paste from the app over SSH to a Windows machine has not been tried yet')
    expect(k).not.toContain('from the Windows app to a Linux machine only')
    expect(k).not.toContain('takes no picture yet')
    // Lane MACP41, stage 6 fix (review MINOR): a holder of this build gives a Codex session the route's one line, not the Codex line about a command reading the clipboard; the entry says what the hint says, keeps the cause, and scopes the 10-second sentence to a session kept from beta.25 to beta.41.
    const codex = issue('Image paste (preview): in a Codex session on a Linux machine, a paste says the session did not show the picture and to press Alt+V in the session')!
    expect(HELPER_NO_PLACEHOLDER_NOTE).toContain('the session did not show it. Press Alt+V in the session')
    expect(HELPER_CODEX_NO_PLACEHOLDER_NOTE).toContain('Codex did not show it within 10 seconds')
    expect(HELPER_CODEX_NO_PLACEHOLDER_NOTE).toContain('ommand Codex is running may be reading its clipboard')
    expect(codex).toContain('the commands Codex runs can read the picture as Codex does, and the session\'s socket serves one reader at a time')
    expect(codex).toContain('The hint does not name that cause')
    expect(codex).toContain('its hint says Codex did not show the picture within 10 seconds and that a command Codex is running may be reading its clipboard')
    expect(codex).toContain('makes a paste time out in the same way, with the same hint')
    expect(codex).not.toContain('saying Codex did not show the picture within 10 seconds')
    expect(codex).toContain('Workaround: press Alt+V again once that command finishes.')
    expect(codex).toContain('a session the machine kept (SSH Persistent) needs End first')
    expect(issue('Image paste (preview): in a Codex session on a Linux machine, a paste says Codex did not show the picture within 10 seconds')).toBeUndefined()
    const m = body('machines')
    expect(m).toContain("A Codex session on a Linux machine takes pictures the same way: its picture goes to the machine as above, then the app presses Ctrl+V, Codex's own paste key there, and types the sentence only once Codex shows [Image #1] on the screen that machine drew.")
    expect(m).toContain('There a picture goes as a PNG of up to 20 MB, never as a JPEG.')
    // Fix round 1 (review MAJOR 1 and 2): the strip and the card name it, and only a
    // current reading of the account on this computer draws its bars.
    expect(body('remote-sessions')).toContain("Its status line, and its card in the sidebar, also name the Codex account it runs on there: the name of your Codex account it runs on, with the email Codex there is signed in as when you point at it, or, on the machine's own Codex sign-in, that email, read at each start from Codex's own sign-in file there (that one field, never the whole file).")
    expect(body('remote-sessions')).toContain("Its 5-hour and weekly bars are Codex's own figures from that machine. From 2.1.3-beta.42 its session there also reports every limit by name, with the account's credits, its lines changed and its duration, on a Windows machine too; on one of your Codex accounts, while this computer has a current reading of that account (for example, while a Codex session on this computer uses it), the two are drawn as one list, each window once, by the higher figure, or by the one that resets later. A sign-in there with an API key shows no limit bars, as on this computer. A note beside the bars says Model limits: not available only when there is neither a report nor a reading.")
    expect(body('remote-sessions')).not.toContain('as this computer last read them')
    // Fix round 1 (review NIT 5): only what was tried is said to be tried.
    // Lane MACP41 stage 3: a whole paste into Codex there ran in CI, so the sentence that it had not is gone.
    expect(k).toContain('A whole paste, Alt+V and Snap, into a Claude Code tab and into a Codex session, with Claude Code 2.1.332 and Codex 0.157.1')
    expect(k).not.toContain('a whole paste from the app into Codex there has not been tried yet')
    expect(k).not.toContain('It was tried on a Linux x86-64 machine')
    for (const text of [codex, m, body('remote-sessions')]) {
      expect(text).not.toMatch(/—/)
      expect(text).not.toMatch(/\bCodex tab\b/)
    }
    expect(k).not.toContain('so none can take a picture')
    // 2.1.3-beta.33 (the surface sweep): a Mac's own entry, after this one, has its workaround.
    // 2.1.3-beta.38 (the remote cutover, ADR-046; its recheck, NIT 1): the usual SSH path is no path to choose, so the workaround is Check, and the usual path only for the shapes that still take it.
    expect(k).not.toContain('a tab on the usual SSH path (one that does not run through the session helper) still takes a picture')
    expect(k).toContain('Workaround: press Check on the Machines page after an update, so the machine has the new session helper. For a Mac, see the next entry for its workaround.')
    // 2.1.3-beta.39 (lane LEG39, PR 5): no tab takes the usual SSH path, so no entry says what it does with a picture.
    expect(k).not.toContain('the usual SSH path')
  })

  it('the Agent tools card no longer says code review runs in local sessions only, and names the helper tab review on Linux x86-64', () => {
    const tools = body('tools')
    expect(tools).not.toContain('Code review runs in local sessions only')
    expect(tools).toContain('Code review runs in sessions on this computer, and is skipped when the config working directory is missing or resolves to your home folder; a Claude Code tab through the session helper on a Linux x86-64 machine can also ask for a Codex review, and a Codex session through it for a Claude review, each run on that machine (see Code review between Claude and Codex).')
  })

  it('says a review from a helper tab runs on its machine, on Linux x86-64, and what is refused', () => {
    const k = issue('Code review (preview): a review asked for from a Claude Code tab through the session helper runs on that tab')!
    expect(k).toContain("runs on that tab's machine, but only on a Linux x86-64 machine so far")
    expect(k).toContain('On a Linux arm64 machine, such as a Raspberry Pi, a session is not offered the review tool, so nothing asks for a review and nothing runs there or on this computer.')
    // 2.1.3-beta.42 (PARI42 PR 7, D21): the tool is not on the session's list, so there is no reply that says why.
    expect(k).not.toContain('the reply says that reviews there have not been proven yet')
    expect(k).toContain('On a Mac you added, Apple silicon or Intel, the tool is not offered either')
    // 2.1.3-beta.39 (lane LEG39, PR 5): no tab takes the usual SSH path, so there is no entry for a review refused on it.
    expect(issue('Code review (preview): a tab on the usual SSH path')).toBeUndefined()
    const own = issue('Code review (preview): a review on a machine uses that machine')!
    expect(own).toContain("uses that machine's own Codex sign-in, not one of your Codex accounts")
    expect(own).toContain('press Check for it on the Machines page')
    // The old statement that no review runs on a remote machine is gone.
    expect(body('known-issues')).not.toContain('reviews do not yet run on a remote session')
    const review = body('code-review')
    expect(review).toContain("that review runs on the tab's machine, not on this computer")
    // 2.1.3-beta.25 plan phase 4: and a Claude review from a Codex session there.
    expect(review).toContain("A Codex session through the session helper on a Linux machine can ask for a Claude review the same way, and that review runs on the session's machine too.")
    expect(review).toContain("The review uses that machine's own Claude Code sign-in, not one of your Claude accounts signed in there")
    expect(review).toContain('the last Check of that machine found Claude Code there')
    expect(own).toContain("it uses that machine's own Claude Code sign-in, a session on a machine whose last Check found no Claude Code is not offered it")
    expect(review).toContain('Nothing falls back to this computer')
    expect(review).not.toContain('runs on this computer only')
  })

  // 2.1.3-beta.25 plan phase 2: Codex runs on another
  // machine through the session helper only; the known issue says what such a
  // session has yet, and the rest stays named until phases 3 to 5 land.
  it('Codex runs on another machine through the session helper only, on its own sign-in there; a review from a helper tab still runs on its machine; the rest is a known issue', () => {
    expect(body('codex')).not.toContain('In this release, Codex sessions run on this computer only, not over SSH.')
    // 2.1.3-beta.30 (plan section 7, L9): a Windows machine too, and the preview in the app on every system.
    expect(body('codex')).toContain('Codex sessions run on this computer, and a Codex config can also run on a Linux machine, a Mac or a Windows machine you added on the Machines page (a Mac is taken, but a Codex session there has not been tried, and on a Windows machine Codex starts but a whole session has not been tried; see Known issues, Codex on another machine), through the session helper only')
    expect(body('codex')).toContain("on that machine's own Codex sign-in")
    expect(body('codex')).toContain('it never takes the usual SSH path')
    expect(body('codex')).toContain('A Codex review asked for from a Claude Code tab through the session helper on a Linux x86-64 machine runs on that machine instead')
    expect(body('sessions')).not.toContain('Codex is local-only')
    expect(body('remote-sessions')).toContain('A Codex config on another machine runs through the session helper the same way, and only that way')
    // 2.1.3-beta.25 plan phase 3: a Codex session through the session helper is watched too.
    expect(body('session-watchdog')).toContain("for Codex sessions on this computer or through the session helper on a Linux machine (there it arms once the session first shows, and types a retry only while Codex's own input box and status bar are on the screen that machine drew)")
    expect(body('session-watchdog')).not.toContain('not yet for a Codex session through the session helper on another machine')
    expect(issue('Codex does not run over SSH in this release.')).toBeUndefined()
    // Fix round 1: a Codex-only machine passes its Check (finding 5), and a
    // restored tab carries on with its conversation (finding 6).
    // Review round 2 (finding 4): only a tab the session helper keeps says to
    // install Claude Code there; any other takes the usual SSH path.
    // 2.1.3-beta.38 (the remote cutover, ADR-046): any other starts nothing too (Launch not made).
    expect(body('remote-sessions')).toContain('A machine with Codex and no Claude Code passes its Check too: a Claude Code tab for it starts nothing and says Launch not made, with Check, and one whose session the session helper keeps starts nothing and says to install Claude Code there.')
    expect(body('remote-sessions')).not.toContain('a Claude Code tab on it says to install Claude Code there')
    expect(body('remote-sessions')).toContain('With its hooks trusted, Restart, an SSH Persistent session started again after its machine lost it, and a tab the app brings back when it starts again carry on with the conversation it was on.')
    // Review round 2 (finding 3): Codex's own review of the hooks on each
    // machine, again after a new session helper there, and what is lost without it.
    expect(body('remote-sessions')).toContain("The first Codex session on a machine on each Codex account there (and on the machine's own Codex sign-in), and the first after an app update brings a new session helper there, opens on Codex's own Hooks need review screen, about those hooks: choose Trust all and continue. Codex records that trust per account, in the account's own folder there. Without that trust the session runs, but the attention mark does not light up when Codex asks for approval, its status line stays empty, and Restart and a restart of the app may not carry on with the conversation it was on.")
    // Review round 2 (finding 1): the pick opens Codex's own list there; a kept session has none.
    // 2.1.3-beta.34 (Restart session v2): the header's caret keeps Pick a conversation only.
    // 2.1.3-beta.42 (PARI42 PR 4, D40): the choice is there on a machine whether or not it keeps the session: Restart ends the assistant there first.
    expect(body('remote-sessions')).toContain("In a Codex session on a machine, Pick a conversation opens Codex's own list of conversations there, whether or not its machine keeps the session (from 2.1.3-beta.42: Restart ends the one kept there first, so there is a list to open).")
    expect(body('codex')).toContain("where you type a number to pick one or n for a new one (on another machine, Codex's own list there instead; see Remote sessions)")
    expect(TIPS_LIBRARY.find((x) => x.id === 'tip.codex-restart-pick')!.variants.primary.body).toContain("On another machine (a preview), **Pick a conversation** opens Codex's own list there instead, whether or not its machine keeps the session: Restart ends the one kept there first. A Claude Code session on a machine has the same choice.")
    const k = issue('Codex on another machine (preview): ')!
    // 2.1.3-beta.25 plan phase 4: on its Codex account signed in there.
    expect(k).toContain("runs through the session helper only, on its Codex account signed in there (or the machine's own Codex sign-in, for a config with no account)")
    expect(k).not.toContain('Codex accounts signed in on the machine')
    // Fix round 1: what it has now (findings 3 and 6).
    expect(k).toContain('its conversation across Restart and across a restart of the app')
    expect(k).toContain('its hook events (the attention mark when Codex asks for approval among them, and canvas notes held to the end of Codex')
    // Review round 2 (finding 3): the hooks review that comes back with a new session helper.
    expect(k).toContain("need Codex's own Hooks need review screen answered with Trust all and continue. It opens for the first Codex session on a machine on each Codex account there (and on the machine's own Codex sign-in), because Codex records that trust per account, and again for the first after an app update brings a new session helper there")
    expect(k).toContain('Workaround: on the Hooks need review screen, choose Trust all and continue each time it opens;')
    // 2.1.3-beta.25 plan phase 3: what it has now, and what it has not yet.
    expect(k).toContain("its status line (the model, effort, tokens, their cost at this computer's prices, context window and limits, the mode its record says, and the word that no limits are coming when none have shown by 30 seconds, read after each of its hook events, every 15 seconds while a turn runs and once more shortly after it ends, from Codex's session file on that machine: numbers and labels only, no conversation text leaves the machine), the Watchdog, and prompt buttons, broadcast, canvas notes, Compact, Model and Effort (from Codex 0.164.0 one typed line, as on this computer), the mode (the same way) and Plan mode's /plan, each typed on the screen that machine drew, at Codex's empty prompt; from 2.1.3-beta.42 prompt buttons, broadcast and the model, effort and mode lines also go in while Codex works")
    // CXF38 fix round 1: only a model the app's list does not name waits for a report.
    expect(k).toContain("just after you pick, in Codex's picker, which Model and Effort open on an older Codex, a model the app's model list does not name")
    expect(k).not.toContain('just after you pick another model in Codex')
    expect(k).toContain('the Agent Canvas, the in-app browser and the vision browser each act for that tab')
    expect(k).not.toContain('Not there yet: its status line')
    expect(k).not.toContain("Plan mode's /plan included")
    expect(k).not.toContain('Compact and the model pill (they type from')
    // 2.1.3-beta.25 plan phase 5: the account name and weekly bars, and
    // image paste and Snap, are there now, so nothing is left on the not-yet list.
    expect(k).not.toContain('Not there yet')
    expect(k).toContain("It also has its account name, every limit its session there reports by name (from 2.1.3-beta.42), the reading this computer has of one of your Codex accounts, and image paste and Snap (see The Machines page, Pictures and reviews).")
    // Fix round 1 (review MAJOR 2): never "weekly bars as this computer last read them".
    expect(k).not.toContain("that account's weekly bars")
    expect(k).not.toContain('it is not enabled for that session')
    // Fix round 1: the note above the terminal when Plan mode's /plan was not typed is there now.
    expect(k).not.toContain("a note above the terminal when Plan mode's /plan could not be typed")
    // 2.1.3-beta.32 (lane L10): a tab's notices rise as a toast out of its status line (lane L19)
    expect(k).toContain("Plan mode's /plan goes in at Codex's first ready prompt only, as on this computer: if you type, or a turn starts, first, or the prompt does not come within two minutes, its tab's toast says Plan mode not on, read-only (point at it for the whole sentence).")
    expect(k).toContain('Workaround: ')
    // 2.1.3-beta.25 plan phase 4: reviews go both ways on the machine now.
    expect(k).not.toContain('reviews asked for from it')
    // Phase 4 merge review (finding 2): Codex accounts sign in on machines now
    // (each machine's card lists them), so the known issue that said they could not is gone.
    expect(body('known-issues')).not.toContain('Codex accounts cannot be signed in on machines yet')
    expect(body('known-issues')).not.toContain('The Machines page lists no Codex accounts.')
    // Fix round 1: a Codex session through the helper starts on its config's Codex
    // account, signs in with Codex's own device sign-in, and has Switch Account;
    // a Claude review there needs a Claude Code version the app runs.
    const all = APP_KNOWLEDGE_SECTIONS.map((x) => x.body).join('\n')
    expect(all).toContain("and a Codex session through the session helper on its config's Codex account (or, for a config with no account, on the machine's own Codex sign-in)")
    expect(all).toContain("for a Codex account it runs Codex's own device sign-in there, and you approve its code in a browser")
    expect(all).toContain("a Codex session's lists its Codex accounts, never this computer's own Codex sign-in, which no machine signs in")
    expect(all).toContain('Where the version of Claude Code there did not read at that Check, or is older than the app runs, the review is refused and the reply says why, with nothing run')
    // Fix round 2: a config on a Codex account that starts no session here starts none there either.
    expect(all).toContain('A Codex config on a Codex account that starts no session on this computer now (made inactive or archived, or one that needs attention on the Accounts page) starts nothing on its machine either, even while it is signed in there: the tab says the account needs attention, and the config editor\'s Account row marks it Needs attention. A session kept for such a tab on its machine until you end it (an SSH Persistent tab) is still re-attached when the tab opens again, because that starts nothing new.')
    expect(k).toContain('A Codex session there can ask for a Claude review, and a Claude Code tab through the session helper for a Codex review, each run on its own machine (Linux x86-64 so far; see Code review between Claude and Codex).')
    for (const text of [body('codex'), body('sessions'), body('remote-sessions'), body('session-watchdog'), k]) {
      expect(text).not.toMatch(/—/)
      expect(text).not.toMatch(/\bCodex tab\b/)
    }
    // The User Guide's Codex paragraph says the same limit (C-9): an arm64
    // machine refuses the review (codex-review-remote.ts REMOTE_REVIEW_PROVEN).
    const guide = fs.readFileSync(path.resolve(__dirname, '../../../docs/USER_GUIDE.md'), 'utf8').replace(/\s+/g, ' ')
    expect(guide).toContain('A Codex review asked for from a Claude Code tab through the session helper on a Linux x86-64 machine (a preview) runs on that machine instead, and so does a Claude review asked for from a Codex session there; see Code review between Claude and Codex.')
    expect(guide).not.toContain('through the session helper on a Linux machine (a preview) runs on that machine instead')
  })

  // 2.1.3-beta.25 copy round: on another machine the app read Codex's ready prompt by the
  // session's own model (tabModels), so Try new model left its prompt buttons, canvas notes,
  // Compact, model pill, Plan mode launch and picture paste unable to reach the prompt until the
  // first message; the copy steered to Use existing model and a known issue said what Try new
  // model cost there. 2.1.3-beta.26: the footer is read for any model until
  // Codex has reported the session's own after a turn (a config on Default: follows Codex was
  // already read that way), so either answer reaches the prompt. The known issue and its
  // workaround are gone, and the copy says what each answer does.
  it('Codex\'s offer of a newer model: the remote copy says what each answer does, and no known issue says what Try new model costs there (#506)', () => {
    const choice = "Codex may also offer a newer model in an account's first session: Try new model moves the session to it, and Use existing model keeps the model the session was set up with."
    const remote = issue('Codex on another machine (preview): a Codex session on a Linux machine runs through the session helper only')!
    expect(body('remote-sessions')).toContain(choice)
    expect(remote).toContain(choice)
    expect(issue('Codex on another machine (preview): if ')).toBeUndefined()
    const all = APP_KNOWLEDGE_SECTIONS.map((x) => x.body).join('\n')
    expect(all).not.toContain('choose Use existing model')
    expect(all).not.toContain('until you send your first message in that session')
    expect(all).not.toContain('about its offer of a newer model')
    // The model check that stays: once Codex has reported the session's model after a turn.
    // CXF38: or a model the app's model list names (remote-helper tabModels).
    expect(remote).toContain("once Codex has reported the session's model after a turn, that prompt must also name it, the model the config names, or a model the app's model list names (just after you pick, in Codex's picker, which Model and Effort open on an older Codex, a model the app's model list does not name, they wait for its next turn to report it, and a picture you paste with Alt+V or Ctrl+V in the terminal then still reaches Codex, but the app may say the session did not show it: do not paste it again, or the picture is pasted twice)")
    // Ctrl+V with only a picture on the clipboard takes the same press as Alt+V (terminalKeybindings.ts),
    // so the warning names both and no longer tells the reader to press Alt+V alone again.
    expect(remote).not.toContain('do not press Alt+V again')
    expect(remote).not.toContain("naming the session's own model once it is known")
    // The Ask Conductor on Codex entry names the questions Codex can show as askConductor.ts does.
    expect(issue('Ask Conductor on Codex cannot pass on emoji')!).toContain('so you can first answer a question Codex shows (such as folder trust, the hooks review, an offer of a newer model, sandbox setup or an approval).')
    for (const text of [body('remote-sessions'), remote]) {
      expect(text).not.toMatch(/\u2014/)
      expect(text).not.toMatch(/\bCodex tab\b/)
    }
  })

  it('the Machines section says how a picture reaches a helper tab and that the new helper needs a Check', () => {
    const m = body('machines')
    // Plan phase 5 fix round 1 (review NIT 6): the paragraph covers a Codex session too.
    // 2.1.3-beta.30 (plan section 7, L9): pictures to Windows machines too, from the app on every system.
    expect(m).toContain("Pictures and reviews in a tab through the helper (part of the remote sessions preview: pictures to Linux, Windows and Mac machines, reviews to Linux x86-64 machines). In a Claude Code tab, Alt+V, Ctrl+V with only a picture on the clipboard, and Snap send the picture to the machine")
    expect(m).toContain('the session helper there puts it on that machine\'s clipboard and removes the stored file (from 2.1.3-beta.42), and the app presses Alt+V, the assistant\'s own paste key there')
    expect(m).not.toContain('Pictures and reviews in a Claude Code tab')
    expect(m).toContain("send the picture to the machine over the tab's own connection, into a folder for that session there that only your user can read")
    expect(m).toContain('Nothing typed into the tab names a file or a path.')
    // 2.1.3-beta.32 (lane L10): the helper on a machine updates itself (lane L15)
    expect(m).toContain('After an app update, the helper there updates itself when a tab next starts on the machine')
    expect(body('remote-sessions')).toContain('and a Codex review it asks for runs on that machine (Linux x86-64 so far)')
    expect(m).toContain('A Codex review asked for from such a tab runs on the machine (Linux x86-64 so far), and so does a Claude review asked for from a Codex session there, as Code review between Claude and Codex says.')
  })

  it('the Feature Guide says Broadcast from a right-click, and where it is greyed out', () => {
    const k = body('shortcuts')
    expect(k).toContain('right-click it and choose Broadcast: it works for any prompt button with no arguments that is not set to send to every session, a Global one or one that belongs to a single config, and asks in the same way, on All.')
    expect(k).toContain('Where it cannot send, for example for a button with arguments or in Ask Conductor, the item is greyed out, with its reason under it.')
    const tipText = TIPS_LIBRARY.find((x) => x.id === 'tip.command-send-to-all')!.variants.primary
    expect(tipText.body).toContain('Right-click a **prompt button** that is not set to send to every session and choose **Broadcast**')
    expect(tipText.body).toContain('the button itself does not change')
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

  // 2.1.3-beta.25, with its review: only a Check removes
  // a session's files a quit left on a machine, at most 1024 at once, and
  // its message names them; the start-up list removes none of them.
  it('the Remote sessions reference says only a Check removes the files a quit left, and that listing a machine\'s sessions removes none of them', () => {
    const remote = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n').split('\n').find((p) => p.startsWith('Remote sessions through the session helper are a preview with no setting, in the app on Windows, macOS and Linux alike'))!
    // 2.1.3-beta.32 (lane L10): Check's toast says Checked, with no counts (lane L6)
    expect(remote).toContain('so the next Check on the Machines page removes any that a quit or a dropped connection left, up to 1024 at one Check with any more at the next)')
    // 2.1.3-beta.32 (lane L10): the helper on a machine updates itself (lane L15)
    expect(remote).toContain('Listing a machine\'s sessions (at the app\'s start, or when the Machines page opens) removes none of them,')
    expect(remote).not.toMatch(/next start, or a Check|removes nothing/)
  })

  it('the summary lines limit a review on a machine to Linux x86-64', () => {
    const b21 = changelog.find((e) => e.version === '2.1.3-beta.21')!
    expect(b21.highlights).toContain('and a Codex review asked for from it runs on that machine (Linux x86-64 so far).')
    const whatsNew = fs.readFileSync(path.resolve(__dirname, '../../../src/renderer/onboarding/WhatsNewV2Step.tsx'), 'utf8')
    // 2.1.3-beta.38 release sweep: remote sessions are no longer a Windows
    // preview behind a setting, so the line names neither.
    expect(whatsNew).toContain('Remote sessions: a Linux tab takes pictures; its Codex review runs there (x86-64 so far).')
    expect(TIPS_LIBRARY.find((x) => x.id === 'tip.review-on-machine')!.variants.primary.shortText).toBe('A Codex review from a Linux x86-64 tab runs there')
  })

  it('the new tips exist: Ctrl+V with a picture, Send to all sessions, and a review on a machine', () => {
    const ids = TIPS_LIBRARY.map((x) => x.id)
    for (const id of ['tip.paste-picture-ctrl-v', 'tip.command-send-to-all', 'tip.review-on-machine', 'tip.codex-claude-review-on-machine']) expect(ids, id).toContain(id)
    const ctrl = TIPS_LIBRARY.find((x) => x.id === 'tip.paste-picture-ctrl-v')!.variants.primary.body
    expect(ctrl).toContain('With only a picture on the clipboard, press **Ctrl+V** (**Cmd+V** on a Mac) in a Claude Code or Codex session and it pastes as a picture')
    expect(ctrl).toContain('With text on the clipboard, **Ctrl+V** pastes the text, as before.')
  })

  it('none of the new text uses an em dash, says Codex tab, or names a typed path for a picture', () => {
    const texts = [
      body('draw'), body('shortcuts'), body('machines'), body('code-review'), body('codex'), body('remote-sessions'),
      ...NEW_ISSUES.map((s) => issue(s) ?? ''),
      ...['tip.paste-image', 'tip.paste-picture-ctrl-v', 'tip.command-send-to-all', 'tip.review-on-machine', 'tip.codex-claude-review-on-machine', 'tip.remote-account-sign-in'].map((id) => TIPS_LIBRARY.find((x) => x.id === id)!.variants.primary.body),
    ]
    for (const text of texts) {
      expect(text, text.slice(0, 40)).not.toMatch(/—/)
      expect(text, text.slice(0, 40)).not.toMatch(/\bCodex tab\b/)
    }
    for (const text of [body('draw'), body('shortcuts'), ...NEW_ISSUES.map((s) => issue(s) ?? '')]) {
      expect(text, text.slice(0, 40)).not.toMatch(/(?<!never )types? (a line with )?the (image|picture)'s path|its file path typed/)
    }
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
    expect(p).toContain("Uninstalling always removes the program, the updates the app downloaded, the in-app browser's temporary files, and the copy of the installer that Setup leaves in the claude-conductor-updater folder")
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
    expect(p).toContain('Only when the uninstaller is started from its own folder while an install just for you also exists does Windows ask later, after Your data and the page that asks which install to remove, and if the uninstall then runs as a different Windows user from the one who chose Remove them, it removes none of the data and tells you so before it finishes.')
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
    expect(nshText).toContain(`DetailPrint "Kept AI Code Conductor's settings in the registry, because a data or resources folder was left as it is, so a reinstall finds it again."`)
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
    expect(p).toContain("Before it finishes, the uninstaller names in a message any downloaded update or in-app browser profile it could not remove, and, after Remove them, each folder where something of the app's stayed.")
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
    expect(flat).toContain('Only when the uninstaller is started from its own folder while an install just for you also exists does Windows ask later, after **Your data** and the page that asks which install to remove; if the uninstall then runs as a different Windows user from the one who chose **Remove them**, it removes none of the data, and tells you so before it finishes.')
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
  it('the Machines section says a held terminal outlives a frozen app, one taken over included, names the versions it does not cover, and says a lost one starts again in its folder, a partner by itself, and one lost again within the minute is not restarted, the note saying so', () => {
    // 2.1.3-beta.32 (lane L10): a lost terminal that starts again says nothing; a second loss is the Disconnected toast (lane L15)
    expect(body('machines')).toContain("A held terminal waits two minutes for the app to come back, and then ends. While the app is still running but stops answering for a while (it froze), a held terminal does not end, one the app took over after a crash or an update included: once the app answers again, its tab shows it again with what it printed meanwhile. A terminal that a version before 2.1.3-beta.24 started is not kept this way. If a tab's held terminal was lost all the same, the tab starts it again on its own in its folder, at most once a minute, and says nothing when that works. Lost again within that minute, it is not restarted: its tab's toast says Disconnected, with Reconnect, which starts it again (point at Disconnected for why). A partner terminal starts again by itself: the session beside it is left as it is.")
  })
  it('the Machines section says a held session outlives a frozen app, one taken over included, names the versions it does not cover (the recheck), and a lost one starts again, resuming a Claude Code conversation and claiming no resume for Codex, one lost again within the minute is not restarted, the note saying so, and its partner terminal left running with its output', () => {
    // 2.1.3-beta.32 (lane L10): a lost terminal that starts again says nothing; a second loss is the Disconnected toast (lane L15)
    expect(body('machines')).toContain("On Windows such a session outlives a crash, or the app being ended in Task Manager: it waits 30 minutes for the app, and at the next start its tab comes back on the same running session, on the same account, with nothing asked (Known issues and workarounds lists what still ends one). While the app is still running but stops answering for a while (it froze), such a session keeps running, one taken over after an update included, and its tab shows it again once the app answers. A session that a version before 2.1.3-beta.24 started is not kept this way: if it is lost, its tab only starts again. If a tab's session was lost all the same, the tab starts again on its own, at most once a minute, and says nothing when that works: a Claude Code session resumes the conversation it was on, or offers the resume list when the app does not know it, and a Codex session starts as its Restart starts it. Lost again within that minute, it is not restarted: its tab's toast says Disconnected, with Reconnect (point at Disconnected for why). A partner terminal that still runs is left running, its output still on screen.")
  })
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
  it('the Settings help line for Classic terminal copy/paste says the same, and no longer that any right-click pastes', () => {
    const settings = fs.readFileSync(path.join(__dirname, '../../../src/renderer/components/SettingsPage.tsx'), 'utf8')
    expect(settings).toContain('with nothing selected, right-click on the input line (the prompt, or the box drawn around it) to paste. A right-click anywhere else in the terminal opens the menu, with Paste in it, so a stray click never pastes.')
    expect(settings).not.toContain('right-click with nothing selected to paste')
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

  it('the Account usage page section gives the pace, the back-off and who is read', () => {
    const a = body('accounts')
    expect(a).toContain('A slow background check reads idle accounts to catch use made elsewhere, and reads their usage only: one request at a time, at least 10 minutes apart, and each account at most once every 3 hours, never while its last reading is newer than that.')
    expect(a).toContain('It reads a Claude Code account only while the sign-in stored for it is still valid.')
    expect(a).toContain('for the time Anthropic names or, when it names none, for a wait that starts at 15 minutes and doubles up to 4 hours')
    expect(a).toContain('A check that fails for another reason is tried again 3 hours later, never over and over; an account whose sign-in Anthropic refused is not checked again until it is signed in again')
    expect(a).not.toContain('about 2 minutes and doubles up to 30')
    expect(a).not.toContain('at most one every few minutes')
    expect(a).not.toContain('refresh is in flight')
    // Owner, 12 Dec 2026: Refresh reads one account in No reading since reset.
    expect(a).toContain('The page asks for no reading itself, from Anthropic or through Codex, except Refresh (below)')
    expect(a).toContain('Refresh, on such an account\'s card and in its details, reads that one account now: at most once a minute, never while a rate limit holds its host, and never renewing a sign-in')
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
    expect(a).toContain("Sign in again, in a Claude Code account's details menu, resets its forced sign-in countdown and opens a terminal for it.")
    expect(a).not.toContain('a Codex card has no menu.')
    expect(body('privacy')).toContain('the app\'s slow background check of idle accounts can ask Codex to run its own usage check in that account\'s folder')
    expect(body('privacy')).toContain('That happens at most once every 3 hours for each account')
    expect(body('known-issues')).toContain('For an account with no session open, the app\'s slow background check reads it again, at most once every 3 hours.')
    for (const s of APP_KNOWLEDGE_SECTIONS) expect(s.body).not.toContain('Read usage again')
  })

  it('known issues: the lapsed-sign-in estimate, and a helper tab\'s figures that carry no email, each with a workaround', () => {
    const lapsed = issue('An idle Claude Code account whose sign-in has lapsed is not read in the background')
    expect(lapsed).toBeDefined()
    expect(lapsed!).toContain('its figures marked ~, and its details say Last reading, how long ago, and estimate')
    expect(lapsed!).toContain("Workaround: open a session on the account, or choose Sign in again in its details' menu")
    expect(body('known-issues')).not.toContain('The primary account may keep its last reading until a session runs on it.')
    const helper = issue('Accounts page and the session helper (preview):')
    expect(helper).toBeDefined()
    expect(helper!).toContain('the figures the tab reports carry no email')
    // Owner, 12 Dec 2026: a figure that disagrees with the account's reading is not filed.
    expect(helper!).toContain('A figure whose reset times disagree with that account\'s last reading is not filed, but if you sign in as another account inside that tab with /login, figures that do not yet disagree can go on showing on the first account\'s line until the tab starts again.')
    expect(helper!).toContain('a tab that attaches to a kept session uses the account kept for its launch')
    expect(helper!).toContain('Workaround: change a tab\'s account with Switch Account rather than /login, or Restart the tab after a /login')
    // The refusal's bound (ADR-042): a held reading that was another account's.
    expect(helper!).toContain('If the account\'s last reading was itself another account\'s, filed by an earlier version of the app, the tab\'s own figures are not filed until that reading is replaced: when a session on this computer reports for the account, when its limit resets (at most 7 days for the weekly one), or, once the tab is closed and only while this computer\'s stored sign-in for the account is still valid, when the background check reads it (within about 3 hours of the close).')
    expect(helper!).toContain('Workaround: open a session on that account on this computer; closing the tab for a while helps only while that sign-in is still valid.')
    expect(helper!).not.toContain('Workaround: close the tab for a while, or')
    for (const text of [body('accounts'), body('privacy'), lapsed!, helper!]) expect(text).not.toContain(EM_DASH)
  })

  // Lines open on their own, one shape, and what
  // is the same for the whole page said once. 2.1.3-beta.31
  // (lane L11): the dashboard replaced the open lines with a details bar on
  // the right, the sort with tiles and contexts, and the per-limit bars with
  // one figure a line; the details hold every limit with its reset.
  it('the Accounts page as #517 built it, as the beta.31 dashboard says it: the rate limit once, the estimate marked', () => {
    const a = body('accounts')
    expect(a).not.toContain('Click a line to open it, and again to close it')
    expect(a).not.toContain('one line is open at a time')
    // 2.1.3-beta.32 (lane L10): a state is a word or two, its sentence on hover
    expect(a).toContain("the page says Rate limited, retries in, with a countdown, under its contexts (Background check rate limited, when you point at it), once for the whole page, while each idle card keeps its last reading; an account's details say Rate limited, with Next check in and the same countdown")
    expect(a).not.toContain('Usage heading says')
    expect(a).not.toContain('each idle line says Rate limited')
    // The SSH tab's account is the one the home folder's .claude.json names
    // on its machine: a known issue while the shim does not read
    // CLAUDE_CONFIG_DIR.
    const configDir = issue('Accounts page and SSH tabs:')
    expect(configDir).toBeDefined()
    expect(configDir!).toContain('matched to one of your accounts by the email in the .claude.json file in your home folder on that machine')
    expect(configDir!).toContain('Workaround: leave CLAUDE_CONFIG_DIR unset on that machine for the tabs the app opens.')
    expect(configDir!).not.toContain(EM_DASH)
    // How many tabs run on an account: its details name them (the details'
    // Running part lists the tab titles, with no count).
    expect(flat('docs', 'USER_GUIDE.md')).toContain("An account's details name the tabs running on it, under **Running**, and Escape closes the details.")
    expect(flat('docs', 'USER_GUIDE.md')).not.toContain('says how many tabs run on it')
    const tour = JSON.stringify(trainingSteps)
    expect(tour).toContain('its details name the tabs running on it, under **Running**')
    expect(tour).not.toContain('says how many tabs run on it')
    expect(tour).not.toContain('open line')
    // A reset on every limit, counting down from now, with the
    // exact day and time on hover; in the details since beta.31. 2.1.3-beta.33
    // (lane V2's mockup v2): each limit is a pie and its hours as one number.
    expect(a).not.toContain('in place of a reset time')
    expect(a).not.toContain('named over the bar')
    expect(a).toContain('Its details show each limit the account reports (the 5-hour one only while it is used up and the week is not), each as a pie with how much is used and the hours to its reset as one number, rounded up, for example 14 h; a used-up limit counts the hours until it is back, and a limit whose reset time has passed with no newer reading says No reading since reset, with the age of the last reading. Hover over it for the exact day and time.')
    expect(a).not.toContain('each with its dot, how much is used')
    // Owner, 12 Dec 2026: a window past its reset with no newer reading is
    // not known, never 0%.
    expect(a).toContain('A limit whose reset time has passed with no newer reading is not known, never 0%: it says No reading since reset, with the age of the last reading')
    expect(a).toContain('A limit window whose reset time has passed since the last reading says No reading since reset, with the age of the last reading, instead of an old figure or 0%.')
    for (const s of APP_KNOWLEDGE_SECTIONS) expect(s.body, s.id).not.toContain('0% used and says how long ago it reset')
    for (const s of APP_KNOWLEDGE_SECTIONS) expect(s.body, s.id).not.toContain('with the time it reset')
    // The sort is gone: the groups order the lines, Available by room.
    expect(a).not.toContain('Sort the lines')
    expect(a).not.toContain('Resets soonest')
    const usageTip = TIPS_LIBRARY.find((x) => x.variants.primary.title === 'Account Usage, Without the Extra Calls')!.variants.primary.body
    expect(usageTip).not.toContain('Resets soonest')
    // 2.1.3-beta.33 (lane V2's Accounts page v2, its words by lane SB): one card each, a pie of the week.
    expect(usageTip).toContain('The cards are grouped **In use**, **Available** (most room first) and **Not usable now**.')
    expect(usageTip).toContain('Each card is one pie of the week used, with its share beside it (53%, for example): green under 50%, yellow from 50%, red from 90%')
    expect(APP_KNOWLEDGE_SECTIONS.some((s) => s.body.includes("On a Codex account's line on the Accounts page, a limit whose reset time has passed says No reading since reset, with the age of the last reading, and Refresh reads that account now."))).toBe(true)
    expect(usageTip).toContain('a limit whose reset has passed saying **No reading since reset** and the age of that reading, never 0%')
    // 2.1.3-beta.32 (lane L10): the Accounts page shows one card per account
    expect(a).toContain("the card shows the account's last reading with its figures marked ~, and its details say it is waiting for its session's first reading")
    // 2.1.3-beta.31 (lane L2f): the page's foot is gone, and with it What
    // account isolation changed; a launch that needs action is one line in
    // the account's details (lane L11b writes the words L2f handed over).
    expect(body('settings-scope')).toContain("A session that was refused, or that started with its project settings unchecked, shows one line in that account's details on the Accounts page (under Running), and What to do there says why and what to change. What was left out for each launch is written to the app log.")
    expect(body('settings-scope')).not.toContain('What account isolation changed')
    expect(body('settings-scope')).not.toContain("open the account's line.")
    const usage = TIPS_LIBRARY.find((x) => x.variants.primary.title === 'Account Usage, Without the Extra Calls')!.variants.primary.body
    expect(usage).toContain("waits out any rate limit with a countdown under the page's contexts.")
    expect(usage).not.toContain('countdown on the lines')
    expect(usage).toContain('its figures are marked **~**, and its details say **Last reading**, how long ago, and **estimate**.')
    for (const text of [a, body('settings-scope'), usage]) expect(text).not.toContain(EM_DASH)
  })

  it('the tips say the same', () => {
    const usage = TIPS_LIBRARY.find((x) => x.variants.primary.title === 'Account Usage, Without the Extra Calls')!.variants.primary.body
    expect(usage).toContain('one request at a time, at least 10 minutes apart and each account at most every 3 hours')
    expect(usage).toContain('The app never renews a sign-in itself: Claude Code renews it when you next open a session on the account.')
    expect(usage).toContain('the same background check asks Codex to run its own usage check')
    expect(usage).not.toMatch(/renews itself|Read usage again|refreshes a signed-in account/)
    const net = tip('tip.transparency.network-activity')
    expect(net).toContain('at most once every 5 minutes for each account, only when statusline is enabled, and none while the app waits out a rate limit.')
    expect(net).toContain('one request at a time, at least 10 minutes apart, each account at most once every 3 hours')
    expect(net).toContain('only in the app\'s slow background check of idle accounts, at most once every 3 hours for each')
    expect(net).not.toMatch(/platform\.claude\.com|Read usage again|once per Claude Code command/)
  })

  it('README, PRIVACY.md and the user guide name no renewal and no read on opening the page', () => {
    const readme = flat('README.md')
    const privacy = flat('PRIVACY.md')
    const guide = flat('docs', 'USER_GUIDE.md')
    expect(readme).toContain('The app never renews a sign-in itself: Claude Code renews an account\'s sign-in when you open a session on it')
    expect(readme).toContain('the app checks the usage of idle accounts still signed in, Claude Code\'s and Codex\'s, in the background, one at a time, at least 10 minutes apart and each account at most every 3 hours')
    expect(readme).toContain('which runs only in the app\'s slow background check of idle accounts, at most once every 3 hours for each Codex account you added')
    expect(privacy).toContain('at most once every 5 minutes for each account, and on this computer none while the app waits out a rate limit')
    expect(privacy).toContain('one request at a time, at least 10 minutes apart, each account at most once every 3 hours, only while the account\'s stored sign-in is still valid')
    expect(privacy).toContain('| Only in the app\'s slow background check of idle accounts: one request at a time, at least 10 minutes apart, each account at most once every 3 hours, about a second each.')
    expect(guide).toContain('that CCC\'s slow background check of idle accounts asks Codex to run in that account\'s own folder')
    for (const text of [readme, privacy, guide]) {
      expect(text).not.toContain('Read usage again')
      expect(text).not.toContain('renews its sign-in by itself')
      expect(text).not.toContain('platform.claude.com')
    }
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
      'and your Codex accounts are on the Accounts page. Test connection is now Check sign-in, in the Sign-in part of each Codex account\'s details there',
      "To stop confirming, add a Codex account with Add account on the Accounts page and choose Make default in its details' menu.",
      'so add a Codex account with Add account on the Accounts page.',
      // 2.1.3-beta.36 (lane SVS): one Account for each assistant under Sentinel.
      'or to add a Codex account with Add account on the Accounts page and choose it there.',
      'the Accounts page lists your Codex accounts and whether each is signed in',
      // 2.1.3-beta.32 (lane L10): a state is a word or two, its sentence on hover
      "On the Accounts page, such an account reads Can't check here (point at it for why), not Signed out.",
      'Check the Accounts page, then try again.',
      // 2.1.3-beta.32 (lane L10): the Accounts page shows one card per account
      "or use Make active in the account's card menu on the Accounts page (right-click its card).",
      'Workaround: add that account on this computer (Add account, on the Accounts page), then Restart the tab.',
      'rename yours, or add a Codex account with Add account on the Accounts page and run the session on it.',
      "The Accounts page says plainly, in the account's details (under Running), when a session was refused and why",
      'add a Codex account with Add account on the Accounts page and choose Use an API key:',
      "add a Codex account with Add account on the Accounts page, choose Make default in its details' menu,",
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
    expect(all).toContain('its card on the Accounts page shows its last reading with its figures marked ~')
    // 2.1.3-beta.31: the line keeps its sign-in state (the
    // Sign-in column, ledger.ts signInCellOf); Check sign-in's answer and the
    // account's menu are in its details (AccountDetails.tsx).
    expect(all).toContain("choose Sign in again in its details' menu;")
    expect(all).toContain("showing on the first account's line until the tab starts again")
    expect(all).toContain("its line shows the last reading from that account's latest session")
    expect(all).toContain('so its details read Confirm each launch and Cannot run reviews')
    expect(all).toContain('then Check sign-in in its details.')
    // 2.1.3-beta.32 (lane L10): a state is a word or two, its sentence on hover
    expect(all).toContain('its sign-in reads Needs attention')
    expect(all).toContain("shows the answer in the account's details as a state")
    expect(all).toContain('Its sign-in then reads Needs attention (point at it for why)')
    expect(tipBody).toContain('otherwise its line shows the last reading from its latest session')
    expect(tipBody).toContain('An account says **Sign in again**')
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

  it("the chatgpt.com row signs out, and says who it is signed in as (F19, F1)", () => {
    expect(all).toContain('Sign out on that row clears it, and archiving the account clears it first')
    expect(all).toContain("and Sign out on the account's chatgpt.com row still clears the sign-in.")
    // 2.1.3-beta.31: the chatgpt.com row is in the account's
    // details (SignInLayers.tsx), not on its line.
    expect(all).toContain("the chatgpt.com row of the account's details then says it is signed in as that email, and since when.")
    expect(all).toContain("Choose Sign in on the chatgpt.com row of the account's details on the Accounts page,")
    expect(all).not.toContain("Sign out of chatgpt.com in the account's menu")
    expect(all).toContain('saying who it is signed in as and since when')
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
    // Its place in the Feature tour: after the Providers and Accounts card.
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

  // Round 3, F3: the chatgpt.com record-file known issue called the account's
  // place a row. On the page each account is a line.
  it("the chatgpt.com record-file known issue says the account's line, not its row (round 3, F3)", () => {
    // 2.1.3-beta.31: the chatgpt.com row is in the details.
    expect(all).toContain("and the chatgpt.com row of each Codex account's details on the Accounts page then reads as not signed in.")
    expect(all).not.toContain("each Codex account's row then reads")
    // 2.1.3-beta.38 (MENU38 PR 2): the session's menu shows the item greyed, with its why.
    expect(all).toContain("is left as it is: the account's details on the Accounts page and the browser pane say so, the session's menu shows Sign in to chatgpt.com greyed with Needs newer app (the reason on hover),")
    expect(all).not.toContain("is left as it is: the row, the session's menu")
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
    expect(tip).toContain('**Sign in again**, **Make reviewer** and **Remove** on a Claude Code account; **Make default**, **Make reviewer**, **Sign out of Codex** and, once it is inactive, **Archive** on a Codex account.')
    expect(tip).not.toContain('holds the rest: **Make default**, **Make reviewer**, **Remove** or **Archive**.')
    // Settings, General: the per-limit toggles' hint named a view that is gone.
    const settings = flat('src', 'renderer', 'components', 'SettingsPage.tsx')
    expect(settings).not.toContain('open the account usage view')
    expect(settings).toContain('once your usage limits load (start a session once).')
    // The Hello Codex showcase's drawing of the page carries the page's own button.
    const art = flat('src', 'renderer', 'onboarding', 'codex-art.tsx')
    expect(art).not.toContain('Add Codex account')
    expect(art).toContain('>Add account</span>')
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
    'A refused argument says why under the field: what that option does and, where the app has its own control for the same thing, which one to use instead, such as Model, Effort, Permissions, the Working directory (Remote directory over SSH), or the resume list a session opens with and Restart.',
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
      ['Working directory (Remote directory over SSH)', '--worktree'],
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
      'A **channel** is an MCP server that can push messages into a Claude Code conversation',
      'Messages can then arrive in the session that nobody typed, so load only channels you trust.',
      "Put it in the config's **Arguments**, right after `--channels` or `--dangerously-load-development-channels`, as `server:<name>` (a server in the session's MCP settings) or `plugin:<name>@<marketplace>`, several separated by spaces",
      '**--channels** loads channels on the approved list; the development option also loads ones that are not, and Claude Code shows its own warning when the session starts.',
      "An argument the app refuses says why under the field, and names the app's own control to use instead where it has one.",
    ]) expect(p.body).toContain(said)
    expect(`${p.shortText}\n${p.title}\n${p.body}\n${p.focusHint}`).toMatch(/^[\x20-\x7e\n]*$/)
    // Its focus hint names the dialog's own section and field.
    expect(p.focusHint).toBe('Edit config -- More, Startup, Arguments')
    const groups = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'renderer', 'components', 'config-editor', 'groups.tsx'), 'utf8')
    const places = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'renderer', 'components', 'config-editor', 'places.ts'), 'utf8')
    expect(places).toMatch(/startup: 'Startup'/)
    expect(groups).toContain('name="Arguments"')
  })

  it('every channel the tip gives as an example is one the rule takes', () => {
    const examples = [...tip()!.variants.primary.body.matchAll(/`(--(?:channels|dangerously-load-development-channels) [^`]+)`/g)].map((m) => m[1])
    expect(examples.length).toBeGreaterThanOrEqual(2)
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
    const taken = /Taken, each spelled exactly and its value after an = sign: (.*?)\. For that last one/.exec(s)
    expect(taken).not.toBeNull()
    const named = new Set([...taken![1].matchAll(/--([a-z]+(?:-[a-z]+)*)/g)].map((m) => m[1]))
    expect([...named].sort()).toEqual([...CLAUDE_ALLOWED.keys()].sort())
    for (const v of ['--mcp-config=/srv/mcp.json', '--plugin-dir=/srv/plugin', '--plugin-dir-no-mcp=/srv/plugin', '--strict-mcp-config', '--agent=reviewer', '--teammate-mode=in-process', '--allow-dangerously-skip-permissions']) {
      expect(problem(v, 'posix'), v).toBeNull()
    }
    expect(problem('--mcp-config=C:\\mcp\\mcp.json', 'windows')).toBeNull()
    expect(problem('--teammate-mode=tmux')).toContain('in tmux or iTerm2 panes outside this tab')
    // What a taken option does, as the tab's tooltip and the dialog say it.
    expect(s).toContain('--strict-mcp-config, which loads only the app\'s MCP servers and any --mcp-config file, not the project\'s or your own')
    expect(claudeExtraArgsMarks('--strict-mcp-config').lines.join(' ')).toContain('only the app\'s MCP servers and any extra MCP config file load; the project\'s and your own do not')
    expect(s).toContain('whose definition can set its own tools, model and permission mode')
    expect(claudeExtraArgsMarks('--agent=reviewer').lines.join(' ')).toContain('whose definition can set its own tools, model and permission mode')
    expect(s).toContain('the dialog warns under the field that Bypass skips every permission prompt, including file writes and shell commands, and that with this option Claude Code can also run most edits and commands in plan mode before a plan is approved.')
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
    expect(s).toContain('a path with a space, an accented letter, an apostrophe or ~ cannot be given here (see Known issues and workarounds)')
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
    expect(s).toContain('--settings would replace the settings file the app gives every session (put settings of your own in the project\'s .claude/settings.local.json)')
    expect(problem('--settings=x')).toContain('put settings of your own in the project\'s .claude/settings.local.json')
    expect(s).toContain('(put each agent in a file in the project\'s .claude/agents folder, and run one with --agent=<name>)')
    expect(problem('--agents=x')).toContain('put each agent in a file in the project\'s .claude/agents folder, and run one with --agent=<name>')
    expect(s).toContain('(make the worktree first, and set its folder as the Working directory)')
    expect(problem('--worktree')).toContain('Make the worktree first, and set its folder as the Working directory')
    // Every kept option the Feature Guide names gives the reason the app shows
    // under the field: [the option as typed, the guide's words, the words of the
    // rule's own reason that the guide's carry].
    const kept: ReadonlyArray<readonly [string, string, string]> = [
      ['--tmux', '--tmux works only with --worktree (to keep a session running on a host, connect as SSH Persistent)', 'to keep a session running on a host, connect as SSH Persistent'],
      ['--session-id=x', "--session-id sets the conversation's id, which the app gives each session itself and its resume and status line follow", 'its resume and its status line follow'],
      ['--prefill=x', '--prefill and --prefill-b64 put text in the prompt when the session starts, where the app expects an empty prompt (a prompt button set to Type it only puts its text in the prompt without sending it)', 'where the app expects an empty prompt to type into; a prompt button set to Type it only puts its text in the prompt without sending it'],
      ['--prefill-b64=x', '--prefill and --prefill-b64 put text in the prompt when the session starts', 'where the app expects an empty prompt to type into'],
      ['--bare', "--bare starts Claude Code without its hooks and the sign-in it keeps, so the app's hooks and status line do not run", "so the app's hooks and status line do not run"],
      ['--safe-mode', "--safe-mode turns off every customization, the app's hooks, status line and tools with them (run it in a Terminal only tab)", 'run claude --safe-mode in a Terminal only tab'],
      ['--plugin-url=x', '--plugin-url downloads a plugin at every start (download it once and give its folder with --plugin-dir=<folder>)', 'download it once, and give its folder with --plugin-dir=<folder>'],
      ['--messaging-socket-path=x', '--messaging-socket-path lets another program send messages into the conversation through a socket that nothing in the tab shows (a channel does that in the open)', 'a channel does that in the open'],
      ['--watch-artifact=x', "--watch-artifact puts a Claude artifact's new versions and comments into the conversation, text nobody in the session typed", 'text nobody in the session typed'],
      ['--project-config-root=x', "--project-config-root reads the project's settings and .mcp.json from another folder than the Working directory", "reads the project's settings and .mcp.json from another folder"],
      ['--managed-settings=x', '--managed-settings gives policy settings, which only a program that starts Claude Code for its own use passes', 'gives policy settings, which only a program that starts Claude Code for its own use passes'],
      ['--client-data-url=x', '--client-data-url loads a signed configuration document from a web address and stops the start when it cannot', 'loads a signed configuration document from a web address, and stops the start when it cannot'],
    ]
    for (const [v, guide, rule] of kept) {
      expect(s, v).toContain(guide)
      expect(problem(v, 'posix'), v).toContain(rule)
    }
    expect(s).not.toContain('are refused too.')
    expect(s).toContain('--setting-sources and --restricted are refused for now: the settings file the app gives every session carries your user settings and the hooks of your user, project and local settings files, so neither would keep out what it names, and under --restricted a project\'s hooks would still run; run claude with either in a Terminal only tab.')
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
    expect(s).toContain('The app types nothing into that warning: open the tab and answer it yourself, at each start (see Known issues and workarounds).')
    expect(readClaudeScreenWhy(DEV_CHANNELS_WARNING).screen).toBe('blocked')
  })

  it('Known issues: what was not started for real, the warning the app does not answer, the path limits, and arguments left out', () => {
    const tried = issue('Arguments (Claude Code): the options taken from this release were started with the real Claude Code only through the session helper on a Linux machine')
    expect(tried).toContain('a channel loaded with --dangerously-load-development-channels on an x86-64 and an arm64 machine, and each of the seven other options on an x86-64 machine.')
    expect(tried).toContain('--channels itself, which loads only a channel on the approved list, was not started.')
    expect(tried).toContain('Not tried yet with the real Claude Code: a session on this computer, on any system')
    expect(tried).toContain('and a Mac or a Windows machine through the session helper.')
    expect(tried).not.toContain('the usual SSH path')
    expect(tried).toContain('so that the app types nothing into that warning is shown by the app\'s unit tests only.')
    expect(CLAUDE_ALLOWED.size).toBe(7)
    const warning = issue('Arguments (Claude Code): a session started with --dangerously-load-development-channels can stop')
    expect(warning).toContain('The app does not answer it for you, and the tab has no mark of its own for that warning yet')
    expect(warning).toContain('Workaround: after you start or restart such a session, open its tab and answer the warning.')
    const paths = issue('Arguments (Claude Code): the field cannot hold a space inside a value')
    expect(paths).toContain('Workaround: copy the file or folder to a folder on the machine the session runs on whose full path has none of these, and give that full path.')
    const sources = issue('Arguments (Claude Code): --setting-sources and --restricted are refused for now.')
    expect(sources).toContain('The settings file the app gives every session carries your user settings and the hooks of your user, project and local settings files, and Claude Code reads that file under both options, so neither would keep out what it names, and under --restricted a project\'s hooks would still run.')
    expect(sources).toContain('They are taken once the settings the app gives a session follow the options of its launch.')
    expect(sources).toContain('Workaround: run claude with either option in a Terminal only tab.')
    for (const v of ['--setting-sources=project', '--restricted']) {
      expect(problem(v), v).toContain('the settings file the app gives every session carries your user settings and the hooks of all three')
      expect(problem(v), v).toContain('run claude')
      expect(problem(v), v).toContain('in a Terminal only tab')
    }
    const saved = issue('Saved Claude Code extra CLI arguments that the rule now refuses are left off when the session starts')
    // 2.1.3-beta.32 (lane L10): a tab's notices rise as a toast out of its status line (lane L19)
    expect(saved).toContain('its tab\'s toast says CLI arguments left out at that start (point at it for the reason), the tab and its row in the sidebar wear a slashed circle that says why (a tab of an SSH config that does not name its system may show no circle for a Windows drive path left out for a Mac or Linux machine; the toast still says so), and the config\'s dialog says why under the field.')
    // That exception is the tab's own: it reads no added machines, so an SSH config that does not name Windows is not known, and the rule takes the drive path there.
    expect(claudeTabArgMarks({ extraArgs: '--mcp-config=C:\\mcp\\mcp.json', sessionType: 'ssh', sshConfig: { host: 'box', user: 'me' } as never }, 'win32')).not.toBeNull()
    expect(claudeTabArgMarks({ extraArgs: '--mcp-config=C:\\mcp\\mcp.json', sessionType: 'ssh', sshConfig: { host: 'box', user: 'me' } as never }, 'win32')?.leftOut).toBeNull()
    expect(claudeExtraArgsMarks('--mcp-config=C:\\mcp\\mcp.json', { host: 'posix' }).leftOut).toContain('is a Windows drive path, and this session runs on a Mac or Linux machine')
    expect(saved).toContain('Workaround: start with an option,')
    for (const text of [tried, warning, paths, saved, body('sessions')]) {
      expect(text).not.toMatch(/\u2014/)
      expect(text).not.toMatch(/\bCodex tab\b/)
    }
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

  it('an arm64 machine: tried by hand with a Claude Code tab, not by the app\'s tests; nothing else in the entry changes', () => {
    const k = issue('Image paste (preview): Alt+V and Snap into a Claude Code tab through the session helper')
    expect(k).not.toContain('An arm64 machine, such as a Raspberry Pi, has not been tried yet.')
    expect(k).toContain('On an arm64 machine, a paste into a Claude Code tab through the session helper was tried by hand on a Raspberry Pi 5 with 2.1.3-beta.30, and from 2.1.3-beta.42 in the app\'s tests on a Linux arm64 test machine for Claude Code and Codex; a Codex session on a Raspberry Pi has not been tried.')
    expect(k).toContain('On a Mac you added, Apple silicon or Intel, a paste or Snap into a tab through the helper goes the same way from 2.1.3-beta.42, with the session helper putting the picture on that Mac\'s clipboard; a whole paste into Claude Code and Codex was run on an Apple silicon Mac with macOS 26 (see Image paste into a tab on a Mac you added).')
    expect(k).not.toContain('a whole paste from the app over SSH to a Windows machine has not been tried yet')
  })

  it('the hint for a picture that may already be at the prompt or sent, its two narrow cases, and its workaround', () => {
    const k = issue('Image paste: in a Claude Code session, when the app cannot tell whether a picture you pasted reached the prompt')
    expect(k).toContain('the hint says the picture may already be at the prompt or sent with it, and to check the prompt or the conversation for [Image #N].')
    expect(PASTE_MAY_BE_SENT_NOTE).toContain('it may already be at the session\'s prompt or sent with it: check the prompt or the conversation for [Image #N]. If it is not there, press Alt+V in the session to paste it.')
    expect(k).toContain('While the HTTP Hooks Gateway switch in Settings, Hooks is on, the hint goes away as soon as you send the prompt.')
    expect(k).toContain('In two narrow cases a paste that did fail shows no hint at all, because the app takes the picture of an earlier prompt for the new one: you sent a prompt that held an earlier picture just before you pressed the key, or the session\'s screen could not be read around the key and you sent a prompt that held an older picture.')
    expect(k).not.toContain('that hint shows for a paste that did fail')
    expect(k).toContain('Workaround: after a paste, whatever the hint says, and also when none shows, look for [Image #N] at the prompt, or in the conversation if you sent it, and press Alt+V in the session only if it is not there.')
    const windows = issue('Image paste: on Windows, Claude Code reads the clipboard by starting Windows PowerShell')
    expect(windows).toContain('that the picture may already be at the prompt or sent with it.')
    expect(windows).toContain('Workaround: check the session\'s prompt, or the conversation if you sent it, for [Image #1];')
    for (const text of [k, windows]) expect(text).not.toMatch(/\u2014|\bCodex tab\b/)
  })

  // The watch's own answer decides what the entry may say about the two
  // narrow cases (lane L7f's windows): the hook of an earlier prompt, carrying
  // more picture placeholders than the prompt held at the start, answers
  // 'placeholder' at once, and that answer shows no hint. A hook that carries
  // none leaves the wait to end on the may-be-sent line.
  it('the two narrow cases: the watch answers a placeholder for a paste that did fail, so no hint shows; a prompt with no picture ends on the may-be-sent line', async () => {
    vi.resetModules()
    vi.doMock('../../../src/main/debug-logger', () => ({ logInfo: () => {} }))
    vi.doMock('../../../src/main/canvas/claude-marker-typing', () => ({ queueClaudeMarkerLine: () => {}, askClaudePrompt: async () => null }))
    vi.doMock('../../../src/main/canvas/decision-inbox', () => ({ readsHookReplyBy: () => false }))
    const { pasteClaudeClipboard } = await import('../../../src/main/providers/claude/run-screen')
    const { PASTE_MAY_BE_SENT_WHY } = await import('../../../src/shared/clipboard-paste')
    const typing = { leave: '', wholeWrites: false, live: () => true, write: () => {}, settled: async () => {} } as never
    const run = (reads: () => number | null, sent: { prompts: number; images: number }) => {
      let t = 0
      return pasteClaudeClipboard('\x16', null, { placeholderWaitMs: 10000, enterDelayMs: 0 }, typing, {
        placeholders: async () => reads(),
        sleep: async (ms: number) => { t += ms },
        now: () => t,
        sentSince: () => sent,
      })
    }
    // (a) an earlier prompt with a picture was sent before the key, its hook
    // came after it; the prompt reads empty, and the new paste failed.
    expect(await run(() => 0, { prompts: 1, images: 1 })).toEqual({ outcome: 'placeholder' })
    // (b) the screen could not be read before or after the key, and a prompt
    // that held an older picture was sent meanwhile.
    expect(await run(() => null, { prompts: 1, images: 1 })).toEqual({ outcome: 'placeholder' })
    // A prompt that held no picture is not taken for one: the wait ends on the
    // may-be-sent line, which the entry says to check against [Image #N].
    expect(await run(() => 0, { prompts: 1, images: 0 })).toEqual({ outcome: 'no-placeholder', why: PASTE_MAY_BE_SENT_WHY })
    vi.doUnmock('../../../src/main/debug-logger')
    vi.doUnmock('../../../src/main/canvas/claude-marker-typing')
    vi.doUnmock('../../../src/main/canvas/decision-inbox')
    vi.resetModules()
  })

  it('the Accounts entry: the email is the account, and settings are shared less what picks the account', () => {
    const a = body('accounts')
    expect(a).toContain('Logins never mix between accounts, while memory, projects, history and your settings are shared (less anything that could change which account a session signs in as; see Which settings apply where), so switching never loses your place.')
    expect(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'settings-scope')!.title).toBe('Which settings apply where')
    expect(a).toContain('For a Claude Code account, the email is the account; its name is only a label you can change.')
    const all = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')
    expect(all).not.toContain('What account isolation changed')
    expect(all).not.toContain('under the account\'s line, when a session was refused')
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
    expect(t).toContain('Restart, at the right of every session\'s status line, on this computer and on another machine alike, for Claude Code and Codex')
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
    expect(tip).toContain('**Reconnect**')
  })

  it('a known issue names the update a machine cannot take yet, with its workaround', () => {
    // Review fix round 1: an update that can never install is not advertised,
    // and the workaround reads the machine's new version first.
    expect(body('known-issues')).toContain('Restart with a Codex update on another machine through the session helper (preview): Codex has no install step on a Windows machine, so no Codex update is advertised there')
    expect(body('known-issues')).toContain('A Codex installed with OpenAI\'s own installer has no install step either')
    expect(body('known-issues')).toContain('for a machine, press Check on the Machines page so the app reads the new version; then press Restart.')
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
    expect(tip.focusHint).toBe('Title bar -- Sentinel; Settings > General -- under Sentinel')
  })

  it('the Sentinel count tip says amber is for warnings and names no one cause: the model checks raise amber too (SENT39)', () => {
    const tip = TIPS_LIBRARY.find((x) => x.id === 'tip.sentinel-mark')!.variants.primary
    expect(tip.body).toContain('**red** for breaking findings (the app\'s own checks, such as a version too old to run), **amber** for warnings.')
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

  it('the session helper text: This computer\'s partner of an SSH tab starts inside it, the machine\'s partner does not', () => {
    // main starts it as a plain shell here (no ssh block), so a plain-terminal spawn hands it to the helper.
    const k = body('machines')
    expect(k).toContain('and This computer\'s partner terminal beside a session on another machine start inside the session helper')
    expect(k).toContain('SSH sessions and the partner terminal on their machine, a terminal run as administrator')
    expect(k).not.toContain('SSH sessions and their partner terminals, a terminal run as administrator')
    expect(guide()).toContain('SSH tabs and the partner terminal on their machine, a terminal run as administrator')
    expect(guide()).toContain('or This computer\'s partner terminal of a session on another machine, keeps running if the app crashes on Windows')
  })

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

  it('the known issue covers both ways in, and keeps the way out', () => {
    const k = issue('A Codex account whose sign-in is already another account here')
    expect(k).toContain('(two accounts added before this version on one ChatGPT sign-in, where the first one checked keeps that sign-in, or one signed in again in its own folder as another of your accounts) reads Needs attention.')
    expect(k).toContain('Still my account cannot clear it, and Sign in again is not offered while it reads Needs attention.')
    expect(k).toContain('Workaround: if both are the same account, turn the Active switch of the one that reads Needs attention off and archive it; if not, choose Sign out of Codex in its menu, then Still my account, then Sign in again as the ChatGPT account it should be.')
    expect(body('known-issues')).not.toContain('Two Codex accounts added before this version on one ChatGPT sign-in:')
  })

  it('each hold sentence in the Feature Guide points to it, and the no-record clause says it is held', () => {
    expect(all()).toContain('until you press Still my account (for a sign-in that is already another account here, and the Codex sign-ins this does not cover, see Known issues and workarounds).')
    expect(all()).not.toContain('until you press Still my account (for the Codex sign-ins this does not cover, see Known issues and workarounds).')
    expect(all()).toContain('which checks it again and records the new sign-in, unless that sign-in is already another account here (see Known issues and workarounds).')
    const private_ = issue('A private window does not always start a sign-in afresh.')
    expect(private_).toContain('until you press Still my account, unless that sign-in is already another account here (see the entry below on a Codex account whose sign-in is already another account here);')
    expect(private_).toContain('or a Sign in again while it is signed in; unless it is already another account here, when it is held (a Sign in again while it is signed in refuses it))')
  })

  it('the tip, the training step, the guide and the changelog say the same', () => {
    expect(tip()).toContain('nothing runs on it until you confirm it with **Still my account**, which cannot confirm a sign-in that is already another account here (see Known issues in the Feature Guide).')
    expect(tip()).toContain('and one as another ChatGPT account becomes a new account to name, or is refused when it is already another account here (for an account set up before this version, see Known issues in the Feature Guide)\n')
    expect(step()).toContain('checks it again and confirms it, unless that sign-in is already another account here (see Known issues in the Feature Guide)')
    expect(guide()).toContain('records the new sign-in; that is the only way to clear it, and it refuses a sign-in that is already another account here (the way out is under *Known issues and workarounds* in the Feature Guide).')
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
    expect(guide()).toContain('A sign-in that fails or is cancelled leaves the account with the sign-in it had; so does one that turns out to be another ChatGPT account, which is added as a new account for you to name, or refused when it is already another account here (for an account set up before this version, see *Known issues and workarounds* in the Feature Guide).')
  })
})

// 2.1.3-beta.39: a Terminal only tab on another machine, and the partner beside an SSH tab, are the session helper's own terminals there,
// opened in the config's folder as their launch folder (remote-helper/index.ts plainTerminalPty). The Feature Guide (and so Ask Conductor)
// says that and nothing about a line typed at the first prompt, which only the old route did.
describe('a Terminal only tab on another machine opens in its config\'s folder there', () => {
  const body = (id: string) => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body

  it('the Feature Guide says so in the three places that speak of it, and nowhere that the app types cd', () => {
    const all = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')
    expect(all).not.toContain("the machine's login shell, in your home folder (a partner opens in the session's folder")
    expect(all).not.toContain("read with your rc files, in your home folder (a partner: in the session's folder")
    expect(all).not.toContain('the app types cd and that folder at the first shell prompt')
    expect(body('sessions')).toContain("A Terminal only config over SSH is a terminal and nothing more, so the app never offers to start an assistant in it. It opens through the session helper on its machine (see The Machines page), in the config's folder there (in your home folder when that folder is not on the machine; a tab whose config runs in a container is that container's login shell, at the container's working directory, through the session helper placed in the container): nothing is typed into it, and its After connecting command (an attach to a tmux or screen session started elsewhere, for example) runs first in the machine's login shell there, before any prompt shows")
    expect(body('remote-sessions')).toContain("A Terminal only SSH tab, and the partner terminal beside an SSH tab, go through the session helper on such a machine too: the machine's login shell, in the config's folder there with no cd line typed into it (in your home folder when that folder is not on the machine; a Terminal only tab whose config runs in a container is that container's login shell), ended when you close the tab. A Claude Code tab's After connecting command goes with it: it runs first, in its login shell in your home folder,")
    expect(body('machines')).toContain("each is the machine's login shell, read with your rc files, in the config's remote folder with nothing typed into it (in your home folder when that folder is not on the machine; a Terminal only tab whose config runs in a container is that container's login shell, in the config's folder there or the container's home), and it ends when you close it or quit.")
  })

  it('no known issue speaks of where such a tab or a partner opens', () => {
    const k = body('known-issues')
    expect(k).not.toContain("A Terminal only SSH tab on the usual SSH path opens in the config's remote folder")
    expect(k).not.toContain("An SSH session's partner shell opens in your home folder there")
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
  const ENDS = "On Windows, with Claude Code and Codex sessions through the session helper on, a Claude Code or Codex session the helper holds outlives a crash, or the app being ended in Task Manager, and the next start takes it back in its tab. These still end one: the app staying closed for 30 minutes (the tray icon and its notice count them down); End all sessions on the tray icon's menu; a normal quit, and closing or restarting its tab; ending its keeper in Task Manager (AI Code Conductor session keeper, the program aicc-helper.exe); Claude Code and Codex sessions through the session helper switched off before the app went; and restarting the PC or signing out. On a Mac or Linux such a session does not outlive a crash yet: when you open the app again, the session the helper held is ended and its tab resumes the conversation, as it would without the setting; until it is gone, the Machines page lists it as No tab, ending. Rarely, the helper cannot end an earlier session in time. The tab then says why in one line and starts nothing, so that two copies of Claude Code or Codex never work on one conversation. Workaround: open the app within the 30 minutes, with Open app on the notice, Open AI Code Conductor on the tray icon's menu, or the Start menu; a session that was ended comes back with its conversation resumed instead. If a tab says it started nothing, restart it a few minutes later, or end that session on the Machines page first and then restart the tab."
  const TRAY = "The tray icon (Windows). While either setting is on, the session helper shows an AI Code Conductor icon in the notification area, by the clock (Windows may put it behind the arrow there at first). It stays when the app stops answering or closes, so you can still see what became of the Claude Code and Codex sessions the helper holds; point at it for one line that says so. The first time it starts with Claude Code and Codex sessions through the session helper on, one quiet Windows notification from it says Sessions are kept here: If AI Code Conductor crashes or updates, your sessions keep running for 30 minutes. Quitting ends them. Grey: it has just started. Green: the app is running (AI Code Conductor: 5 sessions running). Amber: sessions are held and the app is not there for them. Either it is still open but has sent nothing to the sessions it had open for over a minute (AI Code Conductor is not responding. 5 sessions still running), or it has closed, crashed or been ended in Task Manager (AI Code Conductor closed. 5 sessions held, 27 minutes left). It turns amber the same way, with no session held as with some, when the app's window or its page stops answering for a few seconds (AI Code Conductor is not responding); otherwise, with no session held, it stays green while the app runs. Red: the app is gone and the first held session ends within 5 minutes. Each held Claude Code or Codex session waits 30 minutes for the app, counted down in whole minutes (under a minute at the last); open the app before then and its tab takes the session back. Click or right-click the icon for its menu: Open AI Code Conductor starts the app as the Start menu does, and End all sessions ends every held Claude Code and Codex session once you confirm End 5 sessions (Cancel is the default, and Escape cancels). It counts the Claude Code and Codex sessions of your tabs only: a plain terminal, and an Insights report the app runs, are neither counted nor ended there. The icon goes by itself once the app has closed with no session held, and at a normal quit once the quit has ended its sessions."
  const NOTICE = "The notice (Windows). When the app closes, crashes or is ended while the helper holds Claude Code or Codex sessions, a small window at the lower right of the screen says so once: AI Code Conductor closed, then how many sessions are still running and how many minutes they wait for the app, with Open app, which starts the app as the icon's menu does, and Close. When the app stops answering (its window or its page, with or without sessions held, or the sessions it had open for over a minute), the tray icon turns amber, and once it has been silent for 20 seconds the same window says AI Code Conductor is not responding, then Your 5 sessions are safe. Give it a minute before ending it. (with none held, Give it a minute before ending it.), with Close only. If you end a frozen app in Task Manager, end AI Code Conductor alone, not the AI Code Conductor session keeper entries: those hold your sessions for its next start. The notice never takes the keyboard from what you are typing in. It is dark, with a dark title bar, while Windows' apps are in dark mode and light otherwise, changes with that setting while it is open, and follows Windows' high contrast colours. It updates in place, goes by itself once the app is back or answers (or, once it has closed, nothing is held), and Close hides it until the app next closes or stops answering. It does not come up after a normal quit, after the PC wakes from sleep, or while an update restarts the app, unless the app is still gone two minutes later."
  const K1 = 'On Windows such a session outlives a crash, or the app being ended in Task Manager: it waits 30 minutes for the app, and at the next start its tab comes back on the same running session, on the same account, with nothing asked (Known issues and workarounds lists what still ends one).'
  const REOPEN = 'On Windows, a tab whose Claude Code or Codex session the session helper still holds is not reopened at all: it comes back on that same running session.'
  const TRAY_TIP = "With either session helper setting on (**Settings, General, Terminal**; Claude Code and Codex sessions are on by default), an **AI Code Conductor** icon sits in the notification area by the clock, and it stays when the app stops answering or closes. Windows may put it behind the arrow there at first; the first time, a quiet Windows notification from it says **Sessions are kept here**.\n\n\u2022 **Green**: the app is running\n\u2022 **Amber**: the app is not answering, or sessions are held and the app is closed. A held Claude Code or Codex session waits 30 minutes for the app: open it before then and its tab takes the session back\n\u2022 **Red**: the first held session ends within 5 minutes\n\nWhen the app closes or stops answering, a notice at the lower right says so once, without taking the keyboard: **Open app** starts the app, **Close** hides it. When it stops answering, the notice asks you to give it a minute before ending it. Click or right-click the icon for **Open AI Code Conductor**, and **End all sessions**, which asks first. Plain terminals are neither counted nor ended there."
  const AGENT_TIP = 'On Windows such a session outlives a crash: it waits 30 minutes for the app, and when you open it again the tab comes back on the same running session. On a Mac or Linux it is ended after a crash and its tab resumes the conversation.'
  // Fix round (review finding 1): a tab's agent hold on Windows waits 30
  // minutes whatever closed the app, an update included (manager.ts
  // AGENT_AWAY_SECS); one a version before beta.38 started keeps two.
  const UPDATE_K1 = 'On Windows it does survive an app update, when its Conductor tools go through the helper, you choose Keep running on the update dialog and the new version opens within 30 minutes of the old one closing (two minutes for a session that a version before 2.1.3-beta.38 started): the new version\'s restored tab takes over the same running session, with no resume and nothing typed into it.'
  const UPDATE_ISSUE = 'With Claude Code and Codex sessions through the session helper on, a Claude Code or Codex session the helper keeps through an app update waits 30 minutes; one that a version before 2.1.3-beta.38 started waits the same two minutes, and if it ends, its tab resumes its conversation in a new session.'
  const UPDATE_TIP = 'With **Claude Code and Codex sessions through the session helper** on as well, a Claude Code or Codex session is kept too, and waits **30 minutes** for the new version: the new version reopens your tabs by itself'
  // Review finding 10: the notice's buttons and a screen reader, with the way round.
  const READER = "On Windows, a screen reader reads the session helper's notice's Open app and Close as named items, not as buttons, and the keyboard cannot reach them, because the notice never takes the keyboard from what you are typing in. Workaround: open the tray icon's menu from the keyboard (Windows key+B, then the arrow keys to the AI Code Conductor icon, and Enter): Open AI Code Conductor there does what Open app does, and the notice goes by itself once the app is back."
  // Review finding 7: the guided tour's Machines card says the same.
  const TOUR_CRASH = 'On Windows a Claude Code or Codex session outlives a crash too: it waits 30 minutes for the app, and the next start takes it back in its tab; on macOS and Linux it is ended after a crash, and its tab resumes the conversation.'
  const TOUR_TRAY = 'green while the app runs, amber when it has sent its sessions nothing for over a minute or has closed while Claude Code or Codex sessions are held, with how long until they end, and red once the first of them ends within 5 minutes'
  const TOUR_HELD = 'A Claude Code or Codex session has **End** only. After a crash on Windows it waits 30 minutes for the app, and the next start takes it back in its tab; on macOS and Linux it is ended, reading **No tab, ending** until it is gone, and its tab resumes the conversation.'
  const OLD = ['or when it opens', 'until it opens', 'opening ends', 'opening the app ends them', 'just under two minutes', 'end in 1 min', 'does not survive an app crash yet', 'does not survive a crash yet', 'or at once when you open it again']

  it('Known issues says what still ends a held session and what to do, in one entry', () => {
    const k = body('known-issues')
    expect(k.split('\n')).toContain(ENDS)
    expect(ENDS).toMatch(/^[\x20-\x7E]+$/)
    expect(k).not.toContain('does not survive an app crash yet')
  })

  it('the Machines section gives the tray icon\'s states on the 30-minute clock, the notice, and the session that outlives a crash', () => {
    const m = body('machines')
    expect(m.split('\n')).toContain(TRAY)
    expect(m.split('\n')).toContain(NOTICE)
    expect(m.indexOf(NOTICE)).toBeGreaterThan(m.indexOf(TRAY))
    expect(m).toContain(K1)
  })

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
    expect(section).toContain('(*AI Code Conductor closed. 5 sessions held, 27 minutes left.*)')
    expect(section).toContain('**Red**: the app is gone and the first held session ends within 5 minutes.')
    expect(section).toContain('waits 30 minutes for the app')
    expect(section).toContain('**The notice.**')
    expect(section).toContain('**Open app**')
    expect(section).toContain('*AI Code Conductor is not responding*')
    for (const old of OLD) expect(section, old).not.toContain(old)
  })

  it('the notice\'s words are the helper\'s own', () => {
    const notice = source('helper/src/notice.rs')
    expect(notice).toContain('pub const OPEN_BUTTON: &str = "Open app";')
    expect(notice).toContain('pub const CLOSE_BUTTON: &str = "Close";')
    expect(notice).toContain('"{PRODUCT} is not responding"')
    expect(notice).toContain('"{PRODUCT} closed"')
  })

  // 2.1.3-beta.38 (RECP3 PR 3): the stall form's new words, the first notice
  // and the app's own stall (its window or its page), in the helper's words,
  // in the Feature Guide, the tray tip and the user guide alike.
  it('the stall form\'s words, the first notice and the app\'s own stall are the helper\'s, everywhere they are told', () => {
    const notice = source('helper/src/notice.rs')
    const tray = source('helper/src/tray.rs')
    expect(notice).toContain('pub const STALL_ASK: &str = "Give it a minute before ending it.";')
    expect(notice).toContain('format!("Your {sessions} sessions are safe. {STALL_ASK}")')
    expect(notice).toContain('format!("Your 1 session is safe. {STALL_ASK}")')
    expect(tray).toContain('pub const FIRST_TITLE: &str = "Sessions are kept here";')
    expect(tray).toContain('format!("If {PRODUCT} crashes or updates, your sessions keep running for 30 minutes. Quitting ends them.")')
    const m = body('machines')
    const guide = source('docs/USER_GUIDE.md')
    const section = guide.slice(guide.indexOf('### The tray icon (Windows)'), guide.indexOf('\n### ', guide.indexOf('### The tray icon (Windows)') + 1)).replace(/\s+/g, ' ')
    for (const text of [m, section]) {
      expect(text).toContain('Your 5 sessions are safe. Give it a minute before ending it.')
      expect(text).toContain('Sessions are kept here: If AI Code Conductor crashes or updates, your sessions keep running for 30 minutes. Quitting ends them.')
      expect(text).toContain("when the app's window or its page stops answering for a few seconds")
      expect(text).not.toContain('End only AI Code Conductor')
    }
    expect(tip('tip.helper-tray').body).toContain('**Sessions are kept here**')
    expect(tip('tip.helper-tray').body).toContain('give it a minute before ending it')
    expect(tip('tip.helper-tray').body).not.toContain('previews, off by default')
  })

  it('an update keeps a Claude Code or Codex session 30 minutes on Windows, a plain terminal two', () => {
    const m = body('machines')
    const k = body('known-issues')
    expect(m).toContain(UPDATE_K1)
    expect(m).not.toContain('and the new version opens within two minutes of the old one closing: the new version')
    expect(k).toContain(UPDATE_ISSUE)
    expect(k).not.toContain('a Claude Code or Codex session the helper keeps through an app update waits the same two minutes.')
    // The terminals keep their two minutes, and the installer's workaround with them.
    expect(k).toContain('a terminal the helper keeps through an app update waits two minutes for the new version, counted from when the old version closes')
    expect(k).toContain("Workaround: after you choose Keep running, finish the installer's pages promptly, within two minutes.")
    expect(tip('tip.update-keeps-terminals').body).toContain(UPDATE_TIP)
    expect(tip('tip.update-keeps-terminals').body).not.toContain('a Claude Code or Codex session is kept the same way')
  })

  it('Known issues says how a screen reader reads the notice, and the way round', () => {
    const k = body('known-issues')
    expect(k.split('\n')).toContain(READER)
    expect(READER).toMatch(/^[\x20-\x7E]+$/)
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
})

// 2.1.3-beta.38 (MENU38): the Services overlay's menus say Copy report (it
// said Copy diagnostics and Copy details). The Feature Guide, and so Ask
// Conductor, teaches the word the app shows.
// Mutation to prove this can fail: the guide's sentence as it was ("The overlay's own menu has Copy diagnostics and Open logs").
describe('the Services overlay menus are named as they are drawn (MENU38)', () => {
  it('no section teaches Copy diagnostics or Copy details; the overlay\'s own menu has Copy report and Open logs', () => {
    const all = APP_KNOWLEDGE_SECTIONS.map((s) => s.body).join('\n')
    expect(all).not.toContain('Copy diagnostics')
    expect(all).not.toContain('Copy details')
    expect(all).toContain("The overlay's own menu has Copy report and Open logs.")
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
    expect(t).toContain('These switches are on this page alone: Settings, General has none of them.')
    expect(t).not.toContain('Settings, General, Built-in Tools')
    expect(t).not.toContain('each with the count of its sessions there')
    expect(t).not.toContain('Host screenshots has no switch')
    expect(t).not.toContain('Toggle them in Settings')
    const b38 = changelog.find((e) => e.version === '2.1.3-beta.38')!
    expect((b38.warnings ?? []).join('\n')).not.toMatch(/Host screenshots/)
    expect(b38.changes.map((c) => c.description).join('\n')).toContain('The Vision row also has the Host screenshots switch, which keeps an off you saved in Settings or onboarding.')
  })

  // The page's second PR (the Services events): Start browser and Stop
  // browser are on the MCP server row's menu in Services, so the known issue
  // and the What's New warning that said there were none are gone.
  it('Vision\'s browser has Start and Stop again, on the MCP server row\'s menu; no known issue or warning says it has none', () => {
    const k = body('known-issues')
    expect(k).not.toContain('no Start or Stop button')
    expect(k).not.toContain('Workaround: if Vision\'s browser still does not answer, restart the app.')
    expect(body('services')).toContain("The MCP server row's menu also has Start browser and Stop browser, for Vision's browser:")
    // A press that failed says why when its note is pointed at.
    expect(body('services')).toContain('Stop browser ends it for this run; one that failed says Not started or Not stopped, and the reason shows when you point at that note.')
    const b38 = changelog.find((e) => e.version === '2.1.3-beta.38')!
    expect((b38.warnings ?? []).join('\n')).not.toMatch(/Start or Stop/)
    expect(b38.changes.map((c) => c.description).join('\n')).toContain('its menu has Start browser and Stop browser for Vision\'s browser')
    for (const s of APP_KNOWLEDGE_SECTIONS) expect(s.body, s.id).not.toMatch(/on the Conductor MCP page|Start browser on /)
  })

  it('the Services card names the MCP server row\'s Port, Up and Restarts, and the events the MCP server and This computer\'s card list', () => {
    const s = body('services')
    expect(s).toContain('The MCP server row keeps Port, Up (since its last start) and Restarts (its relaunches that worked).')
    expect(s).toContain('The MCP server lists its own events there: each start, with its port; a start that failed, with its reason; Relaunch; and a stop.')
    expect(s).toContain("This computer's card lists its session helper's: starting, ready, failed or not installed, with the reason, and off.")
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
    expect(s).toContain('(while Vision and Agent tools are on, the app starts the browser when an agent first uses a vision tool, not when the app starts, ends it 15 minutes after the last vision call once no session that holds a page in it is working, and starts it again if it stops by itself in between, up to four times in a row)')
    expect(s).toContain('Start browser is refused while a switch is off, and says Vision is off or Agent tools are off')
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
    expect(body('statusline')).toContain("then the account's credits where a Claude session shows extra usage (credits: 1,250, or credits: Unlimited; a count of Codex credits, never money)")
    expect(body('statusline')).toContain('with neither window, the strip shows the credits alone, or Limits: not reported')
    expect(body('statusline')).toContain("A Codex session's warning also offers Pick a conversation: with it on, Restart opens Codex's own list of recent conversations in the terminal")
    expect(body('codex')).toContain('Its warning offers Pick a conversation: with it on, Restart lists the session\'s recent conversations in the terminal')
    expect(body('codex')).toContain("The Codex CLI part of its header has the same refresh as a Claude session's: it checks the account's Codex sign-in and its chatgpt.com sign-in again.")
    for (const id of ['statusline', 'codex', 'remote-sessions']) expect(body(id), id).not.toMatch(/caret/i)
  })

  it('a known issue gives the workaround for a remote session\'s credits', () => {
    expect(issue('A session a machine kept from an earlier version shows no copy of its usage limits')).toBe("A session a machine kept from an earlier version shows no copy of its usage limits until it is restarted: a Codex session on another machine that a session helper older than 2.1.3-beta.42's started shows no limits by name, credits, lines changed or duration, and a Claude Code one on an account this computer does not hold shows no weekly limit by model or extra usage. Workaround: Restart the tab; for an account of this computer, its line on the Accounts page shows its credits too.")
  })

  it('the tip, the cards, the onboarding pages, the user guide and the README say the warning\'s Pick a conversation', () => {
    const tip = TIPS_LIBRARY.find((x) => x.id === 'tip.codex-restart-pick')!.variants.primary
    expect(tip.body).toContain('Its warning offers **Pick a conversation**: with it on, Restart lists the session\'s recent conversations in the terminal')
    expect(`${tip.body} ${tip.focusHint}`).not.toMatch(/caret/i)
    expect(JSON.stringify(trainingSteps)).not.toMatch(/caret in the session header/)
    for (const f of ['src/renderer/onboarding/hello-codex.ts', 'src/renderer/onboarding/showcase-pages.ts', 'README.md']) expect(file(f), f).not.toMatch(/caret/i)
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

// 2.1.3-beta.39 (lane LEG39, PR 1, recheck finding): the known issue for a tab attached to
// its session under tmux says only what that tab lacks. The helper's holder arms the
// Watchdog at the first attach, and its screen detectors read the tab's output, so the
// Watchdog is not lost; what is lost is what the hook events feed (attention, and the
// Watchdog's StopFailure trigger).
describe('the known issue for a tab attached to its session under tmux (LEG39 PR 1)', () => {
  const flatten = (s: string) => s.replace(/\s+/g, ' ')
  const issue = (start: string) => flatten(APP_KNOWLEDGE_SECTIONS.find((x) => x.id === 'known-issues')!.body.split('\n\n').find((p) => p.startsWith(start)) ?? '')

  it('says the hook-fed signals are missing and that the Watchdog still sees the screen, not that the Watchdog is lost', () => {
    const p = issue('Remote sessions through the session helper (preview): a tab attached to its session under tmux')
    expect(p).not.toBe('')
    expect(p).not.toContain('(attention and the Watchdog)')
    expect(p).toContain('no needs-you signal on the tab (no attention signal, and the Watchdog sees only the screen)')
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

  it('Indexing after a start with it off, Files of a Codex conversation, a browser left after a close', () => {
    for (const [start, way] of [
      ['Indexing turned on after the app was started with it off does nothing until the app restarts', 'Workaround: restart the app after you turn Indexing on.'],
      ['Transcripts, a Codex conversation: Files reads 0', 'Workaround: press Tools to see what it ran'],
      ['On Windows, a browser that Vision was still starting when the app closed', 'Workaround: start the app again'],
    ]) {
      const own = issues().filter((p) => p.startsWith(start))
      expect(own, start).toHaveLength(1)
      expect(own[0]).toContain(way)
    }
  })

  // 2.1.3-beta.42 (REACH41 PRs 3 and 4): Reconnect never starts a program, so the known issue that it did (beta.40) is gone, and what replaced it is
  // said in the sessions paragraph: a session that is over reads Ended, Restart starts it on its conversation, and the tab says Conversation resumed.
  it('no known issue says that Reconnect starts a program anew, and the sessions paragraph says Ended, Restart and Conversation resumed', () => {
    expect(issues().filter((p) => /^Reconnect on a tab on another machine/.test(p))).toEqual([])
    const sessions = APP_KNOWLEDGE_SECTIONS.find((s) => s.body.includes('Reconnect on a tab attaches it again to the session its machine keeps'))!.body
    for (const must of ['it never starts a program', 'Conversation resumed', 'A press on a card in Left running, and Re-attach, only attach too', 'an update the machine answered and failed keeps Retry']) expect(sessions, must).toContain(must)
  })

  // 2.1.3-beta.42 (REACH41 PR 7): the group is Left running, and the Feature Guide says it as the approved mockup draws it: a session card with one
  // status, its machine, its button and its menu, with no user name and no age; Remote Resumable and Not reachable are not said as a machine's words.
  it('the sessions paragraph says the Left running group as it is drawn, and the known issues carry its three new lines', () => {
    const sessions = APP_KNOWLEDGE_SECTIONS.find((s) => s.body.includes('Reconnect on a tab attaches it again to the session its machine keeps'))!.body
    for (const must of [
      'Left running section docked at the foot of the Running tab',
      'Ready (the session was there', 'Checking (the app is trying the machine now', 'Unreachable (the machine did not answer', 'Next try 4 min', 'Needs Check (the app has stopped trying', 'Ended (the machine answered and no longer holds the session',
      'the card\'s button says Open', 'the card\'s button says Continue',
      'A click on a card that reads Checking does nothing', 'Shift+F10', 'Try now',
    ]) expect(sessions, must).toContain(must)
    expect(sessions).not.toMatch(/Remote Resumable/i)
    expect(sessions).not.toContain('a pill that reads')
    expect(sessions).not.toContain('how long ago')
    const known = issues()
    expect(known.filter((p) => /^A card in Left running from before 2\.1\.3-beta\.19/.test(p))).toHaveLength(1)
    expect(known.filter((p) => /^A machine whose sign-in asks each time/.test(p))).toHaveLength(1)
    expect(known.filter((p) => /^A session whose program ended on its machine reads Ended/.test(p))).toHaveLength(1)
    // The two the plan names that earlier PRs of the lane already carry, one each.
    expect(known.filter((p) => /^A machine you reach through a jump host/.test(p))).toHaveLength(1)
    expect(known.filter((p) => /^A machine that is reached over IPv6/.test(p))).toHaveLength(1)
    // Nothing says a left-running card can disappear, or that a dropped tab needs Reconnect pressed.
    expect(known.filter((p) => /left-running card.{0,40}(disappear|vanish)|(disappear|vanish).{0,40}left-running card/i.test(p))).toEqual([])
  })

  // The Machines page section says what a tab does when a helper update could not reach the machine, as the sessions paragraph and the User guide do:
  // a tab its machine keeps waits and then only attaches, so the older "starts nothing and says Helper update failed, with Retry" is no longer all of it.
  it('the Machines page says a kept tab waits for the machine when its helper update could not reach it, and a new tab still says Helper update failed', () => {
    const machines = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'machines')!.body
    expect(machines).toContain('If that fails, a tab starts nothing and says Helper update failed, with Retry.')
    expect(machines).toContain('A tab that has run there, one its machine keeps (from 2.1.3-beta.42), does not say that when the update could not reach the machine at all: it waits for the machine, the machine is updated when it answers, and the tab then only attaches; a new tab that has not run there yet still says it, with Retry.')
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
})

// 2.1.3-beta.40, lane WINPS40: this merge's CI read the cold-cache cost of a first Windows PowerShell 5.1 start on windows-11-arm
// (a runner with 103 Az modules and 54 in Program Files): 26.6 s, and 0.3 s on windows-2025, whose image ships a cache. A machine
// like the first pays it at each step start until PowerShell has been open there for about 10 s, so the Feature Guide names it with its workaround.
describe('2.1.3-beta.40 (lane WINPS40): the known issue of a Windows machine with a very large set of PowerShell modules', () => {
  const issues = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body
  const entry = issues.split('\n\n').filter((para) => para.includes('a very large set of modules'))

  it('is one entry of the known issues, which says what happens, how long, to whom, and the workaround', () => {
    expect(entry).toHaveLength(1)
    expect(entry[0]).toContain('Windows PowerShell')
    expect(entry[0]).toContain('about 25 seconds')
    expect(entry[0]).toContain('a container config\'s command on the machine')
    expect(entry[0]).toContain('about 10 seconds')
    expect(entry[0]).toContain('Workaround: on that machine open Windows PowerShell once, run any command in it and leave it open for about 10 seconds')
  })

  it('says who is slow by whether Windows PowerShell has stayed open about 10 seconds since its modules last changed, not by how lately it ran', () => {
    // The app's own steps are short Windows PowerShell runs and never stay open that long, so "has run lately" leaves such a machine slow.
    expect(entry[0]).toContain('has not yet stayed open for about 10 seconds since its modules last changed')
    expect(entry[0]).not.toContain('lately')
  })

  it('says the machines it does not concern: an ordinary PC starts a step in about a second, and PowerShell 7 is not affected', () => {
    expect(entry[0]).toContain('Once it has stayed open that long, steps there start in about a second')
    expect(entry[0]).toContain('PowerShell 7')
  })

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

  it('says a tab with none of its own begins a new conversation and says Conversation not found, with Pick one', () => {
    expect(all).toContain('never another tab\'s in the same folder and never just the newest one there: a tab with no conversation of its own to carry on with begins a new conversation and says Conversation not found, with Pick one, except a tab the app heard begin its conversation and that sent no message in it, which starts anew with no word, since nothing is lost.')
    // Recheck of PARI42 PR 4: the exception is the paragraph's own qualifier. The empty mark lives only in this run, so a bare "unless it had sent no message"
    // would promise it after the app starts again, where a restored tab with nothing known says the word.
    expect(all).toContain('a tab with none of its own begins a new conversation and says Conversation not found, with Pick one, unless the app heard it begin its conversation and it sent no message in it (from 2.1.3-beta.42).')
    expect(all).not.toContain('with Pick one, unless it had sent no message (from 2.1.3-beta.42)')
    expect(guide).toContain('a tab with no conversation of its own to carry on with begins a new conversation and says Conversation not found, with Pick one, except a tab the app heard begin its conversation and that sent no message in it, which starts anew with no word, since nothing is lost.')
    // Review of PARI42 PR 4: a tab with a conversation just begun says nothing, so no sentence says that no message sent means the word.
    expect(all).not.toContain('(no message sent, and none picked)')
    expect(guide).not.toContain('(no message sent, and none picked)')
  })

  it('says Pick one and Restart and pick a conversation work on a machine for both assistants, kept there or not', () => {
    expect(all).toContain('A session on another machine offers the same choice for Claude Code and Codex alike, kept there or not (from 2.1.3-beta.42): Restart then ends the assistant there first and opens its own list there')
    expect(all).toContain('Conversation not found is said by a Claude Code tab on this computer, or a tab running Claude Code or Codex on a machine (from 2.1.3-beta.42)')
    // Review of PARI42 PR 4: a plain Restart on a machine carries no pick and says the word, so the status line's list is a local tab's.
    expect(all).toContain('A tab on this computer that you restart from its status line opens that list instead.')
    expect(all).not.toContain('A tab you restart from its status line opens that list instead.')
  })

  it('says in a known issue that a Connection SSH tab restored after the app starts again begins a new conversation with no word, with its workaround', () => {
    const issue = APP_KNOWLEDGE_SECTIONS.find((x) => x.id === 'known-issues')!.body.split('\n\n').find((p) => p.startsWith('A Connection SSH tab restored after the app starts again (from 2.1.3-beta.42): '))
    expect(issue, 'the known issue is missing').toBeTruthy()
    expect(issue).toContain('through the session helper')
    expect(issue).toContain('begins a new conversation')
    expect(issue).toContain('says nothing')
    expect(issue).toContain('Workaround: press Restart, then choose Pick a conversation in its warning')
  })

  it('says the dialogs name the SSH session a machine does not keep as one that picks up its conversation', () => {
    expect(all).toContain('one its machine does not keep restarts and picks up its conversation, another SSH session restarts')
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
  it('Known issues says what it is, who causes it, that nothing is broken, and how to clear it or start without it', () => {
    const body = (id: string): string => APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body
    const issue = body('known-issues')
    for (const part of [
      'From Codex 0.179.0, a Codex session that starts with an Effort set (in its config, or picked while it was not running) or with a Permissions choice other than Default shows one warning in Codex',
      // F2 names the keys in Codex's own order (conversation_flag.rs, rust-v0.179.0, read, not run).
      '-c/--config is deprecated for approvals_reviewer, model_reasoning_effort. Save defaults in config.toml.',
      'It names model_reasoning_effort for the Effort, approvals_reviewer for the Permissions choice, and both when the session has both; each brings the warning by itself.',
      'The app causes it: it gives each session its own Effort and, for a Permissions choice other than Default, who answers Codex\'s questions, both that way',
      'Both still apply, nothing is broken, and there is nothing to change in config.toml (a setting there is for every tab)',
      'F2 and then Esc clears a warning you have read, until the session starts again',
      'To start a new conversation without it, leave Effort on Default and Permissions on Default in its config (on Default, Codex\'s own settings decide what it may do and who answers), then choose the level with Effort on the status line once it runs',
      // What a Restart goes to depends on the config: with a Model named Codex takes its own level again, and
      // with Model on Default it brings back what the conversation saved (rust-v0.179.0, read, not run).
      'After a Restart, look at Effort again: a config that names a Model goes back to Codex\'s own level, and one with Model on Default keeps the level the conversation had.',
    ]) expect(issue, part).toContain(part)
    expect(issue).not.toContain('a Restart goes back to the config')
    // One key and one cause is no longer true: a named permissions choice passes a key of the list too.
    expect(issue).not.toContain('is deprecated for model_reasoning_effort. Save')
    expect(issue).not.toContain('To start one without it, leave Effort on Default in its config')
  })

  it('the Sentinel entry says a handled change raises no warning, and a deprecation that still works is listed as info', () => {
    const sentinel = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'sentinel')!.body
    // The finding's note is quoted word for word: it says what was read.
    expect(sentinel).toContain('A deprecation of something the app passes or reads that still works is listed as info, and its details read: "The release notes call this a deprecation that still works. An update of the app moves off it once there is another way."')
    expect(sentinel).not.toContain('there is nothing to do')
    expect(sentinel).toContain('raises no warning, and a warning already listed closes at the next start')
    expect(sentinel).not.toContain('raises no finding, and one already listed closes')
  })
})
