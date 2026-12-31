# AGENTS.md — DocSpace (Ajaia full-stack assignment)

## 0. Mission and operating rules

Build and ship a lightweight, shared rich-text document editor in 4–5 hours. The assignment evaluates coherent product scope, full-stack implementation, persistence, sharing, deployment, tests and mature use of AI. This file is the implementation specification, not a claim that anything is already implemented. Use the existing repository if present; inspect it before changing files. If empty, scaffold the project below. Do not overwrite unrelated work.

- Deliver a working vertical slice early; prefer straightforward, typed code over abstractions. Use a modular monolith, one origin, one database, one deployment.
- Execute phases in order. Timebox optional work; prioritize deployment and smoke tests over visual extras. Do not add features not specified below. Do not ask for routine confirmations; stop only for unavailable credentials, destructive operations, or genuine blockers. Continue other work if blocked.
- Never invent test results, live URLs, deployment status, screenshots, security guarantees, or AI workflow history. Record actual commands and observed results. No secrets in Git, client bundles, logs, or sample files. Do not commit or push unless authorized. Do not create paid resources.
- Before adding dependencies, check official docs / installed API, use compatible stable versions, commit lockfile when authorized, and avoid unnecessary packages. Pin Node 22 and use npm. Use strict TypeScript, no gratuitous `any`, and simple accessible React components.
- Write `README.md`, `docs/ARCHITECTURE.md`, and `docs/AI_WORKFLOW.md`. Track completed vs unverified items. Make it possible for a reviewer to try the app without paying or requesting credentials.

## 1. Product and scope

Name: DocSpace. A clean, responsive document workspace for a small internal team.

**Required (P0):** seeded demo identities and signed server-issued session; create, rename, edit, save and reopen a document; rich text (bold, italic, underline, headings, bullet and numbered lists); import UTF-8 `.txt` into a new editable document; share with an existing demo user; My Documents and Shared with Me; durable PostgreSQL storage; server-side object authorization; input validation; error handling; at least one meaningful automated test; public deployment; setup, architecture and AI workflow notes.

**P1 (design and implement the first four as part of the basic save/share slice, not a separate project):** debounced autosave with manual Save, version-based conflict detection, viewer/editor permissions, revoke access; title search, skeletons/empty states and responsive polish as time permits. Do not claim live co-editing. Search is client-side over returned metadata; no full-text search or pagination required for demo.

**P2 only after P0/P1 essentials are verified:** export current document as plain text, using the editor's plain-text output and a browser download. No extra service.

**Excluded:** real-time editing, presence, CRDTs/Yjs, WebSockets, document history, comments, public links, email invitations, registration, external OAuth, DOCX/PDF/Markdown import, image embedding, AI/LLM inside product, Redis, queues, microservices, Kubernetes, cloud object storage. Plain-text import deliberately meets file requirement. Do not implement a fake presence badge.

## 2. Stack and topology

- Frontend: React + Vite + TypeScript, Tailwind CSS (follow the installed major version's setup), React Router, TanStack Query (lists/details/shares; no background refetch replacing unsaved editor state), Lucide React, Tiptap v3 (`@tiptap/react`, `@tiptap/core`, `@tiptap/starter-kit`, `@tiptap/pm`). Use shared StarterKit config, including underline already provided by v3. Disable Link, code block, inline code, strike, horizontal rule, blockquote unless intentionally supported; restrict headings to levels 1–3. Keep the same extension config on client and server. No images, embeds, arbitrary HTML or custom styles. Ensure CSS renders lists and headings; Tailwind preflight removes browser defaults.
- Backend: Node.js 22, Express (stable compatible major), TypeScript, `pg`, Zod, `jsonwebtoken`, `cookie-parser`, Helmet, Multer (current patched stable release), `express-rate-limit`. Vitest + Supertest; add `tsx` for dev/scripts as useful. Use built-in crypto UUIDs or PostgreSQL gen_random_uuid().
- Database: Supabase-managed PostgreSQL; raw parameterized SQL with a small `pg.Pool` (e.g. max 5). Local PostgreSQL via Docker Compose optional (not required when using Supabase). Avoid Prisma in this timebox to keep SQL migration and conditional update explicit.
- Deployment: one Render Node web service. Express serves built Vite assets plus SPA fallback (non-API GET requests accepting HTML only; API 404s always JSON). Vite dev server proxies `/api` to Express. Browser uses relative `/api` only. No separate frontend host, no permissive CORS, no database credentials in frontend.
- Use npm workspaces (`client`, `server`, `shared`) with root scripts or an equally simple single-repo layout. For workspaces ensure shared package builds first, its Node runtime exports resolve in compiled output, and both TS builds actually work. Do not waste time on a monorepo framework. Use one module system consistently (e.g. ESM with NodeNext server settings and correct `.js` relative import paths). `npm ci`, `npm run build`, `npm start`, `npm run test` must be usable from root.

```mermaid
flowchart TD
  A[Owner browser] --> F[React and Tiptap]
  B[Collaborator browser] --> F
  F -->|Same-origin HTTPS JSON / multipart| API[Express API + static frontend]
  API --> M[Session auth / validation / rate limits]
  M --> S[Documents / Sharing / Import services]
  S --> R[Parameterized SQL repository]
  R --> DB[(Supabase PostgreSQL)]
```

## 3. Suggested repository structure

```text
.
├── AGENTS.md
├── README.md
├── .env.example
├── .gitignore
├── .node-version
├── package.json
├── package-lock.json
├── render.yaml                 # optional blueprint; document manual setup too
├── compose.yaml                # optional local DB
├── client/
│   └── src/
│       ├── app/                # router, query provider
│       ├── pages/              # Login, Dashboard, Editor, NotFound
│       ├── features/
│       │   ├── auth/
│       │   ├── documents/      # cards, list, import, search
│       │   ├── editor/         # toolbar, editor, save coordinator
│       │   └── sharing/        # share dialog, access management
│       ├── components/         # reusable UI, feedback
│       └── lib/api.ts          # typed fetch, consistent error handling
├── server/
│   ├── src/
│   │   ├── app.ts              # createApp, no listen on import
│   │   ├── index.ts            # env, listen, graceful shutdown
│   │   ├── config/env.ts
│   │   ├── db/                # pool, repository helpers
│   │   ├── middleware/        # auth, origin, error, request-id
│   │   └── modules/           # auth, documents, shares, import
│   ├── migrations/001_init.sql
│   ├── scripts/               # migrate, seed
│   └── tests/
├── shared/                    # editor extension config and API types
└── docs/
    ├── ARCHITECTURE.md
    └── AI_WORKFLOW.md
```

Collapse folders rather than invent interfaces or generic repositories for three tables. Routes -> middleware -> service/repository -> database. Separate `createApp` from listen for Supertest. Use transactions with a checked-out client, rollback on error and release in finally. Never run unrelated statements through pool.query inside a transaction.

## 4. Database model

Keep app tables in a non-exposed schema `docspace` (not Supabase public API schema), and qualify SQL references. Do not expose this schema via Supabase Data API. No Supabase JS or browser-side database access is needed. Enable RLS with no anon/authenticated policies as defense-in-depth if appropriate; explicitly revoke public/anon/authenticated privileges where roles exist (local Postgres may not have Supabase roles). Prefer a restricted runtime DB role with only needed schema usage and table DML; migration credentials separate if available. If time forces a server-only privileged connection, document the limitation and keep it strictly secret. Server-side authorization remains mandatory; do not falsely claim RLS enforces end-user access for direct server connections.

Migration baseline (adapt naming, but preserve constraints):

```sql
CREATE SCHEMA IF NOT EXISTS docspace;
CREATE TABLE IF NOT EXISTS docspace.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  display_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS docspace.documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES docspace.users(id),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  content jsonb NOT NULL DEFAULT '{"type":"doc","content":[{"type":"paragraph"}]}'::jsonb,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (jsonb_typeof(content) = 'object' AND content->>'type' IS NOT DISTINCT FROM 'doc')
);
CREATE TABLE IF NOT EXISTS docspace.document_shares (
  document_id uuid NOT NULL REFERENCES docspace.documents(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES docspace.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('viewer','editor')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (document_id,user_id)
);
CREATE INDEX IF NOT EXISTS documents_owner_updated_idx ON docspace.documents(owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS document_shares_user_idx ON docspace.document_shares(user_id, document_id);
```

Relationships: users 1:N documents; users M:N documents through document_shares. The document owner is implicit, not a share row; prevent self-sharing in service. One row per recipient/document; repeated sharing updates role with an upsert. No passwords or upload BLOBs in this scoped schema. `version` is content/title revision, not a history table; sharing changes do not increment it. Document update timestamps are generated by the DB. Use UUIDs as identifiers, never as access control.

Store Tiptap structured JSON, not HTML, rendered React DOM, or plain text. Example:

```json
{"type":"doc","content":[{"type":"heading","attrs":{"level":1},"content":[{"type":"text","text":"Meeting notes"}]},{"type":"paragraph","content":[{"type":"text","marks":[{"type":"bold"}],"text":"Action item"}]}]}
```

Seed three public demo users (Alice `alice@example.com`, Bob `bob@example.com`, Charlie `charlie@example.com`) using fixed UUIDs or deterministic email lookup. Seed one example document owned by Alice, optionally a share for Bob; Charlie initially has no access. Use idempotent seed (`ON CONFLICT DO NOTHING`) so restarts never overwrite edits or permissions. Use fixed seed document UUID; do not seed automatically on every request. Document the DB migration/seed commands; do not run destructive reset against hosted data.

## 5. Authentication and security boundary

The assignment permits simulated users. Implement a clearly labeled **public demo account picker**, not a fake secure account system. Users select Alice, Bob or Charlie. `POST /api/auth/demo-login` accepts only one of the three seeded emails, looks it up server-side and sets a signed JWT in an HTTP-only cookie. Do not accept arbitrary user IDs or headers as identity. No passwords, signup, secrets in UI, real email or personal documents. Warn that anyone can select these demo identities and access their data; do not use private information. This demonstrates authorization under a verified session, not real-world identity proof or tenant isolation. Production upgrade is proper identity provider / auth, private accounts, audit and operational protections.

- JWT signed with high-entropy `JWT_SECRET` (>=32 random bytes), verify explicit HS256, expiry (e.g. 8h), issuer/audience, valid UUID subject and user existence (login/me or per request as appropriate). Cookie `docspace_session`: HttpOnly, SameSite=Lax, Secure in HTTPS production, Path=/, maxAge aligned with expiry. No JWT in response/localStorage. Logout clears same cookie options. Changing account must reset all client query cache and editor state; flush pending edits or prompt before leaving. Separate browser profiles/incognito for simultaneous users.
- State-changing browser requests (including login/logout and multipart) must pass exact configured `APP_ORIGIN` Origin check; reject missing/foreign origin for browser-only API. Dev use Vite proxy and preserve browser Origin. No permissive CORS; no GET mutations. Test with allowed Origin. Configure production cookie and trusted proxy settings appropriate for Render; don't indiscriminately trust arbitrary forwarded headers. Apply Helmet with same-origin-compatible CSP and keep defaults where feasible; do not globally disable security headers to fix styling.
- Resolve document access on every server request: owner, viewer, editor, or none. Owner can read/write/share/revoke; editor can read/write and rename, but cannot change sharing; viewer can read only. Unrelated or unknown document => 404 to avoid existence leak. Accessible document with insufficient permission => 403. Never trust role, ownerId, or userId from client. On revocation, subsequent server requests denied; content already downloaded cannot be recalled. Cache-control no-store on authenticated API responses.
- Parameterized SQL only. Validate UUIDs, normalized email, roles, title, content, version. Reject unknown fields. JSON body limit 1 MiB; rich JSON document max 500 KiB, max depth 32, max nodes 10,000 (including marks as appropriate). Check bounds iteratively before recursive schema parsing. Ensure no unsupported marks/nodes, malformed attributes, unsafe URLs (links disabled), unknown node keys or raw HTML. Validate with shared Tiptap schema via `getSchema(extensions)`, `nodeFromJSON` and `node.check()`; also enforce allowed raw keys and attribute bounds because ProseMirror may normalize/drop invalid fields. Reject invalid data rather than silently losing it. Use canonical validated JSON. Heading levels 1–3, orderedList start safe positive integer with sensible bound, enforce actual installed schema for other attrs. Test client/server schema roundtrip. Render via editor, never dangerouslySetInnerHTML with user input.
- File upload limit, rate limits (e.g. 120 API req/min per IP, 20 login/min, 10 imports/min; tune for demo), generic client errors; don't log tokens/content or stack traces to clients. Request id, route, status, timing, safe error code logs. For DB use TLS with verification on hosted DB, no global TLS disabling; configure certificate per provider if needed. No object storage needed for bounded text import.

## 6. API contract

Prefix `/api`. JSON response shape: `{ "data": ... }`; errors `{ "error": { "code": "...", "message": "...", "requestId": "..." } }`. No body for 204. HTTP 400 invalid request, 401 missing/invalid session, 403 prohibited operation, 404 missing/inaccessible doc, 409 stale version, 413 too large, 415 unsupported file, 429 rate limited, 500 unexpected error. Health may use 503 on DB failure. Map malformed JSON/Multer errors explicitly. Use appropriate no-store headers for user data.

| Method | Route | Behavior |
| --- | --- | --- |
| GET | /healthz (outside /api) | DB readiness via SELECT 1, no secrets; 200/503 |
| POST | /auth/demo-login | `{email}`; set cookie, return current user |
| GET | /auth/me | Return `{id,email,displayName}` or 401 |
| POST | /auth/logout | Clear session, 204 |
| GET | /documents | Accessible metadata only, sorted updatedAt desc; owned and shared distinguished |
| POST | /documents | `{title?}`; default Untitled document; 201 with detail |
| GET | /documents/:id | Accessible detail incl. content/version/effectiveRole |
| PATCH | /documents/:id | `{title?,content?,version}`; at least one change; owner/editor; returns new title/version/updatedAt |
| POST | /documents/import | multipart field `file`; import UTF-8 .txt to new owned doc; 201 detail |
| GET | /documents/:id/shares | Owner only; list recipients and roles |
| PUT | /documents/:id/shares | Owner only; `{email,role}` upsert share, return recipient/role |
| DELETE | /documents/:id/shares/:userId | Owner only; revoke share; 204 (idempotent for absent row) |

The table uses paths relative to `/api` except `/healthz`. Register import before dynamic document routes where route matching could collide. Do not add document deletion unless P0/P1 and deployment are finished (not required).

List response metadata: `id,title,owner:{id,displayName},effectiveRole:'owner'|'editor'|'viewer',version,updatedAt,createdAt`. Detail adds `content`. Share response includes recipient `{id,email,displayName}` and `role`. `GET /documents` use a join filtered to current user (owner OR matching share); never retrieve everybody's docs then filter in JS. Never return unrelated users' content or full accounts. Share modal can show the three known demo emails as suggestions; server still validates recipient, forbids self-share, handles unknown email with 400/404 as documented.

## 7. Save, concurrency and sharing correctness

### 7.1 Server-side serialization

Use optimistic version checking plus a short transaction. To give deterministic ordering between revocations and writes, acquire the same document row lock for all mutations to an existing document (content/title save, grant, role change, revoke). In a transaction at PostgreSQL default READ COMMITTED:

1. `SELECT id, owner_id, version FROM docspace.documents WHERE id=$1 FOR UPDATE` (lock document row; if absent return 404). Never reveal locked-row info before auth check. Keep all DB work on same checked-out connection.
2. In a separate SQL statement after acquiring the lock, check current user's effective permission (owner or share). This allows a fresh read after waiting on a prior grant/revoke. Return 404 if no access; 403 if accessible but read-only / non-owner trying to manage shares.
3. For document PATCH, verify `expectedVersion === version` else 409 `VERSION_CONFLICT` (can include current version only if still authorized; avoid returning data unnecessarily). Use a version predicate on update too. Validate large content before starting lock, and never perform network calls while holding locks.
4. `UPDATE docspace.documents SET title=COALESCE($2,title),content=COALESCE($3::jsonb,content),version=version+1,updated_at=now() WHERE id=$1 AND version=$4 RETURNING id,title,version,updated_at;` use parameterized values, stringify validated content and bind null for omitted fields. No null accepted in PATCH. If unexpected zero rows, rollback and return 409 or appropriate error.
5. For grant/revoke, perform INSERT ... ON CONFLICT ... DO UPDATE or DELETE after owner check under lock. Commit and release. All write paths follow same lock order. GET/list use one permission-filtered SQL query; no locking necessary. Never hold a transaction across browser editing.

This is not a live merge algorithm. If two editors both load version 5, the first committed save creates version 6; the second receives 409 instead of silently destroying work. If revocation commits first, later writes fail. If a write commits first, it was authorized at that point. Test concurrency with two real DB requests when possible.

### 7.2 Frontend save coordinator

Implement one focused hook/controller per editor instance; no overlapping mutations for the same document. Use a ref/queue or small state machine with `serverVersion`, `latestDraft` (title + JSON), `editGeneration`, `inFlight`, `dirty`, `blockedConflict`, and current document/account context. Debounce ~800 ms after last input. Initialize once from GET; use `setContent(...,{emitUpdate:false})` or equivalent so loading does not mark dirty. Reset on doc/account change; do not apply late responses from earlier context.

- Every local title/content change updates the draft, generation, and dirty flag. Keep blank title draft locally if user is typing, validate on blur/save; show error and do not falsely report Saved. Manual Save (and Ctrl/Cmd+S when editor active) flushes same queue, not a separate request.
- Snapshot the latest draft and version when sending, exactly one PATCH at a time. On success update serverVersion even if newer edits exist. Clear dirty only if no newer edit generation; if newer edits occurred, schedule/flush newest snapshot using new version. Never replace editor with stale server response or automatically reinitialize from query cache.
- Expose `Unsaved changes`, `Saving…`, `Saved`, `Save failed — Retry`, `Conflict — review latest version`. On transient/network failure keep draft and allow explicit retry (no tight loop). Lost successful response may cause 409 on retry; safe conflict path is acceptable. On 401/403/404 stop autosave and keep local content available to copy while notifying session/access change. No writes from viewer UI.
- On 409 pause autosave; preserve unsaved local content. Offer Copy my draft (plain text, note formatting loss), or create a new owned copy if implemented quickly; provide explicit Reload latest with confirmation of discarded local edits. Do not auto-overwrite remote version. No automatic merge or force save. Invalidate list metadata after confirmed save, but prevent detail refetch from stomping drafts. When viewer explicitly reloads/reopens, new persisted content appears.
- Guard navigation/account switch with unsaved/failed/conflict drafts: try flush and await; if cannot save, prompt before discard. Use browser beforeunload only while dirty/in-flight (no false guarantee of async save on close). Page reload after Saved must preserve content. If using internal router blocking, verify actual supported router mode; a shared guarded navigate for explicit app navigation plus beforeunload is acceptable if limitations documented. Do not implement localStorage draft recovery for this public shared identity demo.

## 8. File import

Choose one reliable, product-relevant feature: `.txt` upload creates a new document. UI clearly says “UTF-8 .txt only, up to 256 KiB.” The upload is not a persistent attachment.

1. Auth/origin/rate checks before parsing. Multer memoryStorage with one file, 256 KiB max, bounded parts/fields. Reject missing or extra files/fields. Require `.txt` case-insensitive; MIME is advisory (allow text/plain or generic octet-stream/empty if content valid); reject obviously incompatible media, invalid UTF-8 (`TextDecoder('utf-8',{fatal:true})`), NUL and binary-like control chars. Normalize BOM and CRLF/CR to LF, allow tabs/newlines; reject empty/whitespace-only file. Cap text lines/nodes and final serialized JSON size.
2. Use basename without extension, normalize slash/backslash and trim/truncate to 120 chars (fallback Imported document). Never write filename to filesystem or use as HTML.
3. Convert each line to a paragraph node with text, empty line to paragraph without empty text node. Raw markup e.g. `<script>` becomes literal text. Do not parse imported text as HTML. Validate using the same schema and limits as normal content. Insert document atomically with current user as owner; return 201.
4. Client shows uploading/error, disables duplicate submit while pending, refreshes list and navigates to new doc on success. Keep original file only in request memory, then discard. No bucket, no disk, no queue.

If time remains prefer export over more import types. Document why no DOCX/PDF or retained file storage.

## 9. UI and interaction design

Use clean light neutral workspace, one blue accent, consistent whitespace, readable font, standard focus states and accessible controls. No decorative dashboard charts or complex animation. Use plain CSS if Tailwind setup blocks progress. Aim for desktop and mobile 360px width; toolbar wraps or horizontally scrolls.

- `/login`: simple brand, explanation of public demo mode, 3 clearly labeled user buttons, error state. Redirect authenticated session to dashboard as appropriate.
- `/`: header with current name and switch/sign-out; sidebar or tabs My Documents / Shared with Me; prominent New document and Import .txt; optional title search. Cards or rows show title, owner/effective role, last edited. Loading, empty and retry states. Open by `/documents/:id`. No unauthorized title leaks.
- `/documents/:id`: top bar Back, title input (owner/editor only), save indicator, manual Save, Share (owner only), effective role chip. Toolbar includes bold, italic, underline, heading selector/ H1–H3, bullets, numbered lists, undo, redo; active state reflects editor selection. Tiptap content area with readable width, wrapping and CSS for headings/list markers. Use `useEditorState` or supported subscription for active toolbar state in v3. Viewer toolbar hidden/disabled, editor `editable:false`, title not editable. The role comes from server, not guessed on client.
- Share dialog: owner label, recipient email, Viewer/Editor select, grant action, existing access list with change role and remove. Duplicate share updates role. Show success/error and disabled pending controls. Accessible modal via native dialog or lightweight accessible component: labels, Escape, focus return. No emails actually sent. Recipient accesses by account switch and Shared with Me.
- No unsafe HTML previews; use plain React text for metadata. Handle 401 redirect and 404 generic Not found/no access; do not expose existence. Ensure API errors produce usable messages. Add inline status or toast, not both redundantly.

## 10. Testing and quality gate

At minimum implement automated integration-like API tests with Vitest + Supertest against a **dedicated test PostgreSQL** (local Docker DB or separately provisioned test DB). Use `TEST_DATABASE_URL`, never reset or truncate production/demo DB; refuse if same as runtime DATABASE_URL and require explicit safe test DB configuration. Use isolated test schema/database or transaction-safe setup; no parallel tests sharing mutable fixtures. If DB unavailable, run real handler/service tests with injected test repository plus pure validation tests, disclose that DB integration/concurrency is unverified; do not present mocks as database evidence. Prefer actual DB tests over mock-only suite.

Prioritize these tests (automate at least access denial and conflict when possible):

1. Unauthenticated GET documents => 401; wrong/missing origin on mutations => 403.
2. Alice creates a doc, updates title/content, reads it with formatting intact (JSON equality canonicalized).
3. Charlie guesses Alice's document UUID => GET and PATCH 404, share management 404; list excludes it. This is meaningful object-level authorization coverage.
4. Alice grants Bob viewer; Bob can read/list shared but PATCH and manage share => 403. Upgrade Bob to editor; PATCH succeeds but sharing still forbidden. Revoke => 404 on Bob's subsequent reads/writes.
5. Both editors save same expected version concurrently: exactly one 200, one 409; persisted revision/content is winner. Use actual DB for this test to validate transaction semantics.
6. Import text with HTML-like text, CRLF and blank lines; assert literal text nodes and correct owner. Reject unsupported extension, invalid UTF-8, oversized payload, malformed rich text, invalid title and UUID.
7. Unit test save coordinator if time: edit during in-flight save preserves newest draft/version; conflict pauses; switching account ignores stale callbacks. Do not skip manual behavior checks even if tests pass.

Manual reviewer smoke test: Alice creates document, formats bold/italic/underline/heading/list, rename, wait for Saved, refresh; import a .txt; grant Bob Editor, open as Bob in incognito, change and save; Alice reopens and sees edits; grant Viewer and verify read-only, try direct PATCH in tests; revoke; check Charlie never sees doc. Simulate two tabs saving same version; conflict shown and draft retained. Check file errors, mobile layout and account switch. Run typecheck/build/test and record actual output. Verify hosted `/healthz`, UI and same-origin auth cookie; run public smoke flow with real deployed link in separate browser session.

## 11. Deployment and configuration

Local instructions (adapt to real scripts, keep accurate):

```bash
npm ci
# copy .env.example to .env, configure DB and random JWT secret
npm run db:migrate
npm run db:seed
npm run dev
npm run typecheck
npm run test
npm run build
npm start
```

Use root env loading explicitly for workspace scripts (do not rely on cwd). Example config:

```dotenv
NODE_ENV=development
PORT=3000
APP_ORIGIN=http://localhost:5173
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/DB
# optional separate migration connection; use DATABASE_URL if absent
# MIGRATION_DATABASE_URL=
# optional hosted CA path or provider-supported SSL configuration
# DB_CA_CERT_PATH=
JWT_SECRET=replace-with-generated-random-secret
# TEST_DATABASE_URL=postgresql://...dedicated-test-db...
```

Generate JWT secret locally, e.g. `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Ignore .env and real certificate/secret material where appropriate; never publish DB password. For local production-build smoke use correct local APP_ORIGIN pointing at Express and development/non-secure cookie if HTTP; hosted uses Secure cookies. Vite proxy `/api` to localhost:3000 (and optionally `/healthz`). Host Express on `0.0.0.0` and `process.env.PORT`; respect Render's port. On SIGTERM close HTTP listener and pool. Use an absolute resolved static path independent of working directory; test direct SPA route reloads. Express 5 wildcard syntax differs from v4; use compatible SPA fallback rather than copying outdated `app.get('*')` blindly.

Supabase: create free project, choose region close to Render; use dashboard Connect -> session pooler (port 5432, IPv4-compatible). URL-encode password; use verified TLS (provider CA if needed). Run migration/seed once via local secure env or documented SQL editor/script. If using SQL editor, seed SQL should match runtime fixtures. Verify connection before deployment. Free project may pause; check actual provider availability before submission.

Render: connect GitHub repo, free Node web service, build `npm ci --include=dev && npm run build`, start `npm start`; health check `/healthz`. Configure `NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET`, `APP_ORIGIN=https://<actual-service>.onrender.com` and CA config if needed; do not set placeholders in a live deploy. Node 22 via .node-version or explicit compatible package engine. Build must include devDependencies, runtime dependencies must be in dependencies. Migrate/seed from local machine before service deploy (free tier may not support pre-deploy command/shell). If blueprint used, set secrets sync:false; do not assume Codex has provider credentials. Confirm deployed URL and login/save/refresh/share. Render free service can cold-start after inactivity and free hosting has no production SLA; warn reviewer and keep database external. No paid service required for reviewer. If account credentials or platform quota block actual deploy, provide exact remaining actions and mark requirement incomplete; never fabricate deployed URL.

Official reference links (checked for core behavior during design):
- https://tiptap.dev/docs/editor/extensions/functionality/starterkit
- https://tiptap.dev/docs/editor/api/commands/content/set-content
- https://supabase.com/docs/guides/database/connecting-to-postgres
- https://render.com/docs/free
- https://render.com/docs/web-services

## 12. Time budget and execution order (270 minutes target)

| Elapsed | Time | Deliverable |
| --- | ---: | --- |
| 0:00–0:25 | 25m | Scaffold, env, DB migration/seed, test DB plan, create hosting project if possible |
| 0:25–1:15 | 50m | Auth, document list/create/read/PATCH, authorization, save revision transaction; API tests baseline |
| 1:15–2:15 | 60m | Dashboard, Tiptap, toolbar, title, autosave coordinator, navigation and conflict states |
| 2:15–2:55 | 40m | Share endpoints/modal, role/revoke checks, .txt import and validation |
| 2:55–3:25 | 30m | Automated tests, manual workflows, typecheck and production build; fix core bugs |
| 3:25–4:00 | 35m | Deploy on Render, connect hosted DB, smoke test real URL and cold start |
| 4:00–4:30 | 30m | README/architecture/AI note, UX polish, final validation; export only if everything passes |

Hosting provisioning can run during earlier phases if user handles dashboard; do not postpone account/DB setup until final hour. At 3h30 stop all optional features. Reserve remaining 30 minutes if 5 hours available for deployment fixes. If behind, drop export/search/decorative polish, keep mandatory editor/upload/share/persistence/test/deploy and truthful limitations. If forced to cut a P1 permission feature, maintain a simple safe share role and server auth; do not ship a broken authorization or autosave path. Explicit Save with correct behavior is better than broken autosave; disclose downgrade if required.

## 13. Documentation deliverables and reviewer demo

README: product summary, feature list, actual live URL (or clearly mark unavailable), screenshot only if actually captured, public demo identities, import limit, stack, prerequisites, env, local and production commands, test instructions, deployment caveats, limitations, architecture and AI note links. Reviewer can use public demo without signup/payment. Explain accounts are deliberately public, not real confidential workspace. Do not claim enterprise/production-ready deployment.

Architecture note: module diagram, DB relationships, role matrix, save flow and locking, JSONB choice, text import, deployment topology, security boundaries, tradeoffs and future improvements. Distinguish production-minded architecture from demo operations/identity. Future: private auth, tenant isolation, backups, monitoring, distributed rate limit if horizontally scaled, pagination, audit trails, CRDT only if live simultaneous editing becomes requirement.

AI workflow note: record ACTUAL use (ChatGPT design, Codex code generation/review if used; other tools only if used), which tasks benefited, at least one real change or rejected suggestion and why, tests/manual verification actually performed, limitations and human review. Do not generate fake anecdotes or claims. Maintain a short log while coding, with prompt/task summary, output reviewed, decision, verification. Example potential review items (not historical facts): reject trusting client userId, avoid raw HTML, fix overlapping autosave, use shared DB instead of ephemeral disk. User must review and customize final note before submission.

## 14. Definition of done and final Codex response

- [ ] Public demo login works; account switch clears cached state.
- [ ] Create, rename, rich text, save and reopen preserve formatting.
- [ ] Import valid text and reject invalid/oversize files.
- [ ] Owner grants another user access; dashboard separates owned/shared; server checks each route.
- [ ] No unauthorized access via UUID changes; viewer cannot write if roles implemented; revoke and concurrency work if included.
- [ ] Data persists after refresh and deployment restart; verify what can be observed and state what is untested.
- [ ] At least one meaningful automated test actually passes; build/typecheck pass; document exact commands.
- [ ] Real public deployment reachable without payment; actual URL and smoke results recorded or blocker explicitly identified.
- [ ] README, architecture and actual AI note complete; no secrets committed.

At completion summarize changed files, implemented and omitted features, actual test/build results, deployment URL if verified, setup instructions, known risks and blockers. Review git diff for secrets/debug output. Do not call app production-ready merely because code is modular. If user needs to act (hosting credentials), state the smallest exact next steps.

Start now by inspecting repository and implementing the first vertical slice; do not merely restate this plan.
