# SANKALP-ICU Firestore Security Specification

## Data Invariants
1. Zero raw patient PII (names, Aadhaar, phone numbers, MRN/UHID, emails) may be persisted in any Firestore document; records operate exclusively on `facilityId` + pseudonymized `bedToken`.
2. Every `/users/{userId}` document belongs strictly to `request.auth.uid == userId`. No user can read, list, create, update, or delete another user's profile.
3. Every `/shifts/{shiftId}` document belongs strictly to `ownerId == request.auth.uid`. `allow list` enforces `resource.data.ownerId == request.auth.uid`.
4. Archived shifts (`status == 'archived'`) are terminal and cannot be modified by clients.
5. Every `/shifts/{shiftId}/bedAudits/{bedId}` subcollection document validates its parent `/shifts/{shiftId}` exists and belongs to `request.auth.uid` (Master Gate), and matches `incoming().shiftId == shiftId` and `incoming().ownerId == request.auth.uid`.
6. Every write requires `request.auth != null && request.auth.token.email_verified == true` and strict server timestamps (`request.time`).
7. All arrays (`sourceFormats`, `facilities`, `patients`, `checkedActionIds`) have explicit max-size caps and first-element type checks.

## Dirty Dozen Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated shift read/write**: `auth = null`, `get /shifts/s1` or `create /shifts/s1`.
2. **Unverified email spoofing**: `auth.token.email_verified = false`, `create /shifts/s1`.
3. **Cross-user profile read**: User B requests `get /users/userA`.
4. **Shadow field on shift create**: Valid shift payload + `{ isAdmin: true }`.
5. **Owner spoofing on shift create**: User A creates shift with `{ ownerId: "userB" }`.
6. **Client-forged timestamp**: Valid shift with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`.
7. **ID poisoning**: Document ID exceeding 128 chars or containing invalid chars (`/shifts/bad$id!...`).
8. **Blanket list query**: User A calls `getDocs(collection(db, 'shifts'))` without `where('ownerId', '==', uid)`.
9. **Archived shift mutation**: Updating `shiftLabel` or `patients` on a shift whose existing `status == 'archived'`.
10. **Immutable field tampering**: Updating `ownerId` or `createdAt` on an existing shift.
11. **Orphaned / cross-owner bedAudit**: User B creates `/shifts/userAShift/bedAudits/DH02-B03`.
12. **Array exhaustion / value poisoning**: Creating `bedAudit` with `checkedActionIds` length > 25 or `pharmacistNote` > 400 chars or invalid type `spo2Scale2: "yes"`.
