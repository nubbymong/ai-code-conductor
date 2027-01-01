/**
 * P3.12 round 1 (A4): the heading of the GitHub Session Context's recent
 * files, naming the session's own assistant (the context reports it).
 */
import { DEFAULT_PROVIDER_ID, isProviderId, type ProviderId } from '../../../../shared/providers'
import { assistantShortName } from '../../../provider-names'

export function recentFilesHeading(assistant: ProviderId | undefined): string {
  return `${assistantShortName(isProviderId(assistant) ? assistant : DEFAULT_PROVIDER_ID)} recently edited:`
}
