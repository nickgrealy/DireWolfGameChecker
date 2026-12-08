import { GAMES, getGames, summarise, type AuthenticationData, type CheckResult, type GameKey } from '../../shared/dw';
import { MAX_TOKEN, accessDenied, isString, json, rateLimited } from './_util';

/**
 * POST /api/games
 * Body (JSON): { tokens: { dune?: string, ark?: string, root?: string } }
 *
 * Each token is a raw auth response from /api/login, sent verbatim as dwd_platform_token. No password involved.
 * A game whose token Dire Wolf rejects comes back with expired: true, so the page can ask for the password again.
 * Nothing is stored or logged here, and the response never contains tokens or account IDs.
 */
type Result = CheckResult | { game: GameKey; name: string; error: string; expired?: boolean };

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST') return json(405, { error: 'Use POST' });
    const denied = accessDenied(request) ?? rateLimited(request, 'games', 20);
    if (denied) return denied;

    const body = (await request.json().catch(() => null)) as { tokens?: Record<string, unknown> } | null;
    const entries = Object.entries(body?.tokens ?? {}).filter(([k]) => Object.hasOwn(GAMES, k)) as [GameKey, unknown][];
    if (!entries.length) return json(400, { error: 'No tokens: sign in first' });

    const results: Result[] = [];
    for (const [key, token] of entries) {
      const game = GAMES[key];
      let auth: AuthenticationData;
      try {
        if (!isString(token, MAX_TOKEN)) throw new Error('bad');
        auth = JSON.parse(token) as AuthenticationData;
        if (typeof auth.accountID !== 'string') throw new Error('bad');
      } catch {
        results.push({ game: key, name: game.name, error: 'Invalid session, sign in again', expired: true });
        continue;
      }
      try {
        const games = await getGames(game, token);
        results.push({ game: key, name: game.name, screenName: auth.attributes?.client?.ScreenName, games: summarise(games, auth.accountID) });
      } catch (err) {
        const message = (err as Error).message;
        console.error(`[games ${key}] ${message.slice(0, 200)}`);
        const expired = /^getgames failed: HTTP 4\d\d/.test(message);
        results.push({ game: key, name: game.name, error: expired ? 'Session expired, sign in again' : 'Dire Wolf did not respond as expected', expired });
      }
    }
    return json(200, { checkedAt: Date.now(), results });
  },
};
