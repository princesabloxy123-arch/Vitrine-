# Security Specification — Fólio Firestore Rules

## 1. Data Invariants
1. **Admin Registry (`/admins/{userId}`)**: Only verified administrators (`email_verified == true` and either already in `/admins/{uid}` or bootstrapped email `hismiler35@gmail.com`) may read, create, or update admin documents. Users cannot self-assign `role: 'admin'` unless verified as the bootstrapped admin or created by an existing verified admin.
2. **Gemini Architecture (`/gemini_architecture/{docId}`)**: Only verified admins can read or mutate the active Gemini architecture configuration (`primaryModel`, `fallbackModel`, `systemInstruction`, `promptTemplate`, `slideLayouts`, `defaultStyle`, `slideCount`, `enableUrlContextFallback`, `enableRetryFallback`, `apiEndpointPath`, `updatedBy`, `updatedAt`).
3. **API Keys (`/api_keys/{keyId}`)**: Only verified admins can create, list, toggle (`active`), or delete API key records. Each record must bind `ownerId == request.auth.uid`, enforce valid `keyPrefix`/`keyHash` sizes, and preserve immutable `ownerId` and `createdAt`.
4. **API Connection Logs (`/api_logs/{logId}`)**: Only verified admins can create, read, list, or delete connection logs. Timestamps must match `request.time`, and string fields are strictly bounded.
5. **Saved Albums (`/albums/{albumId}`)**: Verified signed-in users can only read, list, create, update, or delete albums where `ownerId == request.auth.uid` (or `isAdmin()`). `ownerId` and `createdAt` are immutable after creation.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read/write to `/gemini_architecture/active` -> DENIED.
2. Unauthenticated list of `/api_keys` -> DENIED.
3. Non-admin verified user creating `/admins/{uid}` with `role: 'admin'` -> DENIED.
4. Spoofed admin email `hismiler35@gmail.com` with `email_verified: false` reading `/api_keys` -> DENIED.
5. Authenticated non-admin creating `/gemini_architecture/active` -> DENIED.
6. Admin creating `/api_keys/{id}` with shadow field `isMaster: true` -> DENIED (`hasOnly` rejection).
7. Admin creating `/api_keys/{id}` with forged `ownerId` != `request.auth.uid` -> DENIED.
8. Admin updating `/api_keys/{id}` attempting to mutate `ownerId` or `createdAt` -> DENIED.
9. Admin creating `/api_logs/{id}` with client-forged `createdAt` != `request.time` -> DENIED.
10. Authenticated user creating `/albums/{id}` with `ownerId` set to another user's UID -> DENIED.
11. Authenticated user listing `/albums` without `ownerId == request.auth.uid` filter -> DENIED (`allow list` check).
12. Authenticated user targeting `/albums/` with oversized (>128 chars) or invalid document ID -> DENIED (`isValidId` check).
