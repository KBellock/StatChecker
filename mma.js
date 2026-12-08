// MMA page: UFC events from ESPN's UFC scoreboard, each fight's result and market settlement (mma-markets.js).
const API = 'https://site.api.espn.com/apis/site/v2/sports/mma/ufc';
const STEP_DAYS = 60;

const $ = id => document.getElementById(id);
const state = { days: STEP_DAYS, cache: {}, events: [] };
const DASH = '<span class="dim">—</span>';
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const ymd = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d).replaceAll('-', '');
const prettyDate = iso => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
async function getJson(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
function setStatus(el, msg, isError = false) { el.textContent = msg || ''; el.classList.toggle('error', !!isError); el.hidden = !msg; }
function scoreboard(dates) {
  return (state.cache[dates] ??= getJson(`${API}/scoreboard?dates=${dates}`).then(r => r.events || [], e => { delete state.cache[dates]; throw e; }));
}
// Main event first (ESPN lists the card from the first prelim).
const fightsOf = ev => [...(ev.competitions || [])].reverse();
const evDate = ev => ymd(new Date(ev.date));

// ---------- events ----------
async function loadList() {
  setStatus($('list-status'), 'Loading events…');
  try {
    const to = ymd(new Date(Date.now() + 14 * 864e5)), from = ymd(new Date(Date.now() - state.days * 864e5));
    state.events = (await scoreboard(`${from}-${to}`)).sort((a, b) => b.date.localeCompare(a.date));
    setStatus($('list-status'), state.events.length ? '' : `No UFC events in the last ${state.days} days.`);
    renderList();
  } catch (e) { setStatus($('list-status'), `Couldn't load events (${e.message}).`, true); }
}
function renderList() {
  const q = $('search').value.trim().toLowerCase();
  $('window-note').textContent = `UFC events from the last ${state.days} days and the next two weeks.`;
  const nm = c => c.competitors.map(x => x.athlete?.displayName || '').join(' ');
  const evs = state.events.filter(ev => !q || ev.name.toLowerCase().includes(q) || (ev.competitions || []).some(c => nm(c).toLowerCase().includes(q)));
  $('list').innerHTML = evs.length ? `<div class="game-grid">${evs.map(ev => {
    const main = fightsOf(ev)[0];
    const done = (ev.competitions || []).filter(c => c.status?.type?.completed).length;
    return `<button class="game-card" data-ev="${esc(ev.id)}" data-d="${esc(evDate(ev))}">
      <div class="row"><span class="team">${esc(ev.name)}</span></div>
      <div class="meta">${esc(prettyDate(ev.date))}${main ? ` · ${esc(main.type?.abbreviation || '')}` : ''}</div>
      <div class="meta">${(ev.competitions || []).length} fights · ${done} finished</div></button>`;
  }).join('')}</div>` : (state.events.length ? '<p class="status">Nothing matches that search.</p>' : '');
}

// ---------- event (fight card) ----------
async function findEvent(evId, d) {
  const evs = await scoreboard(d);
  const ev = evs.find(e => String(e.id) === String(evId));
  if (!ev) throw new Error('event not found');
  return ev;
}
function resultSummary(c) {
  const f = window.MMAMarkets.compute(window.MMAMarkets.fromEspn(c));
  if (f.state !== 'post') return esc(c.status?.type?.shortDetail || 'Scheduled');
  if (f.isDraw) return `<strong>${esc(f.decisionType)}</strong>`;
  if (f.winner == null) return '<span class="dim">No result</span>';
  return `<strong>${esc(f.names[f.winner])}</strong> by ${esc(f.method === 'Decision' ? f.decisionType || 'Decision' : f.method)}${f.stoppage ? ` · R${f.round} ${esc(f.clock)}` : ''}${f.notes.length && f.state === 'post' ? ' <span class="peak-unsure" title="Check the official result">⚠</span>' : ''}`;
}
async function openEvent(evId, d, push = true) {
  if (push) history.pushState(null, '', `#ev=${evId}&d=${d}`);
  showView('event');
  setStatus($('event-status'), 'Loading card…');
  try {
    const ev = await findEvent(evId, d);
    state.event = { ev, d };
    setStatus($('event-status'), '');
    $('event-header').innerHTML = `<div class="title">${esc(ev.name)}</div><div class="meta">${esc(prettyDate(ev.date))}${ev.venue?.fullName ? ` · ${esc(ev.venue.fullName)}` : ''}</div>`;
    $('event-fights').innerHTML = `<div class="table-wrap-x"><table class="mkt-table props match-list"><thead><tr><th>Fight</th><th>Weight class</th><th>Rounds</th><th>Result</th></tr></thead><tbody>
      ${fightsOf(ev).map((c, i) => `<tr class="click" data-f="${esc(c.id)}"><td>${i === 0 ? '<span class="dim">Main event</span><br>' : ''}${c.competitors.map(x => `${x.winner ? '<strong>' : ''}${esc(x.athlete?.displayName)}${x.winner ? '</strong>' : ''}`).join(' <span class="dim">v</span> ')}</td>
        <td>${esc(c.type?.abbreviation || '')}</td><td>${c.format?.regulation?.periods || 3}</td><td>${resultSummary(c)}</td></tr>`).join('')}
    </tbody></table></div>`;
  } catch (e) { setStatus($('event-status'), `Couldn't load this event (${e.message}).`, true); }
}

// ---------- fight ----------
const list = (title, rows, note) => (rows.length ? `<h3>${title}</h3>
  <table class="mkt-table"><tbody>${rows.map(([k, v, n]) => `<tr><th>${esc(k)}</th><td><strong>${esc(v)}</strong></td><td class="dim">${esc(n || '')}</td></tr>`).join('')}</tbody></table>
  ${note ? `<p class="dim small">${note}</p>` : ''}` : '');
async function openFight(evId, fId, d, push = true) {
  if (push) history.pushState(null, '', `#ev=${evId}&d=${d}&f=${fId}`);
  showView('fight');
  setStatus($('fight-status'), 'Loading fight…');
  try {
    const ev = await findEvent(evId, d);
    state.event = { ev, d };
    const c = (ev.competitions || []).find(x => String(x.id) === String(fId));
    if (!c) throw new Error('fight not found');
    setStatus($('fight-status'), '');
    renderFight(ev, c);
  } catch (e) { setStatus($('fight-status'), `Couldn't load this fight (${e.message}).`, true); }
}
function renderFight(ev, c) {
  const f = window.MMAMarkets.compute(window.MMAMarkets.fromEspn(c));
  const P = i => esc(f.names[i]);
  $('fight-header').innerHTML = `<div class="title">${P(0)} <span class="dim">v</span> ${P(1)}</div>
    <div class="meta">${esc(ev.name)} · ${esc(f.weightClass)} · ${f.scheduled} rounds · ${esc(prettyDate(c.date || ev.date))}</div>
    <div class="meta">Records: ${P(0)} ${esc(f.records[0])} · ${P(1)} ${esc(f.records[1])}</div>`;
  const judges = f.judges ? `<h3>Judges' scorecards</h3>
    <table class="mkt-table num props"><thead><tr><th></th>${f.judges[0].map((_, i) => `<th>Judge ${i + 1}</th>`).join('')}<th>Combined</th></tr></thead><tbody>
    ${[0, 1].map(p => `<tr><th>${P(p)}</th>${f.judges[p].map((v, i) => `<td>${f.cards[i] === p ? `<strong>${v}</strong>` : v}</td>`).join('')}<td><strong>${f.judges[p].reduce((a, b) => a + b, 0)}</strong></td></tr>`).join('')}
    </tbody></table><p class="dim small">${esc(f.decisionType)}. Bold = the fighter that judge scored ahead.</p>` : '';
  const opt = (v, t) => `<option value="${v}">${esc(t)}</option>`;
  $('fight-body').innerHTML = `
    ${f.notes.map(n => `<p class="status error">${esc(n)}</p>`).join('')}
    ${list('Result', f.rows.result, 'Draws: a declared draw wins where Draw is offered; round betting without a Draw option is void. A No Contest voids all bets (except markets already decided).')}
    ${list('Time of the finish', f.rows.time, 'Total rounds X.5: the halfway point (2:30) of the next round divides Over and Under, so Under 2.5 needs a finish by 2:29 of round 3. A decision goes Over every line.')}
    ${judges}
    ${f.state === 'post' ? `<h3>Settle a line</h3>
    <form id="spread-form" class="race-form">Fight spread: <select id="sp-side">${opt(0, f.names[0])}${opt(1, f.names[1])}</select>
      <input id="sp-value" type="number" step="0.5" value="-3.5"> <button type="submit" class="secondary">Settle</button> <span id="sp-result"></span></form>
    <form id="tr-form" class="race-form">Total rounds: <select id="tr-ou">${opt('over', 'Over')}${opt('under', 'Under')}</select>
      <input id="tr-value" type="number" step="0.5" value="1.5"> <button type="submit" class="secondary">Settle</button> <span id="tr-result"></span></form>
    <p class="dim small">Fight spread: a win by KO, TKO, submission or disqualification covers any spread; a decision applies the spread to the combined
      judges' points. Total rounds with a whole number pushes only if the fight ends exactly at that round's final bell.</p>` : ''}
    <h3>Stats and exact method</h3>
    <p class="dim">Significant strikes, takedowns, knockdowns, "in every round" markets and the exact method (punch, kick, armbar…) settle on
      <a href="http://ufcstats.com/statistics/events/completed" target="_blank" rel="noopener">ufcstats.com</a> per the house rules. ESPN doesn't
      publish those, so check the fight on ufcstats.com.</p>`;
  $('spread-form')?.addEventListener('submit', e => {
    e.preventDefault();
    const r = f.spread(Number($('sp-side').value), Number($('sp-value').value));
    $('sp-result').innerHTML = `<strong>${esc(r.label)}</strong> <span class="dim">${esc(r.detail)}</span>`;
  });
  $('tr-form')?.addEventListener('submit', e => {
    e.preventDefault();
    const r = f.totalRounds(Number($('tr-value').value), $('tr-ou').value);
    $('tr-result').innerHTML = `<strong>${esc(r.label)}</strong> <span class="dim">${esc(r.detail)}</span>`;
  });
}

// ---------- views & routing ----------
function showView(v) { for (const x of ['list', 'event', 'fight']) $(`${x}-view`).hidden = v !== x; }
function route() {
  const p = new URLSearchParams(location.hash.slice(1));
  if (p.get('ev') && p.get('d') && p.get('f')) return openFight(p.get('ev'), p.get('f'), p.get('d'), false);
  if (p.get('ev') && p.get('d')) return openEvent(p.get('ev'), p.get('d'), false);
  showView('list');
  if (!state.events.length) loadList(); else renderList();
}
document.addEventListener('click', e => {
  const card = e.target.closest('.game-card[data-ev]');
  if (card) return openEvent(card.dataset.ev, card.dataset.d);
  const row = e.target.closest('tr.click[data-f]');
  if (row && state.event) openFight(state.event.ev.id, row.dataset.f, state.event.d);
});
$('search').addEventListener('input', renderList);
$('more-btn').addEventListener('click', () => { state.days += STEP_DAYS; loadList(); });
$('back-list').addEventListener('click', () => { history.pushState(null, '', location.pathname); route(); });
$('back-event').addEventListener('click', () => { const { ev, d } = state.event || {}; if (ev) openEvent(ev.id, d); else route(); });
window.addEventListener('popstate', route);
route();
