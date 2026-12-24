/**
 * `canvas:totals` as main answers it, made from a test's own stand-ins for what one session
 * owns and what it may resume: each session named is asked of them, as main asks its listing
 * for each.
 */
type Read = (args: { sessionId: string }) => unknown

export const totalsFrom =
  (entries?: Read, resumables?: Read) =>
  async ({ sessionIds }: { sessionIds: string[] }) => ({
    bySessionId: Object.fromEntries(
      await Promise.all(
        sessionIds.map(async (sessionId) => [
          sessionId,
          { entries: (await entries?.({ sessionId })) ?? [], resumables: (await resumables?.({ sessionId })) ?? [] },
        ]),
      ),
    ),
  })
