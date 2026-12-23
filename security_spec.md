# Security Specification — Beacon Firestore Rules

## 1. Data Invariants
1. Every document under `/users/{userId}/...` belongs strictly to the authenticated user whose `request.auth.uid == userId`.
2. Every write operation enforces `request.auth != null`, `request.auth.token.email_verified == true`, `isValidId()` on document path IDs, strict allowed/required key lists, type safety, string `.size()` limits, bounded array `.size()` limits, immutable `ownerId` and `createdAt`, and server timestamp verification (`request.time`).
3. No blanket reads or client-delegated `allow list` rules exist anywhere. Every `read`, `list`, `create`, `update`, and `delete` checks `request.auth.uid == userId`.
4. `workflowRuns` documents are append-only execution records: once created with a terminal status (`completed`, `partial`, `failed`), updates are blocked.
5. `savedOpportunities` cannot be updated with shadow keys or modified `ownerId`/`id`/`createdAt`.

## 2. Dirty Dozen Test Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read of `/users/userA/savedOpportunities/opp1`.
2. Authenticated `userB` attempting to read `/users/userA/profile/preferences`.
3. Authenticated `userB` attempting to list `/users/userA/savedOpportunities`.
4. Unverified email user (`email_verified: false`) creating `/users/userA/profile/preferences`.
5. Identity spoofing: `userA` writing `ownerId: "userB"` inside `/users/userA/savedOpportunities/opp1`.
6. Shadow field injection: `userA` adding `isAdmin: true` to `/users/userA/savedOpportunities/opp1`.
7. Resource poisoning: `userA` creating document ID longer than 128 chars or containing invalid chars (`/users/userA/savedOpportunities/bad$id`).
8. Unbounded string poisoning: `userA` setting `notes` to a 5,000-char string (exceeds 2,000 limit).
9. Unbounded array poisoning: `userA` setting `skills` array to 50 items (exceeds 30/20 limit).
10. Timestamp spoofing: `userA` passing a client date instead of `request.time` for `createdAt` or `updatedAt`.
11. Immutable field mutation: `userA` updating `ownerId` or `createdAt` on an existing `savedOpportunity`.
12. Terminal state mutation: `userA` attempting to update an already-logged `workflowRuns` record.
