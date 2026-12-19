#!/bin/sh
# Probe of lane MACP41 (issue #813), part 1: what ONE process context on a Mac
# can do with the general pasteboard. Run by b41-mac-paste.live.ts and
# b41-mac-desktop.sh on a GitHub-hosted Mac, never on a person's Mac: it
# overwrites the pasteboard.
#
#   sh b41-mac-context.sh <label> <probe folder> <own empty folder>
#
# The probe folder holds pb (b41-mac-pasteboard.rs), pic.png, pic.tiff and
# pic.jpg. Every line is "@@<label> <name>: <what>".
set -u
L=$1; B=$2; W=$3
mkdir -p "$W"
say() { printf '@@%s %s: %s\n' "$L" "$1" "$2"; }
# Nothing here may wait for a dialog nobody sees.
t() { s=$1; shift; perl -e 'alarm shift; exec @ARGV' "$s" "$@"; }
one() { tr '\n' ' ' | cut -c1-900; }
same() { if [ ! -s "$2" ]; then echo none; elif cmp -s "$1" "$2"; then echo same; else echo "differs ($(wc -c < "$2" | tr -d ' ') bytes, begins $(head -c 8 "$2" | od -An -tx1 | tr -d ' \n'))"; fi; }
PNGF=$(printf '\302\253class PNGf\302\273')
# As Claude Code reads it: the program by its full path, the clipboard as PNGf.
as_read() { rm -f "$2"; t 20 /usr/bin/osascript -e "set d to (the clipboard as $PNGF)" -e "set f to open for access (POSIX file \"$2\") with write permission" -e "set eof f to 0" -e "write d to f" -e "close access f" 2>&1 | one; }
get() { rm -f "$2"; t 20 "$B/pb" get "$1" "$2" 2>&1 | one; }
state() { # name: what each reader gets now, against the PNG and the TIFF put there
  say "$1, osascript PNGf" "$(as_read x "$W/r1.png")-> $(same "$B/pic.png" "$W/r1.png")"
  say "$1, NSPasteboard public.png" "$(get public.png "$W/r2.png")-> $(same "$B/pic.png" "$W/r2.png")"
  say "$1, NSPasteboard public.tiff" "$(get public.tiff "$W/r3.tiff")-> $(same "$B/pic.tiff" "$W/r3.tiff")"
}
say who "$(id -un) uid $(id -u); pid $$ parent $PPID ($(ps -o comm= -p "$PPID" 2>/dev/null)); session $(ps -o sess= -p $$ 2>/dev/null); tty $(ps -o tty= -p $$ 2>/dev/null)"
say manager "$(launchctl managername 2>&1 | one)$(launchctl manageruid 2>&1 | one)$(launchctl managerpid 2>&1 | one)"
say console "$(stat -f%Su /dev/console)"
say "ssh connections to this account" "$(pgrep -u "$(id -u)" -f 'sshd' 2>/dev/null | wc -l | tr -d ' ')"
say sense "$(t 30 "$B/pb" sense 2>&1 | cut -c1-6000)"
say info "$(t 20 "$B/pb" info 2>&1 | one)"
say "put PNG" "$(t 20 "$B/pb" put "public.png=$B/pic.png" 2>&1 | one)"
state "after the PNG alone"
say "clipboard info" "$(t 20 /usr/bin/osascript -e 'clipboard info' 2>&1 | one)"
say "put PNG and TIFF" "$(t 20 "$B/pb" put "public.png=$B/pic.png" "public.tiff=$B/pic.tiff" 2>&1 | one)"
state "after PNG and TIFF"
say "put PNG, this computer only" "$(t 20 "$B/pb" put --host-only "public.png=$B/pic.png" 2>&1 | one)"
state "after the PNG, this computer only"
say "put JPEG" "$(t 20 "$B/pb" put "public.jpeg=$B/pic.jpg" 2>&1 | one)"
state "after the JPEG alone"
t 20 /usr/bin/osascript -e "set the clipboard to (read (POSIX file \"$B/pic.png\") as $PNGF)" > "$W/as.txt" 2>&1; as=$?
say "osascript write" "exit $as $(one < "$W/as.txt")"
state "after the osascript write"
say "put PNG again" "$(t 20 "$B/pb" put "public.png=$B/pic.png" 2>&1 | one)"
rm -rf -- "${W:?}"
say done yes
