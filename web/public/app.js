const $ = (id) => document.getElementById(id);
const PROFILE = 'dwProfile'; // { username, deviceId, accessKey? }: never the password or tokens
const GAMES = { dune: 'Dune: Imperium', ark: 'Ark Nova', root: 'Root' };

/** In memory only: the most recent auth response, from whichever game it came. Gone on reload. */
let lastAuth = null; // { game, token, screenName, at }

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ago = (ms) => {
  if (!ms) return 'never';
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  for (const [u, n] of [['d', 86400], ['h', 3600], ['m', 60]]) if (s >= n) return `${Math.floor(s / n)}${u} ago`;
};
const time = (ms) => new Date(ms).toLocaleTimeString();

function getProfile() { try { return JSON.parse(localStorage.getItem(PROFILE)) || {}; } catch { return {}; } }
function saveProfile() {
  localStorage.setItem(PROFILE, JSON.stringify({ username: $('username').value.trim(), deviceId: $('deviceId').value.trim(), accessKey: $('accessKey').value.trim() || undefined }));
}

async function post(path, body) {
  const { accessKey } = getProfile();
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(accessKey ? { 'x-access-key': accessKey } : {}) },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(data.error === 'Wrong access key' ? 'This site needs an access key (under Advanced).' : data.error || `HTTP ${res.status}`);
  return data;
}

function setStatus(game, text, kind = '') {
  const el = $(`status-${game}`);
  el.textContent = text;
  el.className = `game-status ${kind}`;
}

function renderLastAuth() {
  $('lastAuth').innerHTML = lastAuth
    ? `Last auth: <b>${esc(GAMES[lastAuth.game])}</b> at ${time(lastAuth.at)}${lastAuth.screenName ? ` as ${esc(lastAuth.screenName)}` : ''}. Get games on any game uses this token.`
    : 'Last auth: <b>none yet</b>. Press Auth on any game.';
  for (const key of Object.keys(GAMES)) $(`get-${key}`).disabled = !lastAuth;
}

function renderGames(key, games) {
  const sorted = [...games].sort((a, b) => b.myTurn - a.myTurn || b.lastMove - a.lastMove);
  $(`list-${key}`).innerHTML = sorted.map((g) => `
    <div class="game${g.myTurn ? ' mine' : ''}">
      <div class="name">${esc(g.gameName)}</div>
      <div class="turn${g.myTurn ? ' mine' : ''}">${g.myTurn ? 'Your turn' : `Waiting on ${esc(g.activePlayer)}`}</div>
      <div class="meta">
        Turn ${g.turnNumber} · ${esc(g.matchType)} · last move ${ago(g.lastMove)} ·
        <span class="players">${g.players.map((p) => `<span class="${p.isActive ? 'active' : ''}">${esc(p.isMe ? 'you' : p.username)}</span>`).join(', ')}</span>
      </div>
    </div>`).join('') || '<div class="empty">No active games.</div>';
}

async function auth(key) {
  if (!$('creds').reportValidity()) return;
  saveProfile();
  const button = $(`auth-${key}`);
  button.disabled = true;
  setStatus(key, `Authenticating as the ${GAMES[key]} client…`);
  try {
    const data = await post('/api/login', { game: key, username: $('username').value.trim(), password: $('password').value, deviceId: $('deviceId').value.trim() });
    lastAuth = { game: key, token: data.token, screenName: data.screenName, at: Date.now() };
    renderLastAuth();
    setStatus(key, `Auth OK at ${time(lastAuth.at)}.`, 'ok');
  } catch (err) {
    setStatus(key, `Auth failed: ${err.message.replace(/^Auth failed: /, '')}`, 'bad');
  } finally {
    button.disabled = false;
  }
}

async function getGames(key) {
  if (!lastAuth) return;
  const used = lastAuth;
  const button = $(`get-${key}`);
  button.disabled = true;
  setStatus(key, `Fetching with the ${GAMES[used.game]} token…`);
  try {
    const data = await post('/api/games', { game: key, token: used.token });
    renderGames(key, data.games);
    const mine = data.games.filter((g) => g.myTurn).length;
    setStatus(key, `${data.games.length} game${data.games.length === 1 ? '' : 's'}${mine ? `, ${mine} your turn` : ''}. Fetched ${time(data.checkedAt)} using the ${GAMES[used.game]} token${used.game === key ? '' : ' (cross-game)'}.`, 'ok');
  } catch (err) {
    $(`list-${key}`).innerHTML = '';
    setStatus(key, `Get games failed using the ${GAMES[used.game]} token${used.game === key ? '' : ' (cross-game)'}: ${err.message}`, 'bad');
  } finally {
    button.disabled = !lastAuth;
  }
}

$('games').innerHTML = Object.entries(GAMES).map(([key, name]) => `
  <section class="card">
    <div class="game-head">
      <h2>${esc(name)}</h2>
      <button id="auth-${key}" data-auth="${key}">Auth</button>
      <button id="get-${key}" data-get="${key}" class="primary" disabled>Get games</button>
    </div>
    <div class="game-status" id="status-${key}">Not checked yet.</div>
    <div id="list-${key}"></div>
  </section>`).join('');
$('games').addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (t?.dataset.auth) auth(t.dataset.auth);
  if (t?.dataset.get) getGames(t.dataset.get);
});

// Clean up the oldest format, which also stored the password.
if (localStorage.getItem('dwLogin')) {
  try { const { username, deviceId, accessKey } = JSON.parse(localStorage.getItem('dwLogin')); localStorage.setItem(PROFILE, JSON.stringify({ username, deviceId, accessKey })); } catch {}
  localStorage.removeItem('dwLogin');
}
const profile = getProfile();
$('username').value = profile.username || '';
$('deviceId').value = profile.deviceId || crypto.randomUUID().toUpperCase();
$('accessKey').value = profile.accessKey || '';
(profile.username ? $('password') : $('username')).focus();
renderLastAuth();
$('creds').addEventListener('submit', (e) => e.preventDefault());
