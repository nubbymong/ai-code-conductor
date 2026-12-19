#!/bin/sh
# Probe of lane MACP41 (issue #814): a terminal of its own, kept after the ssh
# connection that started it is gone. It stands in for a holder's terminal and
# is not one: no session of the helper runs here. It prints for 40 s.
#   sh b41-mac-kept-tty.sh
me=$(id -un)
while pgrep -f "sshd.*$me@" >/dev/null; do sleep 0.2; done
exec script -q /dev/null perl -e '$| = 1; for (1 .. 80) { print "tick\n"; select undef, undef, undef, 0.5 }'
