// @vitest-environment jsdom
/**
 * [host] Cloud agents is retired in 2.1.3 and replaced in a later version with new
 * features. The Cloud Agents card the Feature Guide gained on the owner's
 * 2026-10-04 answer went with it: no card is shown for it, whether Claude
 * Code, Codex or both are in use, and no card says how to start an agent.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const repo = (p: string) => readFileSync(resolve(__dirname, '../../..', p), 'utf8')

describe('the feature request form', () => {
  it('[host] the feature request form offers the page as the Orchestration preview, not as a working area', () => {
    const form = repo('.github/ISSUE_TEMPLATE/feature_request.yml')
    expect(form).toMatch(/^ {8}- Orchestration preview\r?$/m)
    expect(form).not.toMatch(/Cloud Agents/)
    expect(form).not.toMatch(/Cloud Agents \/ Teams/)
  })
})
