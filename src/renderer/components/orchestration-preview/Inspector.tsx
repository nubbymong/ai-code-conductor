import { useRef, type ReactNode } from 'react'
import { useOnChangeLayout } from '../../stores/paneOcclusionStore'
import {
  ui,
  planCount,
  checkResult,
  routeName,
  stepCount,
  mergeCount,
  networkGroups,
  titleFor,
  accounts,
  chapters,
  edges,
  hosts,
  ids,
  models,
  people,
  project,
  roles,
  states,
  pinCaption,
  rulePin,
  sessions,
  taskIds,
  tasks,
  runName,
  nameOf,
  type Person,
  type Host,
  type Selection,
  type TaskId,
  type SessionId,
  type EdgeId,
  type PanelProps,
} from './scenario'
import { harnessName } from '../sidebar/Badges'
import { FlowIcon } from '../../page-tab-meta'
import { Avatar, Usage, Icon, Harness, Mark, StageBar } from './Icons'

type Props = PanelProps & { close: () => void; back: () => void; nested: boolean }
export function Inspector({ selection: id, select, inspectorId, frame: f, nested, close, back }: Props) {
  const title = useRef<HTMLHeadingElement>(null)
  const body = useRef<HTMLDivElement>(null)
  // Once per selection and chapter, not again each time the page is shown.
  useOnChangeLayout(() => {
    if (body.current) body.current.scrollTop = 0
    if (id !== 'project') title.current?.focus({ preventScroll: true })
  }, [id, f.step])
  const group = (heading: string, child: ReactNode) => (
    <section>
      <h3>{heading}</h3>
      {child}
    </section>
  )
  const pair = (name: string, value: ReactNode) => (
    <div className="nc-pair">
      <span>{name}</span>
      <b>{value}</b>
    </div>
  )
  const jump = (dest: Selection, child: ReactNode, key: string = dest) => (
    <button key={key} className="nc-jump" data-origin={dest} onClick={() => select(dest)}>
      {child}
      <Icon name="chevron" size={13} />
    </button>
  )
  const task = (key: TaskId, inPlan = false) =>
    jump(
      key,
      <>
        <code>{key}</code>{' '}
        <span>
          {inPlan ? tasks[key].title : tasks[key].component}
          <small>{f.tasks[key].stage}</small>
        </span>
      </>,
    )
  const person = (key: Person, note?: string) =>
    jump(
      key,
      <>
        <Avatar id={key} />
        <span>
          {people[key].name}
          <small>{note ?? people[key].role + ' · ' + people[key].location}</small>
        </span>
      </>,
    )
  const machine = (key: Host) =>
    jump(
      key,
      <>
        <Mark host={key} size={19} />
        <span>
          {hosts[key].name}
          <small>
            {key === 'local' ? hosts[key].os : hosts[key].via} · {states.connected}
          </small>
        </span>
      </>,
    )
  const assigned = [...f.planned, ...f.live]
  const run = (key: SessionId, forTask?: TaskId) => {
    const s = sessions[key]
    const current = f.work[key],
      host = hosts[s.host].name
    // A session linked to this task may already have moved to a different one.
    const prefix = !f.started
      ? ui.firstTask + ' '
      : f.status[key] === 'Idle'
        ? ui.lastTask + ' '
        : ui.nowOnTask + ' '
    const detail =
      forTask && current && current !== forTask
        ? prefix + current + ' · ' + host
        : current && !forTask
          ? current + ' · ' + host
          : host
    const roleOnly = !f.assigned && key !== 'planner'
    return jump(
      key,
      <>
        <i className="nc-run-mark">
          {s.role === 'Coordinator' ? (
            <FlowIcon size={17} strokeWidth={1.65} />
          ) : (
            <Icon
              name={s.role === 'Reviewer' ? 'eye' : s.role === 'Verifier' ? 'shield' : s.role === 'Planner' ? 'plan' : 'code'}
              size={17}
            />
          )}
        </i>
        <span>
          {roleOnly ? s.role : runName(key)}
          <small>{roleOnly ? ui.roleInThePlan : detail}</small>
        </span>
        {!roleOnly && <em data-status={f.status[key]}>{f.status[key]}</em>}
      </>,
    )
  }
  const routing = () => {
    const released = f.history.filter((m) => m.from === 'coordinator' && m.kind === 'Handoff')
    return (
      <>
        {group(
          ui.builderAssignments,
          <>
            {run('web')}
            {run('api')}
          </>,
        )}
        {group(
          ui.apiPrerequisite,
          jump(
            'formatApi',
            <>
              <Icon name="branch" />
              <span>
                {edges.formatApi.item}
                <small>{f.delivery}</small>
              </span>
            </>,
          ),
        )}
        {f.released && group(ui.nextDependency, task('3.1'))}
        {released.length > 0 &&
          group(
            ui.workReleased,
            released.map((m) =>
              jump(
                m.task!,
                <>
                  <code>{m.time}</code>
                  <span>
                    {nameOf(m.to)}
                    <small>
                      {m.task} · {tasks[m.task!].component}
                    </small>
                  </span>
                </>,
                m.time,
              ),
            ),
          )}
      </>
    )
  }
  const runner = (summary = true) =>
    jump(
      'runner',
      <>
        <Icon name="activity" />
        <span>
          {states.runner}
          {summary && <small>{f.runner}</small>}
        </span>
      </>,
    )
  const pinned = (
    <button className="nc-decision" data-origin="decision" onClick={() => select('decision')}>
      <strong>
        <Icon name="pin" size={15} />
        {ui.pinnedDecision}
        <Icon name="chevron" size={13} />
      </strong>
      {project.decision}
    </button>
  )
  const note = f.pinnedNote
  const pinLabel = note?.pinnedBy && note.pinnedAt ? pinCaption(note.pinnedBy, note.pinnedAt) : ''
  const memory = (
    <>
      {pinned}
      {note &&
        jump(
          '3.1',
          <>
            <Icon name="pin" />
            <span>
              {note.body}
              <small>
                {note.task} · {pinLabel}
              </small>
            </span>
          </>,
        )}
    </>
  )
  const planList = () =>
    project.phases.map((p, i) => (
      <div key={p}>
        {group(
          ui.phase + ' ' + (i + 1) + ' · ' + p,
          taskIds.filter((key) => key.startsWith(i + 1 + '.')).map((k) => task(k, true)),
        )}
      </div>
    ))
  const chapter = chapters[f.step]
  let heading: string = states.guide,
    content: ReactNode,
    actions: string[] = []
  if (id === 'project' || id === 'guide') {
    const now = f.step
    const sections: Record<typeof chapter.label, ReactNode> = {
      Plan: (
        <>
          {group(
            ui.agreedPlan,
            jump(
              'plan',
              <>
                <Icon name="plan" />
                <span>
                  {project.plan}
                  <small>{planCount}</small>
                </span>
              </>,
            ),
          )}
          {group(
            ui.beforeTheRun,
            <>
              {run('planner')}
              {run('coordinator')}
            </>,
          )}
          {group(ui.sharedMemory, memory)}
        </>
      ),
      Machines: (
        <>
          {group(
            ui.yourNetwork,
            <>
              {machine('local')}
              {machine('office')}
            </>,
          )}
          {group(
            ui.otherNetworks,
            <>
              {machine('mac')}
              {machine('cloud')}
            </>,
          )}
          {group(ui.accounts, person('maya', ui.seeWeeklyUsageByHarness))}
        </>
      ),
      Assignments: (
        <>
          {group(
            ui.plannedSessions,
            f.planned.map((key) => run(key)),
          )}
          {group(
            ui.plan,
            jump(
              'plan',
              <>
                <Icon name="plan" />
                <span>{ui.inspectTheAgreedWork}</span>
              </>,
            ),
          )}
        </>
      ),
      'First gate': (
        <>
          {group(
            ui.waitingForApproval,
            <>
              {task('1.1')}
              {person('jess', ui.reviewTheEvidenceAndDecide)}
            </>,
          )}
          {group(
            ui.twoDifferentOutcomes,
            <>
              {run('web')}
              {run('api')}
            </>,
          )}
          {group(
            ui.dependency,
            jump(
              'formatApi',
              <>
                <Icon name="branch" />
                <span>
                  {edges.formatApi.item}
                  <small>{f.delivery}</small>
                </span>
              </>,
            ),
          )}
        </>
      ),
      'Parallel work': (
        <>
          {group(states.approved, task('1.1'))}
          {group(
            ui.workInParallel,
            <>
              {task('2.1')}
              {task('2.2')}
            </>,
          )}
          {group(
            ui.handoff,
            jump(
              'formatApi',
              <>
                <Icon name="transfer" />
                <span>
                  {edges.formatApi.item}
                  <small>{f.delivery}</small>
                </span>
              </>,
            ),
          )}
        </>
      ),
      Handoffs: (
        <>
          {group(
            ui.agentHandoff,
            <>
              {run('web')}
              {run('reviewer')}
            </>,
          )}
          {group(
            routeName(f.latest),
            jump(
              'messages',
              <>
                <Avatar id="leo" />
                <span>
                  {tasks['3.1'].component}
                  <small>
                    {ui.message} · {note?.time}
                  </small>
                </span>
              </>,
            ),
          )}
          {group(ui.sharedMemory, memory)}
        </>
      ),
      Verification: (
        <>
          {group(
            tasks['2.2'].component + ' · #' + tasks['2.2'].pr,
            <>
              {run('reviewer')}
              {run('verifier')}
              {runner()}
            </>,
          )}
          {group(
            ui.review,
            jump(
              'messages',
              <>
                <Icon name="chat" />
                <span>
                  {states.fix}
                  <small>{states.recheck}</small>
                </span>
              </>,
            ),
          )}
          {group(
            states.approval,
            <>
              {person('jess', ui.waitingForADecision)}
              {task('2.2')}
            </>,
          )}
        </>
      ),
      Status: (
        <>
          {group(
            ui.plan + ' · ' + mergeCount(f),
            taskIds.map((k) => task(k)),
          )}
          {group(
            ui.projectThread,
            jump(
              'messages',
              <>
                <Icon name="chat" />
                <span>
                  {f.latest.body}
                  <small>{routeName(f.latest)}</small>
                </span>
              </>,
            ),
          )}
        </>
      ),
    }
    content = (
      <>
        <small className="nc-overline">
          {ui.step} {stepCount(now)}
        </small>
        <h4>{chapter.focus}</h4>
        {sections[chapter.label]}
      </>
    )
  } else if (id === 'summary') {
    heading = ui.project
    content = (
      <>
        <h4>
          <Icon name="layers" size={24} />
          {project.name}
        </h4>
        <p>
          {ui.projectLead} · {people.maya.name}
        </p>
        {group(
          ui.plan,
          jump(
            'plan',
            <span>
              {project.plan}
              <small>{mergeCount(f)}</small>
            </span>,
          ),
        )}
        {group(ui.sharedMemory, memory)}
        {group(
          ui.people,
          ids(people).map((key) => person(key)),
        )}
        {f.assigned &&
          group(
            f.started ? ui.sessions : ui.plannedSessions,
            assigned.map((key) => run(key)),
          )}
      </>
    )
  } else if (id === 'plan') {
    heading = ui.plan
    content = (
      <>
        <h4>{project.plan}</h4>
        <p>
          {ui.approvedBy} {people.maya.short} · {project.name}
        </p>
        {planList()}
        {group(
          ui.coordination,
          <>
            {run('coordinator')}
            {run('planner')}
          </>,
        )}
        {group(ui.sharedMemory, memory)}
      </>
    )
  } else if (id in tasks) {
    const k = id as TaskId,
      t = tasks[k],
      progress = f.tasks[k],
      who = progress.holder
    const open = progress.stage === 'Approve'
    const linked = assigned.filter((key) => sessions[key].tasks.includes(k) && key !== who)
    const assignment =
      who && who in sessions ? run(who as SessionId) : who ? person(who as Person, ui.approver) : null
    heading = titleFor(k)
    actions = [ui.assign, ui.approve]
    content = (
      <>
        <h4>{t.component}</h4>
        <p>
          {ui.phase} {k[0]} · {project.phases[Number(k[0]) - 1]}
        </p>
        <div className="nc-progress">
          <StageBar stage={progress.stage} />
          <span>{open ? ui.waitingOn + ' ' + people[t.approver].short : progress.now}</span>
        </div>
        {group(
          ui.responsibility,
          <>
            {person(t.owner, ui.owner)}
            {assignment}
            {!open && person(t.approver, progress.approved ? ui.approved : ui.approver)}
            {f.assigned && k !== '3.1' && pair(ui.assignedBy, people.maya.name)}
          </>,
        )}
        {group(
          progress.stage === 'Not started' ? ui.plannedChange : ui.change,
          <>
            {pair(ui.branch, <code>{t.branch}</code>)}
            {progress.stage !== 'Not started' && pair(ui.pullRequest, '#' + t.pr)}
            {progress.checks > 0 && pair(ui.evidence, checkResult(progress.checks))}
            {k === f.work.verifier && progress.checks > 0 && runner(false)}
          </>,
        )}
        {group(
          ui.dependencies,
          ids(edges)
            .filter((e) => edges[e].to === k || edges[e].from === k)
            .map((e) => {
              const input = edges[e].to === k
              const other = input ? edges[e].from : edges[e].to
              return jump(
                e,
                <>
                  <Icon name="branch" />
                  <span>
                    {input ? ui.requires + ' ' : ui.feeds + ' '}
                    {other}
                    <small>{edges[e].item}</small>
                  </span>
                </>,
              )
            }),
        )}
        {(linked.length > 0 || !who) &&
          group(
            who ? ui.otherSessions : ui.sessions,
            linked.length ? linked.map((key) => run(key, k)) : <p>{ui.noSessionAssignedYet}</p>,
          )}
        {k === '3.1' &&
          note &&
          group(
            pinLabel,
            jump(
              'messages',
              <span>
                {note.body}
                <small>
                  {routeName(note)} · {note.time}
                </small>
              </span>,
            ),
          )}
      </>
    )
  } else if (id === 'builders') {
    heading = ui.role
    content = (
      <>
        <h4>{sessions.web.role}</h4>
        <p>{roles.Builder}</p>
        {f.assigned
          ? group(
              ui.plannedSessions,
              <>
                {run('web')}
                {run('api')}
              </>,
            )
          : group(ui.sharedPlan, jump('plan', <span>{project.plan}</span>))}
        {group(ui.approvalRule, pinned)}
      </>
    )
  } else if (id in sessions) {
    const key = id as SessionId,
      s = sessions[key],
      a = accounts[s.account]
    if (!f.assigned && key !== 'planner') {
      heading = ui.role
      content = (
        <>
          <h4>{s.role}</h4>
          <p>{roles[s.role]}</p>
          {group(ui.sharedPlan, jump('plan', <span>{project.plan}</span>))}
          {group(ui.approvalRule, pinned)}
        </>
      )
    } else {
      heading = ui.session
      if (key !== 'planner' && f.live.includes(key)) actions = [ui.watch, ui.takeOver, ui.stop]
      content = (
        <>
          <h4>{runName(key)}</h4>
          <p>{roles[s.role]}</p>
          {key === 'coordinator' && routing()}
          {pair(ui.status, <em data-status={f.status[key]}>{f.status[key]}</em>)}
          {pair(ui.harness, <Harness id={key} />)}
          {pair(ui.model, models[a.harness])}
          {pair(
            ui.effort,
            <span style={{ color: 'var(--effort-' + s.effort + ')' }}>
              {s.effort}
              {key === 'api' && (
                <small>
                  {' '}
                  · <span>{states.effort}</span>
                </small>
              )}
            </span>,
          )}
          {(key === 'api' || key === 'reviewer') &&
            pair(states.accepted, states.consent + people[a.person].short)}
          {pair(ui.account, people[a.person].short + ' · ' + harnessName(a.harness))}
          <span className="nc-overline">{states.usage}</span>
          <Usage id={s.account} />
          {person(a.person)}
          {group(ui.machine, machine(s.host))}
          {s.tasks.length
            ? group(
                ui.assignedWork,
                s.tasks.map((k) => task(k)),
              )
            : group(ui.plan, jump('plan', <span>{project.plan}</span>))}
          {group(
            key === 'verifier' ? states.checks : ui.tool,
            key === 'verifier' ? (
              runner()
            ) : (
              <div className="nc-tool">
                <Icon name="tools" />
                {s.tool}
              </div>
            ),
          )}
          {key === 'api' &&
            group(
              ui.handoff,
              jump(
                'formatApi',
                <span>
                  {edges.formatApi.item}
                  <small>{f.delivery}</small>
                </span>,
              ),
            )}
          {key === 'coordinator' &&
            group(
              ui.progress,
              <>
                {pair(ui.merged, f.merged + ' of ' + taskIds.length)}
                {pair(ui.awaitingApproval, f.approvals.length)}
              </>,
            )}
        </>
      )
    }
  } else if (id === 'directory') {
    heading = ui.peopleMachines
    content = (
      <>
        {group(
          ui.people,
          ids(people).map((p) => person(p)),
        )}
        {networkGroups.map((net) => (
          <div key={net}>
            {group(
              net,
              ids(hosts)
                .filter((h) => hosts[h].network === net)
                .map(machine),
            )}
          </div>
        ))}
        {group(ui.runner, runner())}
      </>
    )
  } else if (id in people) {
    const key = id as Person,
      p = people[key]
    heading = ui.person
    actions = [ui.message]
    const owned = taskIds.filter((t) => tasks[t].owner === key)
    const approvals = f.approvals.filter((t) => tasks[t].approver === key)
    content = (
      <>
        <h4>
          <Avatar id={key} />
          {p.name}
        </h4>
        <p>
          {p.role} · {p.location}
        </p>
        {pair(ui.connection, p.via)}
        {group(
          ui.weeklyUsageByAccount,
          ids(accounts)
            .filter((a) => accounts[a].person === key)
            .map((a) => <Usage id={a} key={a} />),
        )}
        {owned.length > 0 &&
          group(
            ui.tasksOwned,
            owned.map((k) => task(k)),
          )}
        {p.role === 'Approver' &&
          group(
            ui.approvalsWaiting,
            approvals.length ? approvals.map((k) => task(k)) : <p>{ui.noRequestsWaiting}</p>,
          )}
        {group(
          f.assigned && !f.started ? ui.plannedSessions : ui.sessions,
          assigned.length ? (
            assigned.filter((s) => accounts[sessions[s].account].person === key).map((key) => run(key))
          ) : (
            <p>{ui.noSessionsAssignedYet}</p>
          ),
        )}
      </>
    )
  } else if (id in hosts) {
    const key = id as Host,
      h = hosts[key]
    heading = ui.machine
    actions = [ui.startSession]
    content = (
      <>
        <h4>
          <Mark host={key} size={23} />
          {h.name}
        </h4>
        <p>
          {h.os} · {h.network}
        </p>
        {pair(h.helper, <em data-status="Connected">{states.connected}</em>)}
        {pair(ui.connection, h.via)}
        {group(ui.owner, person(h.owner))}
        {group(
          f.assigned && !f.started ? ui.plannedSessions : ui.sessions,
          assigned.length ? (
            assigned.filter((s) => sessions[s].host === key).map((key) => run(key))
          ) : (
            <p>{ui.noSessionsAssignedYet}</p>
          ),
        )}
      </>
    )
  } else if (id in edges) {
    const key = id as EdgeId,
      edge = edges[key]
    heading = ui.dependency
    content = (
      <>
        <h4>{edge.item}</h4>
        {pair(ui.from, edge.from)}
        {pair(ui.to, edge.to)}
        {pair(
          ui.state,
          key === 'formatApi'
            ? f.delivery
            : f.tasks[edge.from].approved
              ? ui.ready
              : ui.waitingOn + ' ' + edge.from,
        )}
        {group(ui.prerequisite, task(edge.from))}
        {group(ui.dependentTask, task(edge.to))}
        {key === 'formatApi' &&
          f.assigned &&
          group(
            ui.handoff,
            <>
              {run('coordinator')}
              {run('api')}
              {f.history
                .filter((m) => m.kind === 'Handoff' && m.task === edge.to)
                .reverse()
                .map((m) => (
                  <div key={m.time}>{pair(m.state, m.time)}</div>
                ))}
            </>,
          )}
      </>
    )
  } else if (id === 'runner') {
    heading = ui.ciRunner
    content = (
      <>
        <h4>{states.runner}</h4>
        <p>{states.runnerRole}</p>
        {pair(ui.status, f.runner)}
        {group(f.started ? ui.requestedBy : f.assigned ? ui.plannedSession : ui.role, run('verifier'))}
        {f.assigned && group(f.started ? ui.latestCheck : ui.firstChange, task(f.work.verifier!))}
      </>
    )
  } else if (id === 'decision') {
    heading = ui.sharedDecision
    content = (
      <>
        <h4>{ui.approvalRule}</h4>
        <p className="nc-pinline">{rulePin}</p>
        <p>{project.decision}</p>
        {group(ui.approver, person('jess', ui.humanApprovalRequired))}
        {group(
          ui.appliesTo,
          taskIds.map((k) => task(k)),
        )}
      </>
    )
  } else {
    heading = ui.messages
    content = (
      <>
        {group(ui.sharedMemory, memory)}
        {group(
          ui.projectThread,
          f.history.map((m) => {
            const idx = m.time
            return (
              <button
                className="nc-msg"
                key={idx}
                onClick={() => select(m.task ?? (m.state === 'Pinned' ? 'decision' : 'plan'))}
              >
                <span>
                  {nameOf(m.from)}
                  <Icon name="right" size={13} />
                  {nameOf(m.to)}
                  <time>{m.time}</time>
                </span>
                <span>{m.body}</span>
                <small>
                  {m.task ?? ui.project} · {m.kind} · {m.pinnedBy ? pinLabel : m.state}
                </small>
              </button>
            )
          }),
        )}
      </>
    )
  }
  return (
    <aside id={inspectorId} data-open={id !== 'project'} aria-label={ui.inspector}>
      <header>
        {nested ? (
          <button onClick={back} aria-label={ui.back}>
            <Icon name="back" />
          </button>
        ) : (
          <Icon name="grid" />
        )}
        <h2 tabIndex={-1} ref={title}>
          {heading}
        </h2>
        {id !== 'project' && (
          <button onClick={close} aria-label={ui.closeDetails}>
            <Icon name="close" size={18} />
          </button>
        )}
      </header>
      <div className="nc-detail" ref={body}>
        {content}
      </div>
      {actions.length > 0 && (
        <div className="nc-actions">
          <small>{ui.preview}</small>
          {actions.map((a) => (
            <span title={ui.preview} key={a}>
              <button disabled title={ui.preview}>
                {a}
              </button>
            </span>
          ))}
        </div>
      )}
    </aside>
  )
}
