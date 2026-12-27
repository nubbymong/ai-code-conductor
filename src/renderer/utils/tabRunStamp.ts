// The stamp of a tab's run, for a notice raised with it. Pure; also read by the machine set-up's store.
import type { Session } from '../stores/sessionStore'

/** The tab's run: a Restart of the tab (createdAt), of its session's view
 *  alone (sessionGeneration) or of either partner alone (partnerGeneration;
 *  herePartnerGeneration, this computer's partner of a session on another
 *  machine, Command buttons v1) changes it. A notice raised with the run it
 *  was raised in (Disconnected) is resolved when it changes. The second
 *  partner's count is added only once it has one, so a stamp of a tab with
 *  none reads as it always did. */
export function tabRunStamp(s: Pick<Session, 'createdAt' | 'sessionGeneration' | 'partnerGeneration' | 'herePartnerGeneration'> | undefined): string {
  if (!s) return ''
  const base = `${s.createdAt}/${s.sessionGeneration ?? 0}/${s.partnerGeneration ?? 0}`
  return s.herePartnerGeneration ? `${base}/${s.herePartnerGeneration}` : base
}
