import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// One existing Studio origin behind studio.xd-play.com Cloudflare Tunnel/Access.
const stagingHosts = [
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

