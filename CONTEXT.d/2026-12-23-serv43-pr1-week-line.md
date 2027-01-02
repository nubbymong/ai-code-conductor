## 2026-12-23 -- Services: Open logs folder is a button, and the week is one line (#850)

- First of the Services page as the owner approved it. The head has a button,
  Open logs folder; the dots menu has Copy report alone. The head is one column
  wide, so the note of what a press did now stands just under it, over the
  content, at the right: it covers no control of the head and takes no press,
  and a failure's reason is written under its words (two lines at the most), on
  show for six seconds (it was a hover title).
- Advanced is one column. The second column, its Freezes today and This week
  tables, their styles and the panel's move for the wider view are gone. In
  their place one line, This week, on every build: Times and Length of the last
  seven days' freezes, and Copy (the week's rows, then each of today's freezes
  with its report). Nothing on the page says where the tables went; the
  changelog and the guide say it once.
- Main reads the freeze files on every build now; only a beta raises a cause.
  The snapshot carries weekTotal once the files are read, and null when a
  freeze file could not be read (the line shows a dash). The total counts every
  freeze of the seven days, not the eight rows, and no hour of a hot process.
- Slow, for either of its reasons, opens Advanced with the line brought into
  view and focused once, and kept in view while the cards above it arrive, until
  the user presses, types or scrolls in the panel. A raised cause is marked seen
  only while the line stands whole inside the panel's box (the causes of the week
  it stands for): not in Simple, and not below the fold. One ask for the line
  replaces the two asks. A freeze sent to the window no longer carries its
  in-flight line or a short form; nothing read them.
- The feature map has a Services layer; the new button and the line's Copy are
  on it, and its count of Services sites not yet mapped went down.
- Left for PR 2 of this ticket: the standing tray, one card per machine, the
  wider one-column panel and the rest of the approved page.
