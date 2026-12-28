import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** Run from this folder: `npm run dev:client` and `npm run build` see to it. */
export default defineConfig({
  plugins: [react()],
  // The address of PUBLIC_ORIGIN in .env.
  server: { port: 3000, strictPort: true, proxy: { "/api": "http://127.0.0.1:3001" } },
  build: { target: "es2022", chunkSizeWarningLimit: 700 },
});
