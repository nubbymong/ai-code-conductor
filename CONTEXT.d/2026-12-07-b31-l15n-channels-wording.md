## 2026-12-07 -- beta.31 lane L15n: two wording fixes after the channels review (planning #544, part 1)

Premise: the independent review of lane L15s (branch tip 0a5c736ae) found two words-only
NITs. Authority as for lane L15: the owner approved the beta.31 scope on 2026-12-07 and asked
for #544 to be in beta.31 ("I need that feature fixed asap so it has to be in beta 31"). Base
fb68cbc16 (2.1.3-beta.30); the lane stacks on L15s. Words only: the refine and every rule value
are unchanged.

### What changed

- pty-handlers.ts:497, the pty:spawn schema's message. It listed what the rule refuses and left
  out three kinds the shared rule refuses through the same refine (extra-args.ts, the
  option-name check, the short-option check and the word-starts-with-@ check). The message now
  also says: an option name that is not letters, digits and hyphens (such as --_x), a short
  option that is not a single letter (such as -dv), a word that starts with @.
- extra-args-guard.test.ts, the MESSAGE pin: the same words; the message loop now also feeds
  --_x, -dv and @x (three more values, each refused with the full message).
- SessionDialog.tsx, the Extra CLI arguments hint: it wrote server:name and
  plugin:name@marketplace; every other surface (the Feature Guide text, the tip, the schema
  message, the rule's own messages) writes server:<name> and plugin:<name>@<marketplace>. The
  hint now does too (JSX entities, so the brackets render as text).
- the session dialog's extra-arguments test (the hint pin): it reads the same notation.

### Mutants (each restored after its run; every pin red without its words)

- Message, old words restored: red (14 of the message loop). Each kind's words dropped on its
  own (the @ words, the short-option words, the option-name words): red each.
- Rule mutants for the three new loop values: the option-name check disabled turns the --_x
  value red; the short-option check disabled turns the -dv value red (and the existing -cp and
  -r=... values); the @ check disabled turns the @x value red (and the existing @home value).
- Hint: the old notation restored, and only the plugin shape restored: the hint pin red each.

ADR-009 note for #320: pty-handlers.ts is on the IPC path; this lane changed only the words of
one refine message there, and the refine itself is unchanged, so no attack surface moved.
SessionDialog.tsx is renderer text only. No CI run: words only; the changelog is the cut's.
