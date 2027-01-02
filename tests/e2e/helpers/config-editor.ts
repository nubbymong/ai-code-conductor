/**
 * Driving the config editor in the built app (2.1.3-beta.39): the one place
 * the specs open New config, pick a tab, fill a field, open a group and save,
 * as a user does (the sidebar's Saved tab, "+ New", Config). The editor's own
 * ids: its frame `config-editor`, a tab `config-editor-tab-<harness>`, Name
 * `config-editor-name`, Folder `#config-editor-folder`, the More line
 * `config-editor-more`, a group `[data-ux-id="group-<id>"]`, a machine row
 * `[data-ux-id="machine-<did>"]`, and Save `config-editor-submit`.
 *
 * Every press here goes through clickOrRead (launch-stall.ts): a Windows
 * runner can leave a mouse input unanswered, for one press or for several in a
 * row. Such a press is read once and made through the DOM; its effect is
 * asserted either way, so a press that did nothing still fails.
 *
 * 2.1.3-beta.44: every field goes through fillOrRead the same way, as typing
 * takes the same input path: a fill that is not answered is read once and set
 * through the DOM, and the field must then hold the value.
 */
import { expect, type Locator, type Page } from '@playwright/test'
import { clickOrRead, fillOrRead } from './launch-stall'

export type EditorHarness = 'claude' | 'codex' | 'terminal'
export type EditorGroup = 'permissions' | 'secrets' | 'startup' | 'session' | 'organise'

/** The editor's frame: present only while it is open. */
export const editorOf = (page: Page): Locator => page.locator('[data-testid="config-editor"]')

/** The editor's Save (Create on a new config). */
export const editorSave = (page: Page): Locator => page.locator('[data-testid="config-editor-submit"]')

/** Open New config from the sidebar's Saved tab; the editor says so when it did not. An editor left open by an earlier test is cancelled first. */
export async function openNewConfigEditor(page: Page, timeout = 10_000): Promise<Locator> {
  const cancel = page.locator('[data-testid="config-editor-cancel"]')
  if (await cancel.isVisible().catch(() => false)) {
    await clickOrRead(cancel, 'config editor: Cancel', () => expect(editorOf(page)).toHaveCount(0))
  }
  const savedTab = page.locator('[data-testid="panel-tab-saved"]')
  await expect(savedTab, 'the sidebar\'s Saved tab (panel-tab-saved) is not there: the sidebar did not render').toBeVisible({ timeout })
  await clickOrRead(savedTab, 'config editor: the Saved tab', () => expect(savedTab).toHaveAttribute('aria-selected', 'true', { timeout }))
  const newConfig = page.locator('[data-testid="new-menu-config"]')
  await clickOrRead(page.locator('[data-testid="new-button"]'), 'config editor: New', () => expect(newConfig).toBeVisible({ timeout }))
  const editor = editorOf(page)
  await clickOrRead(newConfig, 'config editor: New, Config', () => expect(editor, 'New config did not open').toBeVisible({ timeout }))
  await expect(page.locator('[data-testid="config-editor-title"]')).toHaveText('New config')
  return editor
}

/** Press a harness tab (the editor offers Claude Code, Codex and Terminal). */
export async function pickEditorHarness(page: Page, harness: EditorHarness, timeout = 10_000): Promise<void> {
  const tab = page.locator(`[data-testid="config-editor-tab-${harness}"]`)
  await clickOrRead(tab, `config editor: the ${harness} tab`, () => expect(tab).toHaveAttribute('aria-checked', 'true', { timeout }))
}

async function fillField(page: Page, selector: string, value: string, label: string): Promise<void> {
  const field = page.locator(selector)
  await fillOrRead(field, value, label, () => expect(field).toHaveValue(value))
}

export async function fillEditorName(page: Page, label: string): Promise<void> {
  await fillField(page, '[data-testid="config-editor-name"]', label, 'config editor: Name')
}

/** The Folder row: the folder on This computer, or the remote folder when a machine is picked. */
export async function fillEditorFolder(page: Page, folder: string): Promise<void> {
  await fillField(page, '#config-editor-folder', folder, 'config editor: Folder')
}

/** The More fold open (it starts shut on a new config). */
export async function openEditorMore(page: Page, timeout = 10_000): Promise<void> {
  const more = page.locator('[data-testid="config-editor-more"]')
  if ((await more.getAttribute('aria-expanded')) === 'true') return
  await clickOrRead(more, 'config editor: More', () => expect(more).toHaveAttribute('aria-expanded', 'true', { timeout }))
}

/** One group open in place: More first, then the group's own line. */
export async function openEditorGroup(page: Page, group: EditorGroup): Promise<Locator> {
  await openEditorMore(page)
  const details = page.locator(`[data-ux-id="group-${group}"]`)
  const open = await details.evaluate((el) => (el as HTMLDetailsElement).open)
  if (!open) await clickOrRead(details.locator('summary'), `config editor: the ${group} group`, () => expect(details).toHaveJSProperty('open', true, { timeout: 10_000 }))
  return details
}

/** A machine's row in the Machine picker, by the line it shows (user@host · port). */
export const editorMachineRow = (page: Page, target: { user: string; host: string; port: number }): Locator =>
  page.locator('[data-ux-id="field-machine"] [role="radio"]').filter({ hasText: `${target.user}@${target.host} · ${target.port}` })

/** Press Save and wait for the editor to close. */
export async function saveEditor(page: Page, timeout = 15_000): Promise<void> {
  await clickOrRead(editorSave(page), 'config editor: Save', () => expect(editorOf(page), 'the editor did not close on Save').toHaveCount(0, { timeout }))
}

/** The whole recipe for a plain Claude Code config on This computer: harness, folder, name, Create. */
export async function createLocalClaudeConfig(page: Page, folder: string, label: string, timeout = 10_000): Promise<void> {
  await openNewConfigEditor(page, timeout)
  await pickEditorHarness(page, 'claude')
  await fillEditorFolder(page, folder)
  await fillEditorName(page, label)
  await saveEditor(page, timeout)
}

/** A Terminal config on This computer: the tab, the folder (when given), the command (when given), the name, Create. */
export async function createLocalTerminalConfig(page: Page, o: { label: string; folder?: string; command?: string }, timeout = 10_000): Promise<void> {
  await openNewConfigEditor(page, timeout)
  await pickEditorHarness(page, 'terminal')
  if (o.folder) await fillEditorFolder(page, o.folder)
  if (o.command) {
    await openEditorGroup(page, 'startup')
    await fillField(page, '[data-testid="terminal-command"]', o.command, 'config editor: the terminal command')
  }
  await fillEditorName(page, o.label)
  await saveEditor(page, timeout)
}
