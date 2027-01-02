// 2.1.3-beta.32 (plan v3.2 D57 and section 3.4, lane L0;
// section 3.10): the Machines page's reason codes and words. Every code of
// D57's table and the two states of #566 has its line, pinned here against
// the plan's table, and every line obeys the owner's UI text rule (8 Dec
// 2026): at most 60 characters, no full stop at its end, each
// action one to three words. The rule is shown to catch a sentence first
// (verify the verifier).
import { describe, it, expect } from 'vitest'
import {
  HELPER_STATE_WORDS,
  MACHINE_ACTIONS,
  MACHINE_ASSISTANT_REASON_CODES,
  MACHINE_CONTEXT_WORDS,
  MACHINE_NOTE_CODES,
  MACHINE_REASON_CODES,
  MACHINE_REASON_DATA_MAX,
  MACHINE_REASON_WORDS,
  MACHINE_SETUP_WORDS,
  MACHINE_STATE_WORDS,
  MACHINE_WORDS,
  accountsSignedInLine,
  accountsStaySignedInLine,
  checkedLine,
  endQuestion,
  isMachineReasonCode,
  lastCheckLine,
  machineReasonText,
  reasonDataText,
  removeQuestion,
  seenLine,
  signOutQuestion,
  sleepTimeText,
  type MachineReasonCode,
} from '../../../src/shared/machine-reason-words'

/** The owner's rule for one line. */
function lineProblem(s: string): string | null {
  if (s === '' || s.trim() !== s) return 'blank, or white space at an end'
  if (s.length > 60) return `over 60 characters (${s.length})`
  if (/[.]$/.test(s)) return 'ends in a full stop'
  if (/[\r\n]/.test(s)) return 'more than one line'
  return null
}
const words = (s: string): number => s.split(/\s+/).filter(Boolean).length

/** D57's table as the plan writes it (section 3.4, "Reasons from main"), and
 *  section 3.10's two states: the text the page draws for each code (a row's
 *  text with its name; an assistant's row named "Assistant" here), the state
 *  word drawn first where the table gives one, and the action. */
const PLAN: Record<MachineReasonCode, { text: string; state?: string; action?: string }> = {
  'remote-not-available': { state: 'Not available', text: 'No folder for the machine list' },
  'remote-state-unread': { state: 'Not read', text: 'The machine list did not load', action: 'Refresh' },
  'no-host-helper': { state: 'Not available', text: 'No helper for other machines in this build' },
  'changed-host-helper': { state: 'Not available', text: 'A helper file was changed: reinstall the app' },
  'helper-not-installed': { text: 'Not installed' },
  'helper-no-version': { state: 'Failed', text: 'The helper gave no version' },
  'helper-copy-differs': { state: 'Failed', text: 'Helper copy differs: reinstall the app' },
  'helper-not-set-up': { state: 'Failed', text: 'Not set up' },
  'self-test-passed': { text: 'Self-test: Passed' },
  'self-test-no-answer': { text: 'Self-test: No answer' },
  'self-test-failed': { text: 'Self-test: Failed' },
  'self-test-not-available': { text: 'Self-test: Not available' },
  'not-held': { text: 'No longer held' },
  'already-showing': { text: 'Already in a tab' },
  'no-answer': { text: 'No answer' },
  'resumes-in-tab': { text: 'Resumes in its own tab' },
  'app-updating': { text: 'Updating: re-attach after' },
  'refused': { text: 'Refused' },
  'other-helper': { state: 'Needs Check', text: 'Helper file differs from this build', action: 'Check' },
  'no-cli-build': { text: 'Assistant: No build' },
  'no-claude': { text: 'Claude Code: Not found' },
  'wsl': { text: 'Sessions: End with WSL' },
  'persistent-off': { text: 'SSH Persistent: Off' },
  'persistent-kept': { text: 'SSH Persistent: Kept' },
  // 2.1.3-beta.38 (the remote cutover): the route states' words (Not kept:
  // through the helper not kept; Not checked: nothing until a Check).
  'persistent-usual-path': { text: 'SSH Persistent: Not kept' },
  'persistent-unknown': { text: 'SSH Persistent: Not checked', action: 'Check' },
  'sessions-not-listed': { text: 'Sessions: Not listed' },
  'helper-updating': { text: 'Updating helper' },
  'helper-update-failed': { text: 'Helper update failed', action: 'Retry' },
  // The slots the contract opened beside a text (L0 review, NIT): the Add
  // list and Connect, the question asked again, This computer's tools row.
  // L0.1 (D4): the mockup's word order, "Already added" (Connect's duplicate).
  'added-already': { text: 'Already added', action: 'Open' },
  'target-refused': { state: 'Not available', text: 'Address, user or port refused' },
  'password-not-usable': { state: 'Not available', text: 'Password sign-in not usable here' },
  'password-no-store': { state: 'Not available', text: 'Password needs a credential store' },
  'other-system': { state: 'Other system', text: 'Nothing installed yet' },
  'tools-not-read': { text: 'Not read' },
  // The two lane L5 found missing (D57): an action on a machine no longer
  // listed, and a name Rename did not take (D39).
  'machine-not-listed': { text: 'Not on the list' },
  'name-refused': { text: 'Name not taken' },
  // Lane L5's fix round (D57): the Add flow's and an action's known sentences
  // that had no code.
  'being-added': { text: 'Being added' },
  'machine-busy': { text: 'Busy with another action' },
  'config-not-found': { state: 'Not available', text: 'Saved config not found' },
  'no-system-helper': { state: 'Not available', text: 'No helper for that system in this build' },
  'question-expired': { text: 'Question expired', action: 'Add again' },
  // 2.1.3-beta.32 step L5.5 (the approved mockup's Add panel): a key file
  // path, or a password typed there, that Connect does not take.
  'key-file-refused': { text: 'Key file not taken' },
  'password-refused': { text: 'Password not taken' },
  // 2.1.3-beta.42 (MACP41 stage 8, review NIT 7): the Machines page's Copy command, where the clipboard refuses.
  'not-copied': { text: 'Not copied' },
  'not-signed-out': { text: 'Not signed out' },
}

/** Which code fills each slot the contract opened, so no slot is left with
 *  nothing to carry. */
const SLOTS: Record<string, MachineReasonCode[]> = {
  'RemoteAddCandidate.whyCode': ['added-already', 'target-refused', 'password-not-usable'],
  'RemoteConnectAnswer.messageCode': ['added-already', 'target-refused', 'password-not-usable', 'password-no-store', 'key-file-refused', 'password-refused'],
  'RemoteConsentAsk.againCode': ['other-system'],
  'RemoteConsent refusal messageCode': ['remote-not-available', 'target-refused', 'password-not-usable', 'added-already'],
  'RemoteMachineSessions whyCode': ['sessions-not-listed'],
  // Lane L5's fix round (D57): the list's state above the machines, and a card's last Check and SSH Persistent row.
  'RemoteMachinesState.bundledCode': ['remote-not-available', 'remote-state-unread', 'no-host-helper', 'changed-host-helper'],
  'RemoteMachineView.lastCheckCode': ['other-helper'],
  'RemoteMachineView.persistentCode': ['persistent-off', 'persistent-kept', 'persistent-usual-path', 'persistent-unknown'],
  'ThisComputerToolsAnswer.code': ['tools-not-read'],
}

describe('D57: every reason code has its line', () => {
  it('the codes are exactly the plan\'s, each once, and every code has words', () => {
    expect(new Set(MACHINE_REASON_CODES).size).toBe(MACHINE_REASON_CODES.length)
    expect([...MACHINE_REASON_CODES].sort()).toEqual(Object.keys(PLAN).sort())
    expect(Object.keys(MACHINE_REASON_WORDS).sort()).toEqual([...MACHINE_REASON_CODES].sort())
  })

  it.each(Object.entries(PLAN))('%s draws the plan\'s words, the approved mockup\'s where they differ', (code, want) => {
    const c = code as MachineReasonCode
    const w = MACHINE_REASON_WORDS[c]
    expect(machineReasonText(c, 'Assistant')).toBe(want.text)
    expect(w.state).toBe(want.state)
    expect(w.action).toBe(want.action)
  })

  it('the two states of the helper update are there: Updating helper, and Helper update failed with Retry', () => {
    expect(MACHINE_REASON_WORDS['helper-updating']).toEqual({ place: 'helper-update', line: 'Updating helper' })
    expect(MACHINE_REASON_WORDS['helper-update-failed']).toEqual({ place: 'helper-update', line: 'Helper update failed', action: 'Retry' })
  })

  it('a code whose line is followed by data says so: Not set up, a failed self-test, and the Add list\'s two refusals', () => {
    const withData = MACHINE_REASON_CODES.filter((c) => MACHINE_REASON_WORDS[c].withData === true)
    // Step L5.5: and Connect's key file and password refusals, whose why follows (never the password).
    expect(withData.sort()).toEqual(['helper-not-set-up', 'key-file-refused', 'name-refused', 'password-not-usable', 'password-refused', 'self-test-failed', 'target-refused'])
  })

  it('every slot the contract opened beside a text has a code to carry', () => {
    for (const [slot, codes] of Object.entries(SLOTS)) {
      expect(codes.length, slot).toBeGreaterThan(0)
      for (const c of codes) expect(isMachineReasonCode(c), `${slot}: ${c}`).toBe(true)
    }
    expect(MACHINE_REASON_WORDS['tools-not-read'].line).toBe(MACHINE_WORDS.notRead)
    expect(MACHINE_REASON_WORDS['tools-not-read'].place).toBe('tools')
    for (const c of ['added-already', 'target-refused', 'password-not-usable', 'password-no-store', 'other-system', 'being-added', 'config-not-found', 'no-system-helper', 'question-expired', 'key-file-refused', 'password-refused'] as const) {
      expect(MACHINE_REASON_WORDS[c].place, c).toBe('add')
    }
  })

  it('a row is named, or is one row per assistant, never both', () => {
    for (const c of MACHINE_REASON_CODES) {
      const w = MACHINE_REASON_WORDS[c]
      const onRow = w.place === 'software' || w.place === 'connection'
      if (onRow) expect(Boolean(w.row) !== Boolean(w.eachAssistant), c).toBe(true)
      else expect(w.row === undefined && w.eachAssistant === undefined, c).toBe(true)
    }
  })

  it('an assistant\'s row is never drawn without its name: no name, no text', () => {
    expect(MACHINE_ASSISTANT_REASON_CODES).toEqual(MACHINE_REASON_CODES.filter((c) => MACHINE_REASON_WORDS[c].eachAssistant === true))
    expect(MACHINE_ASSISTANT_REASON_CODES).toEqual(['no-cli-build'])
    const code: MachineReasonCode = 'no-cli-build'
    expect(machineReasonText(code)).toBeNull()
    expect(machineReasonText(code, '')).toBeNull()
    expect(machineReasonText(code, '   ')).toBeNull()
    expect(machineReasonText(code, 'Claude Code')).toBe('Claude Code: No build')
    // A code with a row of its own, or none, ignores the name.
    expect(machineReasonText('no-claude', 'Other')).toBe('Claude Code: Not found')
    expect(machineReasonText('refused')).toBe('Refused')
  })

  it('the table is read-only to the last field: no reader can change another\'s words', () => {
    for (const c of MACHINE_REASON_CODES) expect(Object.isFrozen(MACHINE_REASON_WORDS[c]), c).toBe(true)
    expect(Object.isFrozen(MACHINE_REASON_WORDS)).toBe(true)
    expect(Object.isFrozen(MACHINE_REASON_CODES)).toBe(true)
    expect(() => { (MACHINE_REASON_WORDS.refused as { line: string }).line = 'Changed' }).toThrow(TypeError)
    expect(() => { (MACHINE_REASON_WORDS['other-helper'] as { action?: string }).action = 'Something else' }).toThrow(TypeError)
    expect(MACHINE_REASON_WORDS.refused.line).toBe('Refused')
    expect(MACHINE_REASON_WORDS['other-helper'].action).toBe('Check')
    for (const t of [HELPER_STATE_WORDS, MACHINE_STATE_WORDS, MACHINE_CONTEXT_WORDS, MACHINE_ACTIONS, MACHINE_WORDS, MACHINE_WORDS.done, MACHINE_NOTE_CODES]) expect(Object.isFrozen(t)).toBe(true)
  })

  it('the notes whose field names their code map to known codes', () => {
    expect(MACHINE_NOTE_CODES).toEqual({ wslNote: 'wsl', noCliNote: 'no-cli-build', noClaudeNote: 'no-claude' })
    for (const c of Object.values(MACHINE_NOTE_CODES)) expect(isMachineReasonCode(c)).toBe(true)
  })

  it('isMachineReasonCode takes only a known code', () => {
    for (const c of MACHINE_REASON_CODES) expect(isMachineReasonCode(c)).toBe(true)
    for (const x of ['', 'Refused', 'nope', 'toString', '__proto__', 42, null, undefined, {}, ['refused']]) expect(isMachineReasonCode(x)).toBe(false)
  })
})

describe('the owner\'s UI text rule', () => {
  it('the rule catches a sentence, a long line and a four-word action (verify the verifier)', () => {
    expect(lineProblem('The session helper did not answer.')).toBe('ends in a full stop')
    expect(lineProblem('this build of the app carries a different session helper file; press Check to install it')).not.toBeNull()
    expect(lineProblem('two\nlines')).not.toBeNull()
    expect(lineProblem('Updating helper')).toBeNull()
    expect(words('Sign in another account')).toBe(4)
  })

  it('every code\'s line, state and drawn text is at most 60 characters with no full stop at its end', () => {
    for (const c of MACHINE_REASON_CODES) {
      const w = MACHINE_REASON_WORDS[c]
      expect(lineProblem(w.line), c).toBeNull()
      expect(lineProblem(machineReasonText(c, 'Claude Code')), c).toBeNull()
      if (w.state !== undefined) expect(lineProblem(w.state), c).toBeNull()
      if (w.row !== undefined) expect(lineProblem(w.row), c).toBeNull()
    }
  })

  // 2.1.3-beta.42 (lane MACP41, stage 8): the Setup section's words, one entry for each need.
  it('every setup word: a name and a state of at most four words, a lead, a step and a command of at most 60 characters, none with a full stop', () => {
    expect(Object.keys(MACHINE_SETUP_WORDS).length).toBe(15)
    for (const [id, w] of Object.entries(MACHINE_SETUP_WORDS)) {
      for (const t of [w.name, w.worksName, w.state, w.stateTimed?.replace('{time}', '10 min')]) {
        if (t === undefined) continue
        expect(lineProblem(t), id + ': ' + t).toBeNull()
        expect(words(t), id + ': ' + t).toBeLessThanOrEqual(4)
      }
      if (w.hover) expect(w.hover.endsWith('.'), id + ' hover').toBe(false)
      for (const p of w.places ?? []) {
        for (const t of [p.lead, ...(p.path ?? []), p.command]) if (t !== undefined) expect(lineProblem(t), id + ': ' + t).toBeNull()
        expect(!!p.path !== (p.command !== undefined), id + ': a place is a path or a command').toBe(true)
      }
      // A need that has a row says its state and its place; one that is only named in Works has neither.
      expect(w.state !== undefined, id).toBe((w.places?.length ?? 0) > 0)
    }
    expect(Object.isFrozen(MACHINE_SETUP_WORDS)).toBe(true)
    for (const w of Object.values(MACHINE_SETUP_WORDS)) expect(Object.isFrozen(w), w.name).toBe(true)
  })

  it('a sleep says its time as the Check kept it, in whole minutes or hours, and no state names what happens to a session', () => {
    expect(sleepTimeText(600)).toBe('10 min')
    expect(sleepTimeText(7200)).toBe('2 h')
    expect(sleepTimeText(45)).toBe('45 s')
    const states = Object.values(MACHINE_SETUP_WORDS).flatMap((w) => [w.state, w.stateTimed]).filter((t): t is string => t !== undefined).join(' | ')
    expect(states).not.toMatch(/session|\bstops\b|\bends\b|\blose|\blost\b/i)
    expect(MACHINE_SETUP_WORDS['windows.stay-awake'].stateTimed).toBe('Sleeps after {time}')
    // A Mac's sleep timer is not when it sleeps (review of stage 8, MINOR 1): its row carries no time.
    expect(MACHINE_SETUP_WORDS['mac.stay-awake'].stateTimed).toBeUndefined()
    // A Linux row names logind's own term and no verb: the Check reads suspend and power off as one state (review of stage 8, MINOR 2).
    expect(MACHINE_SETUP_WORDS['linux.stay-awake'].state).toBe('Idle action on')
    expect(MACHINE_SETUP_WORDS['linux.stay-awake'].stateTimed).toBe('Idle action: {time}')
  })

  it('every action is one to three words', () => {
    const actions = [
      ...MACHINE_REASON_CODES.map((c) => MACHINE_REASON_WORDS[c].action).filter((a): a is string => a !== undefined),
      ...Object.values(MACHINE_ACTIONS),
    ]
    expect(actions.length).toBeGreaterThan(10)
    for (const a of actions) {
      expect(lineProblem(a), a).toBeNull()
      expect(words(a), a).toBeGreaterThanOrEqual(1)
      expect(words(a), a).toBeLessThanOrEqual(3)
    }
  })

  it('section 3.4\'s words table obeys it too: states, contexts, rows, notices and the questions', () => {
    const lines: string[] = [
      ...Object.values(HELPER_STATE_WORDS),
      ...Object.values(MACHINE_STATE_WORDS),
      ...MACHINE_CONTEXT_WORDS,
      ...Object.values(MACHINE_WORDS).filter((v): v is string => typeof v === 'string'),
      ...Object.values(MACHINE_WORDS.done),
      lastCheckLine('08:15'), checkedLine('yesterday'), seenLine('3 Dec'),
      accountsSignedInLine(1), accountsSignedInLine(2), accountsStaySignedInLine(1), accountsStaySignedInLine(2),
      endQuestion('A long machine name, 30 chars'), removeQuestion('A long machine name, 30 chars'), signOutQuestion('A long account name'),
    ]
    for (const l of lines) expect(lineProblem(l), l).toBeNull()
  })

  it('section 3.4\'s words are the plan\'s, and the approved mockup\'s where they differ', () => {
    expect(HELPER_STATE_WORDS).toEqual({ ready: 'Ready', 'not-installed': 'Not installed', starting: 'Starting', failed: 'Failed' })
    expect(MACHINE_CONTEXT_WORDS).toEqual(['All', 'Reachable', 'Needs Check', 'Unreachable'])
    // Step L0.1 (D4): the approved Accounts and Machines mockup v3 draws this
    // spot as the Software row "Last seen" and its time, with Check, where the
    // plan wrote "Last Check 08:15". The mockup's words win.
    expect(lastCheckLine('08:15')).toBe('Last seen 08:15')
    expect(checkedLine('yesterday')).toBe('Checked yesterday')
    expect(seenLine('3 Dec')).toBe('Seen 3 Dec')
    expect(accountsSignedInLine(2)).toBe('2 accounts signed in')
    expect(accountsSignedInLine(1)).toBe('1 account signed in')
    expect(accountsStaySignedInLine(2)).toBe('2 accounts stay signed in')
    expect(accountsStaySignedInLine(1)).toBe('1 account stays signed in')
    expect(endQuestion('pi')).toBe('End pi?')
    expect(removeQuestion('pi')).toBe('Remove pi?')
    expect(signOutQuestion('Work')).toBe('Sign out Work?')
    expect(MACHINE_WORDS.removeUnreachable).toBe('Unreachable: its helper stays there')
    expect(MACHINE_WORDS.noMachines).toBe('No other machines')
    expect(MACHINE_ACTIONS.keepIt).toBe('Keep it')
  })
})

describe('reasonDataText: a reason with no code, as data (D57)', () => {
  it('one line, no full stop at its end', () => {
    expect(reasonDataText('ssh: connect to host h port 22: Connection refused.\r\n')).toBe('ssh: connect to host h port 22: Connection refused')
    expect(reasonDataText('first line\nsecond\tline...')).toBe('first line second line')
    expect(reasonDataText(`a${String.fromCharCode(0x2028)}b${String.fromCharCode(7)}c`)).toBe('a b c')
    expect(reasonDataText(undefined)).toBe('')
    // Text from another machine cannot reorder itself: format characters go.
    expect(reasonDataText(`report${String.fromCharCode(0x202e)}fdp.exe`)).toBe('reportfdp.exe')
    expect(reasonDataText(`a${String.fromCharCode(0x200b)}b${String.fromCharCode(0x2066)}c`)).toBe('abc')
    expect(reasonDataText('   ')).toBe('')
  })

  it('is bounded, ends in an ellipsis when cut, and never cuts a character in two', () => {
    const long = reasonDataText('x'.repeat(MACHINE_REASON_DATA_MAX + 50))
    expect(long.length).toBeLessThanOrEqual(MACHINE_REASON_DATA_MAX)
    expect(long.endsWith(String.fromCharCode(0x2026))).toBe(true)
    const emoji = String.fromCodePoint(0x1f600)
    const pairs = reasonDataText(emoji.repeat(MACHINE_REASON_DATA_MAX))
    expect(pairs.length).toBeLessThanOrEqual(MACHINE_REASON_DATA_MAX)
    const body = pairs.slice(0, -1)
    const lastUnit = body.charCodeAt(body.length - 1)
    expect(lastUnit >= 0xd800 && lastUnit <= 0xdbff).toBe(false)
    expect(reasonDataText('y'.repeat(MACHINE_REASON_DATA_MAX))).toBe('y'.repeat(MACHINE_REASON_DATA_MAX))
  })
})
