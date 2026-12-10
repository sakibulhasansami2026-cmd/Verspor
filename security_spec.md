# Vesper Hi-Fi Firestore Security Specification

## Data Invariants
1. `/appConfig/public` is the sole readable configuration document; arbitrary document IDs or collection `list` scraping are rejected.
2. Only `sakibulhasansami2026@gmail.com` with `request.auth.token.email_verified == true` may create or update `/appConfig/public`.
3. `apkDownloadUrl` must be empty or begin with `https://` (`<= 1024` chars), preventing `javascript:` or plaintext HTTP APK injection.
4. `updatedAt` must strictly equal `request.time` (server timestamp), preventing client timestamp forgery.
5. Exact allowlist of 16 fields (`hasAll` + `hasOnly` on create, `isValidAppConfig` + `affectedKeys().hasOnly` on update) blocks shadow/ghost fields.

## Dirty Dozen Adversarial Payloads (All Must Fail with PERMISSION_DENIED)
1. Unauthenticated write to `/appConfig/public`.
2. Authenticated non-owner Google user (`other@gmail.com`) attempting update.
3. Spoofed owner email with `email_verified: false`.
4. Shadow/ghost field injection (`isAdmin: true`) during create or update.
5. `javascript:alert(1)` or `http://evil.com/bad.apk` in `apkDownloadUrl`.
6. Client-supplied fake `updatedAt` timestamp instead of server `request.time`.
7. Oversized `releaseNotes` (`> 2000` chars) resource exhaustion payload.
8. Invalid `latestVersionCode` (`0`, `-5`, or float/string).
9. Invalid `defaultGlassClarityPct` (`150` or `-10`).
10. Invalid `defaultAccentColor` (`"red"` or `123`).
11. Collection `list` query on `/appConfig` or arbitrary doc write `/appConfig/malicious`.
12. Delete attempt on `/appConfig/public` even by owner.
