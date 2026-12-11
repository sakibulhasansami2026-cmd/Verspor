# Vesper Hi-Fi Firestore Security Specification

## Data Invariants
1. `/appConfig/public` is the sole readable configuration document; arbitrary document IDs or collection `list` scraping are rejected.
2. Only `sakibulhasansami2026@gmail.com` with `request.auth.token.email_verified == true` may create or update `/appConfig/public`.
3. `apkDownloadUrl` and `devWebsiteUrl` must be empty or begin with `https://` (`<= 1024` chars), preventing `javascript:`, `data:`, or plaintext HTTP link injection.
4. `devAvatarUrl` and `devBannerUrl` must be empty, begin with `https://`, or match `/assets/[a-zA-Z0-9_-./]+` with no `..` traversal (`<= 1024` chars).
5. `devInstagram`, `devFacebook`, and `devGithub` (`<= 120` chars) reject `javascript:`, `data:`, and `vbscript:` URI prefixes.
6. `updatedAt` must strictly equal `request.time` (server timestamp), preventing client timestamp forgery.
7. Exact allowlist of 28 fields (`hasAll` + `hasOnly` on create, `isValidAppConfig` + `affectedKeys().hasOnly` on update) blocks shadow/ghost fields.

## Dirty Dozen Adversarial Payloads (All Must Fail with PERMISSION_DENIED)
1. Unauthenticated write to `/appConfig/public`.
2. Authenticated non-owner Google user (`other@gmail.com`) attempting update.
3. Spoofed owner email with `email_verified: false`.
4. Shadow/ghost field injection (`isAdmin: true`) during create or update.
5. `javascript:alert(1)` or `http://evil.com/bad.apk` in `apkDownloadUrl` or `devWebsiteUrl`.
6. Path traversal (`/assets/../secret`) or `javascript:` URI in `devAvatarUrl`, `devBannerUrl`, or social handle fields.
7. Client-supplied fake `updatedAt` timestamp instead of server `request.time`.
8. Oversized `releaseNotes` (`> 2000` chars) or `devBio` (`> 400` chars) resource exhaustion payload.
9. Invalid `latestVersionCode` (`0`, `-5`, or float/string).
10. Invalid `defaultGlassClarityPct` (`150` or `-10`) or empty `devName`.
11. Invalid `defaultAccentColor` (`"red"` or `123`).
12. Collection `list` query on `/appConfig`, arbitrary doc write `/appConfig/malicious`, or delete attempt on `/appConfig/public` even by owner.
