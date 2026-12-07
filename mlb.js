// MLB page: games by date, market results and player props settled from MLB's official game data (statsapi.mlb.com),
// which (unlike nba.com and NHL.com) allows other websites to read it.
const API = 'https://statsapi.mlb.com/api';
const $ = id => document.getElementById(id);
const state = { date: null, dates: [], games: [], feed: null, mk: null };
const DASH = '<span class="dim">—</span>';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const etDate = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
function prettyDate(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
async function getJson(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
function setStatus(el, msg, isError = false) { el.textContent = msg || ''; el.classList.toggle('error', !!isError); el.hidden = !msg; }

// ---------- dates & games ----------
// Days with games over the past year, so the page can open on the latest one (e.g. in the off-season).
async function loadDates() {
  const today = etDate(new Date());
  const start = etDate(new Date(Date.now() - 365 * 864e5));
  const d = await getJson(`${API}/v1/schedule?sportId=1&gameType=R,F,D,L,W&startDate=${start}&endDate=${today}&fields=dates,date,totalGames`);
  state.dates = (d.dates || []).filter(x => x.totalGames > 0).map(x => x.date);
  return state.dates[state.dates.length - 1] || today;
}
async function loadDay(date) {
  await state.datesLoaded;
  state.date = date;
  $('date-input').value = date;
  const i = state.dates.indexOf(date);
  $('prev-day').disabled = i === 0;
  $('next-day').disabled = i === -1 || i >= state.dates.length - 1;
  setStatus($('games-status'), 'Loading games…');
  $('games-list').innerHTML = '';
  try {
    const d = await getJson(`${API}/v1/schedule?sportId=1&date=${date}&hydrate=linescore`);
    state.games = (d.dates?.[0]?.games || []).map(g => ({
      pk: g.gamePk, state: g.status.abstractGameState, status: g.status.detailedState, time: g.gameDate, dh: g.doubleHeader !== 'N' ? g.gameNumber : 0,
      inning: g.linescore?.currentInning, away: { name: g.teams.away.team.name, score: g.teams.away.score }, home: { name: g.teams.home.team.name, score: g.teams.home.score },
    }));
    setStatus($('games-status'), state.games.length ? '' : `No MLB games on ${prettyDate(date)}.`);
    renderGames();
  } catch (e) {
    setStatus($('games-status'), `Couldn't load games (${e.message}).`, true);
  }
}
function renderGames() {
  const q = $('team-filter').value.trim().toLowerCase();
  const list = state.games.filter(g => !q || [g.away.name, g.home.name].some(n => n.toLowerCase().includes(q)));
  $('games-list').innerHTML = `<div class="date-group"><h2>${esc(prettyDate(state.date))}</h2><div class="game-grid">${list.map(g => `
    <button class="game-card" data-pk="${g.pk}">
      <div class="row"><span class="team">${esc(g.away.name)}</span><span>${g.state !== 'Preview' ? esc(g.away.score ?? '') : ''}</span></div>
      <div class="row"><span class="team">@ ${esc(g.home.name)}</span><span>${g.state !== 'Preview' ? esc(g.home.score ?? '') : ''}</span></div>
      <div class="meta">${esc(g.status)}${g.state === 'Final' && g.inning && g.inning !== 9 ? ` (${g.inning})` : ''}${g.dh ? ` · Game ${g.dh}` : ''}</div>
    </button>`).join('')}</div></div>` + (!list.length && state.games.length ? '<p class="status">No games match that filter.</p>' : '');
}
function stepDay(dir) {
  const i = state.dates.indexOf(state.date);
  let next;
  if (i !== -1) next = state.dates[i + dir];
  else next = dir < 0 ? [...state.dates].reverse().find(d => d < state.date) : state.dates.find(d => d > state.date);
  if (next) { history.replaceState(null, '', `#date=${next}`); loadDay(next); }
}

// ---------- game ----------
async function openGame(pk, push = true) {
  if (push) history.pushState(null, '', `#game=${pk}`);
  $('games-view').hidden = true;
  $('game-view').hidden = false;
  ['game-header', 'linescore', 'markets', 'props'].forEach(x => { $(x).innerHTML = ''; });
  await loadGame(pk);
}
async function loadGame(pk) {
  setStatus($('game-status'), 'Loading game…');
  try {
    const feed = await getJson(`${API}/v1.1/game/${encodeURIComponent(pk)}/feed/live`);
    state.feed = feed;
    state.mk = window.MLBMarkets.compute(feed);
    setStatus($('game-status'), feed.gameData.status.abstractGameState === 'Preview' ? "This game hasn't started yet." : '');
    renderHeader(); renderLinescore(); renderMarkets(); renderProps();
  } catch (e) {
    console.error(e);
    setStatus($('game-status'), `Couldn't load this game (${e.message}).`, true);
  }
}
function renderHeader() {
  const f = state.feed, gd = f.gameData, m = state.mk;
  const date = gd.datetime?.officialDate || '';
  $('game-header').innerHTML = `
    <div class="title">${esc(gd.teams.away.name)} @ ${esc(gd.teams.home.name)} &nbsp; ${m.final.a} – ${m.final.h}</div>
    <div class="meta">${date ? esc(prettyDate(date)) + ' · ' : ''}${esc(gd.status.detailedState)}${m.played !== 9 && gd.status.abstractGameState === 'Final' ? ` (${m.played} innings)` : ''}
      ${gd.venue?.name ? ` · ${esc(gd.venue.name)}` : ''}
      · <a href="https://www.mlb.com/gameday/${esc(gd.game.pk)}" target="_blank" rel="noopener">MLB.com Gameday</a>
      · <a href="https://www.mlb.com/gameday/${esc(gd.game.pk)}/final/box" target="_blank" rel="noopener">Official box score</a></div>`;
}
function renderLinescore() {
  const m = state.mk;
  const n = Math.max(m.innings.length, m.sched);
  const cell = v => (v == null ? '<span class="dim">x</span>' : v);
  const row = (t, side) => `<tr><th>${esc(t.abbr)}</th>${Array.from({ length: n }, (_, i) => `<td>${cell(m.innings[i]?.[side])}</td>`).join('')}
    <td><strong>${side === 'a' ? m.final.a : m.final.h}</strong></td><td>${side === 'a' ? m.hitsTotals.a : m.hitsTotals.h}</td><td>${side === 'a' ? m.errors.a : m.errors.h}</td></tr>`;
  $('linescore').innerHTML = `<div class="table-wrap-x"><table class="mkt-table num linescore"><thead><tr><th></th>${Array.from({ length: n }, (_, i) => `<th>${i + 1}</th>`).join('')}<th>R</th><th>H</th><th>E</th></tr></thead>
    <tbody>${row(m.away, 'a')}${row(m.home, 'h')}</tbody></table></div>`;
}

const list = (title, rows) => `
  <h3>${esc(title)}</h3>
  <table class="mkt-table"><tbody>${rows.map(([k, v, note]) => `
    <tr><th>${esc(k)}</th><td><strong>${esc(v)}</strong></td><td class="dim">${esc(note || '')}</td></tr>`).join('')}</tbody></table>`;

function renderMarkets() {
  const m = state.mk;
  const grp = m.groups.map(g => `<tr${g.complete ? '' : ' class="dim"'}><th>${esc(g.label)}</th><td>${g.a}</td><td>${g.h}</td><td>${g.total}</td>
    <td><strong>${esc(g.winner)}</strong>${g.winner !== 'Tie' ? ` by ${g.margin}` : ''}${g.complete ? '' : ' <span class="dim">(not completed)</span>'}</td></tr>`).join('');
  const quick = [1, 3, 5, 7, 10].map(x => { const r = m.race(x); return `<td><strong>${esc(r.winner)}</strong>${r.when ? `<div class="dim">${esc(r.when)}</div>` : ''}</td>`; }).join('');
  $('markets').innerHTML = `
    <h2>Market results</h2>
    <p class="dim">Settled from MLB's official game data using the sportsbook's baseball house rules. Always confirm against the official
      result before grading anything.</p>
    ${m.rows.notes.map(n => `<p class="status error">${esc(n)}</p>`).join('')}
    <h3>Score by innings <span class="dim">(moneyline, run line, totals and team totals for any group of innings)</span></h3>
    <table class="mkt-table num"><thead><tr><th></th><th>${esc(m.away.abbr)}</th><th>${esc(m.home.abbr)}</th><th>Total</th><th>Result</th></tr></thead><tbody>${grp}</tbody></table>
    <p class="dim small">Inning groups (1st, first 3/5/7) exclude extra innings; a tie there voids a 2-way bet and wins "Tie" in a 3-way bet.
      Single-inning results are in the line score above.</p>
    ${list('Game result', m.rows.game)}
    ${list('Scoring', m.rows.scoring)}
    <h3>Race to X runs</h3>
    <table class="mkt-table num"><thead><tr><th>Runs</th>${[1, 3, 5, 7, 10].map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody><tr><th>First to reach</th>${quick}</tr></tbody></table>
    <form id="race-form" class="race-form">Race to <input id="race-x" type="number" min="1" value="4">
      <select id="race-what"><option value="runs">runs</option><option value="hits">hits</option></select>
      <button type="submit" class="secondary">Check</button> <span id="race-result"></span></form>
    <form id="xth-form" class="race-form">Team to score run number <input id="xth-x" type="number" min="1" value="1">
      <button type="submit" class="secondary">Check</button> <span id="xth-result"></span></form>
    ${list('First team to …', m.rows.firsts)}
    <p class="dim small">A 2-way bet is void if the event doesn't happen; in a 3-way bet the "none" option wins. The official scorer's decisions apply.</p>`;
  $('race-form').addEventListener('submit', e => {
    e.preventDefault();
    const r = m.race(parseInt($('race-x').value, 10) || 1, $('race-what').value);
    $('race-result').innerHTML = r.winner === 'Neither' ? '<strong>Neither team</strong>' : `<strong>${esc(r.winner)}</strong> <span class="dim">${esc(r.when)}</span>`;
  });
  $('xth-form').addEventListener('submit', e => {
    e.preventDefault();
    const r = m.xthRun(parseInt($('xth-x').value, 10) || 1);
    $('xth-result').innerHTML = r ? `<strong>${esc(r.team)}</strong> <span class="dim">${esc(r.when)}: ${esc(r.text)}</span>` : '<strong>Not reached</strong>';
  });
}

function renderProps() {
  const m = state.mk;
  if (!$('props-team')) {
    $('props').innerHTML = `
      <h2>Player props</h2>
      <p class="dim">From MLB's official box score. Batter props need the player to start and get a plate appearance; pitcher props need the
        pitcher to start and throw a pitch.</p>
      <div class="toolbar"><label class="inline">Team <select id="props-team"><option value="">Both teams</option></select></label></div>
      <div id="props-body"></div>`;
    $('props-team').addEventListener('change', renderProps);
  }
  const sel = $('props-team');
  if (sel.options.length === 1) sel.insertAdjacentHTML('beforeend', `<option>${esc(m.away.abbr)}</option><option>${esc(m.home.abbr)}</option>`);
  const team = sel.value;
  const keep = r => !team || r.team === team;
  const bat = m.batters.filter(keep).map(b => `<tr${b.starter ? '' : ' class="dim"'}><th>${esc(b.name)} <span class="dim">${esc(b.team)}${b.starter ? '' : ' · sub'}</span></th>
    <td>${b.pa}</td><td>${b.ab}</td><td><strong>${b.h}</strong></td><td>${b.s1}</td><td>${b.d2}</td><td>${b.d3}</td><td>${b.hr}</td><td><strong>${b.tb}</strong></td>
    <td>${b.r}${b.ghostR ? ` <span class="dim" title="Box score: ${b.r + b.ghostR}">(box ${b.r + b.ghostR})</span>` : ''}</td><td>${b.rbi}</td><td>${b.hrr}</td><td>${b.sb}</td><td>${b.bb}</td><td>${b.k}</td></tr>`).join('');
  const pit = m.pitchers.filter(keep).map(p => `<tr><th>${esc(p.name)} <span class="dim">${esc(p.team)}${p.starter ? ' · starter' : ''}</span></th>
    <td>${esc(p.ip)}</td><td>${p.outs}</td><td><strong>${p.k}</strong></td><td>${p.h}</td><td>${p.r}</td><td>${p.er}</td><td>${p.bb}</td><td>${p.hbp}</td><td>${p.hr}</td>
    <td>${p.pitches}</td><td>${p.bf}</td><td>${p.decision ? `<strong>${p.decision}</strong>` : DASH}</td></tr>`).join('');
  const fi = m.pitchers.filter(p => p.starter && keep(p)).map(p => {
    const f = m.firstInning[p.id] || {};
    return `<tr><th>${esc(p.name)} <span class="dim">${esc(p.team)}</span></th><td>${f.bf ?? DASH}</td><td>${f.k ?? DASH}</td>
      <td>${f.k >= 1 ? '<strong>Yes</strong>' : f.outs >= 3 ? 'No' : 'Void (didn\'t finish the 1st)'}</td><td>${f.bf === 3 ? '<strong>Yes</strong>' : 'No'}</td><td>${f.k >= 3 ? '<strong>Yes</strong>' : 'No'}</td></tr>`;
  }).join('');
  $('props-body').innerHTML = `
    <h3>Batters</h3>
    <div class="table-wrap-x"><table class="mkt-table num props"><thead><tr>${['Player', 'PA', 'AB', 'H', '1B', '2B', '3B', 'HR', 'TB', 'R', 'RBI', 'H+R+RBI', 'SB', 'BB', 'K'].map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${bat}</tbody></table></div>
    <p class="dim small">Total bases count hits only (single 1, double 2, triple 3, home run 4). Runs exclude runs scored as the runner placed on 2nd
      in extra innings (the box score counts them; shown in brackets). Substitutes are greyed out: batter props need a starter.</p>
    <h3>Pitchers</h3>
    <div class="table-wrap-x"><table class="mkt-table num props"><thead><tr>${['Pitcher', 'IP', 'Outs', 'K', 'H', 'R', 'ER', 'BB', 'HBP', 'HR', 'Pitches', 'Batters faced', 'Decision'].map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${pit}</tbody></table></div>
    <p class="dim small">Runs allowed include unearned runs. Walks allowed exclude hit-by-pitch and include intentional walks. A starter needs 5 innings for a win.</p>
    <h3>Starting pitchers: 1st inning</h3>
    <table class="mkt-table num props"><thead><tr><th>Starter</th><th>Batters faced</th><th>Strikeouts</th><th>1+ strikeout in the 1st</th><th>Perfect start (3 batters)</th><th>Struck out the side</th></tr></thead><tbody>${fi}</tbody></table>
    ${list('Player firsts and specials', m.playerFirsts)}`;
}

// ---------- links ----------
// mlb.com: …/gameday/phillies-vs-mets/2026/09/20/823570 or …/gameday/823570; or a bare game number.
function pkFromLink(text) {
  const m = /gameday\/(?:[a-z0-9-]+\/\d{4}\/\d{2}\/\d{2}\/)?(\d{6,})/i.exec(text) || /^\s*(\d{6,})\s*$/.exec(text);
  return m ? m[1] : null;
}

// ---------- routing & events ----------
async function route() {
  const params = new URLSearchParams(location.hash.slice(1));
  const pk = params.get('game');
  if (pk && /^\d+$/.test(pk)) { openGame(pk, false); return; }
  $('game-view').hidden = true;
  $('games-view').hidden = false;
  const date = params.get('date');
  if (/^\d{4}-\d{2}-\d{2}$/.test(date || '')) loadDay(date);
  else if (!state.date) loadDay(await state.datesLoaded);
}
$('games-list').addEventListener('click', e => { const c = e.target.closest('.game-card'); if (c) openGame(c.dataset.pk); });
$('team-filter').addEventListener('input', renderGames);
$('prev-day').addEventListener('click', () => stepDay(-1));
$('next-day').addEventListener('click', () => stepDay(1));
$('date-input').addEventListener('change', e => { if (e.target.value) { history.replaceState(null, '', `#date=${e.target.value}`); loadDay(e.target.value); } });
$('link-form').addEventListener('submit', e => {
  e.preventDefault();
  const pk = pkFromLink($('link-input').value);
  if (pk) { setStatus($('games-status'), ''); openGame(pk); }
  else setStatus($('games-status'), "Couldn't read that link. Paste a link like https://www.mlb.com/gameday/phillies-vs-mets/2026/09/20/823570", true);
});
$('back-btn').addEventListener('click', () => {
  history.pushState(null, '', location.pathname + (state.date ? `#date=${state.date}` : ''));
  route();
});
$('refresh-btn').addEventListener('click', () => state.feed && loadGame(state.feed.gameData.game.pk));
window.addEventListener('popstate', route);
state.datesLoaded = loadDates().catch(() => etDate(new Date()));
route();
