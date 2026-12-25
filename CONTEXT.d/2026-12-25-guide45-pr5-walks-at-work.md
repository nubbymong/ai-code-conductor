## 2026-12-25 -- GUIDE45: walks with assistants at work and with things outside the window

**What landed.** Walks of the two assistants side by side, of each one
reviewing the other's changes, of the GitHub panel, of the Copilot credits
figure, of a web page in a session, of Excalidraw and of Snap, recorded from
the built app on the hosted runners.

- GitHub's answers on the runner come from a small stand-in that the run makes
  itself: a certificate, the name `api.github.com` pointed at this machine and a
  server, all gone with the run. The app's address of GitHub is unchanged, no
  safety switch is turned off, and no door for tests is in the app. The file
  refuses to run anywhere but on a hosted runner, and a test holds that.
- The assistants and review walks use the recorder's sample command line
  programs. One made-up turn, an assistant asked to have the other review its
  changes, is written into the stage's own copies of them, and the review
  walk's second session takes up a conversation from the sample data, so it
  has something on screen.
- Everything on screen is made up: the person, the repository, the pull
  request, the checks, the reviews, the usage figures and the findings.

**What the recorder learned.** A session's web page and Snap's page are pages
of their own, each photographed where the screen has it and read for private
text like the window's. A walk may wait for words on a web page, give its
pointer and keys to Snap's page, and start the app at the screen's own scale
(Snap's page cannot be matched to a display under a forced scale). The web page
shown is a made-up shop served inside the run.

**What the pictures leave out.** The credits walk's status line leaves off the
reset times and the cost, token, changed-line and duration figures, so the
Copilot figure has room. Snap takes the session's own test output, not a
drawing in a window of its own.

**Not finished.** The dynamic workflows walk stays without steps until a session
card counts the agents.

**ADR-009 note.** Touches scripts that only run on a hosted runner: a stand-in
for `api.github.com` that writes the machine's hosts file and trusts a
certificate made in the run, a hook that sets the runner's screen size for the
Snap walk, a web server on the runner's own addresses, and hooks that write
into the recorder's own stage.
An attacker should try to make the stand-in run on a person's computer (a set of
environment variables alone must not be enough), to find a key or certificate
left in the artifacts, and to find a real address, account or repository in a
recorded picture.

**Left for later pull requests.** The guide's page; accepting a run's packs into
the build; the walks of the other groups; the answers and the app's own
knowledge.

## Lines for the beta.45 entry

- What is new: nothing yet. No screen a user sees has changed.
- App knowledge, tips, README: nothing is made untrue by this change.
