## 2026-12-22 -- One TOML reader in place of three (#846, second of five pull requests)

The app read a Codex `config.toml` in three ways: the log folder's parser, a
line scan for the saved Windows sandbox, and a line scan that removes the entry
an older build added to the user's own file. There is now one reader,
`src/main/toml-statements.ts`. It gives each key and header with its full path,
text, decoded value, begin, end and line, the keys inside inline tables, and the
comments. It takes TOML 1.1 as the parser Codex locks reads it (the `toml` 0.9
and `toml_parser` crates, read from their source) and answers invalid, with the
line, for anything else. It refuses two things that parser takes: `{ a }` or
`{ a = }` in an inline table, which it takes at Codex 0.153.4 (at 0.179.0 it
refuses them too), and a dotted key that makes a table inside an element of an
array of tables from a later header above it (`[[a.b]]`, `[a]`, `b.x.c = 1`).
It has no new dependency and names no assistant.

Checked once against the toml-test suite 2.2.0 (TOML 1.1 list), outside the
repository: all 214 valid files read with the listed values, 461 of 467 invalid
ones refused. The other six are bytes that are not UTF-8: the reader takes a
string, so a caller that copies values out of a file (the next pull request
here) has to refuse such bytes itself.

What differs from before, on purpose:

- A file broken below its first table now names no extra log folder.
- The saved sandbox answers none for a file that cannot be loaded, and for a
  `sandbox` key nested deeper than the `windows` table. It is now read from an
  inline table over several lines and from an escaped value.
- The removal of the old entry finds its table by its path, so a header inside a
  string is left alone and one written another way is found. The tables under it
  (one is added when a tool is allowed for good) go with it. It keeps every
  other character: the comments after the entry and runs of blank lines
  elsewhere are no longer changed. A file it cannot read, or that is not UTF-8,
  is left as it is, and nothing is written when there is nothing to remove. The
  write itself is unchanged.

Lines (`git diff --numstat` on `src/`, less the changelog and the guide): 485 in,
231 out, 254 up, where about 35 up was expected. The reader is the difference
(335 lines of code): every value decoded, numbers and dates included, and the
rules for what may be set twice or extended, without which it would take files
the program refuses to load.

Left for later pull requests of this work: the settings part of the session
contract, and the merge that brings a user's own settings into an account.

ADR-009 note: no path on the list. The one place that edits the user's own
`config.toml` finds its entry, and the tables under it, by the new reader and
writes as before. For the pass before stable: a table of the user's own under
the entry's name; a header or a key that looks like ours inside a string or an
inline table; a table written quoted, dotted or spaced; a file whose bytes are
not the text the reader is given; a file the reader takes that the program
refuses.
