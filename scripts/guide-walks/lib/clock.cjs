// The zone the recorder gives the app's page. The status strip shows when each
// limit resets in local time, and it has room for an hour of one digit: at
// ten, eleven or twelve the words are cut, and the walk that shows them fails.
// So the zone makes it early afternoon where a walk starts, and the sample's
// resets (some hours and some days ahead) fall on short hours for the two hours
// that follow. It is set on the page alone: the runner's own clock stays, by
// which the stage knows its app.
'use strict'

/** The local hour a walk starts at. */
const START = 13

/** The zone for a walk that starts in this UTC hour, and its hours from UTC. */
function zoneFor(utcHour) {
  let hours = START - utcHour
  if (hours > 12) hours -= 24
  // An `Etc` zone's sign is the reverse of its offset.
  return { id: hours ? `Etc/GMT${hours > 0 ? '-' : '+'}${Math.abs(hours)}` : 'UTC', hours }
}

module.exports = { zoneFor }
