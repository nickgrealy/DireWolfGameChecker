import { sendRequest, type Headers, type HttpVersion } from './http';

/** Shape of the userpassauth response. There is no token field: the signed payload itself is the credential. */
export interface AuthenticationData {
  accountID: string;
  username: string;
  timestamp: number;
  ipAddress: string;
  attributes?: {
    client?: {
      EmailVerified?: boolean;
      ScreenNameID?: string;
      AccountCreatedOn?: number;
      ScreenName?: string;
      ReceiveMarketingEmails?: boolean;
      OwnedProducts?: string[];
    };
  };
  signature: string;
}

export interface GamePlayer {
  accountID: string;
  username: string;
  /** Differs per game, e.g. Dune has PlayerColor, Ark Nova has Color, Avatar, steamID. */
  metadata: Record<string, string>;
}

/** One entry of the getgames response (an array). Option values are all strings, e.g. "True", "20". */
export interface Game {
  gameID: string;
  options: Record<string, string>;
  names: GamePlayer[];
  activePlayer: string;
  selectionPlayers: string[];
  turnNumber: number;
  createdAt: number;
  lastMove: number;
  lastPlayed: number;
  gameName: string;
  matchType: string;
}

interface GameClient {
  name: string;
  client: string;
  clientVersion: string;
  unityVersion: string;
  httpVersion: HttpVersion;
  gamesUrl: string;
  gamesUrlEnv: string;
}

const AUTH_URL = 'https://ak57vzqnbk.execute-api.us-west-2.amazonaws.com/prod/account/v2/userpassauth';

/** Per-game client identity, from the mitmproxy captures. URLs can be overridden with the env var named. */
export const GAMES = {
  dune: {
    name: 'Dune: Imperium',
    client: 'worm',
    clientVersion: '4.2.0.1854',
    unityVersion: '6000.3.17f1',
    httpVersion: '2',
    gamesUrl: 'https://zqfztpavme.execute-api.us-west-2.amazonaws.com/ProdWorm/game/v1/getgames?client=worm',
    gamesUrlEnv: 'DW_DUNE_GAME_URL',
  },
  ark: {
    name: 'Ark Nova',
    client: 'zoo',
    clientVersion: '1.3.3.956',
    unityVersion: '6000.3.17f1',
    httpVersion: '2',
    gamesUrl: 'https://hakdw2ttac.execute-api.us-west-2.amazonaws.com/ProdZoo/game/v1/getgames?client=zoo',
    gamesUrlEnv: 'DW_ARK_GAME_URL',
  },
  // Root ships an older Unity whose libcurl speaks HTTP/1.1, so Host goes first and names are Title-Case.
  root: {
    name: 'Root',
    client: 'tuber',
    clientVersion: '2.1.5.2761',
    unityVersion: '2022.3.62f2',
    httpVersion: '1.1',
    gamesUrl: 'https://mw1q49b9ig.execute-api.us-west-2.amazonaws.com/ProdTuber/game/v1/getgames?client=tuber',
    gamesUrlEnv: 'DW_ROOT_GAME_URL',
  },
} as const satisfies Record<string, GameClient>;

export type GameKey = keyof typeof GAMES;

export const isGameKey = (value: string): value is GameKey => Object.hasOwn(GAMES, value);

export interface Credentials {
  username: string;
  password: string;
  deviceId: string;
  format?: string;
}

/** Reads DW_USERNAME, DW_PASSWORD, DW_DEVICEID (and optional DW_FORMAT) from the environment. */
export function credentialsFromEnv(env: NodeJS.ProcessEnv = process.env): Credentials {
  const creds = {
    username: env.DW_USERNAME ?? '',
    password: env.DW_PASSWORD ?? '',
    deviceId: env.DW_DEVICEID ?? '',
    format: env.DW_FORMAT || 'json',
  };
  const missing = Object.entries({ DW_USERNAME: creds.username, DW_PASSWORD: creds.password, DW_DEVICEID: creds.deviceId })
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
  return creds;
}

/** Replaces the last 6 characters with asterisks, for logging IDs. */
export const mask = (value: string): string => value.slice(0, -6) + '*'.repeat(Math.min(6, value.length));

/**
 * Order matters (it matches the captures), so these are tuples, not an object.
 * Names are cased as the HTTP/1.1 (Root) capture sends them; HTTP/2 lowercases them.
 */
function clientHeaders(game: GameClient): Headers {
  return [
    ['User-Agent', `UnityPlayer/${game.unityVersion} (UnityWebRequest/1.0, libcurl/8.10.1-DEV)`],
    ['Accept', '*/*'],
    ['Accept-Encoding', 'deflate, gzip'],
    ['X-Client-Platform', 'OSXPlayer'],
    ['X-Client-Version', game.clientVersion],
    ['X-Client', game.client],
  ];
}

export interface AuthResult {
  data: AuthenticationData;
  /** The exact response body. getgames sends it back verbatim as dwd_platform_token. */
  raw: string;
}

export async function authenticate(game: GameClient, creds: Credentials, env: NodeJS.ProcessEnv = process.env): Promise<AuthResult> {
  // Param order as captured: username, password, format, deviceID.
  const body = [
    ['username', creds.username],
    ['password', creds.password],
    ['format', creds.format ?? 'json'],
    ['deviceID', creds.deviceId],
  ]
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');

  const response = await sendRequest(game.httpVersion, env.DW_AUTH_URL || AUTH_URL, 'POST', [
    ...clientHeaders(game),
    ['Content-Type', 'application/x-www-form-urlencoded'],
    ['X-Unity-Version', game.unityVersion],
    ['Content-Length', String(Buffer.byteLength(body))],
  ], body);

  if (response.status !== 200) {
    throw new Error(`Auth failed: HTTP ${response.status} ${response.body}`);
  }
  return { data: JSON.parse(response.body) as AuthenticationData, raw: response.body };
}

/** Matches the getgames captures: client headers, then the auth response as the token, then X-Unity-Version. */
export async function getGames(game: GameClient, authToken: string, env: NodeJS.ProcessEnv = process.env): Promise<Game[]> {
  const response = await sendRequest(game.httpVersion, env[game.gamesUrlEnv] || game.gamesUrl, 'GET', [
    ...clientHeaders(game),
    ['dwd_platform_token', authToken],
    ['X-Unity-Version', game.unityVersion],
  ]);

  if (response.status !== 200) {
    throw new Error(`getgames failed: HTTP ${response.status} ${response.body}`);
  }
  return JSON.parse(response.body) as Game[];
}

export interface GameSummary {
  gameID: string;
  gameName: string;
  matchType: string;
  turnNumber: number;
  lastMove: number;
  createdAt: number;
  activePlayer: string;
  myTurn: boolean;
  players: { username: string; isMe: boolean; isActive: boolean }[];
}

export interface CheckResult {
  game: GameKey;
  name: string;
  screenName?: string;
  games: GameSummary[];
}

/** Turns a getgames response into what the CLI and page show. Drops account IDs and metadata. */
export function summarise(games: Game[], myAccountId: string): GameSummary[] {
  return games.map((g) => ({
    gameID: g.gameID,
    gameName: g.gameName,
    matchType: g.matchType,
    turnNumber: g.turnNumber,
    lastMove: g.lastMove,
    createdAt: g.createdAt,
    activePlayer: g.names.find((p) => p.accountID === g.activePlayer)?.username ?? 'unknown',
    myTurn: g.activePlayer === myAccountId,
    players: g.names.map((p) => ({ username: p.username, isMe: p.accountID === myAccountId, isActive: p.accountID === g.activePlayer })),
  }));
}

/** Logs in as the given game's client (as the real client does), then lists that game's active games. */
export async function checkGames(key: GameKey, creds: Credentials, env: NodeJS.ProcessEnv = process.env): Promise<CheckResult> {
  const game = GAMES[key];
  const auth = await authenticate(game, creds, env);
  // Send the raw body rather than JSON.stringify(parsed): the signature covers those exact bytes.
  const games = await getGames(game, auth.raw, env);
  return { game: key, name: game.name, screenName: auth.data.attributes?.client?.ScreenName, games: summarise(games, auth.data.accountID) };
}
