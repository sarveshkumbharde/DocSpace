import { readFileSync } from "node:fs";
import { rootCertificates } from "node:tls";
import { Pool } from "pg";
export function connectionConfig(connectionString: string | undefined) {
  if (!connectionString) throw Error("Missing database URL");
  let url: URL;
  try {
    url = new URL(connectionString);
    decodeURIComponent(url.password);
  } catch {
    throw Error("Invalid database URL. Check password encoding.");
  }
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname ||
    url.hash ||
    !/^\/[^/]+$/.test(url.pathname)
  )
    throw Error(
      "Use a PostgreSQL connection URI with a database name and encoded password.",
    );
  // pg can override the explicit SSL object if SSL options remain in the URI.
  for (const [key, value] of url.searchParams) {
    if (key !== "sslmode" || !["require", "verify-full"].includes(value))
      throw Error(
        "Only sslmode=require or sslmode=verify-full is supported in the database URL.",
      );
  }
  url.search = "";
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const project = url.hostname.endsWith(".pooler.supabase.com")
    ? decodeURIComponent(url.username).split(".").at(-1)
    : /^db\.([^.]+)\.supabase\.co$/.exec(url.hostname)?.[1];
  return { url, local, project };
}

export function migrationConnection(
  runtime: string | undefined,
  migration: string | undefined,
) {
  const app = connectionConfig(runtime);
  if (!migration) return runtime;
  const owner = connectionConfig(migration);
  if (
    app.local !== owner.local ||
    app.project !== owner.project ||
    app.url.pathname !== owner.url.pathname
  )
    throw Error(
      "DATABASE_URL and MIGRATION_DATABASE_URL target different databases. Clear the migration URL or use the same project and database.",
    );
  return migration;
}

export function database(connectionString = process.env.DATABASE_URL) {
  const { url, local } = connectionConfig(connectionString);
  const ca = process.env.DB_CA_CERT_PATH;
  return new Pool({
    connectionString: url.href,
    max: 5,
    idleTimeoutMillis: 30000,
    statement_timeout: 10000,
    lock_timeout: 3000,
    connectionTimeoutMillis: 8000,
    ssl: local
      ? false
      : {
          rejectUnauthorized: true,
          ca: ca ? [...rootCertificates, readFileSync(ca, "utf8")] : undefined,
        },
  });
}
