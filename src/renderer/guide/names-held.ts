// The Feature Guide's buttons name pages and Settings tabs (src/shared/guide):
// this line does not compile when the app no longer has one of those names.
// Types only; nothing imports it.
import type { ViewType } from '../types/views'
import type { SettingsTab } from '../components/SettingsPage'
import type { GuidePageName, GuideSettingsTabName } from '../../shared/guide/types'

type Gone = [Exclude<GuidePageName, ViewType>, Exclude<GuideSettingsTabName, SettingsTab>]
export const GUIDE_NAMES_HELD: Gone extends [never, never] ? true : Gone = true
