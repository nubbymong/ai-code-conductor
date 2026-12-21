/**
 * 2.1.3-beta.42 (lane REACH41, PR 6): this computer's address as text (src/shared/machine-reach.ts), the one reading of it that the
 * machine's record, the push to the window and the owner of the tries share. A record is a file on this computer and the push is
 * read by the window: a value that is not an address must not get through either, whatever it looks like.
 *
 * Pure text; no socket, no lookup.
 */
import { describe, it, expect } from 'vitest'
import { first64, isIpAddressText, sameAddress } from '../../src/shared/machine-reach'

describe('isIpAddressText: an IPv4 or IPv6 address, as the machine\'s record and the window\'s view may hold one', () => {
  it('accepts the shapes an address has', () => {
    for (const a of ['192.0.2.7', '10.0.0.1', '0.0.0.0', '255.255.255.255', '::1', '::', '2001:db8::1', '2001:DB8:0:0:0:0:0:1', 'fe80::1', '1::', '1:2:3:4:5:6:7:8', '::ffff:192.0.2.7', '64:ff9b::192.0.2.33']) {
      expect(isIpAddressText(a), a).toBe(true)
    }
  })

  it('refuses a scope, brackets, a port, a prefix length, spaces and every other character: no zone id, no host name, no text of any other kind', () => {
    for (const a of ['fe80::1%eth0', 'fe80::1%12', '[::1]', '[2001:db8::1]:22', '192.0.2.7:22', '192.0.2.7/24', '2001:db8::/64', ' 192.0.2.7', '192.0.2.7 ', '192.0.2.7\n', '192.0.2.7\0', 'pi.local', 'localhost', '', 'a', '-oProxyCommand=id', '192.0.2.7;id', '1e3.0.0.1']) {
      expect(isIpAddressText(a), JSON.stringify(a)).toBe(false)
    }
  })

  it('refuses a number out of range, a leading zero (it reads as octal elsewhere), a short or long dotted address', () => {
    for (const a of ['256.0.0.1', '1.2.3', '1.2.3.4.5', '01.2.3.4', '1.2.3.04', '1..3.4', '-1.2.3.4', '1.2.3.999']) expect(isIpAddressText(a), a).toBe(false)
  })

  it('refuses an IPv6 that is not one: three colons, two doubles, a group of five, nine groups, a bare colon, a dotted tail that is not the end', () => {
    for (const a of [':::', '1:::2', '1::2::3', '12345::1', '1:2:3:4:5:6:7:8:9', '1:2:3:4:5:6:7', ':1', '1:', ':', '1:2:3:4:5:6:7::8', 'g::1', '::1.2.3', '::1.2.3.4:5', '1.2.3.4::', '::ffff:256.0.0.1']) {
      expect(isIpAddressText(a), a).toBe(false)
    }
  })

  it('refuses what is not text, and anything over 45 characters (the longest an address has)', () => {
    for (const v of [undefined, null, 5, {}, [], ['::1'], true]) expect(isIpAddressText(v)).toBe(false)
    expect(isIpAddressText('1:2:3:4:5:6:7:8'.padEnd(46, '0'))).toBe(false)
    // The longest address there is: six groups and a dotted tail, 45 characters; one more is refused by its length alone.
    const longest = '0000:0000:0000:0000:0000:ffff:255.255.255.255'
    expect(longest.length).toBe(45)
    expect(isIpAddressText(longest)).toBe(true)
    expect(isIpAddressText(`0${longest}`)).toBe(false)
  })
})

describe('first64 and sameAddress: an IPv6 address is the same place while its first 64 bits are', () => {
  it('writes the first four groups in full', () => {
    expect(first64('2001:db8::1')).toBe('2001:0db8:0000:0000')
    expect(first64('2001:DB8:1:2:3:4:5:6')).toBe('2001:0db8:0001:0002')
    expect(first64('::1')).toBe('0000:0000:0000:0000')
  })

  it('an IPv4 address is the same only when it is equal', () => {
    expect(sameAddress('192.0.2.7', '192.0.2.7')).toBe(true)
    expect(sameAddress('192.0.2.7', '192.0.2.8')).toBe(false)
  })

  it('an IPv6 address that only changes in its last 64 bits (the privacy address that rotates by itself) is the same', () => {
    expect(sameAddress('2001:db8:1:2::1', '2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe(true)
    expect(sameAddress('2001:db8:1:2::1', '2001:db8:1:3::1')).toBe(false)
  })

  it('an IPv4 and an IPv6 address are never the same, and a value that is not an address is the same as nothing', () => {
    expect(sameAddress('192.0.2.7', '::ffff:192.0.2.7')).toBe(false)
    expect(sameAddress('192.0.2.7', 'pi.local')).toBe(false)
    expect(sameAddress('pi.local', 'pi.local')).toBe(false)
    expect(sameAddress('', '')).toBe(false)
  })
})
