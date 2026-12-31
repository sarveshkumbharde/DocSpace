import "./index.js";
import { createServer } from "vite";
const vite = await createServer();
await vite.listen();
vite.printUrls();
for (const signal of ["SIGTERM", "SIGINT"])
  process.once(signal, () => void vite.close());
