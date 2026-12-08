// nubbymong/aicc_planning#511: a Claude Code account's plan pill is the plan
// name the account itself reports (oauthAccount.planDisplayName, read at run
// time), never a name the app maps from a tier code. The label follows the
// data, whatever name it carries; nothing that is not a plan-shaped name shows;
// and no plan name may come back into the code that decides the label.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { accountPlanLabel } from '../../../src/shared/account-plan'

const ROOT = resolve(__dirname, '../../..')

describe('accountPlanLabel: the label follows the data', () => {
  it('shows whatever plan name the account reports, trimmed, including names this build has never seen', () => {
    for (const name of ['Ultra', 'Zephyr', 'Plan 9', 'Team Premium', 'Max 20x', 'Pro+', 'Enterprise v2.1', 'Équipe']) {
      expect(accountPlanLabel(name)).toBe(name)
    }
    expect(accountPlanLabel('  Ultra  ')).toBe('Ultra')
  })

  it('two accounts reporting different names show different labels: nothing collapses them to one', () => {
    expect(accountPlanLabel('Ultra')).not.toBe(accountPlanLabel('Max 20x'))
  })

  it('no name, or one that is not a plan-shaped name, shows no pill', () => {
    for (const bad of [undefined, null, '', '   ', 7, {}, ['Ultra'], '<b>Ultra</b>', 'Ultra\nPlan', 'a'.repeat(41), '-Ultra', 'Ultra-']) {
      expect(accountPlanLabel(bad)).toBeNull()
    }
  })

  it('a raw tier code is not taken for a plan name it could be mapped to', () => {
    // The label is the reported name or nothing: the code is shown as it is,
    // never turned into a plan's name.
    expect(accountPlanLabel('default_claude_max_20x')).toBeNull()
  })
})

describe('guard: no plan name decides the label', () => {
  // The files that pick the plan pill's text. A plan name written into any of
  // them (a map, a regex for a tier, a fallback) would decide the label again.
  const FILES = [
    'src/shared/account-plan.ts',
    'src/shared/account-auth.ts',
    'src/main/account-auth-info.ts',
  ]
  // Anthropic's plan names, past and present, and the tier words a map used.
  const PLAN_WORDS = /['"`][^'"`\n]*\b(Free|Pro|Max|Team|Enterprise|Ultra|Premium|Standard)\b[^'"`\n]*['"`]|_max_|\d+x\b/i

  for (const file of FILES) {
    it(`${file} has no plan name in a string or a tier pattern`, () => {
      const code = readFileSync(resolve(ROOT, file), 'utf8')
        .split(/\r?\n/)
        // Comments may name a plan to explain the rule; code may not.
        .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
        .join('\n')
      expect(code).not.toMatch(PLAN_WORDS)
    })
  }

  it('the old name map and its helper are gone', () => {
    const auth = readFileSync(resolve(ROOT, 'src/shared/account-auth.ts'), 'utf8')
    expect(auth).not.toMatch(/SUBSCRIPTION_LABELS|MAX_TIER|subscriptionPlanLabel/)
    // The Accounts page (nubbymong/aicc_planning#499) took the Account usage
    // page's place: its ledger picks a Claude Code line's plan.
    const ledger = readFileSync(resolve(ROOT, 'src/renderer/components/accounts/ledger.ts'), 'utf8')
    expect(ledger).not.toMatch(/subscriptionPlanLabel|rateLimitTier/)
    expect(ledger).toMatch(/accountPlanLabel\(auth\?\.planDisplayName\)/)
  })

  // Review NIT (nubbymong/aicc_planning#507): the page picks the Claude Code
  // line's pill text too, so a fallback there (`?? 'Max'`) would decide the
  // label again for an account that reports no plan name. Since #499 the
  // ledger picks it and the line draws it.
  it('the ledger takes the Claude Code line\'s plan from accountPlanLabel alone, with no fallback, and the plan pill draws its plan as it is', () => {
    const code = (file: string) => readFileSync(resolve(ROOT, file), 'utf8')
      .split(/\r?\n/)
      .filter((line) => !/^\s*(\/\/|\*|\/\*|import )/.test(line))
    const ledger = code('src/renderer/components/accounts/ledger.ts')
    expect(ledger.filter((line) => line.includes('accountPlanLabel(')).map((line) => line.trim()))
      .toEqual(['plan: accountPlanLabel(auth?.planDisplayName),'])
    // Since 2.1.3-beta.31 (#534) the plan is drawn in the right bar's details, not on the line.
    const pills = code('src/renderer/components/accounts/bar/AccountDetails.tsx').filter((line) => line.includes('<PlanPill'))
    expect(pills.length).toBeGreaterThan(0)
    for (const line of pills) {
      expect(line).toMatch(/>\{item\.plan\}<\/PlanPill>/)
      expect(line).not.toMatch(/\?\?|\|\|/)
    }
    // No line of code that names the plan holds a plan name.
    for (const line of ledger.filter((l) => /\bplan/i.test(l))) expect(line).not.toMatch(PLAN_WORDS)
  })
})
