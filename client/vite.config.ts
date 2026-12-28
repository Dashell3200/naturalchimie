import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** Run from this folder: `npm run dev:client` and `npm run build` see to it. */
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { "/api": "http://localhost:3000" } },
  build: { target: "es2022", chunkSizeWarningLimit: 700 },
});
