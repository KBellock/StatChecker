// Drive Results for the NFL and NCAA football pages — uses ESPN's public API (allows browser access from any site).
// Each page sets window.FOOTBALL before loading this script; the defaults are the NFL page's.
const CFG = Object.assign({
  api: 'https://site.api.espn.com/apis/site/v2/sports/football/nfl',
  parser: window.NFLParse,
  scoreboardParams: '',          // e.g. '&groups=80&limit=300' for all FBS games
  espnPath: 'nfl',               // espn.com/<path>/game/_/gameId/…
  nflLinks: true,                // accept nfl.com game links
  league: 'nfl',                 // 'nfl' or 'ncaaf': which house rules apply to the market results
  gameBooks: 'data/nfl-gamebooks.json', // NFL official game book links (collected by scripts/fetch-nfl-gamebooks.mjs)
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

// ---------- official game books (NFL) ----------
let gameBooksRequest = null;
function loadGameBooks() {
  if (!CFG.gameBooks) return Promise.resolve({});
  gameBooksRequest ??= fetch(CFG.gameBooks, { cache: 'no-cache' }).then(r => (r.ok ? r.json() : {}), () => ({}));
  return gameBooksRequest;
}

// nfl.com's address for a game, e.g. "chiefs-at-rams-2026-reg-13", built from ESPN's game data.
function nflSlug(data) {
  const comp = data.header.competitions[0];
  const nick = ha => (comp.competitors.find(c => c.homeAway === ha)?.team?.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const kind = { 1: 'pre', 2: 'reg', 3: 'post' }[data.header.season?.type];
  const week = data.header.week;
  return kind && week ? `${nick('away')}-at-${nick('home')}-${data.header.season.year}-${kind}-${week}` : null;
}

async function findGameBook(data) {
  if (!CFG.gameBooks) return null;
  const slug = nflSlug(data);
  if (!slug) return null;
  const books = await loadGameBooks();
  return { slug, pdf: books[slug] || null, page: `https://www.nfl.com/games/${slug}` };
}

// Direct PDF link when we have it; otherwise the nfl.com game page, where the book is posted after the game.
function gameBookLink(gb, short) {
  if (!gb) return '';
  if (gb.pdf) return `<a href="${esc(gb.pdf)}" target="_blank" rel="noopener">${short ? 'official game book' : 'Official game book (PDF)'}</a>`;
  return `<a href="${esc(gb.page)}" target="_blank" rel="noopener">${short ? 'game book on the nfl.com game page' : 'nfl.com game page'}</a>`
    + (short ? '' : ' <span class="dim">(the official game book is posted there after the game)</span>');
}

async function loadGame(id, resetFilters) {
  const status = $('game-status');
  setStatus(status, 'Loading drives…');
  try {
    const data = await getJson(`${API}/summary?event=${encodeURIComponent(id)}`);
    state.game = parseGame(id, data);
    if (state.raw?.header?.id !== data.header?.id) { state.gbRows = null; state.gbOffense = null; state.gbPages = null; state.gbStatus = ''; }
    state.raw = data;
    state.gameBook = await findGameBook(data).catch(() => null);
    try {
      state.markets = window.Markets ? window.Markets.compute(data, { league: CFG.league, parser: P }) : null;
    } catch (err) {
      console.error(err);
      state.markets = null;
    }
    try {
      state.props = window.Props ? window.Props.compute(data, { league: CFG.league, parser: P }) : null;
    } catch (err) {
      console.error(err);
      state.props = null;
    }
    renderHeader();
    if (resetFilters) renderFilters();
    renderDrives();
    renderMarkets();
    renderProps(true);
    renderDataCheck();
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

  const isPeriodMarker = p => /^(End Period|End of (Half|Game|Regulation)|End of \d\w* (Quarter|Period|Overtime)|Timeout|Official Timeout|Two-minute warning)$/i.test(p.type?.text || '')
    || /^END (OF )?(QUARTER|HALF|GAME|REGULATION|\d\w* QUARTER|OVERTIME)\b/i.test((p.text || '').trim());
  const teamCount = {};   // drives numbered per team ("TB drive #3"), as they're looked up
  const drives = list.map((d, i) => {
    const last = d.plays?.[d.plays.length - 1];
    const players = P.driveStats(d)
      .sort((a, b) => (b.pass.att > 0) - (a.pass.att > 0))
      .map(p => ({ ...p, full: fullName(d.team?.abbreviation, p.name) }));
    return {
      n: i + 1,
      teamN: (teamCount[d.team?.abbreviation] = (teamCount[d.team?.abbreviation] || 0) + 1),
      team: d.team?.abbreviation,
      teamLogo: d.team?.logos?.[0]?.href,
      period: d.start?.period?.number,
      clock: d.start?.clock?.displayValue,
      startAt: d.start?.text,
      summary: d.description,
      result: driveResult(d),
      score: last ? { away: last.awayScore, home: last.homeScore } : null,
      players,
      // Every play of the drive, without the stoppages ESPN puts in the list (end of quarter/half/game, timeouts,
      // official timeouts, the two-minute warning): those aren't plays.
      plays: (d.plays || []).filter(p => !isPeriodMarker(p)).map(p => ({
        period: p.period?.number, clock: p.clock?.displayValue, dd: p.start?.shortDownDistanceText,
        text: p.text, type: p.type?.text,
      })),
    };
  });

  return {
    id, away, home, drives, fullName,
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
      · <a href="https://www.espn.com/${CFG.espnPath}/game/_/gameId/${esc(g.id)}" target="_blank" rel="noopener">ESPN game page</a>
      ${state.gameBook ? ` · ${gameBookLink(state.gameBook)}` : ''}</div>`;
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

// ---------- data check ----------
// Compares play-by-play totals with the official box score and says which players differ, so drive and quarter
// numbers that can't be exact are flagged where they're used.
function renderDataCheck() {
  const box = $('data-check');
  if (!box || !state.props?.reconcile) return;
  const diffs = state.game?.status && /final/i.test(state.game.status) ? state.props.reconcile() : [];
  const html = !diffs.length ? (state.game?.status && /final/i.test(state.game.status)
      ? '<p class="data-ok">✓ Play-by-play matches the official box score for every player (passing, rushing, receiving).</p>' : '')
    : `<div class="data-warn"><strong>Play-by-play doesn't add up to the official box score for ${new Set(diffs.map(d => d.name)).size} player${new Set(diffs.map(d => d.name)).size > 1 ? 's' : ''}.</strong>
        Drive and quarter numbers for them may be off by the difference; full-game props use the official numbers.
        <ul>${diffs.map(d => `<li>${esc(d.name)} <span class="dim">${esc(d.team)}</span>: ${esc(d.label)} ${d.pbp} from plays vs <strong>${d.box}</strong> official
          (${d.box - d.pbp > 0 ? '+' : ''}${d.box - d.pbp})</li>`).join('')}</ul>
        <span class="dim">Usually an official stat correction not reflected in the play text, or a play missing from ESPN's play-by-play.
        ${state.gameBook?.pdf ? `The ${gameBookLink(state.gameBook, true)} has the official play-by-play.` : ''}</span></div>`;
  const full = html + injuriesHtml() + gameBookOffenseHtml(diffs);
  box.innerHTML = full;
  const pbox = $('props-data-check');
  if (pbox) pbox.innerHTML = full;
}

// In-game injuries (Fair Play injury protection): who got hurt, when, and whether they were ruled out. ESPN's play-by-play
// has "was injured during the play" and "has returned"; the game book adds "return is Questionable" and "is Out of the game".
function injuriesHtml() {
  if (!window.Injuries || !state.raw) return '';
  const recap = window.RecapInjuries ? window.RecapInjuries.box(window.RecapInjuries.extract(state.raw.article?.story), 'ESPN game recap') : '';
  return injuriesTable() + recap;
}
function injuriesTable() {
  const plays = (state.raw.drives?.previous || []).flatMap(d => d.plays || [])
    .map(p => ({ period: p.period?.number, clock: p.clock?.displayValue, text: p.text || '', source: 'ESPN' }));
  const book = state.gbPages ? window.Injuries.fromGameBook(state.gbPages) : [];
  const rows = window.Injuries.build([...plays, ...book]);
  const q = n => (n > 4 ? 'OT' : `Q${n}`);
  const half = n => (n <= 2 ? '1st half' : '2nd half');
  const when = e => `${q(e.period)} ${esc(e.clock || '')}${e.source === 'game book' ? '†' : ''}`;
  const canBook = CFG.league === 'nfl' && state.gameBook?.pdf;
  if (!rows.length) {
    return `<p class="dim small">No in-game injuries in ESPN's play-by-play${state.gbPages ? ' or the official game book' : ''}.${canBook && !state.gbPages ? ' The game book also lists "questionable to return" and "out of the game" updates: use the game book check below.' : ''}</p>`;
  }
  const label = { injured: 'Injured on the play', returned: 'Returned to the game', return: 'Return', out: 'Ruled out of the game' };
  return `<div class="data-warn"><strong>In-game injuries</strong> <span class="dim">(Fair Play: a player ruled out with an injury in the 1st half is refunded in cash, in the 2nd half in FanCash)</span>
    <div class="table-wrap-x"><table class="mkt-table props"><thead><tr><th>Player</th><th>Status</th><th>First injury</th><th>Ruled out</th><th>Updates</th></tr></thead><tbody>
    ${rows.map(r => {
      const first = r.injuries[0] || r.events[0];
      return `<tr><th>${esc(state.game.fullName(r.team, r.name))} <span class="dim">${esc(r.team)}</span></th>
        <td><strong>${esc(r.state)}</strong></td>
        <td>${r.injuries[0] ? `${when(first)} · ${half(first.period)}` : `<span class="dim">No injury play listed; first update</span> ${when(first)} · ${half(first.period)}`}</td>
        <td>${r.out ? `${when(r.out)} · ${half(r.out.period)}` : DASH}</td>
        <td class="dim">${r.events.map(e => `${esc(label[e.kind])}${e.status ? ` ${esc(e.status.toLowerCase())}` : ''} ${when(e)}`).join('<br>')}</td></tr>`;
    }).join('')}</tbody></table></div>
    <span class="dim">Times are the game clock of the play; † = a game book update, timed by the play it follows. ${canBook && !state.gbPages ? 'ESPN leaves out "questionable to return" and "out of the game" updates: run the game book check below to add them.' : state.gbPages ? 'Includes the official game book\'s injury updates.' : ''}
    A player who isn't ruled out but doesn't come back may still qualify; check the team's in-game announcements.</span></div>`;
}

// The game book part of the data check: a button, then the comparison once it has run.
function gameBookOffenseHtml(pbpDiffs) {
  if (CFG.league !== 'nfl' || !state.gameBook?.pdf || !/final/i.test(state.game?.status || '')) return '';
  const btn = `<div class="race-form"><button type="button" class="secondary gb-run">${state.gbOffense ? 'Check the official game book again' : 'Check against the official game book'}</button>
    <span class="gb-status dim">${esc(state.gbStatus || '')}</span></div>
    ${state.gbOffense ? '' : `<p class="hint">Reads the NFL's official game book (takes a few seconds) and compares every player's passing, rushing and receiving
      with ESPN, finds plays ESPN's play-by-play is missing, adds the game book's injury updates and checks defensive tackles. Use it before grading
      close lines; the game book is posted shortly after the game ends.</p>`}`;
  const g = state.gbOffense;
  if (!g) return btn;
  const abbr = full => (full === state.game.away.name ? state.game.away.abbr : full === state.game.home.name ? state.game.home.abbr : full);
  const bookDiffs = g.rows.filter(r => r.diffs.length);
  let out = !bookDiffs.length
    ? `<p class="data-ok">✓ The official game book matches ESPN's box score for all ${g.rows.length} players (passing, rushing, receiving).</p>`
    : `<div class="data-warn"><strong>The official game book differs from ESPN's box score for ${bookDiffs.length} player${bookDiffs.length > 1 ? 's' : ''}.</strong>
        The game book is the NFL's official record.
        <ul>${bookDiffs.map(r => `<li>${esc(r.name)} <span class="dim">${esc(abbr(r.team))}</span>: ${r.diffs.map(d =>
          `${esc(d.label)} ESPN ${d.espn}, game book <strong>${d.book}</strong>`).join('; ')}</li>`).join('')}</ul></div>`;
  // For every player whose numbers don't line up somewhere, look for plays the game book has and ESPN doesn't.
  const flagged = new Set([...pbpDiffs.map(d => d.name), ...bookDiffs.map(r => r.name)]);
  const notes = [];
  for (const r of g.rows) {
    if (!flagged.has(r.name) || !r.bookName) continue;
    for (const pl of window.GameBookCheck.missingPlays(g.plays, g.espnPlays, r.bookName)) {
      notes.push(`<li><strong>${esc(r.name)}</strong> · Q${pl.period > 4 ? 'OT' : pl.period} ${esc(pl.clock)}: ${esc(pl.text)}
        <div class="dim">${pl.espnText ? `ESPN has this play as ${pl.espnYards} yards: "${esc(pl.espnText.slice(0, 160))}"` : 'Not in ESPN\'s play-by-play.'}</div></li>`);
    }
  }
  if (flagged.size) {
    out += notes.length
      ? `<div class="data-warn"><strong>Game book plays that explain the difference</strong>
          <ul>${notes.join('')}</ul>
          <span class="dim">Drive and quarter numbers on this page come from ESPN's play-by-play, so adjust them for these plays.</span></div>`
      : `<p class="dim small">The game book's play-by-play has no plays for ${[...flagged].map(esc).join(', ')} that ESPN is missing,
          so the difference is most likely an official stat correction.</p>`;
  }
  return btn + out;
}

// ESPN's passing, rushing and receiving rows for the game book comparison (team = full name, as in the game book).
function espnOffenseRows(data) {
  const n = v => { const m = String(v ?? '').match(/^\s*([-+]?\d+)/); return m ? Number(m[1]) : 0; };
  const rows = [];
  for (const t of data.boxscore?.players || []) {
    const team = data.header.competitions[0].competitors.find(c => c.team.id === t.team.id)?.team?.displayName || t.team.displayName;
    const all = new Map();
    for (const s of t.statistics || []) {
      if (!['passing', 'rushing', 'receiving'].includes(s.name)) continue;
      for (const a of s.athletes || []) {
        const v = Object.fromEntries(s.labels.map((l, i) => [l, a.stats[i]]));
        const r = all.get(a.athlete.id) || { name: a.athlete.displayName, athlete: a.athlete, team, rush: null, pass: null, rec: null };
        if (s.name === 'rushing') r.rush = { att: n(v.CAR), yds: n(v.YDS) };
        if (s.name === 'receiving') r.rec = { rec: n(v.REC), yds: n(v.YDS), tgt: n(v.TGTS) };
        if (s.name === 'passing') { const [c, at] = String(v['C/ATT'] || '0/0').split('/').map(Number); r.pass = { att: at || 0, cmp: c || 0, yds: n(v.YDS) }; }
        all.set(a.athlete.id, r);
      }
    }
    rows.push(...all.values());
  }
  return rows;
}

// ---------- player props ----------
function renderProps(first) {
  const el = $('props');
  if (!el) return;
  const pr = state.props;
  if (!pr) { el.innerHTML = ''; return; }
  if (first) {
    el.innerHTML = `
      <h2>Player props</h2>
      <p class="dim">Full-game numbers are ESPN's box score (props settle on the box score). Quarter and half numbers, longest
        plays, first-play yards${CFG.league === 'nfl' ? ', peak yardage' : ''} and touchdown scorers come from the play-by-play.</p>
      <div class="toolbar">
        <label class="inline">Team <select id="props-team"><option value="">Both teams</option>
          ${pr.teams.map(t => `<option>${esc(t.abbr)}</option>`).join('')}</select></label>
        <label class="inline">Period <select id="props-period">${pr.periods.map(p => `<option value="${p.key}">${esc(p.label)}</option>`).join('')}</select></label>
      </div>
      <p class="hint"><strong>Team</strong> shows one team's players. <strong>Period</strong> picks the stretch the prop is for (full game, a half or a
        quarter). Tables are passing, rushing and receiving, then touchdown scorers, kicking, punting and defense. "Long" is the longest single play;
        "1st … yds" is the yards on the player's first play of that kind.</p>
      <div id="props-body"></div>`;
    $('props-team').addEventListener('change', () => renderProps(false));
    $('props-period').addEventListener('change', () => renderProps(false));
  }
  const team = $('props-team').value, period = $('props-period').value;
  const game = period === 'GAME';
  const keep = r => !team || r.team === team;
  const st = pr.stats(period);
  const v = x => (x == null ? DASH : esc(x));
  // Peak running total, shown only where it was higher than the final number (NFL Over rule).
  const pk = r => {
    if (!(CFG.league === 'nfl' && game && r.peak != null && r.peak > r.yds)) return DASH;
    // If the play-by-play total doesn't match the official total, the peak can't be trusted.
    return r.peakSure ? `<strong>${r.peak}</strong>`
      : `<span class="peak-unsure" title="Play-by-play doesn't add up to the official total for this player, so this peak may be wrong. Check the official game book.">${r.peak}?</span>`;
  };
  const table = (title, head, rows, note = '') => rows.length ? `
    <h3>${esc(title)}</h3>
    <div class="table-wrap-x"><table class="mkt-table num props"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead>
      <tbody>${rows.join('')}</tbody></table></div>${note ? `<p class="dim small">${note}</p>` : ''}` : '';
  const who = r => `<th>${esc(r.name)} <span class="dim">${esc(r.team)}</span></th>`;
  const peakHead = CFG.league === 'nfl' && game ? ['Peak yds*'] : [];
  const peakCell = r => (CFG.league === 'nfl' && game ? `<td>${pk(r)}</td>` : '');
  const peakNote = CFG.league === 'nfl' && game
    ? '*Peak: the highest running total during the game, shown when it was higher than the final number. Per the NFL rule, an Over reached at any point wins even if later plays reduce the total (Unders use the final box score). A ? means the play-by-play doesn\'t add up to the official total for that player, so check the game book.' : '';

  const pass = st.pass.filter(keep).map(r => `<tr>${who(r)}<td>${r.cmp}/${r.att}</td><td><strong>${r.yds}</strong></td><td>${r.td}</td><td>${r.int}</td><td>${v(r.long)}</td><td>${v(r.first)}</td>${peakCell(r)}</tr>`);
  const rush = st.rush.filter(keep).map(r => `<tr>${who(r)}<td>${r.att}</td><td><strong>${r.yds}</strong></td><td>${r.td}</td><td>${v(r.long)}</td><td>${v(r.first)}</td>${peakCell(r)}</tr>`);
  const rec = st.rec.filter(keep).map(r => `<tr>${who(r)}<td>${r.rec}</td><td><strong>${r.yds}</strong></td><td>${r.td}</td><td>${v(r.long)}</td><td>${v(r.first)}</td>${game && CFG.league === 'nfl' ? `<td>${v(r.tgts)}</td>` : ''}${peakCell(r)}</tr>`);
  const scrim = st.scrim.filter(keep).filter(r => r.rush && r.rec).map(r => `<tr>${who(r)}<td>${r.rush}</td><td>${r.rec}</td><td><strong>${r.total}</strong></td></tr>`);

  const per = pr.periods.find(p => p.key === period);
  const inPeriod = t => {
    const n = t.period;
    return period === 'GAME' || (period === 'H1' && n <= 2) || (period === 'H2' && n >= 3) || (period === 'OT' && n >= 5) || period === `Q${n}`;
  };
  const tds = pr.tds.filter(inPeriod).filter(keep);
  const qText = n => (n <= 4 ? `Q${n}` : (n === 5 ? 'OT' : `${n - 4}OT`));
  const tdRows = tds.map(t => `<tr><td>${t.n}</td><th>${esc(t.name)} <span class="dim">${esc(t.team)}</span></th><td>${esc(t.how)}</td><td>${v(t.yds)}</td><td>${qText(t.period)} ${esc(t.clock || '')}</td></tr>`);
  const counts = {};
  for (const t of tds) (counts[`${t.team}|${t.name}`] ??= { name: t.name, team: t.team, n: 0 }).n++;
  const anytime = Object.values(counts).sort((a, b) => b.n - a.n);
  const allTds = pr.tds.filter(inPeriod);
  const tdSummary = allTds.length ? `
    <table class="mkt-table"><tbody>
      <tr><th>First touchdown scorer</th><td><strong>${esc(allTds[0].name)}</strong> <span class="dim">${esc(allTds[0].team)}, ${esc(allTds[0].how)}</span></td></tr>
      <tr><th>Last touchdown scorer</th><td><strong>${esc(allTds[allTds.length - 1].name)}</strong> <span class="dim">${esc(allTds[allTds.length - 1].team)}, ${esc(allTds[allTds.length - 1].how)}</span></td></tr>
      <tr><th>Anytime scorers</th><td>${anytime.map(a => `<strong>${esc(a.name)}</strong>${a.n > 1 ? ` ×${a.n}` : ''}`).join(', ') || '—'}</td></tr>
    </tbody></table>` : '<p class="dim">No touchdowns in this period ("No Touchdown Scorer" wins where offered).</p>';

  const leaders = pr.leaders(period);
  const kick = game ? pr.kicking.filter(keep).map(k => `<tr>${who(k)}<td>${esc(k.fg)}</td><td>${k.fgYds}${k.fgList.length ? ` <span class="dim">(${k.fgList.join(' + ')})</span>` : ''}</td><td>${v(k.long)}</td><td>${esc(k.xp)}</td><td><strong>${k.pts}</strong></td></tr>`) : [];
  const punt = game ? pr.punting.filter(keep).map(k => `<tr>${who(k)}<td>${k.no}</td><td><strong>${k.yds}</strong></td><td>${v(k.avg)}</td><td>${k.long}</td><td>${v(k.in20)}</td></tr>`) : [];
  const def = game ? pr.defense.filter(keep).map(k => `<tr>${who(k)}<td><strong>${k.tot}</strong></td><td>${k.solo}</td><td>${k.ast}</td><td>${k.sacks}</td><td>${k.tfl}</td><td>${k.int}</td><td>${k.pd}</td></tr>`) : [];

  $('props-body').innerHTML = `<div id="props-data-check"></div>
    ${game ? '' : `<p class="dim">${esc(per.label)} numbers are added up from the play-by-play.</p>`}
    ${table('Passing', ['Player', 'Cmp/Att', 'Yds', 'TD', 'INT', 'Long cmp', '1st cmp yds', ...peakHead], pass)}
    ${table('Rushing', ['Player', 'Att', 'Yds', 'TD', 'Long', '1st rush yds', ...peakHead], rush,
      CFG.league === 'ncaaf' ? 'College scoring: sacks count as rushing attempts with negative yards, and count toward rushing props.' : '')}
    ${table('Receiving', ['Player', 'Rec', 'Yds', 'TD', 'Long', '1st rec yds', ...(game && CFG.league === 'nfl' ? ['Targets'] : []), ...peakHead], rec, peakNote)}
    ${table('Rushing + receiving yards', ['Player', 'Rush', 'Rec', 'Total'], scrim, 'Players with both rushing and receiving yards; negative yards are included.')}
    <h3>Touchdown scorers</h3>
    ${tdSummary}
    ${tdRows.length ? `<table class="mkt-table num props"><thead><tr><th>#</th><th>Scorer</th><th>How</th><th>Yds</th><th>When</th></tr></thead><tbody>${tdRows.join('')}</tbody></table>` : ''}
    <p class="dim small">The scorer is the player in possession when the ball breaks the plane (the receiver on a passing TD).</p>
    <h3>Most … ${game ? '' : `<span class="dim">(${esc(per.label)})</span>`}</h3>
    <table class="mkt-table"><tbody>${leaders.map(([k, val]) => `<tr><th>${esc(k)}</th><td>${esc(val)}</td></tr>`).join('')}</tbody></table>
    <p class="dim small">Both teams; ties are dead heats.</p>
    ${table('Kicking', ['Player', 'FG', 'Combined FG yds', 'Long', 'XP', 'Kicking pts'], kick, 'Combined FG yardage adds up made field goals.')}
    ${table('Punting', ['Player', 'Punts', 'Total yds', 'Avg', 'Long', 'Inside 20'], punt, 'Total punt yards are gross kicking distance (before returns).')}
    ${def.length ? `
    <h3>Defense</h3>
    <p class="dim small">From ESPN's box score. Props count defensive tackles only and ESPN's numbers may include special-teams
      tackles, so check the ${state.gameBook ? gameBookLink(state.gameBook, true) : 'official game book'} for close lines.</p>
    ${state.gameBook?.pdf ? `<div class="race-form"><button type="button" class="secondary gb-run">Check against the official game book</button>
      <span class="gb-status dim"></span></div><div id="gb-result"></div>` : ''}
    <div class="table-wrap-x"><table class="mkt-table num props"><thead><tr>${['Player', 'Tackles + ast', 'Solo', 'Ast', 'Sacks', 'TFL', 'INT', 'PD'].map(h => `<th>${h}</th>`).join('')}</tr></thead>
      <tbody>${def.join('')}</tbody></table></div>` : ''}
    ${game ? '' : '<p class="dim small">Kicking, punting and defense are shown for the full game only.</p>'}`;
  if ($('props-data-check') && $('data-check')) $('props-data-check').innerHTML = $('data-check').innerHTML;
  setGbStatus(state.gbStatus || '');
  renderGameBookCheck();
}

// ---------- official game book check (NFL) ----------
// ESPN's defensive rows for the comparison, with each team's full name as in the game book.
function espnDefenseRows(data) {
  const rows = [];
  for (const t of data.boxscore?.players || []) {
    const team = data.header.competitions[0].competitors.find(c => c.team.id === t.team.id)?.team?.displayName || t.team.displayName;
    const cat = n => t.statistics.find(s => s.name === n);
    const def = cat('defensive'), ints = cat('interceptions');
    const all = new Map();
    const blank = a => ({ name: a.athlete.displayName, athlete: a.athlete, team, tot: 0, solo: 0, sacks: 0, int: 0 });
    for (const a of def?.athletes || []) {
      const s = Object.fromEntries(def.labels.map((l, i) => [l, a.stats[i]]));
      all.set(a.athlete.id, { ...blank(a), tot: Number(s.TOT) || 0, solo: Number(s.SOLO) || 0, sacks: Number(s.SACKS) || 0 });
    }
    for (const a of ints?.athletes || []) {
      const r = all.get(a.athlete.id) || blank(a);
      r.int = Number(a.stats[ints.labels.indexOf('INT')]) || 0;
      all.set(a.athlete.id, r);
    }
    rows.push(...all.values());
  }
  return rows;
}

// Shows the stored check results, following the props Team filter.
function renderGameBookCheck() {
  const out = $('gb-result');
  if (!out || !state.gbRows) return;
  const team = $('props-team').value;
  const abbr = full => (full === state.game.away.name ? state.game.away.abbr : full === state.game.home.name ? state.game.home.abbr : full);
  const rows = state.gbRows.filter(r => !team || abbr(r.team) === team);
  const diffs = rows.filter(r => r.diffs.length);
  const off = [...rows].sort((a, b) => (b.book?.comb ?? -1) - (a.book?.comb ?? -1));
  out.innerHTML = `
    <p class="status"><strong>${rows.length - diffs.length} of ${rows.length} players match.</strong>
      ${diffs.length ? `${diffs.length} differ from ESPN:` : 'No differences from ESPN.'}</p>
    ${diffs.length ? `<table class="mkt-table"><tbody>${diffs.map(r => `<tr><th>${esc(r.name)} <span class="dim">${esc(abbr(r.team))}</span></th>
      <td>${esc(r.diffs.join('; '))}${r.why ? `<div class="dim">${esc(r.why)}</div>` : ''}</td></tr>`).join('')}</tbody></table>` : ''}
    <h3>Official defensive statistics <span class="dim">(game book: settle defensive tackle props on these)</span></h3>
    <div class="table-wrap-x"><table class="mkt-table num props"><thead><tr>${['Player', 'Tackles + ast', 'Solo', 'Ast', 'Sacks', 'TFL', 'QB hits', 'INT', 'PD', 'FF', 'Special-teams tkl', 'Misc tkl']
      .map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${off.filter(r => r.book).map(r => `<tr${r.diffs.length ? ' class="hl"' : ''}>
      <th>${esc(r.name)} <span class="dim">${esc(abbr(r.team))}</span></th><td><strong>${r.book.comb}</strong></td><td>${r.book.tkl}</td><td>${r.book.ast}</td>
      <td>${r.book.sk}</td><td>${r.book.tfl}</td><td>${r.book.qh}</td><td>${r.book.int}</td><td>${r.book.pd}</td><td>${r.book.ff}</td>
      <td>${r.book.stTkl + r.book.stAst}</td><td>${r.book.miscTkl + r.book.miscAst}</td></tr>`).join('')}</tbody></table></div>
    <p class="dim small">Highlighted rows differ from ESPN. "Tackles + ast", "Solo" and "Ast" are regular defensive plays only; special-teams and
      misc (after a turnover) tackles are listed separately.</p>`;
}

function setGbStatus(text) {
  state.gbStatus = text;
  document.querySelectorAll('.gb-status').forEach(el => { el.textContent = text; });
}

// One read of the game book PDF serves both checks: defense (tackles) and passing/rushing/receiving.
async function runGameBookCheck() {
  const btns = [...document.querySelectorAll('.gb-run')];
  btns.forEach(b => { b.disabled = true; });
  setGbStatus('Reading the official game book…');
  try {
    state.gbPages ??= await window.GameBookCheck.loadPdfLines(state.gameBook.pdf);
    const pages = state.gbPages;
    const teams = state.raw.header.competitions[0].competitors.map(c => c.team.displayName);
    const book = window.GameBookCheck.parseDefense(pages, teams);
    if (book && Object.keys(book).length) state.gbRows = window.GameBookCheck.compare(book, espnDefenseRows(state.raw), P.nameKey, P.athleteKey);
    const off = window.GameBookCheck.parseOffense(pages, teams);
    if (off) {
      state.gbOffense = {
        rows: window.GameBookCheck.compareOffense(off, espnOffenseRows(state.raw), P.nameKey, P.athleteKey),
        plays: window.GameBookCheck.parsePlays(pages),
        espnPlays: (state.raw.drives?.previous || []).flatMap(d => d.plays || [])
          .map(p => ({ period: p.period?.number, clock: p.clock?.displayValue, text: p.text || '' })),
      };
    }
    if (!state.gbRows && !state.gbOffense) throw new Error("couldn't find the statistics tables in the game book");
    state.gbStatus = '';
    renderGameBookCheck();
    renderDataCheck();
    setGbStatus('');
  } catch (e) {
    console.error(e);
    setGbStatus(`Couldn't check the game book (${e.message}). Open it with the link above instead.`);
  } finally {
    document.querySelectorAll('.gb-run').forEach(b => { b.disabled = false; });
  }
}
document.addEventListener('click', e => { if (e.target.closest?.('.gb-run')) runGameBookCheck(); });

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

    <h3>Two-point conversions <span class="dim">(each try, in order)</span></h3>
    ${m.twoPoint?.length ? `<table class="mkt-table"><thead><tr><th>#</th><th>Team</th><th>When</th><th>Result</th><th class="dim">Play</th></tr></thead><tbody>
      ${m.twoPoint.map(t => `<tr><td>${t.noPlay ? '—' : t.n - m.twoPoint.filter(x => x.noPlay && x.n < t.n).length}</td><th>${esc(t.team)}</th><td>${esc(periodText(t.period))} ${esc(t.clock || '')}</td>
        <td>${t.noPlay ? '<span class="dim">No play (penalty): not a try, the team tried again or kicked</span>' : t.made ? '<strong>Successful</strong>' : '<strong>Unsuccessful</strong>'}</td>
        <td class="dim">${esc(t.how)}</td></tr>`).join('')}</tbody></table>`
      : `<p class="dim">${m.rows.scoring.find(r => r[0] === '2-pt conversion attempted')?.[1].startsWith('Void') ? 'No touchdown in the game: two-point markets are void.' : 'No two-point try in the game.'}</p>`}
    <p class="hint"><strong>2-point conversion markets</strong> need at least one touchdown to have action. A defense returning a blocked kick or a
      turnover on a try ("defensive two-point") isn't a two-point conversion and isn't listed.</p>

    <h3>Kickoffs <span class="dim">(touchback markets)</span></h3>
    ${m.kickoffs?.length ? `<div class="table-wrap-x"><table class="mkt-table"><thead><tr><th>#</th><th>Kicking team</th><th>When</th><th>Touchback?</th><th>Result</th><th class="dim">Play</th></tr></thead><tbody>
      ${m.kickoffs.map(k => `<tr><td>${k.n}${k.n === 1 ? ' <span class="dim">(opening)</span>' : ''}</td><th>${esc(k.team)}</th><td>${esc(periodText(k.period))} ${esc(k.clock || '')}</td>
        <td><strong>${esc(k.touchback)}</strong></td><td>${esc(k.result)}</td><td class="dim small">${esc(k.text)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="dim">No kickoffs yet.</p>'}
    <p class="hint"><strong>Opening / next / Xth kickoff to be a touchback:</strong> find the kickoff by its number (the opening kickoff is #1; kickoffs
      after a safety and in overtime count too). House rules: <strong>void</strong> if any penalty is called on the kick (declined ones included,
      as the play text shows them) and void for an onside kick. A kick returned, caught for a fair catch or kicked out of bounds is "No".</p>

    <h3>Race to X points</h3>
    <table class="mkt-table num"><thead><tr><th>Game</th>${[10, 15, 20, 25, 30].map(x => `<th>${x}</th>`).join('')}</tr></thead>
      <tbody><tr><th>First to reach</th>${quick}</tr></tbody></table>
    <form id="race-form" class="race-form">
      Race to <input id="race-x" type="number" min="1" value="7"> points in
      <select id="race-period">${raceOpts}</select>
      <button type="submit" class="secondary">Check</button>
      <span id="race-result"></span>
    </form>
    <p class="hint"><strong>Race to X points:</strong> type the points (e.g. 7), pick the period the market is for and press Check: it shows which team
      reached that score first and on which play. "Neither team" means no team got there in that period.</p>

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
  if ($('drive-latest')?.checked) drives.reverse();   // "Latest first": most recent drive at the top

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
          <span class="drive-n" title="Drive ${d.n} of the game">${logo(d.teamLogo)}${esc(d.team)} drive #${d.teamN}</span>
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
if ($('drive-latest')) {
  $('drive-latest').checked = localStorage.getItem('drive-latest') === '1';
  $('drive-latest').addEventListener('change', () => localStorage.setItem('drive-latest', $('drive-latest').checked ? '1' : '0'));
}
for (const id of ['drive-team', 'result-filter', 'show-plays', 'drive-latest']) $(id)?.addEventListener('change', () => state.game && renderDrives());
$('refresh-btn').addEventListener('click', () => state.game && loadGame(state.game.id, false));
window.addEventListener('popstate', route);

// Remember whether the drive results are open or collapsed.
const drivesSection = $('drives-section');
if (drivesSection) {
  if (localStorage.getItem('drivesOpen') === '0') drivesSection.open = false;
  drivesSection.addEventListener('toggle', () => localStorage.setItem('drivesOpen', drivesSection.open ? '1' : '0'));
}

route();

// ---------- auto-refresh (autorefresh.js) ----------
window.AutoRefresh?.register({
  isLive: () => (!$('game-view').hidden ? state.raw?.header?.competitions?.[0]?.status?.type?.state === 'in'
    : (state.events || []).some(ev => ev.status?.type?.state === 'in')),
  refresh: () => (!$('game-view').hidden && state.game ? loadGame(state.game.id, false)
    : loadWeek(state.current?.seasontype, state.current?.week, state.season)),
});

// ---------- squad bets (squad.js): NFL only, the week shown ----------
if (window.SquadCheck && CFG.league === 'nfl' && $('squad')) {
  const weekName = () => (state.calendar.find(c => c.seasontype === Number(state.current?.seasontype) && c.week === Number(state.current?.week))?.label || `week ${state.current?.week ?? ''}`) + (state.season ? ` ${state.season}` : '');
  window.SquadCheck.mount($('squad'), {
    league: 'NFL', scope: 'week', scopeLabel: weekName, officialName: 'NFL game book',
    example: 'Separate players with commas, e.g. Saquon Barkley, Derrick Henry, and Bijan Robinson (or one per line)',
    notFoundNote: "NFL box scores only list players who recorded a stat, so a missing player may not have played (wager void): check the game's official game book (inactives)",
    stats: [['rushYds', 'Rushing yards'], ['recYds', 'Receiving yards'], ['rushRecYds', 'Rushing + receiving yards'], ['passYds', 'Passing yards'], ['rec', 'Receptions'],
      ['rushAtt', 'Rushing attempts'], ['passTd', 'Passing TDs'], ['tds', 'Rushing + receiving TDs'], ['int', 'Interceptions thrown'], ['tackles', 'Tackles + assists'], ['sacks', 'Sacks']]
      .map(([key, label]) => ({ key, label })),
    load: async () => {
      const evs = (state.events || []).filter(e => e.status?.type?.state !== 'pre');
      const sums = await window.SquadCheck.fetchAll(evs.map(e => `${API}/summary?event=${e.id}`), getJson);
      const n = v => { const m = String(v ?? '').match(/^\s*([-+]?\d+(?:\.\d+)?)/); return m ? Number(m[1]) : 0; };
      const players = [], games = [], listed = [];
      const books = await Promise.all(sums.map(d => (d ? findGameBook(d).catch(() => null) : null)));
      evs.forEach((e, i) => {
        const d = sums[i];
        if (!d) return;
        const gb = books[i];
        const links = [gb?.pdf ? { label: 'Official game book (PDF)', url: gb.pdf } : gb ? { label: 'nfl.com game page (game book)', url: gb.page } : null,
          { label: 'Game page', url: `${location.pathname}#game=${e.id}` }].filter(Boolean);
        const st = e.status.type.state;
        games.push({ label: e.shortName, state: st });
        for (const t of sums[i].injuries || []) for (const x of t.injuries || []) {
          if (x.athlete?.displayName) listed.push({ name: x.athlete.displayName, team: t.team?.abbreviation || '', game: e.shortName, start: e.date, status: x.status || x.type?.description || 'injured' });
        }
        const byId = new Map();
        for (const t of d.boxscore?.players || []) {
          for (const s of t.statistics || []) for (const a of s.athletes || []) {
            const v = Object.fromEntries((s.labels || []).map((l, k) => [l, a.stats?.[k]]));
            const p = byId.get(a.athlete.id) || { name: a.athlete.displayName, team: t.team.abbreviation, game: e.shortName, gameState: st, start: e.date, played: true, links,
              stats: { rushYds: 0, recYds: 0, rushRecYds: 0, passYds: 0, rec: 0, rushAtt: 0, passTd: 0, tds: 0, int: 0, tackles: 0, sacks: 0 } };
            const x = p.stats;
            if (s.name === 'passing') { x.passYds = n(v.YDS); x.passTd = n(v.TD); x.int = n(v.INT); }
            if (s.name === 'rushing') { x.rushYds = n(v.YDS); x.rushAtt = n(v.CAR); x.tds += n(v.TD); }
            if (s.name === 'receiving') { x.recYds = n(v.YDS); x.rec = n(v.REC); x.tds += n(v.TD); }
            if (s.name === 'defensive') { x.tackles = n(v.TOT); x.sacks = n(v.SACKS); }
            x.rushRecYds = x.rushYds + x.recYds;
            byId.set(a.athlete.id, p);
          }
        }
        players.push(...byId.values());
      });
      return { players, games, listed };
    },
  });
}
