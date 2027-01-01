# Project handoff

Reference for any chat or agent picking up work on the COG website. Read `CLAUDE.md` and `AGENTS.md` first; they hold the stack, folder layout and rules. This file covers where the project stands and what was learned along the way.

Last updated: 2026-11-13.

## How the owner works

- **Brief before code.** Post a short brief (what and why, files, schema/env/dependency changes) and wait for a go-ahead. Skip it only for trivial fixes.
- **The owner runs commands that change the machine or repo:** git branches and commits, `npm install`, migrations against Turso. Give the command with one line on what it does. Reading files and running typecheck, lint, build and tests is fine to do directly.
- **After every change, list each file touched** as a clickable link with line numbers, with one plain sentence on what changed and why.
- Keep answers short and to the point.
- New work goes on a feature branch and a PR, not straight to `main`.

## Status

| Phase | What | State |
|---|---|---|
| 1 | Roles, English + Gujarati, public pages, team, members, audit log | Done. Notes in `docs/progress/phase-1.md` |
| 2 | Six assistance forms, member applications, staff review portal, form builder, R2 documents | Done, merged to `main` (PRs #6 and #7) |
| 2 follow-up | Upload hardening (below) | Done, commit `96c3387` on `main` |
| 3 | Remove Reports, Member ID, Razorpay donations, Sanity blog | **Not started.** Plan in `docs/phase-3-plan.md` |
| Later | Security hardening, go-live | Not started |

## Upload hardening (commit 96c3387)

- **2 MB limit per file** (`MAX_DOCUMENT_BYTES` in `src/lib/forms/documents.ts`), checked in the browser, when the upload link is requested, and against the real object in R2.
- **Content check.** `confirmUpload` in `src/trpc/routers/applications.ts` reads the first 16 bytes from R2 and checks them with `matchesClaimedType()` (JPEG, PNG, WebP, PDF, HEIC/HEIF signatures). A mismatch (for example an SVG renamed to `.png`) deletes the object and the row and returns `documentContentMismatch`.
- **Compression.** JPEG, PNG and WebP are re-encoded with sharp after upload (`src/lib/forms/compress.server.ts`): rotated upright, fitted within 2000px, WebP quality 80, EXIF/GPS removed. The copy goes under a new key; the original is deleted only after the row points at it. PDF and HEIC are stored as uploaded (prebuilt sharp can't decode HEIC). Compression failure is non-fatal.
- **Account delete cleans R2.** `deleteUserDocuments()` in `src/lib/forms/documents.server.ts` removes every file a member uploaded and throws if any fails, so the account is kept and the delete can be retried. Called from `members.delete` (which uses `deleteMany` and so bypasses Better Auth hooks) and from Better Auth's `databaseHooks.user.delete.before` in `src/lib/auth.ts`.
- `src/lib/storage.ts` gained `getObject`, `readObjectStart` (ranged GET) and `putObject`.

Not yet tested through a real in-app upload against the live bucket.

## External services

| Service | State |
|---|---|
| Turso | Configured |
| Upstash Redis | Configured |
| Cloudflare R2 | Bucket `cog-documents` created, keys in local `.env`, CORS rule needed for `PUT` with `content-type` from each site origin. **Not yet added to Vercel env.** |
| MSG91 | Not connected. COG is doing DLT registration (guide in `client-docs/`). Every OTP and SMS prints to the server console until the keys are set. |
| Razorpay | Not started. Phase 3 uses test keys. |
| Sanity | Not started. Phase 3. |
| Turnstile | Not started. Security phase. |

## Lessons and gotchas

- **Uploads go browser → R2 directly** with a presigned PUT, because Vercel caps request bodies at 4.5 MB. Server-side processing (signature check, compression) runs after the upload, in `confirmUpload`.
- A CORS error on upload was a wrong `R2_BUCKET` value (`cog-document` vs `cog-documents`). Check the bucket name before suspecting the CORS rule. Restart the dev server after changing `.env`.
- Env values in `storageEnv` only need `min(1)`, so placeholder values pass validation and fail at request time.
- In development Next 16 prints "uncached data … `connection()` outside Suspense" warnings on `/profile` and `/my-applications`. They come from `getSession()` in the protected layout (which already sets `instant = false`) and are dev-only; the build passes. A possible silencer is `experimental.instantInsights.validationLevel: "manual-warning"`, not applied.
- `db.user.deleteMany` skips Better Auth hooks; anything that must run on user delete has to be called explicitly there too.
- Cloudflare has no hard spending cap for R2. The owner wants the client's bill to stay at zero: set a usage alert in Cloudflare. An in-app storage cap was discussed (block uploads past 9 GB with a toast "storage is full, contact the development team") but **not approved or built**.

## Client documents

`client-docs/` (untracked, not for the repo): `COG_DLT_and_MSG91_Setup_Guide.pdf` and `COG_Phase_2_Plan.pdf`. Both were generated from HTML with headless Chrome. They are written for non-technical readers, name no specific email address, and contain no time estimates or SMS templates (templates are the dev team's work).

## Open items

- Test a real upload end to end (compression, wrong-type rejection, 2 MB limit).
- Add the R2 variables to Vercel. Never set `EXPOSE_OTP_TO_BROWSER` there.
- Set a Cloudflare usage alert on R2.
- Phase 3 work in `docs/phase-3-plan.md`.
- Everything listed under "Known gaps" in `CLAUDE.md` (security and go-live items).
- COG content still owed: see section 4 of `docs/progress/phase-1.md`.
