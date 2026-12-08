import { timingSafeEqual, createHash } from 'node:crypto';
import { GAMES, checkGames, credentialsFromEnv, isGameKey, type CheckResult, type GameKey } from '../src/dw';

/**
 * GET /api/games?game=dune|ark|root|all
 * Header: x-access-key: <ACCESS_KEY>
 *
 * Logs in with the DW_* credentials from the deployment's environment and returns each game's active games.
 * Never returns the auth token, password, device ID or account IDs.
 */
const sha256 = (s: string) => createHash('sha256').update(s).digest();
const sameKey = (given: string, expected: string) => timingSafeEqual(sha256(given), sha256(expected));

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'GET') return json(405, { error: 'Method not allowed' });

    const expected = process.env.ACCESS_KEY ?? '';
    if (expected.length < 16) return json(500, { error: 'ACCESS_KEY is not set (or shorter than 16 characters) on the server' });
    if (!sameKey(request.headers.get('x-access-key') ?? '', expected)) return json(401, { error: 'Wrong access key' });

    const param = (new URL(request.url).searchParams.get('game') ?? 'all').toLowerCase();
    const keys: GameKey[] = param === 'all' ? (Object.keys(GAMES) as GameKey[]) : isGameKey(param) ? [param] : [];
    if (!keys.length) return json(400, { error: `Unknown game "${param}"` });

    let creds;
    try {
      creds = credentialsFromEnv();
    } catch (err) {
      return json(500, { error: (err as Error).message });
    }

    // One login per game, as each real client does. Games are fetched one at a time to keep the load polite.
    const results: (CheckResult | { game: GameKey; name: string; error: string })[] = [];
    for (const key of keys) {
      try {
        results.push(await checkGames(key, creds));
      } catch (err) {
        console.error(`[${key}]`, err);
        results.push({ game: key, name: GAMES[key].name, error: (err as Error).message });
      }
    }
    return json(200, { checkedAt: Date.now(), results });
  },
};
