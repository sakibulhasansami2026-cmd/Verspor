# Vesper Hi-Fi Firestore Security Specification

## Data Invariants
1. `/appConfig/public` is the sole readable configuration document; arbitrary document IDs or collection `list` scraping are rejected.
2. Only `sakibulhasansami2026@gmail.com` with `request.auth.token.email_verified == true` may create or update `/appConfig/public`.
3. `apkDownloadUrl` and `devWebsiteUrl` must be empty or begin with `https://` (`<= 1024` chars), preventing `javascript:`, `data:`, or plaintext HTTP link injection.
4. `devAvatarUrl` and `devBannerUrl` must be empty, begin with `https://`, or match `/assets/[a-zA-Z0-9_-./]+` with no `..` traversal (`<= 1024` chars).
5. `devInstagram`, `devFacebook`, and `devGithub` (`<= 120` chars) reject `javascript:`, `data:`, and `vbscript:` URI prefixes.
6. `updatedAt` must strictly equal `request.time` (server timestamp), preventing client timestamp forgery.
7. Exact allowlist of 28 fields (`hasAll` + `hasOnly` on create, `isValidAppConfig` + `affectedKeys().hasOnly` on update) blocks shadow/ghost fields on `/appConfig/public`.
8. `/userBackups/{userId}` is strictly isolated: `list` is globally denied (`allow list: if false`); `get`, `create`, `update`, and `delete` require `request.auth != null && request.auth.uid == userId && isValidId(userId)`.
9. `UserCloudBackup.ownerId` must strictly match `request.auth.uid` on create and remain immutable on update; `createdAt` must equal `request.time` on create and remain immutable on update; `updatedAt` must equal `request.time`.
10. All arrays (`playlists <= 40`, `eqPresets <= 40`, `trackRatings <= 300`) and nested `theme` / `dsp` maps enforce strict key allowlists (`hasAll` + `hasOnly`), bounded sizes, and typed primitives with zero stringified JSON blobs.

## Dirty Dozen Adversarial Payloads (All Must Fail with PERMISSION_DENIED)
1. Unauthenticated write to `/appConfig/public` or `/userBackups/{userId}`.
2. Authenticated non-owner Google user (`other@gmail.com`) attempting update on `/appConfig/public`.
3. Cross-user read/write/delete on `/userBackups/victimUid` by `attackerUid`.
4. Shadow/ghost field injection (`isAdmin: true` or `extra: 1`) during create or update on `/appConfig/public` or `/userBackups/{userId}`.
5. `javascript:alert(1)` or `http://evil.com/bad.apk` in `apkDownloadUrl` or `devWebsiteUrl`.
6. Path traversal (`/assets/../secret`) or `javascript:` URI in `devAvatarUrl`, `devBannerUrl`, or social handle fields.
7. Client-supplied fake `updatedAt` or `createdAt` timestamp instead of server `request.time`, or mutating `ownerId`/`createdAt` during update.
8. Oversized `releaseNotes` (`> 2000` chars), `playlists` (`> 40`), or `trackRatings` (`> 300`) resource exhaustion payload.
9. Invalid `latestVersionCode` (`0`, `-5`, or float/string) or invalid `backupVersion` (`0` or `99`).
10. Invalid `defaultGlassClarityPct` (`150` or `-10`), invalid `theme.backgroundStyle`, or empty `devName`.
11. Invalid `defaultAccentColor` or `theme.accentColor` (`"red"` or `123`).
12. Collection `list` query on `/appConfig` or `/userBackups`, arbitrary doc write `/appConfig/malicious`, or delete attempt on `/appConfig/public`.
