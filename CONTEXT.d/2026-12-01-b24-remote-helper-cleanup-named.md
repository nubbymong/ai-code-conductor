## 2026-12-01 -- A Check names the earlier session helper copies it removes, and spares any a kept session uses

aicc_planning#442, for 2.1.3-beta.24. The owner, 2026-11-26: "This needs to not be something that
happens silently in the final version", and "connections may need passwords. You can't guarantee
they will all be connected."

- **Before.** Since 2.1.3-beta.19 a Check's `sweep` removed the earlier builds' helper folders
  (`~/.aicc/<did>/helper/<version>-<hash12>/`) only while the store held no holder's record at all,
  and said so in one log line with a count. The Check's answer said nothing, and any one held
  session (a plain SSH tab's included) kept every earlier folder.
- **Now, per folder** (`scripts.ts` SWEEP_EARLIER_HELPERS). A kept session's CLI runs the helper by
  the path its launch wrote into its own folder (`sessions/<sid>/`: settings.json with the status
  line and nine hooks, mcp.json with the Conductor's tools, and the clipboard stand-in's scripts).
  So an earlier folder stays while the folder of any session whose holder has a record names it
  (`grep -r -F` for `/helper/<folder>/`; any answer but "not there", a missing session folder
  included, keeps it), and every other earlier folder goes at that Check. A store that does not
  read, a record being written, or a record of another name keeps them all. A folder goes only
  when its name passes the helper folder pattern (`grep -E -x`, the ERE twin of HELPER_FOLDER_RE,
  pinned equal on samples), it is a real folder, and it holds only its `aicc-helper`; never this
  build's folder, a staging folder or a link, and nothing outside `helper/`. Nothing is read or
  removed at all unless `helper/` itself is a private real folder of the user's (`pv`, the check
  the install already makes), so a `helper/` swapped for a link cannot steer the deletes
  elsewhere. The script prints each removed folder with its file's size, and each kept one.
- **Named.** The Check's answer adds "Removed N earlier copies of the session helper there
  (1.2 MB)." and "Kept N earlier copies that a session kept there may still use; a Check after
  that session ends removes them.", also when the Check then fails (Claude Code not found) or the
  link drops after the removal and before the script's end line. The
  app log has one line per removed or kept folder. The app reads those words strictly: a folder
  is named only when it passes HELPER_FOLDER_RE and its size is plain digits; anything else is
  counted in one log line, and nothing read is used again on the machine. A last line with no
  line end after it is not read (it may be cut inside a word, and 2600 bytes would read as 26):
  `ssh-exec.ts` readScriptLines is now the one reader of a script's key lines, which
  readScriptResult and the sweep both use.
- **Only on a connection the user started.** The clean-up stays inside the Check's own `sweep`
  exec (which already removed gone sessions' folders), with BatchMode on: no new exec, no
  password prompt, no background run. Add never sweeps (a new device folder has no earlier copy);
  the start-up list never removes a helper folder; Remove still takes the whole device folder. A
  machine not reached keeps its earlier copies until its next Check, and nothing reports that.
- **Remote parity.** This build installs the helper on Linux machines only (Add refuses macOS
  and Windows hosts; a probe that answers otherwise stops a Check before any install or sweep),
  so the clean-up is Linux's. Tests pin that a Check whose probe answers as macOS, as a Windows
  host with Git Bash, or with no /bin/sh, installs and sweeps nothing and claims no removal.
- **Check asks no question** before it installs in this build, so there is no question to name
  the removal in; its answer names it.
- **No recovery needed.** The earlier rule only ever removed folders while no session was held,
  so no kept session lost its helper; folders it left behind go, named, at the next Check.
- **Tests.** `machines.test.ts` (the update case pin rewritten on purpose, plus each launch file
  alone keeping its folder, the keep-all cases, a failing Check, strict reading, sizes, Add, and
  macOS and Windows hosts), `session-folders-6.3.test.ts` (the script text pin, updated on
  purpose), `fake-ssh.ts` DeviceTree (models the per-folder rule from the script text), and
  `sweep-earlier-helpers-sh.test.ts`, the sweep on a real /bin/sh with files written by the
  Claude package's own launch (CI and VM only). On a real sh it also covers what keeps every
  folder (a held session's missing folder, a store that is a file, a record being written), a
  folder named only by the clipboard stand-in in `bin/`, and a `helper/` that is a link. The live
  device test's update case expects the new log lines and answer. `ssh-exec.test.ts` covers the
  shared reader, and `machines.test.ts` the cut-short line and the size wording's boundaries.
- **Review round.** The first real-sh case compared sorted words with an unsorted list and would
  have failed on its first CI run; `ls -A` lists in its own order, so both sides are sorted now.
  `docs/remote/helper-threat-model.md` still stated the old all-or-nothing rule and now states
  this one.
- **User-facing text.** `app-knowledge.ts` (Remote sessions paragraph) says what Check removes
  and keeps and that only a Check or Remove removes earlier copies. No tip describes what Check
  removes, so `tips-library.ts` is unchanged.
