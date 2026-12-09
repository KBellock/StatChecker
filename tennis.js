// Tennis page: ATP and WTA tournaments from ESPN's tennis scoreboard, their draws, and market results per match.
// ESPN has set and game scores (with tiebreak points) but no point-by-point data or match stats.
const API = 'https://site.api.espn.com/apis/site/v2/sports/tennis';
const STEP_DAYS = 14, MAX_DAYS = 120;

const $ = id => document.getElementById(id);
const state = { tour: 'atp', days: STEP_DAYS, cache: {}, events: [], event: null, match: null };
const DASH = '<span class="dim">—</span>';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const ymd = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d).replaceAll('-', '');
const prettyDay = iso => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const prettyDate = iso => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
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
function scoreboard(tour, dates) {
  const key = `${tour}|${dates}`;
  return (state.cache[key] ??= getJson(`${API}/${tour}/scoreboard?dates=${dates}`).then(r => r.events || [], e => { delete state.cache[key]; throw e; }));
}
const matchesOf = ev => (ev.groupings || []).flatMap(g => (g.competitions || []).map(c => ({ c, draw: g.grouping?.displayName || c.type?.text || '' })));
const flag = x => x?.flag?.href || x?.athlete?.flag?.href || '';
const sideName = x => x.athlete?.displayName || x.roster?.displayName || '?';

// ---------- tournament list ----------
async function loadList() {
  const status = $('list-status');
  setStatus(status, 'Loading tournaments…');
  $('list').innerHTML = '';
  const tour = state.tour;
  try {
    let events = [];
    // Off-season weeks can be empty: reach further back until something turns up.
    while (true) {
      const to = ymd(new Date()), from = ymd(new Date(Date.now() - state.days * 864e5));
      events = await scoreboard(tour, `${from}-${to}`);
      if (events.length || state.days >= MAX_DAYS || tour !== state.tour) break;
      state.days = Math.min(MAX_DAYS, state.days + STEP_DAYS);
    }
    if (tour !== state.tour) return;
    state.events = events.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    setStatus(status, events.length ? '' : `No ${tour.toUpperCase()} tournaments in the last ${state.days} days.`);
    renderList();
  } catch (e) {
    setStatus(status, `Couldn't load tournaments (${e.message}).`, true);
  }
}
function renderList() {
  const q = $('search').value.trim().toLowerCase();
  $('window-note').textContent = `${state.tour.toUpperCase()} tournaments from the last ${state.days} days.`;
  if (!q) {
    $('list').innerHTML = `<div class="game-grid">${state.events.map(ev => {
      const ms = matchesOf(ev);
      const done = ms.filter(m => m.c.status?.type?.completed).length;
      return `<button class="game-card" data-ev="${esc(ev.id)}">
        <div class="row"><span class="team">${esc(ev.name)}</span></div>
        <div class="meta">${esc(prettyDay(ev.date))} – ${esc(prettyDay(ev.endDate || ev.date))}${ev.venue?.displayName ? ` · ${esc(ev.venue.displayName)}` : ''}</div>
        <div class="meta">${[...new Set(ms.map(m => m.draw))].map(esc).join(' · ') || 'No matches yet'} · ${done}/${ms.length} played</div>
      </button>`;
    }).join('')}</div>`;
    return;
  }
  // Search: tournaments by name, and matches by player.
  const evHits = state.events.filter(ev => ev.name.toLowerCase().includes(q));
  const mHits = state.events.flatMap(ev => matchesOf(ev).filter(m => m.c.competitors.some(x => sideName(x).toLowerCase().includes(q))).map(m => ({ ...m, ev })))
    .sort((a, b) => (b.c.date || '').localeCompare(a.c.date || ''));
  $('list').innerHTML = `${evHits.length ? `<div class="game-grid">${evHits.map(ev => `<button class="game-card" data-ev="${esc(ev.id)}"><div class="row"><span class="team">${esc(ev.name)}</span></div>
      <div class="meta">${esc(prettyDay(ev.date))} – ${esc(prettyDay(ev.endDate || ev.date))}</div></button>`).join('')}</div>` : ''}
    ${mHits.length ? `<h2>Matches</h2>${matchTable(mHits, true)}` : ''}
    ${!evHits.length && !mHits.length ? '<p class="status">Nothing matches that search.</p>' : ''}`;
}

// ---------- tournament ----------
function evDate(ev) { return ymd(new Date(ev.date)); }
async function openEvent(evId, dates, push = true) {
  if (push) history.pushState(null, '', `#tour=${state.tour}&d=${dates}&ev=${evId}`);
  showView('event');
  setStatus($('event-status'), 'Loading tournament…');
  try {
    const events = await scoreboard(state.tour, dates);
    const ev = events.find(e => String(e.id) === String(evId));
    if (!ev) throw new Error('tournament not found');
    state.event = { ev, dates };
    setStatus($('event-status'), '');
    const draws = [...new Set(matchesOf(ev).map(m => m.draw))];
    $('event-header').innerHTML = `<div class="title">${esc(ev.name)}</div>
      <div class="meta">${esc(prettyDate(ev.date))} – ${esc(prettyDate(ev.endDate || ev.date))}${ev.venue?.displayName ? ` · ${esc(ev.venue.displayName)}` : ''}</div>`;
    $('draw').innerHTML = draws.map(d => `<option>${esc(d)}</option>`).join('');
    const singles = draws.find(d => /singles/i.test(d) && !/qualif/i.test(d));
    if (singles) $('draw').value = singles;
    renderEvent();
  } catch (e) {
    setStatus($('event-status'), `Couldn't load this tournament (${e.message}).`, true);
  }
}
function renderEvent() {
  const { ev } = state.event;
  const q = $('event-search').value.trim().toLowerCase();
  const draw = $('draw').value;
  const ms = matchesOf(ev).filter(m => m.draw === draw).filter(m => !q || m.c.competitors.some(x => sideName(x).toLowerCase().includes(q)));
  const byRound = new Map();
  for (const m of ms.sort((a, b) => (b.c.date || '').localeCompare(a.c.date || ''))) {
    const r = m.c.round?.displayName || 'Matches';
    if (!byRound.has(r)) byRound.set(r, []);
    byRound.get(r).push({ ...m, ev });
  }
  $('event-matches').innerHTML = [...byRound].map(([r, list]) => `<h3>${esc(r)}</h3>${matchTable(list)}`).join('') || '<p class="status">No matches.</p>';
}
function lineScore(c) {
  const [a, b] = c.competitors;
  return (a.linescores || []).map((l, i) => {
    const o = b.linescores?.[i] || {};
    const tb = l.tiebreak != null || o.tiebreak != null ? `<sup>${Math.min(l.tiebreak ?? 99, o.tiebreak ?? 99)}</sup>` : '';
    return `${l.value}-${o.value ?? ''}${tb}`;
  }).join(' ');
}
function matchTable(list, withEvent) {
  return `<div class="table-wrap-x"><table class="mkt-table props match-list"><tbody>${list.map(({ c, ev, draw }) => {
    const [a, b] = c.competitors;
    const nm = x => `${x.winner ? '<strong>' : ''}${esc(sideName(x))}${x.seed ? ` <span class="dim">(${esc(x.seed)})</span>` : ''}${x.winner ? '</strong>' : ''}`;
    const st = c.status?.type || {};
    return `<tr class="click" data-ev="${esc(ev.id)}" data-m="${esc(c.id)}" data-d="${esc(evDate(ev))}">
      <td>${nm(a)}<br>${nm(b)}</td><td>${lineScore(c) || DASH}</td>
      <td class="dim">${esc(st.state === 'pre' ? prettyDate(c.date) : st.detail || '')}${withEvent ? `<br>${esc(ev.name)} · ${esc(draw)} · ${esc(c.round?.displayName || '')}` : ''}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}

// ---------- match ----------
async function openMatch(evId, mId, dates, push = true) {
  if (push) history.pushState(null, '', `#tour=${state.tour}&d=${dates}&ev=${evId}&m=${mId}`);
  showView('match');
  setStatus($('match-status'), 'Loading match…');
  $('match-body').innerHTML = '';
  try {
    const events = await scoreboard(state.tour, dates);
    const ev = events.find(e => String(e.id) === String(evId));
    const hit = ev && matchesOf(ev).find(m => String(m.c.id) === String(mId));
    if (!hit) throw new Error('match not found');
    state.event = { ev, dates };
    const input = window.TennisMarkets.fromEspn(hit.c, ev.name);
    const r = window.TennisMarkets.compute(input);
    state.match = { input, r, c: hit.c, ev };
    setStatus($('match-status'), '');
    renderMatch();
  } catch (e) {
    setStatus($('match-status'), `Couldn't load this match (${e.message}).`, true);
  }
}
const list = (title, rows, note) => (rows.length ? `<h3>${title}</h3>
  <table class="mkt-table"><tbody>${rows.map(([k, v, n]) => `<tr><th>${esc(k)}</th><td><strong>${esc(v)}</strong></td><td class="dim">${esc(n || '')}</td></tr>`).join('')}</tbody></table>
  ${note ? `<p class="dim small">${note}</p>` : ''}` : '');
function renderMatch() {
  const { input: m, r, c, ev } = state.match;
  const P = i => esc(m.players[i]);
  const comps = c.competitors;
  const setHead = r.sets.map((s, i) => `<th>${s.superTb ? 'MTB' : `Set ${i + 1}`}</th>`).join('');
  const setCells = p => r.sets.map(s => {
    const v = s.superTb ? s.pts[p] : p === 0 ? s.a : s.b;
    const tb = !s.superTb && (s.ta != null || s.tb != null) ? `<sup>${p === 0 ? s.ta ?? '' : s.tb ?? ''}</sup>` : '';
    return `<td>${s.winner === p ? `<strong>${v}</strong>` : v}${tb}</td>`;
  }).join('');
  const opt = (v, t) => `<option value="${v}">${esc(t)}</option>`;
  $('match-header').innerHTML = `<div class="title">${P(0)} v ${P(1)}</div>
    <div class="meta">${esc(ev.name)} · ${esc(m.draw)} · ${esc(m.round)} · ${esc(prettyDate(c.date))} · ${esc(m.statusText)}</div>
    ${m.note ? `<div class="meta">${esc(m.note)}</div>` : ''}`;
  $('match-body').innerHTML = `
    ${r.notes.map(n => `<p class="status error">${esc(n)}</p>`).join('')}
    <h3>Score</h3>
    <table class="mkt-table num"><thead><tr><th></th>${setHead}<th>Sets</th><th>Games</th></tr></thead><tbody>
      ${[0, 1].map(p => `<tr><th>${m.winner === p ? '<strong>' : ''}${P(p)}${m.winner === p ? '</strong>' : ''}${comps[p].seed ? ` <span class="dim">(${esc(comps[p].seed)})</span>` : ''}</th>${setCells(p)}<td><strong>${r.setsWon[p]}</strong></td><td>${r.games[p]}</td></tr>`).join('')}
    </tbody></table>
    <p class="dim small">Best of ${m.bestOf} sets${m.doubles ? '; doubles' : ''}. Small numbers are tiebreak points. A match tiebreak (MTB, "super tiebreak") counts as one game and
      one set for handicaps and totals, and doesn't count as a tiebreak for "tiebreak in match/set".</p>
    ${r.walkover ? '' : `
    ${list('Match', r.rows.match)}
    ${list('Sets', r.rows.sets, 'Set winner, set correct score and set total games (odd/even) per set.')}
    ${list('Games', r.rows.games)}
    <h3>Handicaps and totals</h3>
    <form id="line-form" class="race-form">
      <select id="line-market">${opt('games-handicap', 'Games handicap')}${opt('sets-handicap', 'Set handicap')}${opt('total-games', 'Total games')}
        ${opt('player-games', 'Player total games')}${opt('total-sets', 'Total sets')}${opt('set-games', 'Set X total games')}${opt('set-handicap', 'Set X games handicap')}</select>
      <select id="line-side">${opt(0, m.players[0])}${opt(1, m.players[1])}</select>
      <select id="line-ou">${opt('over', 'Over')}${opt('under', 'Under')}</select>
      <input id="line-value" type="number" step="0.5" value="-2.5" title="Line, e.g. -3.5, 22.5">
      <select id="line-set">${r.sets.map((_, i) => opt(i + 1, `Set ${i + 1}`)).join('')}</select>
      <button type="submit" class="secondary">Settle</button> <span id="line-result"></span>
    </form>
    <p class="hint"><strong>How to settle a line:</strong> pick the market; pick the player for handicaps and player games, or Over/Under for totals;
      for "Set X" markets pick the set; type the line as offered (e.g. <strong>-3.5</strong> games, <strong>-1.5</strong> sets, <strong>22.5</strong> total games)
      and press Settle. The boxes that don't apply to a market hide themselves.</p>
    <p class="dim small">Whole-number lines push when the result lands exactly on the line. Set markets use only that set's games.
      ${r.retired ? 'After a retirement a bet stands only if every way the match could have finished gives the same result; otherwise it\'s void.' : ''}</p>`}
    <h3>Not covered</h3>
    <p class="dim">ESPN doesn't publish point-by-point scoring or match stats, so these can't be settled here: total aces, service breaks,
      first break of serve, game winner, game correct score / exact points, game to deuce, point betting and race to X points/games.
      Use the official match stats (ATP, WTA or the tournament's site).</p>`;
  const sync = () => {
    const mk = $('line-market')?.value;
    if (!mk) return;
    $('line-side').hidden = !/handicap|player-games/.test(mk);
    $('line-ou').hidden = /handicap/.test(mk);
    $('line-set').hidden = !/^set-/.test(mk);
  };
  $('line-market')?.addEventListener('change', sync);
  sync();
  $('line-form')?.addEventListener('submit', e => {
    e.preventDefault();
    const q = { market: $('line-market').value, side: Number($('line-side').value), value: Number($('line-value').value), ou: $('line-ou').value, set: Number($('line-set').value) };
    const res = r.line(q);
    $('line-result').innerHTML = `<strong>${esc(res.label)}</strong> <span class="dim">${esc(res.detail || '')}</span>`;
  });
}

// ---------- views & routing ----------
function showView(v) {
  $('list-view').hidden = v !== 'list';
  $('event-view').hidden = v !== 'event';
  $('match-view').hidden = v !== 'match';
}
function setTour(t) {
  state.tour = t;
  document.querySelectorAll('.tour-btn').forEach(b => b.classList.toggle('active', b.dataset.tour === t));
}
function route() {
  const p = new URLSearchParams(location.hash.slice(1));
  const tour = p.get('tour') === 'wta' ? 'wta' : 'atp';
  if (tour !== state.tour) { setTour(tour); state.events = []; state.days = STEP_DAYS; }
  if (p.get('ev') && p.get('d') && p.get('m')) return openMatch(p.get('ev'), p.get('m'), p.get('d'), false);
  if (p.get('ev') && p.get('d')) return openEvent(p.get('ev'), p.get('d'), false);
  showView('list');
  if (!state.events.length) loadList(); else renderList();
}
document.addEventListener('click', e => {
  const t = e.target.closest('.tour-btn');
  if (t) { history.pushState(null, '', `#tour=${t.dataset.tour}`); setTour(t.dataset.tour); state.events = []; state.days = STEP_DAYS; route(); return; }
  const card = e.target.closest('.game-card[data-ev]');
  if (card) { const ev = state.events.find(x => String(x.id) === card.dataset.ev); if (ev) openEvent(ev.id, evDate(ev)); return; }
  const row = e.target.closest('tr.click');
  if (row) openMatch(row.dataset.ev, row.dataset.m, row.dataset.d);
});
$('search').addEventListener('input', renderList);
$('more-btn').addEventListener('click', () => { state.days = Math.min(MAX_DAYS, state.days + STEP_DAYS); loadList(); });
$('draw').addEventListener('change', renderEvent);
$('event-search').addEventListener('input', renderEvent);
$('back-list').addEventListener('click', () => { history.pushState(null, '', `#tour=${state.tour}`); route(); });
$('back-event').addEventListener('click', () => { const { ev, dates } = state.event || {}; if (ev) openEvent(ev.id, dates); else route(); });
window.addEventListener('popstate', route);
setTour(new URLSearchParams(location.hash.slice(1)).get('tour') === 'wta' ? 'wta' : 'atp');
route();

// ---------- auto-refresh (autorefresh.js) ----------
const tennisLive = c => c?.status?.type?.state === 'in';
window.AutoRefresh?.register({
  isLive: () => (!$('match-view').hidden ? tennisLive(state.match?.c)
    : !$('event-view').hidden ? matchesOf(state.event?.ev || {}).some(m => tennisLive(m.c))
      : (state.events || []).some(ev => matchesOf(ev).some(m => tennisLive(m.c)))),
  refresh: () => {
    state.cache = {};   // scoreboards are cached; fetch them again
    if (!$('match-view').hidden && state.match) return openMatch(state.match.ev.id, state.match.c.id, state.event.dates, false);
    if (!$('event-view').hidden && state.event) return openEvent(state.event.ev.id, state.event.dates, false);
    return loadList();
  },
});
