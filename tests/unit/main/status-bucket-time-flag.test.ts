// PARI42 PR 2: a window whose time is not known says so by one optional flag
// (UsageBucket.timeUnknown), and the bucket checker every status passes keeps
// it, with a window's own time (readingAt), as it keeps any boolean or finite
// number of a bucket. A host's frame never sets either on its own: the helper
// tab's account fields are main's (helper-status.ts).
import { describe, it, expect } from 'vitest'
import { sanitiseUsageBuckets, sanitiseStatusPayload } from '../../../src/main/session-signals/status-post'

describe('the bucket checker keeps the time fields of a window', () => {
  it('keeps readingAt and the unknown-time flag; drops what is not a bucket field type', () => {
    const out = sanitiseUsageBuckets([
      { key: 'session:', label: '5h', group: 'session', percent: 7, resetsAt: '', severity: 'normal', readingAt: 1_000, timeUnknown: true },
      { key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: 9, resetsAt: '', severity: 'normal', readingAt: Number.NaN, timeUnknown: { yes: true } },
    ])
    expect(out).toEqual([
      { key: 'session:', label: '5h', group: 'session', percent: 7, resetsAt: '', severity: 'normal', readingAt: 1_000, timeUnknown: true },
      { key: 'weekly_all:', label: 'Weekly', group: 'weekly', percent: 9, resetsAt: '', severity: 'normal' },
    ])
  })
})

describe('what the resume list says a tab was given is main\'s alone', () => {
  it('a payload a host or a file sends has it dropped', () => {
    expect(sanitiseStatusPayload({ sessionId: 's1', model: 'm', fullAccessGiven: true })).toEqual({ sessionId: 's1', model: 'm' })
  })
})

describe('the time of an extra usage reading is main\'s alone', () => {
  it('a payload a host or a file sends has it dropped, as the mark of a time not known is', () => {
    expect(sanitiseStatusPayload({ sessionId: 's1', model: 'm', rateLimitExtraAt: 5, windowsTimeUnknown: true })).toEqual({ sessionId: 's1', model: 'm' })
  })
})
