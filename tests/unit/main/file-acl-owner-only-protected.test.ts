// The read of a token file's access list that decides whether a blank may
// carry a session's token (2.1.3-beta.35, planning #579 review): pure parsing,
// so it runs on every leg of the CI matrix and on any machine: it starts no
// program and changes no access list. Reading real lists is
// session-token-files-real-acl.test.ts (CI only).
//
// Mutations to prove this can fail: accept a list with no P flag (a file whose
// list takes what its folder passes down); accept an inherited entry; accept a
// reader other than the user and SYSTEM; accept a list with no entry of the
// user's.
import { describe, it, expect } from 'vitest'
import { fileAclIsOwnerOnlyProtected } from '../../../src/main/account-profiles'

const ME = 'S-1-5-21-1111111111-2222222222-3333333333-1001'
/** The built-in Administrator, which SDDL may write as LA. */
const ADMIN = 'S-1-5-21-1111111111-2222222222-3333333333-500'

describe('fileAclIsOwnerOnlyProtected', () => {
  it('a protected list of the user and SYSTEM, explicit, full control: owner-only', () => {
    expect(fileAclIsOwnerOnlyProtected(`D:PAI(A;;FA;;;SY)(A;;FA;;;${ME})`, ME)).toBe(true)
    expect(fileAclIsOwnerOnlyProtected(`D:P(A;;FA;;;${ME})(A;;FA;;;SY)`, ME)).toBe(true)
    expect(fileAclIsOwnerOnlyProtected(`D:PAI(A;;FA;;;${ME})`, ME), 'the user alone').toBe(true)
    expect(fileAclIsOwnerOnlyProtected(`D:PAI(A;;0x1f01ff;;;SY)(A;;0x1f01ff;;;${ME})`, ME), 'full control as a mask').toBe(true)
    expect(fileAclIsOwnerOnlyProtected('D:PAI(A;;FA;;;SY)(A;;FA;;;LA)', ADMIN), 'the built-in Administrator written as LA').toBe(true)
  })

  it('a list not protected: what its folder passes down later would reach it', () => {
    expect(fileAclIsOwnerOnlyProtected(`D:AI(A;;FA;;;SY)(A;;FA;;;${ME})`, ME)).toBe(false)
    expect(fileAclIsOwnerOnlyProtected(`D:(A;;FA;;;SY)(A;;FA;;;${ME})`, ME)).toBe(false)
    expect(fileAclIsOwnerOnlyProtected(`D:AI(A;ID;FA;;;SY)(A;ID;FA;;;${ME})`, ME), 'inherited only').toBe(false)
  })

  it('an inherited entry, another reader, a lesser right, a deny, or no entry of the user\'s: not owner-only', () => {
    expect(fileAclIsOwnerOnlyProtected(`D:PAI(A;ID;FA;;;SY)(A;;FA;;;${ME})`, ME), 'an inherited entry').toBe(false)
    expect(fileAclIsOwnerOnlyProtected(`D:PAI(A;;FA;;;SY)(A;;FA;;;${ME})(A;;FR;;;BU)`, ME), 'the Users group reads it').toBe(false)
    expect(fileAclIsOwnerOnlyProtected(`D:PAI(A;;FA;;;SY)(A;;FA;;;${ME})(A;;FA;;;BA)`, ME), 'Administrators').toBe(false)
    expect(fileAclIsOwnerOnlyProtected(`D:PAI(A;;FA;;;SY)(A;;FA;;;${ME})(A;;FR;;;S-1-5-21-9-9-9-4242)`, ME), 'another account').toBe(false)
    expect(fileAclIsOwnerOnlyProtected(`D:PAI(A;;FA;;;SY)(A;;0x1200a9;;;${ME})`, ME), 'the user reads only').toBe(false)
    expect(fileAclIsOwnerOnlyProtected(`D:PAI(D;;FA;;;BU)(A;;FA;;;${ME})`, ME), 'a deny entry').toBe(false)
    expect(fileAclIsOwnerOnlyProtected('D:PAI(A;;FA;;;SY)', ME), 'SYSTEM alone').toBe(false)
    expect(fileAclIsOwnerOnlyProtected(`D:PAI(A;;FA;;;SY)(A;;FA;;;${ADMIN})`, ME), 'another user\'s').toBe(false)
    expect(fileAclIsOwnerOnlyProtected('D:PAI(A;;FA;;;SY)(A;;FA;;;LA)', ME), 'LA for a user who is not the built-in Administrator').toBe(false)
  })

  it('anything that does not read as a list: not owner-only', () => {
    for (const bad of ['', 'D:PAI', 'D:PAI()', `D:PXI(A;;FA;;;${ME})`, `O:BAD:PAI(A;;FA;;;${ME})`, `D:PAI(A;;FA;;;${ME}`, 'garbage']) {
      expect(fileAclIsOwnerOnlyProtected(bad, ME), JSON.stringify(bad)).toBe(false)
    }
  })
})
