import { readFileSync } from "node:fs";
import { connectionConfig, database, migrationConnection } from "./db.js";
class SetupError extends Error {}
const { DATABASE_URL, MIGRATION_DATABASE_URL } = process.env;
const owner = migrationConnection(DATABASE_URL, MIGRATION_DATABASE_URL);
const command = process.argv[2];
const pool = database(command === "check" ? DATABASE_URL : owner);
try {
  if (command === "check") {
    const { local, project } = connectionConfig(DATABASE_URL);
    const result = await pool.query<{ ready: boolean }>(
      "SELECT EXISTS (SELECT FROM pg_namespace WHERE nspname = 'docspace') AS ready",
    );
    const target = local
      ? "local PostgreSQL"
      : project
        ? "Supabase"
        : "remote PostgreSQL";
    console.log(
      "Connected to " + target + (local ? "." : " with verified TLS."),
    );
    if (result.rows[0].ready) {
      const {
        rows: [status],
      } = await pool.query(`
        SELECT to_regclass('docspace.document_versions') IS NOT NULL
          AND (SELECT count(*)=3 FROM information_schema.columns
            WHERE table_schema='docspace' AND table_name='documents'
            AND column_name IN ('edited_by','deleted_at','restored_from'))
          AND EXISTS (SELECT FROM pg_trigger WHERE tgrelid=to_regclass('docspace.documents')
            AND tgname='docspace_checkpoint' AND tgenabled IN ('O','A')) AS ready,
          has_schema_privilege(current_user,'docspace','CREATE') AS privileged,
          EXISTS (SELECT FROM pg_roles WHERE rolname IN ('anon','authenticated')
            AND has_schema_privilege(oid,'docspace','USAGE')) AS exposed
        `);
      if (!status.ready)
        throw new SetupError(
          "Missing history schema or trigger. Apply server/migrations/002_history.sql.",
        );
      if (status.exposed)
        throw new SetupError(
          "Unexpected Supabase browser access to docspace. Check schema grants.",
        );
      if (status.privileged)
        console.warn(
          "Runtime can change the schema. See server/migrations/runtime.sql for a restricted login.",
        );
      else console.log("Runtime cannot create objects in docspace.");
      const users = await pool.query(
        "SELECT 1 FROM docspace.users WHERE email IN ('alice@example.com','bob@example.com','charlie@example.com')",
      );
      await pool.query(
        "SELECT 1 FROM docspace.documents, docspace.document_shares, docspace.document_versions LIMIT 0",
      );
      console.log(
        "Tables readable. Demo accounts found: " + users.rowCount + "/3.",
      );
    } else {
      console.log(
        "Run npm run db:migrate and npm run db:seed to initialize DocSpace.",
      );
    }
  } else if (command === "migrate" || command === "seed") {
    for (const file of command === "migrate"
      ? ["001_init", "002_history"]
      : ["seed"]) {
      await pool.query(
        readFileSync("server/migrations/" + file + ".sql", "utf8"),
      );
      console.log(file + " complete");
    }
  } else {
    throw Error("Unknown database command");
  }
} catch (error) {
  const code = (error as NodeJS.ErrnoException).code;
  const hint = code && /^[A-Z0-9_]+$/.test(code) ? " (" + code + ")" : "";
  console.error(
    error instanceof SetupError
      ? error.message
      : "Database command failed" +
          hint +
          ". Check connection, TLS and schema privileges.",
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
