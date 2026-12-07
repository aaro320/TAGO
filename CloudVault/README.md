# CloudVault
Private cloud file manager built with Next.js App Router, TypeScript, React, Tailwind and Supabase. No seed data or fake services. The included UI uses a local shadcn-style button rather than a full shadcn registry installation.

## 1. Supabase
1. Create a new project at https://supabase.com/dashboard.
2. Open SQL Editor and execute `supabase/migrations/001_cloudvault.sql` once. It creates the seven tables, private `vault` bucket, policies and RPC functions.
3. Under Authentication, enable email/password and email confirmation. Configure SMTP for reliable production confirmation/recovery emails.
4. Set Authentication URL Configuration Site URL to your production Vercel URL. Add `http://localhost:3000/auth/callback` and `http://localhost:3000/auth/callback?next=/reset` as redirect URLs; add equivalent production URLs. For Google, configure an OAuth web client in Google Cloud, using the Supabase callback URL shown by the Google provider settings, then enable Google in Supabase and enter its client ID and secret there.
5. Copy the project URL and anon/public key from project settings. Never use the service-role key in the browser.
6. Copy `.env.example` to `.env.local` and fill both variables.

## 2. Local development
Use Node.js 22 and npm. Run `npm install`, `npm run test`, `npm run typecheck`, `npm run build`, then `npm run dev`. Open http://localhost:3000. Commit the generated package-lock.json after a successful install. Review dependency audit before production.

## 3. GitHub and Vercel
Create a GitHub repository, extract this ZIP, and run `git init`, `git add .`, `git commit -m "Initial CloudVault"`, `git branch -M main`, `git remote add origin YOUR_REPOSITORY_URL`, `git push -u origin main`. Import the repository into Vercel, choose Next.js, set both environment variables from `.env.example` in Project Settings, and deploy. Configure the final site URL and redirects in Supabase. No service role key is needed.

## Design decisions and limitations
- 50 MiB per file, 1 GiB per user (including trash and incomplete uploads). Actual Supabase project quotas may be lower. Direct uploads use XMLHttpRequest progress, not resumable TUS. Failed uploads attempt cleanup; interrupted reservations appear in Trash for manual removal.
- Sharing is account-based, not public links. Viewer permits preview/download; editor additionally permits rename. Recipients must be verified registered users. Revocation blocks new signed URLs; previously issued URLs can last up to 120 seconds.
- Browser previews for PDF, supported image/audio/video formats. Office and ZIP files can be stored/downloaded but do not have native document previews. No file contents editing. Empty folders may be deleted; folder trash/move is not implemented. Recent files are sorted by last modification, not last access. Activity logs cover file lifecycle operations, not all user actions.
- Storage size is checked on finalization and quota reservations are serialized, but malicious clients could upload an object larger than its reservation before finalization; production hard-quota enforcement needs trusted upload mediation or reconciliation. Extension/MIME checks are not malware scanning. Add scanning, rate limiting, orphan cleanup, backups and security review before public production use.
- All metadata operations run against real Supabase. Dashboard route verifies the session server-side; RLS and RPC permissions enforce data access. Signed URLs are bearer URLs; do not share them inadvertently.

## Verification
`npm test` runs static package checks only. Dependency installation was blocked in the creation environment by registry DNS/network access, so no full TypeScript check, production build, browser test, or live Supabase integration test was completed. Do not treat this as a certified production build.

After configuring Supabase, test with two separate verified accounts A and B:
- Register, confirm email, sign in/out, Google sign-in, recovery, and protected dashboard redirect.
- Create nested folders; upload each supported file format; check progress, size, reload persistence and cross-device access.
- Verify unsupported types and >50 MiB uploads fail. Verify the quota with concurrent reservations. Check that failed uploads can be removed.
- Verify B cannot read A's unshared metadata or storage objects, even via direct API. Share as viewer; B can preview/download but cannot rename. Share as editor; B can rename but cannot trash/move/share. Revoke and verify new signed URLs are denied.
- Verify favorites, search, sorting, filtering, grid/list, theme, rename, move, trash, restore, and permanent deletion. Verify storage objects disappear after deletion.
- Verify RLS for every table and test malicious direct API requests. Review signed URL expiry and account settings.
