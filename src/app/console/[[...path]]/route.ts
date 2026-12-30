// The staff UI and every authorization decision are served by the live Provider Core.
// The public portal owns only the URL mount. Never log request bodies or credentials.
const publicOrigin = "https://xd-play.com";
const coreOrigin = "https://softtech-prod-core-production.up.railway.app";
const mount = "/console";
const staffCookie = "__Secure-xdplay_console";
const assets = new Set([
  "/app.js", "/staff.js", "/style.css", "/core.css",
  "/visual-bridge.html", "/visual-bridge.js",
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

// Core provides the decision in Approval Inbox, separately
// from the boolean readiness flags. Keep the API and all action handlers intact.
// Only adapt a known display slot. A newer Core renderer takes precedence.
const checkList = "c.innerHTML=Object.entries(d.provider_checks).map(([k,v])=>'<p>'+tag(v?'passed':'pending')+' '+esc(k.replaceAll('_',' '))+'</p>').join('');";
const historyView = String.raw`
{
  const identity = state.identity;
  const sources = new Map([
    ['engine_volume_recovery', ['/api/recovery-review', 'approved']],
    ['wallet_reference_verified', ['/api/wallet-reference-review', 'approve']]
  ]);
  const canRead = identity?.kind === 'staff' && identity.mfa_verified === true;
  const checks = document.createDocumentFragment();
  for (const [key,value] of Object.entries(d.provider_checks)) {
    const row = document.createElement('p');
    const detail = document.createElement('span');
    const label = document.createElement('span');
    const source = sources.get(key);
    const show = (status, tone, note) => {
      label.className = 'tag ' + tone;
      label.textContent = status;
      detail.textContent = note ? ' · ' + note : '';
    };
    row.append(label, ' ' + key.replaceAll('_',' '), detail);
    checks.append(row);
    if (value === true) {
      show('passed', 'good');
      continue;
    }
    if (value !== false || !source || !canRead) {
      show(value === false ? 'pending' : 'unknown', 'demo');
      continue;
    }

    // Do not cache a passed result in the browser or use a past decision
    // as authorization. Only the live release response can enable actions.
    row.setAttribute('aria-live','polite');
    show('checking', 'demo');
    const [path,approved] = source;
    const visible = () => state.identity === identity && row.isConnected && c.contains(row);
    request(path, {signal: AbortSignal.timeout(10000)}).then(data => {
      if (!visible()) return;
      if (!data || !Object.hasOwn(data,'review')) throw Error('History unavailable');
      const review = data.review;
      if (review === null) {
        show('pending','demo');
        return;
      }
      if (review.status !== approved) {
        if (review.status === 'pending') show('pending','demo','Awaiting review');
        else if (review.status === 'retest') show('retest','warn','New evidence requested');
        else show('not verified','warn','See Approval Inbox');
        return;
      }
      const finished = Date.parse(review.report?.finished_at);
      // Earlier wallet reports expose only their finish time. Label the
      // seven-day report window only when Core already considers it stale.
      const walletEnd = key === 'wallet_reference_verified' && review.current === false &&
        Number.isFinite(finished) ? finished + 7 * 86400000 : null;
      const expiry = Number.isSafeInteger(review.expires) ? review.expires : walletEnd;
      const observed = Number.isFinite(finished) ? ' · Report ' + time(finished) : '';
      const reason = data.available === false ? 'Current target unavailable'
        : expiry && Date.now() >= expiry ? 'Evidence expired ' + time(expiry)
        : review.current === false ? 'Evidence needs revalidation'
        : 'Current eligibility unconfirmed';
      show('passed previously','warn',reason + (expiry ? '' : observed) + ' · Release blocked');
    }).catch(() => {
      if (visible()) show('not verified','warn','History unavailable · Check readiness again');
    });
  }
  c.replaceChildren(checks);
}`;

// Keep the inbox link through a normal MFA login. Enrollment, recovery and
// credential changes must continue to land on Staff. No external redirect.
const loginLanding = "state.csrf=result.csrf;state.identity=result.identity;state.page='staff';";
const inboxLanding = `state.csrf=result.csrf;state.identity=result.identity;
 state.page=location.hash==='#inbox' && result.identity?.kind==='staff' &&
   result.identity.mfa_verified===true && !result.recovery_codes &&
   document.getElementById('staff-login-mfa') && typeof pages.inbox==='function' ? 'inbox' : 'staff';`;

const providerStatus = "const state=r.approved?'Approved':r.restartRequired?'A new request is required':r.requested?'Awaiting final approval':'Awaiting request';";
const stepStatus = `const state=(()=>{
   if(r.current!==true)return 'Owner assignment required';
   if(r.restartRequired)return 'Owner must renew this request';
   if(!r.digest||!Array.isArray(r.pending))return 'Waiting for verified evidence';
   if(r.pending.length)return r.pending.length+(r.pending.length===1?' check left':' checks left')+' · Signing locked';
   if(r.approved&&r.requested)return '2/2 signed · Approved';
   if(!r.registered&&r.action)return 'Register your passkey';
   if(r.canSign===true&&r.action==='request'&&!r.requested)return 'Step 1 of 2 · Your turn to submit';
   if(r.canSign===true&&r.action==='approve'&&r.requested)return 'Step 2 of 2 · Your turn to approve';
   return r.requested?'1/2 signed · Waiting for final approval':'0/2 signed · Waiting for requester';
  })();`;

function replaceUnique(source: string, slot: string, next: string) {
  return source.split(slot).length === 2 ? source.replace(slot, () => next) : source;
}

function mountReviewHistory(path: string, source: string) {
  if (path === "/app.js" && source.split(checkList).length === 2) {
    const statusRow = "c.insertAdjacentHTML('beforeend','<p>'+tag(d.provider_release_ready?'passed':'pending')+' Signed provider release review</p>');";
    const shortcut = `if(!d.provider_production_enabled && state.identity?.kind==='staff' && state.identity.mfa_verified===true){
  c.insertAdjacentHTML('beforeend','<button type="button" class="btn-primary" data-page="inbox">Open Approval Inbox</button>');
 }`;
    return replaceUnique(source.replace(checkList, () => historyView), statusRow, statusRow + "\n " + shortcut);
  }
  if (path === "/staff.js") {
    source = replaceUnique(source, loginLanding, inboxLanding);
    source = replaceUnique(source, providerStatus, stepStatus);
    // Preserve the original decision alongside its validity in the inbox.
    return source.replace(
      "item.current?(item.decision||'pending'):'expired or changed'",
      "item.current?(item.decision||'pending'):(item.decision||'unconfirmed')+' · '+(Date.parse(item.payload?.expires_at)<=Date.now()?'evidence expired':'revalidation required')"
    ).replace(
      "' · Evidence valid until '+esc(time(r.expires))",
      "(r.expires<=Date.now()?' · Evidence expired ':' · Evidence valid until ')+esc(time(r.expires))"
    ).replace(
      "tag(r.status)+' · '+esc(r.reviewer)+'</p><p>Wallet revision",
      "tag(r.status)+' · '+esc(r.reviewer)+(r.status==='approve'&&!r.current?' · Evidence needs revalidation':'')+'</p><p>Wallet revision"
    );
  }
  return source;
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
    return mountReviewHistory(path, source).replace(/(["'`])\/api\//g, "$1/console/api/");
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
