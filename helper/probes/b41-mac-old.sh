#!/bin/sh
# Probe of lane MACP41: one process, started once, that writes and reads the
# general pasteboard each time it is told to. It answers whether a process
# older than the pasteboard service sees it come, and go.
#   sh b41-mac-old.sh <probe folder> <its box>
B=$1; X=$2; n=1
while [ $n -le 9 ]; do
  i=0; while [ ! -e "$X/$n.go" ] && [ $i -lt 1500 ]; do sleep 0.2; i=$((i+1)); done
  [ -e "$X/$n.go" ] || exit 0
  grep -q end "$X/$n.go" && exit 0
  {
    echo "look-up: $("$B/pb" sense 2>/dev/null | grep -o '"bootstrap_look_up com.apple.pasteboard.1":{[^}]*}')"
    rm -f "$X/got.png"
    echo "put: $("$B/pb" put "public.png=$B/pic.png" --host-only 2>&1)"
    "$B/pb" get public.png "$X/got.png" >/dev/null 2>&1; cmp -s "$X/got.png" "$B/pic.png" && echo "NSPasteboard reads it back: same" || echo "NSPasteboard reads it back: no"
    /usr/bin/osascript -e "set f to open for access POSIX file \"$X/osa-$n.png\" with write permission" -e 'write (the clipboard as «class PNGf») to f' -e 'close access f' >"$X/osa.err" 2>&1
    cmp -s "$X/osa-$n.png" "$B/pic.png" && echo "osascript reads it back: same" || echo "osascript reads it back: no ($(tr '\n' ' ' < "$X/osa.err" | cut -c1-160))"
  } > "$X/$n.out" 2>&1
  touch "$X/$n.done"; n=$((n+1))
done
