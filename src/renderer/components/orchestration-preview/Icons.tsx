import { HarnessPill, harnessName } from '../sidebar/Badges'
import { UsagePie } from '../accounts/UsagePie'
import { MachineGlyph } from '../MachineMark'
import { ResetHours } from '../switch-account/SwitchRows'
import { ragFor } from '../usage-dots'
import {
  resetLabel,
  ui,
  people,
  accounts,
  hosts,
  sessions,
  project,
  type Account,
  type Host,
  type SessionId,
  type Person,
  type Stage,
} from './scenario'

const paths = {
  chat: 'M20 15a3 3 0 0 1-3 3H9l-6 4V6a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3zM8 9h8m-8 4h5',
  plan: 'M4 4h4v4H4zM4 15h4v4H4zM12 6h9M12 17h9',
  arrow: 'M12 20v-8M4 12l8-9 8 9h-5v8H9v-8z',
  person: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-1a7 6 0 0 1 7-6h2a7 6 0 0 1 7 6v1',
  shield: 'M12 2L3 6v5q0 6 9 11 9-5 9-11V6zM8 12l3 3 5-6',
  eye: 'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  pull: 'M6 8v8m12 0V9q0-3-3-3h-3m2-3-3 3 3 3M8 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM8 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0Zm12 0a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  overview: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  people:
    'M14 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M16 3a4 4 0 0 1 0 8M17 14a5 5 0 0 1 5 5v2',
  transfer: 'M3 7h17l-4-4M21 17H4l4 4M20 7l-4 4M4 17l4-4',
  play: 'M6 4l13 8-13 8z',
  pause: 'M8 5v14M16 5v14',
  again: 'M3 10a9 9 0 1 1 1 7M3 4v6h6',
  moon: 'M20 15A9 9 0 0 1 9 4 9 9 0 1 0 20 15Z',
  sun: 'M16 12a4 4 0 1 0-8 0 4 4 0 1 0 8 0M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M19 19l-1.5-1.5M5 19l1.5-1.5M19 5l-1.5 1.5',
  chevron: 'M9 6l6 6-6 6',
  back: 'M15 6l-6 6 6 6',
  close: 'M6 6l12 12M18 6L6 18',
  branch:
    'M6 3v13m0 0a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5Zm0 0c0-6 12-1 12-8m0 0a2.5 2.5 0 1 0 0-5 2.5 2.5 0 1 0 0 5Z',
  pin: 'M14 3l7 7-2 1-2-1-4 5-1 4-7-7 4-1 5-4-1-2zM9 15l-6 6',
  grid: 'M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1M15 3v18',
  map: 'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16M15 5v16',
  server: 'M3 3h18v7H3zM3 14h18v7H3zM6 6.5h1M6 17.5h1',
  desktop: 'M3 4h18v13H3zM12 17v4M8 21h8',
  laptop: 'M4 5h16v12H4zM4 17l-2 3h20l-2-3',
  gate: 'M12 2l10 10-10 10L2 12zM8.5 12l2.5 2.5 5-5',
  box: 'M12 2L3 7v10l9 5 9-5V7zM3 7l9 5 9-5M12 12v10',
  activity: 'M2 12h5l3-9 4 18 3-9h5',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  fit: 'M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5',
  check: 'M4 12l5 5 11-11',
  waiting: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  send: 'M3 10l18-7-7 18-3-8zM11 13L21 3',
  tools: 'M20 4l-5 5-2-2 4-5a6 6 0 0 0-7 8L3 17a2.8 2.8 0 1 0 4 4l7-8a6 6 0 0 0 6-9',
  right: 'M4 12h16m-6-6 6 6-6 6',
  file: 'M5 3h10l4 4v14H5zM14 3v5h5M9 12h6m-6 4h4',
  layers: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  code: 'M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  window: 'M3 4h18v16H3zM3 9h18M10 9v11',
  flask: 'M9 3h6M10 3v7l-6 9q-1 2 2 2h12q3 0 2-2l-6-9V3M7 15h10',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 16v-5M12 7.5v.1',
}
export type IconName = keyof typeof paths
export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === 'pause' ? 3 : 1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  )
}
export function Avatar({ id }: { id: Person }) {
  const p = people[id]
  return (
    <span className="nc-avatar" aria-hidden="true">
      {p.initials}
    </span>
  )
}
// A harness is the app's pill beside the app's name for it. The data holds the harness id.
export function Harness({ id }: { id: SessionId }) {
  const harness = accounts[sessions[id].account].harness
  return (
    <span className="nc-harness">
      <HarnessPill harness={harness} mark decorative />
      {harnessName(harness)}
    </span>
  )
}
// A weekly reading: the app's pie in the band the app's one rule gives its share, the share, and the hours as the Switch account list draws them.
// It is one picture with one spoken name (harness, share, when it resets), not a hover title on its hours.
export function Usage({ id }: { id: Account }) {
  const a = accounts[id]
  const band = ragFor(a.usage)
  const said = harnessName(a.harness) + ' · ' + ui.weeklyUsage + ' ' + a.usage + '% · ' + resetLabel(id)
  return (
    <span className="nc-usage" data-band={band} role="img" aria-label={said}>
      <UsagePie used={a.usage} band={band} size={16} testId="preview-usage-pie" />
      <span>{harnessName(a.harness)}</span>
      <b>{a.usage}%</b>
      <ResetHours row={{ hours: a.reset, hoursTitle: resetLabel(id) }} />
    </span>
  )
}
// A machine: the app's flat glyph for its system, a picture beside the name that says it.
export function Mark({ host, size }: { host: Host; size: number }) {
  return (
    <span className="nc-mark" aria-hidden="true">
      <MachineGlyph kind={hosts[host].kind} size={size} />
    </span>
  )
}
export function StageBar({ stage }: { stage: Stage }) {
  const current = project.stages.findIndex((s) => s === stage)
  return (
    <span className="nc-stages" data-stage={stage}>
      <span aria-hidden="true">
        {project.stages.map((s, i) => (
          <i key={s} className={i < current ? 'complete' : i === current ? 'current' : ''} />
        ))}
      </span>
      <b>{stage}</b>
    </span>
  )
}
export function KeyMark() {
  return (
    <span className="nc-key" aria-hidden="true">
      <svg
        viewBox="0 0 32 32"
        width="29"
        height="29"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <path d="M5 17 16 5l11 12h-6v8H11v-8z" />
        <path d="M12 28h8" opacity=".55" />
      </svg>
    </span>
  )
}
