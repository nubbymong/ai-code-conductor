// One account's card on the Accounts page (2.1.3-beta.32,
// the approved "Accounts page" mockup v1; it
// replaces beta.31's line, and the column headings above the lines go;
// 2.1.3-beta.33 lane V2, the approved mockup v2, canvas
// ba7f756cc922d4c5915f4098: the owner, 2026-12-09, "I hate the little graphs
// and the bars").
//
// Two rows, one shape and one width (CARD_WIDTH_PX), whatever the account
// says:
//  - the harness pill (flat and dark, its logo in the harness's colour: the
//    owner's R1 rule for every page) with its assistant's one-word name
//    after the logo (2.1.3-beta.40: a pair on one address reads as two, and
//    the card's own name says the assistant too), the colour chip, the name
//    (the email only when there is no name), a throwaway's days left from 7
//    days out, and the sessions running on it ("1 session", merged from
//    every place the app knows of);
//  - the week: one filled pie of the WEEKLY window's share used (#564), in
//    the one band rule's colour (grey when not known), with its figure
//    beside it ("53%"), and, only while the 5h window is used up and the
//    week is not (the blocker), a small red "5h" mark after the figure; the
//    reset as ONE big number of hours rounded up ("Resets 100 h": with the
//    5h mark, when the account is back; "Reset 22h ago" once it has passed;
//    the reading's age, "8h ago", once it is old);
//    and the sign-in dot, or, once the sign-in has ended, a "sign in" button
//    in its place. No rail, no spark, no bar. The name is followed by its
//    role (Primary, or a provider's Default).
//
// A click opens the account's details in the right bar; a right-click, the
// ContextMenu key or Shift+F10 opens its right-click menu (the page draws it).
import type { IdentityColorKey } from '../../../shared/identity-colors'
import { resolveIdentityColor } from '../../../shared/identity-colors'
import { DOT_SIZE } from '../usage-dots'
import { HarnessPill, harnessName } from '../sidebar/Badges'
import { CARD_HOVER_CLASS, machineCardStyle, stepBackClass } from '../MachineRows'
import { ColourChip, titleWhenCut } from '../rows/RowParts'
import { PROVIDER_NAMES } from '../../provider-names'
import type { ProviderId } from '../../../shared/providers'
import { useSignInRunStore } from '../../stores/signInRunStore'
import { usageSignInProblem, type UsageSignInProblem } from '../../../shared/usage-types'
import { canRefresh, cardRole, cardUsage, needsSignIn, type CardReset, type CardWeek } from './cards'
import { throwawayMark } from './dashboard'
import { CARD_PAD, CARD_ROWS, CARD_TRACKS } from './layout'
import { signInCellOf, type CellText, type LedgerItem } from './ledger'
import type { AccountKey } from './model'
import { CardSigning, cardSigningState } from './sign-in/CardSigning'
import type { LineFigure } from './UsageCell'
import { MUTED } from './usage-parts'
import { PendingPie, UsagePie } from './UsagePie'
import { CARD_RESETS, CARD_SIGN_IN, CARD_SIGN_IN_NOW, CREDITS_WORD, FIVE_HOUR_MARK, HOURS_UNIT, INACTIVE_WORD, NO_READING_SINCE_RESET, REFRESH, USED_PERCENT, cardLabel, sessionsWord, shareTitle } from './words'

/** The sign-in dot, its state in its shape as well as its colour, as the
 *  approved Accounts page v2 draws it (styles.css .signin-dot, by its
 *  data-tone), so it reads for a user who cannot tell the colours apart: a
 *  green ring signed in, a half-filled ring soon to end or not quite right,
 *  a filled red dot with a soft halo signed out, a dashed ring while it is
 *  not known (2.1.3-beta.33's VM review, finding 7). Its words are its name:
 *  the sentence a short state stands for (cell.title) where there is one, so
 *  the hover and a screen reader still get the reason the drawn words cut. */
export function SignInDot({ cell, testId = 'accounts-signin-dot' }: { cell: CellText; testId?: string }) {
  const words = `Sign-in: ${cell.title ?? cell.text}`
  return (
    <span
      role="img"
      aria-label={words}
      title={words}
      className="signin-dot inline-block rounded-full shrink-0"
      style={{ width: DOT_SIZE, height: DOT_SIZE }}
      data-testid={testId}
      data-tone={cell.tone}
    />
  )
}

/** The harness pill the Add panel's provider buttons and the harness chips
 *  draw (the Machines bar draws it too): the one shared component
 *  (sidebar/Badges.tsx HarnessPill), as the logo alone in a flat dark round
 *  pill. Beside its own name (`decorative`) it is a picture only. */
export function AccountsHarnessMark({ providerId, decorative = false }: { providerId: ProviderId; decorative?: boolean }) {
  return <HarnessPill harness={providerId} label={PROVIDER_NAMES[providerId]} decorative={decorative} mark data-testid="accounts-harness" data-provider={providerId} />
}

/** An Accounts card's harness pill: the same one component, the assistant's
 *  one-word name after its logo (the sidebar's own words, harnessName). It is a
 *  picture to a screen reader and has no hover: the word is on screen, and
 *  the card's own accessible name says the assistant (cardLabel). */
export function AccountHarnessPill({ providerId }: { providerId: ProviderId }) {
  return (
    <HarnessPill harness={providerId} decorative className="hpill--named" data-testid="accounts-harness" data-provider={providerId}>
      <span className="hpill-name" data-testid="accounts-harness-name">{harnessName(providerId)}</span>
    </HarnessPill>
  )
}

/** The 5h window's mark (the mockup v2's `.a5`): the Switch Account pill's
 *  red state, small, after the week's figure, only while the 5h window is
 *  used up and the week is not. Its words ("5h 100% used") are its name and
 *  hover. */
export function FiveHourMark({ title }: { title: string }) {
  return (
    <span
      role="img"
      aria-label={title}
      title={title}
      className="inline-flex items-center justify-center h-4 px-1.5 rounded-full text-[10px] leading-none font-bold tabular-nums whitespace-nowrap shrink-0"
      style={{ color: 'color-mix(in srgb, var(--color-red) 72%, #fff)', background: 'color-mix(in srgb, var(--color-red) 16%, transparent)' }}
      data-testid="accounts-card-5h"
    >
      {FIVE_HOUR_MARK}
    </span>
  )
}

/** The figure a card shows (the mockup v2's `.ause`): the week's pie, then
 *  one big number and "%", then the 5h mark while it blocks; or, where there
 *  is no figure, a grey pie and what stands in for one. `step`: the words'
 *  step-back class (the pie and the mark keep their colour at full
 *  strength, so a state is one colour on every card). */
export function CardFigure({ figure, week, fiveOut = false, step = '' }: { figure: LineFigure; week: CardWeek | null; fiveOut?: boolean; step?: string }) {
  const words = 'text-[12px] leading-[30px] truncate'
  const fade = { color: MUTED, transition: STEP_MOTION }
  if (figure.kind === 'inactive') {
    return (
      <span className="flex items-center gap-2 min-w-0">
        <UsagePie used={null} band="none" testId="accounts-card-pie" />
        <span className={`${words} ${step}`} style={fade} data-testid="accounts-line-inactive">{INACTIVE_WORD}</span>
      </span>
    )
  }
  if (figure.kind === 'pending') return <span className="flex items-center gap-2" data-testid="accounts-meters-pending"><PendingPie /></span>
  if (figure.kind === 'past') {
    // No reading since reset: a grey pie and the words, never a 0%; the age
    // of the last reading sits where the hours do (CardResetCell).
    return (
      <span className="flex items-center gap-2 min-w-0" title={week?.title ?? NO_READING_SINCE_RESET} data-testid="accounts-line-past">
        <UsagePie used={null} band="none" label={week?.title ?? NO_READING_SINCE_RESET} testId="accounts-card-pie" />
        <span className={`${words} ${step}`} style={fade}>{NO_READING_SINCE_RESET}</span>
      </span>
    )
  }
  if (figure.kind === 'credits') {
    // CXF38 part 2 (2.1.3-beta.38): a reading of the account's credits and
    // no window: the count as the big number and "credits", with no pie (a
    // count is not a share of anything).
    return (
      <span className={`whitespace-nowrap tabular-nums leading-[30px] min-w-0 truncate ${step}`} style={{ transition: STEP_MOTION }} title={`${figure.count} ${CREDITS_WORD}`} data-testid="accounts-line-credits">
        <span className="text-[18px] font-semibold tracking-[-0.02em]" style={{ color: 'var(--text-primary)' }}>{figure.count}</span>
        <span className="ml-1 text-[11px]" style={{ color: MUTED }}>{CREDITS_WORD}</span>
      </span>
    )
  }
  if (figure.kind === 'none') {
    return (
      <span className="flex items-center gap-2 min-w-0" data-testid={figure.unavailable ? 'accounts-unavailable' : 'accounts-line-none'} title={figure.why}>
        <UsagePie used={null} band="none" label={figure.text} testId="accounts-card-pie" />
        <span className={`${words} ${step}`} style={fade}>{figure.text}</span>
      </span>
    )
  }
  const w: CardWeek = week && week.used !== null ? week : { used: figure.used, approx: figure.approx, band: figure.rag, label: figure.label, title: shareTitle(figure.label, figure.used, figure.approx) }
  const shown = w.used ?? figure.used
  return (
    <span className="flex items-center gap-2 min-w-0" title={w.title} data-testid="accounts-line-figure">
      <UsagePie used={shown} band={w.band} label={shareTitle(w.label, shown, w.approx)} testId="accounts-card-pie" />
      <span className={`whitespace-nowrap tabular-nums leading-[30px] shrink-0 ${step}`} style={{ transition: STEP_MOTION }} data-testid="accounts-used">
        <span className="text-[18px] font-semibold tracking-[-0.02em]" style={{ color: 'var(--text-primary)' }} data-testid="accounts-used-number">{`${w.approx ? '~' : ''}${shown}`}</span>
        <span className="ml-px text-[11px]" style={{ color: MUTED }}>{USED_PERCENT}</span>
      </span>
      {fiveOut && figure.kind === 'figure' && <FiveHourMark title={shareTitle(figure.label, figure.used, figure.approx)} />}
    </span>
  )
}

/** How a card's words step back and come forward: the app's motion
 *  (styles.css --m, --m-ease), which reduced motion sets to none. */
const STEP_MOTION = 'opacity var(--m) var(--m-ease)'

/** A card's reset: "Resets", then one big number of hours and "h"; or, once
 *  it has passed (No reading since reset), the age of the window's last
 *  reading, "4d ago", as for an old reading. Empty where the card shows no
 *  figure. */
function CardResetCell({ reset, step }: { reset: CardReset | null; step: string }) {
  if (!reset) return <span data-testid="accounts-card-reset" data-kind="none" />
  if (reset.kind === 'past' || reset.kind === 'old') {
    return <span className={`text-[11px] leading-[30px] whitespace-nowrap truncate ${step}`} style={{ color: MUTED, transition: STEP_MOTION }} title={reset.title || undefined} data-testid="accounts-card-reset" data-kind={reset.kind}>{reset.text}</span>
  }
  return (
    <span className={`flex items-baseline gap-1.5 min-w-0 whitespace-nowrap ${step}`} style={{ transition: STEP_MOTION }} title={reset.title} data-testid="accounts-card-reset" data-kind={reset.back ? 'back' : 'hours'}>
      <span className="text-[11px] leading-4" style={{ color: MUTED }}>{CARD_RESETS}</span>
      <span className="tabular-nums leading-[30px]">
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
  /** Refresh (cards.ts canRefresh: an old reading, or No reading since reset): read this
   *  one account now. Absent: never offered. */
  onRefresh?: (key: AccountKey) => void
  /** A Refresh of this account runs now: the pending pie, no button. */
  refreshing?: boolean
}

/** A card's pill in the sign-in cell: "Sign in" (a sign-in that has ended,
 *  `urgent`: the amber fill) or "Refresh" (cards.ts canRefresh, `quiet`:
 *  an outline, as a line action is drawn, since nothing is wrong with the
 *  account), one shape and width, the press kept off the card. */
export function CardPill({ children, onPress, testId, tone }: { children: React.ReactNode; onPress: () => void; testId: string; tone: 'urgent' | 'quiet' }) {
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onPress() }}
      onKeyDown={(e) => e.stopPropagation()}
      className="h-[18px] px-2 rounded-full inline-flex items-center text-[10px] font-bold whitespace-nowrap focus-ring"
      // The quiet outline is an inset shadow, not a border: the pill keeps
      // the urgent one's width (accounts-widths.test.ts).
      style={tone === 'urgent'
        ? { color: 'var(--surface-chrome)', background: 'var(--status-warning)' }
        : { color: 'var(--text-secondary)', background: 'transparent', boxShadow: 'inset 0 0 0 1px var(--border-strong)' }}
      data-testid={testId}
      data-tone={tone}
    >
      {children}
    </button>
  )
}

export function AccountCard({ item, now, today, theme, reading, selected, stepBack = false, nameOf, onOpen, onMenu, onSignIn, onRefresh, refreshing = false }: AccountCardProps) {
  const usage = cardUsage(item, now, reading)
  const { reset, week, fiveOut } = usage
  const figure: LineFigure = refreshing && (usage.figure.kind === 'past' || reset?.kind === 'old') ? { kind: 'pending' } : usage.figure
  const refreshNow = !!onRefresh && canRefresh(item, now, refreshing)
  const mark = throwawayMark(item, today)
  const count = item.sessions.length
  const colour = resolveIdentityColor(item.colourKey as IdentityColorKey, theme)
  const signIn = signInCellOf(item, now, nameOf)
  const role = cardRole(item)
  // A sign-in under way is said in place of the sign-in cell, so the card and
  // the bar never say two things.
  const run = useSignInRunStore((s) => s.runs.find((r) => r.providerId === item.providerId && r.accountId === item.account.id))
  const signing = item.source === 'registry' ? cardSigningState(run, item.registry?.signingIn === true) : null
  const signInNow = !signing && needsSignIn(item, now)
  const step = stepBackClass(stepBack && !signInNow)
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={cardLabel(item.name, role, harnessName(item.providerId))}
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
      className={`group/card ${CARD_HOVER_CLASS} relative isolate grid ${CARD_ROWS} gap-y-2.5 min-w-0 ${CARD_PAD} rounded-[10px] cursor-pointer focus-ring`}
      // The card light the machines' cards draw (MachineRows machineCardStyle),
      // in the account's own colour: lit while its bar is open, else its
      // colour's faint line down the left edge.
      style={machineCardStyle(selected, false, colour, true)}
      data-testid="accounts-row"
      data-account-key={item.key}
      data-state={item.entry.state}
      data-selected={selected ? 'true' : 'false'}
      data-step-back={stepBack && !signInNow ? 'true' : 'false'}
      data-colour={item.colourKey}
    >
      <span className={`flex items-center gap-2 min-w-0 ${step}`} style={{ transition: STEP_MOTION }} data-testid="accounts-card-head">
        <AccountHarnessPill providerId={item.providerId} />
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
      {/* The figures row never steps back as a whole: its words do, and the
          pie and the 5h mark keep their state's colour at full strength. */}
      <span className={`grid ${CARD_TRACKS} items-center min-w-0`} data-testid="accounts-card-figures">
        <span className="flex min-w-0"><CardFigure figure={figure} week={week} fiveOut={fiveOut} step={step} /></span>
        <CardResetCell reset={reset} step={step} />
        <span className={`inline-flex items-center gap-1.5 justify-self-end ${signInNow ? '' : step}`} style={{ transition: STEP_MOTION }} title={signing ? undefined : `${CARD_SIGN_IN}: ${signIn.title ?? signIn.text}`} data-testid="accounts-card-sign-in" data-need={signInNow ? 'true' : 'false'}>
          {signing
            ? <CardSigning state={signing} />
            : signInNow
            ? <CardPill onPress={() => onSignIn(item.account, usageSignInProblem(item.row?.signInProblem))} testId="accounts-card-sign-in-now" tone="urgent">{CARD_SIGN_IN_NOW}</CardPill>
            : refreshNow
              ? (
                <>
                  <CardPill onPress={() => onRefresh!(item.account)} testId="accounts-card-refresh" tone="quiet">{REFRESH}</CardPill>
                  <SignInDot cell={signIn} />
                </>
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
