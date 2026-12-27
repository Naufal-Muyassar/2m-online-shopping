import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { appBuild, appHead } from "@2m/config/vite-app";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  plugins: [react(), appHead()],
  build: appBuild,
  envDir: fileURLToPath(new URL("../..", import.meta.url)),
  server: { port: 5171, strictPort: true, proxy: { "/api": process.env.API_PROXY_TARGET ?? "http://localhost:3000" } },
});
