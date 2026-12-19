#!/bin/sh
# Probe of lane MACP41 (issue #813): started inside a session holder's
# terminal, it runs each <n>.cmd file put into its folder, in order, and
# leaves <n>.out and <n>.done. So a command runs in the holder's own process
# tree with or without an ssh connection. The shell starts it, not the holder
# process itself. Ends at `stop`, or after <seconds>.
#   sh b41-mac-agent.sh <folder> <seconds>
set -u
D=$1; LEFT=$2; N=1
echo "$$" > "$D/agent.pid"
while [ "$LEFT" -gt 0 ] && [ ! -e "$D/stop" ]; do
  if [ -e "$D/$N.cmd" ]; then
    sh "$D/$N.cmd" > "$D/$N.out" 2>&1 < /dev/null
    echo "$?" > "$D/$N.part" && mv "$D/$N.part" "$D/$N.done"
    N=$((N+1))
  else
    sleep 1; LEFT=$((LEFT-1))
  fi
done
