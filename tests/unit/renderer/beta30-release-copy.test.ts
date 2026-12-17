// 2.1.3-beta.30 release copy (plan section 7, lane L9: surfaces, docs and the
// cut). The changelog guard checks only that CHANGELOG.md is in sync, so this
// pins what the beta's entry and the surfaces beside it must say, and must not
// say:
//   - the entry is the top one: the remote preview from a Mac or a Linux app;
//     a Windows machine on the Machines page, x64 or Windows
//     on Arm (#492, #530); the second assistant starting on a Windows machine;
//     sign-in names and folders; the usual-path note (#531); the saved
//     password and console host fixes; one Windows installer for both PCs;
//   - its warnings carry plan section 5's scope statement whole: what ran
//     where, and what was not tried, each system named;
//   - the version package.json and its lockfile carry.
// beta29-release-copy.test.ts keeps what beta.29's own entry said.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { trainingSteps } from '../../../src/renderer/training-steps'
import { REMOTE_ROUTE_POINTS } from '../../../src/shared/remote-machines'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\s+/g, ' ')
const section = (id: string): string => flat(APP_KNOWLEDGE_SECTIONS.find((s) => s.id === id)!.body)
const knowledge = APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).join('\n')
const tip = (id: string) => TIPS_LIBRARY.find((t) => t.id === id)!

const entry = changelog.find((e) => e.version === '2.1.3-beta.30')!
const previous = changelog.find((e) => e.version === '2.1.3-beta.29')!
const lines = entry.changes.map((c) => c.description)
const warnings = entry.warnings ?? []
const everything = [entry.highlights ?? '', ...warnings, ...lines].join('\n')
const line = (has: string): string => {
  const found = lines.filter((l) => l.includes(has))
  expect(found, has).toHaveLength(1)
  return found[0]
}
const warning = (start: string): string => warnings.find((w) => w.startsWith(start))!

describe('the 2.1.3-beta.30 changelog entry', () => {
  it('is dated, with highlights and warnings, above beta.29', () => {
    // 2.1.3-beta.31 (lane L11): the beta.31 entry went on top, with this one
    // under it. 2.1.3-beta.32 (lane L10): newer entries keep going on top, so
    // this pins the order, not the place; the newest beta's test pins the top.
    expect(changelog.indexOf(entry)).toBeGreaterThan(0)
    expect(changelog.filter((e) => e.version === '2.1.3-beta.30')).toHaveLength(1)
    expect(changelog[changelog.indexOf(entry) + 1]).toBe(previous)
    expect(entry.date).toBe('2026-12-06')
    expect(entry.highlights).toContain('now run from the app on a Mac or a Linux computer as well as on Windows')
    expect(entry.highlights).toContain('the Machines page adds a Windows machine, x64 or Windows on Arm, beside Linux machines and Macs')
    expect(entry.highlights).toContain('One Windows installer now installs the app on an x64 PC and on a Windows on Arm PC alike.')
    for (const c of entry.changes) expect(['feature', 'fix', 'improvement']).toContain(c.type)
  })

  it('was the version package.json and its lockfile carried, and the two still agree', () => {
    // 2.1.3-beta.30 when it shipped; from the 2.1.3-beta.31 cut,
    // beta31-release-copy.test.ts pins the version.
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')) as { version: string }
    const lock = JSON.parse(readFileSync(resolve(ROOT, 'package-lock.json'), 'utf8')) as { version: string, packages: Record<string, { version?: string }> }
    expect(changelog.map((e) => e.version)).toContain(pkg.version)
    expect(lock.version).toBe(pkg.version)
    expect(lock.packages[''].version).toBe(pkg.version)
  })

  it('says an update from beta.27 or earlier still asks once, and one from beta.28 or later asks nothing', () => {
    const w = warnings[0]
    expect(w.startsWith('An update onto this version from 2.1.3-beta.27 or earlier still asks you to resume your sessions, once')).toBe(true)
    expect(w.endsWith('An update from 2.1.3-beta.28 or later reopens your tabs by itself, with nothing asked.')).toBe(true)
  })

  it('carries beta.29\'s standing warnings forward, the preview named for every system, and ends with the go-back line', () => {
    const standing = (previous.warnings ?? []).slice(1, -1)
    expect(standing).toHaveLength(9)
    const carried = standing.map((w) => w.replace('(a preview on Windows, off by default)', '(a preview, off by default)'))
    expect(carried.filter((w, i) => w !== standing[i])).toHaveLength(2)
    expect(warnings.slice(4, -1)).toEqual(carried)
    expect(warnings).toHaveLength(14)
    expect(warnings.at(-1)).toBe('To go back to 2.1.3-beta.29, download its installer from the GitHub releases page and run it over this version. Going back on a Windows on Arm PC has not been tried.')
    expect(everything).not.toContain('a preview on Windows')
    expect(everything).not.toContain('in the app on Windows')
  })

  it('warns that a key sign-in cannot unlock a Windows machine\'s data protection, with the password as the workaround', () => {
    const w = warning('On a Windows machine you added (a preview, off by default) that the app reaches with an SSH key')
    expect(w).toContain('a key sign-in never gives Windows your password')
    expect(w).toContain('Reach that machine with its password instead: keep the password saved in its config, and leave the key out of your SSH configuration for that machine')
  })

  // Plan section 5, in full: each leg named by its system and architecture,
  // what ran through the real app and what only at module level.
  it('says where the preview was tried, naming each system, architecture and SSH shell', () => {
    const w = warning('Where the remote sessions preview was tried for this beta.')
    for (const part of [
      'The app\'s tests ran the built app, from its build folder, on GitHub\'s own runners, each reaching itself over SSH and signing in by key and by a saved password',
      'a Linux x64 computer, a Mac with Apple silicon (its saved password read back from a keychain of the test\'s own), and a Windows Server 2025 x64 computer (there with cmd.exe as its SSH shell, signed in as an account whose name has a space, which the usual SSH path signed in as too)',
      'a Linux arm64 machine, an Intel Mac, the Windows Server 2025 x64 machine under cmd.exe, Windows PowerShell, PowerShell 7 and Git Bash as its SSH shell, and a Windows 11 Arm64 machine under cmd.exe and Windows PowerShell, there also once from the x64 build of Node',
      'Sign-in names with an accented letter and with a space, profile folders with an accented letter and with an apostrophe, and an administrator account were tried on the Windows Server 2025 x64 machine only',
      // L9 fix round (the independent review's NIT 7): the Linux job's restart
      // check ran real Claude Code on linux-arm64 too, and on Windows it ran
      // under cmd.exe alone.
      'Real Claude Code took a turn through the session helper on the Linux x64 computer, the Linux arm64 machine, the Mac with Apple silicon and both Windows machines (there with cmd.exe as the SSH shell), also with Git for Windows hidden on the x64 one',
      'started through the session helper on both Windows machines and showed its own sign-in screen there',
    ]) expect(w, part).toContain(part)
  })

  it('names what was not tried, the hooks of the second assistant and the installed app\'s keys among it', () => {
    const w = warning('Not tried by the app\'s tests, so not yet known to work:')
    for (const part of [
      'two computers of different systems (a Mac app reaching a Windows machine, for example, or a Windows on Arm app reaching an x64 Windows machine)',
      // L9 fix round (the review's MAJOR 1): no control in the app marks a
      // config's machine as Windows, and every live check marked its own by hand.
      'adding a Windows machine from a session config saved in the app, which cannot yet mark its machine as Windows (the tests marked theirs by hand, so the question Add asks again once it finds Windows ran only in unit tests)',
      'a domain account, written DOMAIN\\user or user@domain',
      'signing in to Claude Code or',
      'with a real account, on any machine',
      'the installed app, so neither the signed app\'s own key for saved passwords on Windows nor its Keychain item on a Mac',
      'Windows 10, and Windows 11 on x64',
      'a real Windows on Arm PC, and the app on Windows on Arm reaching another machine',
      'a Mac app reaching a machine on your local network, for which macOS asks for its Local Network permission',
      'WSL as a Windows machine\'s SSH shell',
      'the usual SSH path to a Linux machine or a Mac with a folder or home folder that holds a space or an apostrophe, over a real connection',
      'security software that flags encoded PowerShell commands',
      '\'s hooks running on a Windows machine, where no',
      'the app\'s window with a PowerShell as a Windows machine\'s SSH shell',
      'image paste, Snap and account sign-in on a Windows machine over SSH',
    ]) expect(w, part).toContain(part)
  })

  it('adds the remote preview from a Mac or a Linux app, with the switch\'s own label', () => {
    const l = line('now run from the app on a Mac or a Linux computer too')
    expect(l).toContain('Settings, General, Terminal shows the switch, Remote sessions through the session helper (preview), on every system')
    // 2.1.3-beta.38 (the remote cutover, ADR-046): the switch this entry names is gone from Settings.
    expect(read('src/renderer/components/SettingsPage.tsx')).not.toContain('Remote sessions through the session helper (preview)')
    expect(l).toContain('The Mac and Linux packages carry the session helper for every kind of machine')
  })

  it('adds a Windows machine, says what goes there and how, and what is not on it yet', () => {
    const l = line('The Machines page now adds a Windows machine, x64 or Windows on Arm')
    expect(l).toContain('running Windows 10 version 1809, Windows Server 2019 or later, with its OpenSSH server on')
    expect(l).toContain('in AppData\\Local\\aicc in your profile folder')
    expect(l).toContain('its SSH shell (cmd.exe, Windows PowerShell, PowerShell 7 or Git Bash)')
    expect(l).toContain('Git for Windows is not needed there')
    expect(l).toContain('image paste and Snap put the picture on that machine\'s clipboard')
    expect(l).toContain('Not on a Windows machine yet: code reviews, a container')
    expect(read('src/shared/remote-machines.ts')).toContain('return windows ? \'AppData\\\\Local\\\\aicc\' : \'~/.aicc\'')
  })

  it('says the second assistant now starts on a Windows machine, where it was refused before', () => {
    const l = line('now starts on a Windows machine you added, through the session helper, where every Windows machine refused it before')
    expect(l).toContain('also when your profile folder there holds a space, an accented letter or an apostrophe')
    // L9 fix round (the review's MINOR 2): its hooks were not seen running on
    // a Windows machine (no account on the runner), and it has no status line
    // command there: the status line is read after its hook events.
    expect(l).toContain('and its status line is read after each of its hook events, as on Linux. Those hooks have not yet been seen running there (see the warnings above).')
    expect(l).not.toContain('Its hooks and status line are written')
  })

  it('names the one Windows installer by the name release.yml gives it, and what an update does on each PC', () => {
    const l = line('Windows on Arm. The Windows installer')
    expect(l).toContain('AI-Code-Conductor-<version>.exe as before, now carries the app for x64 and for Arm64 and installs the one that matches the PC')
    expect(l).toContain('Updating an x64 install on a Windows on Arm PC moves it to the Arm64 app; on an x64 PC it stays x64.')
    expect(read('.github/workflows/release.yml')).toContain('INSTALLER="AI-Code-Conductor-${VERSION}.exe"')
  })

  it('says which sign-in names and folders are taken, and names the login names ssh refuses', () => {
    const names = line('a sign-in name may hold letters of any script')
    expect(names).toContain('and the usual SSH path now takes a space inside a name too.')
    expect(names).toContain('A name with an apostrophe, a backtick, & ( ) { or } cannot be reached yet: ssh 9.6 and later, and the 9.5p2 that Windows ships, refuse such a name on their command line, so Add and Check say so before connecting.')
    // L9 fix round (the review's MINOR 2): Claude Code's hooks ran in such a
    // folder, with Git for Windows and without it; the second CLI's were not seen.
    expect(names).toContain('works for Claude Code, its hooks included, with Git for Windows there or not;')
    expect(names).toContain('starts there too, with hook commands written for such a folder that have not yet been seen running.')
    expect(names).not.toContain('their hooks included')
    const folders = line('A session config\'s remote directory may hold')
    // L9 fix round (the review's MAJOR 1): the dialog and the spawn door take
    // a drive path only for a config marked Windows, which no control sets.
    expect(folders).toContain('On a Windows machine, give it under your home folder there, as in ~/My Work: a drive path such as C:\\Users\\me is refused for now, since a session config cannot yet mark its machine as Windows.')
    expect(folders).not.toContain('a drive path such as C:\\Users\\me\\My Work')
    // 2.1.3-beta.31 (plan step L10.3): the dialog's rule now
    // reads the machine added at the target typed in the form too, so this
    // beta.30 sentence is history; its source pin follows the code.
    expect(read('src/renderer/components/config-editor/draft.ts')).toContain('configFolderRefusal(d.remotePath.trim(), sshFields(d, c.initial), c.systems)')
    expect(folders).toContain('with a sentence that names it, for example: The remote directory cannot hold & (U+0026).')
    expect(folders).toContain('A folder of dots alone (. or ..) is now refused')
    expect(folders).toContain('there a folder such as ~bob/x is now a folder named ~bob in your home folder, as the session helper reads it, not the home folder of a user named bob.')
  })

  it('says a tab on the usual path names why, in the words the app uses', () => {
    const l = line('a tab that takes the usual SSH path for any reason now says why in one line above its terminal')
    expect(l).toContain('This tab took the usual SSH path, not the session helper, because')
    // 2.1.3-beta.38 (the remote cutover): the same words, after the reason's key (routeNoteOf).
    expect(read('src/shared/remote-machines.ts')).toContain('This tab took the usual SSH path, not the session helper, because ${said}.')
  })

  it('has a fix line for a config with no saved password and one for a console host left running', () => {
    const pw = entry.changes.find((c) => c.description.startsWith('A config with no password saved for it was called unreadable'))!
    expect(pw.type).toBe('fix')
    expect(pw.description).toContain('no password is saved for it on this computer and to save one in the config')
    const host = entry.changes.find((c) => c.description.startsWith('On Windows, the console host (conhost.exe) of a terminal'))!
    expect(host.type).toBe('fix')
  })

  it('is plain ASCII, with no em dash', () => {
    expect(everything).toMatch(/^[\x20-\x7e\n]*$/)
  })
})

// Plan gap G11: the texts said the preview was in the Windows app only, and
// Windows hosts were not taken; after beta.30 the app on a Mac or Linux runs it,
// and a Windows machine is added, so each surface says what is true now.
describe('the surfaces beside it: the remote preview on every system, and a Windows machine', () => {
  it('the Feature Guide says the preview runs in the app on every system, and Add takes a Windows machine', () => {
    const m = section('machines')
    // 2.1.3-beta.32 (lane L10): the Machines page as cards with a right bar (lane L6)
    expect(m).toContain('It shows This computer and the other machines: the Linux machines, Macs and Windows machines you added')
    // 2.1.3-beta.38 (the remote cutover, ADR-046): no remote sessions setting, so no "off by default"; the words below are the cutover's.
    expect(m).toContain('Remote sessions through the session helper are a preview with no setting, in the app on Windows, macOS and Linux alike')
    expect(m).toContain('Add a machine there (a Linux machine, a Mac or a Windows machine, x86-64 or arm64)')
    // 2.1.3-beta.39 (containers under machines, PR 4): a container on a Windows machine goes through the helper.
    expect(m).not.toContain('Not through the helper yet is a config in a container on a Windows machine')
    expect(m).not.toContain(', and Windows hosts.')
    expect(knowledge).not.toMatch(/a preview on Windows|from the Windows app|in the app on Windows only|on Windows, Other machines|Windows machines are not taken|a Windows machine is not taken/)
  })

  it('the Feature Guide has a paragraph for a Windows machine: what it needs, what goes there, its card, and what keeps the usual path', () => {
    const w = section('machines').split('A Windows machine (part of the remote sessions preview).')[1]?.split('Other machines (part of the remote sessions preview).')[0] ?? ''
    for (const part of [
      'running Windows 10 version 1809, Windows Server 2019 or later, with its OpenSSH server on',
      'the session helper and its two console files, in an aicc folder in your local application data there, each checked by its SHA-256',
      'Every command the app sends there is one fixed Windows PowerShell script, so nothing is typed into the machine\'s shell',
      'cmd.exe, Windows PowerShell, PowerShell 7 or Git Bash, the machine\'s OpenSSH DefaultShell',
      'one whose PowerShell runs in a restricted language mode, one whose SSH shell is WSL',
      // 2.1.3-beta.32 (lane L10 fix round 1): the WSL line is in the bar's Connection, not on the card (lane L6)
      'a WSL distribution with an SSH server of its own is added as a Linux machine, and its bar\'s Connection says its sessions End with WSL: they last only while Windows keeps it running',
      // 2.1.3-beta.32 (lane L10): the Machines page as cards with a right bar (lane L6)
      'SSH Persistent tabs are kept there after a disconnect, until you end them',
      'they are not kept (no re-attach)',
      'Git for Windows is not needed there',
      'image paste and Snap put the picture on that machine\'s clipboard, and code reviews are not available there yet',
      // L9 fix round (the review's MAJOR 1): no control sets a config's remote
      // OS, so Add asks as for a Linux machine or a Mac first, and the folder
      // rule is the POSIX one (no drive path, no backslash).
      // 2.1.3-beta.32 (lane L10): Add a machine takes the machine itself, and looks at it first (plan D38)
      'Add looks at the machine first, writing nothing there, so it knows a Windows machine before it asks',
    ]) expect(w, part).toContain(part)
    // 2.1.3-beta.31 (lane L11): a drive path is taken for a
    // machine added as Windows, so the beta.30 folder sentence was rewritten;
    // beta31-release-copy.test.ts pins the new one.
    expect(w).not.toContain('a drive path and a backslash are refused for now')
    expect(w).not.toContain('may be a Windows path that starts with a drive letter')
    expect(w).not.toContain('remote OS names')
    // The card's own words, as the main process writes them.
    const machines = read('src/main/remote-helper/machines.ts')
    expect(machines).toContain('\'SSH Persistent tabs are kept here after a disconnect, until you end them.\'')
    expect(machines).toContain('\'SSH Persistent tabs are not kept here (no re-attach).\'')
  })

  it('How remote tabs work takes a Windows machine, and only a review off Linux x86-64 stays out', () => {
    const notYet = REMOTE_ROUTE_POINTS.find((p) => p.startsWith('Not through the helper yet: '))!
    for (const text of [notYet]) {
      expect(text).toContain('and a code review on any machine but a Linux x86-64 one (')
      expect(text).toContain('On a Windows machine a post-connect command runs in its SSH shell, the few the session helper cannot run there keep the usual SSH path and say why, and its card says whether SSH Persistent tabs are kept there.')
      expect(text).not.toContain('and Windows machines (')
    }
  })

  it('the preview\'s tips show on every system, and the attention tip says what a Windows machine gets', () => {
    for (const id of ['tip.remote-sudo-and-containers', 'tip.remote-sessions-helper', 'tip.remote-add-mac', 'tip.restart-on-machine', 'tip.remote-account-sign-in', 'tip.switch-account-helper-tab']) {
      expect(tip(id).platforms, id).toBeUndefined()
      expect(tip(id).variants.primary.body, id).not.toMatch(/\(Windows, a preview|\*\*off by default\*\* \(Windows\)|a preview in the app on Windows/)
    }
    const attention = tip('tip.remote-attention').variants.primary.body
    expect(attention).toContain('On a Windows host the usual SSH path does not light it yet; a Claude Code tab through the session helper on a Windows machine you added (a preview) does, through its hooks.')
    expect(attention).not.toContain('Windows hosts are not covered yet.')
    expect(tip('tip.remote-sessions-helper').variants.primary.body).toContain('**Add a machine** (a Linux machine, a Mac or a Windows machine, x86-64 or arm64)')
    // L9 fix round (the review's NIT 9): the card marks and the not-kept reason
    // of a Mac and a Windows machine (machines.ts WINDOWS_NOT_KEPT_MORE).
    expect(tip('tip.remote-sessions-helper').variants.primary.body).toContain('(Ubuntu, Rocky Linux, Debian, Fedora, a Raspberry Pi, the Linux penguin, a plain laptop outline for a Mac, or the Windows mark)')
    expect(tip('tip.remote-sessions-helper').variants.primary.body).toContain('(a Linux machine whose logind ends your processes when you log out, or a Windows machine that ends a session when its connection closes)')
    expect(read('src/main/remote-helper/machines.ts')).toContain('This machine ends a session when its connection closes.')
    // L9 fix round (the review's NIT 12): the tour's comment says every system.
    // 2.1.3-beta.38 (the remote cutover, ADR-046): there is no switch to draw.
    expect(read('src/renderer/components/GuidedTour.tsx')).toContain('with no switch from 2.1.3-beta.38')
    expect(read('src/renderer/components/GuidedTour.tsx')).not.toContain('app on Windows only (its switch is drawn there alone)')
  })
})

// Lane L7 parts 2a and 2c: the macos-arm64 leg signs in to a Mac by its saved
// password (the app's askpass, and the app's own read of the password back from
// a keychain), so no surface says a saved password was not tried on a Mac. No
// leg ran a sudo check on a Mac, so that caveat stays.
describe('a saved password on a Mac: tried in beta.30, a saved sudo password still not', () => {
  it('the Feature Guide, the tips, the tour card, the user guide and README say so', () => {
    expect(section('machines')).toContain('On a Mac, the app\'s tests signed in with a key and with a saved password; a saved sudo password has not been tried there yet.')
    // 2.1.3-beta.32 (lane L10): Add a machine takes the machine itself, and looks at it first (plan D38)
    expect(tip('tip.remote-add-mac').variants.primary.body).toContain('then press **Add a machine** and give its address, user and sign-in, or **Fill from config** from a saved SSH config')
    expect(tip('tip.remote-sessions-helper').variants.primary.body).toContain('and **Add a machine** accepts it at the machine\'s first connection)')
    expect(tip('tip.remote-sudo-and-containers').variants.primary.body).toContain('On a Mac, a saved sudo password has not been tried yet.')
    expect(read('docs/USER_GUIDE.md')).toContain('On a Mac, the app\'s tests signed in with a key and with a saved password. For a saved password')
    expect(read('README.md')).toContain('signing a Claude Code account in there has not been tried with a real account, and a saved sudo password has not been tried there yet.')
    const said = [knowledge, ...TIPS_LIBRARY.map((t) => flat(t.variants.primary.body)), ...trainingSteps.flatMap((c) => (c.highlights ?? []).map(flat)), read('docs/USER_GUIDE.md'), read('README.md')].join('\n')
    expect(said).not.toMatch(/saved password has not been tried on a Mac|a saved password, and a saved sudo password, have not|a saved password and a saved sudo password have not|signed in with a key; a saved password has not/)
  })
})

// Item D: the known issues a beta.30 user can meet, each with its workaround, in
// the Feature Guide's Known issues (and what Ask Conductor knows). No planning
// number, drive path or source file name is in them (app-knowledge.test.ts).
describe('the known issues beta.30 adds, each with its workaround', () => {
  const issues = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body.split(/\n\s*\n/).map(flat)
  const issue = (has: string): string => {
    const found = issues.filter((p) => p.includes(has))
    expect(found, has).toHaveLength(1)
    return found[0]
  }

  it('names the Windows tabs that keep the usual SSH path, why, and what to change, in the route\'s own steps', () => {
    const i = issue('on a Windows machine you added, a post-connect command that opens a shell or a session of its own')
    for (const part of [
      // 2.1.3-beta.38 fix round (the remote cutover's review, MAJOR): a saved
      // sudo password goes through the helper all the same; its sudo asks in
      // the terminal (the sudo entry), so it is no longer one of these tabs.
      'A config that saves a sudo password and has a post-connect command goes through the session helper all the same (from 2.1.3-beta.38), and its sudo asks in the terminal (Sudo asks in terminal; see the entry on the saved sudo password above).',
      // 2.1.3-beta.39 (lane CPC39): a container config's own command runs on the machine first, so a container is no longer one of these tabs.
      // 2.1.3-beta.39 (lane LEG39, PR 3): the Git Bash and cmd.exe post-connect shapes went through the helper; the tail is what is left.
      'A machine whose record does not hold its SSH shell yet is read at the start (the tab waits for one Check), and one whose SSH shell the session helper does not run through says Shell not supported.',
      'Workaround: do what the line says.',
      'set the machine\'s OpenSSH DefaultShell to cmd.exe, PowerShell or Git Bash; or press Check on the Machines page; then Restart the tab.',
      // L9 fix round (the review's NIT 11): the Windows opens-a-shell reader
      // (post-connect-shape.ts windowsOpensShell) keeps the usual path too.
      // 2.1.3-beta.39 (lane LEG39, PR 4): refused, no longer on the usual path: Opens a shell, with Edit config.
      'a post-connect command that opens a shell or a session of its own (cmd /k, powershell -NoExit, Enter-PSSession or Git Bash\'s own bash, for example) starts nothing',
      'the tab says Opens a shell, with Edit config (from 2.1.3-beta.39), since the session helper starts the assistant after that command ends, not inside the shell it opened.',
      'Make a command that opens a shell one that ends (a cd, or an environment set up), or remove it, or add that user on it as a machine of its own;',
    ]) expect(i, part).toContain(part)
    expect(i).not.toContain('a config in a container')
    expect(i).not.toContain('set its Runtime to On the host')
    expect(i).not.toContain('the usual SSH path types the saved password')
    expect(i).not.toContain('Remove the saved sudo password')
    expect(section('machines')).toContain('A post-connect command that opens a shell or a session of its own there (cmd /k, powershell -NoExit, Enter-PSSession or Git Bash\'s own bash, for example) starts nothing, and the tab says Opens a shell, with Edit config (from 2.1.3-beta.39;')
    expect(read('src/shared/post-connect-shape.ts')).toContain('PowerShell\'s interactive')
    // 2.1.3-beta.39 (lane LEG39, PR 4 with PR 2): a Windows machine's shell opened by the command is read by windowsCommandOpensShell, a POSIX machine's by postCommandOpensOn for its login shell's kind.
    expect(read('src/main/remote-helper/route.ts')).toContain('(isWindowsShell(runsIn) ? windowsCommandOpensShell(own, runsIn) : postCommandOpensOn(own, runsIn ?? \'sh\').kind === \'refused\')) return today(\'postCommandOpens\')')
    const route = read('src/main/remote-helper/route.ts')
    expect(route).toContain('windowsSudo: \'remove its config\\\'s saved sudo password or its post-connect command, then Restart\'')
    // 2.1.3-beta.39 (containers under machines, PR 4): `windowsContainer` is lifted; the route holds no words for it.
    expect(route).not.toContain('windowsContainer')
  })

  it('names the login names ssh refuses, and the rename that keeps the profile folder', () => {
    const i = issue('a sign-in name that holds an apostrophe, a backtick, & ( ) { or } cannot be reached through the session helper yet')
    expect(i).toContain('the 9.5p2 that Windows ships among them')
    expect(i).toContain('OpenSSH 10.6 and later on this computer also refuse a name with a backslash (DOMAIN\\user) or a $.')
    expect(i).toContain('Workaround: rename that Windows account\'s sign-in name to one without those characters (its profile folder keeps its name, so a folder with an apostrophe in its name still works); for a domain account, write it as user@domain.')
    expect(read('src/main/remote-helper/ssh-exec.ts')).toContain('refuses a user name that holds an apostrophe, a backtick, & ( ) { or } when it is named on its command line')
  })

  it('names the instruction-file copies, the hooks of a project anyone can write, leftover folders, WSL, encoded commands and a Mac\'s Local Network permission', () => {
    // L9 fix round (the review's MINOR 4): the shared files are the CLIs' own,
    // in their own folders of the profile (scripts-windows.ts: a COPY of the
    // same name in RF), not files directly in the home folder.
    const copies = issue('each account\'s folder holds a copy of your shared CLAUDE.md')
    expect(copies).toContain('a copy of your shared CLAUDE.md (the one in the .claude folder of your home folder there) and AGENTS.md (the one in the')
    expect(copies).toContain('Workaround: make the changes every account should share in those shared files themselves, the CLAUDE.md in the .claude folder and the AGENTS.md in the')
    expect(copies).not.toContain('in your own file in your home folder there')
    expect(read('src/main/remote-helper/scripts-windows.ts')).toContain('is a COPY of the same name in')
    expect(issue('a project\'s own hooks are added to a session only when the project\'s folder is one your account alone can write')).toContain('Workaround: keep the project in a folder under your profile folder on that machine.')
    expect(issue('can leave a small working folder behind in the app\'s aicc folder there')).toContain('Workaround: Remove the machine on the Machines page and Add it again')
    expect(issue('a Linux distribution of WSL that runs an SSH server of its own')).toContain('its sessions last only while Windows keeps that distribution running')
    expect(issue('every command the app sends to a Windows machine is one encoded Windows PowerShell script')).toContain('has not been tried')
    expect(issue('reaching a machine on your local network needs macOS\'s Local Network permission')).toContain('System Settings, Privacy and Security, Local Network, then press Check')
  })

  // L9 fix round (the review's MINOR 6): lane L7 part 2g's open points 2 and
  // 6. On the usual SSH path, a home with a space keeps the app's own tmux from
  // being used (the wrapper's tmux path and the stage sentinel take only
  // [A-Za-z0-9_./-]; the push's bare $HOME words split).
  it('names the usual SSH path to a home with a space, which runs without the app\'s own tmux, with its workaround', () => {
    const i = issue('whose home folder\'s path holds a space (an account from a directory service, for example) runs without tmux persistence')
    expect(i).toContain('An SSH Persistent session on the usual SSH path to a Linux or Mac host whose home folder\'s path holds a space')
    expect(i).toContain('it cannot use a tmux from a folder whose path holds a space, so the session runs like an SSH session that is not persistent: its tab says persistent session unavailable')
    expect(i).toContain('Workaround: install tmux from the host\'s own packages (for example sudo apt install tmux), or add the machine on the Machines page, so its tabs run through the session helper, then start the session again.')
    expect(read('src/main/ssh-tmux.ts')).toContain('export const SAFE_TMUX_BIN_RE = /^[A-Za-z0-9_./-]+$/')
    expect(read('src/shared/ssh-tmux-persistence.ts')).toContain('return `persistent session unavailable: ')
  })

  it('scopes the attention issue to the usual SSH path, and refuses a review on a Windows machine as on a Mac', () => {
    expect(issue('does not raise the attention indicator in this release')).toContain('A Windows host on the usual SSH path (one that does not run through the session helper) does not raise the attention indicator in this release; a Claude Code tab through the session helper on a Windows machine you added does, through its hooks.')
    expect(knowledge).not.toContain('Windows remote hosts do not raise the attention indicator')
    expect(issue('Code review (preview): a review asked for from a Claude Code tab through the session helper')).toContain('So it is on a Windows machine you added, x86-64 or arm64.')
  })
})

// Item E: the Feature Guide cards (the tour's own cards) and the user guide take
// a Windows machine, and no longer place the remote preview in the Windows app.
describe('the tour cards and the user guide: a Windows machine, and the preview on every system', () => {
  const card = (id: string): string => {
    const s = trainingSteps.find((c) => c.id === id)!
    return flat([s.summary ?? '', ...(s.highlights ?? []), ...(s.bullets ?? []), ...(s.howToTrigger ?? []).map((h) => `${h.label}: ${h.value}`), s.proTip ?? ''].join('\n'))
  }

  it('the Machines card lists Windows machines, says what Add asks and puts there, and what its card shows', () => {
    const m = card('machines')
    expect(m).toContain('The Machines page also lists, under **Other machines**, the Linux machines (x86-64 or arm64, a Raspberry Pi included), the Macs and the Windows machines (x86-64 or arm64) you added for remote sessions through the session helper (preview, in the app on every system)')
    // 2.1.3-beta.32 (lane L10): Add a machine takes the machine itself, and looks at it first (plan D38)
    expect(m).toContain('Add looks at the machine first and writes nothing there: **Already added as** its name, with **Open**, or **Install helper on** the machine, then **Added**. So it knows a Windows machine before it asks.')
    expect(m).toContain('gets the session helper and its two console files in an aicc folder in your local application data there, put there by one fixed Windows PowerShell script')
    // 2.1.3-beta.32 (lane L10): the Machines page as cards with a right bar (lane L6)
    expect(m).toContain('and its bar its **SSH shell** (cmd.exe, Windows PowerShell, PowerShell 7 or Git Bash) and, under **Connection**, whether SSH Persistent tabs are kept there')
    // 2.1.3-beta.32 (lane L10): a tab's notices rise as a toast out of its status line (lane L19)
    expect(m).toContain('the few the helper cannot run there keep the usual SSH path, and the tab says so in a toast out of its status line')
    expect(m).toContain('On a Windows machine you added, a picture goes onto that machine\'s clipboard instead')
    // 2.1.3-beta.32 (lane L10): an account signs in on a machine from its Machines row on the Accounts page (lane L7)
    expect(m).toContain('Accounts: The Accounts page -> an account -> Machines')
    expect(m).not.toMatch(/On Windows, the Machines page also lists|On Windows, each machine|from the Windows app|On Windows: Machines/)
  })

  // The second assistant's own card is pinned in beta25-release-copy.test.ts,
  // beside its other pins, so this file names no assistant but Claude Code.
  it('the Code review and Settings cards place the preview on every system and name a Windows machine', () => {
    expect(card('code-review')).toContain('on a Linux machine (a preview) can ask for a')
    expect(card('code-review')).toContain('Linux x86-64 machines so far (a Mac or a Windows machine refuses it)')
    // 2.1.3-beta.38 (the remote cutover, ADR-046): no switch to name as a third preview.
    expect(card('settings')).toContain('Remote sessions have no switch: a Claude Code SSH tab, or a ')
    expect(card('settings')).not.toContain('A third preview, **Remote sessions through the session helper**')
    expect(card('settings')).toContain('config\'s tab, to a Linux machine, a Mac or a Windows machine you added')
    // 2.1.3-beta.32 (lane L10 fix round 1): SSH Persistent's row is in the bar's Connection (lane L6).
    expect(card('settings')).toContain('(on a Windows machine, where its bar\'s **Connection** says such tabs are kept)')
    for (const id of ['code-review', 'settings', 'machines']) expect(card(id), id).not.toMatch(/\(a preview, Windows\)|On Windows a third preview/)
  })

  it('the Feature Guide\'s remote paragraphs say every system, and name a Linux machine\'s os-release card apart', () => {
    // 2.1.3-beta.38 (the remote cutover, ADR-046): every Claude Code SSH tab, with no setting.
    expect(knowledge).toContain('Every Claude Code SSH tab, in the app on Windows, macOS and Linux alike, runs through the session helper on its machine (a preview): a Linux x86-64 or arm64 machine, a Mac with Apple silicon or Intel, or a Windows machine, x86-64 or arm64, that you add on the Machines page')
    expect(knowledge).toContain('On a Mac or a Windows machine, signing a Claude Code account in there has not been tried with a real account yet')
    expect(knowledge).not.toContain('On Windows, a preview can run a Claude Code SSH tab')
    // The usual-path note, in the words the tab shows.
    // 2.1.3-beta.32 (lane L10): a tab's notices rise as a toast out of its status line (lane L19)
    // 2.1.3-beta.38 (the remote cutover): only a shape the helper cannot run yet takes it, and says so every time.
    expect(knowledge).toContain('A few saved shapes the session helper cannot run yet start on the usual SSH path as before, and say so every time in the tab\'s toast, Usual SSH path (point at it for the whole sentence: This tab took the usual SSH path, not the session helper, because, and the reason)')
    expect(knowledge).not.toContain('With the preview on, a tab that takes the usual SSH path')
    // 2.1.3-beta.32 (lane L10): the Machines page as cards with a right bar (lane L6)
    expect(section('machines')).toContain('with its architecture. For a Linux machine, the card names the system and its version, as the machine\'s os-release file says it')
  })

  it('the user guide has a bullet for a Windows machine, with the folder rule, the refused names and the password for account sign-in', () => {
    const g = read('docs/USER_GUIDE.md')
    const w = g.split('- **A Windows machine.**')[1]?.split('- **SSH Persistent where logind')[0] ?? ''
    for (const part of [
      'the Machines page adds a Windows machine, x64 or Arm64, running Windows 10 version 1809, Windows Server 2019 or later, with its OpenSSH server on',
      'Three files go into a private folder in your account\'s local application data folder there',
      'SSH shell: cmd.exe, Windows PowerShell, PowerShell 7 or Git Bash. Git for Windows is not needed there.',
      // 2.1.3-beta.32 (lane L10): a tab's notices rise as a toast out of its status line (lane L19)
      'a post-connect command that opens a shell of its own there (`cmd /k`, `powershell -NoExit`, Git Bash\'s own `bash`) starts nothing, and the tab says *Opens a shell*, with *Edit config*',
      // 2.1.3-beta.32 (lane L10): Add a machine takes the machine itself, and looks at it first (plan D38)
      'Add looks at the machine first, writing nothing there, so it knows a Windows machine before it asks',
      // 2.1.3-beta.31 (lane L11): the folder sentence now takes
      // a drive path; beta31-release-copy.test.ts pins it.
      'for example: The remote directory cannot hold & (U+0026).',
      'A sign-in name with an apostrophe, a backtick, & ( ) { or } cannot be reached yet',
      // L9 fix round (the review's MINOR 3): hedged as the known issue is;
      // F19 measured the logon, not where either CLI keeps its sign-in.
      'reach the machine with its saved password, not a key: a key sign-in cannot unlock Windows\' data protection there, so a CLI that keeps its sign-in that way cannot sign in.',
    ]) expect(w, part).toContain(part)
    expect(g).toContain('runs on this computer, or, as a preview in the app on every system,')
    expect(g).not.toContain('with the remote sessions preview turned on')
    expect(g).toContain('An arm64 machine, a Mac or a Windows machine refuses with a reason until it is proven there')
    expect(g).not.toMatch(/Windows only, off by default|\(Windows, a preview, off by default\)|On Windows, with \*Remote sessions through the session helper\* on/)
  })
})

// The surface sweep: adding a Windows machine is a step a user would not find
// alone (its OpenSSH server, the question asked again, the folder under the
// home, the password for an account), so a tip says how, as tip.remote-add-mac
// does for a Mac. L9 fix round (the review's MAJOR 1): the app has no Remote
// OS control, so the tip never asks for one.
describe('a tip says how to add a Windows machine', () => {
  it('on every system, pointing at the Machines page, with what it needs and what is not there yet', () => {
    const t = tip('tip.remote-add-windows')
    expect(t.platforms).toBeUndefined()
    expect(t.variants.primary.actionTarget).toBe('machines')
    expect(t.variants.primary.shortText.length).toBeLessThan(60)
    const b = flat(t.variants.primary.body)
    expect(b).toContain('the **Machines** page adds a Windows machine, x64 or Arm64, running Windows 10 version 1809, Windows Server 2019 or later')
    // 2.1.3-beta.32 (lane L10): Add a machine takes the machine itself, and looks at it first (plan D38)
    expect(b).toContain('Turn on the machine\'s **OpenSSH Server** (an optional feature of Windows), then press **Add a machine** and give its address, user and sign-in, or **Fill from config** from a saved SSH config: it looks at the machine first, so it knows a Windows machine before it asks, and its **Details** name the Windows files before anything is sent.')
    // 2.1.3-beta.31 (lane L11): a drive path is taken now.
    expect(b).toContain('Give a session\'s folder there as a drive path, or under your home folder, as in ' + '\u0060~/My Work\u0060' + '.')
    expect(b).not.toContain('a drive path is not taken yet')
    expect(b).not.toContain('Remote OS')
    expect(b).toContain('To sign an account in there, reach the machine with its saved password, not a key: a key sign-in cannot unlock Windows\' data protection there, so a CLI that keeps its sign-in that way cannot sign in.')
    expect(b).toContain('Code reviews are not available on a Windows machine yet')
  })
})

// Item F: README's remote section and its downloads say what beta.30 ships, and
// the release workflow's installer name is the one README gives.
describe('README: a Windows machine, the preview on every system, and one Windows installer for x64 and Arm64', () => {
  const readme = (): string => read('README.md')

  it('adds a Windows machine in the preview that runs in the app on every system', () => {
    const r = readme()
    // 2.1.3-beta.38: agent sessions through the session helper are on by default, so this is not a third preview.
    expect(r).toContain('A preview, in the app on Windows, macOS and Linux alike: the Machines page adds a Linux machine (x86-64 or arm64), a Mac (Apple silicon or Intel) or a Windows machine (x64 or Arm64; Windows 10 version 1809, Windows Server 2019 or later, with its OpenSSH server on)')
    expect(r).toContain('or for a Windows machine the helper and its two console files put in your local application data there by PowerShell commands, each checked by its SHA-256')
    // 2.1.3-beta.32 (lane L10): the Machines page as cards with a right bar (lane L6)
    expect(r).toContain('a plain laptop outline for a Mac, or the Windows mark) and names the system and its version, and its bar says when the machine was last seen or that it is not reachable (for a Windows machine also its SSH shell, and whether SSH Persistent tabs are kept there)')
    // 2.1.3-beta.32 (lane L10): the Machines page as cards with a right bar (lane L6)
    expect(r).toContain('A Windows machine\'s bar says whether it keeps them; where it does not, such a tab ends with its connection and carries on its conversation at its next start.')
    // 2.1.3-beta.32 (lane L10): a tab's notices rise as a toast out of its status line (lane L19)
    expect(r).toContain('starts nothing and the tab says Opens a shell (a saved sudo password with a post-connect command goes through the helper, and that sudo asks in the terminal); Git for Windows is not needed there, image paste and Snap put the picture on that machine\'s clipboard, and code reviews are not available there yet.')
    expect(r).not.toMatch(/A third preview on Windows|a preview in the app on Windows|On Windows, with remote sessions through the session helper on/)
  })

  it('names the attention indicator, reviews and account sign-in on a Windows machine as they are', () => {
    const r = readme()
    expect(r).toContain('On a Windows host the usual SSH path does not raise it yet; a Claude Code tab through the session helper on a Windows machine you added does, through its hooks.')
    expect(r).not.toContain('but not on Windows hosts yet')
    expect(r).toContain('a tab on any other machine (a Mac or a Windows machine among them) or on the usual SSH path is refused.')
    expect(r).toContain('reach a Windows machine with its saved password, since a key sign-in cannot unlock Windows\' data protection there, so a CLI that keeps its sign-in that way cannot sign in')
  })

  it('gives one Windows installer for x64 and Arm64, by the name the release workflow writes, and says a real Windows on Arm PC was not tried', () => {
    const r = readme()
    expect(r).toContain('(`AI-Code-Conductor-x.y.z.exe` for Windows, one installer for x64 and Arm64,')
    expect(read('.github/workflows/release.yml')).toContain('INSTALLER="AI-Code-Conductor-${VERSION}.exe"')
    expect(r).toContain('| **Windows** | 10 or 11, x64, or Windows 11 on Arm64: the one installer installs the app that matches the PC (not yet tried on a real Windows on Arm PC).')
    expect(r).toContain('badge/Windows%20(x64%2C%20arm64)%20%7C%20macOS%20(arm64)')
  })
})

// Item G: the design records say what was built for a Windows machine.
describe('the ADRs and the helper protocol record the Windows host as built', () => {
  it('ADR-030 has D10 as built, a Windows hosts as built paragraph and its sentences, and exception 2 moved on', () => {
    const adr = read('architecture/decisions/2026-11-15-adr-030-one-session-helper-on-every-machine.md')
    expect(adr).toContain('opens as a labelled plain terminal. **As built in 2.1.3-beta.30 (2026-12-06):** a Windows machine is added and its tabs run through the helper ("Windows hosts as built")')
    expect(adr).toContain('Windows hosts as built (2.1.3-beta.30, 2026-12-06;')
    // L9 fix round (the review's NIT 8): only the module checks switched the
    // DefaultShell; the real-CLI rounds ran under cmd.exe.
    expect(adr).toContain('On windows-2025 x64: the module checks under all four shells; real Claude Code turns under cmd.exe, also with Git for Windows hidden;')
    expect(adr).not.toContain('windows-2025 x64 under all four shells (real Claude Code turns')
    // L9 fix round (the review's MAJOR 1): what a config made in the app does.
    expect(adr).toContain('No control in the session dialog sets a config\'s remote OS yet, so a config made in the app names none: its Add asks for the sh files first and asks again once the probe reads Windows, and the dialog and the spawn door hold its session folder to the POSIX folder rule')
    expect(adr).toContain('Every live check marked its configs Windows by hand, so that path is unit tested only.')
    expect(adr).toContain('`<LocalApplicationData>\\aicc\\<device id>\\helper\\<folder>`: `aicc-helper.exe`, `conpty\\conpty.dll` and `conpty\\OpenConsole.exe`')
    expect(adr).toContain('Each hold\'s own reading (`AICC-JOB inside|outside`) is checked against the record')
    expect(adr).toContain('config to a Windows machine starts through the helper and showed its own sign-in screen on both Windows runners')
    // Each sentence as the code has it.
    const route = read('src/main/remote-helper/route.ts')
    for (const key of ['windowsSudo', 'windowsShell']) {
      const said = new RegExp(`- \`${key}\`: "([^"]+)"`).exec(adr)?.[1]
      expect(said, key).toBeTruthy()
      expect(route, key).toContain(said!.replace(/'/g, '\\\''))
    }
  })

  it('ADR-032\'s Windows row names the clipboard writer as built', () => {
    const adr = read('architecture/decisions/2026-11-28-adr-032-images-reach-every-cli-through-its-own-clipboard-paste.md')
    expect(adr).toContain('the writer is a short-lived child of the holder (`__clipboard`, `helper/src/hostclip.rs`), from a message-only window')
    expect(adr).toContain('The key is Alt+V (ESC v) for both CLIs, sent only when the holder the tab\'s own connection reached offers `clipboard`')
  })

  it('the helper protocol has the shared user rule, the Windows status line and the launch fields the app sends', () => {
    const p = read('docs/remote/helper-protocol.md')
    expect(p).toContain('The user ~~matches `^[A-Za-z0-9_][A-Za-z0-9._@-]{0,63}$`~~ follows, from 2.1.3-beta.30, the one rule the app and the helper share')
    expect(p).toContain('`AICC-EXIT <nonce> <status>` to standard error and exits, with 1 for a status outside 0 to 254')
    expect(p).toContain('and 1 for any other status or for no line, never 0')
    expect(p).toContain('~~The app does not yet send either field or copy those files.~~ **As built in 2.1.3-beta.30 (lanes L5 and L6):**')
    expect(p).toContain('- **Launch on Windows: `envBase` and `pathFirst`** (from 2.1.3-beta.30')
    expect(read('src/main/remote-helper/session.ts')).toContain('{ envBase: \'own\', conpty: \'bundled\' }')
    expect(read('src/main/remote-helper/scripts-windows.ts')).toContain('if ($s -lt 0 -or $s -gt 254) { $s = 1 }')
  })
})

// L9 fix round (the review's MAJOR 1): the session dialog has no Remote OS
// control (no renderer code writes sshConfig.remoteOs), and the dialog and the
// spawn door take a drive path only for a config that names Windows. So no
// user surface may tell a user to set it, or promise a drive-path folder.
describe('no surface promises a Remote OS setting or a drive-path folder the app cannot reach', () => {
  it('the changelog entry, the Feature Guide, the tips, the tour cards, the user guide and README', () => {
    const said = [
      everything,
      knowledge,
      ...TIPS_LIBRARY.map((t) => flat(t.variants.primary.body)),
      ...trainingSteps.flatMap((c) => (c.highlights ?? []).map(flat)),
      read('docs/USER_GUIDE.md'),
      read('README.md'),
    ].join('\n')
    // L9 fix round (the review's MINOR 3): nothing measured that either CLI
    // keeps its sign-in with Windows' data protection.
    expect(said).not.toMatch(/data protection (the|that) sign-in is kept with/)
    expect(said).not.toMatch(/remote OS names|Remote OS\*\* set to Windows|with its Remote OS set|may be a drive path|a drive path such as C:\\Users\\me\\My Work|may be a Windows path that starts with a drive letter/)
    // 2.1.3-beta.31 (plan steps L10.2 and L10.3): both rules
    // read the remote OS of the machine added at the config's target too
    // (shared/remote-os.ts); the pins follow the code.
    expect(read('src/renderer/components/config-editor/draft.ts')).toContain('configFolderRefusal(d.remotePath.trim(), sshFields(d, c.initial), c.systems)')
    expect(read('src/main/ipc/pty-handlers.ts')).toContain('const folder = remoteFolderRefusal(s.remotePath, s.remoteOs === \'windows\')')
  })
})

function read(file: string): string {
  return readFileSync(resolve(ROOT, file), 'utf8').replace(/\s+/g, ' ')
}
