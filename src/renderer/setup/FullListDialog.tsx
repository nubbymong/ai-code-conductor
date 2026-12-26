// "What's New", the full list (2.1.3-beta.45): page 1's "Everything that changed" and Settings open this one window.
// A person from a stable release reads the release line's own summary; anyone else the changelog's entries.
import React from 'react'
import { changelog, type ChangelogEntry } from '../changelog'
import { finalRelease } from '../../shared/version-order'
import { WhatsNewEntries } from '../components/WhatsNewEntries'
import { DialogBody, DialogButton, DialogFooter, DialogHeader, DialogOverlay, DialogPanel, useDialogEscape } from '../components/ui/Dialog'
import { entriesSince, lastFinalBefore, type Road } from './update-due'
import { RELEASE_SUMMARIES, type ReleaseSummary } from './release-summary'

export interface FullList {
  /** Set for a person from a stable release whose line has a summary. */
  summary?: { version: string; groups: ReleaseSummary['groups'] }
  entries: ChangelogEntry[]
}

/** After an update no wall of warnings: only the release being installed keeps its own. The earlier betas' stay in
 *  CHANGELOG.md and in the full changelog Settings opens. */
function ownWarningsOnly(entry: ChangelogEntry, current: string): ChangelogEntry {
  if (entry.version === current || !entry.warnings) return entry
  const { warnings: _earlier, ...rest } = entry
  return rest
}

export function fullListFor(input: { road: Road; seen?: string; current: string; all?: boolean }, entries: readonly ChangelogEntry[] = changelog): FullList {
  const { road, seen, current, all } = input
  if (all) return { entries: [...entries] }
  const line = finalRelease(current)
  if (road === 'stable' && line !== null) {
    const stable = lastFinalBefore(line, entries)
    const summary = RELEASE_SUMMARIES.find((s) => s.after === stable)
    if (summary) return { summary: { version: line, groups: summary.groups }, entries: [] }
  }
  const since = entriesSince(entries, seen, current)
  return { entries: (since.length > 0 ? since : entries.slice(0, 1)).map((e) => ownWarningsOnly(e, current)) }
}

export function FullListDialog({ list, onClose }: { list: FullList; onClose: () => void }) {
  useDialogEscape(onClose)
  return (
    <DialogOverlay z="z-[110]" testId="full-list">
      <DialogPanel labelledBy="full-list-title" width="w-full" style={{ maxWidth: '36rem', maxHeight: '80vh' }}>
        <DialogHeader titleId="full-list-title" title="What's New" onClose={onClose} />
        <DialogBody className="flex-1">
          {list.summary ? (
            <>
              <div className="text-lg font-bold mb-2" style={{ color: 'var(--text-primary)' }}>{list.summary.version}</div>
              {list.summary.groups.map((g) => (
                <section key={g.title} className="mb-4">
                  <h3 className="text-sm font-semibold mb-1" style={{ color: 'var(--text-primary)' }}>{g.title}</h3>
                  <ul className="list-disc pl-5 space-y-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
                    {g.lines.map((l) => <li key={l}>{l}</li>)}
                  </ul>
                </section>
              ))}
            </>
          ) : <WhatsNewEntries entries={list.entries} />}
        </DialogBody>
        <DialogFooter>
          <DialogButton variant="primary" onClick={onClose} testId="full-list-close">Close</DialogButton>
        </DialogFooter>
      </DialogPanel>
    </DialogOverlay>
  )
}
