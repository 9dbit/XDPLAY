import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Both Studio deployments use this build. The private deployment is the
// origin behind studio.xd-play.com's existing Cloudflare Tunnel/Access.
const stagingHosts = [
  "game-studio-web-staging.up.railway.app",
  "studio.xd-play.com",
  "xdplay-studio-private.railway.internal",
  "healthcheck.railway.app",
];

export default defineConfig({
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    allowedHosts: stagingHosts,
  },
  preview: {
    host: "0.0.0.0",
    allowedHosts: stagingHosts,
  },
});

