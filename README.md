# DocSpace

A small team document editor with persistent PostgreSQL storage. The project owner manages GitHub and deployment. The hosted URL has not been independently verified.

**Anyone can choose any account and read or change that account’s documents. Use sample data only.** There is no signup, payment or password. Choose Alice (`alice@example.com`), Bob (`bob@example.com`) or Charlie (`charlie@example.com`). Alice starts with *Team meeting notes*.

![The public account picker captured locally in Chrome](docs/demo.png)

## Upgrade an existing Supabase database

Run [002_history.sql](server/migrations/002_history.sql) in the Supabase SQL Editor **before starting the updated API**. Select the project used by the server, paste the whole file, then click Run. Alternatively, use `npm run db:migrate` with the schema owner connection. Either route is sufficient. Existing documents stay intact. No reseeding is needed. Run `npm run db:check` to check for a pending migration. Restart the app and refresh existing browser tabs together because the document list response has changed.

## Try it

1. Sign in as Alice. Create a document, rename it and try headings 1–3, bold, italic, underline, numbered and bulleted lists, undo and redo.
2. Wait for **Saved** or press Ctrl/Cmd+S. Reload the page. Search by title from My Documents.
3. **Share** with `bob@example.com` as Editor. Open a private browser window as Bob and check Shared with Me. Separate profiles keep the cookies independent.
4. Save as Bob. Edit the older Alice tab to see the conflict. Copy the local draft as plain text before reloading the latest copy. Change Bob to Viewer, reopen as Bob, then revoke and try again. Charlie should never see this file.
5. Import a UTF-8 `.txt` file up to 256 KiB. A new editable document appears. The download button exports the current text without formatting.
6. After Bob saves, reopen as Alice. Select **History**, preview an earlier version and choose **Restore version**. The older content becomes a new revision. The version and last save time appear in the editor header.
7. Use **Load more** for collections over 20 documents. The trash icon on an owned document asks for confirmation and removes it for everyone. Deletion is soft and has no in-app undo.

## Switch this workspace to Supabase

1. Open your Supabase project and select **Connect → Session pooler**. Copy the PostgreSQL URI on port 5432. Use the exact pooler host and username from [Supabase Connect](https://supabase.com/docs/guides/database/connecting-to-postgres). Replace the password placeholder including brackets with your URL-encoded database password. For example, encode `@` as `%40`. Keep the credentials server-side.
2. Stop the running dev server. In the existing root `.env`, replace `DATABASE_URL` and clear the old local migration override. Keep the existing `JWT_SECRET`, `APP_ORIGIN` and dedicated local `TEST_DATABASE_URL`. Do not copy the example over your existing file.

   ```dotenv
   DATABASE_URL=postgresql://postgres.PROJECT_REF:ENCODED_PASSWORD@POOLER_HOST:5432/postgres
   MIGRATION_DATABASE_URL=
   ```

3. From the project root, run each command only after the preceding one succeeds. Confirm the first check reports **Supabase** before writing anything.

   ```bash
   npm run db:check
   npm run db:migrate
   npm run db:seed
   npm run db:check
   npm run dev
   ```

4. The second check should report readable tables and **3/3** demo accounts. Open [DocSpace](http://localhost:5173), select Alice and verify a saved edit survives refresh. Switching URLs initializes separate storage. Existing local documents stay in local PostgreSQL. Keep the local cluster running for `npm test`.

The single-URL setup gives the server the project owner's privileges. For narrower permissions see the runtime grants below. Keep the `docspace` schema outside the Supabase Data API. No Supabase client SDK, project API key or frontend configuration is needed.

If TLS certificate verification fails, download the project CA from Supabase database settings, save it in `.local/supabase-ca.crt`, set `DB_CA_CERT_PATH=.local/supabase-ca.crt` and repeat the check. Leave verification enabled. If the check reports local PostgreSQL, check the environment variables inherited by the terminal.

## This Windows workspace

From `D:\DocSpace`, the ignored `.env` selects the runtime database. The separate local PostgreSQL 18 cluster in `.local/db` is used for automated tests. The cluster listens only on `127.0.0.1:55439`. It is independent of any system database. Keep both the cluster and the environment file private. The smoke runs created additional sample documents.

```powershell
pg_ctl -D .local/db status
# If stopped, start the existing cluster
pg_ctl -D .local/db -l .local/postgres.log -o "-p 55439 -h 127.0.0.1" start
# If the app is stopped
npm run dev
```

Open [localhost:5173](http://localhost:5173). Stop the app with Ctrl+C in its terminal. After stopping the app, use `pg_ctl -D .local/db stop -m fast` to shut down this cluster. Avoid starting a second copy on occupied ports.

## Fresh checkout

Use Node 22.15 or newer within 22.x, npm and PostgreSQL (tested with 18). One npm package covers the Vite client, shared types and Tiptap extensions, Express 5 server and tests.

```bash
npm ci
# Create empty databases with a local role authorized to create databases
createdb docspace
createdb docspace_test
# Copy .env.example to .env and fill in the settings below
npm run db:migrate
npm run db:seed
npm run dev
```

The root scripts load `.env`. Existing process environment variables take precedence.

| Setting | Value |
| --- | --- |
| `DATABASE_URL` | PostgreSQL URI with URL-encoded credentials and database name. Optional query suffixes are `?sslmode=require` or `?sslmode=verify-full`. Remote connections always verify TLS. |
| `MIGRATION_DATABASE_URL` | Optional schema owner connection for migrate and seed. Defaults to the runtime connection. |
| `DB_CA_CERT_PATH` | Optional path to a provider CA certificate for remote PostgreSQL. |
| `TEST_DATABASE_URL` | Dedicated database named `docspace_test` with schema creation rights. Never use the app database. |
| `JWT_SECRET` | Generate locally with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Store privately. |
| `APP_ORIGIN` | Exact browser origin, no trailing slash. Use `http://localhost:5173` with Vite. |
| `PORT` / `NODE_ENV` | Express defaults to 3000. Use development for local HTTP and production for hosted HTTPS. |

Migrations and seeds can be rerun without overwriting existing documents or shares. Keep `docspace` outside exposed Supabase schemas.

## Restrict the Supabase login

1. After migrations, run [runtime.sql](server/migrations/runtime.sql) in the Supabase SQL Editor as schema owner. It creates a dedicated login if missing and grants DocSpace-specific permissions. It leaves the existing owner login and password unchanged.
2. Set a unique password **outside the SQL editor**. From the project root, replace the two placeholders below with the hostname and project reference from your Session pooler URI. The command prompts for the current database owner's password. Adjust the CA path if needed.

   ```powershell
   psql "host=POOLER_HOST port=5432 dbname=postgres user=postgres.PROJECT_REF sslmode=verify-full sslrootcert=.local/supabase-ca.crt" -W
   ```

   At the psql prompt run `\password docspace_runtime`, enter the new password twice, then run `\q`. [psql password prompts](https://www.postgresql.org/docs/current/app-psql.html) keep the password out of the SQL script and command history.
3. In your ignored local `.env`, use the owner URI for `MIGRATION_DATABASE_URL` only when running migrations. Use `postgresql://docspace_runtime.PROJECT_REF:ENCODED_NEW_PASSWORD@POOLER_HOST:5432/postgres` as `DATABASE_URL`. Encode special characters in the password. For stronger separation, keep the owner URI out of the runtime environment altogether.
4. Run `npm run db:check`. Confirm it reports that the runtime cannot create objects in docspace and finds 3/3 accounts. Restart the API. Change the deployed service's `DATABASE_URL` to the restricted URI and redeploy without migration or test credentials. Do not display the URIs or the environment file in a recording.

The restricted role limits database privileges. Express still checks each user's document access. All three demo identities remain publicly selectable.

## Quality checks and compiled app

```bash
npm run typecheck
npm test
npm run build
# Stop dev, set APP_ORIGIN=http://localhost:3000 in .env for local HTTP
npm start
```

Check [readiness](http://localhost:3000/healthz) and [the built UI](http://localhost:3000). Restore the Vite origin before returning to development. Restart the development command after backend edits.

Vitest runs the save coordinator tests and Supertest requests against real PostgreSQL. The suite refuses missing or unsafe test configuration, verifies the connected database name, applies schema and fixtures, and creates fresh test documents. Test rows remain in the dedicated database. There is no reset command.

## Deployment handoff

1. Set up a free Supabase project and use the [Postgres connection instructions](https://supabase.com/docs/guides/database/connecting-to-postgres) to get the IPv4 session pooler URL on port 5432. Run migrate and seed once with the hosted schema owner. Configure the runtime login and verified TLS. Never put these values in Vite variables.
2. Connect the repository to one [Render Node web service](https://render.com/docs/web-services) with the free instance type. Use `npm ci --include=dev && npm run build` and `npm start`. Set the health check to `/healthz` and let Render provide the port.
3. Supply `NODE_ENV=production`, the exact HTTPS `APP_ORIGIN` of the service, a fresh `JWT_SECRET`, `DATABASE_URL` and CA file path if required. Keep migration and test credentials off the web service. Verify the proxy hop count before relying on per-IP limits.
4. Check readiness, Secure cookie issuance, login, editing, direct route refresh, sharing and persistence after restart. Repeat in an independent browser profile. Check provider quotas and database availability before a demo. [Free service idle spin-down](https://render.com/docs/free) can delay the first request.

No live co-editing, private accounts, file attachments, email delivery or automatic draft recovery. Version history retains up to 50 prior checkpoints. It cannot reconstruct edits made before the migration. The database enforces relational integrity and the server enforces document access. See [Architecture](docs/ARCHITECTURE.md) and [AI workflow and verification](docs/AI_WORKFLOW.md).
