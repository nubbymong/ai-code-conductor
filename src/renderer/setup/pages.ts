// Stub for the red step.
export type SetupPageId = 'assistants' | 'sessions' | 'adds' | 'yours' | 'help' | 'mac' | 'name' | 'first'
export interface HoldState { readyAssistants: number; computerName: string; folderThere: boolean; folderEditorBad: boolean }
export function setupPages(_platform: string): readonly SetupPageId[] { return [] }
export function pageToShow(_pages: readonly SetupPageId[], _stored: unknown): SetupPageId { return 'assistants' }
export function nextHeld(_page: SetupPageId, _state: HoldState): boolean { return false }
