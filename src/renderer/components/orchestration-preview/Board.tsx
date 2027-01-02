import { harnessName } from '../sidebar/Badges'
import { FlowIcon } from '../../page-tab-meta'
import { Avatar, Harness, Usage, Icon, KeyMark, Mark, StageBar } from './Icons'
import { Paths } from './Paths'
import {
  ui,
  routeName,
  mergeCount,
  capacity,
  titleFor,
  checkResult,
  accounts,
  approvalRoute,
  duties,
  states,
  hosts,
  ids,
  models,
  people,
  runName,
  sessions,
  taskIds,
  tasks,
  type PanelProps,
  type Person,
  type Selection,
  type Host,
  type TaskId,
} from './scenario'

// Each chapter adds information to the same three participant columns.
export function Board({ frame: f, select, selection, inspectorId }: PanelProps) {
  const plan = f.chapter === 'Plan',
    machines = f.chapter === 'Machines'
  const props = (key: Selection) => ({
    'aria-controls': inspectorId,
    'aria-expanded': selection === key,
    onClick: () => select(key),
  })
  function human(id: Person) {
    const p = people[id]
    return (
      <button
        data-node={id}
        className="nc-human"
        {...props(id)}
        aria-label={ui.person + ' · ' + p.name + ' · ' + p.role + ' · ' + p.location}
      >
        <Avatar id={id} />
        <span>
          <b>
            {p.name}
            {id === 'maya' && <small>{ui.you}</small>}
          </b>
          <span>
            {p.role} · {id === 'maya' ? ui.local : p.location}
          </span>
        </span>
        <Icon name="chevron" />
      </button>
    )
  }
  function machine(id: Host) {
    const h = hosts[id]
    return (
      <button key={id} className="nc-machine" {...props(id)}>
        <Mark host={id} size={20} />
        <span>
          <b>{h.name}</b>
          <small>
            {h.os} · {h.helper}
          </small>
          {h.via !== h.name && <small>{h.via}</small>}
        </span>
        <Icon name="chevron" size={14} />
      </button>
    )
  }
  function devices(id: Person) {
    const machines = ids(hosts).filter((key) => hosts[key].owner === id)
    const list = ids(accounts).filter((k) => accounts[k].person === id)
    return (
      <div data-node={id + '-first'} className="nc-devices">
        <div className="nc-pair">
          <b>{hosts[machines[0]].network}</b>
          <em data-status="Connected">{states.connected}</em>
        </div>
        <div>{machines.map(machine)}</div>
        <button className="nc-accounts" {...props(id)}>
          <span className="nc-overline">{states.usage}</span>
          {list.map((k) => (
            <Usage key={k} id={k} />
          ))}
        </button>
      </div>
    )
  }
  function responsibility(id: Person) {
    const owner = id !== 'jess'
    const items: TaskId[] = taskIds.filter((k) => tasks[k].owner === id)
    const duty = duties[id]
    return (
      <div className="nc-duty" data-node={id + '-first'}>
        <span className="nc-overline">
          <Icon name={id === 'maya' ? 'plan' : owner ? 'branch' : 'gate'} />{' '}
          {owner ? ui.ownership : states.approval}
        </span>
        <b>{duty.title}</b>
        {duty.scope && <p>{duty.scope}</p>}
        <div>
          {owner ? (
            items.map((k) => (
              <button {...props(k)} key={k}>
                <code>{k}</code>
                {tasks[k].component}
                <Icon name="chevron" size={14} />
              </button>
            ))
          ) : (
            <>
              <button {...props('decision')} aria-label={ui.approvalRule + ' · ' + people.jess.name}>
                <Icon name="gate" size={15} />
                {ui.approvalRule}
                <Icon name="chevron" size={14} />
              </button>
              <button {...props('formatApi')}>
                <Icon name="branch" size={15} />
                {ui.whatWaitsForJess}
                <Icon name="chevron" size={14} />
              </button>
            </>
          )}
        </div>
      </div>
    )
  }
  function agent(id: 'web' | 'api' | 'reviewer' | 'verifier', node: string) {
    const s = sessions[id],
      a = accounts[s.account],
      h = hosts[s.host]
    const key = f.work[id]!
    const request = f.tasks[key].stage !== 'Not started'
    return (
      <button
        className="nc-unit"
        data-node={node}
        {...props(id)}
        data-busy={f.status[id] === 'Working'}
        aria-label={
          ui.session +
          ' · ' +
          runName(id) +
          ' · ' +
          f.status[id] +
          ' · ' +
          f.activity[id] +
          ' · ' +
          harnessName(a.harness) +
          ' · ' +
          h.name
        }
      >
        <span className="nc-row">
          <span className="nc-overline">
            <i className="nc-role-key">
              <Icon name={id === 'reviewer' ? 'eye' : id === 'verifier' ? 'shield' : 'code'} size={13} />
            </i>{' '}
            {ui.session}
          </span>
          <em data-status={f.status[id]}>{f.status[id]}</em>
        </span>
        <b>{runName(id)}</b>
        <span className="nc-work">{f.activity[id]}</span>
        <span className="nc-platform">
          <Harness id={id} />
          <span>
            <Mark host={s.host} size={14} />
            {h.name}
          </span>
        </span>
        {!f.started ? (
          <span className="nc-model" data-started="false">
            {models[a.harness]} <span style={{ color: 'var(--effort-' + s.effort + ')' }}>{s.effort}</span>
          </span>
        ) : (
          <span className="nc-model" data-started="true">
            <Icon name={request ? 'pull' : 'branch'} size={13} /> {request ? '#' + tasks[key].pr + ' · ' : ''}
            {key} {tasks[key].component}
          </span>
        )}
      </button>
    )
  }
  function dependency() {
    if (!f.released)
      return (
        <button
          className="nc-record"
          data-node="leo-last"
          {...props('formatApi')}
          aria-label={f.started ? states.blocked : states.prerequisite}
        >
          <span className="nc-overline">
            <Icon name="branch" size={15} /> {ui.dependency}
          </span>
          <b>{f.started ? states.blocked : states.ready}</b>
          <span className="nc-work">
            {titleFor('1.1')} · {tasks['1.1'].component}
          </span>
          <span className="nc-result">
            <Icon name={f.started ? 'waiting' : 'gate'} size={15} />
            {f.started ? states.waiting : states.required}
          </span>
        </button>
      )
    const sync = f.tasks['3.1']
    return (
      <button className="nc-record" data-node="leo-last" {...props('3.1')}>
        <span className="nc-overline">
          <Icon name="branch" size={15} /> {ui.nextTask}
        </span>
        <b>{tasks['3.1'].title}</b>
        {tasks['3.1'].needs.map((id) => (
          <span key={id} className="nc-dep">
            <Icon name={sync.waiting.includes(id) ? 'waiting' : 'check'} size={14} />
            {tasks[id].component}
            <small>{f.tasks[id].approved ? ui.merged : ui.waiting}</small>
          </span>
        ))}
      </button>
    )
  }
  function approval() {
    if (!f.started)
      return (
        <button className="nc-record" data-node="jess-last" {...props('decision')}>
          <span className="nc-overline">
            <Icon name="gate" size={15} /> {states.approval}
          </span>
          <b>{ui.jessDecides}</b>
          <span className="nc-work">{ui.independentReview}</span>
          <span className="nc-work">{ui.passingChecks}</span>
        </button>
      )
    const id = f.approval
    const item = tasks[id],
      status = f.tasks[id]
    return (
      <button className="nc-record" data-node="jess-last" {...props(id)}>
        <span className="nc-overline">
          <Icon name="gate" size={15} /> {states.approval}
        </span>
        <b>{item.component}</b>
        <span className="nc-result" data-done={status.approved}>
          <Icon name={status.approved ? 'check' : 'waiting'} />
          {status.approved ? states.approved : states.waiting}
        </span>
        <span className="nc-work">
          #{item.pr} · {checkResult(status.checks)}
        </span>
      </button>
    )
  }
  const latest = f.latest
  const route = approvalRoute
  function runner() {
    return (
      <button className="nc-runner" data-node="runner" {...props('runner')}>
        <Icon name="activity" size={15} />
        <b>{states.runner}</b>
        <span>{f.runner}</span>
      </button>
    )
  }
  return (
    <div className="nc-workspace" data-chapter={f.chapter}>
      <div className="nc-board">
        <Paths step={f.step} />
        {plan || machines ? (
          <button className="nc-source" data-node="head" {...props(plan ? 'plan' : 'directory')}>
            <i className="nc-emblem">
              {plan ? <FlowIcon size={22} strokeWidth={1.65} /> : <Icon name="server" size={22} />}
            </i>
            <span>
              <b>{plan ? ui.sharedProjectBoard : ui.connectedMachines}</b>
              <small>{plan ? ui.planAgreed + ' · ' + taskIds.length + ' ' + ui.tasks : capacity}</small>
            </span>
            <Icon name="chevron" />
          </button>
        ) : (
          <button
            className="nc-source"
            data-node="head"
            {...props('coordinator')}
            aria-label={[
              sessions.coordinator.role,
              f.status.coordinator,
              f.activity.coordinator,
              harnessName(accounts[sessions.coordinator.account].harness),
            ].join(' · ')}
          >
            <KeyMark />
            <span>
              <b>{sessions.coordinator.role}</b>
              <small>{f.activity.coordinator}</small>
            </span>
            <Harness id="coordinator" />
            <Icon name="chevron" size={14} />
          </button>
        )}
        {ids(people).map((p) => (
          <div className="nc-lane" key={p}>
            {human(p)}
            {plan ? (
              responsibility(p)
            ) : machines ? (
              devices(p)
            ) : p === 'maya' ? (
              <>
                {agent('web', 'maya-first')}
                {agent('verifier', 'maya-last')}
                {f.showRunner && runner()}
              </>
            ) : p === 'leo' ? (
              <>
                {agent('api', 'leo-first')}
                {dependency()}
              </>
            ) : (
              <>
                {agent('reviewer', 'jess-first')}
                {approval()}
              </>
            )}
          </div>
        ))}
      </div>
      {!f.started && (
        <nav className="nc-route" aria-label={ui.changeApprovalPath}>
          <span className="nc-overline">{ui.eachChange}</span>
          {route.map(([id, label, icon], i) => (
            <span key={id}>
              {i > 0 && <Icon name="right" size={16} />}
              <button {...props(id)}>
                <Icon name={icon} size={15} />
                {label}
              </button>
            </span>
          ))}
        </nav>
      )}
      {f.started && (
        <div className="nc-strip">
          <button {...props('plan')}>
            <Icon name="plan" size={15} />
            <span>{mergeCount(f)}</span>
          </button>
          {taskIds.map((k) => (
            <button
              key={k}
              {...props(k)}
              aria-label={titleFor(k) + ' · ' + tasks[k].component + ' · ' + f.tasks[k].stage}
            >
              <code>{k}</code>
              <span>{tasks[k].component}</span>
              <StageBar stage={f.tasks[k].stage} />
            </button>
          ))}
        </div>
      )}
      {f.started && (
        <button className="nc-event" {...props('messages')}>
          <Icon name="chat" size={16} />
          <code>{latest.time}</code>
          <span>{latest.kind === 'Note' ? routeName(latest) : latest.kind}</span>
          <b>{latest.body}</b>
          <small>{latest.state}</small>
          <Icon name="chevron" size={14} />
        </button>
      )}
    </div>
  )
}
