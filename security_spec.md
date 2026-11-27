# StudyFlow Firestore & Server Security Specification

## Data Invariants
1. **Strict Tenant Isolation (`users/{userId}/...`)**: No user (authenticated or anonymous) may read, list, create, update, or delete any document under `users/{otherUserId}/...`.
2. **Saved Singleplayer Sessions (`users/{userId}/soloGameSessions/{sessionId}`)**: Only the non-anonymous owner may read/write their saved singleplayer game sessions, keeping selected material and progress strictly bound to that personal session (`material` is immutable after creation).
3. **Guest / Anonymous Isolation**: Anonymous users (`sign_in_provider == 'anonymous'`) are strictly restricted to joining active multiplayer rooms and updating their own score entry. They can never access `users/{userId}` or host/create rooms.
4. **No Room Enumeration**: `gameRooms` denies `list` queries so users cannot scrape active 6-digit room codes. Only `get` with the exact 6-digit `roomCode` is permitted. Server multiplayer `/api/mp/my-rooms` verifies Firebase ID tokens via Google public x509 certificates and returns only rooms where the caller is `hostId` or a joined player.
5. **Host-Only Room Control & Terminal State Locking**: Only `hostId` can start or manually end a multiplayer room; once `status` is `'ended'` or `'expired'` (or legacy `'finished'`), no further updates or joins are permitted.
6. **Server-Side Answer & Score Validation**: All multiplayer game actions (`/api/mp/rooms/:code/action`) validate answers against the room's locked `AnalyzedMaterial` server-side; clients cannot directly set their own scores.
7. **Server Timestamp & Strict Key Integrity**: Every Firestore document uses `request.time` for `createdAt` and `updatedAt`, enforces `keys().hasAll(...) && keys().hasOnly(...)`, validates IDs via `isValidId()`, and validates string/list size limits.
11. **Immutable Test Results (`users/{userId}/testResults/{resultId}`)**: Test results received from FormulierPro (`https://teisco181.github.io`) are strictly verified via `event.origin` on the client, isolated per non-anonymous user, and immutable after creation (`allow update: if false`).
12. **Static-Hosting Firestore Multiplayer (`mpRooms/{roomCode}`)**: Only non-anonymous users can create rooms (`hostId == request.auth.uid`, `status == 'lobby'`, `memberIds == [request.auth.uid]`); `list` queries are strictly restricted to rooms where `request.auth.uid in resource.data.memberIds`; joined players can only mutate their own `players/{playerId}` document, append feed items as themselves, or accept trades/rate other cities without cross-player tampering.
13. **Read-Only Shared Test Results (`sharedResults/{shareId}`)**: Only non-anonymous authenticated users can create or delete their own shared snapshot (`ownerId == request.auth.uid`), with high-entropy unguessable `shareId` (`>= 16` chars), immutable snapshots (`allow update: if false`), no public `list` scraping, and no PII stored.

## Dirty Dozen Adversarial Payloads (All Must Fail with PERMISSION_DENIED)
1. Cross-user folder read (`GET /users/victimUid/folders/f1` as `attackerUid`)
2. Anonymous guest accessing user items (`LIST /users/victimUid/items` as anonymous auth)
3. Identity spoofing on folder create (`CREATE /users/victimUid/folders/f1` with `ownerId: attackerUid`)
4. Shadow field injection on task create (`CREATE /users/uid/scheduleTasks/t1` with extra `isAdmin: true`)
5. Oversized ID poisoning (`CREATE /users/uid/items/<1500-char-id>`)
6. Client-forged timestamp (`CREATE /users/uid/folders/f1` with `createdAt` != `request.time`)
7. Immutable ownerId mutation (`UPDATE /users/uid/items/i1` changing `ownerId`)
8. Room scraping (`LIST /gameRooms` or `LIST /mpRooms` without matching `memberIds` filter)
9. Anonymous guest hosting a room (`CREATE /gameRooms/123456` or `CREATE /mpRooms/123456` as anonymous auth)
10. Non-host advancing game question (`UPDATE /gameRooms/123456` or `UPDATE /mpRooms/123456` changing status from `'lobby'` to `'active'` as non-host)
11. Mutating a finished/ended game room (`UPDATE /gameRooms/123456` or `UPDATE /mpRooms/123456` when `status` is `'finished'`/`'ended'`/`'expired'`)
12. Spoofing another player's score (`UPDATE /gameRooms/123456/players/victimUid` or `UPDATE /mpRooms/123456/players/victimUid` as `attackerUid`)
13. Tampering with a saved soloGameSession's locked material on update (`UPDATE /users/uid/soloGameSessions/s1` modifying `material`)
14. Tampering with a saved testResult (`UPDATE /users/uid/testResults/r1` changing `score` or `percentage`)
15. Tampering with `mpRooms/123456` `challenges` or `hostId` after creation (`UPDATE /mpRooms/123456` modifying `challenges`)
16. Scraping shared test results (`LIST /sharedResults` without `ownerId == request.auth.uid`) or mutating a shared result (`UPDATE /sharedResults/sr_1234567890abcdef`)
17. Deleting or spoofing another user's shared results bundle (`CREATE` with `ownerId: victimUid` or `DELETE` as non-owner)
