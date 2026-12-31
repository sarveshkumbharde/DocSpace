# AI workflow and verification

The user supplied AGENTS.md and asked Codex to implement the assignment. The user later retained GitHub and deployment. Codex inspected the workspace, wrote the local implementation, reviewed installed APIs and ran the checks below. No earlier design conversation or independent human sign-off is assumed.

| Task | Reviewed output and decision | Evidence |
| --- | --- | --- |
| Scaffold and dependencies | The directory contained only AGENTS.md. Use one npm package with two TypeScript build targets. npm 10 hit an internal dependency resolution error while adding development packages. npm 11 resolved the lockfile. | The installed Node 22.15 and npm 10.9.2 subsequently completed a clean install. |
| Restrict rich text | Inspect the installed Tiptap schema. A validator checking only ordered-list start would miss the nullable type attribute. Validate both and reject unknown keys before schema conversion. | Formatted PostgreSQL round trip, malformed-tree tests and ordered-list reload in Chrome. |
| Protect edits and access | Review the one-request save queue and the second permission read after locking. Test a waiting editor during an uncommitted revoke. | PostgreSQL confirmed a blocked writer, then 404 with no version change after commit. Competing saves produced one 200 and one 409. |
| Browser review | A screenshot showed a narrow desktop list because Tailwind applied display table to the class named table. Rename that class. Split the editor after Vite reported a 775 kB JavaScript bundle. | Desktop and 360px captures inspected. The rebuilt entry and editor were approximately 359 and 419 kB before compression. |
| Local delivery | A shell policy blocked launch commands with inline environment overrides. Used the root npm scripts and the ignored local environment file. An immediate listener restart initially reused a closed HTTP connection. Retested with fresh connections and a separate Node process restart. | Readiness, direct routes, authenticated readback and matching saved-document digest after restart. |

## Local checks performed

- `npm ci --cache .local/cache` completed and npm reported zero vulnerabilities in that run. This is a dependency audit snapshot.
- `npm run db:migrate` and `npm run db:seed` succeeded against the local PostgreSQL 18 instance and succeeded again on existing data. A separate restricted runtime login could read the app tables and lacked user insert privileges.
- `npm run typecheck` passed. `npm test` passed 13 tests in two files. Six API tests use Supertest and a dedicated PostgreSQL database. Seven save tests include four parameterized blocked statuses.
- `npm run build` succeeded. `npm start` served the compiled client, readiness and API. HTML document URLs returned the SPA and JSON requests to the same client path returned 404.
- Codex used a local Playwright harness with headless Chrome and inspected screenshots, including the account picker in the README. The harness was a local verification aid outside the npm test suite. Checks covered Alice creating, renaming and saving formatted text, refreshing, switching lists, granting Bob access in a separate browser context, Bob editing, Alice retaining a conflicting draft and reloading, Viewer restrictions, revocation, Charlie denial, invalid and valid import, export, navigation while dirty and account switching. The development and compiled apps were exercised. The compiled run also checked numbered lists and the exported file contents.

## Remaining review

The project owner should review and personalize this note before submission. Repeat the README walkthrough manually, especially keyboard interaction, mobile touch use and copy-before-reload. Automated browser checks do not establish accessibility conformance. No hosted Supabase connection, public URL, production cookie over HTTPS, proxy configuration, cold start or hosted restart was verified. The user is handling publishing and deployment.

## Supabase configuration follow-up

The user chose to configure the Supabase connection personally. Codex added a read-only database check and URL validation to catch the existing local migration override when switching to a Supabase runtime URL. The existing private environment file remained unchanged. The local database check found all three demo accounts. The updated suite passed 15 tests including two configuration tests, and the production build passed. A live Supabase connection remains unverified.

## History, search and deletion follow-up

The user requested the discussed enhancements, kept the demo login and confirmed deployment was complete so owner-only deletion could be included. Codex implemented the database migration, API and UI and reviewed the changes against the earlier lock ordering and save queue.

- A read-only Supabase check connected with verified TLS, found three accounts and identified the pending history migration. The user is applying the migration in the SQL Editor. No hosted writes were made during this follow-up.
- On local PostgreSQL, EXPLAIN ANALYZE with 20,000 temporary documents showed an owned cursor page using the partial ordering index. A selective substring search initially filtered roughly 20,000 rows. After changing to escaped ILIKE and adding the optional trigram index, the plan used a bitmap index scan. Benchmark fixtures were rolled back. These local plans do not establish hosted latency or throughput.
- The expanded tests hit the per-IP request limit when sharing one application instance. The test harness now starts a fresh app for each API test with the same rate limits. The final npm test run passed 21 tests in three files. Coverage includes a blocked save timing out and succeeding on retry, a restore racing an editor save, retention and rollback, permission checks, paging ties, literal search characters and soft deletion. A separate transaction verified that the restricted runtime grants allow the history trigger to work.
- npm run build passed including TypeScript. Headless Chrome exercised the compiled app against the dedicated local database. The checks included loading another page, searching, formatted preview, restoring a revision and refreshing, canceling and confirming deletion, and existing collaboration and import flows. Desktop and 360px screenshots were reviewed. The mobile save indicator was grouped with the version and time after the first review.

## Security and migration verification

After the project owner applied 002_history.sql, Codex verified all three new columns, both new indexes, the checkpoint trigger and the three demo accounts in Supabase. The read-only checks found no docspace schema usage for anon or authenticated, and no direct table grants for those roles or PUBLIC. The current runtime login could create schema objects. The owner requested SQL to run personally. The role changes were tested inside a rolled-back local transaction only.

The client now sends an account precondition to stop a stale tab using another tab's new cookie. The cookie remains the only identity source. New regression checks cover account switching, production cookie attributes, framing restrictions and Origin validation. The updated suite passed 23 tests, npm audit reported zero known vulnerabilities, and the production build passed. Chrome opened the dashboard, document, history, sharing UI and shared list and logged out against Supabase via the compiled app without writing hosted documents. Write workflows used the dedicated local test database. No hosted service redeployment or independent security audit was performed.
