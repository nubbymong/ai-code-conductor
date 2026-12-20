## 2026-12-19 -- REACH41 PR 1: say what SSH really said (2.1.3-beta.42, lane REACH41)

How far a connection to a machine got, read once, from ssh's own words, so that every later part of the
lane (the title bar, the tab, the machine's card) says the same thing. This PR builds the reading, measures
what ssh says on the three systems the app runs on, and fixes the two places where the old reading was
wrong. No word is put on screen yet (the mockup decides the words; they wait for PR 7).

### What was built

- `src/shared/machine-reach.ts`: the closed list. Not final (tried again): `name`, `silent`, `refused`,
  `ping` (PR 6 only), `lost`. Final: `sign-in`, `host-key`, `this-pc`. `helper` is final only at the third in a
  row, which the one owner of the tries counts (PR 2); `reachOf` never gives it. The words of the four a person
  reads (Name not found, No answer, SSH refused, Ping only) sit beside it for later; `lost` has none.
- `reachOf` in `src/main/remote-helper/ssh-exec.ts`: one reading of an exec's end. Only ssh's own words before
  the colon say what kind of line it is; the reason after the colon is the system's, so a reason this does not
  know is `lost`, never a guess. A jump host's forwarding failure is `lost`, never `refused`, and so is a
  connection that closed with no peer address (port 65535: a ProxyCommand's pipe), except for these lines of
  ssh's own, which are still read first, as anywhere: its own-configuration and host key lines (final), its
  connect, name and banner time-out lines (a program that is ssh, a jump host or ssh -W, says them) and a
  refused sign-in in ssh's own form (`user@host: Permission denied (methods)`, final). A jump's own closed or
  reset connection is not among them: it is lost. A proxy program's
  own Permission denied (nc, sh) is lost. The app's own time-out is `silent` only when no standard output came
  from the machine (runScript's stdout empty, no byte on the bridge's stream); after the machine printed
  something there it is `lost`, in the same words. A login banner arrives on standard error and is not read, so
  a machine that showed its banner and then hung still reads `silent`. `sshFailure` and `isFinalSshFailure` read off
  it and say the same sentences as before, but for the lines listed under "The sentences that change". The two
  regexes they each kept are gone. `openScriptStream`'s failure carries the state beside its words (`reach`),
  and `listKept`'s failure carries it as `how`.
- `src/main/remote-helper/route.ts`: a record whose last Check only did not reach its machine
  (`check.unreachable === true`) no longer stops a tab, whatever helper is there. Every other failed Check still
  stops it. Three tests that pinned the old answer changed in that commit, each named in its message.
- `tabLinkStore` and the header dot: one reading beside a tab's link for a start that started nothing, cleared
  by the tab's next start. A refusal main makes is a ring, never green. It is read from three things main says:
  `started: false`, a route note for a reason that started nothing, and the flow state pushed with `nothing: true`
  (every start through the helper that main refuses pushes it, a kept tab's included, which has no route note).
  A tab that waits for its machine's helper update carries that flow state too; its link is attaching, so it
  stays grey, and its next start clears the reading. Red (the machine was not reached) is built in the store and
  the dot; PR 3 gave it its producer (see the known gap, now closed).
- The probe (`tests/live/remote-host-facts.mjs` `reach <scenario>` and `ping`, steps F23 and F24 in the three
  host-facts jobs of `ci.yml`, and a new macOS job). It runs only on GitHub's own runners. Every address it
  uses is the runner's own or one reserved for documentation (192.0.2.x, nosuch.invalid, 2001:db8::), and
  everything it makes (a listener, a route, a firewall rule, a network namespace, an sshd) is the runner's own
  and removed at the step's end.

### The sentences that change

The sentence is now read off the state, not off the text, so these changed with the reading. Of the 40 measured
rows in the test, 4 changed: the two Permission denied rows below and the macOS and Linux jump rows. The other 36
say what they said before. For the texts that were not measured, the last bullet gives the rule by which the
sentence changed.

- `ssh: connect to host X port N: Permission denied` is this computer's own firewall or a route it forbids
  (Windows' firewall block, Linux's prohibit route; both measured below). It read as a refused sign-in and
  as FINAL, so no try followed. It is `silent` now, "it did not answer", and tried again. Measured.
- A jump host reached while the machine behind it is not (a forwarding line, then a closed banner), whatever
  reason the forwarding line gives, is `lost` and says "ssh could not connect to it". It said "it refused the
  connection" for a refused forwarding (the macOS and Linux rows below, measured), "it did not answer" for a
  timed-out or no-route one and "its host name was not found" for one that could not name the machine behind
  it (not measured). The Windows jump row ("administratively prohibited") said the generic sentence already.
- A connection through the user's own ProxyCommand that closed with no peer address (`Connection closed by
  UNKNOWN port 65535`) is `lost` and says "ssh could not connect to it", whatever words the program said first:
  they are the program's, not ssh's. It said the sentence of the program's own words (refused, timed out, name
  not known) and read as refused; a program saying Permission denied (nc refused a connect, sh not allowed to
  run it) read as a refused sign-in and as FINAL, so no try followed. These lines of ssh's own are still read
  first, here as anywhere (a program that is ssh itself, a jump host or ssh -W, says them): its own
  configuration lines (`this-pc`) and its host key lines (`host-key`), both final; its connect, name and banner
  time-out lines (refused, silent, name), none final; and a refused sign-in in ssh's own form (`user@host:
  Permission denied (methods).`, the user name as it is with a space in it too, or older ssh's without the user
  and the host), the sign-in and final, a jump host's included. A jump's own closed or reset connection
  (`Connection closed by 192.0.2.9 port 22`, `kex_exchange_identification: read: Connection reset by peer`) is
  not among them: with the no-peer line after it, it is lost. Not measured: the runners have no proxy program
  of the user's; the rows in the test are ssh's known words.
- Any other text that names a time-out, a refusal, no route, a network that is unreachable or a name not known,
  and is not on ssh's own connect line, name line or banner time-out line, says the generic "ssh could not
  connect to it". One of those words anywhere in the text used to pick the sentence ("it did not answer", "it
  refused the connection", "its host name was not found"). Examples, none measured: `Read from remote host X:
  Connection timed out` (a read that timed out after the sign-in), `ssh_dispatch_run_fatal: Connection to X port N:
  Connection timed out` (a key exchange that stalls after the connection is made) and `client_loop: send
  disconnect: Connection timed out`; each is `lost`. Checked old against new over a list of ssh's lines: a text
  with none of those words says what it said before, but for the Permission denied texts above.

The unit test (`machine-reach.test.ts`) pins each of these. The plan allowed only the first to change; the others
came with reading the state off ssh's own words and keeping one reading, so that a start, a look and a
Check cannot read one text two ways. Restoring the old sentence for them would bring back a second reading of
the text beside the state; if the old words are wanted, that is a change of its own.

### What ssh says, measured (probe F23, GitHub runners, exact stderr)

Runs: 50554616464 (first), 50556228385 (second, after the linux sshd step and the link cuts were mended).
ssh versions: macOS OpenSSH_9.9p2 LibreSSL 3.3.6; Linux OpenSSH_10.2p1 Ubuntu-2ubuntu3.8; Windows
OpenSSH_for_Windows_9.5p2 LibreSSL 3.8.2 (x64 and Arm alike). All exit 255 (a cut link after the sign-in on Linux and Windows too).
`R` marks the state it reads as. The trailing CR LF of each line is left out.

- name (nosuch.invalid): macOS `ssh: Could not resolve hostname nosuch.invalid: nodename nor servname provided,
  or not known`; Linux `...: Name or service not known`; Windows `...: No such host is known. ` (a space
  before the end). R name. 11 to 137 ms (Linux 11 to 25, macOS 36 to 50, Windows 62 to 74, Windows on Arm 112 to 137).
- closed (a port nothing listens on): macOS and Linux `ssh: connect to host 127.0.0.1 port P: Connection
  refused` (9 to 21 ms); Windows `banner exchange: Connection to UNKNOWN port -1: Connection refused` (2 s, no
  host and no port). R refused.
- silent (192.0.2.1, nothing answers): macOS `ssh: connect to host 192.0.2.1 port 22: Operation timed out`;
  Linux and Windows `...: Connection timed out`. 8 s (the probe's own limit). R silent.
- accept-close (a listener that accepts and closes): `Connection closed by 127.0.0.1 port P` on all three.
  R refused, sentence "ssh could not connect to it".
- accept-reset: macOS and Linux `kex_exchange_identification: read: Connection reset by peer` then
  `Connection reset by 127.0.0.1 port P`; Windows only `Connection reset by 127.0.0.1 port P`. R refused.
- accept-silent (accepts, says nothing): `Connection timed out during banner exchange` then `Connection to
  127.0.0.1 port P timed out` on all three. 8 s. R silent.
- a route the runner's own table refuses: macOS reject and Linux unreachable `ssh: connect to host 192.0.2.40
  port 22: No route to host` (8 to 20 ms); macOS blackhole `...: Operation timed out` (8 s); Linux prohibit
  `ssh: connect to host 192.0.2.41 port 22: Permission denied` (8 to 10 ms). R silent.
- a firewall rule of the runner's own: Linux drop `...: Connection timed out`, reject `...: No route to host`;
  Windows block `ssh: connect to host 192.0.2.42 port 22: Permission denied` (43 to 64 ms on x64, 96 to 102 ms on Arm). R silent.
- no network (Linux namespace with no route): `ssh: connect to host 192.0.2.1 port 22: Network is
  unreachable`. R silent.
- an address on the runner's own subnet that no one holds (192.0.2.77): macOS `Operation timed out`, Linux `No
  route to host` (3 s: ARP failed). R silent.
- wrong key (the runner's own sshd): `runner@127.0.0.1: Permission denied (publickey).`; Linux
  `...(publickey,keyboard-interactive).`; Windows `aicc-std@127.0.0.1: Permission denied (publickey).`. R
  sign-in, final.
- jump host whose machine behind it is not reached: macOS and Linux `channel 0: open failed: connect failed:
  Connection refused`, `stdio forwarding failed`, `Connection closed by UNKNOWN port 65535`; Windows `channel 0:
  open failed: administratively prohibited: open failed` and the same two lines. R lost.
- link cut after the sign-in: macOS and Linux `Connection to 127.0.0.1 closed by remote host.` (5 s); Windows
  `client_loop: send disconnect: Connection reset` (40 s); Linux link made silent `Timeout, server 127.0.0.1 not
  responding.` (59 to 60 s). R lost.
- Windows on Arm (run 50556228385): the same OpenSSH for Windows as x64 and the same words for every row above
  but one: a listener that accepts and resets says `kex_exchange_identification: read: Unknown error` and
  `banner exchange: Connection to 127.0.0.1 port P: Unknown error`. ssh's own words on the first line say the
  connection was made and cut short, so R refused (a2c3e039c: they outrank a connect line whose reason is not
  known). The run after (50560750423) read the same Arm leg as `kex_exchange_identification: read: Connection
  reset` and `Connection reset by 127.0.0.1 port P`: the words of that line vary from run to run, and both read
  refused.

### What ping says (probe F24; the part PR 6 needs)

- macOS: `ping -c 1 -W 3 HOST`. Its -W is MILLISECONDS there (3 ms), so a silent address answered in 1 s with
  "100.0% packet loss", exit 2. PR 6 must pass -W 3000 on macOS. `::1` and `2001:db8::1` exit 68 `ping:
  cannot resolve ...: Unknown host` (macOS ping takes no IPv6 address, ping6 does). A refused route:
  `ping: sendto: No route to host`, exit 2. The runner's own address, localhost: exit 0.
- Windows: `ping.exe -n 1 -w 3000 HOST` (milliseconds): silent 192.0.2.1 exit 1 in 2.6 to 2.9 s `Request timed out.`
  and "100% loss"; `2001:db8::1` exit 1 in 21 to 44 ms `PING: transmit failed. General failure.`; localhost and the
  runner's own address exit 0 with `TTL=128`. No route can be made that the runner's own router refuses.
- Linux: `ping -c 1 -W 3 HOST` (-W is seconds there): silent 192.0.2.1 exit 1 in 3.0 s, "100% packet loss"; `::1`
  and the runner's own address exit 0 (`ttl=64`); `2001:db8::1` exit 2 `ping: connect: Network is unreachable`;
  a route the runner's own table refuses (192.0.2.30) exit 2 `ping: connect: No route to host`.
- os.networkInterfaces(), 100 calls, over the runs named: 2.2 to 3.5 ms on Linux (2 interfaces), 2.4 to 2.7 ms on
  macOS (6 interfaces), 99 to 167 ms on Windows x64 and 196 to 211 ms on Windows on Arm (3 interfaces).

### ADR-009 note (adversarial review not run by the author)

The change touches the start path: `route.ts` loosens a rule (a record whose last Check only did not reach
its machine no longer stops a tab). It adds no IPC channel, no preload surface and no process argument. The
attack to try: a record whose Check failed for ANOTHER reason (a wrong hash, a refused launcher, a changed host
key) reading as out of reach, and so starting. The flag it relies on is set in `machines.ts` only when the exec
was not stopped before ssh started and the failure is not final (`!r.notStarted && !isFinalSshFailure(r)`), and
`route-unreachable-check.test.ts` holds that any failed Check whose flag is not exactly `true` still stops the
tab, a wrong hash and a refused launcher included. The other loosening is `Permission denied` on a connect line
no longer being final: it can only make the app try again, never start anything the machine did not answer.
The two readings added after the first review (a connection closed with no peer address, and the app's own
time-out after the machine had said something) give `lost`, which is never final, so neither can stop or start
a tab, but for these lines of ssh's own, which the first still reads first, as anywhere: its connect, name and
banner time-out lines (a program that is ssh itself, a jump host or ssh -W, says them), none final, and three
that are final: a host key that is not the known one, a bad line in its own configuration, and a refused
sign-in in ssh's own form, a jump host's included. A jump's own closed or reset connection is not among them:
it is lost. A jump host whose key is unknown or changed therefore
stops a tab, as before. A proxy program's own Permission denied (nc, sh) is `lost` and no longer a
refused sign-in that stops the tries. The window now also reads the existing flow-state push (`nothing: true`) for the header dot: no
channel, field or preload surface is added, and it only ever draws a ring.

### Known gap (closed by PR 3, same beta), and what is left for the later parts of the lane

- A start that fails in main at the hold reached the window only as a note in the tab and an exit 1: the spawn
  had already answered as started and a started flow state was pushed, so its dot was as it was (green). That
  held for BOTH kinds of failure there, and neither was built in PR 1: a machine that was not reached (it did not
  answer: the dot should be red), and one that answered and refused at the hold (a helper file that fails its
  hash check, a launcher that refused, a refused sign-in, an account folder that cannot be used, a holder that
  did not start: the dot should be a ring). Both need main's own report of how the start ended (PR 3: it comes
  from session.ts's `failWith`, a file the lane beside this one is changing, so PR 1 does not touch it). PR 3
  delivers the dot for both kinds, in the same beta as PR 2, so it is whole by the release. In this PR the store
  and the dot are built and tested for red and for the ring; what has a producer is a refusal that main or the
  route says before it connects (`started: false`, a route note, the flow state pushed with `nothing: true`, a
  kept tab's included), which reads as a ring.
- Not in this PR: the one owner of the tries and the third-in-a-row `helper` (PR 2), main's report (PR 3), the
  words on screen (PR 7), ping as a second look (PR 6).
