// account-plan.ts -- the plan pill on a Claude Code account's card
// (nubbymong/aicc_planning#511).
//
// The pill shows the plan name the account itself reports, read at run time,
// never a name this build maps from a tier code: plans are renamed (the top
// plan was, after the map here last named it) and a map in the app goes stale
// the day that happens. The name comes from the account record Claude Code keeps in
// the profile's home (`.claude.json`, `oauthAccount.planDisplayName`), which
// Claude Code writes from the `organization.plan_display_name` field of
// Anthropic's OAuth profile answer for that account; Claude Code shows the
// same field itself, as "Claude <name>".
//
// With no such name (an account Claude Code has not read the profile of since
// it began keeping it, or an older Claude Code), the card shows no pill: the
// raw tier code (`rateLimitTier`, `subscriptionType`) is not a plan name, and
// deriving one from it would be a map again.
//
// No plan name may appear in this file as a string: a guard test fails if one
// does (tests/unit/shared/account-plan.test.ts).

/** The shape of a plan name Claude Code itself accepts from the profile
 *  answer: a letter or digit first, then up to 38 letters, digits, spaces,
 *  dots, plus or minus signs, ending in a letter, digit or plus sign. Anything
 *  else (markup, a control character, a long string) is not shown. */
const PLAN_NAME_SHAPE = /^[\p{L}\p{N}](?:[\p{L}\p{N} .+-]{0,38}[\p{L}\p{N}+])?$/u

/** The plan pill's text: the account's own plan name, trimmed, when it has
 *  the shape of one; null (no pill) otherwise. */
export function accountPlanLabel(planDisplayName: unknown): string | null {
  if (typeof planDisplayName !== 'string') return null
  const name = planDisplayName.trim()
  return PLAN_NAME_SHAPE.test(name) ? name : null
}
