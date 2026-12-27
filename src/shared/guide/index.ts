// The Feature Guide's 32 walks (types.ts says what one holds), each from its own
// file in walks/, listed here once and for good: a later change to a feature
// touches its file alone.
import type { GuideName, Walk } from './types'
import sessionMarks from './walks/session-marks.json'
import savedConfigs from './walks/saved-configs.json'
import firstConfig from './walks/first-config.json'
import ask from './walks/ask.json'
import assistants from './walks/assistants.json'
import keptAndSent from './walks/kept-and-sent.json'
import tips from './walks/tips.json'
import canvas from './walks/canvas.json'
import restart from './walks/restart.json'
import commandButtons from './walks/command-buttons.json'
import codeReview from './walks/code-review.json'
import statusLine from './walks/status-line.json'
import webPage from './walks/web-page.json'
import snap from './walks/snap.json'
import excalidraw from './walks/excalidraw.json'
import dynamicWorkflows from './walks/dynamic-workflows.json'
import github from './walks/github.json'
import switchAccount from './walks/switch-account.json'
import comingBack from './walks/coming-back.json'
import transcripts from './walks/transcripts.json'
import tokenomics from './walks/tokenomics.json'
import credits from './walks/credits.json'
import insights from './walks/insights.json'
import memory from './walks/memory.json'
import sentinel from './walks/sentinel.json'
import machines from './walks/machines.json'
import remoteSessions from './walks/remote-sessions.json'
import accounts from './walks/accounts.json'
import services from './walks/services.json'
import agentTools from './walks/agent-tools.json'
import settings from './walks/settings.json'
import orchestration from './walks/orchestration.json'

export * from './types'

// A JSON file's literals are read as plain strings, so what a file may say is
// held by tests/unit/scripts/walk-files.test.ts, not by the compiler.
const walk = (w: unknown): Walk => w as Walk

export const GUIDE_WALKS: Readonly<Record<GuideName, Walk>> = {
  'session-marks': walk(sessionMarks),
  'saved-configs': walk(savedConfigs),
  'first-config': walk(firstConfig),
  ask: walk(ask),
  assistants: walk(assistants),
  'kept-and-sent': walk(keptAndSent),
  tips: walk(tips),
  canvas: walk(canvas),
  restart: walk(restart),
  'command-buttons': walk(commandButtons),
  'code-review': walk(codeReview),
  'status-line': walk(statusLine),
  'web-page': walk(webPage),
  snap: walk(snap),
  excalidraw: walk(excalidraw),
  'dynamic-workflows': walk(dynamicWorkflows),
  github: walk(github),
  'switch-account': walk(switchAccount),
  'coming-back': walk(comingBack),
  transcripts: walk(transcripts),
  tokenomics: walk(tokenomics),
  credits: walk(credits),
  insights: walk(insights),
  memory: walk(memory),
  sentinel: walk(sentinel),
  machines: walk(machines),
  'remote-sessions': walk(remoteSessions),
  accounts: walk(accounts),
  services: walk(services),
  'agent-tools': walk(agentTools),
  settings: walk(settings),
  orchestration: walk(orchestration),
}
