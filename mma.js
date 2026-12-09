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
// ---------- official stats pasted from ufcstats.com ----------
const norm = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z ]/g, '').trim();
const lastName = x => norm(x).split(' ').pop();
const pasteKey = id => `ufcstats:${id}`;
// ufcstats.com fighters in ESPN's order: [index of ESPN fighter 0 on the ufcstats page, index of ESPN fighter 1]
function orderFor(espnNames, u) {
  const idx = espnNames.map(n => u.fighters.findIndex(f => norm(f.name) === norm(n)));
  for (let i = 0; i < 2; i++) if (idx[i] < 0) idx[i] = u.fighters.findIndex(f => lastName(f.name) === lastName(espnNames[i]));
  return idx[0] >= 0 && idx[1] >= 0 && idx[0] !== idx[1] ? idx : null;
}
// Settlement input from the official page, in ESPN's fighter order.
function officialInput(espn, u, ord) {
  const draw = u.fighters.every(x => x.result === 'D');
  const winner = u.winner == null ? null : ord.indexOf(u.winner);
  // Judges' scores are listed in the page's fighter order; put them in ESPN's.
  const judges = u.judges?.length ? [0, 1].map(p => u.judges.map(j => (ord[p] === 0 ? j.a : j.b))) : espn.judges;
  return {
    ...espn, official: true, winner, state: 'post', outcomeText: '',
    method: draw ? 'Draw' : u.method, exact: draw ? '' : u.method === 'Decision' ? u.exact : `${u.exact}${u.details ? ` — ${u.details}` : ''}`,
    round: u.round, clock: u.time, clockSec: u.timeSec, scheduled: u.scheduled || espn.scheduled, judges,
    judgeNames: u.judges?.length ? u.judges.map(j => j.judge) : null,
  };
}
function officialHtml(f, espnRaw, u, ord) {
  const P = i => esc(f.names[i]);
  const S = (p, k) => u.totals?.[ord[p]]?.[k];
  const G = (p, k) => u.sigTotals?.[ord[p]]?.[k];
  const la = v => (v && typeof v === 'object' && 'landed' in v ? `<strong>${v.landed}</strong> <span class="dim">of ${v.attempted}</span>` : esc(v ?? '—'));
  const L = v => (v && typeof v === 'object' && 'landed' in v ? v.landed : typeof v === 'number' ? v : null);
  // Differences from ESPN worth knowing
  const diffs = [];
  const espnMethod = espnRaw.method === 'Decision' ? 'Decision' : espnRaw.method;
  if (espnRaw.winner != null && f.winner != null && espnRaw.winner !== f.winner) diffs.push(`ESPN has ${espnRaw.names[espnRaw.winner]} as the winner.`);
  if (espnMethod && f.method && espnMethod !== f.method && !(espnMethod === 'Stoppage')) diffs.push(`ESPN has the method as ${espnMethod}; official: ${f.method}.`);
  if (espnRaw.round && f.round && (espnRaw.round !== f.round || espnRaw.clock !== f.clock)) diffs.push(`ESPN has round ${espnRaw.round} at ${espnRaw.clock}; official: round ${f.round} at ${f.clock}.`);
  const most = (k, label) => {
    const a = L(S(0, k)), b = L(S(1, k));
    if (a == null || b == null) return null;
    return [label, a === b ? 'Tie (both lose)' : P(a > b ? 0 : 1), `${f.names[0]} ${a}, ${f.names[1]} ${b}`];
  };
  const everyRound = (p, k, label) => {
    if (!u.rounds?.length) return [label, 'Open "Per round" on ufcstats.com and paste again', ''];
    const per = u.rounds.map(r => L(r[ord[p]][k]) || 0);
    return [label, per.every(x => x > 0) ? 'Yes' : 'No', `By round: ${per.join(', ')}`];
  };
  const sigEvery = p => {
    if (!u.sigByRound?.length) return null;
    const per = u.sigByRound.map(r => r?.[ord[p]]?.landed ?? 0);
    return [`${f.names[p]}: significant strike in every round`, per.every(x => x > 0) ? 'Yes' : 'No', `By round: ${per.join(', ')}`];
  };
  const statRows = [
    most('sig', 'Most significant strikes landed'), most('td', 'Most takedowns landed'), most('total', 'Most total strikes landed'),
    ['Combined significant strikes landed', String((L(S(0, 'sig')) || 0) + (L(S(1, 'sig')) || 0)), ''],
    ['Combined takedowns landed', String((L(S(0, 'td')) || 0) + (L(S(1, 'td')) || 0)), ''],
    ['Knockdown in the fight', (L(S(0, 'kd')) || 0) + (L(S(1, 'kd')) || 0) > 0 ? 'Yes' : 'No', `${f.names[0]} ${L(S(0, 'kd'))}, ${f.names[1]} ${L(S(1, 'kd'))}`],
    sigEvery(0), sigEvery(1),
    everyRound(0, 'td', `${f.names[0]}: takedown in every round`), everyRound(1, 'td', `${f.names[1]}: takedown in every round`),
    everyRound(0, 'kd', `${f.names[0]}: knockdown in every round`), everyRound(1, 'kd', `${f.names[1]}: knockdown in every round`),
  ].filter(Boolean);
  const cols = [['KD', p => la(S(p, 'kd'))], ['Sig. str.', p => la(S(p, 'sig'))], ['Sig. %', p => esc(S(p, 'sigPct'))], ['Total str.', p => la(S(p, 'total'))],
    ['Td', p => la(S(p, 'td'))], ['Sub. att', p => la(S(p, 'sub'))], ['Rev.', p => la(S(p, 'rev'))], ['Ctrl', p => esc(S(p, 'ctrl')?.text)],
    ['Head', p => la(G(p, 'head'))], ['Body', p => la(G(p, 'body'))], ['Leg', p => la(G(p, 'leg'))], ['Distance', p => la(G(p, 'distance'))], ['Clinch', p => la(G(p, 'clinch'))], ['Ground', p => la(G(p, 'ground'))]];
  const opt = (v, t) => `<option value="${v}">${esc(t)}</option>`;
  return `
    <p class="data-ok">✓ Official result and stats from ufcstats.com (pasted)${u.event ? `: ${esc(u.event)}` : ''}${u.referee ? ` · Referee ${esc(u.referee)}` : ''}.</p>
    ${diffs.length ? `<div class="data-warn"><strong>ESPN differs from the official result</strong><ul>${diffs.map(d => `<li>${esc(d)}</li>`).join('')}</ul>
      <span class="dim">Results below use the official result.</span></div>` : ''}
    ${u.errors.map(e => `<p class="status error">${esc(e)}</p>`).join('')}
    <h3>Official stats</h3>
    <div class="table-wrap-x"><table class="mkt-table num props"><thead><tr><th>Fighter</th>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>
      ${[0, 1].map(p => `<tr><th>${P(p)}</th>${cols.map(c => `<td>${c[1](p)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    ${u.sigByRound?.length ? `<table class="mkt-table num props"><thead><tr><th>Significant strikes by round</th>${u.sigByRound.map((_, i) => `<th>R${i + 1}</th>`).join('')}</tr></thead><tbody>
      ${[0, 1].map(p => `<tr><th>${P(p)}</th>${u.sigByRound.map(r => `<td>${la(r?.[ord[p]])}</td>`).join('')}</tr>`).join('')}</tbody></table>` : ''}
    ${list('Stat markets', statRows, 'Ties on "most" markets lose for both fighters. "In every round" counts every round the fight lasted. Knockdown and takedown by round need the "Per round" section opened on ufcstats.com before copying.')}
    <form id="stat-form" class="race-form">Over/Under: <select id="st-who">${opt(0, f.names[0])}${opt(1, f.names[1])}${opt('both', 'Both fighters combined')}</select>
      <select id="st-stat">${opt('sig', 'Significant strikes landed')}${opt('total', 'Total strikes landed')}${opt('td', 'Takedowns landed')}${opt('kd', 'Knockdowns')}${opt('sub', 'Submission attempts')}
        ${opt('head', 'Sig. head strikes landed')}${opt('body', 'Sig. body strikes landed')}${opt('leg', 'Sig. leg strikes landed')}</select>
      <select id="st-ou">${opt('over', 'Over')}${opt('under', 'Under')}</select> <input id="st-value" type="number" step="0.5" value="49.5">
      <button type="submit" class="secondary">Settle</button> <span id="st-result"></span></form>
    <p class="hint"><strong>Stat Over/Under:</strong> pick one fighter or both combined, the stat and Over or Under, type the line (e.g.
      <strong>49.5</strong> significant strikes) and press Settle. Counts are landed, as on ufcstats.com.</p>`;
}
function statValue(u, ord, who, stat) {
  const one = p => {
    const src = ['head', 'body', 'leg'].includes(stat) ? u.sigTotals?.[ord[p]] : u.totals?.[ord[p]];
    const v = src?.[stat];
    return v && typeof v === 'object' ? v.landed : typeof v === 'number' ? v : 0;
  };
  return who === 'both' ? one(0) + one(1) : one(Number(who));
}

function renderFight(ev, c) {
  state.fight = c;
  const espnRaw = window.MMAMarkets.fromEspn(c);
  const saved = localStorage.getItem(pasteKey(c.id));
  const u = saved && window.UFCStatsParse ? window.UFCStatsParse.parse(saved) : null;
  const ord = u?.ok ? orderFor(espnRaw.names, u) : null;
  const f = window.MMAMarkets.compute(ord ? officialInput(espnRaw, u, ord) : espnRaw);
  const P = i => esc(f.names[i]);
  $('fight-header').innerHTML = `<div class="title">${P(0)} <span class="dim">v</span> ${P(1)}</div>
    <div class="meta">${esc(ev.name)} · ${esc(f.weightClass)} · ${f.scheduled} rounds · ${esc(prettyDate(c.date || ev.date))}</div>
    <div class="meta">Records: ${P(0)} ${esc(f.records[0])} · ${P(1)} ${esc(f.records[1])}</div>`;
  const judges = f.judges ? `<h3>Judges' scorecards</h3>
    <table class="mkt-table num props"><thead><tr><th></th>${f.judges[0].map((_, i) => `<th>${esc(f.judgeNames?.[i] || `Judge ${i + 1}`)}</th>`).join('')}<th>Combined</th></tr></thead><tbody>
    ${[0, 1].map(p => `<tr><th>${P(p)}</th>${f.judges[p].map((v, i) => `<td>${f.cards[i] === p ? `<strong>${v}</strong>` : v}</td>`).join('')}<td><strong>${f.judges[p].reduce((a, b) => a + b, 0)}</strong></td></tr>`).join('')}
    </tbody></table><p class="dim small">${esc(f.decisionType)}. Bold = the fighter that judge scored ahead.</p>` : '';
  const opt = (v, t) => `<option value="${v}">${esc(t)}</option>`;
  const pasteBox = `<h3>Official result and stats (ufcstats.com)</h3>
    <details${ord ? '' : ' open'}><summary>${ord ? 'Paste a different copy of the page' : 'Paste the fight page from ufcstats.com'}</summary>
      <p class="dim small">Open the fight on <a href="https://www.ufcstats.com/statistics/events/completed" target="_blank" rel="noopener">ufcstats.com</a>
        (expand "Per round" for round-by-round takedowns and knockdowns), select the whole page (Ctrl+A / Cmd+A), copy, and paste here.
        It's saved in this browser for this fight.</p>
      <textarea id="ufcs-paste" rows="5" style="width:100%" placeholder="Paste the ufcstats.com fight page here"></textarea>
      <div class="race-form"><button type="button" id="ufcs-read">Read official stats</button>
        ${saved ? '<button type="button" id="ufcs-clear" class="secondary">Remove pasted page</button>' : ''} <span id="ufcs-status" class="dim"></span></div>
    </details>
    ${saved && !u?.ok ? `<p class="status error">The pasted page couldn't be read: ${esc((u?.errors || []).join(' '))}</p>` : ''}
    ${saved && u?.ok && !ord ? `<p class="status error">The pasted page is for ${esc(u.fighters.map(x => x.name).join(' v '))}, not this fight.</p>` : ''}
    ${ord ? officialHtml(f, espnRaw, u, ord) : ''}`;
  $('fight-body').innerHTML = `
    ${ord ? '' : f.notes.map(n => `<p class="status error">${esc(n)}</p>`).join('')}
    ${pasteBox}
    ${list('Result', f.rows.result, 'Draws: a declared draw wins where Draw is offered; round betting without a Draw option is void. A No Contest voids all bets (except markets already decided).')}
    ${list('Time of the finish', f.rows.time, 'Total rounds X.5: the halfway point (2:30) of the next round divides Over and Under, so Under 2.5 needs a finish by 2:29 of round 3. A decision goes Over every line.')}
    ${judges}
    ${f.state === 'post' ? `<h3>Settle a line</h3>
    <form id="spread-form" class="race-form">Fight spread: <select id="sp-side">${opt(0, f.names[0])}${opt(1, f.names[1])}</select>
      <input id="sp-value" type="number" step="0.5" value="-3.5"> <button type="submit" class="secondary">Settle</button> <span id="sp-result"></span></form>
    <form id="tr-form" class="race-form">Total rounds: <select id="tr-ou">${opt('over', 'Over')}${opt('under', 'Under')}</select>
      <input id="tr-value" type="number" step="0.5" value="1.5"> <button type="submit" class="secondary">Settle</button> <span id="tr-result"></span></form>
    <p class="hint"><strong>Fight spread:</strong> pick the fighter, type their spread as offered (e.g. <strong>-3.5</strong> or <strong>+5.5</strong>) and press
      Settle. A win by KO, TKO, submission or disqualification covers any spread; a decision applies the spread to the combined judges' points.
      <strong>Total rounds:</strong> pick Over or Under, type the line (e.g. <strong>1.5</strong>) and press Settle; X.5 lines split at 2:30 of the next round,
      and a whole number pushes only if the fight ends exactly at that round's final bell.</p>` : ''}
    ${ord ? '' : `<p class="dim small">Until the ufcstats.com page is pasted, results come from ESPN (unofficial), and stat props and the exact method can't be settled.</p>`}`;
  $('ufcs-read')?.addEventListener('click', () => {
    const text = $('ufcs-paste').value;
    const r = window.UFCStatsParse.parse(text);
    if (!r.ok) { $('ufcs-status').textContent = `Couldn't read that: ${r.errors.join(' ')}`; return; }
    if (!orderFor(espnRaw.names, r)) { $('ufcs-status').textContent = `That page is for ${r.fighters.map(x => x.name).join(' v ')}, not this fight.`; return; }
    localStorage.setItem(pasteKey(c.id), text);
    renderFight(ev, c);
  });
  $('ufcs-clear')?.addEventListener('click', () => { localStorage.removeItem(pasteKey(c.id)); renderFight(ev, c); });
  $('stat-form')?.addEventListener('submit', e => {
    e.preventDefault();
    const who = $('st-who').value, stat = $('st-stat').value, line = Number($('st-value').value), ou = $('st-ou').value;
    const v = statValue(u, ord, who, stat);
    const res = v === line ? 'Push (void)' : (v > line) === (ou === 'over') ? 'Win' : 'Loss';
    $('st-result').innerHTML = `<strong>${res}</strong> <span class="dim">${v} (${esc($('st-stat').selectedOptions[0].text.toLowerCase())}, ${esc($('st-who').selectedOptions[0].text)})</span>`;
  });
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

// ---------- auto-refresh (autorefresh.js) ----------
const mmaLive = c => c?.status?.type?.state === 'in';
window.AutoRefresh?.register({
  isLive: () => (!$('fight-view').hidden ? mmaLive(state.fight)
    : !$('event-view').hidden ? (state.event?.ev?.competitions || []).some(mmaLive)
      : (state.events || []).some(ev => (ev.competitions || []).some(mmaLive))),
  refresh: () => {
    state.cache = {};   // scoreboards are cached; fetch them again
    if (!$('fight-view').hidden && state.event && state.fight) return openFight(state.event.ev.id, state.fight.id, state.event.d, false);
    if (!$('event-view').hidden && state.event) return openEvent(state.event.ev.id, state.event.d, false);
    return loadList();
  },
});
