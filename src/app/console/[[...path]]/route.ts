// The staff UI and every authorization decision are served by the live Provider Core.
// The public portal owns only the URL mount. Never log request bodies or credentials.
const publicOrigin = "https://xd-play.com";
const coreOrigin = "https://softtech-prod-core-production.up.railway.app";
const mount = "/console";
const staffCookie = "__Secure-xdplay_console";
const assets = new Set([
  "/app.js", "/staff.js", "/style.css", "/core.css",
  "/xdplay-logo-locked.webp", "/logo.png", "/Minecraft.woff2",
]);

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function responseHeaders() {
  return new Headers({
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
  });
}

function reject(status: number) {
  return new Response(null, { status, headers: responseHeaders() });
}

// Core's standalone UI uses root-relative links. Only adapt the UI's own assets
// and API path literals. Operator data and API responses are passed verbatim.
function mountAsset(path: string, source: string) {
  if (path === "/") {
    return source.replace(/\b(src|href)="(\/[^"]+)"/g, (match, attr, url) =>
      assets.has(url) ? attr + '="' + mount + url + '"' : match
    ).replace(/<option value="(?:admin|auditor)">[^<]*<\/option>/g, "");
  }
  if (path.endsWith(".js")) {
    return source.replace(/(["'`])\/api\//g, "$1/console/api/");
  }
  return source.replace(/url\((["']?)(\/[^)'"]+)\1\)/g, (match, quote, url) =>
    assets.has(url) ? "url(" + quote + mount + url + quote + ")" : match
  );
}

async function handle(request: Request) {
  const url = new URL(request.url);
  if (request.headers.get("host")?.toLowerCase() !== "xd-play.com") return reject(404);
  const path = url.pathname.slice(mount.length) || "/";
  const api = /^\/api(?:\/[A-Za-z0-9_-]+)*(?:\/[A-Za-z0-9_-]+\.[A-Za-z0-9]+)?$/.test(path);
  if (path !== "/" && !assets.has(path) && !api) return reject(404);
  // This mount is for individual staff accounts, including enrollment and MFA.
  if (path === "/api/login") return reject(403);
  const write = request.method === "POST";
  const upstreamHeaders = new Headers();
  if (write) {
    if (!api) return reject(405);
    const fetchSite = request.headers.get("sec-fetch-site");
    if (request.headers.get("origin") !== publicOrigin || (fetchSite && fetchSite !== "same-origin")) {
      return reject(403);
    }
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return reject(415);
    }
    upstreamHeaders.set("Content-Type", "application/json");
    upstreamHeaders.set("Origin", coreOrigin);
    upstreamHeaders.set("Sec-Fetch-Site", "same-origin");
    const csrf = request.headers.get("x-csrf-token");
    if (csrf) upstreamHeaders.set("X-CSRF-Token", csrf);
  }
  if (api) {
    const sessions = (request.headers.get("cookie") || "").split(";")
      .map(field => field.trim()).filter(field => field.startsWith(staffCookie + "="));
    if (sessions.length > 1) return reject(400);
    if (sessions.length) {
      const token = sessions[0].slice(staffCookie.length + 1);
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(token)) return reject(400);
      upstreamHeaders.set("Cookie", "stp_session=" + token);
    }
  }

  const options: RequestInit & { duplex?: "half" } = {
    method: request.method, headers: upstreamHeaders, redirect: "manual", cache: "no-store",
    signal: AbortSignal.timeout(30000),
  };
  if (write) {
    options.body = request.body;
    options.duplex = "half"; // Core enforces the JSON size limit as it reads the stream.
  }
  try {
    const upstream = await fetch(coreOrigin + path + (api ? url.search : ""), options);
    if (upstream.status >= 300 && upstream.status < 400) return reject(502);
    const headers = responseHeaders();
    for (const key of ["Content-Type", "Content-Disposition", "Content-Security-Policy", "Retry-After"]) {
      const value = upstream.headers.get(key);
      if (value) headers.set(key, value);
    }
    for (const cookie of upstream.headers.getSetCookie()) {
      const session = /^stp_session=([A-Za-z0-9_-]{0,100});/i.exec(cookie);
      const maxAge = /;\s*Max-Age=(\d+)(?:;|$)/i.exec(cookie);
      if (api && session && maxAge) {
        headers.append("Set-Cookie", staffCookie + "=" + session[1] + "; Path=/console; Max-Age=" +
          maxAge[1] + "; HttpOnly; Secure; SameSite=Strict");
      }
    }
    const init = { status: upstream.status, headers };
    if (request.method === "HEAD" || upstream.status === 204) return new Response(null, init);
    if (upstream.ok && (path === "/" || (assets.has(path) && /\.(?:js|css)$/.test(path)))) {
      return new Response(mountAsset(path, await upstream.text()), init);
    }
    return new Response(upstream.body, init);
  } catch {
    return reject(502);
  }
}

export { handle as GET, handle as HEAD, handle as POST };
