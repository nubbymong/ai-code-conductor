// 2.1.3-beta.39 (lane LEG39, PR 4, round 3): what a user reads about a post-connect command that opens a shell, on every surface that carries it.
//
// Two sentences are the ones a user has no other way to find, and both are said on each surface (the Remote sessions points the
// Machines page shows, the known issue, the user guide), so one cannot drift from the others:
//   - in a shell the helper takes, a command that fails or is stopped ENDS THE TAB with its status and what it printed (there is no
//     plain shell to fall back to, as there is after a step); Restart tries again;
//   - on a machine whose login shell is fish, csh or tcsh, a shell of the closed table is refused the same way as any other (those shells
//     read the command as their own text and have no wrapper that gives the CLI to the shell it opens); any other login shell runs it.
// The change entry is not pinned here: it says the same in its own words (changelog.ts, guarded by CI). The tips library has one entry on
// this, tip.terminal-only-ssh (src/renderer/tips-library.ts): it carries the first sentence only, in its own words ("ends the tab with its
// status"), and the first describe pins that.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { APP_KNOWLEDGE_SECTIONS } from '../../../src/shared/app-knowledge'
import { TIPS_LIBRARY } from '../../../src/renderer/tips-library'
import { REMOTE_ROUTE_POINTS } from '../../../src/shared/remote-machines'

/** Whitespace as one space, and the markdown marks out. */
const flat = (s: string): string => s.replace(/[`*]/g, '').replace(/\s+/g, ' ')

const ENDS = 'ends the tab with its status and what it printed'

const points = REMOTE_ROUTE_POINTS.map(flat).join(' ')
const issues = APP_KNOWLEDGE_SECTIONS.find((s) => s.id === 'known-issues')!.body.split(/\n\s*\n/).map(flat)
const issue = issues.find((p) => p.includes('whose After connecting command opens a shell as another user or on another machine'))
const guide = flat(readFileSync(resolve(__dirname, '../../../docs/USER_GUIDE.md'), 'utf8'))
const featureGuide = APP_KNOWLEDGE_SECTIONS.map((s) => flat(s.body)).find((b) => b.includes('Remote sessions through the session helper are a preview with no setting'))

describe('a command that opens a shell: a failed or stopped command ends the tab with its status and what it printed', () => {
  it('the Remote sessions points say it', () => {
    expect(points).toContain(ENDS)
  })

  it('the known issue says it', () => {
    expect(issue, 'the known issue on a command that opens a shell').toBeDefined()
    expect(issue).toContain(ENDS)
  })

  it('the user guide says it', () => {
    expect(guide).toContain(ENDS)
  })

  it('the Feature Guide says it', () => {
    expect(featureGuide, 'the Feature Guide section on remote sessions').toBeDefined()
    expect(featureGuide).toContain(ENDS)
  })

  it('the tip on a Terminal only tab\'s After connecting command says it, in its own words', () => {
    const tip = TIPS_LIBRARY.find((t) => t.id === 'tip.terminal-only-ssh')
    expect(tip, 'tip.terminal-only-ssh').toBeDefined()
    expect(flat(tip!.variants.primary.body)).toContain('ends the tab with its status')
  })
})

describe('a command that opens a shell, on a machine whose login shell is fish, csh or tcsh: a shell of the closed table is refused the same way', () => {
  it('the Remote sessions points say it', () => {
    expect(points).toContain('so does a shell of that table on a machine whose login shell is fish, csh or tcsh, which read the command as their own text')
  })

  it('the known issue says it, and what makes it work', () => {
    expect(issue).toBeDefined()
    expect(issue).toContain('A shell of that few is refused the same way on a machine whose login shell is fish, csh or tcsh, which read the command as their own text')
    expect(issue).toContain('login shell of the sh family')
  })

  it('the user guide says it', () => {
    expect(guide).toContain('machine whose login shell is fish, csh or tcsh, which read the command as their own text, a shell of that few is refused the same way')
  })

  it('the Feature Guide says it', () => {
    expect(featureGuide).toContain('A shell of that few is refused the same way on a machine whose login shell is fish, csh or tcsh')
  })
})
