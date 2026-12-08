# DireWolfGameChecker

Lists your active online games for DireWolf titles (Dune: Imperium, Ark Nova, Root) by calling the same two endpoints the game clients call, so you can see whose turn it is without opening the game.

## How it works

1. **Log in**: `POST /prod/account/v2/userpassauth` with a form body (`username`, `password`, `format=json`, `deviceID`, in that order). The response is a signed JSON blob (`accountID`, `attributes`, `signature`, …).
2. **Fetch games**: `GET /<Stage>/game/v1/getgames?client=<client>`, sending that login response **verbatim** in the `dwd_platform_token` header. It's not re-serialised, because the signature covers the exact bytes.

Each request copies the mitmproxy captures of the real Unity clients: the same headers, in the same order, with nothing extra. That's why it doesn't use `fetch`: undici adds `accept-language`, `sec-fetch-mode` and `connection`, and only speaks HTTP/1.1. Instead, `src/http.ts` uses `node:http2` or `node:https` directly.

| Game | `x-client` | Client version | Unity | HTTP |
|---|---|---|---|---|
| `dune` (Dune: Imperium) | `worm` | 4.2.0.1854 | 6000.3.17f1 | 2 |
| `ark` (Ark Nova) | `zoo` | 1.3.3.956 | 6000.3.17f1 | 2 |
| `root` (Root) | `tuber` | 2.1.5.2761 | 2022.3.62f2 | 1.1 (Title-Case headers, `Host` first) |

These values live in the `GAMES` table in `src/dw.ts`. When a game updates, bump its client version there. For Dune, the version is in `DuneImperium.app/Contents/Info.plist`.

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

## Web page (Vercel)

Browsers can't call these endpoints directly. getgames' CORS policy doesn't allow the `dwd_platform_token` or `x-client*` headers, userpassauth has no CORS at all, and pages can't set `User-Agent`. So the page goes through a small Vercel function that reuses the same code:

- `public/index.html`: the page. It asks for an access key once, keeps it in `localStorage`, and shows each game's active games with yours-to-play first.
- `api/games.ts`: `GET /api/games?game=dune|ark|root|all` with header `x-access-key`. It logs in with the DW_* env vars (one login per game, as the real clients do) and returns game names, turns and players only. It never returns the token, password, device ID or account IDs.
- `vercel.json` pins the function to `pdx1` (us-west-2), the same AWS region as the DireWolf APIs.

Deploy:

```sh
npx vercel link
npx vercel env add DW_USERNAME production
npx vercel env add DW_PASSWORD production   # mark as sensitive
npx vercel env add DW_DEVICEID production
npx vercel env add ACCESS_KEY production    # e.g. openssl rand -base64 24
npx vercel --prod
```

Then open the deployment URL and enter your `ACCESS_KEY`. Anyone with the URL and the key can see your game list, so don't share the key. Each refresh logs in once per game, so refresh by hand rather than on a short timer.

## Secrets

- Credentials come only from `.env` locally, or from Vercel environment variables when deployed. `.env` is gitignored, and the repo contains no real values.
- The login response is a bearer credential: anyone holding it can call getgames as you until it expires. The script never logs it, and logs mask the device ID and account ID.
- `*.har` captures contain your password and that token. They're gitignored, so don't commit or paste them.
