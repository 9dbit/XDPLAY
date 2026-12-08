import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// This service has no public Railway domain. It is reachable only through
// Railway private networking and the Cloudflare Tunnel/Access gateway.
// Railway health checks use an internal host/IP that is not a stable
// deploy-specific hostname, so Vite must accept the platform probe host.
export default defineConfig({
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    allowedHosts: true,
  },
  preview: {
    host: "0.0.0.0",
    allowedHosts: true,
  },
});
