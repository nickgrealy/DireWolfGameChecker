import { GAMES, checkGames, credentialsFromEnv, isGameKey } from '../shared/dw';

// Usage: npm run dev -- <dune|ark|root>   (or set DW_GAME). Defaults to dune.
// Reading the client version from the installed app (e.g. DuneImperium.app/Contents/Info.plist) is a possible later step.
async function main(): Promise<void> {
  const key = (process.argv[2] ?? process.env.DW_GAME ?? 'dune').toLowerCase();
  if (!isGameKey(key)) {
    throw new Error(`Unknown game "${key}". Expected one of: ${Object.keys(GAMES).join(', ')}`);
  }
  const creds = credentialsFromEnv();

  console.log(`Authenticating as ${creds.username}`);
  const result = await checkGames(key, creds);
  console.log(`Authenticated: screen name ${result.screenName}`);

  console.log(`${key}: ${result.games.length} game(s)`);
  for (const g of result.games) {
    console.log(`- ${g.gameName} (turn ${g.turnNumber}, waiting on ${g.activePlayer})${g.myTurn ? ' <- your turn' : ''}`);
  }
}

main().catch((error: unknown) => {
  console.error('Error:', error);
  process.exitCode = 1;
});
