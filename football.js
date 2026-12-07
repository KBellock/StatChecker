// Drive Results for the NFL and NCAA football pages — uses ESPN's public API (allows browser access from any site).
// Each page sets window.FOOTBALL before loading this script; the defaults are the NFL page's.
const CFG = Object.assign({
  api: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl',
  parser: window.NFLParse,
  scoreboardParams: '',          // e.g. '&groups=80&limit=300' for all FBS games
  espnPath: 'nfl',               // espn.com/<path>/game/_/gameId/…
  nflLinks: true,                // accept nfl.com game links
  league: 'nfl',                 // 'nfl' or 'ncaaf': which house rules apply to the market results
  linkExample: 'https://www.nfl.com/games/chiefs-at-rams-2026-reg-13',
}, window.FOOTBALL || {});
const API = CFG.api;
const $ = id => document.getElementById(id);
const P = CFG.parser;
// Scoreboard URL with the page's extra parameters.
const scoreboardUrl = (qs = '') => {
  const q = (qs.replace(/^\?/, '') + CFG.scoreboardParams).replace(/^&/, '');
  return `${API}/scoreboard${q ? '?' + q : ''}`;
};

const state = {
  calendar: [],      // [{seasontype, week, label, startDate}]
  season: null,
  current: null,     // {seasontype, week}
  game: null,        // parsed game: {id, away, home, drives:[…], status}
};

// ---------- helpers ----------
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
async function getJson(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
function setStatus(el, msg, isError = false) {
  el.textContent = msg || '';
  el.classList.toggle('error', !!isError);
  el.hidden = !msg;
}
const periodText = n => (n <= 4 ? `Q${n}` : (n === 5 ? 'OT' : `${n - 4}OT`));
const SEASON_TYPES = { 1: 'Preseason', 2: 'Regular Season', 3: 'Postseason' };

// Drive result → label and color class.
const RESULTS = {
  'TD': ['Offensive TD', 'td'],
  'FG': ['Field Goal', 'fg'],
  'MISSED FG': ['Missed FG', 'miss'],
  'BLOCKED FG': ['Blocked FG', 'miss'],
  'BLOCKED FG, DOWNS': ['Blocked FG', 'miss'],
  'PUNT': ['Punt', 'punt'],
  'BLOCKED PUNT': ['Blocked Punt', 'to'],
  'BLOCKED PUNT TD': ['Blocked Punt (Def TD)', 'to'],
  'PUNT TD': ['Punt (Return TD)', 'punt'],
  'INT': ['Interception', 'to'],
  'INT TD': ['Interception (Pick-6)', 'to'],
  'FUMBLE': ['Fumble', 'to'],
  'FUMBLE TD': ['Fumble (Def TD)', 'to'],
  'FUMBLE, SF': ['Fumble, Safety', 'to'],
  'SF': ['Safety', 'to'],
  'DOWNS': ['Turnover on Downs', 'to'],
  'END OF HALF': ['End of Half', 'end'],
  'END OF GAME': ['End of Game', 'end'],
};
function driveResult(drive) {
  const code = (drive.result || '').toUpperCase();
  if (RESULTS[code]) return { label: RESULTS[code][0], cls: RESULTS[code][1] };
  if (!code && !drive.displayResult) return { label: 'In progress', cls: 'live' };
  const label = drive.displayResult || drive.result;
  const cls = /touchdown/i.test(label) ? 'td' : /field goal/i.test(label) ? 'fg' : /punt/i.test(label) ? 'punt'
    : /interception|fumble|downs|safety|blocked/i.test(label) ? 'to' : 'end';
  return { label, cls };
}

// ---------- week list ----------
async function loadWeek(seasontype, week, season) {
  const status = $('games-status');
  setStatus(status, 'Loading games…');
  $('games-list').innerHTML = '';
  try {
    const qs = seasontype ? `?seasontype=${seasontype}&week=${week}${season ? `&dates=${season}` : ''}` : '';
    const data = await getJson(scoreboardUrl(qs));
    state.season = data.season?.year || season;
    state.current = { seasontype: data.season?.type ?? seasontype, week: data.week?.number ?? week };
    // With no week asked for, ESPN answers with the current week: remember it.
    if (!seasontype) state.thisWeek = { season: state.season, ...state.current };
    else ensureThisWeek();
    if (!state.calendar.length || season) buildCalendar(data);
    renderWeekSelect();
    state.events = data.events || [];
    renderGames();
    setStatus(status, data.events?.length ? '' : 'No games this week.');
  } catch (e) {
    setStatus(status, `Couldn't load games (${e.message}). You can still paste a game link above.`, true);
  }
}

// Learns the current week when the page was opened on another week (e.g. from a shared link).
let thisWeekRequest = null;
function ensureThisWeek() {
  if (state.thisWeek || thisWeekRequest) return;
  thisWeekRequest = getJson(scoreboardUrl()).then(d => {
    state.thisWeek = { season: d.season?.year, seasontype: d.season?.type, week: d.week?.number };
    renderWeekSelect();
  }, () => {});
}

function isThisWeek(season, seasontype, week) {
  const t = state.thisWeek;
  return !!t && Number(t.season) === Number(season) && Number(t.seasontype) === Number(seasontype) && Number(t.week) === Number(week);
}

// The address only remembers a week other than the current one, so the plain page always opens on this week.
function weekHash(season, seasontype, week) {
  return isThisWeek(season, seasontype, week) ? '' : `#week=${season}-${seasontype}-${week}`;
}

function buildCalendar(data) {
  state.calendar = [];
  for (const group of data.leagues?.[0]?.calendar || []) {
    for (const e of group.entries || []) {
      state.calendar.push({ seasontype: Number(group.value), week: Number(e.value), label: e.label, group: group.label });
    }
  }
}

function weekIndex() {
  return state.calendar.findIndex(c => c.seasontype === Number(state.current.seasontype) && c.week === Number(state.current.week));
}

function renderWeekSelect() {
  const sel = $('week-select');
  sel.innerHTML = state.calendar.map((c, i) =>
    `<option value="${i}">${esc(state.season)} ${esc(c.group === 'Regular Season' ? c.label : `${c.group}: ${c.label}`)}${
      isThisWeek(state.season, c.seasontype, c.week) ? ' (this week)' : ''}</option>`).join('');
  const i = weekIndex();
  if (i >= 0) sel.value = String(i);
  $('prev-week').disabled = i <= 0;
  $('next-week').disabled = i < 0 || i >= state.calendar.length - 1;
  $('this-week').hidden = !state.thisWeek || isThisWeek(state.season, state.current.seasontype, state.current.week);
}

function goWeek(i) {
  const c = state.calendar[i];
  if (!c) return;
  history.replaceState(null, '', location.pathname + weekHash(state.season, c.seasontype, c.week));
  loadWeek(c.seasontype, c.week, state.season);
}

function renderGames() {
  const q = ($('game-filter')?.value || '').trim().toLowerCase();
  const events = (state.events || []).filter(ev => !q || ev.competitions[0].competitors.some(c =>
    [c.team.abbreviation, c.team.displayName, c.team.shortDisplayName, c.team.location, c.team.name]
      .some(s => (s || '').toLowerCase().includes(q))));
  const byDay = new Map();
  for (const ev of [...events].sort((a, b) => a.date.localeCompare(b.date))) {
    const day = new Date(ev.date).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(ev);
  }
  const html = [];
  for (const [day, evs] of byDay) {
    html.push(`<div class="date-group"><h2>${esc(day)}</h2><div class="game-grid">`);
    for (const ev of evs) {
      const comp = ev.competitions[0];
      const away = comp.competitors.find(c => c.homeAway === 'away');
      const home = comp.competitors.find(c => c.homeAway === 'home');
      const started = ev.status.type.state !== 'pre';
      html.push(`
        <button class="game-card" data-id="${esc(ev.id)}">
          <div class="row"><span class="team">${logo(away.team.logo)}${esc(away.team.abbreviation)}</span><span>${started ? esc(away.score) : ''}</span></div>
          <div class="row"><span class="team">${logo(home.team.logo)}@ ${esc(home.team.abbreviation)}</span><span>${started ? esc(home.score) : ''}</span></div>
          <div class="meta">${esc(ev.status.type.shortDetail)}</div>
        </button>`);
    }
    html.push('</div></div>');
  }
  $('games-list').innerHTML = html.join('');
}
const logo = url => (url ? `<img class="logo" src="${esc(url)}" alt="" loading="lazy" onerror="this.remove()">` : '');

// ---------- game ----------
async function openGame(id, push = true) {
  if (push) history.pushState(null, '', `#game=${id}`);
  $('games-view').hidden = true;
  $('game-view').hidden = false;
  $('drives').innerHTML = '';
  $('summary').innerHTML = '';
  $('game-header').innerHTML = '';
  await loadGame(id, true);
}

async function loadGame(id, resetFilters) {
  const status = $('game-status');
  setStatus(status, 'Loading drives…');
  try {
    const data = await getJson(`${API}/summary?event=${encodeURIComponent(id)}`);
    state.game = parseGame(id, data);
    try {
      state.markets = window.Markets ? window.Markets.compute(data, { league: CFG.league, parser: P }) : null;
    } catch (err) {
      console.error(err);
      state.markets = null;
    }
    renderHeader();
    if (resetFilters) renderFilters();
    renderDrives();
    renderMarkets();
    setStatus(status, state.game.drives.length ? '' : 'No drives yet. The game may not have started.');
  } catch (e) {
    setStatus(status, `Couldn't load this game (${e.message}).`, true);
  }
}

function parseGame(id, data) {
  const comp = data.header.competitions[0];
  const team = ha => {
    const c = comp.competitors.find(x => x.homeAway === ha);
    return { id: c.team.id, abbr: c.team.abbreviation, name: c.team.displayName || c.team.name, logo: c.team.logos?.[0]?.href, score: c.score };
  };
  const away = team('away'), home = team('home');

  // Full names from the box score, keyed by team + "initial|lastname".
  const fullNames = new Map(), dupes = new Set();
  for (const t of data.boxscore?.players || []) {
    for (const s of t.statistics || []) for (const a of s.athletes || []) {
      const k = t.team.abbreviation + ' ' + P.athleteKey(a.athlete);
      const prev = fullNames.get(k);
      if (prev && prev !== a.athlete.displayName) dupes.add(k);
      fullNames.set(k, a.athlete.displayName);
    }
  }
  const fullName = (abbr, short) => {
    const k = abbr + ' ' + P.nameKey(short);
    return !dupes.has(k) && fullNames.get(k) || short;
  };

  const list = [...(data.drives?.previous || [])];
  const cur = data.drives?.current;
  if (cur && !list.some(d => d.id === cur.id)) list.push(cur);

  const drives = list.map((d, i) => {
    const last = d.plays?.[d.plays.length - 1];
    const players = P.driveStats(d)
      .sort((a, b) => (b.pass.att > 0) - (a.pass.att > 0))
      .map(p => ({ ...p, full: fullName(d.team?.abbreviation, p.name) }));
    return {
      n: i + 1,
      team: d.team?.abbreviation,
      teamLogo: d.team?.logos?.[0]?.href,
      period: d.start?.period?.number,
      clock: d.start?.clock?.displayValue,
      startAt: d.start?.text,
      summary: d.description,
      result: driveResult(d),
      score: last ? { away: last.awayScore, home: last.homeScore } : null,
      players,
      plays: (d.plays || []).map(p => ({
        period: p.period?.number, clock: p.clock?.displayValue, dd: p.start?.shortDownDistanceText,
        text: p.text, type: p.type?.text,
      })),
    };
  });

  return {
    id, away, home, drives,
    status: comp.status?.type?.shortDetail || comp.status?.type?.description || '',
    week: data.header.week, season: data.header.season,
  };
}

function renderHeader() {
  const g = state.game;
  $('game-header').innerHTML = `
    <div class="title">${logo(g.away.logo)}${esc(g.away.name)} ${esc(g.away.score ?? '')}
      &nbsp;@&nbsp; ${logo(g.home.logo)}${esc(g.home.name)} ${esc(g.home.score ?? '')}</div>
    <div class="meta">${esc(g.status)}${g.season ? ` · ${esc(g.season.year)} ${esc(SEASON_TYPES[g.season.type] || '')}` : ''}${g.week ? ` · Week ${esc(g.week)}` : ''}
      · <a href="https://www.espn.com/${CFG.espnPath}/game/_/gameId/${esc(g.id)}" target="_blank" rel="noopener">ESPN game page</a></div>`;
}

function renderFilters() {
  const g = state.game;
  $('drive-team').innerHTML = `<option value="">Both teams</option>
    <option value="${esc(g.away.abbr)}">${esc(g.away.abbr)}</option>
    <option value="${esc(g.home.abbr)}">${esc(g.home.abbr)}</option>`;
  const labels = [...new Set(g.drives.map(d => d.result.label))];
  $('result-filter').innerHTML = `<option value="">All results</option>` +
    labels.map(l => `<option>${esc(l)}</option>`).join('');
}

const DASH = '<span class="dim">—</span>';

// Yards to the end zone -> "opp 17", "own 35", "50", "End zone".
function yardLine(ytz) {
  if (ytz == null) return '—';
  if (ytz <= 0) return 'End zone';
  if (ytz === 50) return '50';
  return ytz < 50 ? `opp ${ytz}` : `own ${100 - ytz}`;
}

// ---------- market results ----------
function renderMarkets() {
  const el = $('markets');
  if (!el) return;
  const m = state.markets;
  if (!m) { el.innerHTML = ''; return; }
  const list = (title, rows) => `
    <h3>${esc(title)}</h3>
    <table class="mkt-table"><tbody>${rows.map(([k, v, note]) => `
      <tr><th>${esc(k)}</th><td><strong>${esc(v)}</strong></td><td class="dim">${esc(note || '')}</td></tr>`).join('')}</tbody></table>`;

  const per = m.periods.map(p => `
      <tr${p.ot ? ' class="dim"' : ''}><th>${esc(p.label)}</th><td>${p.a}</td><td>${p.h}</td><td>${p.total}</td>
        <td><strong>${esc(p.winner)}</strong>${p.winner !== 'Tie' ? ` by ${p.margin}` : ''}</td></tr>`).join('');

  const raceOpts = Object.entries(m.RACE_PERIODS).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('');
  const quick = [10, 15, 20, 25, 30].map(x => { const r = m.race(x, 'GAME'); return `<td><strong>${esc(r.winner)}</strong>${r.when ? `<div class="dim">${esc(r.when)}</div>` : ''}</td>`; }).join('');

  const eachHead = ['Score in every quarter', 'Win every quarter', 'Lead after every quarter', 'Score in both halves', 'Win both halves', 'Lead at end of both halves'];
  const each = m.rows.each.map(r => `<tr><th>${esc(r.team)}</th>${r.cells.map(c => `<td>${c}</td>`).join('')}</tr>`).join('');

  const yards = m.yardRows.map(r => `<tr><th>${esc(r.label)}</th>${r.cells.map(c => `<td>${c}</td>`).join('')}</tr>`).join('');

  el.innerHTML = `
    <h2>Market results</h2>
    <p class="dim">Settled from ESPN's play-by-play using the sportsbook's football house rules. Always confirm against the official
      result before grading anything.</p>
    ${m.rows.notes.map(n => `<p class="status error">${esc(n)}</p>`).join('')}

    <h3>Score by period <span class="dim">(moneyline, spread, totals and team totals for any period)</span></h3>
    <table class="mkt-table num"><thead><tr><th></th><th>${esc(m.away.abbr)}</th><th>${esc(m.home.abbr)}</th><th>Total</th><th>Result</th></tr></thead>
      <tbody>${per}</tbody></table>
    <p class="dim small">Quarter, 1st half and regulation markets exclude overtime; 2nd half and full-game markets include it.</p>

    ${list('Game result', m.rows.game)}
    ${list('Scoring', m.rows.scoring)}

    <h3>Race to X points</h3>
    <table class="mkt-table num"><thead><tr><th>Game</th>${[10, 15, 20, 25, 30].map(x => `<th>${x}</th>`).join('')}</tr></thead>
      <tbody><tr><th>First to reach</th>${quick}</tr></tbody></table>
    <form id="race-form" class="race-form">
      Race to <input id="race-x" type="number" min="1" value="7"> points in
      <select id="race-period">${raceOpts}</select>
      <button type="submit" class="secondary">Check</button>
      <span id="race-result"></span>
    </form>

    ${list('Firsts', m.rows.firsts)}

    <h3>Team to … in each quarter / half <span class="dim">(regulation only)</span></h3>
    <div class="table-wrap-x"><table class="mkt-table num"><thead><tr><th></th>${eachHead.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>${each}</tbody></table></div>

    <h3>Team rushing / passing yards by period</h3>
    <div class="table-wrap-x"><table class="mkt-table num"><thead><tr><th></th>${m.yardCols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${yards}</tbody></table></div>
    <p class="dim small">Passing yards are completions (sack yards don't reduce them).
      ${CFG.league === 'ncaaf' ? 'Rushing includes sacks (college scoring). ' : ''}*2nd half includes OT.
      Added up from the play-by-play, so totals can differ by a few yards from the official box score.</p>`;

  $('race-form').addEventListener('submit', e => {
    e.preventDefault();
    const x = parseInt($('race-x').value, 10);
    if (!x) return;
    const r = m.race(x, $('race-period').value);
    $('race-result').innerHTML = r.winner === 'Neither' ? '<strong>Neither team</strong>'
      : `<strong>${esc(r.winner)}</strong> <span class="dim">(${esc(r.when)})</span>`;
  });
}
const tdInt = (td, int) => `${td ? `, ${td} TD` : ''}${int ? `, ${int} INT` : ''}`;
const passCell = s => (s.att ? `${s.cmp}/${s.att}, ${s.yds} yds${tdInt(s.td, s.int)}` : DASH);
const rushCell = s => (s.att || s.yds
  ? `${s.att} car, ${s.yds} yds${tdInt(s.td)}${s.sacks ? ` <span class="dim">(${s.sacks} sack${s.sacks > 1 ? 's' : ''})</span>` : ''}` : DASH);
const recCell = s => (s.rec || s.yds ? `${s.rec} rec, ${s.yds} yds${tdInt(s.td)}` : DASH);

function renderDrives() {
  const g = state.game;
  const team = $('drive-team').value;
  const result = $('result-filter').value;
  const showPlays = $('show-plays').checked;
  const drives = g.drives.filter(d => (!team || d.team === team) && (!result || d.result.label === result));

  // Per-team result summary
  const tally = {};
  for (const d of g.drives) {
    tally[d.team] ??= {};
    tally[d.team][d.result.label] = (tally[d.team][d.result.label] || 0) + 1;
  }
  $('summary').innerHTML = Object.entries(tally).map(([t, r]) =>
    `<div class="tally"><strong>${esc(t)}</strong> ${Object.entries(r).map(([l, n]) => `${esc(l)} ${n}`).join(' · ')}</div>`).join('');

  $('drives').innerHTML = drives.map(d => {
    const rows = d.players.map(p => `
      <tr>
        <td title="${esc(p.name)}">${esc(p.full)}</td>
        <td>${passCell(p.pass)}</td>
        <td>${rushCell(p.rush)}</td>
        <td>${recCell(p.rec)}</td>
      </tr>`).join('');
    const playsHtml = showPlays ? `
      <ol class="plays">${d.plays.map(p => `<li><span class="dim">${esc(periodText(p.period))} ${esc(p.clock)}${p.dd ? ' · ' + esc(p.dd) : ''}</span> ${esc(p.text)}</li>`).join('')}</ol>` : '';
    const score = d.score ? `${esc(g.away.abbr)} ${esc(d.score.away)} – ${esc(g.home.abbr)} ${esc(d.score.home)}` : '';
    const dm = state.markets?.driveMarkets?.[d.n - 1];
    const teamRush = d.players.reduce((n, p) => n + p.rush.yds, 0), teamPass = d.players.reduce((n, p) => n + p.pass.yds, 0);
    const mkt = dm ? `
        <div class="drive-mkt">
          <span>Result of drive: <strong>${esc(dm.category)}</strong></span>
          <span>New 1st down: <strong>${esc(dm.firstDown)}</strong></span>
          <span>Furthest: <strong>${esc(yardLine(dm.furthest))}</strong></span>
          <span>Team rushing <strong>${teamRush}</strong> · passing <strong>${teamPass}</strong> yds</span>
        </div>` : '';
    return `
      <article class="drive">
        <div class="drive-head">
          <span class="drive-n">#${d.n}</span>
          <span class="team">${logo(d.teamLogo)}${esc(d.team)}</span>
          <span class="result ${d.result.cls}">${esc(d.result.label)}</span>
          <span class="dim">${esc(periodText(d.period))} ${esc(d.clock)} · start ${esc(d.startAt || '')} · ${esc(d.summary || '')}</span>
          <span class="score">${score}</span>
        </div>${mkt}
        ${rows ? `<table class="drive-table">
          <thead><tr><th>Player</th><th>Passing</th><th>Rushing</th><th>Receiving</th></tr></thead>
          <tbody>${rows}</tbody></table>` : '<div class="dim none">No passing, rushing or receiving plays.</div>'}
        ${playsHtml}
      </article>`;
  }).join('') || '<p class="status">No drives match these filters.</p>';
}

// ---------- links ----------
// nfl.com: /games/chiefs-at-rams-2026-reg-13   ESPN: /gameId/401873096 or ?gameId=…
async function resolveLink(text) {
  const espn = /(?:gameId[/=]|^)(\d{9,})/.exec(text.trim());
  if (espn) return espn[1];
  const m = CFG.nflLinks && /games\/([a-z0-9-]+?)-at-([a-z0-9-]+?)-(\d{4})-(pre|reg|post)-(\d+)/i.exec(text);
  if (!m) return null;
  const [, awaySlug, homeSlug, season, kind, week] = m;
  const seasontype = { pre: 1, reg: 2, post: 3 }[kind.toLowerCase()];
  const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  for (const w of [Number(week), Number(week) + 1, Number(week) - 1]) {
    if (w < 0) continue;
    const data = await getJson(scoreboardUrl(`seasontype=${seasontype}&week=${w}&dates=${season}`));
    const ev = (data.events || []).find(e => {
      const cs = e.competitions[0].competitors;
      const a = cs.find(c => c.homeAway === 'away').team, h = cs.find(c => c.homeAway === 'home').team;
      return slug(a.name) === slug(awaySlug) && slug(h.name) === slug(homeSlug);
    });
    if (ev) return ev.id;
  }
  return null;
}

// ---------- routing & events ----------
function route() {
  const params = new URLSearchParams(location.hash.slice(1));
  const game = params.get('game');
  if (game) { openGame(game, false); return; }
  $('game-view').hidden = true;
  $('games-view').hidden = false;
  const wk = /^(\d{4})-(\d)-(\d+)$/.exec(params.get('week') || '');
  if (wk) loadWeek(Number(wk[2]), Number(wk[3]), Number(wk[1]));
  else if (!$('games-list').innerHTML) loadWeek();
}

$('games-list').addEventListener('click', e => {
  const card = e.target.closest('.game-card');
  if (card) openGame(card.dataset.id);
});
$('game-filter')?.addEventListener('input', renderGames);
$('week-select').addEventListener('change', e => goWeek(Number(e.target.value)));
$('this-week').addEventListener('click', () => {
  history.replaceState(null, '', location.pathname);
  loadWeek();
});
$('prev-week').addEventListener('click', () => goWeek(weekIndex() - 1));
$('next-week').addEventListener('click', () => goWeek(weekIndex() + 1));
$('link-form').addEventListener('submit', async e => {
  e.preventDefault();
  const text = $('link-input').value;
  setStatus($('games-status'), 'Finding game…');
  try {
    const id = await resolveLink(text);
    if (id) { setStatus($('games-status'), ''); openGame(id); }
    else setStatus($('games-status'), `Couldn't find that game. Paste a link like ${CFG.linkExample}`, true);
  } catch (err) {
    setStatus($('games-status'), `Couldn't look up that game (${err.message}).`, true);
  }
});
$('back-btn').addEventListener('click', () => {
  history.pushState(null, '', location.pathname + (state.current ? weekHash(state.season, state.current.seasontype, state.current.week) : ''));
  route();
});
for (const id of ['drive-team', 'result-filter', 'show-plays']) $(id).addEventListener('change', () => state.game && renderDrives());
$('refresh-btn').addEventListener('click', () => state.game && loadGame(state.game.id, false));
window.addEventListener('popstate', route);

route();
