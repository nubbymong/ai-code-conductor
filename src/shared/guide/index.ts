// The Feature Guide's 32 walks (types.ts says what one holds), each from its own
// file in walks/, listed here once, in the order of GUIDE_NAMES: a later change
// to a feature touches its file alone.
import { GUIDE_SHORT_NAMES, GUIDE_TOPICS, type GuideName, type GuideTopicId, type Walk } from './types'
import firstConfig from './walks/first-config.json'
import savedConfigs from './walks/saved-configs.json'
import sessionMarks from './walks/session-marks.json'
import ask from './walks/ask.json'
import tips from './walks/tips.json'
import statusLine from './walks/status-line.json'
import commandButtons from './walks/command-buttons.json'
import restart from './walks/restart.json'
import snap from './walks/snap.json'
import webPage from './walks/web-page.json'
import excalidraw from './walks/excalidraw.json'
import canvas from './walks/canvas.json'
import codeReview from './walks/code-review.json'
import github from './walks/github.json'
import accounts from './walks/accounts.json'
import switchAccount from './walks/switch-account.json'
import assistants from './walks/assistants.json'
import credits from './walks/credits.json'
import tokenomics from './walks/tokenomics.json'
import machines from './walks/machines.json'
import remoteSessions from './walks/remote-sessions.json'
import transcripts from './walks/transcripts.json'
import memory from './walks/memory.json'
import insights from './walks/insights.json'
import comingBack from './walks/coming-back.json'
import dynamicWorkflows from './walks/dynamic-workflows.json'
import orchestration from './walks/orchestration.json'
import agentTools from './walks/agent-tools.json'
import sentinel from './walks/sentinel.json'
import settings from './walks/settings.json'
import services from './walks/services.json'
import keptAndSent from './walks/kept-and-sent.json'

export * from './types'

// A JSON file's literals are read as plain strings, so what a file may say is
// held by tests/unit/scripts/walk-files.test.ts, not by the compiler.
const walk = (w: unknown): Walk => w as Walk

export const GUIDE_WALKS: Readonly<Record<GuideName, Walk>> = {
  'first-config': walk(firstConfig),
  'saved-configs': walk(savedConfigs),
  'session-marks': walk(sessionMarks),
  ask: walk(ask),
  tips: walk(tips),
  'status-line': walk(statusLine),
  'command-buttons': walk(commandButtons),
  restart: walk(restart),
  snap: walk(snap),
  'web-page': walk(webPage),
  excalidraw: walk(excalidraw),
  canvas: walk(canvas),
  'code-review': walk(codeReview),
  github: walk(github),
  accounts: walk(accounts),
  'switch-account': walk(switchAccount),
  assistants: walk(assistants),
  credits: walk(credits),
  tokenomics: walk(tokenomics),
  machines: walk(machines),
  'remote-sessions': walk(remoteSessions),
  transcripts: walk(transcripts),
  memory: walk(memory),
  insights: walk(insights),
  'coming-back': walk(comingBack),
  'dynamic-workflows': walk(dynamicWorkflows),
  orchestration: walk(orchestration),
  'agent-tools': walk(agentTools),
  sentinel: walk(sentinel),
  settings: walk(settings),
  services: walk(services),
  'kept-and-sent': walk(keptAndSent),
}

/** The topic of the list that holds a feature. */
export const guideTopicOf = (name: GuideName): GuideTopicId => GUIDE_TOPICS.find((t) => (t.guides as readonly GuideName[]).includes(name))!.id

/** The name a row of the list shows. */
export const guideRowName = (name: GuideName): string => GUIDE_SHORT_NAMES[name] ?? GUIDE_WALKS[name].name
