/**
 * Reference test suite verifying the "Dirty Dozen" security invariants
 * for Fólio Firestore rules against @firebase/rules-unit-testing.
 */
export const dirtyDozenSecurityAssertions = [
  { name: 'Unauthenticated read on /gemini_architecture/active', expected: 'PERMISSION_DENIED' },
  { name: 'Unauthenticated list on /api_keys', expected: 'PERMISSION_DENIED' },
  { name: 'Non-admin self-escalation on /admins/{uid}', expected: 'PERMISSION_DENIED' },
  { name: 'Unverified email spoofing admin on /api_keys', expected: 'PERMISSION_DENIED' },
  { name: 'Non-admin write on /gemini_architecture/active', expected: 'PERMISSION_DENIED' },
  { name: 'Shadow field injection on /api_keys/{id}', expected: 'PERMISSION_DENIED' },
  { name: 'Forged ownerId on /api_keys/{id} create', expected: 'PERMISSION_DENIED' },
  { name: 'Immutable ownerId/createdAt mutation on /api_keys/{id}', expected: 'PERMISSION_DENIED' },
  { name: 'Client-forged createdAt on /api_logs/{id}', expected: 'PERMISSION_DENIED' },
  { name: 'Cross-user ownerId on /albums/{id} create', expected: 'PERMISSION_DENIED' },
  { name: 'Unscoped list query on /albums', expected: 'PERMISSION_DENIED' },
  { name: 'Oversized invalid document ID (>128 chars)', expected: 'PERMISSION_DENIED' },
] as const;
