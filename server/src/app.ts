import express, { type ErrorRequestHandler } from "express";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { z } from "zod";
import type { Pool } from "pg";
import { listDocuments } from "./list.js";
import { documents } from "./documents.js";
import { sessions, limit, email, type Config } from "./session.js";
import {
  Problem,
  forbidden,
  invalid,
  large,
  title,
  validateContent,
} from "./validate.js";
import { registerImport } from "./import.js";
export function createApp(pool: Pool, config: Config) {
  const app = express();
  app.disable("x-powered-by");
  const docs = documents(pool);
  if (config.production) app.set("trust proxy", 1);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          "frame-ancestors": ["'none'"],
          "form-action": ["'self'"],
          "base-uri": ["'none'"],
          "connect-src": ["'self'"],
          "style-src": ["'self'", "'unsafe-inline'"],
          "font-src": ["'self'"],
          "img-src": ["'self'"],
          "upgrade-insecure-requests": config.production ? [] : null,
        },
      },
      frameguard: { action: "deny" },
      strictTransportSecurity: config.production ? undefined : false,
    }),
  );
  app.get("/healthz", async (_req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      await pool.query("SELECT 1");
      res.json({ data: "ready" });
    } catch {
      res.status(503).json({ data: "unavailable" });
    }
  });
  app.use(
    "/api",
    (req, res, next) => {
      const requestId = randomUUID(),
        start = Date.now();
      res.locals.requestId = requestId;
      res.set({ "Cache-Control": "no-store", "X-Request-ID": requestId });
      res.on("finish", () =>
        console.info(
          JSON.stringify({
            requestId,
            method: req.method,
            route: req.route?.path ?? "api",
            status: res.statusCode,
            ms: Date.now() - start,
            code: res.locals.code,
          }),
        ),
      );
      if (
        !["GET", "HEAD"].includes(req.method) &&
        req.get("origin") !== config.origin
      )
        throw forbidden();
      next();
    },
    limit(120),
    cookieParser(),
    express.json({ limit: "1mb", inflate: false }),
  );
  sessions(app, pool, config);
  app.get("/api/documents", async (req, res) =>
    res.json({
      data: await listDocuments(pool, res.locals.user.id, req.query),
    }),
  );
  app.post("/api/documents", async (req, res) => {
    const body = z
      .strictObject({ title: title.default("Untitled document") })
      .parse(
        req.body === undefined &&
          !Number(req.get("content-length") || 0) &&
          !req.get("transfer-encoding")
          ? {}
          : req.body,
      );
    res
      .status(201)
      .json({ data: await docs.create(res.locals.user.id, body.title) });
  });
  registerImport(app, docs);
  const path = "/api/documents/:id";
  app.param("id", (_req, _res, next, id) => {
    z.uuid().parse(id);
    next();
  });
  app.get(path, async (req, res) =>
    res.json({ data: await docs.get(res.locals.user.id, req.params.id) }),
  );
  app.patch(path, async (req, res) => {
    const body = z
      .strictObject({
        title: title.optional(),
        content: z.unknown().optional(),
        version: z.number().int().positive().max(2147483647),
      })
      .parse(req.body);
    if (body.content === undefined && body.title === undefined) throw invalid();
    const content =
      body.content === undefined ? undefined : validateContent(body.content);
    res.json({
      data: await docs.patch(res.locals.user.id, req.params.id, {
        ...body,
        content,
      }),
    });
  });
  const expected = z.strictObject({
    version: z.number().int().positive().max(2147483647),
  });
  const revision = z
    .string()
    .regex(/^[1-9]\d{0,9}$/)
    .transform(Number)
    .pipe(z.number().max(2147483647));
  app.get(path + "/versions", async (req, res) => {
    res.json({
      data: await docs.history(res.locals.user.id, String(req.params.id)),
    });
  });
  app.get(path + "/versions/:version", async (req, res) => {
    res.json({
      data: await docs.history(
        res.locals.user.id,
        String(req.params.id),
        revision.parse(req.params.version),
      ),
    });
  });
  app.post(path + "/versions/:version/restore", async (req, res) => {
    res.json({
      data: await docs.restore(
        res.locals.user.id,
        String(req.params.id),
        revision.parse(req.params.version),
        expected.parse(req.body).version,
      ),
    });
  });
  app.delete(path, async (req, res) => {
    await docs.remove(
      res.locals.user.id,
      req.params.id,
      expected.parse(req.body).version,
    );
    res.status(204).end();
  });
  app.get(path + "/shares", async (req, res) =>
    res.json({
      data: await docs.shares(res.locals.user.id, String(req.params.id)),
    }),
  );
  app.put(path + "/shares", async (req, res) => {
    const body = z
      .strictObject({ email, role: z.enum(["viewer", "editor"]) })
      .parse(req.body);
    res.json({
      data: await docs.grant(
        res.locals.user.id,
        String(req.params.id),
        body.email,
        body.role,
      ),
    });
  });
  app.delete(path + "/shares/:userId", async (req, res) => {
    z.strictObject({}).parse(req.body === undefined ? {} : req.body);
    await docs.revoke(
      res.locals.user.id,
      String(req.params.id),
      z.uuid().parse(req.params.userId),
    );
    res.status(204).end();
  });
  app.use("/api", () => {
    throw new Problem(404, "NOT_FOUND", "Route not found.");
  });
  const root = resolve(import.meta.dirname, "../../public");
  app.use(express.static(root, { index: false }));
  app.get(/.*/, (req, res, next) => {
    if (req.get("accept")?.includes("text/html") && req.accepts("html"))
      res.sendFile(resolve(root, "index.html"));
    else next();
  });
  const errors: ErrorRequestHandler = (err, _req, res, next) => {
    if (res.headersSent) return next(err);
    const problem =
      err instanceof Problem
        ? err
        : [
              "55P03",
              "57014",
              "ECONNRESET",
              "ETIMEDOUT",
              "ECONNREFUSED",
            ].includes(err.code)
          ? new Problem(
              503,
              "BUSY",
              "Database temporarily unavailable. Please retry.",
            )
          : err instanceof z.ZodError ||
              err.type === "entity.parse.failed" ||
              err instanceof URIError
            ? invalid()
            : err.status === 413
              ? large()
              : err.status === 415
                ? new Problem(415, "MEDIA", "Unsupported encoding.")
                : new Problem(
                    500,
                    "INTERNAL",
                    "Something went wrong. Try again.",
                  );
    res.locals.code = problem.code;
    res.status(problem.status).json({
      error: {
        code: problem.code,
        message: problem.message,
        requestId: res.locals.requestId ?? randomUUID(),
      },
    });
  };
  app.use(errors);
  return app;
}
