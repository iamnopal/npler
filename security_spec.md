# Security Specification — Travel List Npl&Er

## 1. Data Invariants
1. **No PII in shared board collections**: `/cities`, `/places`, and `/media` never contain `email`, `phone`, `address`, or Nextcloud credentials.
2. **Global Consistency (Master Gate)**:
   - A `Place` cannot be created unless its referenced `/cities/{cityId}` document exists.
   - A `Media` document cannot be created unless both `/places/{placeId}` and `/cities/{cityId}` exist.
3. **Identity Integrity**:
   - Every write requires a verified Google account (`request.auth != null && request.auth.token.email_verified == true`).
   - On `create`, `createdByUid` must equal `request.auth.uid`.
   - On `update`, `createdByUid` and `createdAt` are immutable.
4. **Temporal Integrity**:
   - `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
5. **Bounded Inputs & Strict Keys**:
   - All document IDs match `^[a-zA-Z0-9_\-]+$` and are `<= 128` chars.
   - Every string field enforces exact `size()` limits matching `firebase-blueprint.json`.
   - Every `create` uses `hasAll()` + `hasOnly()`.
   - Every `update` validates `isValid[Entity](incoming())` AND restricts modified fields via `affectedKeys().hasOnly(...)`.
6. **Admin Isolation**:
   - `/admins/{uid}` is strictly read-only to the owner UID and never writable from client SDKs.
   - The bootstrapped owner admin requires `email_verified == true && email == 'mafudinhadi12@gmail.com'`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unauthenticated Create City**: Write to `/cities/city-evil` without auth.
2. **Unverified Email Create Place**: Write to `/places/place-unv` with `email_verified: false`.
3. **Identity Spoofing**: Create `/cities/city-spoof` with `createdByUid: "someone-else"`.
4. **Shadow Field Injection (Ghost Field)**: Create `/places/place-ghost` with extra field `isAdmin: true`.
5. **Orphan Place Creation**: Create `/places/place-orphan` pointing to non-existent `cityId: "city-does-not-exist"`.
6. **Orphan Media Creation**: Create `/media/media-orphan` pointing to non-existent `placeId: "place-404"`.
7. **ID Poisoning**: Create `/cities/<200-char-junk-id>` violating `isValidId()`.
8. **Value Poisoning on Rating**: Update `/places/place-1` with `rating: 99` or `rating: "5"`.
9. **Client Timestamp Forgery**: Create `/cities/city-time` with client-provided past `createdAt`.
10. **Immutable Field Overwrite**: Collaborator attempts to modify `createdByUid` or `createdAt` on update.
11. **Unauthorized Delete**: Non-owner, non-admin tries to delete `/cities/city-bali` created by another user.
12. **Self-Assigned Admin**: Authenticated user writes to `/admins/{theirUid}` with `{ role: "admin" }`.
