#!/usr/bin/env bash
# Probe of lane MACP41, its last readings (issues #813 and #814): a large
# picture's cost, the stored file taken away after the put, a clear that only
# takes our own picture away, and what keeps a Mac with a kept session awake
# when no ssh terminal is open. Only on a GitHub-hosted Mac.
#   bash b41-mac-more.sh <probe folder>
set -u
[ "${GITHUB_ACTIONS:-}" = true ] && [ "${RUNNER_ENVIRONMENT:-}" = github-hosted ] && [ "$(uname -s)" = Darwin ] || { echo "a GitHub-hosted Mac only"; exit 2; }
B=$1; me=$(id -un); X=$(mktemp -d /tmp/b41more.XXXXXX)
say() { printf '@@%s: %s\n' "$1" "$2"; }
s() { ssh -o BatchMode=yes -o ConnectTimeout=10 "$me@127.0.0.1" "$@"; }
count() { grep -oE '"changeCount":[0-9]+' | tail -n 1 | cut -d: -f2; }

echo "== F. large pictures"
python3 -I - "$X" <<'P'
import os, struct, sys, zlib
def png(path, w, h, rows, level):
    def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows, level)) + chunk(b'IEND', b''))
w, h = 2560, 2030
png(sys.argv[1] + '/noise.png', w, h, b''.join(b'\0' + os.urandom(w * 4) for _ in range(h)), 1)
w, h = 7680, 4320
png(sys.argv[1] + '/wide.png', w, h, (b'\0' + bytes((10, 120, 200, 255)) * w) * h, 6)
P
cp "$B/pic.png" "$X/small.png"
for n in small noise wide; do
  say "$n.png" "$(wc -c < "$X/$n.png" | tr -d ' ') bytes, $(sips -g pixelWidth -g pixelHeight "$X/$n.png" | awk '/pixel/{printf "%s ", $2}')"
  for i in 1 2 3; do say "$n, put $i" "$(s "$B/pb put public.png=$X/$n.png --host-only")"; done
  cat > "$X/read.sh" <<R
exec /usr/bin/osascript -e 'set f to open for access POSIX file "$X/$n.osa" with write permission' -e 'write (the clipboard as «class PNGf») to f' -e 'close access f' 2>/dev/null
R
  reads() { # label: osascript's own time, three times, with nothing else running
    for i in 1 2 3; do rm -f "$X/$n.osa"; t=$(/usr/bin/time -p sh "$X/read.sh" 2>&1 | awk '/^real/{print $2}'); say "$n, osascript reads it, $1, $i" "$t s $(cmp -s "$X/$n.osa" "$X/$n.png" && echo same || echo differs)"; done
  }
  reads 'the PNG alone'
  sips -s format tiff "$X/$n.png" --out "$X/$n.tiff" >/dev/null 2>&1
  say "$n, put with its TIFF" "$("$B/pb" put "public.png=$X/$n.png" "public.tiff=$X/$n.tiff" --host-only | cut -c1-120)"
  reads 'the PNG and its TIFF'
  "$B/pb" put "public.png=$X/$n.png" --host-only >/dev/null
  say "$n, its TIFF made by the system when asked" "$(s "$B/pb get public.tiff $X/$n-made.tiff")"
done

echo "== G. the file taken away, and a clear that takes only our own picture"
cp "$B/pic.png" "$X/gone.png"
r=$(s "$B/pb put public.png=$X/gone.png --host-only; rm $X/gone.png"); n=$(printf %s "$r" | count)
s "$B/pb get public.png $X/back.png" >/dev/null; say "after its file is gone, the picture reads back" "$(cmp -s "$X/back.png" "$B/pic.png" && echo same || echo no)"
say "clear, nothing copied since ($n)" "$(s "$B/pb clear --if $n")"
say "then a read" "$(s "$B/pb get public.png $X/after.png")"
r=$(s "$B/pb put public.png=$B/pic.png --host-only"); n=$(printf %s "$r" | count)
printf 'copied by the person there' | pbcopy
say "clear, the person there copied since ($n)" "$(s "$B/pb clear --if $n")"
say "what they copied" "$(pbpaste)"

echo "== H. awake: a kept process asking for it, with no ssh connection and no root"
was=$(pmset -g custom | awk '$1=="sleep"{print $2; exit}'); sudo pmset -a sleep 60
asserts() { pmset -g assertions 2>&1 | grep -E 'ttyassertion|caffeinate|aicc' | tr -s ' ' | tr '\n' ' '; }
watch() { i=0; while [ -z "$(asserts)" ] && [ $i -lt "$1" ]; do sleep 0.5; i=$((i+1)); done; a=$(asserts); echo "${a:-none in $((i/2)) s}"; }
kept() { s "perl -e 'use POSIX; fork and exit; setsid; open STDIN, q(/dev/null); open STDOUT, q(>/dev/null); open STDERR, q(>&STDOUT); exec @ARGV' $*"; }
kept caffeinate -i -t 15
say "a kept process that asked the system to stay awake (caffeinate -i, no root)" "$(watch 20)"
while pgrep -x caffeinate >/dev/null; do sleep 0.5; done
say "and once it ended" "$(asserts)."
sudo pmset -a sleep "${was:-0}"
