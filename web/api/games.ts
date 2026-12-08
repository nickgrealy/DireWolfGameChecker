import { GAMES, getGames, isGameKey, summarise, type AuthenticationData } from '../../shared/dw';
import { MAX_TOKEN, accessDenied, crossSiteDenied, logFailure, isString, json, rateLimited } from './_util';

/**
 * POST /api/games
 * Body (JSON): { game: "dune" | "ark" | "root", token }
 *
 * `token` is a raw auth response from /api/login, from any game, sent verbatim as dwd_platform_token.
 * Nothing is stored or logged here, and the response never contains tokens or account IDs.
 */
export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST') return json(405, { error: 'Use POST' });
    const denied = crossSiteDenied(request) ?? accessDenied(request) ?? rateLimited(request, 'games', 30);
    if (denied) return denied;

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const { game, token } = body ?? {};
    if (!isString(game) || !isGameKey(game)) return json(400, { error: 'Unknown game' });

    let auth: AuthenticationData;
    try {
      if (!isString(token, MAX_TOKEN)) throw new Error();
      auth = JSON.parse(token) as AuthenticationData;
      if (typeof auth.accountID !== 'string') throw new Error();
    } catch {
      return json(400, { error: 'Invalid token: authenticate first' });
    }

    try {
      const games = await getGames(GAMES[game], token);
      return json(200, { game, checkedAt: Date.now(), games: summarise(games, auth.accountID) });
    } catch (err) {
      const message = (err as Error).message;
      logFailure('games', game, err);
      // Pass Dire Wolf's status through, so a rejected cross-game token is visible as such.
      return json(/^getgames failed: HTTP 4\d\d/.test(message) ? 401 : 502, { error: message.slice(0, 300) });
    }
  },
};
