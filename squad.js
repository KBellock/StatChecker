// Squad bets: a group of players (from different games, same league) whose combined stat has to reach a line.
// Each league's page mounts this on its game list with a loader that returns every player in the chosen day's (or week's)
// games with their full-game stats. Paste one player per line; the page finds each one, shows their stat lines and the
// combined total. If any player in the squad didn't play, the wager is void.
// Works in the browser (window.SquadCheck); match() and settle() also work in Node for testing.
(function (root) {
  const SUFFIX = /\b(jr|sr|ii|iii|iv|v)\b\.?/gi;
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(SUFFIX, '').toLowerCase()
    .replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const lastOf = s => norm(s).split(' ').pop();
  const firstOf = s => norm(s).split(' ')[0] || '';

  // One pasted line -> { query, team }: "Josh Allen BUF", "Josh Allen (BUF)", "Josh Allen - BUF" name a team.
  function readLine(line, teams) {
    let q = String(line || '').replace(/^\s*(\d+[.)]\s*|[-•*]\s*)/, '').trim();   // list numbering or bullets
    let team = null;
    const m = /[\s(,–-]+\(?([A-Za-z]{2,4})\)?\s*$/.exec(q);
    if (m && teams.includes(m[1].toUpperCase())) { team = m[1].toUpperCase(); q = q.slice(0, m.index).trim(); }
    return { query: q, team };
  }

  // players: [{ name, team, … }]. Returns { player } or { candidates } (ambiguous) or {} (not found).
  function match(line, players) {
    const teams = [...new Set(players.map(p => p.team))];
    const { query, team } = readLine(line, teams);
    const pool = team ? players.filter(p => p.team === team) : players;
    const q = norm(query);
    if (!q) return { query };
    const tries = [
      p => norm(p.name) === q,                                                              // exact
      p => lastOf(p.name) === lastOf(query) && firstOf(p.name)[0] === firstOf(query)[0]       // "J. Allen", "Josh Allen"
        && (firstOf(query).length <= 2 || firstOf(p.name).startsWith(firstOf(query)) || firstOf(query).startsWith(firstOf(p.name))),
      p => q.split(' ').length === 1 && lastOf(p.name) === q,                                // last name only
      p => lastOf(p.name) === lastOf(query) && firstOf(p.name)[0] === firstOf(query)[0],    // nickname with same initial
    ];
    for (const t of tries) {
      const hits = pool.filter(t);
      if (hits.length === 1) return { query, player: hits[0] };
      if (hits.length > 1) return { query, candidates: hits };
    }
    return { query, team };
  }

  // Combined total and the result against a line. ou: 'over' | 'under'.
  function settle(rows, statKey, line, ou) {
    const found = rows.filter(r => r.player);
    const total = found.reduce((n, r) => n + (Number(r.player.stats[statKey]) || 0), 0);
    if (rows.some(r => !r.player && !r.duplicate)) return { total, label: 'Can\'t settle yet', why: 'Not every player was found.' };
    const dnp = found.filter(r => !r.player.played);
    if (dnp.length) return { total, label: 'Void', why: `${dnp.map(r => r.player.name).join(', ')} didn't play: the whole squad wager is void.` };
    const live = found.filter(r => r.player.gameState !== 'post');
    if (line == null || Number.isNaN(line)) return { total, label: '', why: '' };
    const res = total > line ? 'over' : total < line ? 'under' : 'push';
    if (live.length) return { total, label: `${total} so far`, why: `${live.length} of the games ${live.length === 1 ? 'isn\'t' : 'aren\'t'} finished yet.` };
    return { total, label: res === 'push' ? 'Push (void)' : res === ou ? 'Win' : 'Loss', why: `Squad total ${total} vs ${ou === 'over' ? 'Over' : 'Under'} ${line}.` };
  }

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ymd = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

  // cfg: { league, stats: [{ key, label }], scope: 'date' | 'week', scopeLabel(): text for 'week',
  //        defaultDate(): 'YYYY-MM-DD', load(date): Promise<{ players, games }>, example: 'Name\nName' }
  function mount(el, cfg) {
    if (!el) return;
    const cache = {};
    const scopeKey = () => (cfg.scope === 'week' ? cfg.scopeLabel() : el.querySelector('.sq-date').value);
    const loadFor = key => (cache[key] ??= cfg.load(cfg.scope === 'week' ? null : key).catch(e => { delete cache[key]; throw e; }));
    const opt = (v, t) => `<option value="${esc(v)}">${esc(t)}</option>`;
    el.innerHTML = `
      <details class="section squad"><summary>Squad bets</summary>
        <p class="hint">A squad bet adds up one stat for a group of ${esc(cfg.league)} players who can be in different games. <strong>1)</strong> ${cfg.scope === 'week'
          ? 'Pick the week above (the squad uses the games of the week shown).' : 'Pick the date the games were played.'}
          <strong>2)</strong> Paste the players, <strong>one per line</strong> (add the team if two players share a name, e.g. <em>Josh Allen BUF</em>).
          <strong>3)</strong> Optionally pick the stat and type the line to get Over/Under. <strong>4)</strong> Press <strong>Check squad</strong>: each player's
          full-game stat line is shown with the combined total at the bottom. If any player in the squad didn't play, the whole wager is void.</p>
        <div class="race-form">
          ${cfg.scope === 'week' ? `<span class="dim sq-week"></span>` : `<label class="inline">Games on <input type="date" class="sq-date" value="${esc(cfg.defaultDate())}" style="min-width:170px"></label>`}
        </div>
        <textarea class="sq-names" rows="5" style="width:100%;max-width:520px" placeholder="${esc(cfg.example || 'One player per line')}"></textarea>
        <div class="race-form">
          <label class="inline">Stat <select class="sq-stat">${opt('', 'Show all (no line)')}${cfg.stats.map(s => opt(s.key, s.label)).join('')}</select></label>
          <select class="sq-ou">${opt('over', 'Over')}${opt('under', 'Under')}</select>
          <input class="sq-line" type="number" step="0.5" placeholder="Line, e.g. 150.5" style="width:150px">
          <button type="button" class="sq-check">Check squad</button> <span class="sq-status dim"></span>
        </div>
        <div class="sq-result"></div>
      </details>`;
    const $q = s => el.querySelector(s);
    // Collapsed until someone opens it; remembered per page.
    const openKey = `squad-open:${location.pathname.split('/').pop() || 'index.html'}`;
    const det = $q('details.squad');
    det.open = localStorage.getItem(openKey) === '1';
    det.addEventListener('toggle', () => localStorage.setItem(openKey, det.open ? '1' : '0'));
    const syncWeek = () => { if (cfg.scope === 'week') $q('.sq-week').textContent = `Games: ${cfg.scopeLabel()}`; };
    syncWeek();
    async function check() {
      syncWeek();
      const lines = $q('.sq-names').value.split('\n').map(s => s.trim()).filter(Boolean);
      if (!lines.length) { $q('.sq-status').textContent = 'Paste at least one player.'; return; }
      $q('.sq-status').textContent = 'Loading the games…';
      let data;
      try { data = await loadFor(scopeKey()); } catch (e) { $q('.sq-status').textContent = `Couldn't load the games (${e.message}).`; return; }
      $q('.sq-status').textContent = '';
      if (!data.players.length) { $q('.sq-result').innerHTML = `<p class="status error">No ${esc(cfg.league)} games with stats ${cfg.scope === 'week' ? 'this week' : 'on that date'}.</p>`; return; }
      const rows = lines.map(l => ({ line: l, ...match(l, data.players) }));
      // The same player pasted twice is counted once; the extra line is flagged.
      const seen = new Set();
      for (const r of rows) {
        if (!r.player) continue;
        if (seen.has(r.player)) { r.duplicate = r.player; delete r.player; } else seen.add(r.player);
      }
      const statKey = $q('.sq-stat').value;
      const lineV = $q('.sq-line').value === '' ? null : Number($q('.sq-line').value);
      const cols = statKey ? cfg.stats.filter(s => s.key === statKey) : cfg.stats;
      const allCols = statKey ? [cols[0], ...cfg.stats.filter(s => s.key !== statKey)] : cfg.stats;
      const status = p => (!p.played ? `<span class="peak-unsure">Didn't play${p.reason ? ` (${esc(p.reason)})` : ''}</span>` : p.gameState === 'post' ? 'Played' : p.gameState === 'in' ? 'In progress' : 'Not started');
      const body = rows.map(r => {
        if (r.player) {
          const p = r.player;
          return `<tr><th>${esc(p.name)} <span class="dim">${esc(p.team)}</span></th><td class="dim">${esc(p.game)}</td><td>${status(p)}</td>
            ${allCols.map((c, i) => `<td>${i === 0 && statKey ? '<strong>' : ''}${p.stats[c.key] ?? 0}${i === 0 && statKey ? '</strong>' : ''}</td>`).join('')}</tr>`;
        }
        const msg = r.duplicate ? `${esc(r.duplicate.name)} is already in this squad (listed twice), so this line isn't counted.` : r.candidates ? `More than one match: ${r.candidates.map(c => `${esc(c.name)} (${esc(c.team)})`).join(', ')}. Add the team, e.g. "${esc(r.query)} ${esc(r.candidates[0].team)}".`
          : `Not found in any game ${cfg.scope === 'week' ? 'this week' : 'on this date'}. Check the spelling, and that his team played ${cfg.scope === 'week' ? 'this week' : 'on this date'}${cfg.notFoundNote ? `; ${esc(cfg.notFoundNote)}` : ''}.`;
        return `<tr><th>${esc(r.line)}</th><td colspan="${allCols.length + 2}" class="peak-unsure">${msg}</td></tr>`;
      }).join('');
      const found = rows.filter(r => r.player);
      const totals = allCols.map(c => found.reduce((n, r) => n + (Number(r.player.stats[c.key]) || 0), 0));
      const s = statKey ? settle(rows, statKey, lineV, $q('.sq-ou').value) : settle(rows, cfg.stats[0].key, null, 'over');
      const verdict = statKey
        ? `<p class="${s.label === 'Win' ? 'data-ok' : ''}"><strong>${esc(cfg.stats.find(x => x.key === statKey).label)}: squad total ${s.total}${lineV != null ? ` · ${esc($q('.sq-ou').value === 'over' ? 'Over' : 'Under')} ${lineV}` : ''}
            → ${esc(s.label || 'no line entered')}</strong> <span class="dim">${esc(s.why)}</span></p>`
        : (s.label === 'Void' || s.label.startsWith('Can') ? `<p class="status error">${esc(s.label)}: ${esc(s.why)}</p>` : '');
      $q('.sq-result').innerHTML = `${verdict}
        <div class="table-wrap-x"><table class="mkt-table num props"><thead><tr><th>Player</th><th>Game</th><th>Status</th>${allCols.map(c => `<th>${esc(c.label)}</th>`).join('')}</tr></thead>
          <tbody>${body}<tr class="hl"><th>Squad total (${found.length} of ${rows.filter(r => !r.duplicate).length} players)</th><td></td><td></td>${totals.map(t => `<td><strong>${t}</strong></td>`).join('')}</tr></tbody></table></div>
        <p class="dim small">Full-game official box score numbers for each player. ${data.games.length} game${data.games.length === 1 ? '' : 's'} searched${cfg.scope === 'week' ? ` (${esc(cfg.scopeLabel())})` : ''}.
          Games still in progress are refreshed when you press Check squad again.</p>`;
    }
    $q('.sq-check').addEventListener('click', () => {
      // Live games change: drop the cached day/week if any of its games wasn't finished.
      const key = scopeKey();
      if (cache[key]) cache[key].then(d => { if (d.games.some(g => g.state !== 'post')) delete cache[key]; check(); }, () => check());
      else check();
    });
  }

  // Load a list of URLs a few at a time (a day can have 15 games).
  async function fetchAll(urls, getJson, limit = 5) {
    const out = new Array(urls.length);
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(limit, urls.length) }, async () => {
      while (i < urls.length) { const k = i++; out[k] = await getJson(urls[k]).catch(() => null); }
    }));
    return out;
  }

  const api = { mount, match, settle, readLine, norm, fetchAll, ymd };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SquadCheck = api;
})(typeof window !== 'undefined' ? window : globalThis);
