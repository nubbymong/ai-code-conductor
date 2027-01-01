// The full list a person from a stable release reads (2.1.3-beta.45, the approved drawing): one release, in five
// groups, with no beta number on their way. It is the release line that follows `after`, whatever number it goes out
// under. A line with no summary shows the changelog's own entries.
export interface ReleaseSummary {
  /** The stable release this line follows. */
  after: string
  groups: ReadonlyArray<{ title: string; lines: readonly string[] }>
}

export const RELEASE_SUMMARIES: readonly ReleaseSummary[] = [
  {
    after: '2.1.2',
    groups: [
      {
        title: 'Changed for you',
        lines: [
          'An After connecting command now runs by itself.',
          'Each machine is set up once, before its sessions start.',
          'Your usage is on the Accounts page, your conversations in Transcripts.',
          'Cloud agents no longer start.',
          'Sessions left under tmux open again, marked Under tmux.',
        ],
      },
      {
        title: 'Sessions',
        lines: [
          'After an update your sessions open again by themselves.',
          'Closing the app lists the sessions that are still working.',
          'Restart a session with one button, at the end of its status line.',
          'Transcripts: read, search and resume your conversations.',
          'Switch account lists your accounts, those not in use first.',
        ],
      },
      {
        title: 'Other machines',
        lines: [
          'The Machines page shows each machine by its own name.',
          'Linux machines, Macs and Windows machines can be added.',
          'A helper on each machine runs your sessions there.',
          'Sessions can run in a Linux container there.',
          'Pictures paste into a session on another machine.',
        ],
      },
      {
        title: 'Codex',
        lines: [
          'Codex can run on another machine.',
          'A picture goes into Codex as its own paste.',
          'The model picker lists the models your Codex offers.',
          'Prompt buttons send their prompt to Codex sessions too.',
          "On Windows the app chooses Codex's sandbox for you.",
        ],
      },
      {
        title: 'Fixes',
        lines: [
          'On Windows, the window rarely stops taking clicks after a start.',
          'After a crash, a tab resumes its newest conversation.',
          'One conversation is no longer resumed in two tabs.',
          'Your accounts are no longer lost when their file cannot be read.',
          'Making the window smaller frees memory again.',
        ],
      },
    ],
  },
]
