// NBA Field Goal Checker
// Reads NBA.com's public JSON feeds (the same ones the nba.com play-by-play page uses).

const SCHEDULE_URLS = [
  'https://cdn.nba.com/static/json/staticData/scheduleLeagueV2_1.json',
  'https://cdn.nba.com/static/json/staticData/scheduleLeagueV2.json',
];
const PBP_URL = id => `https://cdn.nba.com/static/json/liveData/playbyplay/playbyplay_${id}.json`;
const BOX_URL = id => `https://cdn.nba.com/static/json/liveData/boxscore/boxscore_${id}.json`;
const DAYS_BACK = 7;

const $ = id => document.getElementById(id);

const state = {
  games: [],          // recent games from the schedule
  game: null,         // selected game summary {gameId, away, home, ...}
  made: [],           // made field goals, in game order
};

// ---------- helpers ----------

function etDateString(d) {
  // YYYY-MM-DD in US Eastern time (NBA schedules are keyed by ET date)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d);
}

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function clockText(iso) {
  // "PT11M48.00S" -> "11:48", "PT00M05.30S" -> "0:05.3"
  const m = /PT(\d+)M([\d.]+)S/.exec(iso || '');
  if (!m) return iso || '';
  const min = parseInt(m[1], 10);
  const sec = parseFloat(m[2]);
  if (min === 0 && sec < 60 && sec % 1 !== 0) return `0:${sec.toFixed(1).padStart(4, '0')}`;
  return `${min}:${String(Math.floor(sec)).padStart(2, '0')}`;
}

function periodText(p) {
  return p <= 4 ? `Q${p}` : (p === 5 ? 'OT' : `${p - 4}OT`);
}

function prettyDate(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, {
    weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC',
  });
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function getJson(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

function setStatus(el, msg, isError = false) {
  el.textContent = msg || '';
  el.classList.toggle('error', !!isError);
  el.hidden = !msg;
}

// ---------- game list ----------

async function loadSchedule() {
  let lastErr;
  for (const url of SCHEDULE_URLS) {
    try { return await getJson(url); } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

function teamLabel(t) {
  return { tricode: t.teamTricode, name: `${t.teamCity} ${t.teamName}`.trim(), score: t.score };
}

async function loadGames() {
  const status = $('games-status');
  try {
    const data = await loadSchedule();
    const today = etDateString(new Date());
    const start = etDateString(new Date(Date.now() - DAYS_BACK * 864e5));
    const games = [];
    for (const day of data.leagueSchedule.gameDates) {
      for (const g of day.games) {
        const date = (g.gameDateEst || '').slice(0, 10);
        if (date < start || date > today) continue;
        if (!g.homeTeam?.teamTricode || !g.awayTeam?.teamTricode) continue;
        games.push({
          gameId: g.gameId,
          gameCode: g.gameCode,
          date,
          status: g.gameStatus,           // 1 = scheduled, 2 = live, 3 = final
          statusText: g.gameStatusText,
          away: teamLabel(g.awayTeam),
          home: teamLabel(g.homeTeam),
          label: g.gameLabel,
        });
      }
    }
    games.sort((a, b) => b.date.localeCompare(a.date) || a.gameId.localeCompare(b.gameId));
    state.games = games;
    setStatus(status, games.length ? '' : 'No games in the last 7 days.');
    renderGames();
  } catch (e) {
    setStatus(status,
      `Couldn't load the NBA schedule (${e.message}). You can still paste an nba.com game link above.`, true);
  }
}

function renderGames() {
  const q = $('team-filter').value.trim().toLowerCase();
  const list = state.games.filter(g => !q ||
    [g.away.tricode, g.away.name, g.home.tricode, g.home.name].some(s => s.toLowerCase().includes(q)));

  const byDate = new Map();
  for (const g of list) {
    if (!byDate.has(g.date)) byDate.set(g.date, []);
    byDate.get(g.date).push(g);
  }

  const html = [];
  for (const [date, games] of byDate) {
    html.push(`<div class="date-group"><h2>${esc(prettyDate(date))}</h2><div class="game-grid">`);
    for (const g of games) {
      const showScore = g.status !== 1;
      html.push(`
        <button class="game-card" data-id="${esc(g.gameId)}">
          <div class="row"><span class="team">${esc(g.away.tricode)}</span><span>${showScore ? esc(g.away.score) : ''}</span></div>
          <div class="row"><span class="team">@ ${esc(g.home.tricode)}</span><span>${showScore ? esc(g.home.score) : ''}</span></div>
          <div class="meta">${esc(g.statusText)}${g.label ? ' · ' + esc(g.label) : ''}</div>
        </button>`);
    }
    html.push('</div></div>');
  }
  $('games-list').innerHTML = html.join('') ||
    (state.games.length ? '<p class="status">No games match that filter.</p>' : '');
}

// ---------- selected game ----------

function parseGameId(text) {
  const m = /(\d{10})/.exec(text || '');
  return m ? m[1] : null;
}

async function openGame(gameId, fgNumber, push = true) {
  const hash = `#game=${gameId}${fgNumber ? `&fg=${fgNumber}` : ''}`;
  if (push && location.hash !== hash) history.pushState(null, '', hash);
  $('games-view').hidden = true;
  $('game-view').hidden = false;
  $('result').innerHTML = '';
  $('fg-rows').innerHTML = '';

  let g = state.games.find(x => x.gameId === gameId);
  if (!g) g = await gameFromBoxscore(gameId);
  state.game = g;
  renderGameHeader();

  // scope options
  const sel = $('scope-select');
  sel.innerHTML = `<option value="">Both teams (game total)</option>` +
    (g ? `<option value="${esc(g.away.tricode)}">${esc(g.away.tricode)} only</option>
          <option value="${esc(g.home.tricode)}">${esc(g.home.tricode)} only</option>` : '');

  if (fgNumber) $('fg-input').value = fgNumber;
  await loadPlayByPlay(gameId);
  if (fgNumber) showResult();
  $('fg-input').focus();
}

async function gameFromBoxscore(gameId) {
  // Used when a game is opened by link and isn't in the 7-day list.
  try {
    const { game } = await getJson(BOX_URL(gameId));
    const t = x => ({ tricode: x.teamTricode, name: `${x.teamCity} ${x.teamName}`, score: x.score });
    return {
      gameId, gameCode: game.gameCode, date: (game.gameEt || '').slice(0, 10),
      status: game.gameStatus, statusText: game.gameStatusText, away: t(game.awayTeam), home: t(game.homeTeam),
    };
  } catch {
    return null;
  }
}

function nbaGameUrl(g) {
  if (!g) return null;
  return `https://www.nba.com/game/${g.away.tricode.toLowerCase()}-vs-${g.home.tricode.toLowerCase()}-${g.gameId}/play-by-play`;
}

function renderGameHeader() {
  const g = state.game;
  const el = $('game-header');
  if (!g) {
    el.innerHTML = `<div class="title">Game ${esc(location.hash.match(/\d{10}/)?.[0] || '')}</div>`;
    return;
  }
  const score = g.status !== 1 ? `${g.away.score} – ${g.home.score}` : '';
  el.innerHTML = `
    <div class="title">${esc(g.away.name)} @ ${esc(g.home.name)} ${score ? '&nbsp; ' + esc(score) : ''}</div>
    <div class="meta">${g.date ? esc(prettyDate(g.date)) + ' · ' : ''}${esc(g.statusText || '')}
      · <a href="${esc(nbaGameUrl(g))}" target="_blank" rel="noopener">Open on nba.com</a></div>`;
}

async function loadPlayByPlay(gameId) {
  const status = $('game-status');
  setStatus(status, 'Loading play-by-play…');
  try {
    const data = await getJson(PBP_URL(gameId));
    const actions = [...data.game.actions].sort((a, b) =>
      (a.orderNumber ?? a.actionNumber) - (b.orderNumber ?? b.actionNumber));

    state.made = actions
      .filter(a => a.isFieldGoal === 1 && a.shotResult === 'Made')
      .map(a => ({
        period: a.period,
        clock: clockText(a.clock),
        team: a.teamTricode,
        player: a.playerNameI || a.playerName || '',
        points: a.actionType === '3pt' ? 3 : 2,
        desc: a.description,
        scoreAway: a.scoreAway,
        scoreHome: a.scoreHome,
      }));

    // running counts: game-wide and per team
    const perTeam = {};
    state.made.forEach((fg, i) => {
      fg.n = i + 1;
      perTeam[fg.team] = (perTeam[fg.team] || 0) + 1;
      fg.teamN = perTeam[fg.team];
    });

    const counts = Object.entries(perTeam).map(([t, n]) => `${t} ${n}`).join(', ');
    setStatus(status, state.made.length
      ? `${state.made.length} made field goals so far (${counts}).`
      : 'No made field goals yet. The game may not have started.');
    renderTable();
  } catch (e) {
    state.made = [];
    renderTable();
    setStatus(status, e.status === 403 || e.status === 404
      ? 'No play-by-play available for this game yet (it may not have started).'
      : `Couldn't load play-by-play (${e.message}).`, true);
  }
}

function scopedList() {
  const scope = $('scope-select').value;
  return scope ? state.made.filter(fg => fg.team === scope) : state.made;
}

function renderTable(highlight) {
  const scope = $('scope-select').value;
  const rows = scopedList().map(fg => {
    const num = scope ? fg.teamN : fg.n;
    const cls = fg.points === 3 ? 'three' : 'two';
    return `<tr class="${fg === highlight ? 'hl' : ''}" ${fg === highlight ? 'id="hl-row"' : ''}>
      <td><strong>${num}</strong></td>
      <td>${periodText(fg.period)}</td>
      <td>${esc(fg.clock)}</td>
      <td>${esc(fg.team)}</td>
      <td><span class="pill ${cls}">${fg.points}PT</span></td>
      <td>${esc(fg.player)}</td>
      <td class="play">${esc(fg.desc)}</td>
      <td>${esc(fg.scoreAway)}–${esc(fg.scoreHome)}</td>
    </tr>`;
  });
  $('fg-rows').innerHTML = rows.join('');
}

function showResult() {
  const n = parseInt($('fg-input').value, 10);
  const scope = $('scope-select').value;
  const list = scopedList();
  const out = $('result');
  if (!n || n < 1) { out.innerHTML = ''; return; }

  updateHash(n);

  if (n > list.length) {
    out.innerHTML = `<div class="result-card"><div class="big">Not yet</div>
      <div class="label">There have only been ${list.length} made field goals${scope ? ' by ' + esc(scope) : ''} so far.</div></div>`;
    renderTable();
    return;
  }

  const fg = list[n - 1];
  const cls = fg.points === 3 ? 'three' : 'two';
  const g = state.game;
  const scoreLine = g
    ? `${esc(g.away.tricode)} ${esc(fg.scoreAway)} – ${esc(g.home.tricode)} ${esc(fg.scoreHome)}`
    : `${esc(fg.scoreAway)} – ${esc(fg.scoreHome)}`;

  out.innerHTML = `
    <div class="result-card ${cls}">
      <div class="label">${ordinal(n)} made field goal${scope ? ' by ' + esc(scope) : ' of the game'}</div>
      <div class="big">${fg.points === 3 ? '3-POINTER' : '2-POINTER'}</div>
      <dl>
        <dt>Player</dt><dd>${esc(fg.player)} (${esc(fg.team)})</dd>
        <dt>Time</dt><dd>${periodText(fg.period)} ${esc(fg.clock)}</dd>
        <dt>Play</dt><dd>${esc(fg.desc)}</dd>
        <dt>Score after</dt><dd>${scoreLine}</dd>
        ${scope ? `<dt>Game-wide #</dt><dd>${ordinal(fg.n)} made FG of the game</dd>`
                : `<dt>Team #</dt><dd>${ordinal(fg.teamN)} made FG by ${esc(fg.team)}</dd>`}
      </dl>
    </div>`;

  renderTable(fg);
  const row = document.getElementById('hl-row');
  const wrap = document.querySelector('.table-wrap');
  if (row && wrap) wrap.scrollTop = row.offsetTop - wrap.clientHeight / 2;
}

function updateHash(n) {
  const id = state.game?.gameId || parseGameId(location.hash);
  if (id) history.replaceState(null, '', `#game=${id}${n ? `&fg=${n}` : ''}`);
}

// ---------- routing & events ----------

function route() {
  const params = new URLSearchParams(location.hash.slice(1));
  const id = parseGameId(params.get('game'));
  if (id) {
    openGame(id, parseInt(params.get('fg'), 10) || null, false);
  } else {
    $('game-view').hidden = true;
    $('games-view').hidden = false;
  }
}

$('games-list').addEventListener('click', e => {
  const card = e.target.closest('.game-card');
  if (card) openGame(card.dataset.id);
});
$('team-filter').addEventListener('input', renderGames);
$('link-form').addEventListener('submit', e => {
  e.preventDefault();
  const id = parseGameId($('link-input').value);
  if (id) openGame(id);
  else alert("Couldn't find a game ID in that. Paste a link like https://www.nba.com/game/was-vs-cha-0022600312/play-by-play");
});
$('back-btn').addEventListener('click', () => {
  history.pushState(null, '', location.pathname);
  route();
});
$('fg-form').addEventListener('submit', e => { e.preventDefault(); showResult(); });
$('scope-select').addEventListener('change', () => { renderTable(); if ($('fg-input').value) showResult(); });
$('refresh-btn').addEventListener('click', async () => {
  if (!state.game && !parseGameId(location.hash)) return;
  await loadPlayByPlay(state.game?.gameId || parseGameId(location.hash));
  if ($('fg-input').value) showResult();
});
window.addEventListener('popstate', route);

loadGames();
route();
