// The form compares addresses locally. It never navigates to the submitted URL.
export function matchGameAddress(input, entries) {
  if (typeof input !== 'string' || input.length > 4096) return null;
  let url;
  try { url = new URL(input.trim()); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  const address = url.origin + url.pathname.replace(/\/$/, '');
  return entries.find(entry => entry.addresses.includes(address))?.name ?? null;
}

export async function lookupRound(code, origin, fetchImpl = fetch) {
  if (typeof code !== 'string' || !/^XD1-[0-9A-F]{32}$/.test(code)) return {status: 'invalid'};
  try {
    const base = new URL(origin);
    if (base.protocol !== 'https:' || base.origin !== origin) return {status: 'unavailable'};
    const response = await fetchImpl(base.origin + '/public/v1/verify-round', {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({code}),
      redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(4000)
    });
    if (response.status === 404) {
      const error = await response.json();
      return {status: error?.error === 'RECEIPT_NOT_FOUND' ? 'unknown' : 'unavailable'};
    }
    if (response.status === 429) return {status: 'limited'};
    if (!response.ok) return {status: 'unavailable'};
    const result = await response.json();
    if (result?.environment !== 'production' || typeof result.game_name !== 'string' ||
        !result.game_name || result.game_name.length > 100 || typeof result.settled_at !== 'string' ||
        new Date(result.settled_at).toISOString() !== result.settled_at) return {status: 'unavailable'};
    return {status: 'verified', game: result.game_name, settledAt: result.settled_at};
  } catch { return {status: 'unavailable'}; }
}
