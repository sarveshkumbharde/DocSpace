import { beforeEach, beforeAll, afterAll, test, expect } from "vitest";
import request from "supertest";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createApp } from "../src/app.js";
import { database } from "../src/db.js";
import { accounts } from "../../shared/model.js";
const url = process.env.TEST_DATABASE_URL;
if (
  !url ||
  new URL(url).pathname !== "/docspace_test" ||
  [process.env.DATABASE_URL, process.env.MIGRATION_DATABASE_URL].some(
    (u) => u && decodeURIComponent(new URL(u).pathname) === "/docspace_test",
  )
)
  throw Error("Set TEST_DATABASE_URL to a separate docspace_test database");
const pool = database(url);
const origin = "http://localhost:5173";
const makeApp = () =>
  createApp(pool, {
    origin,
    secret: randomBytes(32).toString("hex"),
    production: false,
  });
let app: ReturnType<typeof makeApp>;
const base = "/api/documents";
const client = () => request.agent(app).set("Origin", origin);
let alice: ReturnType<typeof client>,
  bob: ReturnType<typeof client>,
  charlie: ReturnType<typeof client>;
let bobId: string;
beforeAll(async () => {
  expect((await pool.query("SELECT current_database() db")).rows[0].db).toBe(
    "docspace_test",
  );
  for (const file of ["001_init", "002_history", "seed"])
    await pool.query(readFileSync(`server/migrations/${file}.sql`, "utf8"));
});
beforeEach(async () => {
  // Isolate the per-IP rate counters while exercising the real middleware.
  app = makeApp();
  alice = client();
  bob = client();
  charlie = client();
  for (const [i, user] of [alice, bob, charlie].entries()) {
    const res = await user
      .post("/api/auth/demo-login")
      .send({ email: accounts[i] })
      .expect(200);
    expect(res.headers["set-cookie"][0]).toMatch(/HttpOnly.*SameSite=Lax/);
    if (i === 1) bobId = res.body.data.id;
  }
});
afterAll(() => pool.end());
test("session, origin and API boundary", async () => {
  const api = request(app);
  await api.get(base).expect(401);
  await api.post(base).expect(403);
  await api
    .post("/api/auth/demo-login")
    .set("Origin", "https://invalid.example")
    .expect(403);
  await api
    .get("/api/unknown")
    .set("Accept", "text/html")
    .expect("Content-Type", /json/)
    .expect(404);
  await alice.post(base).type("json").send("{").expect(400);
  await api.get("/healthz").expect(200);
});
const rich = {
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 2 },
      content: [
        {
          type: "text",
          text: "Notes",
          marks: [{ type: "bold" }, { type: "italic" }, { type: "underline" }],
        },
      ],
    },
    {
      type: "orderedList",
      attrs: { start: 1, type: null },
      content: [{ type: "listItem", content: [{ type: "paragraph" }] }],
    },
  ],
};
test("canonical formatting, access lifecycle and simultaneous edits", async () => {
  const doc = (await alice.post(base).send({}).expect(201)).body.data;
  const path = base + "/" + doc.id,
    shares = path + "/shares";
  const draft = { title: "Plan", content: rich, version: 1 };
  await alice.patch(path).send(draft).expect(200);
  expect((await alice.get(path)).body.data).toMatchObject({
    title: "Plan",
    version: 2,
    content: rich,
  });
  await charlie.get(path).expect(404);
  await charlie.patch(path).send(draft).expect(404);
  await charlie.get(shares).expect(404);
  await charlie
    .put(shares)
    .send({ email: accounts[1], role: "editor" })
    .expect(404);
  expect((await charlie.get(base)).body.data.documents).not.toContainEqual(
    expect.objectContaining({ id: doc.id }),
  );
  await alice
    .put(shares)
    .send({ email: accounts[0], role: "viewer" })
    .expect(400);
  await alice
    .put(shares)
    .send({ email: accounts[1], role: "viewer" })
    .expect(200);
  await bob.get(path).expect(200);
  const listed = (
    await bob.get(base).query({ scope: "shared" })
  ).body.data.documents.find((d: { id: string }) => d.id === doc.id);
  expect(listed.effectiveRole).toBe("viewer");
  expect(listed).not.toHaveProperty("content");
  await bob.patch(path).send(draft).expect(403);
  await bob.get(shares).expect(403);
  await alice
    .put(shares)
    .send({ email: accounts[1], role: "editor" })
    .expect(200);
  expect((await alice.get(shares)).body.data).toHaveLength(1);
  await bob.patch(path).send({ version: 2, title: "Updated" }).expect(200);
  await bob.delete(shares + "/" + bobId).expect(403);
  const writes = await Promise.all(
    [alice, bob].map((user, i) =>
      user.patch(path).send({ version: 3, title: "Winner " + i }),
    ),
  );
  expect(writes.map((w) => w.status).sort()).toEqual([200, 409]);
  expect((await alice.get(path)).body.data).toMatchObject({
    version: 4,
    title: "Winner " + writes.findIndex((w) => w.status === 200),
  });
  await alice.delete(shares + "/" + bobId).expect(204);
  await bob.get(path).expect(404);
  await bob.patch(path).send({ version: 4, title: "Denied" }).expect(404);
});
test("invalid document payloads", async () => {
  const path = base + "/" + (await alice.post(base).send({})).body.data.id;
  await alice.get(base + "/bad").expect(400);
  await alice.post(base).send({ title: "  " }).expect(400);
  for (const change of [
    { ownerId: bobId },
    { title: null },
    { content: null },
    { content: { ...rich, unknown: 1 } },
    { content: { type: "doc", content: [{ type: "image" }] } },
    {
      content: {
        type: "doc",
        content: [{ type: "heading", attrs: { level: 4 } }],
      },
    },
  ]) {
    await alice
      .patch(path)
      .send({ ...change, version: 1 })
      .expect(400);
  }
});
test("literal text import and file boundaries", async () => {
  const upload = (s: string | Buffer, name = "input.TXT") =>
    alice.post(base + "/import").attach("file", Buffer.from(s), name);
  const doc = (await upload("\ufeff<script>\r\n\r\nend").expect(201)).body.data;
  expect(doc.owner.displayName).toBe("Alice");
  expect(doc.content.content).toEqual([
    { type: "paragraph", content: [{ type: "text", text: "<script>" }] },
    { type: "paragraph" },
    { type: "paragraph", content: [{ type: "text", text: "end" }] },
  ]);
  await upload("a", "x.pdf").expect(415);
  await upload(Buffer.from([255])).expect(415);
  await upload("a\0b").expect(415);
  await upload(" ").expect(400);
  await upload("a".repeat(262144)).expect(201);
  await upload("a".repeat(262145)).expect(413);
  await upload("a").field("extra", "x").expect(400);
});
test("rejects oversized trees and unsupported marks before writing", async () => {
  const path = base + "/" + (await alice.post(base).send({})).body.data.id;
  const write = (content: unknown) =>
    alice.patch(path).send({ version: 1, content });
  const paragraph = (text: string, marks: unknown[] = []) => ({
    type: "paragraph",
    content: [{ type: "text", text, marks }],
  });
  await write({
    type: "doc",
    content: [paragraph("x", [{ type: "link" }])],
  }).expect(400);
  await write({ type: "doc", content: [paragraph("a".repeat(512000))] }).expect(
    413,
  );
  await write({
    type: "doc",
    content: Array(10000).fill({ type: "paragraph" }),
  }).expect(413);
  let nested: unknown = paragraph("x");
  for (let i = 0; i < 32; i++)
    nested = { type: "bulletList", content: [nested] };
  await write({ type: "doc", content: [nested] }).expect(413);
  expect((await alice.get(path)).body.data.version).toBe(1);
});
test("a waiting editor checks permission again after revocation commits", async () => {
  const doc = (await alice.post(base).send({})).body.data;
  const path = base + "/" + doc.id;
  await alice
    .put(path + "/shares")
    .send({ email: accounts[1], role: "editor" })
    .expect(200);
  const tx = await pool.connect();
  try {
    await tx.query("BEGIN");
    await tx.query("SELECT id FROM docspace.documents WHERE id=$1 FOR UPDATE", [
      doc.id,
    ]);
    await tx.query(
      "DELETE FROM docspace.document_shares WHERE document_id=$1 AND user_id=$2",
      [doc.id, bobId],
    );
    const pending = bob
      .patch(path)
      .send({ version: 1, title: "After revoke" })
      .then((res) => res.status);
    let waiting = false;
    for (let i = 0; i < 60 && !waiting; i++) {
      const result = await tx.query(
        "SELECT EXISTS (SELECT FROM pg_stat_activity WHERE pg_backend_pid()=ANY(pg_blocking_pids(pid))) AS waiting",
      );
      waiting = result.rows[0].waiting;
      if (!waiting) await new Promise((done) => setTimeout(done, 15));
    }
    await tx.query("COMMIT");
    expect(await pending).toBe(404);
    expect(waiting).toBe(true);
    expect((await alice.get(path)).body.data.version).toBe(1);
  } catch (e) {
    await tx.query("ROLLBACK");
    throw e;
  } finally {
    tx.release();
  }
});

test("owner previews and restores with author attribution and stale protection", async () => {
  const doc = (await alice.post(base).send({ title: "Original" })).body.data;
  const path = base + "/" + doc.id,
    history = path + "/versions";
  await alice
    .patch(path)
    .send({ version: 1, title: "First", content: rich })
    .expect(200);
  await alice
    .put(path + "/shares")
    .send({ email: accounts[1], role: "viewer" })
    .expect(200);
  await bob.get(history).expect(403);
  await bob.get(history + "/1").expect(403);
  await charlie.get(history).expect(404);
  await charlie
    .post(history + "/1/restore")
    .send({ version: 2 })
    .expect(404);
  await alice
    .put(path + "/shares")
    .send({ email: accounts[1], role: "editor" })
    .expect(200);
  await bob.patch(path).send({ version: 2, title: "Collaborator" }).expect(200);
  await bob
    .post(history + "/2/restore")
    .send({ version: 3 })
    .expect(403);
  await bob.get(history).expect(403);
  const list = (await alice.get(history).expect(200)).body.data;
  expect(list.map((r: { author: string }) => r.author)).toEqual([
    "Bob",
    "Alice",
    "Alice",
  ]);
  expect(list[0]).not.toHaveProperty("content");
  expect((await alice.get(history + "/2").expect(200)).body.data).toMatchObject(
    { content: rich, title: "First" },
  );
  await alice
    .post(history + "/2/restore")
    .send({ version: 2 })
    .expect(409);
  await alice
    .post(history + "/77/restore")
    .send({ version: 3 })
    .expect(404);
  await alice
    .post(history + "/2/restore")
    .send({ version: 3 })
    .expect(200);
  expect((await alice.get(path)).body.data).toMatchObject({
    title: "First",
    version: 4,
    content: rich,
  });
  expect((await alice.get(history + "/3")).body.data).toMatchObject({
    title: "Collaborator",
    author: "Bob",
  });
  expect((await alice.get(history)).body.data[0]).toMatchObject({
    author: "Alice",
    version: 4,
    restoredFrom: 2,
  });
  await alice.delete(path + "/shares/" + bobId).expect(204);
  await bob.get(history + "/3").expect(404);
});

test("groups nearby saves, prunes only the oldest checkpoints and rolls back together", async () => {
  const doc = (await alice.post(base).send({})).body.data;
  const path = base + "/" + doc.id;
  for (const version of [1, 2, 3, 4])
    await alice.patch(path).send({ version, content: rich }).expect(200);
  const history = path + "/versions";
  expect(
    (await alice.get(history)).body.data.map(
      (r: { version: number }) => r.version,
    ),
  ).toEqual([5, 2, 1]);
  const tx = await pool.connect();
  try {
    await tx.query("BEGIN");
    const change =
      "UPDATE docspace.documents SET version=version+1,title='Revision '||version,updated_at=statement_timestamp() WHERE id=$1";
    for (let i = 0; i < 53; i++) await tx.query(change, [doc.id]);
    expect(
      (
        await tx.query(
          "SELECT count(*)::int AS n,min(version) AS oldest,max(version) AS newest FROM docspace.document_versions WHERE document_id=$1",
          [doc.id],
        )
      ).rows[0],
    ).toEqual({ n: 50, oldest: 8, newest: 57 });
  } finally {
    await tx.query("ROLLBACK");
    tx.release();
  }
  expect((await alice.get(history)).body.data).toHaveLength(3);
  expect((await alice.get(path)).body.data.version).toBe(5);
});

test("literal scoped search, precise cursor ordering and bounded pages", async () => {
  const prefix = "A%_" + randomBytes(6).toString("hex");
  const ids: string[] = [];
  for (let i = 0; i < 4; i++)
    ids.push((await alice.post(base).send({ title: prefix + i })).body.data.id);
  await pool.query(
    "UPDATE docspace.documents SET updated_at='2026-06-01T11:11:11.123456Z' WHERE id=ANY($1::uuid[])",
    [ids],
  );
  await alice
    .post(base)
    .send({ title: prefix.replace("%_", "zz") })
    .expect(201);
  await alice
    .put(base + "/" + ids[0] + "/shares")
    .send({ email: accounts[1], role: "viewer" })
    .expect(200);
  const q = { scope: "owned", limit: 2, search: prefix.toLowerCase() };
  const first = (await alice.get(base).query(q).expect(200)).body.data;
  const second = (
    await alice
      .get(base)
      .query({ ...q, cursor: first.nextCursor })
      .expect(200)
  ).body.data;
  expect(first.documents).toHaveLength(2);
  expect([...first.documents, ...second.documents].map((d) => d.id)).toEqual(
    [...ids].sort().reverse(),
  );
  expect(second.nextCursor).toBeNull();
  expect(
    (await bob.get(base).query({ ...q, scope: "shared" })).body.data.documents,
  ).toHaveLength(1);
  expect((await bob.get(base).query(q)).body.data.documents).toHaveLength(0);
  expect(
    (await charlie.get(base).query({ search: prefix })).body.data.documents,
  ).toHaveLength(0);
  await alice.get(base).query({ cursor: "broken" }).expect(400);
  await alice.get(base).query({ limit: 500 }).expect(400);
});

test("only the owner can delete the expected revision, hiding all document routes", async () => {
  const doc = (
    await alice.post(base).send({ title: randomBytes(10).toString("hex") })
  ).body.data;
  const path = base + "/" + doc.id;
  const del = { version: 1 };
  await alice
    .put(path + "/shares")
    .send({ email: accounts[1], role: "viewer" })
    .expect(200);
  await bob.delete(path).send(del).expect(403);
  await alice
    .put(path + "/shares")
    .send({ email: accounts[1], role: "editor" })
    .expect(200);
  await bob.delete(path).send(del).expect(403);
  await charlie.delete(path).send(del).expect(404);
  await bob
    .patch(path)
    .send({ ...del, content: rich })
    .expect(200);
  await alice.delete(path).send(del).expect(409);
  await alice.delete(path).send({ version: 2 }).expect(204);
  for (const user of [alice, bob]) {
    await user.get(path).expect(404);
    await user.get(path + "/versions").expect(404);
    await user.get(path + "/shares").expect(404);
    await user.patch(path).send({ version: 2, title: "Ghost" }).expect(404);
    expect(
      (await user.get(base).query({ search: doc.title })).body.data.documents,
    ).toEqual([]);
  }
  await alice
    .post(path + "/versions/1/restore")
    .send({ version: 2 })
    .expect(404);
  expect(
    (
      await pool.query(
        "SELECT deleted_at FROM docspace.documents WHERE id=$1",
        [doc.id],
      )
    ).rows[0].deleted_at,
  ).toBeTruthy();
});

test("a blocked save times out safely and can be retried", async () => {
  const doc = (await alice.post(base).send({})).body.data;
  const tx = await pool.connect();
  const path = base + "/" + doc.id;
  const draft = { version: 1, title: "Retry after timeout" };
  try {
    await tx.query("BEGIN");
    await tx.query("SELECT id FROM docspace.documents WHERE id=$1 FOR UPDATE", [
      doc.id,
    ]);
    const failure = await alice.patch(path).send(draft).expect(503);
    expect(failure.body.error.code).toBe("BUSY");
  } finally {
    await tx.query("ROLLBACK");
    tx.release();
  }
  expect((await alice.get(path)).body.data.version).toBe(1);
  await alice.patch(path).send(draft).expect(200);
}, 10000);

test("a restore racing a collaborator save produces one revision and one conflict", async () => {
  const doc = (await alice.post(base).send({ title: "Start" })).body.data;
  const path = base + "/" + doc.id;
  await alice
    .patch(path)
    .send({ version: 1, title: "Before race" })
    .expect(200);
  await alice
    .put(path + "/shares")
    .send({ email: accounts[1], role: "editor" })
    .expect(200);
  const writes = await Promise.all([
    alice.post(path + "/versions/1/restore").send({ version: 2 }),
    bob.patch(path).send({ version: 2, title: "Collaborator won" }),
  ]);
  expect(writes.map((w) => w.status).sort()).toEqual([200, 409]);
  const current = (await alice.get(path)).body.data;
  expect(current.version).toBe(3);
  expect(current.title).toBe(
    writes[0].status === 200 ? "Start" : "Collaborator won",
  );
  expect((await alice.get(path + "/versions/2")).body.data.title).toBe(
    "Before race",
  );
  await alice.delete(path + "/shares/" + bobId).expect(204);
});

test("a tab opened under a previous account cannot write under the new cookie", async () => {
  const old = (await alice.get("/api/auth/me").expect(200)).body.data;
  const path =
    base + "/" + (await alice.post(base).send({}).expect(201)).body.data.id;
  await alice
    .put(path + "/shares")
    .send({ email: accounts[1], role: "editor" })
    .expect(200);
  await alice
    .post("/api/auth/demo-login")
    .send({ email: accounts[1] })
    .expect(200);
  const stale = await alice
    .patch(path)
    .set("If-DocSpace-Account", old.id)
    .send({ version: 1, title: "Stale" })
    .expect(401);
  expect(stale.body.error.code).toBe("ACCOUNT_CHANGED");
  await alice
    .post("/api/auth/logout")
    .set("If-DocSpace-Account", old.id)
    .expect(401);
  expect((await alice.get(path)).body.data).toMatchObject({
    version: 1,
    effectiveRole: "editor",
  });
  await request(app).get(path).set("If-DocSpace-Account", old.id).expect(401);
  await alice.post("/api/auth/logout").expect(204);
  await alice.get(path).expect(401);
});
test("production login has secure cookie and no-store, framing and origin protections", async () => {
  const site = "https://docspace.example";
  const prod = request(
    createApp(pool, {
      origin: site,
      secret: randomBytes(32).toString("hex"),
      production: true,
    }),
  );
  const login = await prod
    .post("/api/auth/demo-login")
    .set("Origin", site)
    .send({ email: accounts[0] })
    .expect(200);
  const cookie = login.headers["set-cookie"][0];
  for (const attr of ["HttpOnly", "SameSite=Lax", "Secure", "Path=/"])
    expect(cookie.includes(attr)).toBe(true);
  expect(Object.keys(login.body.data).sort()).toEqual([
    "displayName",
    "email",
    "id",
  ]);
  expect(login.headers["cache-control"]).toBe("no-store");
  expect(login.headers["content-security-policy"]).toContain(
    "frame-ancestors 'none'",
  );
  expect(login.headers["x-frame-options"]).toBe("DENY");
  expect(login.headers["x-powered-by"]).toBeUndefined();
  await prod
    .post("/api/auth/logout")
    .set("Origin", "https://other.example")
    .expect(403);
  await prod.post("/api/documents/import").expect(403);
  await prod
    .post("/api/auth/demo-login")
    .set("Origin", site)
    .send({ email: "nobody@example.com" })
    .expect(400);
});
