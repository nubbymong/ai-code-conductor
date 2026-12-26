// Add a machine, in the right bar (2.1.3-beta.32, lane L6;
// the approved mockup v3's Add panel): the machine itself, never a saved
// config. Its address, user, port and how it signs in, then its name. "Fill
// from config" only fills the form in, from any saved SSH config, an
// inactive one included.
//
// Two steps (plan D38): Add connects first ("Checking"): main makes the first
// connection and one read-only look, and answers what it read (the address
// line's dot then reads Answered, and the name is the machine's own unless
// one was typed), the machine already added there (Already added as its
// name, with Open), or why it could not. Then the install question, with
// Install; nothing is written there before it. An Add that worked renames
// the machine to the name typed, where it differs from the machine's own.
//
// The duplicate (L0.1): Connect's answer reads "Already added as <name>",
// the machine's own name as the page names it (never main's "label (target)"
// form); the fill list's and the install refusal's read "Already added"
// alone. Each has Open.
//
// Step L5.5 (the approved mockup v3's Add panel): under the sign-in, the Key
// side's key file (typed, or picked with Browse: only its path crosses, and
// the app never opens the file) and the Password side's password, which
// Connect's first contact uses in place of ssh's own question. A form filled
// from a config that keeps a password, with none typed, uses that config's
// (its field reads "From config"). Empty: the user's own keys, or ssh asks.
//
// 2.1.3-beta.33 lane V2 (review findings 9 and 18, the approved mockup v3's
// Add panel as drawn): the Address field takes the focus as the panel opens;
// Fill from config is the mockup's bordered button (`.tb`); the sign-in's
// two parts are its segmented chip (`.segc`), each with its border; Cancel
// its raised button (`.gb`) with a border; the panel is the mockup's three
// sections, the connection, the name (a divider before it) and the actions.
import { savingASecret } from '../NoKeyStoreAsk'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { RemoteConnectAnswer, RemoteConnectRequest, RemoteConsentAsk, RemoteConnectSeen, RemoteSignInKind } from '../../../shared/remote-machines'
import { REMOTE_ADDRESS_MAX, REMOTE_KEY_FILE_MAX, REMOTE_MACHINE_NAME_MAX, REMOTE_PORT_MAX } from '../../../shared/remote-machines'
import { REMOTE_SIGN_IN_ANSWER_MAX } from '../../../shared/remote-sign-in'
import { REMOTE_USER_MAX } from '../../../shared/remote-names'
import { MACHINE_REASON_WORDS, reasonDataText } from '../../../shared/machine-reason-words'
import { DialogButton } from '../ui/Dialog'
import { useOnChange, usePageCloseEffect, usePageKeep } from '../../stores/paneOcclusionStore'
import { ItemMenu, type MenuEntry } from '../ui/ItemMenu'
import { RightBarSection } from '../RightBar'
import type { FillItem } from './model'
import { targetOf } from './model'
import { Dot, FormRow, ReasonLine } from './parts'
import { UnsupportedNotice } from '../../setup/UnsupportedNotice'
import type { UnsupportedSystem } from '../../../shared/unsupported-machine'
import type { Reason } from './Bars'
import type { RemoteResult } from './useRemoteMachines'
import { ALREADY_ADDED_AS, INSTALL_ON, MACHINES_PAGE_WORDS as W } from './words'

const FIELD = 'w-full h-8 px-2.5 rounded-[8px] border text-[12.5px] outline-none focus-ring'
const FIELD_STYLE: React.CSSProperties = { borderColor: 'var(--border-strong)', background: 'var(--surface-base)', color: 'var(--text-primary)' }
/** The app's motion (styles.css --m, --m-ease): none under reduced motion. */
const EASE = 'var(--m) var(--m-ease)'

/** The mockup's bordered text button (`.tb`): Fill from config. Open, its
 *  fill is a shade up and its words the primary colour. */
export function textButtonStyle(open: boolean): React.CSSProperties {
  return {
    borderColor: 'var(--card-line)',
    background: `color-mix(in srgb, var(--text-primary) ${open ? 11 : 4}%, transparent)`,
    boxShadow: 'inset 0 1px 0 rgba(255,255,255,.025)',
    color: open ? 'var(--text-primary)' : 'var(--text-secondary)',
    transition: `color ${EASE}, background-color ${EASE}`,
  }
}

/** The mockup's segmented chip (`.segc`): each part bordered; the chosen one
 *  raised. */
export function segmentStyle(pressed: boolean): React.CSSProperties {
  return pressed
    ? { background: 'var(--surface-overlay)', borderColor: 'var(--card-line)', color: 'var(--text-primary)', boxShadow: 'var(--highlight-inset)', transition: `color ${EASE}, background-color ${EASE}` }
    : { background: 'var(--surface-sunken)', borderColor: 'var(--card-line)', color: 'var(--text-muted)', transition: `color ${EASE}, background-color ${EASE}` }
}

/** Fill from config's hover while its list is closed (the mockup's
 *  `.tb:hover`: the fill at 9%, the words primary); open, it keeps its open
 *  shade, as `.tb[aria-expanded]` follows `.tb:hover` there. */
export const TEXT_BUTTON_HOVER = 'enabled:hover:!bg-[color-mix(in_srgb,var(--text-primary)_9%,transparent)] enabled:hover:!text-[var(--text-primary)]'

/** The mockup's raised button (`.gb`): Cancel. Its fill and muted words, and
 *  no border, as drawn (`.gb { background: var(--surface-overlay) }` over
 *  `button { border: 0 }`); its words brighten on hover (`.gb:hover`). */
export const CANCEL_STYLE: React.CSSProperties = { background: 'var(--surface-overlay)', color: 'var(--text-secondary)' }
export const CANCEL_HOVER = 'enabled:hover:!text-[var(--text-primary)]'

/** Fill from config's menu (36): a row per saved config, its name and its
 *  address (data), Inactive at its end for a config that is off. */
export function fillMenu(items: readonly FillItem[], act: { pick: (item: FillItem) => void }): MenuEntry[] {
  return items.map((it) => ({
    id: it.configId,
    label: it.label,
    run: () => act.pick(it),
    testId: 'machines-add-fill-item',
    attrs: { config: it.configId },
    content: (
      <span className="svc-mi-2">
        <span className="svc-mi-l" data-copy="data">{it.label}</span>
        <span className="svc-mi-sub font-mono" data-copy="data">{it.target}</span>
      </span>
    ),
    ...(it.inactive ? { end: W.inactive } : {}),
  }))
}

/** Fill from config: its own button, and the menu of the saved configs. */
function FillMenu({ items, onPick }: { items: readonly FillItem[]; onPick: (item: FillItem) => void }) {
  const [at, setAt] = useState<HTMLElement | null>(null)
  return (
    <div className="flex items-center min-h-6 mb-2">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={!!at}
        disabled={items.length === 0}
        onClick={(e) => { const el = e.currentTarget; setAt((x) => (x ? null : el)) }}
        className={`inline-flex items-center gap-1.5 h-6 px-[9px] rounded-[7px] border text-[12px] leading-none font-medium whitespace-nowrap focus-ring disabled:opacity-40 ${at ? '' : TEXT_BUTTON_HOVER}`}
        style={textButtonStyle(!!at)}
        data-testid="machines-add-fill"
      >
        {W.fillFromConfig}
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ color: 'var(--text-muted)' }}><path d="M2 3.5L5 6.5L8 3.5" /></svg>
      </button>
      {at && <ItemMenu label={W.fillFromConfig} items={fillMenu(items, { pick: onPick })} at={at} onClose={() => setAt(null)} testId="machines-add-fill-menu" />}
    </div>
  )
}

/** Where Add stands. */
type Step = 'form' | 'connecting' | 'asking' | 'installing'

/** Main's name for a machine with its address after it ("build-box
 *  (dev@build-box.lan:22)", remote-helper/machines.ts machineName), less the
 *  address: the name alone. */
export function bareMachineName(name: string): string {
  return name.replace(/\s*\([^()]*@[^()]*\)\s*$/, '').trim() || name
}

/** Browse's picker through the app's bridge (step L5.5): a path, or null. */
function bridgePickKeyFile(): Promise<string | null> {
  const pick = window.electronAPI?.machines?.remote?.pickKeyFile
  return typeof pick === 'function' ? pick() : Promise.resolve(null)
}

/** Connect's request from the form (step L5.5): the key file only on the Key
 *  side and the password only on the Password side, each only when there is
 *  one; the config the form was filled from, for its saved password. */
export function connectRequest(f: { host: string; user: string; port: number; signIn: RemoteSignInKind; keyFile: string; password: string; fromConfig: string | null }): RemoteConnectRequest {
  const keyFile = f.keyFile.trim()
  return {
    host: f.host.trim(), user: f.user.trim(), port: f.port, signIn: f.signIn,
    ...(f.signIn === 'key' && keyFile !== '' ? { keyFile } : {}),
    ...(f.signIn === 'password' && f.password !== '' ? { password: f.password } : {}),
    ...(f.fromConfig ? { fromConfig: f.fromConfig } : {}),
  }
}

export function AddMachinePanel({ fill, passwordConfigs, addedAt, nameOf, onConnect, onInstall, onRename, onOpen, onAdded, onCancel, onPickKeyFile = bridgePickKeyFile, initial }: {
  fill: readonly FillItem[]
  /** Saved configs that sign in with a saved password. */
  passwordConfigs: ReadonlySet<string>
  /** The machine added already at this user, address and port. */
  addedAt: (host: string, user: string, port: number) => string | undefined
  /** An added machine's name as the page names it (machineLabel). */
  nameOf: (did: string) => string | undefined
  onConnect: (req: RemoteConnectRequest) => Promise<RemoteConnectAnswer | null>
  onInstall: (token: string) => Promise<RemoteResult>
  onRename: (did: string, name: string) => Promise<RemoteResult>
  /** Open a machine already added (its bar). */
  onOpen: (did: string) => void
  onAdded: (did: string | undefined) => void
  onCancel: () => void
  /** Browse for a key file (step L5.5): its path, or null. Default: the app's bridge. */
  onPickKeyFile?: () => Promise<string | null>
  /** 2.1.3-beta.38 (the remote cutover): the config the panel opens filled
   *  with (a tab's Install), as a pick from Fill from config would fill it.
   *  Nothing is sent until the user presses Connect. */
  initial?: FillItem
}) {
  const [host, setHost] = useState('')
  const [user, setUser] = useState('')
  const [port, setPort] = useState('22')
  const [signIn, setSignIn] = useState<RemoteSignInKind>('key')
  // Step L5.5: the Key side's key file, the Password side's password, and the
  // saved config the form was filled from (for its saved password).
  const [keyFile, setKeyFile] = useState('')
  const [password, setPassword] = useState('')
  const [fromConfig, setFromConfig] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [typed, setTyped] = useState(false)
  const [step, setStep] = useState<Step>('form')
  const [seen, setSeen] = useState<RemoteConnectSeen | null>(null)
  const [ask, setAsk] = useState<RemoteConsentAsk | null>(null)
  const [dup, setDup] = useState<{ did: string; name?: string } | null>(null)
  const [reason, setReason] = useState<Reason | null>(null)
  // A system the helper has no build for is a notice, not a failure.
  const [unsupported, setUnsupported] = useState<UnsupportedSystem | null>(null)
  const [details, setDetails] = useState(false)
  // False only when the panel goes for good: a connect or an install the user
  // started goes on while its page is hidden (PageHost), and its answer is
  // taken when it comes.
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true }, [])
  usePageCloseEffect(() => { mounted.current = false })
  // A form with a field filled is unfinished work: the page is pinned, not
  // closed, when another page opens (usePageKeep). A connect or an install
  // under way needs a host and a user, so it is always a filled form.
  usePageKeep(host !== '' || user !== '' || keyFile !== '' || password !== '' || name !== '' || port !== '22')
  // Review finding 9: the panel opens on its first field.
  const hostField = useRef<HTMLInputElement>(null)
  // Once: a hidden page's effects are set up again when it is shown (PageHost),
  // and the focus is not taken from the field the user was on.
  useOnChange(() => { hostField.current?.focus() }, [])
  // 2.1.3-beta.38 (the remote cutover): opened for a tab's config, filled
  // with it once per config, as its Fill from config entry fills it, and not
  // again when the page is shown (the password, the key file and the answer
  // to Connect would go).
  useOnChange(() => { if (initial) pick(initial) }, [initial?.configId])
  // The page's names as they are now, for an answer that lands after a read.
  const latest = useRef({ nameOf })
  latest.current = { nameOf }

  const portN = Number(port)
  const portOk = Number.isInteger(portN) && portN >= 1 && portN <= REMOTE_PORT_MAX
  const known = useMemo(() => (host.trim() && user.trim() && portOk ? addedAt(host, user, portN) : undefined), [host, user, portN, portOk, addedAt])
  const shownDup = dup ?? (known ? { did: known } : null)
  // Added meanwhile (another window, another Add), so Install was refused:
  // once the list read after the refusal names the machine, its duplicate's
  // row ("Already added", Open) says it, in place of the reason line. The
  // list lands in a render after the answer, so this is the render's to say.
  const shownReason = reason?.code === 'added-already' && shownDup ? null : reason
  const ready = host.trim() !== '' && user.trim() !== '' && portOk && !shownDup && step === 'form'
  const target = host.trim() && user.trim() ? targetOf(host.trim(), user.trim(), portOk ? portN : 22) : ''

  // A change to the machine's fields starts over: what was read was another machine's.
  // So does its sign-in (step L5.5): Connect's answer was signed in with the earlier one.
  const touch = <T,>(set: (v: T) => void) => (v: T) => {
    set(v)
    setSeen(null); setAsk(null); setDup(null); setReason(null); setUnsupported(null); setStep('form')
  }
  // Another address, user or port is not the filled config's machine: its saved password is not for it.
  const touchMachine = <T,>(set: (v: T) => void) => (v: T) => { setFromConfig(null); touch(set)(v) }

  const pick = (it: FillItem) => {
    const saved = passwordConfigs.has(it.configId)
    setHost(it.host); setUser(it.user); setPort(String(it.port))
    setSignIn(saved ? 'password' : 'key')
    // Step L5.5: a config that keeps a password lends it to Connect (main reads it from the store).
    setFromConfig(saved ? it.configId : null)
    setKeyFile(''); setPassword('')
    setSeen(null); setAsk(null); setReason(null); setUnsupported(null); setStep('form')
    setDup(it.did ? { did: it.did } : null)
  }

  const browse = async () => {
    let picked: string | null = null
    try { picked = await onPickKeyFile() } catch { picked = null }
    if (mounted.current && picked) touch(setKeyFile)(picked)
  }

  // A typed password is kept with the machine.
  const add = (): void => {
    if (!ready) return
    if (signIn === 'password' && password !== '') savingASecret(() => void connect())
    else void connect()
  }

  const connect = async () => {
    setReason(null)
    setUnsupported(null)
    setStep('connecting')
    const r = await onConnect(connectRequest({ host, user, port: portN, signIn, keyFile, password, fromConfig }))
    if (!mounted.current) return
    if (!r) { setReason({ code: 'no-answer' }); setStep('form'); return }
    if (!r.ok) {
      if (r.failure?.unsupported) setUnsupported(r.failure.unsupported)
      else setReason(r.messageCode ? { code: r.messageCode, data: r.messageData } : { text: r.message })
      setStep('form')
      return
    }
    if (r.kind === 'existing') {
      setSeen(r.seen ?? null)
      setDup({ did: r.existing.did, name: latest.current.nameOf(r.existing.did) ?? bareMachineName(r.existing.name) })
      setStep('form')
      return
    }
    setSeen(r.seen)
    setAsk(r.ask)
    if (!typed && r.seen.hostName) setName(r.seen.hostName)
    setStep('asking')
  }

  const install = async () => {
    if (!ask) return
    setStep('installing')
    const r = await onInstall(ask.token)
    if (!mounted.current) return
    if (r.again) { setAsk(r.again); setStep('asking'); return }
    if (!r.ok) {
      if (r.failure?.unsupported) setUnsupported(r.failure.unsupported)
      else setReason(r.code ? { code: r.code, data: r.data } : { data: r.data })
      setAsk(null)
      setStep('form')
      return
    }
    const wanted = name.trim()
    if (r.did && wanted && wanted !== (seen?.hostName ?? '')) await onRename(r.did, wanted)
    if (mounted.current) onAdded(r.did)
  }

  const answered = seen !== null
  const shownName = name.trim() || seen?.hostName || target
  const again = ask?.againCode
  return (
    <div data-testid="machines-add">
      <RightBarSection testId="machines-add-form">
        <FillMenu items={fill} onPick={pick} />
        <FormRow label={W.address} htmlFor="machines-add-host" input>
          <input ref={hostField} id="machines-add-host" className={FIELD} style={FIELD_STYLE} value={host} maxLength={REMOTE_ADDRESS_MAX} placeholder={W.hostOrIp} autoComplete="off" spellCheck={false} onChange={(e) => touchMachine(setHost)(e.target.value)} data-testid="machines-add-host" />
        </FormRow>
        <FormRow label={W.user} htmlFor="machines-add-user" input>
          <input id="machines-add-user" className={FIELD} style={FIELD_STYLE} value={user} maxLength={REMOTE_USER_MAX} autoComplete="off" spellCheck={false} onChange={(e) => touchMachine(setUser)(e.target.value)} data-testid="machines-add-user" />
        </FormRow>
        <FormRow label={W.port} htmlFor="machines-add-port" input>
          <input id="machines-add-port" className={`${FIELD} !w-16 tabular-nums`} style={FIELD_STYLE} value={port} inputMode="numeric" maxLength={5} onChange={(e) => touchMachine(setPort)(e.target.value.replace(/[^0-9]/g, ''))} data-testid="machines-add-port" />
        </FormRow>
        <FormRow label={W.signIn} input>
          <span className="inline-flex items-center gap-1.5" role="group" aria-label={W.signIn} data-testid="machines-add-sign-in">
            {([['key', W.keyFile], ['password', W.savedPassword]] as const).map(([k, word]) => (
              <button
                key={k}
                type="button"
                aria-pressed={signIn === k}
                onClick={() => touch(setSignIn)(k)}
                className="inline-flex items-center h-7 px-3 rounded-[7px] border text-[12px] font-semibold focus-ring hover:!text-[var(--text-primary)]"
                style={segmentStyle(signIn === k)}
                data-testid={`machines-add-sign-in-${k}`}
              >
                {word}
              </button>
            ))}
          </span>
        </FormRow>
        {signIn === 'key' ? (
          <FormRow label={null} input testId="machines-add-key-row">
            <input className={`${FIELD} flex-1 min-w-0`} style={FIELD_STYLE} value={keyFile} maxLength={REMOTE_KEY_FILE_MAX} placeholder={W.keyFilePlaceholder} aria-label={W.keyFile} autoComplete="off" spellCheck={false} onChange={(e) => touch(setKeyFile)(e.target.value)} data-testid="machines-add-key-file" />
            <DialogButton onClick={() => { void browse() }} testId="machines-add-key-browse">{W.browse}</DialogButton>
          </FormRow>
        ) : (
          <FormRow label={null} input testId="machines-add-password-row">
            <input type="password" className={FIELD} style={FIELD_STYLE} value={password} maxLength={REMOTE_SIGN_IN_ANSWER_MAX} placeholder={fromConfig && password === '' ? W.fromConfig : W.password} aria-label={W.password} autoComplete="off" onChange={(e) => touch(setPassword)(e.target.value)} data-testid="machines-add-password" />
          </FormRow>
        )}
      </RightBarSection>
      <RightBarSection testId="machines-add-identity">
        <FormRow label={W.name} htmlFor="machines-add-name" input>
          <input id="machines-add-name" className={FIELD} style={FIELD_STYLE} value={name} maxLength={REMOTE_MACHINE_NAME_MAX} placeholder={W.machineName} autoComplete="off" spellCheck={false} onChange={(e) => { setName(e.target.value); setTyped(true) }} data-testid="machines-add-name" />
          {target && (
            <span className="basis-full flex items-center gap-1.5 min-w-0 mt-1 mb-0.5" data-testid="machines-add-address">
              <Dot tone={answered ? 'green' : 'none'} label={answered ? W.answered : W.notAnswered} testId="machines-add-answered" />
              <span className="min-w-0 truncate font-mono text-[11px] leading-4" style={{ color: 'var(--text-muted)' }} title={target} data-copy="data">{target}</span>
            </span>
          )}
        </FormRow>
        {shownDup && (
          <div className="flex items-center gap-2 min-h-7 mt-2 text-[12px] leading-5" style={{ color: 'var(--text-secondary)' }} data-testid="machines-add-duplicate">
            <span className="min-w-0 truncate">
              {W.alreadyAdded}
              {shownDup.name && <>{ALREADY_ADDED_AS}<b className="font-medium" style={{ color: 'var(--text-primary)' }} data-copy="data">{shownDup.name}</b></>}
            </span>
            <span className="ml-auto">
              <DialogButton onClick={() => onOpen(shownDup.did)} testId="machines-add-open">{MACHINE_REASON_WORDS['added-already'].action}</DialogButton>
            </span>
          </div>
        )}
        {unsupported && <div className="mt-2 text-[12px] leading-4"><UnsupportedNotice machine={unsupported} lineClass="mb-2" /></div>}
        {shownReason && (
          <div className="flex items-center gap-2 min-h-7 mt-2" data-testid="machines-add-reason">
            <ReasonLine code={shownReason.code} data={shownReason.data} fallback={shownReason.text} tone="danger" />
            {shownReason.code === 'question-expired' && (
              <span className="ml-auto"><DialogButton onClick={() => { setReason(null); add() }} testId="machines-add-again">{MACHINE_REASON_WORDS['question-expired'].action}</DialogButton></span>
            )}
          </div>
        )}
      </RightBarSection>
      {(step === 'form' || step === 'connecting') && (
        <RightBarSection testId="machines-add-actions">
          <div className="flex items-center gap-2">
            <DialogButton variant="primary" disabled={!ready} onClick={add} testId="machines-add-submit">{step === 'connecting' ? W.checking : W.add}</DialogButton>
            <DialogButton variant="ghost" onClick={onCancel} className={CANCEL_HOVER} style={CANCEL_STYLE} testId="machines-add-cancel">{W.cancel}</DialogButton>
          </div>
        </RightBarSection>
      )}
      {ask && (step === 'asking' || step === 'installing') && (
        <RightBarSection testId="remote-consent">
          {again && <ReasonLine code={again} tone="secondary" testId="remote-consent-again" />}
          <p className="text-[12px] leading-5 truncate" style={{ color: 'var(--text-primary)' }} data-testid="remote-consent-text">
            <span>{INSTALL_ON} </span><span data-copy="data">{shownName}</span><span>?</span>
          </p>
          {/* A reason line, one a section: an install asked again has its own. */}
          {!again && <p className="text-[11px] leading-4 mt-1" style={{ color: 'var(--text-muted)' }} data-reason="code" data-reason-line="" data-testid="remote-consent-transcripts">Its transcripts and usage are read until you turn that off</p>}
          <div className="flex items-center gap-2 mt-2" data-testid="remote-consent-buttons">
            <DialogButton variant="primary" disabled={step === 'installing'} onClick={() => { void install() }} testId="remote-consent-install">{W.install}</DialogButton>
            <DialogButton variant="ghost" disabled={step === 'installing'} onClick={onCancel} className={CANCEL_HOVER} style={CANCEL_STYLE} testId="remote-consent-cancel">{W.cancel}</DialogButton>
            <button type="button" aria-expanded={details} onClick={() => setDetails((d) => !d)} className="ml-auto text-[12px] focus-ring rounded px-1" style={{ color: 'var(--text-secondary)' }} data-testid="remote-consent-details-toggle">{W.details}</button>
          </div>
          {details && (
            <ul className="mt-2 flex flex-col gap-0.5" data-testid="remote-consent-details">
              {ask.details.map((d, i) => (
                <li key={i} className="min-w-0 truncate font-mono text-[11px] leading-4" style={{ color: 'var(--text-muted)' }} title={d} data-reason="data">{reasonDataText(d)}</li>
              ))}
            </ul>
          )}
        </RightBarSection>
      )}
    </div>
  )
}
