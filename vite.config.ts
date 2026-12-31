import { defineConfig } from "vite";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
export default defineConfig({
  root: "client",
  plugins: [react(), tailwind()],
  server: {
    strictPort: true,
    fs: {
      strict: true,
      allow: ["client", "shared", "node_modules"].map((path) =>
        resolve(import.meta.dirname, path),
      ),
    },
    proxy: { "/api": "http://127.0.0.1:" + (process.env.PORT || 3000) },
  },
  build: { outDir: "../dist/public", emptyOutDir: true },
});
