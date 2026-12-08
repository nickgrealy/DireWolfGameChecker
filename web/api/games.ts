import { createHash, timingSafeEqual } from 'node:crypto';
import { GAMES, checkGames, isGameKey, type CheckResult, type Credentials, type GameKey } from '../../shared/dw';

/**
 * POST /api/games
 * Body (JSON): { username, password, deviceId, game?: "dune" | "ark" | "root" | "all" }
 * Header (only if ACCESS_KEY is set on the server): x-access-key
 *
 * Stateless pass-through: logs in to Dire Wolf with the caller's own credentials and returns their games.
 * Nothing is stored or logged. The response never contains the token, password, device ID or account IDs.
 */

const MAX_FIELD = 256;
const RATE_LIMIT = { windowMs: 60_000, max: 10 };
const hits = new Map<string, number[]>(); // per warm instance only: a speed bump, not a guarantee

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

const sha256 = (s: string) => createHash('sha256').update(s).digest();
const sameKey = (given: string, expected: string) => timingSafeEqual(sha256(given), sha256(expected));

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < RATE_LIMIT.windowMs);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > RATE_LIMIT.max;
}

function parseBody(body: unknown): { creds: Credentials; keys: GameKey[] } | string {
  if (!body || typeof body !== 'object') return 'Expected a JSON body';
  const { username, password, deviceId, game = 'all' } = body as Record<string, unknown>;
  for (const [name, v] of Object.entries({ username, password, deviceId, game })) {
    if (typeof v !== 'string' || !v || v.length > MAX_FIELD) return `Missing or invalid ${name}`;
  }
  const g = (game as string).toLowerCase();
  const keys: GameKey[] = g === 'all' ? (Object.keys(GAMES) as GameKey[]) : isGameKey(g) ? [g] : [];
  if (!keys.length) return `Unknown game "${g}"`;
  return { creds: { username: username as string, password: password as string, deviceId: deviceId as string }, keys };
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST') return json(405, { error: 'Use POST' });

    const accessKey = process.env.ACCESS_KEY;
    if (accessKey && !sameKey(request.headers.get('x-access-key') ?? '', accessKey)) {
      return json(401, { error: 'Wrong access key' });
    }

    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    if (rateLimited(ip)) return json(429, { error: 'Too many requests, try again in a minute' });

    const parsed = parseBody(await request.json().catch(() => null));
    if (typeof parsed === 'string') return json(400, { error: parsed });

    // One login per game, as each real client does. Games are fetched one at a time to keep the load polite.
    const results: (CheckResult | { game: GameKey; name: string; error: string })[] = [];
    for (const key of parsed.keys) {
      try {
        results.push(await checkGames(key, parsed.creds));
      } catch (err) {
        const message = (err as Error).message;
        // Log only the game and message: never the request body.
        console.error(`[${key}] ${message}`);
        results.push({ game: key, name: GAMES[key].name, error: /HTTP 4\d\d/.test(message) && message.startsWith('Auth') ? 'Login failed: check your email and password' : message });
      }
    }
    return json(200, { checkedAt: Date.now(), results });
  },
};
