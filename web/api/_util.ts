import { createHash, timingSafeEqual } from 'node:crypto';
import { GAMES, isGameKey, type GameKey } from '../../shared/dw';

export const MAX_FIELD = 256;
export const MAX_TOKEN = 8192;

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

const sha256 = (s: string) => createHash('sha256').update(s).digest();

/**
 * Rejects cross-site browser requests (CSRF), and anything that isn't a JSON body.
 * - Sec-Fetch-Site, when sent, must be same-origin (or none: typed or bookmarked, never cross-site).
 * - Origin, when sent, must be this host.
 * - Content-Type must be application/json. A cross-origin page can only send that after a CORS preflight,
 *   and no route answers preflights with CORS headers, so the browser stops it there. Simple form or
 *   text/plain posts, which skip preflight, get 415.
 * Clients that aren't browsers (curl, scripts) send neither header and aren't a CSRF vector, so they pass.
 */
export function crossSiteDenied(request: Request): Response | null {
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return json(403, { error: 'Cross-site requests are not allowed' });

  const origin = request.headers.get('origin');
  if (origin) {
    const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
    let originHost: string | null = null;
    try { originHost = new URL(origin).host; } catch {}
    if (!host || originHost !== host) return json(403, { error: 'Cross-site requests are not allowed' });
  }

  const type = request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  return type === 'application/json' ? null : json(415, { error: 'Send a JSON body (Content-Type: application/json)' });
}

/** If ACCESS_KEY is set on the server, the request must carry it in x-access-key. */
export function accessDenied(request: Request): Response | null {
  const expected = process.env.ACCESS_KEY;
  if (!expected) return null;
  return timingSafeEqual(sha256(request.headers.get('x-access-key') ?? ''), sha256(expected)) ? null : json(401, { error: 'Wrong access key' });
}

const hits = new Map<string, number[]>(); // per warm instance only: a speed bump, not a guarantee

export function rateLimited(request: Request, bucket: string, max: number, windowMs = 60_000): Response | null {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > max ? json(429, { error: 'Too many requests, try again in a minute' }) : null;
}

/** "dune" | "ark" | "root" | "all" (default) to a list of game keys, or null if unknown. */
export function gameKeys(value: unknown): GameKey[] | null {
  const g = typeof value === 'string' ? value.toLowerCase() : 'all';
  if (g === 'all') return Object.keys(GAMES) as GameKey[];
  return isGameKey(g) ? [g] : null;
}

export const isString = (v: unknown, max = MAX_FIELD): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;

/**
 * Logs a failed upstream call without anything from the request or Dire Wolf's response body:
 * only the route, game, and the HTTP status or Node error code. Error messages can echo header
 * values (the token) or the email, so they're never logged.
 */
export function logFailure(route: string, game: string, err: unknown): void {
  const message = err instanceof Error ? err.message : '';
  const status = /HTTP (\d{3})/.exec(message)?.[1];
  const code = (err as { code?: unknown })?.code;
  console.error(`[${route} ${game}] failed: ${status ? `HTTP ${status}` : typeof code === 'string' ? code : 'error'}`);
}
