// Soccer page: matches from ESPN's all-leagues soccer feed, one day at a time (the last 14 days), with market results,
// handicap/total settlement, timed markets and player props, using the sportsbook's soccer house rules.
const API = 'https://site.api.espn.com/apis/site/v2/sports/soccer/all';
const DAYS_BACK = 14;
// Leagues listed first, in this order; everything else follows alphabetically.
const LEAGUE_ORDER = ['English Premier League', 'UEFA Champions League', 'LALIGA', 'Bundesliga', 'Serie A', 'Ligue 1', 'MLS',
  'UEFA Europa League', 'UEFA Conference League', 'English FA Cup', 'EFL Championship', 'Liga MX', 'Eredivisie', 'Liga Portugal'];

const $ = id => document.getElementById(id);
const state = { day: null, days: {}, game: null, mk: null };
const DASH = '<span class="dim">—</span>';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const LOGO_FALLBACK = "this.remove()";
const logo = (url, cls = 'logo') => (url ? `<img class="${cls}" src="${esc(url)}" alt="" loading="lazy" onerror="${LOGO_FALLBACK}">` : '');
function etDateString(d) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function prettyDate(ymd, short) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, short ? { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }
    : { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });
}
const kickoff = iso => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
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
const leagueOf = comp => (comp.altGameNote || 'Other').trim();
const leagueRank = name => { const i = LEAGUE_ORDER.findIndex(l => name === l || name.startsWith(l + ',')); return i < 0 ? 999 : i; };

// ---------- match list ----------
function gameFromEvent(ev) {
  const comp = ev.competitions[0];
  const team = ha => {
    const c = comp.competitors.find(x => x.homeAway === ha) || {};
    return { abbr: c.team?.abbreviation || '', name: c.team?.displayName || '', score: c.score, so: c.shootoutScore, logo: c.team?.logo };
  };
  const st = ev.status.type;
  return { id: ev.id, league: leagueOf(comp), time: ev.date, state: st.state, status: st.state === 'pre' ? kickoff(ev.date) : st.shortDetail, home: team('home'), away: team('away') };
}
async function loadDay(day) {
  if (!state.days[day]) {
    state.days[day] = getJson(`${API}/scoreboard?dates=${day.replaceAll('-', '')}&limit=1000`)
      .then(r => (r.events || []).map(gameFromEvent), e => { delete state.days[day]; throw e; });
  }
  return state.days[day];
}
function renderDays() {
  const days = Array.from({ length: DAYS_BACK + 1 }, (_, i) => etDateString(new Date(Date.now() - i * 864e5)));
  $('day-picker').innerHTML = days.map((d, i) => `<button type="button" class="day-chip${d === state.day ? ' active' : ''}" data-day="${d}">
    ${i === 0 ? 'Today' : i === 1 ? 'Yesterday' : esc(prettyDate(d, true))}</button>`).join('');
}
async function showDay(day) {
  state.day = day;
  renderDays();
  const status = $('games-status');
  setStatus(status, 'Loading matches…');
  $('games-list').innerHTML = '';
  try {
    const games = await loadDay(day);
    if (state.day !== day) return;
    setStatus(status, games.length ? '' : 'No matches on this day.');
    renderGames();
  } catch (e) {
    setStatus(status, `Couldn't load matches (${e.message}). You can still paste a match link above.`, true);
  }
}
async function renderGames() {
  const games = await loadDay(state.day).catch(() => []);
  state.listGames = games;
  const q = $('team-filter').value.trim().toLowerCase();
  const list = games.filter(g => !q || [g.league, g.home.name, g.home.abbr, g.away.name, g.away.abbr].some(s => s.toLowerCase().includes(q)));
  const byLeague = new Map();
  for (const g of list.sort((a, b) => a.time.localeCompare(b.time))) { if (!byLeague.has(g.league)) byLeague.set(g.league, []); byLeague.get(g.league).push(g); }
  const leagues = [...byLeague].sort(([a], [b]) => leagueRank(a) - leagueRank(b) || a.localeCompare(b));
  const score = (t, g) => (g.state === 'pre' ? '' : `${esc(t.score)}${t.so != null ? ` <span class="dim">(${esc(t.so)})</span>` : ''}`);
  $('games-list').innerHTML = leagues.map(([league, gs]) => `
    <div class="date-group"><h2>${esc(league)}</h2><div class="game-grid">${gs.map(g => `
      <button class="game-card" data-id="${esc(g.id)}">
        <div class="row"><span class="team">${logo(g.home.logo)}${esc(g.home.name)}</span><span>${score(g.home, g)}</span></div>
        <div class="row"><span class="team">${logo(g.away.logo)}${esc(g.away.name)}</span><span>${score(g.away, g)}</span></div>
        <div class="meta">${esc(g.status)}</div>
      </button>`).join('')}</div></div>`).join('') || (games.length ? '<p class="status">No matches match that filter.</p>' : '');
}

// ESPN: https://www.espn.com/soccer/match/_/gameId/401879212/fulham-everton
function resolveLink(text) {
  const m = /gameId[/=](\d+)/.exec(text) || /^\s*(\d{6,})\s*$/.exec(text);
  return m ? { id: m[1] } : { error: "Couldn't read that link. Paste an ESPN match link like https://www.espn.com/soccer/match/_/gameId/401879212" };
}

// ---------- match ----------
async function openGame(id, push = true) {
  if (push) history.pushState(null, '', `#game=${id}`);
  $('games-view').hidden = true;
  $('game-view').hidden = false;
  ['game-header', 'markets', 'props'].forEach(x => { $(x).innerHTML = ''; });
  await loadGame(id, true);
}
async function loadGame(id, first) {
  const status = $('game-status');
  setStatus(status, 'Loading match…');
  try {
    const data = await getJson(`${API}/summary?event=${encodeURIComponent(id)}`);
    const comp = data.header.competitions[0];
    state.game = {
      id, league: data.header.league?.name || leagueOf(comp), round: comp.altGameNote, date: comp.date ? etDateString(new Date(comp.date)) : '',
      status: comp.status?.type?.detail || '', state: comp.status?.type?.state, completed: comp.status?.type?.completed,
    };
    state.mk = window.SoccerMarkets.compute(data);
    state.recap = data.article?.story || '';
    setStatus(status, state.game.state === 'pre' ? `This match hasn't started yet (kick-off ${kickoff(comp.date)}).` : '');
    renderHeader();
    renderMarkets();
    renderProps(first);
  } catch (e) {
    console.error(e);
    setStatus(status, `Couldn't load this match (${e.message}).`, true);
  }
}
function renderHeader() {
  const g = state.game, m = state.mk;
  const so = m.hadShootout && m.home.shootout != null ? ` <span class="dim">(${m.home.shootout}–${m.away.shootout} on penalties)</span>` : '';
  $('game-header').innerHTML = `
    <div class="title">${logo(m.home.logo, 'logo-lg')}${esc(m.home.name)} &nbsp;${m.home.score} – ${m.away.score}&nbsp; ${esc(m.away.name)}${logo(m.away.logo, 'logo-lg logo-after')}${so}</div>
    <div class="meta">${esc(g.round || g.league)} · ${g.date ? esc(prettyDate(g.date)) + ' · ' : ''}${esc(g.status)}
      · <a href="https://www.espn.com/soccer/match/_/gameId/${esc(g.id)}" target="_blank" rel="noopener">ESPN match page</a></div>`;
}

const list = (title, rows, note) => (rows.length ? `
  <h3>${title}</h3>
  <table class="mkt-table"><tbody>${rows.map(([k, v, n]) => `
    <tr><th>${esc(k)}</th><td><strong>${esc(v)}</strong></td><td class="dim">${esc(n || '')}</td></tr>`).join('')}</tbody></table>
  ${note ? `<p class="dim small">${note}</p>` : ''}` : '');

function renderMarkets() {
  const m = state.mk, H = m.home, A = m.away;
  const per = m.periods.map(p => `<tr${p.dim ? ' class="dim"' : ''}><th>${esc(p.label)}</th><td>${p.h}</td><td>${p.a}</td><td>${p.total}</td>
    <td><strong>${esc(p.result)}</strong>${p.result !== 'Draw' ? ` by ${p.margin}` : ''}</td></tr>`).join('');
  const kindLabel = g => (g.own ? `Own goal (${esc(g.scorer)})` : esc(g.kind));
  const goalRows = m.goals.map(g => `<tr${g.period > 2 ? ' class="dim"' : ''}><td>${g.n}</td><td>${esc(g.t?.display || '')}</td>
    <td class="team-cell"><strong>${logo(m.T(g.side)?.logo)}${esc(m.T(g.side)?.name || '?')}</strong></td>
    <td>${g.own ? DASH : esc(g.scorer)}</td><td>${kindLabel(g)}</td><td>${esc(g.assist) || DASH}</td><td>${g.after[0]} – ${g.after[1]}</td></tr>`).join('');
  const raceX = Array.from({ length: Math.max(3, ...m.periods.filter(p => p.key === 'REG').map(p => Math.max(p.h, p.a))) }, (_, i) => i + 1);
  const quick = raceX.map(x => { const r = m.race(x); return `<td><strong>${esc(r.winner)}</strong>${r.when ? `<div class="dim">${esc(r.when)}</div>` : ''}</td>`; }).join('');
  const shoot = m.shootout.length ? `
    <h3>Penalty shootout</h3>
    <table class="mkt-table num props"><thead><tr><th>Kick</th><th>Team</th><th>Player</th><th>Result</th><th>Score</th></tr></thead><tbody>${(() => {
      let h = 0, a = 0;
      return m.shootout.map((k, i) => { if (k.scored) { if (k.side === 'home') h++; else if (k.side === 'away') a++; }
        return `<tr><td>${i + 1}</td><td>${esc(m.T(k.side)?.short || '?')}</td><td>${esc(k.player)}</td><td>${k.scored ? '<strong>Scored</strong>' : esc(k.result)}</td><td>${h} – ${a}</td></tr>`; }).join('');
    })()}</tbody></table>` : '';
  const opt = (v, t) => `<option value="${v}">${esc(t)}</option>`;

  $('markets').innerHTML = `
    <h2>Market results</h2>
    <p class="dim">Settled from ESPN's match data using the sportsbook's soccer house rules: everything is regulation time (90 minutes plus
      stoppage time) unless the market says extra time or penalties. Always confirm against the official result before grading anything.</p>
    ${m.notes.map(n => `<p class="status error">${esc(n)}</p>`).join('')}
    <h3>Score by half</h3>
    <table class="mkt-table num"><thead><tr><th></th><th>${esc(H.short)}</th><th>${esc(A.short)}</th><th>Total</th><th>Result</th></tr></thead><tbody>${per}</tbody></table>
    ${list('Match result', m.rows.result)}
    ${list('Goals', m.rows.goals, 'Own goals count for the team credited with them in team and match markets.')}
    ${m.extraTime || m.hadShootout ? list('Extra time and penalties', m.rows.knockout, 'Extra time and shootout markets are void if that stage isn\'t played; "method of victory" settles either way.') : list('Extra time and penalties', m.rows.knockout)}
    ${shoot}

    <h3>Handicaps and totals <span class="dim">(Asian handicap, goal line, corners, cards)</span></h3>
    <form id="line-form" class="race-form">
      <select id="line-market">${opt('goals-handicap', 'Goals handicap')}${opt('goals-total', 'Total goals')}${opt('goals-team-total', 'Team total goals')}
        ${opt('corners-handicap', 'Corner handicap')}${opt('corners-total', 'Total corners')}${opt('corners-team-total', 'Team total corners')}${opt('cards-total', 'Total cards')}</select>
      <select id="line-team">${opt('home', H.name)}${opt('away', A.name)}</select>
      <select id="line-ou">${opt('over', 'Over')}${opt('under', 'Under')}</select>
      <input id="line-value" type="number" step="0.25" value="-0.5" title="Line, e.g. -0.75, 2.5, 3.25">
      <select id="line-period">${opt('REG', 'Match')}${opt('H1', '1st half')}${opt('H2', '2nd half')}</select>
      <button type="submit" class="secondary">Settle</button> <span id="line-result"></span>
    </form>
    <p class="hint"><strong>How to settle a line:</strong> 1) pick the market; 2) for a handicap or team total pick the team, for a total pick Over or
      Under (the boxes that don't apply hide themselves); 3) type the line exactly as offered, with its sign for handicaps (e.g. <strong>-0.75</strong>,
      <strong>+1.5</strong>, <strong>2.5</strong>); 4) pick match, 1st half or 2nd half; 5) press Settle. Quarter lines (.25/.75) split the stake across the
      two lines either side, so they can be a half win or half loss. Whole lines push when the result lands exactly on the line.</p>

    <h3>Goal by goal <span class="dim">(team to score goal number X)</span></h3>
    ${goalRows ? `<table class="mkt-table num props"><thead><tr><th>Goal</th><th>Minute</th><th>Team</th><th>Scorer</th><th>Type</th><th>Assist</th><th>Score after</th></tr></thead>
      <tbody>${goalRows}</tbody></table>
      ${m.extraTime ? '<p class="dim small">Extra-time goals are greyed out: they only count for extra-time markets.</p>' : ''}`
      : '<p class="dim">No goals ("No goal" wins where offered).</p>'}
    <h3>Race to X goals <span class="dim">(regulation)</span></h3>
    <div class="table-wrap-x"><table class="mkt-table num"><thead><tr><th>Race to</th>${raceX.map(x => `<th>${x}</th>`).join('')}</tr></thead>
      <tbody><tr><th>First to reach</th>${quick}</tr></tbody></table></div>

    <h3>Timed markets <span class="dim">(lightning bets, match result after X minutes)</span></h3>
    <form id="window-form" class="race-form">From minute <input id="win-from" type="number" min="0" max="89" value="0">
      to <input id="win-to" type="number" min="1" max="90" value="10">
      <button type="submit" class="secondary">Check</button></form>
    <div id="window-result"></div>
    <p class="dim small">From 0 to 10 covers 00:00–09:59 on the match clock; 57 to 58 is the 58th minute; ending at 45 or 90 includes that
      half's stoppage time (e.g. 85 to 90 = 85:00 to full time). Goals are timed when scored, corners when awarded, cards when shown and
      penalties when awarded. ESPN gives event times to the minute.</p>
    <form id="at-form" class="race-form">Match result after <input id="at-x" type="number" min="1" max="90" value="30"> minutes
      <button type="submit" class="secondary">Check</button> <span id="at-result"></span></form>
    <p class="dim small">Result at exactly that minute; stoppage time isn't counted (50–90 minute markets are settled in the 2nd half).</p>

    <h3>Corners <span class="dim">(regulation)</span></h3>
    ${m.cornerNotes.map(n => `<p class="status error">${esc(n)}</p>`).join('')}
    ${m.rows.corners.length ? list('', m.rows.corners).replace('<h3></h3>', '') : '<p class="dim">ESPN has no corner data for this match.</p>'}
    ${m.corners.length ? `<form id="crace-form" class="race-form">Race to <input id="crace-x" type="number" min="1" value="5"> corners in
      <select id="crace-period">${opt('REG', 'Match')}${opt('H1', '1st half')}${opt('H2', '2nd half')}</select>
      <button type="submit" class="secondary">Check</button> <span id="crace-result"></span></form>
      <p class="hint"><strong>Race to X corners:</strong> type the number of corners, pick the period and press Check to see which team got there
        first and at what minute.</p>` : ''}
    <p class="dim small">Match, team and half corner markets count corners taken; first/next/last corner and lightning bets use the time the
      corner was awarded. ESPN's corner list comes from its commentary.</p>

    ${list('Cards and penalties <span class="dim">(regulation)</span>', m.rows.cards, 'Only cards shown to players on the pitch count. Penalties are counted when awarded and taken as part of play.')}`;

  const lineForm = () => {
    const mk = $('line-market').value;
    $('line-team').hidden = !/handicap|team-total/.test(mk);
    $('line-ou').hidden = /handicap/.test(mk);
  };
  $('line-market').addEventListener('change', lineForm);
  lineForm();
  $('line-form').addEventListener('submit', e => {
    e.preventDefault();
    const r = m.line({ market: $('line-market').value, per: $('line-period').value, side: $('line-team').value, value: Number($('line-value').value), ou: $('line-ou').value });
    $('line-result').innerHTML = `<strong>${esc(r.label)}</strong> <span class="dim">${esc(r.detail || '')}${r.parts.length > 1
      ? ` — half on ${r.parts.map(p => `${p.line > 0 && /handicap/.test($('line-market').value) ? '+' : ''}${p.line} (${{ W: 'win', L: 'loss', P: 'push' }[p.res]})`).join(', half on ')}` : ''}</span>`;
  });
  $('window-form').addEventListener('submit', e => {
    e.preventDefault();
    const from = Number($('win-from').value) || 0, to = Number($('win-to').value) || 90;
    const w = m.window(from, to);
    const by = (xs, fn) => xs.length ? xs.map(fn).join('; ') : 'none';
    const sideN = (xs, s) => xs.filter(x => x.side === s).length;
    $('window-result').innerHTML = `<table class="mkt-table"><tbody>
      <tr><th>Goals ${from}:00–${to === 45 ? 'half time' : to === 90 ? 'full time' : `${to - 1}:59`}</th><td><strong>${w.goals.length}</strong> <span class="dim">(${esc(H.short)} ${sideN(w.goals, 'home')}, ${esc(A.short)} ${sideN(w.goals, 'away')})</span></td>
        <td class="dim">${esc(by(w.goals, g => `${g.t.display} ${m.T(g.side)?.short}${g.own ? ' (own goal)' : ` ${g.scorer}`}`))}</td></tr>
      <tr><th>Corners awarded</th><td><strong>${m.corners.length ? w.corners.length : '?'}</strong> ${m.corners.length ? `<span class="dim">(${esc(H.short)} ${sideN(w.corners, 'home')}, ${esc(A.short)} ${sideN(w.corners, 'away')})</span>` : ''}</td>
        <td class="dim">${m.corners.length ? esc(by(w.corners, c => `${c.t.display} ${m.T(c.side)?.short || '?'}`)) : 'No corner-by-corner data for this match'}</td></tr>
      <tr><th>Cards shown</th><td><strong>${w.cards.length}</strong></td><td class="dim">${esc(by(w.cards, c => `${c.t.display} ${c.player} (${c.red ? 'red' : 'yellow'})`))}</td></tr>
      <tr><th>Penalties</th><td><strong>${w.pens.length}</strong></td><td class="dim">${esc(by(w.pens, p => `${p.t.display} ${p.player}`))}</td></tr>
    </tbody></table>`;
  });
  $('at-form').addEventListener('submit', e => {
    e.preventDefault();
    const r = m.scoreAt(Number($('at-x').value) || 1);
    $('at-result').innerHTML = `<strong>${esc(r.result)}</strong> <span class="dim">${esc(H.short)} ${r.h} – ${r.a} ${esc(A.short)}</span>`;
  });
  $('crace-form')?.addEventListener('submit', e => {
    e.preventDefault();
    const r = m.race(Number($('crace-x').value) || 1, 'corners', $('crace-period').value);
    $('crace-result').innerHTML = r.winner === 'Neither' ? '<strong>Neither team</strong>' : `<strong>${esc(r.winner)}</strong> <span class="dim">${esc(r.when)}</span>`;
  });
}

// ---------- player props ----------
function renderProps(first) {
  const m = state.mk;
  if (first || !$('props-team')) {
    $('props').innerHTML = `
      <h2>Player props</h2>
      <p class="dim">Goals, assists and cards for goalscorer and card markets come from ESPN's match events (regulation only, own goals
        excluded). Shots, fouls and other stats are ESPN's box score; the sportsbook settles stat props on its official data provider, so
        treat close lines with care.</p>
      <div class="toolbar"><label class="inline">Team <select id="props-team"><option value="">Both teams</option>
        <option value="home">${esc(m.home.name)}</option><option value="away">${esc(m.away.name)}</option></select></label></div>
      <p class="hint"><strong>Team</strong> shows one team's players. The table is sorted by goals, then shots on target. Below it: in-game injuries,
        goalscorers in order (for first/last/anytime and Xth goalscorer) and cards in order (for first/next player carded).</p>
      <div id="whoscored"></div>
      <div id="props-body"></div>`;
    $('props-team').addEventListener('change', () => renderProps(false));
  }
  renderWhoScored();
  const team = $('props-team').value;
  const keep = p => !team || p.side === team;
  const yes = b => (b ? '<strong>Yes</strong>' : '<span class="dim">No</span>');
  const pl = m.players.filter(keep).filter(p => p.played)
    .sort((a, b) => b.goals90 - a.goals90 || (b.box.sot || 0) - (a.box.sot || 0) || (b.box.sh || 0) - (a.box.sh || 0) || Number(b.starter) - Number(a.starter));
  const dnp = m.players.filter(keep).filter(p => !p.played);
  const status = p => (p.offFirstHalf ? `<span class="peak-unsure" title="Started and was taken off in the 1st half: props void (except friendlies), unless already decided">Void*</span>`
    : p.starter ? 'Started' : `Sub ${esc(p.on)}`);
  const wsc = wsCheck();
  const rows = pl.map(p => `<tr><th>${esc(p.name)} <span class="dim">${esc(p.team)}${p.pos ? ` · ${esc(p.pos)}` : ''}</span></th>
    <td>${status(p)}</td><td>${p.off ? esc(p.off) : DASH}</td>
    <td><strong>${p.goals90}</strong>${wsMark(wsc, p, 'Goals')}</td><td>${p.assists90}</td><td>${p.box.a ?? 0}${wsMark(wsc, p, 'Assists')}</td><td><strong>${p.box.sh ?? 0}</strong>${wsMark(wsc, p, 'Shots')}</td><td><strong>${p.box.sot ?? 0}</strong>${wsMark(wsc, p, 'Shots on target')}</td>
    <td>${p.box.fc ?? 0}${wsMark(wsc, p, 'Fouls committed')}</td><td>${p.box.fa ?? 0}${wsMark(wsc, p, 'Fouled (fouls won)')}</td><td>${p.box.off ?? 0}${wsMark(wsc, p, 'Offsides')}</td><td>${p.yc90}</td><td>${p.rc90}</td><td>${p.pos === 'G' ? p.box.sv ?? 0 : DASH}</td></tr>`).join('');
  const head = ['Player', 'Status', 'Off', 'Goals', 'Assists (events)', 'Assists (stats)', 'Shots', 'On target', 'Fouls', 'Fouled', 'Offsides', 'Yellow', 'Red', 'Saves'];

  const sc = m.scorers.filter(g => !team || g.side === team);
  const allSc = m.scorers;
  const anytime = {};
  for (const g of sc) (anytime[`${g.side}|${g.scorer}`] ??= { ...g, k: 0 }).k++;
  const regCards = m.cards.filter(c => c.period <= 2);
  const pairs = sc.filter(g => g.assist).map(g => `${esc(g.scorer)} / ${esc(g.assist)}`);

  $('props-body').innerHTML = `
    <div class="table-wrap-x"><table class="mkt-table num props"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
    ${statKey([
      ['Status', 'started, or the minute they came on as a sub'],
      ['Void*', 'started and was taken off during the 1st half (incl. 1st half stoppage, not at half time): props void except in friendlies, unless already decided (an Under that can no longer lose wins, an Over is void)'],
      ['Off', 'minute taken off'], ['Goals', 'regulation goals, own goals excluded'],
      ['Assists (events)', 'assists ESPN lists on regulation goals'], ['Assists (stats)', "ESPN's box score assists (official data provider decides)"],
      ['Shots', 'all shots on and off target'], ['On target', 'shots on target'], ['Fouls', 'fouls committed'], ['Fouled', 'fouls won'],
      ['Offsides', 'times caught offside'], ['Yellow / Red', 'cards in regulation'], ['Saves', 'goalkeeper saves'],
    ])}
    ${m.extraTime ? '<p class="status error">This match went to extra time: shots, fouls, offsides and saves above include extra time, but props are regulation only. Use the official data for those.</p>' : ''}
    ${dnp.length ? `<p class="dim small"><strong>Didn't play (props void):</strong> ${dnp.map(p => `${esc(p.name)} (${esc(p.team)})`).join(', ')}</p>` : ''}

    ${injuriesHtml(team)}

    <h3>Goalscorers <span class="dim">(regulation, own goals don't count)</span></h3>
    ${allSc.length ? `<table class="mkt-table"><tbody>
      <tr><th>First goalscorer</th><td><strong>${esc(allSc[0].scorer)}</strong> <span class="dim">${esc(m.T(allSc[0].side).short)}, ${esc(allSc[0].t?.display)}</span></td></tr>
      <tr><th>Last goalscorer</th><td><strong>${esc(allSc[allSc.length - 1].scorer)}</strong> <span class="dim">${esc(m.T(allSc[allSc.length - 1].side).short)}, ${esc(allSc[allSc.length - 1].t?.display)}</span></td></tr>
      <tr><th>Anytime goalscorers</th><td>${Object.values(anytime).map(a => `<strong>${esc(a.scorer)}</strong>${a.k > 1 ? ` ×${a.k}` : ''}`).join(', ') || '—'}</td></tr>
      <tr><th>2+ goals (brace)</th><td>${Object.values(anytime).filter(a => a.k >= 2).map(a => esc(a.scorer)).join(', ') || 'Nobody'}</td></tr>
      <tr><th>3+ goals (hat-trick)</th><td>${Object.values(anytime).filter(a => a.k >= 3).map(a => esc(a.scorer)).join(', ') || 'Nobody'}</td></tr>
      <tr><th>Scorer / assist doubles</th><td>${pairs.join(', ') || '—'}</td></tr>
      </tbody></table>
      <table class="mkt-table num props"><thead><tr><th>Scorer #</th><th>Minute</th><th>Scorer</th><th>Type</th><th>Assist</th></tr></thead><tbody>
      ${allSc.map((g, i) => `<tr${!keep(g) ? ' class="dim"' : ''}><td>${i + 1}</td><td>${esc(g.t?.display)}</td><th>${esc(g.scorer)} <span class="dim">${esc(m.T(g.side).short)}</span></th><td>${esc(g.kind)}</td><td>${esc(g.assist) || DASH}</td></tr>`).join('')}
      </tbody></table>
      <p class="dim small">"Scorer #" skips own goals, so it's the order for first/next/last/Xth goalscorer. A player must have been on the pitch
        before the goal for first goalscorer bets to have action. No assist on own goals, penalties, direct corners or direct free kicks.</p>`
      : `<p class="dim">No goalscorer in regulation ("No Goalscorer" wins where offered; player selections lose)${m.goals.some(g => g.own && g.period <= 2) ? ' — only own goals were scored' : ''}.</p>`}

    <h3>Cards <span class="dim">(regulation, in order: first/next/last player carded)</span></h3>
    ${regCards.length ? `<table class="mkt-table num props"><thead><tr><th>#</th><th>Minute</th><th>Player</th><th>Card</th></tr></thead><tbody>
      ${regCards.map((c, i) => `<tr${team && c.side !== team ? ' class="dim"' : ''}><td>${i + 1}</td><td>${esc(c.t?.display)}</td><th>${esc(c.player)} <span class="dim">${esc(m.T(c.side)?.short || '')}</span></th><td>${c.red ? '<strong>Red</strong>' : 'Yellow'}</td></tr>`).join('')}
      </tbody></table>` : '<p class="dim">No cards ("No Card Shown" wins where offered).</p>'}
    <p class="dim small">Cards shown before kick-off, after the final whistle, or to coaches and unused/replaced substitutes don't count.</p>`;
}

// In-game injuries (Fair Play: a starter injured or substituted in the 1st half): from ESPN's commentary, plus the recap.
function injuriesHtml(team) {
  const m = state.mk;
  const list = m.injuries.filter(i => !team || i.side === team || !i.side);
  const recap = window.RecapInjuries ? window.RecapInjuries.extract(state.recap) : [];
  const norm = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();   // "Bastián" = "Bastian"
  const startedNames = new Set(m.players.filter(p => p.starter).map(p => `${p.side}|${norm(p.name)}`));
  const half = i => (i.period === 1 ? '1st half' : i.period === 2 ? '2nd half' : 'extra time');
  const rows = list.map(i => {
    const starter = startedNames.has(`${i.side}|${norm(i.player)}`);
    const fp = i.kind === 'Taken off injured' && i.period === 1 && starter ? '<strong>Started, off injured in the 1st half</strong>' : '';
    return `<tr><td>${esc(i.t?.display || '')}</td><td>${half(i)}</td><th>${esc(i.player)} <span class="dim">${esc(m.T(i.side)?.short || '')}</span></th>
      <td>${esc(i.kind)}${i.replacedBy ? ` <span class="dim">(replaced by ${esc(i.replacedBy)})</span>` : ''}</td><td>${fp || DASH}</td></tr>`;
  }).join('');
  return `<h3>In-game injuries</h3>
    ${rows ? `<table class="mkt-table num props"><thead><tr><th>Minute</th><th>Half</th><th>Player</th><th>What happened</th><th>Fair Play</th></tr></thead><tbody>${rows}</tbody></table>`
      : `<p class="dim">${m.has.commentary ? 'No injuries in ESPN\'s commentary for this match.' : 'ESPN has no commentary for this match, so injuries can\'t be checked here.'}</p>`}
    ${window.RecapInjuries ? window.RecapInjuries.box(recap, 'ESPN match report') : ''}
    <p class="dim small">Fair Play covers a starter who is injured or substituted in the 1st half; any 1st half substitution of a starter is already
      marked Void* in the table above. "Treated for an injury" is a stoppage for treatment: the player may have carried on.</p>`;
}

// ---------- WhoScored lookup ----------
// WhoScored (player stats from Opta) can't be read by this page, and its match numbers aren't in ESPN's data, so: a search link
// for the match, and a box to save the match's WhoScored link (kept in this browser) so the stats page opens in one click.
const wsKey = () => `whoscored:${state.game.id}`;
// Any WhoScored match link (preview, live, show, livestatistics…) -> the match's player statistics page.
function whoScoredStatsUrl(link) {
  const m = /whoscored\.com\/(?:[A-Za-z-]+\/)?matches\/(\d+)(?:\/[a-z]+)?(?:\/([^?#\s]+))?/i.exec(link || '');
  return m ? `https://www.whoscored.com/matches/${m[1]}/livestatistics${m[2] ? `/${m[2]}` : ''}` : null;
}
// What WhoScored's column headings mean (shown as a key under the pasted stats).
const WS_COLUMN_NAMES = {
  Shots: 'all shots', ShotsOT: 'shots on target', KeyPasses: 'passes that led to a shot', 'PA%': 'pass accuracy (% of passes completed)',
  AerialsWon: 'aerial duels won', Touches: 'touches of the ball', Rating: "WhoScored's match rating (out of 10)", Dribbles: 'successful dribbles',
  Fouled: 'times fouled (fouls won)', Offsides: 'caught offside', Disp: 'dispossessed (lost the ball to a tackle)', UnsTouches: 'unsuccessful touches (bad control)',
  TotalTackles: 'tackles', Interceptions: 'interceptions', Clearances: 'clearances', BlockedShots: "opponents' shots blocked", Fouls: 'fouls committed',
  Passes: 'passes', Crosses: 'crosses', AccCrosses: 'accurate crosses', LB: 'long balls', AccLB: 'accurate long balls', ThB: 'through balls', AccThB: 'accurate through balls',
};
// Pasted WhoScored Player Statistics tabs (saved in this browser per match), compared with the stats on this page.
const wsPasteKey = () => `whoscored-stats:${state.game.id}`;
const wsPastes = () => { try { return JSON.parse(localStorage.getItem(wsPasteKey()) || '[]'); } catch { return []; } };
function wsCheck() {
  const pastes = wsPastes();
  if (!pastes.length || !window.WhoScoredParse) return null;
  const W = window.WhoScoredParse;
  const ws = W.merge(pastes.map(W.parse));
  if (!ws.ok) return { ws, flags: [], matched: [], compared: [], tabs: [] };
  return { ws, tabs: W.tabsOf(ws.columns), ...W.compare(ws, state.mk.players, { home: state.mk.home.name, away: state.mk.away.name }) };
}
// ⚠ next to a number in the player table when WhoScored disagrees with it.
function wsMark(check, p, statLabel) {
  const f = check?.flags.find(x => x.side === p.side && x.player === p.name && x.stat === statLabel);
  return f ? ` <span class="peak-unsure" title="${esc(f.what)}">⚠</span>` : '';
}

function renderWhoScored() {
  const el = $('whoscored');
  if (!el || !state.mk) return;
  const saved = localStorage.getItem(wsKey());
  const search = `https://www.whoscored.com/search/?t=${encodeURIComponent(state.mk.home.name)}`;
  const check = wsCheck();
  const pastes = wsPastes();
  let result = '';
  if (check && !check.ws.ok) result = `<p class="status error">The pasted text couldn't be read as WhoScored player statistics. ${esc(check.ws.errors.join(' '))}</p>`;
  else if (check) {
    const T = s => esc(state.mk.T(s)?.short || '');
    const flagsHtml = check.flags.length
      ? `<div class="data-warn"><strong>WhoScored differs from this page for ${new Set(check.flags.map(f => f.player || f.team)).size} player${new Set(check.flags.map(f => f.player || f.team)).size === 1 ? '' : 's'}</strong>
          <ul>${check.flags.map(f => `<li>${f.player ? `<strong>${esc(f.player)}</strong> <span class="dim">${T(f.side)}</span>: ` : ''}${esc(f.what)}</li>`).join('')}</ul>
          <span class="dim">Differences in shots, fouls or offsides usually come from the two data providers judging plays differently; the
          sportsbook settles stat props on its official data provider. Numbers that differ are marked ⚠ in the player table.</span></div>`
      : `<p class="data-ok">✓ WhoScored agrees with this page for all ${check.matched.filter(m => m.espn).length} players: who played, substitution minutes${check.compared.length ? ` and ${esc(check.compared.join(', ').toLowerCase())}` : ''}.</p>`;
    const cols = check.ws.columns;
    // Each team has its own tab buttons on WhoScored, so list the tabs read for each team.
    const ALL_TABS = ['Summary', 'Offensive', 'Defensive', 'Passing'];
    const teamTabs = check.ws.teams.map(t => ({ name: t.name, tabs: window.WhoScoredParse.tabsOf([...new Set(t.players.flatMap(p => Object.keys(p.stats)))]) }));
    const missingTabs = [...new Set(teamTabs.flatMap(t => ALL_TABS.filter(x => !t.tabs.includes(x))))];
    result = `
      <p class="dim small">Pasted (${pastes.length} paste${pastes.length === 1 ? '' : 's'}): ${teamTabs.map(t => `<strong>${esc(t.name)}</strong> ${esc(t.tabs.join(', ') || 'unknown tab')}`).join(' · ')}.
        Compared: who played, substitution minutes${check.compared.length ? `, ${esc(check.compared.join(', ').toLowerCase())}` : ''}.
        ${missingTabs.length ? `Not pasted yet: ${teamTabs.map(t => [t.name, ALL_TABS.filter(x => !t.tabs.includes(x))]).filter(([, m]) => m.length).map(([n, m]) => `${esc(n)} ${esc(m.join(', '))}`).join(' · ')}.
        Fouls won and offsides are on the Offensive tab, fouls committed on Defensive. Each team has its own tab buttons on WhoScored, so switch both
        teams' tabs before copying.` : ''}</p>
      ${flagsHtml}
      ${check.ws.errors.length ? `<p class="status error">${esc(check.ws.errors.join(' '))}</p>` : ''}
      <details><summary>WhoScored player stats (${check.matched.length} players)</summary>
        <div class="table-wrap-x"><table class="mkt-table num props"><thead><tr><th>Player</th><th>Position</th>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>
        ${check.matched.filter(m => m.ws.played).map(m => `<tr><th>${esc(m.ws.name)} <span class="dim">${T(m.side)}</span></th>
          <td>${esc(m.ws.pos)}${m.ws.subOn != null ? ` on ${m.ws.subOn}′` : ''}${m.ws.subOff != null ? ` off ${m.ws.subOff}′` : ''}</td>
          ${cols.map(c => `<td>${m.ws.stats[c] == null ? DASH : c === 'Rating' && typeof m.ws.stats[c] === 'number' ? m.ws.stats[c].toFixed(2) : m.ws.stats[c]}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
        ${statKey(Object.entries(WS_COLUMN_NAMES).filter(([k]) => cols.includes(k)))}</details>`;
  }
  el.innerHTML = `<div class="recap-inj"><strong>Player stats on WhoScored</strong>
    <div class="race-form">
      ${saved ? `<a class="btn-link" href="${esc(saved)}" target="_blank" rel="noopener">Open this match's player stats on WhoScored ↗</a>`
        : `<a class="btn-link" href="${esc(search)}" target="_blank" rel="noopener">Find this match on WhoScored ↗</a>`}
    </div>
    <form id="ws-form" class="race-form"><input id="ws-link" type="url" placeholder="Paste the WhoScored match link here" autocomplete="off" style="min-width:420px"
      value="${esc(saved || '')}"> <button type="submit" class="secondary">${saved ? 'Update link' : 'Save link'}</button>
      ${saved ? '<button type="button" id="ws-clear" class="secondary">Remove</button>' : ''} <span id="ws-status" class="dim"></span></form>
    <p class="hint"><strong>Open the match on WhoScored:</strong> click "Find this match on WhoScored" (it searches for ${esc(state.mk.home.name)}) and open the
      match; copy the address from your browser into the box and press Save link, so the button opens its player statistics directly next time.</p>
    <h4>Check this page against WhoScored</h4>
    <textarea id="ws-paste" rows="4" style="width:100%" placeholder="Paste a WhoScored Player Statistics tab here"></textarea>
    <div class="race-form"><button type="button" id="ws-read">${pastes.length ? 'Add this tab' : 'Check against WhoScored'}</button>
      ${pastes.length ? '<button type="button" id="ws-paste-clear" class="secondary">Remove pasted stats</button>' : ''} <span id="ws-paste-status" class="dim"></span></div>
    <p class="hint"><strong>How:</strong> on WhoScored's <em>Player Statistics</em> page for this match, pick a tab (Summary, Offensive, Defensive or Passing),
      select the whole page (Ctrl+A / Cmd+A), copy, paste it here and press the button. Each team has its own tab buttons, so switch both teams to the
      same tab before copying. Repeat for each tab you want checked; each one adds more stats.
      Every player is compared with this page (who played, substitution minutes, shots, shots on target, fouls, fouls won, offsides, assists, whichever
      the tab has) and differences are listed and marked ⚠ in the table below. Pasted stats are saved in this browser for this match.
      WhoScored's numbers come from Opta, which isn't necessarily the sportsbook's official data provider.</p>
    ${result}</div>`;
  $('ws-form').addEventListener('submit', e => {
    e.preventDefault();
    const url = whoScoredStatsUrl($('ws-link').value);
    if (!url) { $('ws-status').textContent = 'That isn\'t a WhoScored match link (it should look like https://www.whoscored.com/matches/2029112/…).'; return; }
    localStorage.setItem(wsKey(), url);
    renderWhoScored();
  });
  $('ws-clear')?.addEventListener('click', () => { localStorage.removeItem(wsKey()); renderWhoScored(); });
  $('ws-read').addEventListener('click', () => {
    const text = $('ws-paste').value;
    const r = window.WhoScoredParse.parse(text);
    if (!r.ok) { $('ws-paste-status').textContent = r.errors[0] || "Couldn't read that."; return; }
    const sides = r.teams.map(t => window.WhoScoredParse.norm(t.name));
    const mine = [state.mk.home.name, state.mk.away.name].map(window.WhoScoredParse.norm);
    if (!sides.some(n => mine.some(m => m.includes(n) || n.includes(m) || m.split(' ')[0] === n.split(' ')[0]))) {
      $('ws-paste-status').textContent = `That page is for ${r.teams.map(t => t.name).join(' v ')}, not this match.`; return;
    }
    localStorage.setItem(wsPasteKey(), JSON.stringify([...wsPastes(), text]));
    renderProps(false);
  });
  $('ws-paste-clear')?.addEventListener('click', () => { localStorage.removeItem(wsPasteKey()); renderProps(false); });
}

function statKey(items) {
  return `<ul class="stat-key">${items.map(([k, v]) => `<li><strong>${esc(k)}</strong> – ${esc(v)}</li>`).join('')}</ul>`;
}

// ---------- routing & events ----------
function route() {
  const id = new URLSearchParams(location.hash.slice(1)).get('game');
  if (id && /^\d+$/.test(id)) { openGame(id, false); return; }
  $('game-view').hidden = true;
  $('games-view').hidden = false;
  if (!state.day) showDay(etDateString(new Date()));
}
$('day-picker').addEventListener('click', e => { const b = e.target.closest('.day-chip'); if (b) showDay(b.dataset.day); });
$('games-list').addEventListener('click', e => { const c = e.target.closest('.game-card'); if (c) openGame(c.dataset.id); });
$('team-filter').addEventListener('input', renderGames);
$('link-form').addEventListener('submit', e => {
  e.preventDefault();
  const r = resolveLink($('link-input').value);
  if (r.error) { setStatus($('games-status'), r.error, true); return; }
  setStatus($('games-status'), '');
  openGame(r.id);
});
$('back-btn').addEventListener('click', () => { history.pushState(null, '', location.pathname); route(); });
$('refresh-btn').addEventListener('click', () => state.game && loadGame(state.game.id, false));
window.addEventListener('popstate', route);
route();

// ---------- auto-refresh (autorefresh.js) ----------
window.AutoRefresh?.register({
  isLive: () => (!$('game-view').hidden ? state.game?.state === 'in' : (state.listGames || []).some(g => g.state === 'in')),
  refresh: async () => {
    if (!$('game-view').hidden && state.game) return loadGame(state.game.id, false);
    delete state.days[state.day];   // the day's list is cached; fetch it again
    return showDay(state.day);
  },
});
