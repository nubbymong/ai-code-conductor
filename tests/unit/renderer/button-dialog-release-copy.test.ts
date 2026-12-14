// 2.1.3-beta.38 release copy for the button dialog (the remembered kind, Shows
// in in the words All configs and This config only, Where it runs only when
// there is a choice, the line a button types, and the states that stand for
// the old paragraphs). The changelog guard checks only that CHANGELOG.md is in
// sync; this pins what each surface says about the dialog now, so a later
// sweep cannot put back "a new button opens on Command" or "Global or
// Session" for a button's Shows in.
// No word of the second assistant is in this file, for the WP1 gate (the
// legacy-assistant manifest lists every file that names it).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { changelog } from '../../../src/renderer/changelog'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'

const ROOT = resolve(__dirname, '../../..')
const flat = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\s+/g, ' ')
const source = (file: string): string => flat(readFileSync(resolve(ROOT, file), 'utf8'))
const knowledge = APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).join('\n')
const tip = (id: string) => TIPS_LIBRARY.find((t) => t.id === id)

describe('the button dialog, as the surfaces say it (2.1.3-beta.38)', () => {
  it('the beta.38 entry has the one line, and CHANGELOG.md carries it', () => {
    const line = 'New button opens on the kind you picked last, Prompt the first time. Shows in reads All configs or This config only, Where it runs shows only when there is a choice, and the line a button types is shown again. The notes list groups its notes under All configs and This config only.'
    const entry = changelog.find((e) => e.version === '2.1.3-beta.38')!
    expect(entry.changes.map((c) => c.description)).toContain(line)
    expect(source('CHANGELOG.md')).toContain(line)
  })

  it('the Feature Guide: the kind picked last, the line, Where it runs only with a choice, the new Shows in words, and a secret at the next shell start', () => {
    expect(knowledge).not.toContain('a new button opens on Command')
    expect(knowledge).not.toContain('where it shows (Global or Session)')
    expect(knowledge).not.toContain('(Global only, No arguments)')
    expect(knowledge).not.toContain('A Session prompt button')
    expect(knowledge).not.toContain('Moving such a button to Session')
    expect(knowledge).toContain('a new button opens on the kind you picked last, Prompt the first time, or Command on a tab with no agent')
    expect(knowledge).toContain('Then Where it runs, shown only when there is a choice')
    expect(knowledge).toContain('where it shows (All configs, This config only, or Selected configs)')
    expect(knowledge).toContain('a secret\'s reference in the place of {secret} (never its value)')
    expect(knowledge).toContain('A secret reaches a shell when that shell starts, so a new or changed value says Next shell start: Restart the partner to use it there.')
    // The beta.38 merge gate: a {secret} no secret fills, and a dialog save that widens where a secret rides.
    expect(knowledge).toContain('A {secret} that no secret fills says No secret, and is typed as written until Add fills it.')
    expect(knowledge).toContain('says Secret: every shell beside Shows in (point at it: its secret then rides every shell you open on this computer)')
    expect(knowledge).toContain('says how many more its secret reaches, such as Secret: +1 config.')
    expect(knowledge).not.toContain('(All configs only, No arguments)')
    expect(knowledge).toContain('(All configs only, Has arguments)')
    expect(knowledge).toContain('A prompt button that shows in This config only or Selected configs, or one with arguments, cannot send to every session')
    expect(knowledge).toContain('On a command or page button Send to all is off and says Prompt only.')
    // Pinned by the beta.36 copy test, kept word for word.
    expect(knowledge).toContain('Turn on Send to all, under More in its edit dialog')
    expect(knowledge).not.toContain('—')
  })

  it('a tip says a Command button can hold a secret, under More, and the tips that name the choice use the new words', () => {
    const secret = tip('tip.command-secret')!.variants.primary
    expect(secret.shortText.length).toBeLessThan(60)
    expect(secret.body).toContain('open **More**, turn on **Secret**')
    expect(secret.body).toContain('**Next shell start**')
    expect(secret.body).toContain('never the value')
    const shift = tip('tip.command-broadcast-shift-click')!.variants.primary
    expect(shift.shortText).toBe('Shift+click an All configs prompt for many sessions')
    expect(shift.shortText.length).toBeLessThan(60)
    expect(shift.body).toContain('a prompt button that shows in **All configs**')
    expect(shift.body).toContain('turn on **Send to all**, under **More**')
    const oneRow = tip('tip.command-bar-one-row')!.variants.primary
    expect(oneRow.body).toContain('then your commands for All configs, then the ones for This config only')
    const announce = tip('tip.announce')!.variants.primary
    expect(announce.body).toContain('at the start of the buttons for All configs')
    for (const t of [secret, shift, oneRow, announce]) expect(t.body).not.toMatch(/\bGlobal (prompt|commands|buttons)\b/)
  })

  it('the tip on where a Command runs says Where it runs is drawn only where there is a choice, and where there is none the line says it', () => {
    const body = tip('tip.command-target')!.variants.primary.body
    expect(body).toContain('Its dialog asks **Where it runs** only where there is a choice')
    expect(body).toContain('**Session\'s machine** or **This computer**')
    expect(body).toContain('On a terminal-only tab: **This terminal**, or a partner')
    // The line is drawn only when what the button types differs from the
    // field (arguments joined, a secret's reference), so the tip says when.
    expect(body).toContain('the row is not drawn; when arguments or a secret change what it types, the line under the field shows it, ending in where the button runs')
    expect(body).not.toContain('the row is not drawn, and the line under the field ends in where the button runs')
    // The old tip said the dialog always names the place for a Prompt and for
    // a session on this computer; neither draws the row now.
    expect(body).not.toContain('and its dialog says which in **Where it runs**')
    expect(body).not.toContain('On a session on this computer: **This computer**, its one partner')
  })

  // The New button dialog merge check (NIT, pre-existing): the notes tip
  // described a list the app no longer has (right-click a note, drag notes,
  // config-scoped or global, a lock on each note) and a lock+ icon in the
  // session header. The list today: the command bar's lock opens it, Edit and
  // Delete on each row, a note shows in All configs or This config only.
  it('the notes tip says the notes list as it is: the bar\'s lock, Edit and Delete on each row, All configs or This config only', () => {
    const notes = tip('tip.notes')!.variants
    const after = notes.postUse!
    expect(after.shortText).toBe('Edit or delete a note on its row')
    expect(after.shortText.length).toBeLessThan(60)
    expect(after.body).toContain('Click the **lock** on the command bar to open the list: each note has **Edit** and **Delete** on its row')
    expect(after.body).toContain('A note shows in **All configs** or **This config only**, picked in its dialog')
    expect(after.body).toContain('the list says which over each group, and folds your other configs\' notes under one line')
    for (const old of ['Right-click a note', 'Drag notes', 'config-scoped', '**global**', 'lock icon']) expect(after.body).not.toContain(old)
    expect(notes.primary.body).toContain('Click the small **lock** on the command bar, then **Add note**')
    expect(notes.primary.body).not.toContain('session header')
    expect(notes.primary.focusHint).toBe('Command bar -- the small lock')
  })

  // PR 2: Selected configs.
  it('Selected configs: the changelog line, the Feature Guide, a tip and the user guide', () => {
    const line = 'A button can show in Selected configs: pick them under More, Shows in.'
    const entry = changelog.find((e) => e.version === '2.1.3-beta.38')!
    expect(entry.changes.map((c) => c.description)).toContain(line)
    expect(source('CHANGELOG.md')).toContain(line)
    for (const said of [
      'Selected configs, offered once there are two saved configs, opens a list of them to tick',
      'its secret reaches the shells of those configs and no other, it runs where an All configs button runs, and it cannot Send to all',
      'One config ticked saves it as This config only for that config.',
      'Deleting a config takes it off the button\'s list, and a button left with one config is This config only for it.',
      'Settings, Custom Commands says how many configs such a button shows in, and names them when you point at it.',
    ]) expect(knowledge, said).toContain(said)
    const selected = tip('tip.command-selected-configs')!.variants.primary
    expect(selected.shortText.length).toBeLessThan(60)
    expect(selected.body).toContain('pick **Selected configs** under **Shows in**')
    expect(selected.body).toContain('its secret reaches only those configs\' shells')
    expect(selected.body).toContain('it cannot **Send to all**')
    const g = source('docs/USER_GUIDE.md')
    expect(g).toContain('**Shows in** offers **Selected configs**: a list of your saved configs to tick')
    expect(g).toContain('Settings, **Custom Commands** says *N configs* for such a button')
    // No em dash in what PR 2 wrote (the guide's own title has one).
    const guidePara = g.slice(g.indexOf('- **Selected configs.**'), g.indexOf('- **Sudo in a post-connect command'))
    expect(guidePara.length).toBeGreaterThan(100)
    for (const text of [knowledge, selected.body, guidePara]) expect(text).not.toContain('—')
  })

  // PR 3: named secrets on this computer.
  it('named secrets: the changelog line, the Feature Guide, a tip and the user guide', () => {
    const line = 'A Command button can hold several secrets, each by name: write {secret:NAME} where its value goes.'
    const entry = changelog.find((e) => e.version === '2.1.3-beta.38')!
    expect(entry.changes.map((c) => c.description)).toContain(line)
    expect(source('CHANGELOG.md')).toContain(line)
    for (const said of [
      'A Command button can hold several secrets, each by name: under Secret, Add gives one a name (letters, digits and _, starting with a letter) and a value, and {secret:NAME} in its command or arguments is where that value goes, by the same rules as {secret}.',
      'Turned on for a command that holds a {secret:NAME} and no {secret}, Secret starts on that secret, by its name, and a secret with no name yet says Name needed.',
      'A button holds up to 8 named secrets, each name once.',
      'A name whose {secret:NAME} is not in the command says No token, and a {secret:NAME} with no secret by that name is typed as written.',
      'Each value goes to the keychain, never into the button or the line it types, and a secret you remove has its value deleted when you save.',
      'When the keychain cannot store a value, the tab\'s toast says Secret not saved.',
    ]) expect(knowledge, said).toContain(said)
    const named = tip('tip.command-named-secrets')!.variants.primary
    expect(named.shortText.length).toBeLessThan(60)
    expect(named.body).toContain('open **More** and turn on **Secret**: it starts on that secret, by its name')
    expect(named.body).toContain('**Add** lists one more')
    expect(named.body).not.toContain('press **Add**')
    expect(named.body).toContain('`{secret:NAME}`')
    expect(named.body).toContain('up to 8 named secrets')
    expect(named.body).toContain('**No token**')
    expect(named.body).toContain('never in the button or the line it types')
    const g = source('docs/USER_GUIDE.md')
    const guidePara = g.slice(g.indexOf('- **Named secrets.**'), g.indexOf('- **Selected configs.**'))
    expect(guidePara).toContain('**Add** gives one a name (letters, digits and `_`, starting with a letter) and a value')
    expect(guidePara).toContain('Turned on for a command that holds a `{secret:NAME}` and no `{secret}`, **Secret** starts on that secret, by its name.')
    expect(guidePara).toContain('up to 8, each name once.')
    expect(guidePara).toContain('*Secret not saved* on the tab\'s toast')
    for (const text of [knowledge, named.body, guidePara]) expect(text).not.toContain('—')
  })

  it('the user guide says the same', () => {
    const g = source('docs/USER_GUIDE.md')
    expect(g).not.toContain('(a new button opens on Command)')
    expect(g).not.toContain('**Shows in** (Global or Session)')
    expect(g).toContain('a new button opens on the kind you picked last, **Prompt** the first time')
    expect(g).toContain('**Shows in** (**All configs**, **This config only** or **Selected configs**)')
    expect(g).toContain('*Next shell start*')
  })
})
