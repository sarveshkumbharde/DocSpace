import { expect, test } from "vitest";
import { connectionConfig, migrationConnection } from "../src/db.js";

const pooler =
  "postgresql://postgres.demo:sample%40value@aws-0-region.pooler.supabase.com:5432/postgres";
const direct = "postgresql://postgres@db.demo.supabase.co:5432/postgres";

test("Supabase pooler URI keeps encoded credentials and explicit TLS configuration", () => {
  const config = connectionConfig(pooler + "?sslmode=require");
  expect(config.local).toBe(false);
  expect(config.url.href).toBe(pooler);
  expect(migrationConnection(pooler, "")).toBe(pooler);
  expect(migrationConnection(pooler, direct)).toBe(direct);
});

test("refuses TLS overrides and stale migration targets", () => {
  expect(() => connectionConfig(pooler + "?sslmode=disable")).toThrow();
  expect(() => connectionConfig(pooler + "?ssl=no-verify")).toThrow();
  expect(() =>
    migrationConnection(pooler, "postgresql://localhost/postgres"),
  ).toThrow();
  expect(() =>
    migrationConnection(pooler, direct.replace("demo", "other")),
  ).toThrow();
});
