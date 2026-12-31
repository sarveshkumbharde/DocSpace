import { createApp } from "./app.js";
import { database } from "./db.js";
const { APP_ORIGIN: origin, JWT_SECRET: secret, NODE_ENV, PORT } = process.env;
const production = NODE_ENV === "production";
if (
  !origin ||
  new URL(origin).origin !== origin ||
  (production && !origin.startsWith("https://")) ||
  !secret ||
  Buffer.byteLength(secret) < 32 ||
  secret.trim() !== secret ||
  /^replace-with-|^(.)(?:\1)+$/i.test(secret)
)
  throw Error(
    "Configure APP_ORIGIN and a random JWT_SECRET (32 bytes minimum)",
  );
const pool = database();
pool.on("error", () => console.error("Database connection interrupted"));
const server = createApp(pool, { origin, secret, production }).listen(
  Number(PORT || 3000),
  production ? "0.0.0.0" : "127.0.0.1",
  () => console.log("DocSpace listening on port", PORT || 3000),
);
for (const signal of ["SIGTERM", "SIGINT"])
  process.once(signal, () => server.close(() => void pool.end()));
