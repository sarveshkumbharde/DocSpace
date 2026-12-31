# DocSpace architecture

## Request path

```mermaid
flowchart LR
  A[Owner browser] --> UI[React and Tiptap]
  B[Collaborator browser] --> UI
  UI -->|relative /api| E[Express]
  E --> M[Origin, rate, session and validation]
  M --> R[Documents, sharing and import]
  R -->|pg pool and parameterized SQL| DB[(PostgreSQL)]
```

A single npm package uses ESM and strict TypeScript. React Router handles navigation. TanStack Query manages session, metadata, details and shares. Vite and Tailwind 4 build the client. The editor loads on demand. Vite proxies API traffic locally. The compiled Express app serves `dist/public` with an HTML fallback after API routes. A proposed hosted deployment uses a single Render web service and external Supabase PostgreSQL. The project owner handles deployment. This revision was exercised locally.

## Storage and permissions

`docspace.users` owns many `docspace.documents`. Each document has one owner, timestamps, a title, a positive revision and a JSONB tree. `docspace.document_shares` joins users and documents through a composite key. The reverse lookup index supports Shared with Me. An owner and descending update time index supports listing. A grant upserts one role. Ownership is implicit. Sharing does not bump the revision.

| Caller | List and read | Rename and write | Inspect, grant and revoke shares |
| --- | --- | --- | --- |
| Owner | Yes | Yes | Yes |
| Editor | Yes | Yes | 403 |
| Viewer | Yes | 403 | 403 |
| Unrelated or revoked | Absent from list, 404 by ID | 404 | 404 |

`server/src/list.ts` and `server/src/documents.ts` filter list and detail in PostgreSQL. Only the owner can see history, restore or delete. Lists omit content. The shares query only projects recipients for the owner. A request without a session gets 401. The server checks identity on every protected request. UUIDs identify rows, and the session plus database determine permissions.

## Editing and conflicts

The shared StarterKit configuration limits rich text to paragraphs, text, hard breaks, headings 1–3, lists and bold, italic and underline marks. JSONB preserves formatting without rendering user HTML. `validate.ts` iteratively checks keys, attributes, structure and node counts before schema decoding and ProseMirror validation. Maximum depth is 32. The limits are 10,000 nodes including marks, 500 KiB of document JSON and 1 MiB per JSON request. Titles are trimmed and limited to 120 characters.

1. The editor initializes from one detail response. The page disables focus and reconnect refetches. Draft state stays separate from query data. A keyed editor and discarded detail cache isolate accounts and documents.
2. `client/src/save.ts` coalesces edits for 800 ms. Manual and keyboard saves use the same queue. Only one request runs at once. Acknowledgments advance the revision. A generation counter protects edits made while waiting.
3. Each save, grant, revoke, restore and deletion checks out one connection and locks the same document row with `FOR UPDATE`. The next statement obtains a fresh READ COMMITTED snapshot to check permission after any wait. The conditional update compares the version again and increments it. Commit or rollback precedes release. No lock remains open during editing.
4. Concurrent saves from one version yield one success and one 409. The losing tab retains its draft and pauses. Copy or export plain text before explicitly reloading. Authorization failures also pause writes. A transient error allows retry. A lost acknowledgment can lead to a safe conflict on retry.
5. Internal navigation waits for pending saves and asks before discarding unsaved changes. Browser unload warnings depend on the browser. Tab termination can still lose edits. Drafts stay in memory. Open tabs can retain downloaded content after revocation. Reopen to view others’ changes.

## Version history and deletion

`GET /api/documents/:id/versions` lists current metadata followed by up to 50 earlier checkpoints. `GET /api/documents/:id/versions/:version` fetches a single preview. The UI mounts a separate read-only editor and blocks restore while there is a dirty draft. It remounts the editing session after a successful restore to clear the previous undo stack.

The composite primary key on `document_versions(document_id, version)` supports reverse scans and single-revision lookup. The current revision lives in `documents`. On a version increment a PostgreSQL trigger snapshots the outgoing revision inside the same transaction and prunes the oldest entries. It preserves versions 1 and 2, title changes, author changes and both sides of a restoration. Other saves are grouped while a checkpoint from the last five minutes exists. Version numbers can therefore have gaps. The owner is the author of version 1. Later pre-migration authors may be unknown. A checkpoint stores the earlier author and timestamp, not the person who replaced that revision.

`POST /api/documents/:id/versions/:version/restore` and `DELETE /api/documents/:id` require a JSON body containing the expected current `version`. A stale action returns 409. Restore copies title and content inside PostgreSQL, increments the current revision and records the source revision. Delete sets `deleted_at`. All document routes exclude deleted rows. Shares and snapshots remain stored and no trash or recovery screen is provided.

## Lists and search

`GET /api/documents` accepts `scope` (owned, shared or all), literal case-insensitive `search`, `limit` (default 20, maximum 50) and an optional `cursor`. The response data contains `documents` and `nextCursor`. The cursor keeps PostgreSQL microseconds and the UUID tie-breaker. Both scopes apply access filters and fetch at most one extra row to detect another page. The owned branch can use the partial owner/time/ID index. The shared branch joins the recipient's shares. A partial GIN index supports selective substring queries when pg_trgm is installed. Short or common search terms can still require scans. Reopen the list to pick up edits that moved rows above the current cursor.

The runtime pool uses a 30-second idle timeout, an 8-second connection timeout, a 10-second statement timeout and a 3-second lock timeout. A lock timeout rolls back the change and returns 503. Retrying uses the retained draft. Title-only saves omit the unchanged JSON tree.

## Import and export

The authenticated multipart route accepts one in-memory file and no fields. It checks the filename, media type, byte limit, UTF-8 and control characters. It normalizes line endings and maps each line to a literal paragraph, preserving blank lines. The resulting tree passes the same validation and becomes a new owned row. No attachment storage, document converters or HTML parsing are required. Plain text avoids DOCX and PDF parsing complexity. Export downloads the current editor text using a browser Blob. It loses formatting.

## Operational boundaries

- The public picker proves no real-world identity. Sessions use HS256, issuer, audience, expiry and a UUID subject checked against users. The eight-hour cookie uses HttpOnly, SameSite=Lax, Path=/ and Secure in production. Separate profiles are required for simultaneous identities because tabs share cookies. Logout clears the cookie. There is no central token revocation list.
- Exact Origin checks apply to writes. Helmet, no-store API responses, size limits and per-process IP limits reduce exposure. Limits per minute are 120 API requests, 20 logins and 10 imports. Production assumes one trusted proxy hop. Request logs record ID, method, route template, status, elapsed time and safe error code.
- The runtime pool allows five connections and verifies remote TLS. Local PostgreSQL uses loopback. The migration revokes public and existing Supabase browser-role grants. Keep the schema private. The optional runtime grants restrict table operations and do not enforce end-user access. No RLS policies are installed. Authorization depends on Express. Migrations require a separate owner when using the restricted login.
- Readiness runs `SELECT 1`. SIGTERM closes the HTTP listener and pool. The app writes no documents to the web service filesystem.
- Before private use, add verified identity, tenant isolation, stricter database policies, audit trails, backups, monitoring and incident procedures. Add distributed rate limits if scaling horizontally and a CRDT only if real-time simultaneous editing becomes necessary.

The client sends the account loaded in that tab as an optional If-DocSpace-Account precondition. A mismatched verified session stops the request with 401 and the editor retains the draft. The header never supplies identity. Development binds the API to loopback and limits Vite file access to the client, shared code and dependencies. Production binds to the host interface and denies framing. The restricted runtime grants allow document edits and soft deletion while excluding ownership changes, user creation and hard deletion of documents. Apply the separate runtime SQL and change the server connection to activate those grants.
