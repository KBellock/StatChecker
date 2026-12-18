// NHL page: games from the last 14 days, market results and player props settled from ESPN's public NHL feed.
// (NHL.com's own data API doesn't allow other websites to read it, so ESPN's feed is used, as on the other tabs.)
const API = 'https://site.api.espn.com/apis/site/v2/sports/hockey/nhl';
const DAYS_BACK = 14;
// nhl.com team codes that differ from ESPN's
const NHL_TO_ESPN = { SJS: 'SJ', LAK: 'LA', TBL: 'TB', NJD: 'NJ' };
const ESPN_TO_NHL = Object.fromEntries(Object.entries(NHL_TO_ESPN).map(([nhl, espn]) => [espn, nhl]));

// NHL.com game numbers (e.g. 2026020476), collected by scripts/fetch-nhl-games.mjs into data/nhl-games.json.
let nhlGamesRequest = null;
const loadNhlGames = () => (nhlGamesRequest ??= fetch('data/nhl-games.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : {}), () => ({})));

// Official NHL game reports, e.g. https://www.nhl.com/scores/htmlreports/20262027/GS020476.HTM
function nhlLinks(nhlId, date, away, home) {
  const id = String(nhlId), season = `${id.slice(0, 4)}${Number(id.slice(0, 4)) + 1}`, num = id.slice(4);
  const report = t => `https://www.nhl.com/scores/htmlreports/${season}/${t}${num}.HTM`;
  const [y, m, d] = date.split('-');
  return {
    summary: report('GS'), event: report('ES'), pbp: report('PL'), roster: report('RO'),
    gamecenter: `https://www.nhl.com/gamecenter/${away.toLowerCase()}-vs-${home.toLowerCase()}/${y}/${m}/${d}/${id}`,
  };
}


const $ = id => document.getElementById(id);
const state = { games: [], game: null, mk: null, gamesLoaded: null };
const DASH = '<span class="dim">—</span>';

// Team logo with a dark-mode version; if the dark one fails, retry the regular one; if that fails, hide it.
const LOGO_FALLBACK = "if(this.previousElementSibling){this.previousElementSibling.remove();this.src=this.src}else{this.parentNode.remove()}";
function logoImg(url, dark, cls = 'logo') {
  if (!url) return '';
  return `<picture class="${cls}-pic">${dark ? `<source media="(prefers-color-scheme: dark)" srcset="${esc(dark)}">` : ''}` +
    `<img class="${cls}" src="${esc(url)}" alt="" loading="lazy" onerror="${LOGO_FALLBACK}"></picture>`;
}
// ESPN's NHL logos, with ESPN's dark-background versions.
const nhlLogo = (url, cls) => logoImg(url, url ? url.replace('/500/', '/500-dark/').replace('/scoreboard/', '/') : '', cls);

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function etDateString(d) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function prettyDate(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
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

// ---------- game list ----------
function gameFromEvent(ev) {
  const comp = ev.competitions[0];
  const team = ha => {
    const c = comp.competitors.find(x => x.homeAway === ha);
    return { tricode: c.team.abbreviation, name: c.team.displayName, score: c.score, logo: c.team.logo };
  };
  return { id: ev.id, date: etDateString(new Date(ev.date)), time: ev.date, state: ev.status.type.state, statusText: ev.status.type.shortDetail, away: team('away'), home: team('home') };
}
async function gamesOnDays(days) {
  const lists = await Promise.all(days.map(d => getJson(`${API}/scoreboard?dates=${d.replaceAll('-', '')}`).then(r => r.events || [], () => [])));
  return lists.flat().map(gameFromEvent);
}
async function loadGames() {
  const status = $('games-status');
  const days = Array.from({ length: DAYS_BACK + 1 }, (_, i) => etDateString(new Date(Date.now() - i * 864e5)));
  const games = await gamesOnDays(days);
  const seen = new Set();
  state.games = games.filter(g => !seen.has(g.id) && seen.add(g.id)).sort((a, b) => b.date.localeCompare(a.date) || a.time.localeCompare(b.time));
  setStatus(status, state.games.length ? '' : "Couldn't load any games. You can still paste a game link above.", !state.games.length);
  renderGames();
}
function renderGames() {
  const q = $('team-filter').value.trim().toLowerCase();
  const list = state.games.filter(g => !q || [g.away.tricode, g.away.name, g.home.tricode, g.home.name].some(s => s.toLowerCase().includes(q)));
  const byDate = new Map();
  for (const g of list) { if (!byDate.has(g.date)) byDate.set(g.date, []); byDate.get(g.date).push(g); }
  $('games-list').innerHTML = [...byDate].map(([date, gs]) => `
    <div class="date-group"><h2>${esc(prettyDate(date))}</h2><div class="game-grid">${gs.map(g => `
      <button class="game-card" data-id="${esc(g.id)}">
        <div class="row"><span class="team">${nhlLogo(g.away.logo)}${esc(g.away.tricode)}</span><span>${g.state !== 'pre' ? esc(g.away.score) : ''}</span></div>
        <div class="row"><span class="team">${nhlLogo(g.home.logo)}@ ${esc(g.home.tricode)}</span><span>${g.state !== 'pre' ? esc(g.home.score) : ''}</span></div>
        <div class="meta">${esc(g.statusText)}</div>
      </button>`).join('')}</div></div>`).join('') || (state.games.length ? '<p class="status">No games match that filter.</p>' : '');
}

// ESPN: …/gameId/401892803   nhl.com: …/gamecenter/sjs-vs-pit/2026/12/06/2026020476
async function resolveLink(text) {
  const espn = /gameId[/=](\d+)/.exec(text) || /^\s*(\d{9})\s*$/.exec(text);
  if (espn) return { id: espn[1] };
  const m = /gamecenter\/([a-z]{2,3})-vs-([a-z]{2,3})\/(\d{4})\/(\d{2})\/(\d{2})/i.exec(text);
  if (!m) return { error: "Couldn't read that link. Paste a link like https://www.nhl.com/gamecenter/sjs-vs-pit/2026/12/06/2026020476" };
  const codes = [m[1], m[2]].map(c => NHL_TO_ESPN[c.toUpperCase()] || c.toUpperCase());
  const games = await gamesOnDays([`${m[3]}-${m[4]}-${m[5]}`]);
  const g = games.find(x => codes.includes(x.away.tricode) && codes.includes(x.home.tricode));
  return g ? { id: g.id } : { error: `Couldn't find ${codes.join(' vs ')} on ${m[3]}-${m[4]}-${m[5]}.` };
}

// ---------- game ----------
async function openGame(id, push = true) {
  if (push) history.pushState(null, '', `#game=${id}`);
  $('games-view').hidden = true;
  $('game-view').hidden = false;
  ['game-header', 'markets', 'props', 'fairplay'].forEach(x => { if ($(x)) $(x).innerHTML = ''; });
  await loadGame(id, true);
}
async function loadGame(id, first) {
  const status = $('game-status');
  setStatus(status, 'Loading game…');
  try {
    const data = await getJson(`${API}/summary?event=${encodeURIComponent(id)}`);
    state.recap = data.article?.story || '';
    const comp = data.header.competitions[0];
    state.game = { id, date: comp.date ? etDateString(new Date(comp.date)) : '', status: comp.status?.type?.detail || comp.status?.type?.shortDetail || '', state: comp.status?.type?.state };
    state.mk = window.NHLMarkets.compute(data);
    const code = ha => { const a = comp.competitors.find(c => c.homeAway === ha).team.abbreviation; return ESPN_TO_NHL[a] || a; };
    const nhlId = (await loadNhlGames())[`${state.game.date}|${code('away')}|${code('home')}`];
    state.links = nhlId ? nhlLinks(nhlId, state.game.date, code('away'), code('home')) : null;
    setStatus(status, state.game.state === 'pre' ? `This game hasn't started yet (${comp.status?.type?.shortDetail}).` : '');
    renderHeader(comp);
    renderMarkets();
    renderProps(first);
    state.data = data;
    renderFairPlay(nhlId, comp);
  } catch (e) {
    console.error(e);
    setStatus(status, `Couldn't load this game (${e.message}).`, true);
  }
}
// Logo from the game data (ESPN's "default" logo), plus the team name.
function headerLogo(team) { return (team.logos || []).find(l => (l.rel || []).includes('default'))?.href || team.logos?.[0]?.href || ''; }
const teamTitle = (comp, ha) => { const t = comp.competitors.find(c => c.homeAway === ha).team; return `${nhlLogo(headerLogo(t), 'logo-lg')}${esc(t.displayName)}`; };
function renderHeader(comp) {
  state.logos = Object.fromEntries(comp.competitors.map(c => [c.team.abbreviation, headerLogo(c.team)]));
  const g = state.game, m = state.mk;
  $('game-header').innerHTML = `
    <div class="title">${teamTitle(comp, 'away')} @ ${teamTitle(comp, 'home')}
      &nbsp; ${m.away.score} – ${m.home.score}</div>
    <div class="meta">${g.date ? esc(prettyDate(g.date)) + ' · ' : ''}${esc(g.status)}
      · <a href="https://www.espn.com/nhl/game/_/gameId/${esc(g.id)}" target="_blank" rel="noopener">ESPN game page</a>
      ${state.links ? `· <a href="${esc(state.links.gamecenter)}" target="_blank" rel="noopener">NHL.com game page</a>`
        : g.date ? `· <a href="https://www.nhl.com/scores/${esc(g.date)}" target="_blank" rel="noopener">NHL.com scores</a>` : ''}</div>
    ${state.links && g.state !== 'pre' ? `<div class="meta">Official NHL game reports:
      <a href="${esc(state.links.summary)}" target="_blank" rel="noopener">Game Summary</a> ·
      <a href="${esc(state.links.event)}" target="_blank" rel="noopener">Event Summary</a> <span class="dim">(player stats)</span> ·
      <a href="${esc(state.links.pbp)}" target="_blank" rel="noopener">Play-by-Play</a> ·
      <a href="${esc(state.links.roster)}" target="_blank" rel="noopener">Rosters</a></div>` : ''}`;
}

const list = (title, rows) => `
  <h3>${esc(title)}</h3>
  <table class="mkt-table"><tbody>${rows.map(([k, v, note]) => `
    <tr><th>${esc(k)}</th><td><strong>${esc(v)}</strong></td><td class="dim">${esc(note || '')}</td></tr>`).join('')}</tbody></table>`;

function renderMarkets() {
  const m = state.mk;
  const per = m.periods.map(p => `<tr${p.dim ? ' class="dim"' : ''}><th>${esc(p.label)}</th><td>${p.a}</td><td>${p.h}</td><td>${p.total}</td>
    <td><strong>${esc(p.winner)}</strong>${p.winner !== 'Tie' ? ` by ${p.margin}` : ''}</td></tr>`).join('');
  const raceOpts = Object.entries(m.RACE).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('');
  // Race columns up to the most goals either team scored in regulation (at least 4); anything higher is "Neither".
  const maxReg = Math.max(...m.periods.filter(p => /^Regulation/.test(p.label)).map(p => Math.max(p.a, p.h)), 0);
  const raceX = Array.from({ length: Math.max(4, maxReg) }, (_, i) => i + 1);
  const quick = raceX.map(x => { const r = m.race(x); return `<td><strong>${esc(r.winner)}</strong>${r.when ? `<div class="dim">${esc(r.when)}</div>` : ''}</td>`; }).join('');
  // Every goal in order (regulation, then OT), for "team to score goal number X".
  let ca = 0, ch = 0;
  const goalRows = m.scorers.map(g => {
    if (g.team === m.away.abbr) ca++; else ch++;
    return `<tr${g.period > 3 ? ' class="dim"' : ''}><td>${g.n}</td><td class="team-cell"><strong>${nhlLogo(state.logos?.[g.team])}${esc(g.team)}</strong></td><td>${esc(g.when)}</td><td>${esc(g.name)}</td>
      <td>${esc(g.strength)}</td><td>${esc(m.away.abbr)} ${ca} – ${esc(m.home.abbr)} ${ch}</td></tr>`;
  }).join('');
  $('markets').innerHTML = `
    <h2>Market results</h2>
    <p class="dim">Settled from ESPN's play-by-play and box score using the sportsbook's ice hockey house rules. Always confirm against
      the official result before grading anything.</p>
    ${m.rows.notes.map(n => `<p class="status error">${esc(n)}</p>`).join('')}
    <h3>Score by period <span class="dim">(moneyline, puck line, totals and team totals for any period)</span></h3>
    <table class="mkt-table num"><thead><tr><th></th><th>${esc(m.away.abbr)}</th><th>${esc(m.home.abbr)}</th><th>Total</th><th>Result</th></tr></thead><tbody>${per}</tbody></table>
    <p class="dim small">Period markets (including the 3rd) exclude overtime. Full-game markets include overtime and, after a shootout, one goal for the shootout winner.</p>
    ${list('Game result', m.rows.game)}
    ${list('Scoring', m.rows.scoring)}
    <h3>Race to X goals <span class="dim">(regulation unless the market says otherwise)</span></h3>
    <div class="table-wrap-x"><table class="mkt-table num"><thead><tr><th>Regulation</th>${raceX.map(x => `<th>${x}</th>`).join('')}</tr></thead>
      <tbody><tr><th>First to reach</th>${quick}</tr></tbody></table></div>
    <p class="dim small">Race to ${raceX.length + 1} or more: Neither team (no team reached it in regulation). Use the box below for other periods or to include OT.</p>
    <form id="race-form" class="race-form">Race to <input id="race-x" type="number" min="1" value="3"> goals in <select id="race-period">${raceOpts}</select>
      <button type="submit" class="secondary">Check</button> <span id="race-result"></span></form>
    <p class="hint"><strong>Race to X goals:</strong> type the goals (e.g. 3), pick the period and press Check: it shows which team scored that many first
      and when. "Neither team" means no team got there.</p>
    <form id="xth-form" class="race-form">Team to score goal number <input id="xth-x" type="number" min="1" value="1">
      <label class="inline"><input type="checkbox" id="xth-ot"> include OT</label>
      <button type="submit" class="secondary">Check</button> <span id="xth-result"></span></form>
    <p class="hint"><strong>Team to score goal number X:</strong> type which goal of the game (1 = first goal) and press Check. Regulation only unless you
      tick "include OT"; shootout goals never count.</p>
    <h3>Goal by goal <span class="dim">(team to score goal number X)</span></h3>
    ${goalRows ? `<table class="mkt-table num props"><thead><tr><th>Goal</th><th>Team</th><th>When</th><th>Scorer</th><th>Strength</th><th>Score after</th></tr></thead>
      <tbody>${goalRows}</tbody></table>
      <p class="dim small">Overtime goals are greyed out: Nth goal markets are regulation only unless the market says otherwise. Shootout goals aren't listed.</p>`
      : '<p class="dim">No goals ("No goal" wins where offered).</p>'}`;
  $('race-form').addEventListener('submit', e => {
    e.preventDefault();
    const r = m.race(parseInt($('race-x').value, 10) || 1, $('race-period').value);
    $('race-result').innerHTML = r.winner === 'Neither' ? '<strong>Neither team</strong>' : `<strong>${esc(r.winner)}</strong> <span class="dim">${esc(r.when)}</span>`;
  });
  $('xth-form').addEventListener('submit', e => {
    e.preventDefault();
    const r = m.xthGoal(parseInt($('xth-x').value, 10) || 1, $('xth-ot').checked);
    $('xth-result').innerHTML = r ? `<strong>${esc(r.team)}</strong> <span class="dim">${esc(r.when)}: ${esc(r.text)}</span>` : '<strong>No goal</strong> <span class="dim">("No goal" wins where offered)</span>';
  });
}

function renderProps(first) {
  const m = state.mk;
  if (first || !$('props-period')) {
    $('props').innerHTML = `
      <h2>Player props</h2>
      <p class="dim">Full-game numbers are ESPN's box score; period numbers and power play goals/points come from the play-by-play.
        Shootouts don't count toward player props or goalscorer markets; 3rd period props exclude overtime.</p>
      <div class="toolbar">
        <label class="inline">Team <select id="props-team"><option value="">Both teams</option><option>${esc(m.away.abbr)}</option><option>${esc(m.home.abbr)}</option></select></label>
        <label class="inline">Period <select id="props-period">${m.propPeriods.map(p => `<option value="${p.key}">${esc(p.label)}</option>`).join('')}</select></label>
      </div>
      <p class="hint"><strong>Team</strong> shows one team's players. <strong>Period</strong> picks the stretch the prop is for (full game, a period or OT).
        The key under the table explains each column, including the difference between shots on goal and shot attempts.</p>
      <div id="props-body"></div>`;
    $('props-team').addEventListener('change', () => renderProps(false));
    $('props-period').addEventListener('change', () => renderProps(false));
  }
  const team = $('props-team').value, period = $('props-period').value, game = period === 'GAME';
  const keep = r => !team || r.team === team;
  const pl = m.players(period).filter(keep).filter(p => p.played || !game);
  const rows = pl.map(p => `<tr><th>${esc(p.name)} <span class="dim">${esc(p.team)}</span></th>
    <td><strong>${p.g}</strong></td><td>${p.a}</td><td><strong>${p.pts}</strong></td><td><strong>${p.sog}</strong></td><td>${p.miss}</td><td>${p.blkd}</td><td>${p.att}</td><td>${p.ppg}</td><td>${p.ppp}</td><td>${p.blk}</td><td>${p.hits}</td>
    ${game ? `<td>${esc(p.toi)}</td><td>${esc(p.pm)}</td><td>${p.pim}</td><td>${p.allThree ? '<strong>Yes</strong>' : DASH}</td>` : ''}</tr>`).join('');
  const head = ['Player', 'G', 'A', 'PTS', 'Shots on goal', 'Missed', 'Blocked', 'Shot attempts', 'PPG', 'PPP', 'Blocks made', 'Hits', ...(game ? ['TOI', '+/-', 'PIM', 'Goal in all 3 periods'] : [])];
  const inPer = s => game || (period === 'OT' ? s.period >= 4 : `P${s.period}` === period);
  const sc = m.scorers.filter(inPer);
  const anytime = {};
  for (const s of sc.filter(keep)) (anytime[`${s.team}|${s.name}`] ??= { ...s, k: 0 }).k++;
  const gl = m.goalies.filter(keep).map(g => `<tr><th>${esc(g.name)} <span class="dim">${esc(g.team)}</span></th><td><strong>${g.sv}</strong></td><td>${g.sa}</td><td>${g.ga}</td>
    <td>${esc(g.svPct)}</td><td>${esc(g.toi)}</td><td>${g.starter ? 'Yes' : 'No'}</td>
    <td>${!g.starter ? '<span class="dim">Void (didn\'t start)</span>' : !g.fullGame ? '<span class="dim">Void (didn\'t play the whole game)</span>' : g.ga === 0 ? '<strong>Yes</strong>' : 'No'}</td></tr>`).join('');
  $('props-body').innerHTML = `
    <div class="table-wrap-x"><table class="mkt-table num props"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
    ${statKey([
      ['G', 'goals'], ['A', 'assists'], ['PTS', 'points (goals + assists)'],
      ['Shots on goal', 'only shots that were saved or scored (what "shots" and "shots on goal" props settle on)'],
      ['Missed', 'shots that missed the net'], ['Blocked', 'shots blocked by an opponent'],
      ['Shot attempts', 'shots on goal + missed + blocked'], ['PPG', 'power play goals'], ['PPP', 'power play points'],
      ['Blocks made', "opponents' shots this player blocked"], ['Hits', 'hits'],
      ...(game ? [['TOI', 'time on ice'], ['+/-', 'plus/minus'], ['PIM', 'penalty minutes']] : []),
    ])}
    ${game ? `${window.RecapInjuries ? window.RecapInjuries.box(window.RecapInjuries.extract(state.recap), 'ESPN game recap') : ''}` : ''}
    <p class="dim small">${game ? 'Players with no ice time are left out (props void).' : 'Players who did nothing counted here in the period are left out.'}</p>
    <h3>Goalscorers ${game ? '' : `<span class="dim">(${esc(m.propPeriods.find(p => p.key === period).label)})</span>`}</h3>
    ${sc.length ? `<table class="mkt-table"><tbody>
      <tr><th>First goalscorer</th><td><strong>${esc(sc[0].name)}</strong> <span class="dim">${esc(sc[0].team)}, ${esc(sc[0].when)}</span></td></tr>
      <tr><th>Last goalscorer</th><td><strong>${esc(sc[sc.length - 1].name)}</strong> <span class="dim">${esc(sc[sc.length - 1].team)}, ${esc(sc[sc.length - 1].when)}</span></td></tr>
      <tr><th>Anytime goalscorers</th><td>${Object.values(anytime).map(a => `<strong>${esc(a.name)}</strong>${a.k > 1 ? ` ×${a.k}` : ''}`).join(', ') || '—'}</td></tr>
      </tbody></table>
      <table class="mkt-table num props"><thead><tr><th>#</th><th>Scorer</th><th>When</th><th>Strength</th><th>Assists</th></tr></thead><tbody>
      ${sc.filter(keep).map(s => `<tr><td>${s.n}</td><th>${esc(s.name)} <span class="dim">${esc(s.team)}</span></th><td>${esc(s.when)}</td><td>${esc(s.strength)}</td><td>${esc(s.assists.join(', ') || '—')}</td></tr>`).join('')}
      </tbody></table>` : '<p class="dim">No goals ("No Goalscorer" wins where offered; player selections lose).</p>'}
    <p class="dim small">Shootout goals don't count. ESPN doesn't mark own goals; the official NHL scoresheet credits them to an opposing player.</p>
    ${game ? `<h3>Goalies</h3>
    <table class="mkt-table num props"><thead><tr><th>Goalie</th><th>Saves</th><th>Shots against</th><th>GA</th><th>SV%</th><th>TOI</th><th>Started</th><th>Shutout</th></tr></thead><tbody>${gl}</tbody></table>
    <p class="dim small">${state.links ? `Official goalie and skater stats: <a href="${esc(state.links.event)}" target="_blank" rel="noopener">Event Summary</a>. ` : ''}Goalie props need the goalie to start. A shutout needs the goalie to play the whole game without conceding (shootouts don't count).</p>` : ''}
    <h3>Most …</h3>
    <table class="mkt-table"><tbody>${m.leaders(period, team).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>
    <p class="dim small">${team ? `${esc(team)} players only.` : 'Both teams.'} Ties are dead heats.</p>`;
}

// ---------- Fair Play: 1st Period Injury ----------
// A player who is on the ice in the 1st period and has no shift after it, from the NHL's official Time On Ice reports
// (nhl-toi.js), with what says why: ESPN's injury list, the game recap, ejections (game misconduct / match penalty)
// and the plays involving him just before his last shift.
const toiCache = {};
function toiReports(nhlId, live) {
  const id = String(nhlId), season = `${id.slice(0, 4)}${Number(id.slice(0, 4)) + 1}`, num = id.slice(4);
  const url = t => `https://www.nhl.com/scores/htmlreports/${season}/${t}${num}.HTM`;
  if (!toiCache[id] || live) {
    const get = u => fetch(u, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); });
    toiCache[id] = Promise.all([get(url('TV')), get(url('TH'))]).then(([away, home]) => ({ away: window.NhlToi.parse(away), home: window.NhlToi.parse(home), urls: { away: url('TV'), home: url('TH') } }));
    toiCache[id].catch(() => { delete toiCache[id]; });
  }
  return toiCache[id];
}
async function renderFairPlay(nhlId, comp) {
  const el = $('fairplay'); if (!el || !window.NhlToi) return;
  const g = state.game, data = state.data;
  const period = comp.status?.period || 0;
  if (g.state === 'pre' || (g.state === 'in' && period < 2)) { el.innerHTML = ''; return; }
  const title = '<h2>Fair Play: 1st Period Injury</h2>';
  if (!nhlId) {
    el.innerHTML = `${title}<p class="dim">Can't check this game: its NHL.com game number isn't in this tool's list yet (it's updated a few times a day).
      Check the Time On Ice reports on <a href="https://www.nhl.com/scores/${esc(g.date)}" target="_blank" rel="noopener">NHL.com</a>.</p>`;
    return;
  }
  el.innerHTML = `${title}<p class="dim">Reading the NHL's official Time On Ice reports…</p>`;
  let rep;
  try { rep = await toiReports(nhlId, g.state === 'in'); } catch (e) {
    if (state.game?.id === g.id) el.innerHTML = `${title}<p class="status error">Couldn't load the NHL's Time On Ice reports (${esc(e.message)}). They're posted during the game; try Refresh.</p>`;
    return;
  }
  if (state.game?.id !== g.id) return;
  // ESPN players by team and jersey number (the reports list "91 ZADOROV, NIKITA").
  const espn = {};
  for (const t of data.boxscore?.players || []) for (const st of t.statistics || []) for (const a of st.athletes || [])
    (espn[t.team.abbreviation] ??= {})[a.athlete.jersey] = { id: a.athlete.id, name: a.athlete.displayName, last: a.athlete.lastName || a.athlete.displayName.split(' ').pop(), goalie: st.name === 'goalies' };
  const abbr = ha => comp.competitors.find(c => c.homeAway === ha).team.abbreviation;
  const recapSentences = window.RecapInjuries ? window.RecapInjuries.strip(state.recap).split(/\n+|(?<=[.!?]["”]?)\s+(?=[A-Z"“])/).map(t => t.trim()).filter(t => t.length > 20) : [];
  const plays = data.plays || [];
  const pSec = p => { const [m, s] = String(p.clock?.displayValue || '0:00').split(':').map(Number); return m * 60 + (s || 0); };
  const involves = (p, x) => (x.id && (p.participants || []).some(q => q.athlete?.id === x.id)) || (p.text || '').includes(x.name);
  const rows = [];
  for (const ha of ['away', 'home']) {
    const team = abbr(ha);
    for (const l of window.NhlToi.leftEarly(rep[ha], g.state === 'post')) {
      const e = espn[team]?.[l.num] || {};
      const x = { ...l, team, id: e.id, name: e.name || l.name, last: e.last || l.name.split(' ').pop(), goalie: e.goalie ?? l.goalie };
      x.eject = plays.filter(p => (p.period?.number || 0) <= l.lastPer && (p.text || '').startsWith(x.name) && /Game Misconduct|Match Penalty|Gross Misconduct|Game Ejection/i.test(p.text))
        .map(p => `${p.period.number === 1 ? '1st' : '2nd'} ${p.clock.displayValue}: ${p.text}`);
      x.listed = (data.injuries || []).flatMap(t => t.injuries || []).filter(i => (x.id && i.athlete?.id === x.id) || i.athlete?.displayName === x.name)
        .filter(i => !i.date || i.date.slice(0, 10) >= g.date)
        .map(i => [i.status, [i.details?.type, i.details?.detail].filter(Boolean).join(', ')].filter(Boolean).join(': '));
      // Any recap sentence naming him that says he left or was hurt (we already know from the shifts that he left this game).
      x.recap = recapSentences.filter(t => t.includes(x.last) && /\bleft\b|injur|hurt|did ?n[o'’]t return|not return|exited|helped off|went down|was hit|after (a|taking a|being) hit|following a hit/i.test(t));
      x.before = plays.filter(p => p.period?.number === l.lastPer && involves(p, x) && pSec(p) >= l.lastShiftEndSec - 150 && pSec(p) <= l.lastShiftEndSec + 5)
        .map(p => `${p.clock.displayValue} ${p.text}`);
      rows.push(x);
    }
  }
  const live = g.state === 'in';
  const p1 = rows.filter(r => r.lastPer === 1), p2 = rows.filter(r => r.lastPer === 2 && !live);
  const verdict = r => {
    const intermission = r.lastShiftEndSec >= 1199 ? `<br><span class="dim small">His last shift ended at the end of the ${r.lastPer === 1 ? '1st' : '2nd'} period: he didn't come out after the intermission.</span>` : '';
    if (r.eject.length) return '<span class="dim">Not covered: ejected, not injured</span>';
    const hurt = r.listed.length || r.recap.length;
    if (r.lastPer === 2) return `<span class="dim">${hurt ? 'Injured in the 2nd period' : "Didn't return after the 2nd period"}: not covered by the 1st Period Injury rule</span>${intermission}`;
    if (hurt) return `<strong>${live ? 'Out so far' : 'Covered'}</strong>: left in the 1st with an injury${live ? '' : " and didn't return"}${intermission}`;
    if (r.goalie) return `<span class="peak-unsure">Goalie replaced ${r.lastShiftEndSec >= 1199 ? 'after' : 'during'} the 1st: covered only if injured (no injury reported, so it may have been the coach's decision). Confirm.</span>${intermission}`;
    return `<span class="peak-unsure">Didn't return${live ? ' so far' : ''}, no injury reported yet. Confirm the reason (injury or coach's decision).</span>${intermission}`;
  };
  const evidence = r => [
    ...r.eject.map(t => `<strong>Ejected:</strong> ${esc(t)}`),
    ...r.listed.map(t => `<strong>ESPN injury list:</strong> ${esc(t)}`),
    ...r.recap.map(t => `<strong>Recap:</strong> ${esc(t)}`),
    ...(r.before.length ? [`<span class="dim">Plays involving him before his last shift ended: ${r.before.map(esc).join(' · ')}</span>`] : []),
  ].join('<br>') || '<span class="dim">No injury, penalty or recap mention found.</span>';
  const table = list => `<div class="table-wrap-x"><table class="mkt-table props"><thead><tr><th>Player</th><th>Last shift ended</th><th>1st period</th><th>Result</th><th>Why he left</th></tr></thead><tbody>
    ${list.map(r => `<tr><th>${esc(r.name)} <span class="dim">${esc(r.team)} #${esc(r.num)}${r.goalie ? ' · G' : ''}</span></th>
      <td>${r.lastPer === 1 ? '1st' : '2nd'} period ${esc(r.lastShiftEnd)} <span class="dim">(${esc(window.NhlToi.mmss(1200 - r.lastShiftEndSec))} left)</span></td>
      <td>${r.p1Shifts} shift${r.p1Shifts === 1 ? '' : 's'}, ${esc(r.p1Toi)}</td><td class="wrap">${verdict(r)}</td><td class="wrap small">${evidence(r)}</td></tr>`).join('')}</tbody></table></div>`;
  el.innerHTML = `${title}
    <p class="dim">From the NHL's official Time On Ice reports (<a href="${esc(rep.urls.away)}" target="_blank" rel="noopener">${esc(abbr('away'))}</a> ·
      <a href="${esc(rep.urls.home)}" target="_blank" rel="noopener">${esc(abbr('home'))}</a>): players who were on the ice in the 1st period and had no shift after it${live ? ' so far (game in progress)' : ''}.</p>
    ${p1.length ? table(p1) : `<p class="data-ok">✓ Every player who played in the 1st period came back for the 2nd${live ? ' (so far)' : ''}: no 1st Period Injury cases.</p>`}
    ${p2.length ? `<details><summary class="dim">Left in the 2nd period and didn't return (${p2.length}): not covered by the 1st Period Injury rule</summary>${table(p2)}</details>` : ''}
    <p class="hint"><strong>How to read this:</strong> "Last shift ended" is the time on the period clock (time played) when his last shift ended, which is
      about when he left. <strong>Covered</strong> needs an injury: ESPN's injury list (updated after the game) or the recap saying he was hurt.
      If nothing is reported yet, the team may announce it later; a healthy scratch mid-game or a benching isn't an injury.
      Ejections (game misconduct, match penalty) aren't covered.</p>`;
}

// ---------- routing & events ----------
function route() {
  const id = new URLSearchParams(location.hash.slice(1)).get('game');
  if (id && /^\d+$/.test(id)) { openGame(id, false); return; }
  $('game-view').hidden = true;
  $('games-view').hidden = false;
}
$('games-list').addEventListener('click', e => { const c = e.target.closest('.game-card'); if (c) openGame(c.dataset.id); });
$('team-filter').addEventListener('input', renderGames);
$('link-form').addEventListener('submit', async e => {
  e.preventDefault();
  setStatus($('games-status'), 'Finding game…');
  try {
    const r = await resolveLink($('link-input').value);
    if (r.error) { setStatus($('games-status'), r.error, true); return; }
    setStatus($('games-status'), '');
    openGame(r.id);
  } catch (err) { setStatus($('games-status'), `Couldn't look up that game (${err.message}).`, true); }
});
$('back-btn').addEventListener('click', () => { history.pushState(null, '', location.pathname); route(); });
$('refresh-btn').addEventListener('click', () => state.game && loadGame(state.game.id, false));
window.addEventListener('popstate', route);
state.gamesLoaded = loadGames();
route();

// Abbreviation key under a props table: each abbreviation in bold, a dash, then what it means.
function statKey(items) {
  return `<ul class="stat-key">${items.map(([k, v]) => `<li><strong>${esc(k)}</strong> – ${esc(v)}</li>`).join('')}</ul>`;
}

// ---------- auto-refresh (autorefresh.js) ----------
window.AutoRefresh?.register({
  isLive: () => (!$('game-view').hidden ? state.game?.state === 'in' : (state.games || []).some(g => g.state === 'in')),
  refresh: () => (!$('game-view').hidden && state.game ? loadGame(state.game.id, false) : loadGames()),
});

// ---------- squad bets (squad.js) ----------
if (window.SquadCheck && $('squad')) {
  window.SquadCheck.mount($('squad'), {
    league: 'NHL', scope: 'date', defaultDate: () => etDateString(new Date()), officialName: 'NHL.com box score (player stats)',
    example: 'Separate players with commas, e.g. Connor McDavid, Auston Matthews, and Nathan MacKinnon (or one per line)',
    notFoundNote: "players who were scratched aren't in the box score, so a missing player may not have played (wager void)",
    stats: [['pts', 'Points'], ['g', 'Goals'], ['a', 'Assists'], ['sog', 'Shots on goal'], ['att', 'Shot attempts'], ['hits', 'Hits'], ['blk', 'Blocked shots'],
      ['ppp', 'Power play points'], ['pim', 'Penalty minutes']].map(([key, label]) => ({ key, label })),
    load: async date => {
      const sb = await getJson(`${API}/scoreboard?dates=${date.replaceAll('-', '')}`);
      const evs = (sb.events || []).filter(e => e.status?.type?.state !== 'pre');
      const sums = await window.SquadCheck.fetchAll(evs.map(e => `${API}/summary?event=${e.id}`), getJson);
      const nhlIds = await loadNhlGames();
      const players = [], games = [], listed = [];
      evs.forEach((e, i) => {
        if (!sums[i]) return;
        const st = e.status.type.state;
        games.push({ label: e.shortName, state: st });
        for (const t of sums[i].injuries || []) for (const x of t.injuries || []) {
          if (x.athlete?.displayName) listed.push({ name: x.athlete.displayName, team: t.team?.abbreviation || '', game: e.shortName, start: e.date, status: x.status || x.type?.description || 'injured' });
        }
        const day = etDateString(new Date(e.date));
        const code = ha => { const a = e.competitions[0].competitors.find(c => c.homeAway === ha)?.team?.abbreviation; return ESPN_TO_NHL[a] || a; };
        const nhlId = nhlIds[`${day}|${code('away')}|${code('home')}`];
        const links = [nhlId ? { label: 'NHL.com box score', url: `${nhlLinks(nhlId, day, code('away'), code('home')).gamecenter}/boxscore` } : { label: 'NHL.com scores', url: `https://www.nhl.com/scores/${day}` },
          { label: 'Game page', url: `${location.pathname}#game=${e.id}` }];
        for (const p of window.NHLMarkets.compute(sums[i]).players('GAME')) players.push({ name: p.name, team: p.team, game: e.shortName, gameState: st, start: e.date, played: p.played, links,
          stats: { pts: p.pts, g: p.g, a: p.a, sog: p.sog, att: p.att, hits: p.hits, blk: p.blk, ppp: p.ppp, pim: p.pim } });
      });
      return { players, games, listed };
    },
  });
}
