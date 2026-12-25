// The zone the recording's clock is set to. The status strip shows when each
// limit resets in the runner's local time, and it has room for an hour of one
// digit: at ten, eleven or twelve the words are cut, and the walk that shows
// them fails. So the zone makes it early afternoon where the run starts, and
// the sample's resets (some hours and some days ahead) fall on short hours for
// the hour that follows.
//   node scripts/guide-walks/lib/clock.cjs     prints the zone's Windows name
'use strict'

/** The local hour a run starts at. */
const START = 13

/** Windows' zones with no summer time, by their hours from UTC. */
const ZONES = {
  '-11': 'UTC-11', '-10': 'Hawaiian Standard Time', '-9': 'UTC-09', '-8': 'UTC-08', '-7': 'US Mountain Standard Time',
  '-6': 'Central America Standard Time', '-5': 'SA Pacific Standard Time', '-4': 'SA Western Standard Time',
  '-3': 'SA Eastern Standard Time', '-2': 'UTC-02', '-1': 'Cape Verde Standard Time', 0: 'UTC',
  1: 'W. Central Africa Standard Time', 2: 'South Africa Standard Time', 3: 'Arab Standard Time', 4: 'Arabian Standard Time',
  5: 'West Asia Standard Time', 6: 'Bangladesh Standard Time', 7: 'SE Asia Standard Time', 8: 'Singapore Standard Time',
  9: 'Tokyo Standard Time', 10: 'West Pacific Standard Time', 11: 'Central Pacific Standard Time', 12: 'UTC+12',
}

/** The zone for a run that starts in this UTC hour. */
function zoneFor(utcHour) {
  let hours = START - utcHour
  if (hours > 12) hours -= 24
  return { id: ZONES[hours], hours }
}

module.exports = { zoneFor }

if (require.main === module) process.stdout.write(zoneFor(new Date().getUTCHours()).id)
