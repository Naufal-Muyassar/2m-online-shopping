import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { appBuild, appHead } from "@2m/config/vite-app";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  plugins: [
    react(),
    appHead(),
    VitePWA({
      registerType: "prompt",
      manifest: false,
      workbox: { globPatterns: ["**/*.{js,css,html,svg,woff2}"], navigateFallbackDenylist: [/^\/api\//] },
    }),
  ],
  build: appBuild,
  server: { port: 5172, strictPort: true, proxy: { "/api": "http://localhost:3000" } },
});
