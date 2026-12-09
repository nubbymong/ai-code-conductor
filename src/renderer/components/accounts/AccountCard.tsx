// One account's card on the Accounts page (2.1.3-beta.32,
// nubbymong/aicc_planning#534, the approved "Accounts page" mockup v1; it
// replaces beta.31's line, and the column headings above the lines go).
//
// Two rows, one shape, whatever the account says:
//  - the harness pill (flat and dark, its logo in the harness's colour: the
//    owner's R1 rule for every page), the colour chip, the name (the email
//    only when there is no name), a throwaway's days left from 7 days out,
//    and the sessions running on it ("1 session", merged from every place
//    the app knows of);
//  - the usage mark (two rails, the 5h window over the week: the mockup's
//    `.um`, review F2) with its one figure (#564: the WEEKLY window's share
//    used; the 5h window's only while it is used up and the week is not, the
//    blocker; never a per-model window while an account-wide one is there),
//    the reset of that window as ONE big number of hours rounded up ("Resets
//    100 h"; "Reset 22h ago" once it has passed), the spark, and the sign-in
//    dot, or, once the sign-in has ended, a "sign in" button in its place.
//    Each carries its own word now the column headings are gone. The name
//    is followed by its role (Primary, or a provider's Default).
//
// A click opens the account's details in the right bar; a right-click, the
// ContextMenu key or Shift+F10 opens LineMenu (the page draws it).
import type { IdentityColorKey } from '../../../shared/identity-colors'
import { resolveIdentityColor } from '../../../shared/identity-colors'
import { NoReadingDot, PendingDot, DOT_SIZE } from '../usage-dots'
import { HarnessPill } from '../sidebar/Badges'
import { machineCardStyle, stepBackClass } from '../MachineRows'
import { ColourChip, titleWhenCut } from '../rows/RowParts'
import { PROVIDER_NAMES } from '../../provider-names'
import type { ProviderId } from '../../../shared/providers'
import { usageSignInProblem, type UsageSignInProblem } from '../../../shared/usage-types'
import { cardRole, cardUsage, needsSignIn, type CardMeter, type CardReset } from './cards'
import { throwawayMark } from './dashboard'
import { CARD_FIGURE_WORD, CARD_PAD, CARD_SPARK, CARD_TRACKS } from './layout'
import { signInCellOf, type CellText, type LedgerItem } from './ledger'
import type { AccountKey } from './model'
import { Spark } from './Spark'
import { usedText, type LineFigure } from './UsageCell'
import { MUTED } from './usage-parts'
import { UsageMeter } from './UsageMeter'
import { CARD_RESETS, CARD_SIGN_IN, CARD_SIGN_IN_NOW, HOURS_UNIT, INACTIVE_WORD, cardLabel, sessionsWord } from './words'

const SIGN_IN_DOT: Readonly<Record<CellText['tone'], string | null>> = {
  plain: 'var(--color-green)',
  warning: 'var(--color-yellow)',
  danger: 'var(--color-red)',
  muted: null,
}

/** The sign-in dot: green signed in, amber soon to end or not quite right,
 *  red signed out; hollow while it is not known. Its words are its name: the
 *  sentence a short state stands for (cell.title) where there is one, so the
 *  hover and a screen reader still get the reason the drawn words cut. */
export function SignInDot({ cell, testId = 'accounts-signin-dot' }: { cell: CellText; testId?: string }) {
  const fill = SIGN_IN_DOT[cell.tone]
  const words = `Sign-in: ${cell.title ?? cell.text}`
  return (
    <span
      role="img"
      aria-label={words}
      title={words}
      className="inline-block rounded-full shrink-0"
      style={{
        width: DOT_SIZE,
        height: DOT_SIZE,
        background: fill ?? 'transparent',
        boxShadow: fill ? undefined : 'inset 0 0 0 1.5px var(--text-muted)',
      }}
      data-testid={testId}
      data-tone={cell.tone}
    />
  )
}

/** The harness pill an Accounts card, the Add panel's provider buttons and the
 *  Machines bar all draw: the one shared component (sidebar/Badges.tsx
 *  HarnessPill), as the logo alone in a flat dark round pill. Beside its own
 *  name (`decorative`) it is a picture only. */
export function AccountsHarnessMark({ providerId, decorative = false }: { providerId: ProviderId; decorative?: boolean }) {
  return <HarnessPill harness={providerId} label={PROVIDER_NAMES[providerId]} decorative={decorative} mark data-testid="accounts-harness" data-provider={providerId} />
}

/** The figure a card shows: the usage mark, then one big number and its
 *  unit (the mockup's `.ause`); what stands in for a figure where there is
 *  none. */
export function CardFigure({ figure, meter }: { figure: LineFigure; meter: CardMeter | null }) {
  if (figure.kind === 'inactive') {
    return <span className="text-[12px] leading-7 truncate" style={{ color: MUTED }} data-testid="accounts-line-inactive">{INACTIVE_WORD}</span>
  }
  if (figure.kind === 'pending') return <span className="flex items-center gap-2" data-testid="accounts-meters-pending"><PendingDot /></span>
  if (figure.kind === 'none') {
    return (
      <span className="flex items-center gap-2 min-w-0" data-testid={figure.unavailable ? 'accounts-unavailable' : 'accounts-line-none'} title={figure.why}>
        <NoReadingDot title={figure.why ?? figure.text} label={figure.text} />
        <span className="text-[12px] leading-7 truncate" style={{ color: MUTED }}>{figure.text}</span>
      </span>
    )
  }
  const label = meter?.label ?? `${figure.label} ${usedText(figure.used, figure.approx)}`
  return (
    <span className="flex items-center gap-2 min-w-0" title={label} data-testid="accounts-line-figure">
      <UsageMeter rails={meter ? [meter.five, meter.week] : [0, figure.used]} label={label} />
      <span className="whitespace-nowrap tabular-nums leading-7 shrink-0" data-testid="accounts-used">
        <span className="text-[18px] font-semibold tracking-[-0.02em]" style={{ color: 'var(--text-primary)' }} data-testid="accounts-used-number">{`${figure.approx ? '~' : ''}${figure.used}`}</span>
        <span className="ml-[3px] text-[11px]" style={{ color: MUTED }}>%<span className={CARD_FIGURE_WORD}> used</span></span>
      </span>
    </span>
  )
}

/** A card's reset: "Resets", then one big number of hours and "h"; or, once
 *  it has passed, "Reset 22h ago". Empty where the card shows no figure. */
function CardResetCell({ reset }: { reset: CardReset | null }) {
  if (!reset) return <span data-testid="accounts-card-reset" data-kind="none" />
  if (reset.kind === 'past') {
    return <span className="text-[11px] leading-7 whitespace-nowrap truncate" style={{ color: MUTED }} title={reset.title} data-testid="accounts-card-reset" data-kind="past">{reset.text}</span>
  }
  return (
    <span className="flex items-baseline gap-1.5 min-w-0 whitespace-nowrap" title={reset.title} data-testid="accounts-card-reset" data-kind={reset.back ? 'back' : 'hours'}>
      <span className="text-[11px] leading-4" style={{ color: MUTED }}>{CARD_RESETS}</span>
      <span className="tabular-nums leading-7">
        <span className="text-[18px] font-semibold tracking-[-0.02em]" style={{ color: 'var(--text-primary)' }} data-testid="accounts-card-reset-hours">{reset.hours}</span>
        <span className="ml-[3px] text-[11px]" style={{ color: MUTED }}>{HOURS_UNIT}</span>
      </span>
    </span>
  )
}

export interface AccountCardProps {
  item: LedgerItem
  now: number
  /** Today, YYYY-MM-DD (localDay). */
  today: string
  theme: 'dark' | 'light'
  /** The page's first drawing, before the first reading. */
  reading: boolean
  selected: boolean
  /** While one card is open the others step back (the machines' rule, shared):
   *  their words and parts at .72, full again under the pointer or the focus.
   *  A card that needs you to sign in again never steps back. */
  stepBack?: boolean
  nameOf: (profileId: string) => string | undefined
  onOpen: (key: string) => void
  onMenu: (key: string, at: { x: number; y: number }) => void
  /** The card's "sign in" button (a sign-in that has ended): today's Sign in
   *  again, with the reading's own problem where it names one. */
  onSignIn: (key: AccountKey, problem?: UsageSignInProblem | null) => void
}

export function AccountCard({ item, now, today, theme, reading, selected, stepBack = false, nameOf, onOpen, onMenu, onSignIn }: AccountCardProps) {
  const { figure, reset, meter } = cardUsage(item, now, reading)
  const mark = throwawayMark(item, today)
  const count = item.sessions.length
  const colour = resolveIdentityColor(item.colourKey as IdentityColorKey, theme)
  const signIn = signInCellOf(item, now, nameOf)
  const role = cardRole(item)
  const signInNow = needsSignIn(item, now)
  const step = stepBackClass(stepBack && !signInNow)
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={cardLabel(item.name, role)}
      onClick={() => onOpen(item.key)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(item.key) }
        else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          e.preventDefault()
          const r = e.currentTarget.getBoundingClientRect()
          onMenu(item.key, { x: r.left + 16, y: r.bottom })
        }
      }}
      onContextMenu={(e) => { e.preventDefault(); onMenu(item.key, { x: e.clientX, y: e.clientY }) }}
      className={`group/card relative isolate grid grid-rows-[20px_28px] gap-y-2.5 min-w-0 ${CARD_PAD} rounded-[10px] cursor-pointer focus-ring`}
      // The card light the machines' cards draw (MachineRows machineCardStyle),
      // in the account's own colour: lit while its bar is open, else its
      // colour's faint line down the left edge.
      style={{ ...machineCardStyle(selected, false, colour, true), transition: 'border-color 220ms cubic-bezier(0.2, 0, 0, 1), box-shadow 220ms cubic-bezier(0.2, 0, 0, 1)' }}
      data-testid="accounts-row"
      data-account-key={item.key}
      data-state={item.entry.state}
      data-selected={selected ? 'true' : 'false'}
      data-step-back={stepBack && !signInNow ? 'true' : 'false'}
      data-colour={item.colourKey}
    >
      <span className={`flex items-center gap-2 min-w-0 ${step}`} style={{ transition: 'opacity 220ms cubic-bezier(0.2, 0, 0, 1)' }} data-testid="accounts-card-head">
        <AccountsHarnessMark providerId={item.providerId} />
        <ColourChip colour={colour} aria-hidden />
        <span
          className="text-[14px] leading-5 font-medium truncate min-w-0"
          style={{ color: 'var(--text-primary)' }}
          onMouseEnter={titleWhenCut(item.name)}
          data-testid="accounts-line-name"
        >
          {item.name}
        </span>
        {role && <span className="shrink-0 text-[12px] leading-5" style={{ color: 'var(--text-muted)' }} data-testid="accounts-card-role">{role}</span>}
        {mark && (
          <span
            className="text-[11px] leading-4 tabular-nums whitespace-nowrap shrink-0"
            style={{ color: mark.red ? 'var(--status-danger)' : 'var(--text-muted)' }}
            title={mark.title}
            data-testid="accounts-line-throwaway"
            data-red={mark.red ? 'true' : 'false'}
          >
            {mark.text}
          </span>
        )}
        <span className="flex-1" />
        {count > 0 && (
          <span
            className="h-[18px] px-2 rounded-full inline-flex items-center shrink-0 text-[10px] font-semibold tabular-nums whitespace-nowrap"
            style={{ background: 'color-mix(in srgb, var(--status-success) 16%, transparent)', color: 'var(--status-success)' }}
            title={item.sessions.map((s) => s.title).join(', ')}
            aria-label={`${count} ${count === 1 ? 'session' : 'sessions'} running`}
            data-testid="accounts-line-pill"
          >
            {sessionsWord(count)}
          </span>
        )}
      </span>
      <span className={`grid ${CARD_TRACKS} gap-x-2.5 items-center min-w-0 ${step}`} style={{ transition: 'opacity 220ms cubic-bezier(0.2, 0, 0, 1)' }} data-testid="accounts-card-figures">
        <span className="flex min-w-0"><CardFigure figure={figure} meter={meter} /></span>
        <CardResetCell reset={reset} />
        <span className={`block min-w-0 w-full max-w-[196px] justify-self-end overflow-hidden ${CARD_SPARK}`} data-testid="accounts-card-spark">
          <Spark history={item.history} today={today} rag={figure.kind === 'figure' ? figure.rag : null} />
        </span>
        <span className="inline-flex items-center gap-1.5 justify-self-end" title={`${CARD_SIGN_IN}: ${signIn.title ?? signIn.text}`} data-testid="accounts-card-sign-in" data-need={signInNow ? 'true' : 'false'}>
          {signInNow
            ? (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onSignIn(item.account, usageSignInProblem(item.row?.signInProblem)) }}
                onKeyDown={(e) => e.stopPropagation()}
                className="h-[18px] px-2 rounded-full inline-flex items-center text-[10px] font-bold whitespace-nowrap focus-ring"
                style={{ color: 'var(--surface-chrome)', background: 'var(--status-warning)' }}
                data-testid="accounts-card-sign-in-now"
              >
                {CARD_SIGN_IN_NOW}
              </button>
            )
            : (
              <>
                <span className="text-[11px] leading-4 whitespace-nowrap" style={{ color: MUTED }}>{CARD_SIGN_IN}</span>
                <SignInDot cell={signIn} />
              </>
            )}
        </span>
      </span>
    </div>
  )
}
