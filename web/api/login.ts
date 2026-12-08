import { GAMES, authenticate, isGameKey } from '../../shared/dw';
import { accessDenied, crossSiteDenied, logFailure, isString, json, rateLimited } from './_util';

/**
 * POST /api/login
 * Body (JSON): { game: "dune" | "ark" | "root", username, password, deviceId }
 *
 * Logs in once as that game's client and returns the raw auth response as `token`. The page keeps it in memory
 * and can send it to /api/games for any game. Nothing is stored or logged here.
 */
export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST') return json(405, { error: 'Use POST' });
    const denied = crossSiteDenied(request) ?? accessDenied(request) ?? rateLimited(request, 'login', 10);
    if (denied) return denied;

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const { game, username, password, deviceId } = body ?? {};
    if (!isString(game) || !isGameKey(game)) return json(400, { error: 'Unknown game' });
    if (!isString(username) || !isString(password) || !isString(deviceId)) {
      return json(400, { error: 'Email, password and device ID are required' });
    }

    try {
      const auth = await authenticate(GAMES[game], { username, password, deviceId });
      return json(200, { game, screenName: auth.data.attributes?.client?.ScreenName, issuedAt: auth.data.timestamp, token: auth.raw });
    } catch (err) {
      const message = (err as Error).message;
      logFailure('login', game, err);
      return json(/^Auth failed: HTTP 4\d\d/.test(message) ? 401 : 502, { error: message.slice(0, 300) });
    }
  },
};
