# ADR-036: A machine is added by its address, with its own name and its own sign-in

- Status: Accepted (owner approval of the 2.1.3-beta.32 scope and of the
  build, "Dont worry just get on with it i trust your judgement", 2026-12-08;
  the owner approved the "Accounts and Machines" mockup v3 on the Agent
  Canvas the same day; planning #540, #535 and #551, plan v3.3 decisions D38
  to D41, D43, D54, D56 and D57). Built by lanes L5 (main), L6 (the Machines page) and
  L7 (signing an account in on a machine from the Accounts page), and step
  L5.5 (a key file and a password in Add); recorded by lane L10.
- Date: 2026-12-09
- Related: ADR-009 (adversarial review; the pass for this change is tabled to
  the round before stable, #320), ADR-029 and ADR-030 (remote sessions run
  through one session helper on every machine)

## Context

Up to 2.1.3-beta.31 a machine was added for remote sessions by choosing one
of the saved SSH configs. It took that config's label as its name, it signed
in through its configs (a key, or a password saved in a config), and a
machine no config reached could not be added.

## Decision

1. **The machine itself is added** (D38, D40). Add a machine takes an
   address (a host name or an IP address), a user, a port and a sign-in, Key
   file or Saved password, and a name. Saved SSH configs, inactive ones
   included, only fill that form (Fill from config); its list has one entry
   per user, address and port the configs reach.
2. **It looks before it writes** (D38, D40). A machine added already at that
   user, address and port answers as itself before any contact (Already
   added as its name, with Open). Otherwise the first connection runs the
   probe alone and writes nothing on the machine; on Linux and macOS a probe
   that reads the host key of a machine added already, with the same user,
   answers as that machine. Only then does the install question come, on a
   one-time token, and Add takes it as before.
3. **A machine is named after itself** (D39, D43). The probe reads the
   machine's own name (on Linux and macOS its local host name, `hostname` or
   `uname -n`; on Windows `COMPUTERNAME`), bounded and checked like any text
   from another machine. Rename keeps a name of the user's; an empty name
   gives the machine its own back; a Check never renames a machine the user
   named.
4. **Its own sign-in** (D41, D56). With Saved password, the password is typed
   in the Add panel, and the Connect request carries it from the app window
   to main, which gives it to the askpass as the user's answer for that
   machine (step L5.5); left empty, it is typed into ssh's own sign-in
   question. It is in no record, answer or log line, and Add keeps it in the
   app's credential store under the machine's id; a key keeps nothing. The
   askpass reads the machine's own password first, then its configs'.
   Remove deletes it. Where the credential store cannot be used, Saved
   password is refused before any contact and Key file still works. A
   machine added from a config before this change keeps signing in from its
   config.
5. **No config needed afterwards** (D41). A machine with no saved config runs
   its Check, the list of its sessions, End, Remove and a sign-in tab from its
   own record; for a machine reached with a key, an account's sign-in there
   uses a config made from the record (its user, address and port, the
   user's keys).
6. **Accounts sign in on a machine from the Accounts page** (D54). An
   account's Machines row, in its details, signs it in on a machine and
   counts the machines where it is signed in; a machine's bar lists the
   accounts signed in there, with Sign out.
7. **Every reason has a code** (D57). Main sends a code beside each sentence
   for the Machines page, and the page draws its words from one shared words
   file; text with no code (an ssh error, another machine's output) is drawn
   as plain text on one line, bounded.
8. **A key file of the machine's own** (D41, step L5.5). The Key side takes a
   key file's path, typed or picked with Browse; the record keeps the path,
   and every ssh to that machine through the session helper gets it from the
   one argv builder as `-i <path>` with `-o IdentitiesOnly=yes`. The app never
   opens the file. Empty, and every record from before this step: the
   user's own keys and agent. The usual SSH path does not use it (a saved
   config holds none, and that path builds its own ssh line), which ships as
   a known issue with its workaround: `IdentityFile` in the SSH
   configuration, or the key in the agent.

## Consequences

- A machine is added once, under its own name, whatever configs reach it, and
  it no longer depends on a config existing.
- A machine's name is text from that machine: it is bounded, and the install
  question shows the user, address and port beside it.
- The password a user types for a machine lives in the credential store, not
  in a config or the machine's record.
- Choosing a key file of the user's own for a machine, and typing its
  password, in Add a machine (lane L5.5, drawn in the approved Add panel)
  merged after the base this record describes; the second pass of the
  surface sweep added it, as decision 8 and the Connect request in
  decision 4.
- These paths touch the credential store and the SSH connection's sign-in,
  which are security-sensitive under ADR-009; in this beta line the passes
  are tabled to the round before stable (#320).
