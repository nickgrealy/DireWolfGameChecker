# DireWolfGameChecker

Lists your active online games for DireWolf titles (Dune: Imperium, Ark Nova, Root) by calling the same two endpoints the game clients call, so you can see whose turn it is without opening the game.

## How it works

1. **Log in**: `POST /prod/account/v2/userpassauth` with a form body (`username`, `password`, `format=json`, `deviceID`, in that order). The response is a signed JSON blob (`accountID`, `attributes`, `signature`, …).
2. **Fetch games**: `GET /<Stage>/game/v1/getgames?client=<client>`, sending that login response **verbatim** in the `dwd_platform_token` header. It's not re-serialised, because the signature covers the exact bytes.

Each request copies the mitmproxy captures of the real Unity clients: the same headers, in the same order, with nothing extra. That's why it doesn't use `fetch`: undici adds `accept-language`, `sec-fetch-mode` and `connection`, and only speaks HTTP/1.1. Instead, `shared/http.ts` uses `node:http2` or `node:https` directly.

| Game | `x-client` | Client version | Unity | HTTP |
|---|---|---|---|---|
| `dune` (Dune: Imperium) | `worm` | 4.2.0.1854 | 6000.3.17f1 | 2 |
| `ark` (Ark Nova) | `zoo` | 1.3.3.956 | 6000.3.17f1 | 2 |
| `root` (Root) | `tuber` | 2.1.5.2761 | 2022.3.62f2 | 1.1 (Title-Case headers, `Host` first) |

These values live in the `GAMES` table in `shared/dw.ts`. When a game updates, bump its client version there. For Dune, the version is in `DuneImperium.app/Contents/Info.plist`.

## Layout

| Folder | What | Run it |
|---|---|---|
| `shared/` | Login and getgames over exact-header HTTP/2 or HTTP/1.1, plus the `GAMES` table | used by both |
| `cli/` | Command line checker for your own account (credentials from `.env`) | `npm run dev` |
| `web/` | Multi-user web app: a static page and one Vercel function | deploy with Vercel |

## Usage

```sh
npm install
cp .env.example .env   # then fill in DW_USERNAME, DW_PASSWORD, DW_DEVICEID
npm run dev            # dune (default)
npm run dev -- ark
npm run dev -- root
```

You can also set `DW_GAME` in `.env` instead of passing the game name. Requires Node 22+.

`DW_DEVICEID` is the `deviceID` sent at login. To make one, run:

```sh
npm run device-id
```

This prints a random v5 UUID (add `--upper` for uppercase). Generate it once and keep it in `.env`: a new ID looks like a new device to the server.

You can also copy your real client's `deviceID` from a mitmproxy capture (`hooked.yaml` has `record` and `playback` scripts for each game).

## Web app (`web/`)

Anyone with a Dire Wolf account can sign in and see their games. Browsers can't call the Dire Wolf endpoints directly: getgames' CORS policy doesn't allow the `dwd_platform_token` or `x-client*` headers, userpassauth has no CORS at all, and pages can't set `User-Agent`. So the page goes through a small, stateless Vercel function that reuses `shared/`:

- `web/public/index.html` is the page. Users sign in with their email and password, and a device ID is generated for their browser (they can paste their own under Advanced). All three are kept in that browser's `localStorage`. Sign out removes the password.
- `web/api/games.ts` handles `POST /api/games` with JSON `{ username, password, deviceId, game }`, where game is `dune`, `ark`, `root` or `all`. It logs in once per game, as the real clients do, and returns game names, turns and players only. It stores and logs nothing from the request, and never returns the token, password, device ID or account IDs.
- `web/vercel.json` pins the function to `pdx1` (us-west-2), the same AWS region as the Dire Wolf APIs.

Abuse guards: an optional `ACCESS_KEY` env var. If it's set, users must enter it once, under Advanced. There's also a best-effort limit of 10 requests a minute per IP, per warm instance.

### Deploy

1. Create a Vercel project from this repo and set **Root Directory** to `web` (Settings, Build and Deployment). Leave "Include files outside the root directory" on, since the function imports `../shared`.
2. Optionally add `ACCESS_KEY` (`openssl rand -base64 24`) under Settings, Environment Variables.
3. Deploy: push to the connected branch, or run `npx vercel --prod` from the repo root.

No Dire Wolf credentials are configured on the server.

### Run it locally

`npx vercel dev` from the repo root, once the project is linked.

## Secrets

- CLI: credentials come only from `.env`, which is gitignored. The repo contains no real values.
- Web app: each user's credentials live in their own browser's `localStorage`, in plain text, and are readable by any script on that origin. The page loads no third-party scripts. The server passes them to Dire Wolf on each refresh and keeps nothing.
- The login response is a bearer credential: anyone holding it can call getgames as you until it expires. The script never logs it, and logs mask the device ID and account ID.
- `*.har` captures contain your password and that token. They're gitignored, so don't commit or paste them.
