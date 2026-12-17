// One fictional project. Each chapter reads the same plan at a different decision point.
export const project = {
  name: 'Sample project',
  plan: 'Dashboard release',
  heading: 'Advanced Orchestration Preview',
  decision:
    'Jess approves each change after an independent review and passing checks. Only then can the Coordinator release dependent work.',
  note: 'I added an empty response to the test data. Please include it in the integration test.',
  footnote: 'Illustrative data · Final functionality subject to change.',
  phases: ['Contract', 'Implementation', 'Release checks'],
  stages: ['Build', 'Review', 'Verify', 'Approve', 'Merged'],
} as const
export type Stage = (typeof project.stages)[number] | 'Not started'
export const people = {
  maya: {
    name: 'Maya Chen',
    short: 'Maya',
    initials: 'MC',
    role: 'Lead',
    location: 'You',
    via: 'This computer',
  },
  leo: {
    name: 'Leo Park',
    short: 'Leo',
    initials: 'LP',
    role: 'Contributor',
    location: 'Remote',
    via: 'Tailscale',
  },
  jess: {
    name: 'Jess Patel',
    short: 'Jess',
    initials: 'JP',
    role: 'Approver',
    location: 'Remote',
    via: 'Cloudflare tunnel',
  },
} as const
export type Person = keyof typeof people
export const hosts = {
  local: {
    owner: 'maya',
    name: 'This computer',
    os: 'Windows 11',
    kind: 'windows',
    via: 'This computer',
    helper: 'Local helper',
    network: 'This network',
  },
  office: {
    owner: 'maya',
    name: 'Office Linux',
    os: 'Linux',
    kind: 'linux',
    via: 'SSH · same network',
    helper: 'Remote helper',
    network: 'This network',
  },
  mac: {
    owner: 'leo',
    name: 'Leo’s Mac',
    os: 'macOS',
    kind: 'macos',
    via: 'Tailscale',
    helper: 'Remote helper',
    network: 'Outside this network',
  },
  cloud: {
    owner: 'jess',
    name: 'Cloud node',
    os: 'Linux',
    kind: 'linux',
    via: 'Cloudflare tunnel',
    helper: 'Remote helper',
    network: 'Outside this network',
  },
} as const
export type Host = keyof typeof hosts
// Sample readings only: the harness is the app's id for it, and the band comes from the app's own weekly rule.
export const accounts = {
  mayaCodex: { person: 'maya', harness: 'codex', usage: 37, reset: 85 },
  mayaClaude: { person: 'maya', harness: 'claude', usage: 56, reset: 112 },
  leoCodex: { person: 'leo', harness: 'codex', usage: 42, reset: 94 },
  jessClaude: { person: 'jess', harness: 'claude', usage: 29, reset: 101 },
} as const
export type Account = keyof typeof accounts
export const taskIds = ['1.1', '2.1', '2.2', '3.1'] as const
export type TaskId = (typeof taskIds)[number]
type Task = {
  title: string
  component: string
  owner: Person
  approver: Person
  branch: string
  pr: number
  needs: TaskId[]
}
export const tasks: Record<TaskId, Task> = {
  '1.1': {
    title: 'Define the data format',
    component: 'Data format',
    owner: 'maya',
    approver: 'jess',
    branch: 'dashboard/format',
    pr: 218,
    needs: [],
  },
  '2.1': {
    title: 'Build the API',
    component: 'API',
    owner: 'leo',
    approver: 'jess',
    branch: 'dashboard/api',
    pr: 219,
    needs: ['1.1'],
  },
  '2.2': {
    title: 'Build the dashboard',
    component: 'Dashboard',
    owner: 'maya',
    approver: 'jess',
    branch: 'dashboard/web',
    pr: 220,
    needs: [],
  },
  '3.1': {
    title: 'Integration test',
    component: 'Integration test',
    owner: 'leo',
    approver: 'jess',
    branch: 'dashboard/integration',
    pr: 221,
    needs: ['2.1', '2.2'],
  },
}
// A role is a state line, not a sentence. The Reviewer runs on another harness than the Builder it checks.
export const roles = {
  Coordinator: 'Routes work · holds blocked work',
  Planner: 'Splits the release · Maya agrees',
  Builder: 'Builds a change · own branch',
  Reviewer: 'Review · other harness',
  Verifier: 'Requests checks · sends evidence to Jess',
}
export type Role = keyof typeof roles
export const sessionIds = ['coordinator', 'web', 'api', 'reviewer', 'verifier', 'planner'] as const
export type SessionId = (typeof sessionIds)[number]
export const crew = sessionIds.filter((s) => s !== 'planner')
type Session = {
  role: Role
  specialty?: string
  tasks: readonly TaskId[]
  account: Account
  effort: 'high' | 'medium'
  host: Host
  tool: string
}
export const sessions: Record<SessionId, Session> = {
  coordinator: {
    role: 'Coordinator',
    tasks: [],
    account: 'mayaClaude',
    effort: 'high',
    host: 'local',
    tool: 'Project board',
  },
  web: {
    role: 'Builder',
    specialty: 'Web',
    tasks: ['1.1', '2.2'],
    account: 'mayaCodex',
    effort: 'medium',
    host: 'local',
    tool: 'Browser preview',
  },
  api: {
    role: 'Builder',
    specialty: 'API',
    tasks: ['2.1'],
    account: 'leoCodex',
    effort: 'high',
    host: 'mac',
    tool: 'API test client',
  },
  reviewer: {
    role: 'Reviewer',
    tasks: ['1.1', '2.2'],
    account: 'jessClaude',
    effort: 'high',
    host: 'cloud',
    tool: 'Change viewer',
  },
  verifier: {
    role: 'Verifier',
    tasks: ['1.1', '2.2'],
    account: 'mayaClaude',
    effort: 'medium',
    host: 'office',
    tool: 'Hosted CI runner',
  },
  planner: {
    role: 'Planner',
    tasks: [],
    account: 'mayaCodex',
    effort: 'high',
    host: 'local',
    tool: 'Plan editor',
  },
}
export const models = { claude: 'Opus 5.5', codex: 'GPT-6.3-Astra' }
export const edges = {
  formatApi: { from: '1.1', to: '2.1', item: 'Approved data format' },
  apiSync: { from: '2.1', to: '3.1', item: 'API' },
  webSync: { from: '2.2', to: '3.1', item: 'Dashboard' },
} as const
export type EdgeId = keyof typeof edges
export type Selection =
  | TaskId
  | SessionId
  | Person
  | Host
  | EdgeId
  | 'project'
  | 'guide'
  | 'summary'
  | 'directory'
  | 'messages'
  | 'decision'
  | 'runner'
  | 'plan'
  | 'builders'

// An owner's card is its title and its task buttons; only the approver's carries a scope line.
export const duties: Record<Person, { title: string; scope?: string }> = {
  maya: { title: 'Lead the release' },
  leo: { title: 'Connect the API' },
  jess: { title: 'Approve each merge', scope: 'Independent review · passing checks' },
}
export const approvalRoute = [
  ['builders', 'Builder', 'code'],
  ['reviewer', 'Reviewer', 'eye'],
  ['verifier', 'Verifier', 'shield'],
  ['jess', 'Jess approves', 'gate'],
] as const
export const pinCaption = (by: Person, time: string) => 'Pinned by ' + people[by].short + ' · ' + time
export const states = {
  waiting: 'Waiting on Jess',
  required: 'Jess must approve',
  approved: 'Approved by Jess',
  prerequisite: 'API prerequisite · Data format',
  blocked: 'Waiting on 1.1',
  ready: 'Before the API starts',
  effort: 'Changed by Leo',
  consent: 'Accepted by ',
  checks: 'Checks run by',
  runner: sessions.verifier.tool,
  runnerRole: 'Runs checks · reports to Verifier',
  guide: 'Walkthrough guide',
  approval: 'Human approval',
  connected: 'Connected',
  usage: 'Weekly usage · reset',
  reset: 'Resets in ',
  accepted: 'Assignment',
  fix: 'Empty state corrected',
  recheck: '1 finding · Fixed · No findings',
} as const

// Active paths are a property of the chapter. The same relationships are drawn in both renderers.
export const chapters = [
  {
    label: 'Plan',
    title: 'Agree the dashboard release',
    focus: 'How the plan takes shape',
    lead: 'You’re Maya. The Planner split the release into four tasks. Jess approves each merge.',
    wires: ['head-maya', 'head-leo', 'head-jess'],
  },
  {
    label: 'Machines',
    title: 'Check where the team can work',
    focus: 'Connected helpers',
    lead: 'Four helpers connect three people. Weekly usage follows each account across machines.',
    wires: ['maya-maya-first', 'leo-leo-first', 'jess-jess-first'],
  },
  {
    label: 'Assignments',
    title: 'Assign five sessions',
    focus: 'Before work starts',
    lead: 'Leo and Jess accepted their roles. The Coordinator can now route work to their sessions.',
    wires: ['head-maya', 'head-leo', 'head-jess', 'maya-maya-first', 'leo-leo-first', 'jess-jess-first'],
  },
  {
    label: 'First gate',
    title: 'The API is waiting for Jess',
    focus: 'What blocks the API',
    lead: 'The format passed 12 checks. Your Web Builder can continue with sample data.',
    wires: ['maya-maya-first', 'initial-request'],
  },
  {
    label: 'Parallel work',
    title: 'Jess approved the data format',
    focus: 'Two active branches',
    lead: 'Leo’s Builder received the format. Both Builders can now work in parallel.',
    wires: ['head-leo', 'maya-maya-first', 'leo-leo-first'],
  },
  {
    label: 'Handoffs',
    title: 'Hand the dashboard to a Reviewer',
    focus: 'What the team shares',
    lead: 'Codex hands off to Claude. You pin Leo’s test case for the integration test.',
    wires: ['web-review'],
  },
  {
    label: 'Verification',
    title: 'Nine checks passed. Jess still decides.',
    focus: 'Evidence for Jess',
    lead: 'The Builder fixed one finding. The Verifier requested checks from the CI runner.',
    wires: ['request-checks', 'evidence-approval'],
  },
  {
    label: 'Status',
    title: 'The dashboard has merged',
    focus: 'One dependency left',
    lead: 'The Coordinator holds the integration test until Leo’s API also merges.',
    wires: ['approval-to-coordinator'],
  },
] as const
export type Chapter = (typeof chapters)[number]['label']
// The review loop is drawn, in the neutral line, in the chapters that name it. It is never one of a chapter's active wires.
export const detours: readonly Chapter[] = ['Verification']
type Message = {
  at: Chapter
  time: string
  from: SessionId | Person
  to: SessionId | Person | 'project'
  kind: 'Approval' | 'Handoff' | 'Note' | 'Decision'
  task: TaskId | null
  body: string
  state: string
  pinnedBy?: Person
  pinnedAt?: string
}
export const events: Message[] = [
  {
    at: 'Plan',
    time: '09:00',
    from: 'maya',
    to: 'project',
    kind: 'Decision',
    task: null,
    body: project.decision,
    state: 'Pinned',
  },
  {
    at: 'Machines',
    time: '09:03',
    from: 'leo',
    to: 'maya',
    kind: 'Note',
    task: '2.1',
    body: 'My Mac is ready for the API work.',
    state: 'Sent',
  },
  {
    at: 'Assignments',
    time: '09:06',
    from: 'maya',
    to: 'project',
    kind: 'Note',
    task: null,
    body: 'Session assignments agreed. The API needs the approved data format.',
    state: 'Sent',
  },
  {
    at: 'First gate',
    time: '09:07',
    from: 'coordinator',
    to: 'web',
    kind: 'Handoff',
    task: '1.1',
    body: 'Define the fields for the dashboard and API.',
    state: 'Acknowledged',
  },
  {
    at: 'First gate',
    time: '09:11',
    from: 'web',
    to: 'reviewer',
    kind: 'Handoff',
    task: '1.1',
    body: 'Check the proposed data format',
    state: 'Acknowledged',
  },
  {
    at: 'First gate',
    time: '09:12',
    from: 'coordinator',
    to: 'web',
    kind: 'Handoff',
    task: '2.2',
    body: 'Build the dashboard with sample data while the Reviewer checks the format.',
    state: 'Acknowledged',
  },
  {
    at: 'First gate',
    time: '09:13',
    from: 'reviewer',
    to: 'verifier',
    kind: 'Handoff',
    task: '1.1',
    body: 'Format reviewed · No findings',
    state: 'Acknowledged',
  },
  {
    at: 'First gate',
    time: '09:15',
    from: 'verifier',
    to: 'jess',
    kind: 'Approval',
    task: '1.1',
    body: 'Data format · 12 checks passed',
    state: 'Requested',
  },
  {
    at: 'Parallel work',
    time: '09:17',
    from: 'jess',
    to: 'coordinator',
    kind: 'Approval',
    task: '1.1',
    body: 'Data format approved and merged',
    state: 'Approved',
  },
  {
    at: 'Parallel work',
    time: '09:18',
    from: 'coordinator',
    to: 'api',
    kind: 'Handoff',
    task: '2.1',
    body: 'Approved data format for the API',
    state: 'Sent',
  },
  {
    at: 'Parallel work',
    time: '09:19',
    from: 'api',
    to: 'coordinator',
    kind: 'Handoff',
    task: '2.1',
    body: 'Received the format. Starting the API.',
    state: 'Acknowledged',
  },
  {
    at: 'Handoffs',
    time: '09:28',
    from: 'web',
    to: 'reviewer',
    kind: 'Handoff',
    task: '2.2',
    body: 'Check the dashboard and its empty state',
    state: 'Acknowledged',
  },
  {
    at: 'Handoffs',
    time: '09:29',
    from: 'leo',
    to: 'maya',
    kind: 'Note',
    task: '3.1',
    body: project.note,
    state: 'Pinned',
    pinnedBy: 'maya',
    pinnedAt: '09:30',
  },
  {
    at: 'Verification',
    time: '09:31',
    from: 'reviewer',
    to: 'web',
    kind: 'Handoff',
    task: '2.2',
    body: 'An empty response leaves the dashboard loading.',
    state: '1 finding',
  },
  {
    at: 'Verification',
    time: '09:34',
    from: 'web',
    to: 'reviewer',
    kind: 'Handoff',
    task: '2.2',
    body: 'The dashboard now shows an empty state. Please check again.',
    state: 'Fixed',
  },
  {
    at: 'Verification',
    time: '09:36',
    from: 'reviewer',
    to: 'verifier',
    kind: 'Handoff',
    task: '2.2',
    body: 'Empty state confirmed. Run the dashboard checks.',
    state: 'No findings',
  },
  {
    at: 'Verification',
    time: '09:39',
    from: 'verifier',
    to: 'jess',
    kind: 'Approval',
    task: '2.2',
    body: 'Dashboard · 9 checks passed',
    state: 'Requested',
  },
  {
    at: 'Status',
    time: '09:45',
    from: 'jess',
    to: 'coordinator',
    kind: 'Approval',
    task: '2.2',
    body: 'Dashboard approved and merged',
    state: 'Approved',
  },
]
// The approval rule is the one Decision. Its pin line is read from that event, never typed a second time.
const rule = events.find((m) => m.kind === 'Decision')!
export const rulePin = pinCaption(rule.from as Person, rule.time)
export const ids = <T extends object>(o: T) => Object.keys(o) as Array<keyof T>
export const runName = (id: SessionId) =>
  [sessions[id].role, sessions[id].specialty].filter(Boolean).join(' · ')
export const nameOf = (id: Person | SessionId | 'project') =>
  id === 'project' ? project.name : id in people ? people[id as Person].short : runName(id as SessionId)
export const accountOwner = (id: SessionId) => accounts[sessions[id].account].person
export type SessionStatus = 'Idle' | 'Ended' | 'Working' | 'Waiting' | 'Planned'
type Progress = {
  stage: Stage
  holder: Person | SessionId | null
  now: string
  checks: number
  approved: boolean
  waiting: TaskId[]
}

// Rebuild from an explicit chapter, including direct jumps and backtracking.
export function snapshot(step: number) {
  const chapter = chapters[step].label
  const reached = (name: Chapter) => step >= chapters.findIndex((c) => c.label === name)
  const assigned = reached('Assignments'),
    started = reached('First gate'),
    released = reached('Parallel work')
  const review = chapter === 'Handoffs',
    verified = reached('Verification'),
    approved = chapter === 'Status'
  const status: Record<SessionId, SessionStatus> = {
    planner: 'Ended',
    coordinator: started ? 'Working' : 'Planned',
    api: released ? 'Working' : started ? 'Waiting' : 'Planned',
    web: !started ? 'Planned' : reached('Handoffs') ? 'Idle' : 'Working',
    reviewer: review ? 'Working' : started ? 'Idle' : 'Planned',
    verifier: started ? 'Idle' : 'Planned',
  }
  const stages: Record<TaskId, Stage> = {
    '1.1': released ? 'Merged' : started ? 'Approve' : 'Not started',
    '2.1': released ? 'Build' : 'Not started',
    '2.2': approved ? 'Merged' : verified ? 'Approve' : review ? 'Review' : started ? 'Build' : 'Not started',
    '3.1': 'Not started',
  }
  function progress(id: TaskId, holder: Progress['holder'], now: string, checks = 0): Progress {
    return {
      stage: stages[id],
      holder,
      now,
      checks,
      approved: stages[id] === 'Merged',
      waiting: tasks[id].needs.filter((dep) => stages[dep] !== 'Merged'),
    }
  }
  function dashboard(): Progress {
    if (approved) return progress('2.2', null, states.approved, 9)
    if (verified) return progress('2.2', 'jess', '9 checks passed', 9)
    if (review) return progress('2.2', 'reviewer', 'Checking the empty state')
    if (started) return progress('2.2', 'web', 'Building the dashboard')
    return progress('2.2', null, 'Planned')
  }
  const current: Record<TaskId, Progress> = {
    '1.1': progress(
      '1.1',
      started && !released ? 'jess' : null,
      released ? states.approved : started ? '12 checks passed' : 'Planned',
      started ? 12 : 0,
    ),
    '2.1': progress('2.1', started ? 'api' : null, released ? 'Building the API' : states.blocked),
    '2.2': dashboard(),
    '3.1': progress('3.1', null, approved ? 'Waiting on 2.1' : 'Waiting on 2.1 and 2.2'),
  }
  // A session may move on after one task. Keep the reviewed change until the next one arrives.
  const work: Record<SessionId, TaskId | null> = {
    planner: null,
    coordinator: null,
    web: started ? '2.2' : '1.1',
    api: '2.1',
    reviewer: reached('Handoffs') ? '2.2' : '1.1',
    verifier: verified ? '2.2' : '1.1',
  }
  const live = crew.filter((id) => status[id] !== 'Planned')
  const planned = assigned && !started ? crew : []
  const history = events.filter((m) => reached(m.at)).reverse()
  const activity: Record<Exclude<SessionId, 'planner'>, string> = {
    coordinator: 'Routes work from the plan',
    api: 'Accepted by Leo',
    web: 'Data format, then dashboard',
    reviewer: 'Accepted by Jess',
    verifier: 'Report test results to Jess',
  }
  if (started)
    Object.assign(activity, {
      coordinator: 'Holding the API work',
      api: states.waiting,
      web: 'Building with sample data',
      reviewer: 'Reviewed the data format',
      verifier: 'Reported 12 passing checks',
    })
  if (released) {
    activity.coordinator = 'Sent the approved format'
    activity.api = 'Building the API'
  }
  if (review) {
    activity.coordinator = 'Tracking the review'
    activity.web = 'Sent dashboard for review'
    activity.reviewer = 'Checking the empty state'
  }
  if (verified) {
    activity.coordinator = 'Awaiting dashboard approval'
    activity.web = 'Dashboard verified'
    activity.reviewer = 'Rechecked · No findings'
    activity.verifier = 'Reported 9 passing checks'
  }
  if (approved) {
    activity.coordinator = 'Holding 3.1 · waiting on 2.1'
    activity.web = 'Dashboard merged'
  }
  const pinnedNote = history.find((m) => m.kind === 'Note' && m.state === 'Pinned')
  const evidence = verified ? current['2.2'] : current['1.1']
  return {
    step,
    chapter,
    assigned,
    started,
    released,
    status,
    work,
    live,
    planned,
    tasks: current,
    history,
    latest: history[0],
    pinned: !!pinnedNote,
    pinnedNote,
    activity,
    showRunner: chapter === 'Verification',
    approval: verified ? ('2.2' as const) : ('1.1' as const),
    merged: taskIds.filter((id) => stages[id] === 'Merged').length,
    approvals: taskIds.filter((id) => stages[id] === 'Approve'),
    delivery: released ? 'Acknowledged' : started ? 'Waiting on Jess' : 'Requires task 1.1',
    runner: evidence.checks ? evidence.checks + ' checks passed' : 'Idle',
  }
}
export type Frame = ReturnType<typeof snapshot>
export type PanelProps = {
  inspectorId: string
  frame: Frame
  selection: Selection
  select: (id: Selection) => void
}

// Display copy and formatters for the standalone walkthrough.
export const routeName = (m: Message) => nameOf(m.from) + ' to ' + nameOf(m.to)
export const mergeCount = (f: Frame) => f.merged + ' of ' + taskIds.length + ' merged'
export const stepCount = (index: number) => index + 1 + ' of ' + chapters.length
export const planCount = project.phases.length + ' phases · ' + taskIds.length + ' tasks'
export const capacity = ids(hosts).length + ' helpers · ' + ids(accounts).length + ' accounts'
export function overview(f: Frame) {
  let roster = 'Planning'
  if (f.assigned) roster = f.started ? f.live.length + ' sessions' : f.planned.length + ' planned sessions'
  return (
    ids(people).length +
    ' people · ' +
    ids(hosts).length +
    ' machines · ' +
    roster +
    ' · ' +
    taskIds.length +
    ' tasks'
  )
}
export const nextLabel = (step: number) =>
  chapters[step + 1] ? 'Next · ' + chapters[step + 1].label : 'Start again'
export const networkGroups = ['This network', 'Outside this network'] as const
export const titleFor = (task: TaskId) => 'Task ' + task
export const checkResult = (count: number) => count + ' checks passed'
export const resetLabel = (a: Account) => states.reset + accounts[a].reset + ' h'
export const ui = {
  step: 'Step',
  plan: 'Plan',
  projectLead: 'Project lead',
  approvedBy: 'Approved by',
  person: 'Person',
  planAgreed: 'Plan agreed',
  tasks: 'tasks',
  phase: 'Phase',
  firstTask: 'First task',
  lastTask: 'Last task',
  nowOnTask: 'Now on task',
  roleInThePlan: 'Role in the plan',
  builderAssignments: 'Builder assignments',
  apiPrerequisite: 'API prerequisite',
  nextDependency: 'Next dependency',
  workReleased: 'Work released',
  agreedPlan: 'Agreed plan',
  beforeTheRun: 'Before the run',
  sharedMemory: 'Shared memory',
  yourNetwork: 'Your network',
  otherNetworks: 'Other networks',
  accounts: 'Accounts',
  seeWeeklyUsageByHarness: 'See weekly usage by harness',
  plannedSessions: 'Planned sessions',
  waitingForApproval: 'Waiting for approval',
  reviewTheEvidenceAndDecide: 'Review the evidence and decide',
  twoDifferentOutcomes: 'Two different outcomes',
  dependency: 'Dependency',
  workInParallel: 'Work in parallel',
  handoff: 'Handoff',
  agentHandoff: 'Agent handoff',
  review: 'Review',
  waitingForADecision: 'Waiting for a decision',
  projectThread: 'Project thread',
  project: 'Project',
  people: 'People',
  sessions: 'Sessions',
  coordination: 'Coordination',
  approver: 'Approver',
  assign: 'Assign',
  approve: 'Approve',
  waitingOn: 'Waiting on',
  responsibility: 'Responsibility',
  owner: 'Owner',
  approved: 'Approved',
  assignedBy: 'Assigned by',
  plannedChange: 'Planned change',
  change: 'Change',
  branch: 'Branch',
  pullRequest: 'Pull request',
  evidence: 'Evidence',
  dependencies: 'Dependencies',
  requires: 'Requires',
  feeds: 'Feeds',
  otherSessions: 'Other sessions',
  role: 'Role',
  sharedPlan: 'Shared plan',
  approvalRule: 'Approval rule',
  session: 'Session',
  watch: 'Watch',
  takeOver: 'Take over',
  stop: 'Stop',
  status: 'Status',
  harness: 'Harness',
  model: 'Model',
  effort: 'Effort',
  account: 'Account',
  machine: 'Machine',
  assignedWork: 'Assigned work',
  tool: 'Tool',
  progress: 'Progress',
  merged: 'Merged',
  awaitingApproval: 'Awaiting approval',
  peopleMachines: 'People & machines',
  runner: 'Runner',
  message: 'Message',
  connection: 'Connection',
  weeklyUsageByAccount: 'Weekly usage by account',
  weeklyUsage: 'Weekly usage',
  tasksOwned: 'Tasks owned',
  approvalsWaiting: 'Approvals waiting',
  startSession: 'Start session',
  from: 'From',
  to: 'To',
  state: 'State',
  ready: 'Ready',
  prerequisite: 'Prerequisite',
  dependentTask: 'Dependent task',
  ciRunner: 'CI runner',
  requestedBy: 'Requested by',
  plannedSession: 'Planned session',
  latestCheck: 'Latest check',
  firstChange: 'First change',
  sharedDecision: 'Shared decision',
  humanApprovalRequired: 'Human approval required',
  appliesTo: 'Applies to',
  messages: 'Messages',
  pinnedDecision: 'Pinned decision',
  inspectTheAgreedWork: 'Inspect the agreed work',
  noSessionAssignedYet: 'No session assigned yet',
  noRequestsWaiting: 'No requests waiting',
  noSessionsAssignedYet: 'No sessions assigned yet',
  preview: 'Preview',
  inspector: 'Inspector',
  back: 'Back',
  closeDetails: 'Close details',
  local: 'Local',
  ownership: 'Ownership',
  waiting: 'Waiting',
  sharedProjectBoard: 'Shared project board',
  connectedMachines: 'Connected machines',
  you: 'You',
  whatWaitsForJess: 'What waits for Jess',
  jessDecides: 'Jess decides',
  independentReview: 'Independent review',
  passingChecks: 'Passing checks',
  eachChange: 'Each change',
  changeApprovalPath: 'Change approval path',
  execution: 'Execution',
  preparation: 'Preparation',
  guidedWalkthrough: 'Guided walkthrough',
  guide: 'Guide',
  previous: 'Previous',
  walkthroughChapters: 'Walkthrough chapters',
  inspectProject: 'Inspect project',
  nextTask: 'Leo’s next task',
} as const
