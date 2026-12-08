import { GAMES, authenticate, type GameKey } from '../../shared/dw';
import { accessDenied, gameKeys, isString, json, rateLimited } from './_util';

/**
 * POST /api/login
 * Body (JSON): { username, password, deviceId, game?: "dune" | "ark" | "root" | "all" }
 *
 * Logs in once per game, as each real client does (each sends its own x-client headers), and returns each raw
 * auth response. The page keeps those in memory only and sends them to /api/games; the password is not needed again.
 * Nothing is stored or logged here.
 */
export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== 'POST') return json(405, { error: 'Use POST' });
    const denied = accessDenied(request) ?? rateLimited(request, 'login', 5);
    if (denied) return denied;

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const { username, password, deviceId } = body ?? {};
    if (!isString(username) || !isString(password) || !isString(deviceId)) {
      return json(400, { error: 'Email, password and device ID are required' });
    }
    const keys = gameKeys(body?.game);
    if (!keys) return json(400, { error: 'Unknown game' });

    const tokens: Partial<Record<GameKey, string>> = {};
    const errors: Partial<Record<GameKey, string>> = {};
    let screenName: string | undefined;
    for (const key of keys) {
      try {
        const auth = await authenticate(GAMES[key], { username, password, deviceId });
        tokens[key] = auth.raw;
        screenName ??= auth.data.attributes?.client?.ScreenName;
      } catch (err) {
        const message = (err as Error).message;
        console.error(`[login ${key}] ${message.slice(0, 200)}`);
        errors[key] = /^Auth failed: HTTP 4\d\d/.test(message) ? 'Login failed: check your email and password' : 'Login failed: Dire Wolf did not respond as expected';
      }
    }

    if (!Object.keys(tokens).length) return json(401, { error: Object.values(errors)[0] ?? 'Login failed' });
    return json(200, { screenName, tokens, errors });
  },
};
