// NBA Field Goal Checker
// Uses ESPN's public feeds, which (unlike nba.com's) allow browser access from other websites.
// Shared by the NBA and NCAA basketball pages: each page can set window.HOOPS; the defaults are the NBA page's.
const HOOPS = Object.assign({
  api: 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba',
  espnPath: 'nba',              // espn.com/<path>/playbyplay/_/gameId/…
  scoreboardParams: '',         // e.g. '&groups=50&limit=500' for all Division I college games
  daysBack: 14,                 // game list: today and this many days before
  regPeriods: 4,                // 4 quarters (NBA) or 2 halves (men's college)
  squads: true,                 // squad bets box on the game list (the NBA page has the box; NCAA basketball doesn't)
  periodMinutes: 12,            // length of a regulation period
  nbaLinks: true,               // accept nba.com game links and link the NBA's official game book
  linkExample: 'https://www.nba.com/game/phx-vs-hou-0022601205',
}, window.HOOPS || {});

const API = HOOPS.api;
const DAYS_BACK = HOOPS.daysBack;
const LINK_SEARCH_DAYS = 45; // how far back to look for a pasted nba.com link's game

// nba.com team codes that differ from ESPN's
const NBA_TO_ESPN = { WAS: 'WSH', NYK: 'NY', GSW: 'GS', NOP: 'NO', SAS: 'SA', UTA: 'UTAH' };

const ESPN_TO_NBA = Object.fromEntries(Object.entries(NBA_TO_ESPN).map(([nba, espn]) => [espn, nba]));

// The NBA's official game book (PDF), e.g. https://statsdmz.nba.com/pdfs/20261206/20261206_PHXHOU_book.pdf
// (game date in US Eastern time, then NBA team codes away + home). Posted after the game.
function gameBookUrl(g) {
  if (!HOOPS.nbaLinks || !g?.date || !g.away || !g.home) return null;
  const d = g.date.replaceAll('-', '');
  const code = t => ESPN_TO_NBA[t.tricode] || t.tricode;
  return `https://statsdmz.nba.com/pdfs/${d}/${d}_${code(g.away)}${code(g.home)}_book.pdf`;
}

const $ = id => document.getElementById(id);

// ---------- official game book check (data/nba-checks.json) ----------
// A scheduled job (scripts/check-nba-gamebooks.mjs) compares each finished NBA game's official game book with ESPN's
// numbers: every player's full-game, half and quarter stats, the score by period and every scoring play's clock.
let gbChecks = null;
function loadGbChecks(fresh = false) {
  if (!HOOPS.nbaLinks) return Promise.resolve({});
  if (!gbChecks || fresh) gbChecks = fetch('data/nba-checks.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : {})).catch(() => ({}));
  return gbChecks;
}
const GB_STAT = { pts: 'PTS', reb: 'REB', ast: 'AST', fg3: '3PM', stl: 'STL', blk: 'BLK', to: 'TO', fgm: 'FGM', fga: 'FGA', tpa: '3PA',
  ftm: 'FTM', fta: 'FTA', pf: 'PF', oreb: 'OREB', dreb: 'DREB', played: 'played' };
const GB_PER = { GAME: 'Full game', H1: '1st half', H2: '2nd half', Q1: 'Q1', Q2: 'Q2', Q3: 'Q3', Q4: 'Q4' };
// One player's differences as text, e.g. "Full game PTS 20 (ESPN) vs 21 (official)".
function gbPlayerDiffs(c, name) {
  return (c?.players || []).filter(d => d.player === name)
    .map(d => d.stat === 'played' ? `in ESPN's box score but not the official one` : `${GB_PER[d.period] || d.period} ${GB_STAT[d.stat] || d.stat} ${d.espn} (ESPN) vs ${d.book} (official)`);
}
function gbCheckHtml(c, g) {
  const link = `<a href="${esc(c?.book || gameBookUrl(g))}" target="_blank" rel="noopener">official game book</a>`;
  if (!c || c.status === 'waiting' || c.status === 'error') {
    const recent = g.date && (Date.now() - new Date(g.date + 'T12:00:00Z')) / 864e5 < 4;
    return recent ? `<p class="dim small">Automatic check against the ${link}: not done yet. The game book is posted a while after the game and
      checked every two hours, so it can take until the next morning. Reload the page later to see it.</p>` : '';
  }
  const n = c.counts || {};
  // Results from the first version of the check lined scoring plays up by score, so one late-corrected ESPN play made
  // every later play look different: leave those out until the scheduled job checks the game again.
  const v1 = !c.version;
  const plays = v1 ? [] : c.plays || [], scores = v1 ? [] : c.scores || [];
  const pending = v1 && (c.plays || []).length ? ' <span class="dim">(scoring plays: being checked again with an improved comparison)</span>' : '';
  if (c.status === 'match' || (!c.periods.length && !c.players.length && !plays.length && !scores.length)) {
    return `<p class="data-ok">✓ Matches the NBA's ${link}: every player's full-game, half and quarter stats (${n.lines} player lines)${v1 ? ''
      : `, the score by period and all ${n.plays} scoring plays with their game clocks`}.${pending}</p>`;
  }
  const byPlayer = {};
  for (const d of c.players) (byPlayer[`${d.player}|${d.team}`] ??= []).push(d);
  const pt = d => `${esc(d.team)} ${d.pts}-pt`;
  const items = [
    ...c.periods.map(d => `<li>Score by period, ${esc(d.team)}: ESPN ${esc(d.espn)} vs <strong>${esc(d.book)}</strong> official</li>`),
    ...Object.entries(byPlayer).map(([k, ds]) => { const [name, team] = k.split('|'); return `<li>${esc(name)} <span class="dim">${esc(team)}</span>: ${ds.map(d => d.stat === 'played'
      ? 'in ESPN\'s box score but not listed in the official one' : `${esc(GB_PER[d.period] || d.period)} ${esc(GB_STAT[d.stat] || d.stat)} ${esc(d.espn)} (ESPN) vs <strong>${esc(d.book)}</strong> official`).join('; ')}</li>`; }),
    ...plays.map(d => `<li>${esc(d.period)} ${pt(d)} score: ${d.espn == null ? `at <strong>${esc(d.book)}</strong> in the official play-by-play, <strong>not in ESPN's</strong>`
      : d.book == null ? `at ${esc(d.espn)} in ESPN's play-by-play, <strong>not in the official one</strong>`
      : `ESPN clock ${esc(d.espn)} vs <strong>${esc(d.book)}</strong> official`} <span class="dim">${esc(d.text || '')}</span></li>`),
    ...scores.map(d => `<li>Running score on this page differs from the official one from ${esc(d.from)} to ${esc(d.to)} (${d.n} scoring play${d.n === 1 ? '' : 's'}):
      ${esc(d.teams)} (e.g. ${esc(d.espn)} here vs <strong>${esc(d.book)}</strong> official, away–home). Check race to X and point X markets in that stretch.</li>`),
  ];
  return `<div class="data-warn"><strong>ESPN's numbers differ from the NBA's ${link} in ${items.length} place${items.length === 1 ? '' : 's'}.</strong>
    Settle these on the official numbers; everything else matches (${n.lines} player lines${v1 ? '' : `, ${n.plays} scoring plays`} checked).${pending}
    <ul>${items.join('')}</ul><span class="dim">Usually an official stat correction ESPN hasn't picked up yet, or a play logged differently.
    Quarter and half numbers on this page come from ESPN's play-by-play.</span></div>`;
}
async function renderGbCheck() {
  const el = $('gb-check'); if (!el) return;
  const g = state.game;
  if (!HOOPS.nbaLinks || g?.state !== 'post') { el.innerHTML = ''; return; }
  const c = (await loadGbChecks())[g.id];
  if (state.game?.id === g.id) el.innerHTML = gbCheckHtml(c, g);
}

// If the dark-mode logo doesn't exist, retry with the regular one; if that fails too, hide the logo.
const LOGO_FALLBACK = "if(this.previousElementSibling){this.previousElementSibling.remove();this.src=this.src}else{this.parentNode.remove()}";
// Team logo from ESPN, with ESPN's dark-mode version when the computer is in dark mode. Hidden if it fails to load.
function logoImg(url, cls = 'logo') {
  if (!url) return '';
  const dark = url.replace('/500/', '/500-dark/').replace('/scoreboard/', '/');
  return `<picture class="${cls}-pic"><source media="(prefers-color-scheme: dark)" srcset="${esc(dark)}">` +
    `<img class="${cls}" src="${esc(url)}" alt="" loading="lazy" onerror="${LOGO_FALLBACK}"></picture>`;
}
const teamLogo = tricode => logoImg([state.game?.away, state.game?.home].find(t => t?.tricode === tricode)?.logo);

const state = {
  games: [],          // recent games {id, date, state, statusText, away, home}
  gamesLoaded: null,  // promise for the game list
  game: null,         // selected game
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

function periodText(p) {
  const reg = HOOPS.regPeriods;
  if (p <= reg) return reg === 2 ? `${p === 1 ? '1st' : '2nd'} Half` : `Q${p}`;
  return p === reg + 1 ? 'OT' : `${p - reg}OT`;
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

function gameFromEvent(ev) {
  const comp = ev.competitions[0];
  const team = ha => {
    const c = comp.competitors.find(x => x.homeAway === ha);
    return { id: c.team.id, tricode: c.team.abbreviation, name: c.team.displayName, score: c.score, logo: c.team.logo };
  };
  return {
    id: ev.id,
    date: etDateString(new Date(ev.date)),
    time: ev.date,
    state: ev.status.type.state,          // pre | in | post
    statusText: ev.status.type.shortDetail,
    away: team('away'),
    home: team('home'),
  };
}

async function gamesOnDays(daysAgoFrom, daysAgoTo) {
  const dates = [];
  for (let i = daysAgoFrom; i <= daysAgoTo; i++) {
    dates.push(etDateString(new Date(Date.now() - i * 864e5)).replaceAll('-', ''));
  }
  const days = await Promise.all(dates.map(d =>
    getJson(`${API}/scoreboard?dates=${d}${HOOPS.scoreboardParams}`).then(r => r.events || [], () => [])));
  return days.flat().map(gameFromEvent);
}

async function loadGames() {
  const status = $('games-status');
  try {
    const games = await gamesOnDays(0, DAYS_BACK);
    const seen = new Set();
    state.games = games.filter(g => !seen.has(g.id) && seen.add(g.id))
      .sort((a, b) => b.date.localeCompare(a.date) || a.time.localeCompare(b.time));
    setStatus(status, state.games.length ? '' : `Couldn't load any games for the last ${DAYS_BACK} days. You can still paste a game link above.`, !state.games.length);
    renderGames();
  } catch (e) {
    setStatus(status, `Couldn't load games (${e.message}). You can still paste a game link above.`, true);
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
      const showScore = g.state !== 'pre';
      html.push(`
        <button class="game-card" data-id="${esc(g.id)}">
          <div class="row"><span class="team">${logoImg(g.away.logo)}${esc(g.away.tricode)}</span><span>${showScore ? esc(g.away.score) : ''}</span></div>
          <div class="row"><span class="team">${logoImg(g.home.logo)}@ ${esc(g.home.tricode)}</span><span>${showScore ? esc(g.home.score) : ''}</span></div>
          <div class="meta">${esc(g.statusText)}</div>
        </button>`);
    }
    html.push('</div></div>');
  }
  $('games-list').innerHTML = html.join('') ||
    (state.games.length ? '<p class="status">No games match that filter.</p>' : '');
}

// ---------- pasted links ----------
// ESPN: …/gameId/401937096   nba.com: …/game/phx-vs-hou-0022601205
async function resolveLink(text) {
  const espn = /gameId[/=](\d+)/.exec(text) || /^\s*(\d{9})\s*$/.exec(text);
  // NCAA basketball: a men's link on the women's page (or the other way round) switches over and opens the game.
  const which = HOOPS.genderSwitch && /\b(mens|womens)-college-basketball\b/.exec(text);
  if (which && espn && which[0] !== HOOPS.espnPath) {
    localStorage.setItem('ncaab-g', which[1] === 'womens' ? 'w' : 'm');
    location.href = `${location.pathname}?g=${which[1] === 'womens' ? 'w' : 'm'}#game=${espn[1]}`;
    return { switching: true };
  }
  if (espn) return { id: espn[1] };

  const nba = HOOPS.nbaLinks && /game\/([a-z]{2,4})-vs-([a-z]{2,4})-(\d{10})/i.exec(text);
  if (!nba) return { error: `Couldn't read that link. Paste a link like ${HOOPS.linkExample}` };
  const codes = [nba[1], nba[2]].map(c => NBA_TO_ESPN[c.toUpperCase()] || c.toUpperCase());
  const isMatch = g => codes.includes(g.away.tricode) && codes.includes(g.home.tricode);

  // nba.com game IDs don't include the date, so look for the most recent game between the two teams.
  await state.gamesLoaded;
  let matches = state.games.filter(isMatch);
  for (let from = DAYS_BACK + 1; !matches.length && from <= LINK_SEARCH_DAYS; from += 8) {
    matches = (await gamesOnDays(from, from + 7)).filter(isMatch);
  }
  matches.sort((a, b) => b.time.localeCompare(a.time));
  const played = matches.filter(g => g.state !== 'pre');
  const pick = played[0] || matches[0];
  if (!pick) return { error: `Couldn't find a ${codes.join(' vs ')} game in the last ${LINK_SEARCH_DAYS} days.` };
  return { id: pick.id, note: `Showing the most recent ${pick.away.tricode} @ ${pick.home.tricode} game (${prettyDate(pick.date)}).` };
}

// ---------- selected game ----------

async function openGame(gameId, fgNumber, push = true, note = '') {
  const hash = `#game=${gameId}${fgNumber ? `&fg=${fgNumber}` : ''}`;
  if (push && location.hash !== hash) history.pushState(null, '', hash);
  $('games-view').hidden = true;
  $('game-view').hidden = false;
  $('result').innerHTML = '';
  $('fg-rows').innerHTML = '';
  $('game-header').innerHTML = '';
  state.game = { id: gameId };
  state.made = [];

  if (fgNumber) $('fg-input').value = fgNumber;
  await loadPlayByPlay(gameId, true);
  if (note) $('game-header').insertAdjacentHTML('beforeend', `<div class="meta">${esc(note)}</div>`);
  if (fgNumber) showResult();
  $('fg-input').focus();
}

function renderGameHeader() {
  const g = state.game;
  const score = g.state !== 'pre' ? `${g.away.score} – ${g.home.score}` : '';
  $('game-header').innerHTML = `
    <div class="title">${logoImg(g.away.logo, 'logo-lg')}${esc(g.away.name)} @ ${logoImg(g.home.logo, 'logo-lg')}${esc(g.home.name)} ${score ? '&nbsp; ' + esc(score) : ''}</div>
    <div class="meta">${g.date ? esc(prettyDate(g.date)) + ' · ' : ''}${esc(g.statusText || '')}
      · <a href="https://www.espn.com/${HOOPS.espnPath}/playbyplay/_/gameId/${esc(g.id)}" target="_blank" rel="noopener">ESPN play-by-play</a>
      ${!HOOPS.nbaLinks ? '' : `· ${g.state === 'post'
        ? `<a href="${esc(gameBookUrl(g))}" target="_blank" rel="noopener">Official game book (PDF)</a>`
        : '<span class="dim">Official game book posted after the game</span>'}`}</div>`;
}

function renderScopeOptions() {
  const g = state.game;
  const sel = $('scope-select');
  const prev = sel.value;
  sel.innerHTML = `<option value="">Both teams (game total)</option>
    <option value="${esc(g.away.tricode)}">${esc(g.away.tricode)} only</option>
    <option value="${esc(g.home.tricode)}">${esc(g.home.tricode)} only</option>`;
  if ([g.away.tricode, g.home.tricode].includes(prev)) sel.value = prev;
}

async function loadPlayByPlay(gameId, firstLoad = false) {
  const status = $('game-status');
  setStatus(status, 'Loading play-by-play…');
  try {
    const data = await getJson(`${API}/summary?event=${encodeURIComponent(gameId)}`);
    state.recap = data.article?.story || '';
    state.raw = data;
    const comp = data.header.competitions[0];
    const team = ha => {
      const c = comp.competitors.find(x => x.homeAway === ha);
      return { id: c.team.id, tricode: c.team.abbreviation, name: c.team.displayName, score: c.score,
        logo: (c.team.logos || []).find(l => (l.rel || []).includes('default'))?.href || c.team.logos?.[0]?.href };
    };
    state.game = {
      id: gameId,
      date: comp.date ? etDateString(new Date(comp.date)) : '',
      state: comp.status?.type?.state,
      statusText: comp.status?.type?.shortDetail,
      away: team('away'),
      home: team('home'),
    };
    renderGameHeader();
    if (firstLoad) renderScopeOptions();
    renderGbCheck();

    const tricodeById = { [state.game.away.id]: state.game.away.tricode, [state.game.home.id]: state.game.home.tricode };
    const nameById = {};
    for (const t of data.boxscore?.players || []) {
      for (const s of t.statistics || []) for (const a of s.athletes || []) nameById[a.athlete.id] = a.athlete.displayName;
    }

    // ESPN's list is in game order; sorting by sequenceNumber would move plays corrected after the game to the end
    // (and renumber every field goal after them).
    const plays = [...(data.plays || [])];
    // Running score from each play's points (ESPN's own score field can leave out a play corrected after the game).
    const runScore = new Map();
    {
      let ra = 0, rh = 0;
      for (const p of plays) {
        if (!p.scoringPlay || !(Number(p.scoreValue) > 0) || !tricodeById[p.team?.id]) continue;
        if (p.team.id === state.game.away.id) ra += Number(p.scoreValue); else rh += Number(p.scoreValue);
        runScore.set(p, { a: ra, h: rh });
      }
    }
    state.made = plays
      .filter(p => p.shootingPlay && p.scoringPlay && !/free ?throw/i.test(`${p.type?.text || ''} ${p.text || ''}`))
      .map(p => ({
        period: p.period?.number,
        clock: p.clock?.displayValue,
        team: tricodeById[p.team?.id] || '',
        player: nameById[p.participants?.[0]?.athlete?.id] || (/^(.+?) makes /.exec(p.text || '')?.[1] ?? ''),
        points: p.scoreValue === 3 ? 3 : 2,
        desc: p.text,
        scoreAway: runScore.get(p)?.a ?? p.awayScore,
        scoreHome: runScore.get(p)?.h ?? p.homeScore,
      }));

    // Every scoring play (field goals and free throws) for lightning markets, with the clock in seconds.
    state.scoring = plays.filter(p => p.scoringPlay && Number(p.scoreValue) > 0).map(p => ({
      period: p.period?.number, clock: p.clock?.displayValue, sec: clockSecs(p.clock?.displayValue),
      team: tricodeById[p.team?.id] || '', points: Number(p.scoreValue), three: Number(p.scoreValue) === 3 && !/free ?throw/i.test(`${p.type?.text || ''} ${p.text || ''}`),
      ft: /free ?throw/i.test(`${p.type?.text || ''} ${p.text || ''}`), desc: p.text || '',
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
      ? `${state.made.length} made field goals${state.game.state === 'post' ? '' : ' so far'} (${counts}).`
      : state.game.state === 'pre' ? `This game hasn't started yet (${state.game.statusText}).` : 'No made field goals yet.');
    renderTable();
    try {
      state.mk = window.NBAMarkets ? window.NBAMarkets.compute(data, { regPeriods: HOOPS.regPeriods, periodMinutes: HOOPS.periodMinutes }) : null;
    } catch (err) {
      console.error(err);
      state.mk = null;
    }
    renderMarkets(firstLoad);
    renderLightning(firstLoad);
    renderNbaFairPlay();
  } catch (e) {
    state.made = [];
    renderTable();
    setStatus(status, `Couldn't load play-by-play (${e.message}).`, true);
  }
}

function scopedList() {
  const scope = $('scope-select').value;
  return scope ? state.made.filter(fg => fg.team === scope) : state.made;
}

function renderTable(highlight) {
  state.hl = highlight;
  const scope = $('scope-select').value;
  const rows = scopedList().map(fg => {
    const num = scope ? fg.teamN : fg.n;
    const cls = fg.points === 3 ? 'three' : 'two';
    return `<tr class="${fg === highlight ? 'hl' : ''}" ${fg === highlight ? 'id="hl-row"' : ''}>
      <td><strong>${num}</strong></td>
      <td>${periodText(fg.period)}</td>
      <td>${esc(fg.clock)}</td>
      <td class="team-cell">${teamLogo(fg.team)}${esc(fg.team)}</td>
      <td><span class="pill ${cls}">${fg.points}PT</span></td>
      <td>${esc(fg.player)}</td>
      <td class="play">${esc(fg.desc)}</td>
      <td>${esc(fg.scoreAway)}–${esc(fg.scoreHome)}</td>
    </tr>`;
  });
  // "Latest first": most recent field goal at the top (numbers stay the game order).
  if ($('fg-latest')?.checked) rows.reverse();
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
  const scoreLine = g.away
    ? `${esc(g.away.tricode)} ${esc(fg.scoreAway)} – ${esc(g.home.tricode)} ${esc(fg.scoreHome)}`
    : `${esc(fg.scoreAway)} – ${esc(fg.scoreHome)}`;

  out.innerHTML = `
    <div class="result-card ${cls}">
      <div class="label">${ordinal(n)} made field goal${scope ? ' by ' + esc(scope) : ' of the game'}</div>
      <div class="big">${fg.points === 3 ? '3-POINTER' : '2-POINTER'}</div>
      <dl>
        <dt>Player</dt><dd>${teamLogo(fg.team)}${esc(fg.player)} (${esc(fg.team)})</dd>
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
  if (state.game?.id) history.replaceState(null, '', `#game=${state.game.id}${n ? `&fg=${n}` : ''}`);
}

// ---------- market results & player props ----------

const DASH = '<span class="dim">—</span>';

function renderMarkets(firstLoad) {
  const el = $('markets'), pel = $('props');
  const m = state.mk;
  if (!m) { el.innerHTML = ''; pel.innerHTML = ''; return; }
  const list = (title, rows) => `
    <h3>${esc(title)}</h3>
    <table class="mkt-table"><tbody>${rows.map(([k, v, note]) => `
      <tr><th>${esc(k)}</th><td><strong>${esc(v)}</strong></td><td class="dim">${esc(note || '')}</td></tr>`).join('')}</tbody></table>`;
  const per = m.periods.map(p => `
      <tr${p.ot ? ' class="dim"' : ''}><th>${esc(p.label)}</th><td>${p.a}</td><td>${p.h}</td><td>${p.total}</td>
        <td><strong>${esc(p.winner)}</strong>${p.winner !== 'Tie' ? ` by ${p.margin}` : ''}</td></tr>`).join('');
  const raceOpts = Object.entries(m.RACE_PERIODS).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('');
  const quickX = [10, 20, 30, 50, 100];
  const quick = quickX.map(x => { const r = m.race(x); return `<td><strong>${esc(r.winner)}</strong></td>`; }).join('');

  el.innerHTML = `
    <h2>Market results</h2>
    <p class="dim">Settled from ESPN's play-by-play and box score using the sportsbook's basketball house rules. Always confirm
      against the official result before grading anything.</p>
    ${m.rows.notes.map(n => `<p class="status error">${esc(n)}</p>`).join('')}
    <h3>Score by period <span class="dim">(moneyline, spread, totals and team totals for any period)</span></h3>
    <table class="mkt-table num"><thead><tr><th></th><th>${esc(m.away.abbr)}</th><th>${esc(m.home.abbr)}</th><th>Total</th><th>Result</th></tr></thead>
      <tbody>${per}</tbody></table>
    <p class="dim small">${HOOPS.regPeriods === 4 ? 'Quarters (including the 4th) and the 1st half exclude overtime' : 'The 1st half and regulation exclude overtime'}; the 2nd half and full game include it.</p>
    ${list('Game result', m.rows.game)}
    ${list('Scoring', m.rows.scoring)}
    <h3>Race to X points</h3>
    <table class="mkt-table num"><thead><tr><th>Game</th>${quickX.map(x => `<th>${x}</th>`).join('')}</tr></thead>
      <tbody><tr><th>First to reach</th>${quick}</tr></tbody></table>
    <form id="race-form" class="race-form">
      Race to <input id="race-x" type="number" min="1" value="20"> points in <select id="race-period">${raceOpts}</select>
      <button type="submit" class="secondary">Check</button> <span id="race-result"></span>
    </form>
    <p class="hint"><strong>Race to X points:</strong> type the points (e.g. 20), pick the period the market is for and press Check: it shows which team
      got there first and when. "Neither team" means no team reached it in that period.</p>
    <form id="xth-form" class="race-form">
      Team to score point number <input id="xth-x" type="number" min="1" value="100">
      <button type="submit" class="secondary">Check</button> <span id="xth-result"></span>
    </form>
    <p class="hint"><strong>Team to score point X:</strong> which team scored the game's Xth point (both teams' points added together). Free throws count
      one point at a time, so a 3-pointer from 98 to 101 scores the 100th point.</p>
    ${list('Firsts', m.firstRows)}`;

  $('race-form').addEventListener('submit', e => {
    e.preventDefault();
    const x = parseInt($('race-x').value, 10); if (!x) return;
    const r = m.race(x, $('race-period').value);
    const t = Object.entries(r.reached).map(([team, v]) => `${esc(team)} at ${esc(v.when)} (${v.min.toFixed(1)} min)`).join(' · ');
    $('race-result').innerHTML = `<strong>${esc(r.winner === 'Neither' ? 'Neither team' : r.winner)}</strong>${t ? ` <span class="dim">${t}</span>` : ''}`;
  });
  $('xth-form').addEventListener('submit', e => {
    e.preventDefault();
    const x = parseInt($('xth-x').value, 10); if (!x) return;
    const r = m.xthPoint(x);
    $('xth-result').innerHTML = r ? `<strong>${esc(r.team)}</strong> <span class="dim">${esc(r.when)}: ${esc(r.text)}</span>` : '<strong>Not reached</strong>';
  });

  if (firstLoad || !$('props-period')) {
    pel.innerHTML = `
      <h2>Player props</h2>
      <p class="dim">Full-game numbers are ESPN's box score; quarter and half numbers are added up from the play-by-play.
        ${HOOPS.regPeriods === 4 ? '4th quarter and 2nd half' : '2nd half'} player props exclude overtime.
        ${!HOOPS.nbaLinks ? '' : `Props settle on the official stats: for close lines check the
        ${state.game?.state === 'post' ? `<a href="${esc(gameBookUrl(state.game))}" target="_blank" rel="noopener">official game book</a>` : 'official game book (posted after the game)'}.`}</p>
      <div class="toolbar">
        <label class="inline">Team <select id="props-team"><option value="">Both teams</option>
          <option>${esc(m.away.abbr)}</option><option>${esc(m.home.abbr)}</option></select></label>
        <label class="inline">Period <select id="props-period">${m.propPeriods.map(p => `<option value="${p.key}">${esc(p.label)}</option>`).join('')}</select></label>
      </div>
      <p class="hint"><strong>Team</strong> shows one team's players. <strong>Period</strong> picks the stretch the prop is for (full game, a half or a
        quarter). Players are sorted by points; the key under the table explains each column.</p>
      <div id="props-body"></div>`;
    $('props-team').addEventListener('change', renderProps);
    $('props-period').addEventListener('change', renderProps);
  }
  renderProps();
}

function renderProps() {
  const m = state.mk; if (!m) return;
  const team = $('props-team').value, period = $('props-period').value, game = period === 'GAME';
  const all = m.players(period).filter(p => !team || p.team === team);
  // Period props need the player on the court in that period (at least 1 second): from the substitutions (nba-markets.js).
  const useCourt = !game && m.court?.reliable;
  const played = all.filter(p => p.played && (!useCourt || p.inPeriod || !p.courtSure)), dnp = all.filter(p => !p.played);
  const satOut = useCourt ? all.filter(p => p.played && !p.inPeriod && p.courtSure) : [];
  const unsure = useCourt ? played.filter(p => !p.courtSure) : [];
  const mmss = x => `${Math.floor(x / 60)}:${String(Math.round(x % 60)).padStart(2, '0')}`;
  const yes = b => (b ? '<strong>Yes</strong>' : '<span class="dim">No</span>');
  const pc = v => (v == null ? DASH : `${v}%`);
  const rows = played.map(p => `<tr>
      <th>${esc(p.name)} <span class="dim">${esc(p.team)}${p.starter && game ? ' · S' : ''}</span></th>
      ${game ? `<td>${esc(p.min)}</td>` : useCourt ? `<td>${p.courtSure ? mmss(p.perSec) : '<span class="peak-unsure" title="ESPN\'s substitutions for this player don\'t add up to the box score minutes: check the official game book">?</span>'}</td>` : ''}<td><strong>${p.pts}</strong></td><td>${p.reb}</td><td>${p.ast}</td><td>${p.fg3}</td>
      <td>${p.stl}</td><td>${p.blk}</td><td>${p.to}</td>${game ? `<td>${p.pf}</td>` : ''}
      <td>${p.pr}</td><td>${p.pa}</td><td>${p.ra}</td><td>${p.pra}</td><td>${p.sb}</td>
      <td>${p.td ? '<strong>TD</strong>' : p.dd ? '<strong>DD</strong>' : DASH}</td><td>${yes(p.allSix)}</td>
      <td>${p.fgm}/${p.fga} ${p.fga ? `<span class="dim">${pc(p.pct.fg)}</span>` : ''}</td>
      <td>${p.fg3}/${p.tpa} ${p.tpa ? `<span class="dim">${pc(p.pct.fg3)}</span>` : ''}</td>
      <td>${p.ftm}/${p.fta} ${p.fta ? `<span class="dim">${pc(p.pct.ft)}</span>` : ''}</td></tr>`).join('');
  const head = ['Player', ...(game || useCourt ? ['MIN'] : []), 'PTS', 'REB', 'AST', '3PM', 'STL', 'BLK', 'TO', ...(game ? ['PF'] : []),
    'P+R', 'P+A', 'R+A', 'P+R+A', 'S+B', 'DD / TD', '1+ all six', 'FG', '3PT', 'FT'];
  const per = m.propPeriods.find(p => p.key === period);
  $('props-body').innerHTML = `
    <div class="table-wrap-x"><table class="mkt-table num props"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody></table></div>
    ${statKey([
      ...(game ? [['S', 'starter (next to the team)'], ['MIN', 'minutes played']] : []),
      ['PTS', 'points'], ['REB', 'rebounds'], ['AST', 'assists'], ['3PM', 'three-pointers made'], ['STL', 'steals'], ['BLK', 'blocks'],
      ['TO', 'turnovers'], ...(game ? [['PF', 'personal fouls (technicals excluded)']] : []),
      ['P+R', 'points + rebounds'], ['P+A', 'points + assists'], ['R+A', 'rebounds + assists'], ['P+R+A', 'points + rebounds + assists'],
      ['S+B', 'steals + blocks'], ['DD / TD', 'double-double / triple-double (points, rebounds, assists, steals, blocks)'],
      ['1+ all six', 'at least 1 point, rebound, assist, block, steal and turnover'],
      ['FG', 'field goals made/attempted'], ['3PT', 'three-pointers made/attempted'], ['FT', 'free throws made/attempted (percentages to two decimals)'],
    ])}
    ${game ? '' : `<p class="dim small">${esc(per.label)} numbers are from the play-by-play.${useCourt ? ` MIN is time on the court in the ${esc(per.label.replace(/\s*\(.*\)/, '').toLowerCase())},
      from ESPN's substitutions. A player who was on the court for at least 1 second has action even with no stats (a 0 for Overs).` : ''}</p>
      ${satOut.length ? `<p class="dim small"><strong>Didn't play in the ${esc(per.label.replace(/\s*\(.*\)/, '').toLowerCase())} (props for this period void):</strong> ${satOut.map(p => `${esc(p.name)} (${esc(p.team)})`).join(', ')}</p>` : ''}
      ${unsure.length ? `<p class="dim small"><span class="peak-unsure">?</span> ${unsure.map(p => esc(p.name)).join(', ')}: ESPN's substitutions don't add up for ${unsure.length === 1 ? 'this player' : 'these players'}, so whether they were on the court in this period isn't certain. Check the official game book (it lists minutes for each quarter).</p>` : ''}
      ${!game && !useCourt && m.court ? '<p class="dim small">This game\'s feed has no usable substitutions, so it can\'t show who was on the court in the period: players with no stats may not have played in it (props void). Check the official box score.</p>' : ''}`}
    ${game ? `${window.RecapInjuries ? window.RecapInjuries.box(window.RecapInjuries.extract(state.recap), 'ESPN game recap') : ''}` : ''}
    ${dnp.length && game ? `<p class="dim small"><strong>Did not play (props void):</strong> ${dnp.map(p => `${esc(p.name)} (${esc(p.team)}${p.reason ? `, ${esc(p.reason.toLowerCase())}` : ''})`).join(', ')}</p>` : ''}
    <h3>Most … ${game ? '' : `<span class="dim">(${esc(per.label)})</span>`}</h3>
    <table class="mkt-table"><tbody>${m.leaders(period, team).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>
    <p class="dim small">${team ? `${esc(team)} players only.` : 'Both teams.'} Ties win for each tied player (Top Points Scorer uses dead heat).</p>`;
}

// ---------- Fair Play: 1st half injury (NBA) ----------
// NBA house rule: a player active for the game who leaves during the 1st or 2nd quarter and doesn't return, due to injury,
// can have full-game props voided (at the sportsbook's discretion; props already decided stand). Players on the court in
// the 1st half and never again come from the substitutions (nba-markets.js); why they left from ESPN's injury list (updated
// after the game), the game recap and ejections.
function renderNbaFairPlay() {
  const el = $('nba-fairplay');
  if (!el) return;
  const m = state.mk, data = state.raw, g = state.game;
  if (!HOOPS.nbaLinks || !m?.court || g?.state === 'pre') { el.innerHTML = ''; return; }
  const title = '<h2>Fair Play: 1st half injury</h2>';
  if (!m.court.reliable) { el.innerHTML = `${title}<p class="dim">This game's feed has no usable substitutions, so it can't tell who left the game. Check the official game book.</p>`; return; }
  const exits = m.court.firstHalfExits();
  if (g.state === 'in' && !exits.length && (state.scoring?.slice(-1)[0]?.period || 0) < HOOPS.regPeriods) {
    el.innerHTML = `${title}<p class="dim">Shown once the 4th quarter has started (until then, a player sitting in the 3rd quarter may still come back).</p>`; return;
  }
  const gameDay = g.date || '';
  const sentences = window.RecapInjuries ? window.RecapInjuries.strip(state.recap).split(/\n+|(?<=[.!?]["”]?)\s+(?=[A-Z"“])/).map(t => t.trim()).filter(t => t.length > 20) : [];
  const plays = data.plays || [];
  const clk = x => (x >= 60 ? `${Math.floor(x / 60)}:${String(Math.round(x % 60)).padStart(2, '0')}` : `0:${String(Math.round(x)).padStart(2, '0')}`);
  const secOf = c => { c = String(c ?? '0'); return c.includes(':') ? Number(c.split(':')[0]) * 60 + Number(c.split(':')[1]) : Number(c); };
  const rows = exits.map(x => {
    const last = x.name.replace(/\s+(Jr\.?|Sr\.?|II|III|IV)$/i, '').split(' ').pop();
    const halftime = (x.lastPer === HOOPS.regPeriods / 2 && x.lastExit === 0) || (x.lastPer === HOOPS.regPeriods / 2 + 1 && x.lastExit === (HOOPS.periodMinutes * 60));
    const eject = plays.filter(p => (p.participants || []).some(q => q.athlete?.id === x.id) && /eject|flagrant foul type 2/i.test(`${p.type?.text || ''} ${p.text || ''}`)).map(p => `${periodText(p.period.number)} ${p.clock.displayValue}: ${p.text}`);
    const listed = (data.injuries || []).flatMap(t => t.injuries || []).filter(i => i.athlete?.id === x.id && (!i.date || etDateString(new Date(i.date)) >= gameDay))
      .map(i => [i.status, [i.details?.type, i.details?.detail].filter(Boolean).join(', ')].filter(Boolean).join(': '));
    const recap = sentences.filter(t => t.includes(last) && /\bleft\b|injur|hurt|did ?n[o'’]t return|not return|exited|sprain|strain|helped off|went down/i.test(t));
    const before = plays.filter(p => p.period?.number === x.lastPer && (p.participants || []).some(q => q.athlete?.id === x.id)
      && secOf(p.clock?.displayValue) >= x.lastExit && secOf(p.clock?.displayValue) <= x.lastExit + 150 && !/substitution/i.test(p.type?.text || '')).map(p => `${p.clock.displayValue} ${p.text}`);
    return { ...x, halftime, eject, listed, recap, before };
  });
  const hurt = rows.filter(r => !r.eject.length && (r.listed.length || r.recap.length));
  const other = rows.filter(r => !hurt.includes(r));
  const when = r => (r.halftime ? 'At half time' : `${periodText(r.lastPer)}, ${clk(r.lastExit)} left`);
  const evidence = r => [
    ...r.eject.map(t => `<strong>Ejected:</strong> ${esc(t)}`),
    ...r.listed.map(t => `<strong>ESPN injury list:</strong> ${esc(t)}`),
    ...r.recap.map(t => `<strong>Recap:</strong> ${esc(t)}`),
    ...(r.before.length ? [`<span class="dim">His last plays: ${r.before.map(esc).join(' · ')}</span>`] : []),
  ].join('<br>') || '<span class="dim">No injury reported (most often the coach didn\'t play him again).</span>';
  const table = list => `<div class="table-wrap-x"><table class="mkt-table props"><thead><tr><th>Player</th><th>Last on the court</th><th>1st half minutes</th><th>Result</th><th>Why he left</th></tr></thead><tbody>
    ${list.map(r => `<tr><th>${esc(r.name)} <span class="dim">${esc(r.team)}${r.starter ? ' · S' : ''}</span>${r.sure ? '' : ' <span class="peak-unsure" title="ESPN\'s substitutions for this player don\'t add up: check the official game book">?</span>'}</th>
      <td>${esc(when(r))}</td><td>${clk(r.firstHalfSec)}</td>
      <td class="wrap">${r.eject.length ? '<span class="dim">Not covered: ejected</span>' : hurt.includes(r) ? `<strong>${g.state === 'post' ? 'Covered' : 'Out so far'}</strong>: left in the 1st half injured and didn't return` : '<span class="dim">Didn\'t return; no injury reported</span>'}</td>
      <td class="wrap small">${evidence(r)}</td></tr>`).join('')}</tbody></table></div>`;
  el.innerHTML = `${title}
    <p class="dim">Players who were on the court in the 1st half and never came back${g.state === 'in' ? ' (so far)' : ''}, from ESPN's substitutions.
      Covered means an injury is reported: ESPN's injury list (updated after the game) or the game recap.</p>
    ${hurt.length ? table(hurt) : `<p class="data-ok">✓ No player left the game injured in the 1st half${g.state === 'in' ? ' (so far)' : ''}.</p>`}
    ${other.length ? `<details><summary class="dim">Didn't return after the 1st half, no injury reported (${other.length}): usually the coach's decision, check if a bet comes up</summary>${table(other)}</details>` : ''}
    <p class="hint"><strong>House rule (NBA):</strong> full-game props can be voided, at the sportsbook's discretion, for a player who leaves during the
      1st or 2nd quarter due to injury and doesn't return; props already decided stand. An injury may only be announced after the game, so
      check again later or the team's report if a player shows "no injury reported".</p>`;
}

// ---------- routing & events ----------

function route() {
  const params = new URLSearchParams(location.hash.slice(1));
  const id = params.get('game');
  if (id && /^\d+$/.test(id) && !/^00\d{8}$/.test(id)) {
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
$('link-form').addEventListener('submit', async e => {
  e.preventDefault();
  const status = $('games-status');
  setStatus(status, 'Finding game…');
  try {
    const r = await resolveLink($('link-input').value);
    if (r.switching) { setStatus(status, 'Switching to the other NCAA basketball list…'); return; }
    if (r.error) { setStatus(status, r.error, true); return; }
    setStatus(status, '');
    openGame(r.id, null, true, r.note);
  } catch (err) {
    setStatus(status, `Couldn't look up that game (${err.message}).`, true);
  }
});
$('back-btn').addEventListener('click', () => {
  history.pushState(null, '', location.pathname);
  route();
});
$('fg-form').addEventListener('submit', e => { e.preventDefault(); showResult(); });
$('scope-select').addEventListener('change', () => { renderTable(); if ($('fg-input').value) showResult(); });
$('refresh-btn').addEventListener('click', async () => {
  if (!state.game?.id) return;
  await loadPlayByPlay(state.game.id);
  if ($('fg-input').value) showResult();
});
window.addEventListener('popstate', route);

state.gamesLoaded = loadGames();
route();

// Abbreviation key under a props table: each abbreviation in bold, a dash, then what it means.
function statKey(items) {
  return `<ul class="stat-key">${items.map(([k, v]) => `<li><strong>${esc(k)}</strong> – ${esc(v)}</li>`).join('')}</ul>`;
}

// ---------- lightning markets (scoring within a stretch of the game clock) ----------
// "Q3 02:00-01:01" is the stretch from 2:00 down to 1:01 on the clock (a play at 1:00 belongs to the next minute).
function clockSecs(v) {
  const m = /^(\d+):(\d+(?:\.\d+)?)$/.exec(String(v || '').trim());
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  const s = parseFloat(v);
  return Number.isFinite(s) ? s : null;
}
const periodLabel = n => (n > HOOPS.regPeriods ? `OT${n - HOOPS.regPeriods > 1 ? n - HOOPS.regPeriods : ''}` : HOOPS.regPeriods === 2 ? `H${n}` : `Q${n}`);
const periodMins = n => (n > HOOPS.regPeriods ? 5 : HOOPS.periodMinutes);
const mmss = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
// Plays in [end, start] on the clock: from the start of the window down to the last second before the next window.
function inWindow(period, startSec, endSec) {
  return (state.scoring || []).filter(p => p.period === period && p.sec != null && p.sec <= startSec && p.sec > endSec - 1);
}
function lightningResult(period, startSec, endSec, market) {
  const ps = inWindow(period, startSec, endSec);
  const a = state.game.away.tricode, h = state.game.home.tricode;
  const pts = t => ps.filter(p => p.team === t).reduce((n, p) => n + p.points, 0);
  const split = `${a} ${pts(a)}, ${h} ${pts(h)}`;
  if (market.kind === 'three') {
    const threes = ps.filter(p => p.three);
    return { answer: threes.length ? 'Yes' : 'No', yes: threes.length > 0, plays: threes, note: threes.length ? '' : 'None made in this stretch.' };
  }
  if (market.kind === 'btts') return { answer: pts(a) > 0 && pts(h) > 0 ? 'Yes' : 'No', yes: pts(a) > 0 && pts(h) > 0, plays: ps, note: `${split} (free throws count).` };
  if (market.kind === 'team') {
    const mine = ps.filter(p => p.team === market.team);
    return { answer: mine.length ? 'Yes' : 'No', yes: mine.length > 0, plays: mine, note: `${market.team} ${pts(market.team)} pts.` };
  }
  if (market.kind === 'result') {
    const w = pts(a) > pts(h) ? a : pts(h) > pts(a) ? h : 'Draw';
    return { answer: w, yes: true, plays: ps, note: `${split}.` };
  }
  if (market.kind === 'total') {
    const t = pts(a) + pts(h);
    const ans = market.line == null ? String(t) : t > market.line ? `Over ${market.line}` : t < market.line ? `Under ${market.line}` : `Push (exactly ${market.line})`;
    return { answer: ans, yes: true, plays: ps, note: `Total ${t} (${split}).` };
  }
  return { answer: ps.length ? 'Yes' : 'No', yes: ps.length > 0, plays: ps, note: `${split}.` };
}
// Which team scored the game's Xth point. Free throws count one point at a time, so a 3-pointer from 48 to 51 scores the 50th.
function xthPoint(x) {
  let total = 0;
  for (const p of state.scoring || []) {
    if (total + p.points >= x) return { team: p.team, play: p, before: total };
    total += p.points;
  }
  return null;
}
// The next made field goal (free throws skipped) at or after a moment on the clock.
function nextFieldGoal(period, sec) {
  return (state.scoring || []).find(p => !p.ft && (p.period > period || (p.period === period && p.sec != null && p.sec <= sec))) || null;
}
// "Q3 02:00-01:01 3 Point Fg Scored", "Q3 2:00-1:01 both teams to score", "Q4 8:00-4:01 result", "Q2 4:00-0:00 total points o 9.5",
// "OT 4:00-3:01 MIA to score", "team to score 50th point", "Q3 5:00 type of next field goal"
function parseLightning(text) {
  const t = String(text || '').trim();
  const lower = t.toLowerCase();
  const teams = [state.game.away.tricode, state.game.home.tricode];
  const xm = /(\d+)\s*(?:st|nd|rd|th)?\s*point/i.exec(t);
  if (xm && /team to score|to score the|score the \d|\bpoint\b/i.test(t) && !/total|both|result|\d{1,2}:\d{2}/i.test(t)) {
    return { kind: 'xth', x: Number(xm[1]), label: `Team to score point ${xm[1]}` };
  }
  const pm = /\b(?:Q([1-4])|([1-4])(?:st|nd|rd|th)?\s*(?:Q|quarter)|H([12])|([12])(?:st|nd)?\s*(?:H|half)|OT\s*(\d)?)\b/i.exec(t);
  const cm = /(\d{1,2}:\d{2})\s*(?:[-–]|to)\s*(\d{1,2}:\d{2})/i.exec(t);
  const one = /(\d{1,2}:\d{2})/.exec(t);
  if (!pm || !one) return { error: 'Write it like "Q3 02:00-01:01 3 Point Fg Scored", "Q3 02:00-01:01 both teams to score", "Q3 08:00-04:01 result", "Q3 08:00-04:01 total points o 9.5", "Q3 5:00 next field goal" or "team to score 50th point".' };
  let period;
  if (pm[1] || pm[2]) period = Number(pm[1] || pm[2]);
  else if (pm[3] || pm[4]) period = Number(pm[3] || pm[4]);
  else period = HOOPS.regPeriods + Number(pm[5] || 1);
  if (/next (field goal|fg|basket)|type of next/i.test(t)) return { kind: 'nextfg', period, sec: clockSecs(one[1]), label: 'Type of next field goal (4-way)' };
  if (!cm) return { error: 'Give a time window like "02:00-01:01".' };
  let startSec = clockSecs(cm[1]), endSec = clockSecs(cm[2]);
  if (startSec < endSec) [startSec, endSec] = [endSec, startSec];
  const rest = t.slice(cm.index + cm[0].length).toLowerCase();
  const team = teams.find(x => new RegExp(`\\b${x}\\b`, 'i').test(rest));
  let market;
  if (/\b3\s*-?\s*(pt|point|pointer|pts)|three/.test(rest)) market = { kind: 'three', label: '3 point FG scored (either team)' };
  else if (/both teams/.test(rest)) market = { kind: 'btts', label: 'Both teams to score' };
  else if (/total/.test(rest)) {
    const lm = /(?:o|u|over|under|line)?\s*(\d+(?:\.\d+)?)\s*$/.exec(rest.replace(/total\s*points?/, '').trim());
    market = { kind: 'total', line: lm ? Number(lm[1]) : null, label: 'Total points' };
  } else if (/result|winner|3-?way|draw|moneyline/.test(rest)) market = { kind: 'result', label: 'Result (3-way)' };
  else if (team) market = { kind: 'team', team, label: `${team} to score` };
  else if (/score|point|basket/.test(rest)) market = { kind: 'any', label: 'Points scored (either team)' };
  else return { error: 'Market not recognised. Supported: 3 Point FG Scored, both teams to score, result, total points (o/u line), <team> to score, next field goal, team to score Xth point.' };
  return { kind: 'window', period, startSec, endSec, market };
}
function renderLightning(first) {
  const el = $('lightning');
  if (!el || !state.game) return;
  const maxPeriod = Math.max(HOOPS.regPeriods, ...(state.scoring || []).map(p => p.period || 0));
  if (first || !$('lt-form')) {
    el.innerHTML = `
      <h2>Lightning markets</h2>
      <form id="lt-form" class="race-form">
        <input id="lt-input" type="text" placeholder="e.g. Q3 02:00-01:01 3 Point Fg Scored" autocomplete="off" style="min-width:380px">
        <button type="submit">Check</button>
      </form>
      <p class="hint">Type the market the way the sportsbook lists it: the period, the time window and the market, then press <strong>Check</strong>.
        Examples: <strong>Q3 02:00-01:01 3 Point Fg Scored</strong> · <strong>Q3 02:00-01:01 both teams to score</strong> · <strong>Q3 08:00-04:01 result</strong> ·
        <strong>Q3 08:00-04:01 total points o 20.5</strong> · <strong>team to score 50th point</strong> · <strong>Q3 5:00 type of next field goal</strong>.
        Or use the table below: pick the period and 1- or 4-minute windows to see every window at once.</p>
      <div id="lt-result"></div>
      <div class="toolbar"><label class="inline">Period <select id="lt-period"></select></label>
        <label class="inline">Windows <select id="lt-len"><option value="1">1 minute</option><option value="4">4 minutes</option></select></label></div>
      <div id="lt-table"></div>
      <p class="dim small">Each window runs from its first time down to the last second before the next window (02:00-01:01 includes 1:01, a play at
        1:00 is in the next minute). Both teams to score, result and total points count all points, free throws included. Type of next field
        goal is 4-way (home/away, 2 or 3 pointer) and skips free throws. Times are ESPN's play-by-play clock.</p>`;
    $('lt-form').addEventListener('submit', e => { e.preventDefault(); showLightning(); });
    $('lt-period').addEventListener('change', renderLightningTable);
    $('lt-len').addEventListener('change', renderLightningTable);
  }
  const sel = $('lt-period');
  const keep = sel.value;
  sel.innerHTML = Array.from({ length: maxPeriod }, (_, i) => `<option value="${i + 1}">${periodLabel(i + 1)}</option>`).join('');
  if (keep) sel.value = keep;
  renderLightningTable();
  if ($('lt-input').value) showLightning();
}
function playList(ps) {
  return ps.length ? `<ul class="small">${ps.map(p => `<li>${esc(periodLabel(p.period))} ${esc(p.clock)} · <strong>${esc(p.team)}</strong> ${p.three ? '3PT' : p.ft ? 'FT' : '2PT'} · ${esc(p.desc)}</li>`).join('')}</ul>` : '';
}
function showLightning() {
  const q = parseLightning($('lt-input').value);
  const out = $('lt-result');
  if (q.error) { out.innerHTML = `<p class="status error">${esc(q.error)}</p>`; return; }
  const line = (title, answer, note, plays = []) => `<p class="result-line"><strong>${title}:</strong> <strong class="yes">${esc(answer)}</strong>
    ${note ? `<span class="dim">${esc(note)}</span>` : ''}</p>${playList(plays)}`;
  if (q.kind === 'xth') {
    const r = xthPoint(q.x);
    out.innerHTML = r ? line(esc(q.label), r.team, `${periodLabel(r.play.period)} ${r.play.clock}: score went from ${r.before} to ${r.before + r.play.points} total points.`, [r.play])
      : line(esc(q.label), state.game.state === 'post' ? 'Not reached' : 'Not reached yet', `${(state.scoring || []).reduce((n, p) => n + p.points, 0)} points scored in all.`);
    return;
  }
  if (q.kind === 'nextfg') {
    const p = nextFieldGoal(q.period, q.sec);
    const side = p && (p.team === state.game.home.tricode ? 'Home' : 'Away');
    out.innerHTML = p ? line(`${esc(periodLabel(q.period))} from ${mmss(q.sec)} · ${esc(q.label)}`, `${side} team ${p.three ? '3 pointer' : '2 pointer'} (${p.team})`, `Free throws are skipped.`, [p])
      : line(`${esc(periodLabel(q.period))} from ${mmss(q.sec)} · ${esc(q.label)}`, state.game.state === 'post' ? 'No field goal' : 'None yet', '');
    return;
  }
  const r = lightningResult(q.period, q.startSec, q.endSec, q.market);
  const done = state.game.state === 'post' || (state.scoring || []).some(p => p.period > q.period || (p.period === q.period && p.sec != null && p.sec <= q.endSec - 1));
  const ans = !done && (r.answer === 'No' || q.market.kind === 'result' || q.market.kind === 'total') ? `${r.answer} (so far)` : r.answer;
  out.innerHTML = line(`${esc(periodLabel(q.period))} ${mmss(q.startSec)}-${mmss(q.endSec)} · ${esc(q.market.label)}`, ans, r.note, r.plays);
}
function renderLightningTable() {
  const period = Number($('lt-period').value) || 1;
  const len = Number($('lt-len')?.value) || 1;
  const mins = periodMins(period);
  // 1 minute: 12:00-11:01, … 02:00-01:01, then 01:00-00:00 (down to the buzzer). 4 minutes: 12:00-08:01, 08:00-04:01, 04:00-00:00.
  const rows = [];
  for (let m = mins; m >= 1; m -= len) {
    const start = m * 60, endMin = Math.max(0, m - len), end = endMin === 0 ? 0 : endMin * 60 + 1;
    rows.push({ label: `${mmss(start)}-${mmss(end)}`, s: start, e: end });
  }
  const yn = b => (b ? '<strong class="yes">Yes</strong>' : '<span class="dim">No</span>');
  $('lt-table').innerHTML = `<div class="table-wrap-x"><table class="mkt-table num props"><thead><tr><th>${esc(periodLabel(period))} ${len === 1 ? "minute" : "window"}</th>
    <th>3 point FG scored</th><th>Both teams to score</th><th>Result</th><th>Total</th><th>${esc(state.game.away.tricode)} pts</th><th>${esc(state.game.home.tricode)} pts</th><th>Plays</th></tr></thead><tbody>
    ${rows.map(r => {
      const ps = inWindow(period, r.s, r.e);
      const a = ps.filter(p => p.team === state.game.away.tricode).reduce((n, p) => n + p.points, 0);
      const h = ps.filter(p => p.team === state.game.home.tricode).reduce((n, p) => n + p.points, 0);
      const res = a > h ? state.game.away.tricode : h > a ? state.game.home.tricode : 'Draw';
      return `<tr><th>${r.label}</th><td>${yn(ps.some(p => p.three))}</td><td>${yn(a > 0 && h > 0)}</td><td><strong>${esc(res)}</strong></td><td>${a + h}</td><td>${a}</td><td>${h}</td>
        <td class="dim wrap">${ps.map(p => `${esc(p.clock)} ${esc(p.team)} ${p.three ? '3PT' : p.ft ? 'FT' : '2PT'}`).join(', ')}</td></tr>`;
    }).join('')}</tbody></table></div>`;
}

// ---------- "Latest first" toggle for the field goal list (remembered) ----------
if ($('fg-latest')) {
  $('fg-latest').checked = localStorage.getItem('fg-latest') === '1';
  $('fg-latest').addEventListener('change', () => {
    localStorage.setItem('fg-latest', $('fg-latest').checked ? '1' : '0');
    if (state.game) renderTable(state.hl);
  });
}

// ---------- auto-refresh (autorefresh.js) ----------
window.AutoRefresh?.register({
  isLive: () => (!$('game-view').hidden ? state.game?.state === 'in' : (state.games || []).some(g => g.state === 'in')),
  refresh: async () => {
    if (!$('game-view').hidden && state.game?.id) { await loadPlayByPlay(state.game.id); if ($('fg-input').value) showResult(); }
    else await loadGames();
  },
});

// ---------- squad bets (squad.js): NBA only ----------
if (window.SquadCheck && HOOPS.squads && $('squad')) {
  window.SquadCheck.mount($('squad'), {
    league: 'NBA', scope: 'date', defaultDate: () => etDateString(new Date()), officialName: 'NBA game book (PDF, posted after the game)',
    example: 'Separate players with commas, e.g. Tyrese Haliburton, Bam Adebayo, and Stephen Curry (or one per line)',
    stats: [['pts', 'Points'], ['reb', 'Rebounds'], ['ast', 'Assists'], ['fg3', '3-pointers made'], ['stl', 'Steals'], ['blk', 'Blocks'], ['to', 'Turnovers'],
      ['pr', 'Points + rebounds'], ['pa', 'Points + assists'], ['ra', 'Rebounds + assists'], ['pra', 'Pts + reb + ast'], ['sb', 'Steals + blocks']].map(([key, label]) => ({ key, label })),
    load: async date => {
      const sb = await getJson(`${API}/scoreboard?dates=${date.replaceAll('-', '')}${HOOPS.scoreboardParams}`);
      const evs = (sb.events || []).filter(e => e.status?.type?.state !== 'pre');
      const [sums, checks] = await Promise.all([window.SquadCheck.fetchAll(evs.map(e => `${API}/summary?event=${e.id}`), getJson), loadGbChecks(true)]);
      const players = [], games = [];
      evs.forEach((e, i) => {
        if (!sums[i]) return;
        const st = e.status.type.state;
        games.push({ label: e.shortName, state: st });
        const mk = window.NBAMarkets.compute(sums[i], { regPeriods: HOOPS.regPeriods, periodMinutes: HOOPS.periodMinutes });
        const side = ha => ({ tricode: e.competitions[0].competitors.find(c => c.homeAway === ha)?.team?.abbreviation });
        const links = [{ label: 'Official game book', url: gameBookUrl({ date: etDateString(new Date(e.date)), away: side('away'), home: side('home') }) },
          { label: 'Game page', url: `${location.pathname}#game=${e.id}` }];
        const c = checks[e.id];
        // Official game book check: ✓ when it matches, the differences when it doesn't (full-game numbers only).
        const check = p => (!c || (c.status !== 'match' && c.status !== 'diff') ? null
          : { ok: !gbPlayerDiffs({ players: c.players.filter(d => d.period === 'GAME') }, p.name).length,
            diffs: gbPlayerDiffs({ players: c.players.filter(d => d.period === 'GAME') }, p.name), source: 'official game book' });
        for (const p of mk.players('GAME')) players.push({ name: p.name, team: p.team, game: e.shortName, gameState: st, start: e.date, played: p.played, reason: p.reason, links, check: check(p),
          stats: { pts: p.pts, reb: p.reb, ast: p.ast, fg3: p.fg3, stl: p.stl, blk: p.blk, to: p.to, pr: p.pr, pa: p.pa, ra: p.ra, pra: p.pra, sb: p.sb } });
      });
      return { players, games };
    },
  });
}
