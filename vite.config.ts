import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The web app and the API are separate processes in development; everything
// under /api and /videos is proxied so the browser only ever talks to 5173.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": { target: "http://127.0.0.1:8787", changeOrigin: true },
      "/videos": { target: "http://127.0.0.1:8787", changeOrigin: true },
    },
  },
  build: { outDir: "dist/web" },
});
