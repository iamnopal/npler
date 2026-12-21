/**
 * Security Rules Verification Suite (Phase 0 TDD)
 * Run with Firebase Emulator Suite + @firebase/rules-unit-testing if installed locally:
 *   firebase emulators:exec --only firestore "npx vitest run firestore.rules.test.ts"
 */

export const DIRTY_DOZEN_EXPECTATIONS = [
  { id: 1, name: 'Unauthenticated create city', path: '/cities/city-evil', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Unverified email create place', path: '/places/place-unv', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Identity spoofing createdByUid', path: '/cities/city-spoof', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Shadow field isAdmin on create', path: '/places/place-ghost', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Orphan place missing city', path: '/places/place-orphan', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Orphan media missing place', path: '/media/media-orphan', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Oversized poisoned doc ID', path: `/cities/${'a'.repeat(200)}`, expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Invalid rating value poisoning', path: '/places/place-1', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Client forged createdAt timestamp', path: '/cities/city-time', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Overwrite immutable createdByUid', path: '/places/place-1', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Non-owner non-admin delete city', path: '/cities/city-bali', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Self-assign admin role', path: '/admins/attacker-uid', expected: 'PERMISSION_DENIED' },
] as const;
