// The parts of an open conversation's head (LOGS40): where it ran, the facts row, and the
// Tools and Files lists. Each draws what the page's one read of the conversation gave
// (hooks/useConversationFacts) and the cost where Tokenomics knows it; a part with nothing to
// say draws nothing, and a number that is not known is never drawn as 0 or a dash.
import type { ReactNode } from 'react'
import { CardHarnessPill } from '../sidebar/Badges'
import { getModelShort } from '../tokenomics/modelColors'
import { AccountDot, MachineHeadMark, useMachineName } from './ConversationList'
import LogState from './LogState'
import { WaitColumn } from '../ui/Waiting'
import { costOf, hoursOf, inProject, numOf, pathTail, projectWords, whenOf } from './list-words'
import type { DetailState } from '../../hooks/useConversationFacts'
import type { ConversationCost } from '../../hooks/useConversationFacts'
import type { ConversationDetailFacts } from '../../../shared/logs-conversations'

const FOLDER = (
  <svg className="lg-ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M1.8 4.2c0-.6.4-1 1-1h3l1.4 1.5h6c.6 0 1 .4 1 1v6.1c0 .6-.4 1-1 1H2.8c-.6 0-1-.4-1-1z" />
  </svg>
)

/** Where it ran: the project, the machine, the harness (with the model where Tokenomics knows it), the account or accounts, and when. */
export function ConversationMeta({ facts, cost, accountName, now }: {
  facts: ConversationDetailFacts
  cost: ConversationCost
  accountName: (email: string) => string | null
  now: number
}) {
  const project = projectWords(facts.projectCwd, facts.projectIsHome)
  const nameOf = useMachineName()
  const machine = facts.machineId ?? ''
  const accounts = facts.accounts
  return (
    <div className="lg-meta" data-testid="logs-meta" data-ux-id="logs-conversation-meta">
      {project && <span className="lg-where" title={facts.projectCwd ?? undefined}>{FOLDER}{project}</span>}
      <span className="lg-mach"><MachineHeadMark id={machine} />{machine ? nameOf(machine) : 'This computer'}</span>
      <CardHarnessPill harness={facts.provider} model={cost.model ? getModelShort(cost.model) : undefined} />
      {accounts.length > 0 && (
        <span className="lg-accts">
          {accounts.map((email) => <AccountDot key={email} email={email} />)}
          {accounts.length > 1 ? `${accounts.length} accounts` : accountName(accounts[0]) ?? accounts[0]}
        </span>
      )}
      <span className="lg-when">{whenOf(facts.firstTs, facts.lastTs, facts.live, now)}</span>
    </div>
  )
}

const fact = (n: string, word?: string) => (
  <span className="lg-fact" key={word ?? n}><b className="lg-fn">{n}</b>{word}</span>
)

/** The facts row: prompts, replies, hours, the runs when there are several, the cost when Tokenomics answers. */
export function ConversationFacts({ facts, cost }: { facts: ConversationDetailFacts; cost: ConversationCost }) {
  const hours = hoursOf(facts.activeMs)
  return (
    <div className="lg-facts" data-testid="logs-facts">
      {fact(numOf(facts.nPrompt), facts.nPrompt === 1 ? 'prompt' : 'prompts')}
      {fact(numOf(facts.nReply), facts.nReply === 1 ? 'reply' : 'replies')}
      {fact(hours.n, hours.word)}
      {facts.runs > 1 && fact(numOf(facts.runs), 'runs')}
      {cost.usd !== null && fact(costOf(cost.usd))}
    </div>
  )
}

/** One list of the head: a name, how often, and a bar against the most. */
function Counted({ rows, rest }: { rows: ReadonlyArray<{ name: string; count: number; title?: string }>; rest?: { name: string } }) {
  const max = rows.reduce((m, r) => Math.max(m, r.count), 1)
  return (
    <div className="lg-col">
      {rows.map((r) => (
        <div className="lg-li" key={r.name} data-testid="logs-li">
          <span className="lg-nm" title={r.title ?? r.name}>{r.name}</span>
          <span className="ct">{numOf(r.count)}</span>
          <span className="bar"><i className="lg-fill" style={{ width: `${Math.max(1.5, (100 * r.count) / max)}%` }} /></span>
        </div>
      ))}
      {rest && (
        <div className="lg-li lg-rest">
          <span className="lg-nm">{rest.name}</span>
          <span className="ct" />
          <span />
        </div>
      )}
    </div>
  )
}

/** What a list says while it is on its way, when it could not be read, and when it holds nothing. */
function Listed({ state, testId, empty, children }: {
  state: DetailState
  testId: string
  empty: (rows: DetailState & { kind: 'ready' }) => boolean
  children: (rows: DetailState & { kind: 'ready' }) => ReactNode
}) {
  return (
    <div className="lg-pane" data-testid={testId}>
      {state.kind === 'loading' && <WaitColumn word="Loading" testId="logs-part-wait" />}
      {state.kind === 'failed' && <LogState words="Could not load" action="Retry" onAction={state.retry} />}
      {state.kind === 'ready' && (empty(state) ? <LogState words="None" /> : children(state))}
    </div>
  )
}

/** Tools: each tool the conversation ran, how often, the most first. */
export function ToolsList({ state }: { state: DetailState }) {
  return (
    <Listed state={state} testId="logs-tools" empty={(s) => s.detail.tools.length === 0}>
      {(s) => <Counted rows={s.detail.tools.map((t) => ({ name: t.name, count: t.count }))} />}
    </Listed>
  )
}

/** The most characters of a file's path the list draws; a longer one loses its start (the whole path is its title). */
const FILE_NAME_MAX = 56

/** Files: each file an edit touched, how often, the most first; the project folder taken off the front of those under it. */
export function FilesList({ state }: { state: DetailState }) {
  return (
    <Listed state={state} testId="logs-files" empty={(s) => s.detail.files.length === 0}>
      {(s) => {
        const { files, facts } = s.detail
        const more = facts.nFile - files.length
        return (
          <Counted
            rows={files.map((f) => ({ name: pathTail(inProject(f.path, facts.projectCwd), FILE_NAME_MAX), count: f.count, title: f.path }))}
            rest={more > 0 ? { name: `${numOf(more)} more` } : undefined}
          />
        )
      }}
    </Listed>
  )
}
