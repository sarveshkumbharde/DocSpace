import type { Express } from "express";
import type { Pool } from "pg";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { rateLimit } from "express-rate-limit";
import { accounts } from "../../shared/model.js";
import { userByEmail } from "./documents.js";
import { Problem } from "./validate.js";

export type Config = { origin: string; secret: string; production: boolean };
export const limit = (n: number) =>
  rateLimit({
    windowMs: 60000,
    limit: n,
    handler: (_req, _res, next) =>
      next(
        new Problem(429, "LIMIT", "Too many requests. Try again in a minute."),
      ),
  });
export const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254))
  .refine((s) => !s.includes("\0"));
export function sessions(
  app: Express,
  pool: Pool,
  { secret, production }: Config,
) {
  const key = "docspace_session";
  const cookie = {
    httpOnly: true,
    secure: production,
    sameSite: "lax",
    path: "/",
  } as const;
  const claims = { issuer: "docspace", audience: "workspace" };
  const unauthorized = () =>
    new Problem(401, "SESSION", "Select a demo account again.");
  app.post("/api/auth/demo-login", limit(20), async (req, res) => {
    const body = z
      .strictObject({ email: email.pipe(z.enum(accounts)) })
      .parse(req.body);
    const data = await userByEmail(pool, body.email);
    if (!data) throw unauthorized();
    const token = jwt.sign({}, secret, {
      ...claims,
      algorithm: "HS256",
      expiresIn: "8h",
      subject: data.id,
    });
    res.cookie(key, token, { ...cookie, maxAge: 8 * 3600000 }).json({ data });
  });
  app.post("/api/auth/logout", (req, res) => {
    z.strictObject({}).parse(req.body === undefined ? {} : req.body);
    if (req.get("If-DocSpace-Account") && req.cookies[key]) {
      checkContext(req.get("If-DocSpace-Account"), subject(req.cookies[key]));
    }
    res.clearCookie(key, cookie).status(204).end();
  });
  // This optional precondition can only deny a request. Identity always comes
  // from the verified cookie, even when a second tab switches demo accounts.
  function checkContext(expected: string | undefined, id: string) {
    if (expected !== undefined && expected !== id)
      throw new Problem(
        401,
        "ACCOUNT_CHANGED",
        "The account changed in another tab. Reload to continue.",
      );
  }
  function subject(token: string): string {
    try {
      const payload = jwt.verify(token, secret, {
        ...claims,
        algorithms: ["HS256"],
      });
      if (typeof payload === "string" || !payload.exp) throw unauthorized();
      return z.uuid().parse(payload.sub);
    } catch {
      throw unauthorized();
    }
  }
  app.use(["/api/documents", "/api/auth/me"], async (req, res, next) => {
    const id = subject(req.cookies[key]);
    checkContext(req.get("If-DocSpace-Account"), id);
    const user = (
      await pool.query(
        'SELECT id,email,display_name AS "displayName" FROM docspace.users WHERE id=$1 AND email=ANY($2::text[])',
        [id, accounts],
      )
    ).rows[0];
    if (!user) throw unauthorized();
    res.locals.user = user;
    next();
  });
  app.get("/api/auth/me", (_req, res) => res.json({ data: res.locals.user }));
}
