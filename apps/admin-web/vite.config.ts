import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy: { "/api": process.env.API_PROXY_TARGET ?? "http://localhost:3000" } },
});
