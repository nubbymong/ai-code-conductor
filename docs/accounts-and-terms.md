# Your accounts and the providers' terms

AI Dev Conductor runs Claude Code and Codex, the programs you installed, with your own accounts, on your computer and on machines you add. This page is our understanding, not legal advice, and neither Anthropic nor OpenAI has reviewed or approved it.

## What the app does
- **The app does not alter the programs.** It starts them with its own settings. An account you add gets most of your settings, never those that decide who signs in.
- **You sign in with the provider.** Claude Code's sign-in is `claude auth login` or `/login`; Codex's is `codex login`. An OpenAI API key typed in the app goes to Codex; the app does not store it.
- **Private windows.** With Chrome, Edge, Brave or Firefox as your default browser, most sign-in links the app opens go to a private window (not yet tried on a Mac). Claude Code and Codex may open your normal browser themselves.
- **The programs keep their own sign-ins,** in a folder for each account. On Windows and Linux, your Primary Claude account (this computer's own sign-in) is also kept in Claude Code's usual place; while both are the same account, the app keeps the two in step. If this computer is a Mac, Claude Code uses the Keychain, and the app runs one Claude account here.
- **Accounts are kept apart.** A session starts on the account you chose, or not at all; one in a container uses the sign-in kept there. On this computer, an API key in the app's own environment, such as `ANTHROPIC_API_KEY`, does not sign in a session on one of your accounts. Keys your settings or shell profile set here still apply to your Primary account, as outside the app, but not to one you added.
- **On another machine, you sign in there,** or use a setup token for a Claude account (a preview). Claude Code's own command, `claude setup-token`, makes it, and it lasts a year. The app keeps it encrypted on this computer, hands it to Claude Code on the machines you tick, in the session's environment, and uses it for no request of its own. It sends no other Claude or Codex sign-in to your machines.
- **claude.ai and chatgpt.com.** A sign-in to them in the app stays in its built-in browser on your computer, kept apart for each account. With single sign-on, you sign in to claude.ai in your own Chrome or Edge, in a separate temporary profile, and that session moves into the app.
- **Usage limits.** Where Claude Code keeps its sign-in in a file, the app asks Anthropic for your limits with that sign-in, under the app's own name. On a machine you add, it asks Claude Code there. For Codex, it reads what Codex reports.
- **Nothing comes to us.** We run no service, and the app has no telemetry of its own. [PRIVACY.md](../PRIVACY.md) lists every network request it makes.

## How we read the terms
- Each person uses their own account, or a key they are allowed to use, and the provider bills its owner. The app does not sell or share usage, and moves no session to another account by itself.
- Signing in to Claude or ChatGPT happens on the providers' pages, on pages they send you to, or in their programs.
- Your use of Claude Code and Codex stays under your agreement with Anthropic or OpenAI. Having several accounts in the app does not change what each plan allows.

Pages we read: [Claude Code, legal and compliance](https://code.claude.com/docs/en/legal-and-compliance), [Codex, authentication](https://learn.chatgpt.com/docs/auth). Last read: 1 January 2027.

If you think we have read something wrong, open an issue.
