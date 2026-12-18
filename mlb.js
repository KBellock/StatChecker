// MLB page: games by date, market results and player props settled from MLB's official game data (statsapi.mlb.com),
// which (unlike nba.com and NHL.com) allows other websites to read it.
const API = 'https://statsapi.mlb.com/api';
const $ = id => document.getElementById(id);
const state = { date: null, dates: [], games: [], feed: null, mk: null };
const DASH = '<span class="dim">—</span>';

// Team logo with a dark-mode version; if the dark one fails, retry the regular one; if that fails, hide it.
const LOGO_FALLBACK = "if(this.previousElementSibling){this.previousElementSibling.remove();this.src=this.src}else{this.parentNode.remove()}";
function logoImg(url, dark, cls = 'logo') {
  if (!url) return '';
  return `<picture class="${cls}-pic">${dark ? `<source media="(prefers-color-scheme: dark)" srcset="${esc(dark)}">` : ''}` +
    `<img class="${cls}" src="${esc(url)}" alt="" loading="lazy" onerror="${LOGO_FALLBACK}"></picture>`;
}
// MLB's official team logos, with versions made for dark backgrounds.
const mlbLogo = (id, cls) => (id ? logoImg(`https://www.mlbstatic.com/team-logos/${id}.svg`, `https://www.mlbstatic.com/team-logos/team-cap-on-dark/${id}.svg`, cls) : '');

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
      inning: g.linescore?.currentInning, away: { id: g.teams.away.team.id, name: g.teams.away.team.name, score: g.teams.away.score }, home: { id: g.teams.home.team.id, name: g.teams.home.team.name, score: g.teams.home.score },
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
      <div class="row"><span class="team">${mlbLogo(g.away.id)}${esc(g.away.name)}</span><span>${g.state !== 'Preview' ? esc(g.away.score ?? '') : ''}</span></div>
      <div class="row"><span class="team">${mlbLogo(g.home.id)}@ ${esc(g.home.name)}</span><span>${g.state !== 'Preview' ? esc(g.home.score ?? '') : ''}</span></div>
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
  const hp = new URLSearchParams(location.hash.slice(1));
  state.sel = {};
  for (const k of ['pa', 'pf']) {
    const v = /(\d+)-(\w+)/.exec(hp.get(k) || '');
    if (v) state.sel[k] = { player: Number(v[1]), n: v[2] };
  }
  setStatus($('game-status'), 'Loading game…');
  try {
    const feed = await getJson(`${API}/v1.1/game/${encodeURIComponent(pk)}/feed/live`);
    state.feed = feed;
    state.mk = window.MLBMarkets.compute(feed);
    // MLB.com's game recap (written after the game), for injury mentions. Optional: the page works without it.
    state.recap = null;
    getJson(`${API}/v1/game/${encodeURIComponent(pk)}/content`).then(c => {
      const r = c.editorial?.recap?.mlb;
      state.recap = r ? { body: r.body || '', link: r.url || '' } : null;
      if ($('mlb-recap-inj')) $('mlb-recap-inj').innerHTML = recapBox();
    }, () => {});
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
    <div class="title">${mlbLogo(gd.teams.away.id, 'logo-lg')}${esc(gd.teams.away.name)} @ ${mlbLogo(gd.teams.home.id, 'logo-lg')}${esc(gd.teams.home.name)} &nbsp; ${m.final.a} – ${m.final.h}</div>
    <div class="meta">${date ? esc(prettyDate(date)) + ' · ' : ''}${esc(gd.status.detailedState)}${m.played !== 9 && gd.status.abstractGameState === 'Final' ? ` (${m.played} innings)` : ''}
      ${gd.venue?.name ? ` · ${esc(gd.venue.name)}` : ''}
      · <a href="https://www.mlb.com/gameday/${esc(gd.game.pk)}" target="_blank" rel="noopener">MLB.com Gameday</a>
      · <a href="https://www.mlb.com/gameday/${esc(gd.game.pk)}/final/box" target="_blank" rel="noopener">Official box score</a></div>`;
}
function renderLinescore() {
  const m = state.mk;
  const n = Math.max(m.innings.length, m.sched);
  const cell = v => (v == null ? '<span class="dim">x</span>' : v);
  const row = (t, side) => `<tr><th class="team-cell">${mlbLogo(t.id)}${esc(t.abbr)}</th>${Array.from({ length: n }, (_, i) => `<td>${cell(m.innings[i]?.[side])}</td>`).join('')}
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
    <p class="hint"><strong>Race to X:</strong> type the number, choose runs or hits and press Check: it shows which team got there first and in which
      inning. <strong>Team to score run number X:</strong> which team scored the game's Xth run (1 = the first run).</p>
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
      <p class="hint"><strong>Team</strong> shows one team's players in every table below. Greyed-out batters came off the bench (batter props need a
        starter). The plate appearance lookups are at the bottom of this section.</p>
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
    ${fairPlayHtml(keep)}
    <h3>Starting pitchers: 1st inning</h3>
    <table class="mkt-table num props"><thead><tr><th>Starter</th><th>Batters faced</th><th>Strikeouts</th><th>1+ strikeout in the 1st</th><th>Perfect start (3 batters)</th><th>Struck out the side</th></tr></thead><tbody>${fi}</tbody></table>
    ${list('Player firsts and specials', m.playerFirsts)}
    <h3 id="pa-lookup">Plate appearance lookup: batters</h3>
    <p class="dim small">Pick a batter and a plate appearance to see its result and settle plate-appearance markets (hit, reach base,
      in-play out, strikeout, walk, exact result, pitch count, first pitch).</p>
    <div class="toolbar">
      <label class="inline">Batter <select id="pa-player"></select></label>
      <label class="inline">Plate appearance <select id="pa-num"></select></label>
    </div>
    <div id="pa-body"></div>
    <h3 id="pf-lookup">Plate appearance lookup: pitchers</h3>
    <p class="dim small">Pick a pitcher and which batter faced (1st, 2nd, 3rd …) to see the result and the pitches he threw, e.g. for
      "pitches thrown against player X" markets.</p>
    <div class="toolbar">
      <label class="inline">Pitcher <select id="pf-player"></select></label>
      <label class="inline">Batter faced <select id="pf-num"></select></label>
    </div>
    <div id="pf-body"></div>`;
  setupLookup('pa');
  setupLookup('pf');
}

// ---------- Fair Play injury checks ----------
function recapBox() {
  if (!window.RecapInjuries || !state.recap) return '';
  return window.RecapInjuries.box(window.RecapInjuries.extract(state.recap.body), 'MLB.com game recap', state.recap.link);
}
function fairPlayHtml(keep) {
  const fp = state.mk.fairPlay;
  if (!fp) return '';
  const ev = e => (e ? `${e.strong ? '<strong>Injury:</strong> ' : ''}${esc(e.text)}` : '<span class="dim">No injury in the game feed</span>');
  const pit = fp.pitchers.filter(keep).map(p => `<tr><th>${esc(p.name)} <span class="dim">${esc(p.team)}</span></th><td>${p.pitches}</td><td><strong>${p.bf}</strong></td>
    <td>${esc(p.left || '—')}${p.replacedBy ? ` <span class="dim">→ ${esc(p.replacedBy)}</span>` : ''}</td><td class="wrap">${ev(p.evidence)}</td></tr>`).join('');
  const bat = fp.batters.filter(keep).map(b => `<tr><th>${esc(b.name)} <span class="dim">${esc(b.team)}</span></th><td>1</td>
    <td>${esc(b.left)} <span class="dim">→ ${esc(b.replacedBy)}</span></td><td class="wrap">${ev(b.evidence)}</td></tr>`).join('');
  const all = fp.injuries.map(i => `<li><strong>${esc(i.when)}</strong>: ${esc(i.text)}${i.delay && i.player ? ` <span class="dim">(player listed: ${esc(i.player)})</span>` : ''}</li>`).join('');
  return `<h3>Fair Play injury checks</h3>
    ${pit ? `<p class="dim small">Starting pitchers who threw a pitch and left before facing 9 batters:</p>
      <div class="table-wrap-x"><table class="mkt-table num props"><thead><tr><th>Starter</th><th>Pitches</th><th>Batters faced</th><th>Left</th><th>Injury evidence (needed for pitchers)</th></tr></thead><tbody>${pit}</tbody></table></div>`
      : '<p class="dim small">No starting pitcher left before facing 9 batters.</p>'}
    ${bat ? `<p class="dim small">Starting batters replaced after 1 plate appearance (before a 2nd):</p>
      <div class="table-wrap-x"><table class="mkt-table num props"><thead><tr><th>Batter</th><th>PA</th><th>Left</th><th>Injury evidence (not needed for batters)</th></tr></thead><tbody>${bat}</tbody></table></div>`
      : '<p class="dim small">No starting batter was replaced after just 1 plate appearance.</p>'}
    ${all ? `<p class="dim small">Injury events in the game feed: "Injury Delay" is a stoppage (the player listed is in the play and may not be the one hurt);
      "left the game due to…" is the team's announcement, often an inning or more after the injury.</p><ul class="small">${all}</ul>` : '<p class="dim small">No injury events in the game feed.</p>'}
    <div id="mlb-recap-inj">${recapBox()}</div>
    <p class="dim small">Fair Play: a pitcher who starts, throws at least 1 pitch and leaves <strong>injured</strong> before facing 9 batters (a pitcher
      taken out without an injury, such as an opener, isn't covered); a batter who starts, has 1 plate appearance and leaves <strong>for any reason</strong>
      before a 2nd (pinch-hit for, injured or ejected), so every batter listed above is covered. Props already decided stand; an Under that can no
      longer lose wins and an Over is void.</p>`;
}

// ---------- plate appearance lookups ----------
// 'pa': a batter's plate appearances. 'pf': the batters a pitcher faced. Selections are kept in the address (#…&pa=…&pf=…).
const ord = n => `${n}${['th', 'st', 'nd', 'rd'][((n % 100) - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th'}`;
const LOOKUP = {
  pa: { role: 'batter', list: m => m.batters.filter(b => b.pa > 0), count: b => `${b.pa} PA`, noun: 'plate appearance', short: 'PA' },
  pf: { role: 'pitcher', list: m => m.pitchers.filter(p => p.bf > 0), count: p => `${p.bf} BF`, noun: 'batter faced', short: 'BF' },
};
state.sel = state.sel || {};
function setupLookup(k) {
  const m = state.mk, L = LOOKUP[k];
  const team = $('props-team').value;
  $(`${k}-player`).innerHTML = [m.away, m.home].filter(t => !team || t.abbr === team).map(t =>
    `<optgroup label="${esc(t.name)}">${L.list(m).filter(x => x.team === t.abbr).map(x => `<option value="${x.id}">${esc(x.name)} (${L.count(x)})</option>`).join('')}</optgroup>`).join('');
  const saved = state.sel[k];
  if (saved && [...$(`${k}-player`).options].some(o => o.value === String(saved.player))) $(`${k}-player`).value = String(saved.player);
  $(`${k}-player`).addEventListener('change', () => { state.sel[k] = { player: Number($(`${k}-player`).value), n: '1' }; fillNumbers(k); });
  $(`${k}-num`).addEventListener('change', () => renderLookup(k));
  fillNumbers(k);
}
function entryLabel(p, L) {
  if (p.n) return `${ord(p.n)} ${L.short}`;
  if (p.relieved) return 'Relieved during';
  return 'Interrupted';
}
function fillNumbers(k) {
  const L = LOOKUP[k];
  const entries = state.mk.plateAppearances(Number($(`${k}-player`).value), L.role);
  $(`${k}-num`).innerHTML = entries.map((p, i) => `<option value="${p.n ?? `i${i}`}">${entryLabel(p, L)} — ${esc(p.when)}: ${esc(L.role === 'pitcher' ? `${p.batter}, ` : '')}${esc(p.event)}</option>`).join('');
  const saved = state.sel[k];
  const want = saved && String(saved.player) === $(`${k}-player`).value ? String(saved.n) : '1';
  if ([...$(`${k}-num`).options].some(o => o.value === want)) $(`${k}-num`).value = want;
  renderLookup(k);
}
function renderLookup(k) {
  const L = LOOKUP[k];
  const player = Number($(`${k}-player`).value);
  const entries = state.mk.plateAppearances(player, L.role);
  const key = $(`${k}-num`).value;
  const pa = key.startsWith('i') ? entries[Number(key.slice(1))] : entries.find(p => String(p.n) === key);
  const name = [...state.mk.batters, ...state.mk.pitchers].find(b => b.id === player)?.name || '';
  if (!pa) { $(`${k}-body`).innerHTML = ''; return; }
  state.sel[k] = { player, n: key };
  const params = new URLSearchParams(location.hash.slice(1));
  params.set(k, `${player}-${key}`);
  history.replaceState(null, '', `#${params}`);
  const what = pa.n ? `${ord(pa.n)} ${L.noun}` : pa.relieved ? `relieved during this plate appearance (by ${pa.nextPitcher})` : `interrupted ${L.noun}`;
  const who = L.role === 'pitcher' ? `${esc(pa.batter)} batting` : `vs ${esc(pa.pitcher)}`;
  const change = L.role === 'pitcher' && pa.entered ? `<div class="dim">Came in during this plate appearance, replacing ${esc(pa.prevPitcher)}: only his pitches are listed.</div>`
    : L.role === 'pitcher' && pa.relieved ? `<div class="dim">${esc(pa.nextPitcher)} finished this plate appearance and is charged with it; only ${esc(name)}'s pitches are listed.</div>` : '';
  $(`${k}-body`).innerHTML = `
    <div class="result-card">
      <div class="label">${esc(name)} — ${what} · ${esc(pa.when)} · ${pa.outsBefore ?? 0} out${pa.outsBefore === 1 ? '' : 's'} · ${who}</div>
      <div class="big">${esc(pa.event)}</div>
      <div class="dim">${esc(pa.description)}</div>${change}
    </div>
    <table class="mkt-table"><tbody>${pa.results.map(([a, v, note]) => `<tr><th>${esc(a)}</th><td><strong>${esc(v)}</strong></td><td class="dim">${esc(note || '')}</td></tr>`).join('')}</tbody></table>
    <h3>Pitches${L.role === 'pitcher' ? ` by ${esc(name)}` : ''}</h3>
    <table class="mkt-table num props"><thead><tr><th>#</th><th>Result</th><th>Call</th><th>Pitch</th><th>MPH</th><th>Count after</th></tr></thead><tbody>
      ${pa.pitches.map((p, i) => `<tr${p.automatic ? ' class="dim"' : ''}><td>${i + 1}</td><td><strong>${esc(p.kind)}</strong></td><td>${esc(p.desc)}${p.automatic ? ' (not counted)' : ''}</td>
        <td>${esc(p.type)}</td><td>${p.speed ? p.speed.toFixed(1) : ''}</td><td>${esc(p.count)}</td></tr>`).join('') || '<tr><td colspan="6" class="dim">No pitches (e.g. an automatic intentional walk).</td></tr>'}
    </tbody></table>
    <h3>All ${L.role === 'pitcher' ? 'batters faced' : 'plate appearances'}: ${esc(name)}</h3>
    <table class="mkt-table num props"><thead><tr><th>${L.short}</th><th>Inning</th><th>${L.role === 'pitcher' ? 'Batter' : 'Pitcher'}</th><th>Result</th><th>Pitches</th><th>RBI</th></tr></thead><tbody>
      ${entries.map((p, i) => `<tr class="${p === pa ? 'hl' : ''} ${k}-row" data-key="${p.n ?? `i${i}`}" style="cursor:pointer">
        <td>${p.n ? ord(p.n) : `<span class="dim">${p.relieved ? 'relieved' : 'interrupted'}</span>`}</td><td>${esc(p.when)}</td><td>${esc(L.role === 'pitcher' ? p.batter : p.pitcher)}</td>
        <td>${esc(p.event)}</td><td>${p.pitches.filter(x => !x.automatic).length}</td><td>${p.rbi}</td></tr>`).join('')}
    </tbody></table>
    <p class="dim small">${L.role === 'pitcher'
      ? 'Batters faced are numbered as in the box score. A plate appearance during which he was relieved is listed but not numbered (the new pitcher is charged with it); interrupted ones (the inning ended mid plate appearance) are void.'
      : 'Plate appearances are numbered as in the box score. If the inning ended during a plate appearance (a runner caught stealing or picked off), it isn\'t numbered and bets on it are void; the batter starts again next inning.'}</p>`;
  for (const tr of document.querySelectorAll(`.${k}-row`)) {
    tr.addEventListener('click', () => { $(`${k}-num`).value = tr.dataset.key; renderLookup(k); });
  }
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

// ---------- auto-refresh (autorefresh.js) ----------
window.AutoRefresh?.register({
  isLive: () => (!$('game-view').hidden ? state.feed?.gameData?.status?.abstractGameState === 'Live' : (state.games || []).some(g => g.state === 'Live')),
  refresh: () => (!$('game-view').hidden && state.feed ? loadGame(state.feed.gameData.game.pk) : loadDay(state.date)),
});

// ---------- squad bets (squad.js) ----------
if (window.SquadCheck && $('squad')) {
  window.SquadCheck.mount($('squad'), {
    league: 'MLB', scope: 'date', officialName: 'MLB.com box score', defaultDate: () => state.date || new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()),
    example: 'Separate players with commas, e.g. Aaron Judge, Shohei Ohtani, and Kyle Schwarber (or one per line)',
    stats: [['h', 'Hits'], ['r', 'Runs'], ['rbi', 'RBIs'], ['hrr', 'Hits + runs + RBIs'], ['tb', 'Total bases'], ['hr', 'Home runs'], ['bb', 'Walks'], ['sb', 'Stolen bases'],
      ['k', 'Batter strikeouts'], ['pk', 'Pitcher strikeouts'], ['outs', 'Pitching outs'], ['ha', 'Hits allowed'], ['er', 'Earned runs allowed']].map(([key, label]) => ({ key, label })),
    load: async date => {
      const sch = await getJson(`${API}/v1/schedule?sportId=1&date=${date}`);
      const gs = (sch.dates?.[0]?.games || []).filter(g => g.status?.abstractGameState !== 'Preview');
      const boxes = await window.SquadCheck.fetchAll(gs.map(g => `${API}/v1/game/${g.gamePk}/boxscore`), getJson);
      const players = [], games = [];
      gs.forEach((g, i) => {
        const b = boxes[i];
        if (!b) return;
        const st = g.status.abstractGameState === 'Final' ? 'post' : 'in';
        const label = `${b.teams.away.team.abbreviation} @ ${b.teams.home.team.abbreviation}${g.doubleHeader !== 'N' ? ` (game ${g.gameNumber})` : ''}`;
        games.push({ label, state: st });
        const links = [{ label: 'Official box score', url: `https://www.mlb.com/gameday/${g.gamePk}/final/box` },
          { label: 'Game page', url: `${location.pathname}#game=${g.gamePk}` }];
        for (const side of ['away', 'home']) {
          const t = b.teams[side];
          for (const p of Object.values(t.players || {})) {
            const bt = p.stats?.batting || {}, pt = p.stats?.pitching || {};
            const played = (bt.gamesPlayed || 0) > 0 || (pt.gamesPlayed || 0) > 0;
            const h = bt.hits || 0, r = bt.runs || 0, rbi = bt.rbi || 0;
            const tb = bt.totalBases ?? (h + (bt.doubles || 0) + 2 * (bt.triples || 0) + 3 * (bt.homeRuns || 0));
            players.push({ name: p.person.fullName, team: t.team.abbreviation, game: label, gameState: st, start: g.gameDate, played, links, reason: played ? '' : 'on the roster, didn\'t appear',
              stats: { h, r, rbi, hrr: h + r + rbi, tb, hr: bt.homeRuns || 0, bb: bt.baseOnBalls || 0, sb: bt.stolenBases || 0, k: bt.strikeOuts || 0,
                pk: pt.strikeOuts || 0, outs: pt.outs || 0, ha: pt.hits || 0, er: pt.earnedRuns || 0 } });
          }
        }
      });
      return { players, games };
    },
  });
}
