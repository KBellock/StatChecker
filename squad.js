// Squad bets: a group of players (from different games, same league) whose combined stat has to reach a line.
// Each league's page mounts this on its game list with a loader that returns every player in the chosen day's (or week's)
// games with their full-game stats. Paste the players separated by commas or one per line; the page finds each one, shows their stat lines and the
// combined total. A player who didn't play voids the squad, or leaves it live (win = win, loss = void), as settle() explains.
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

  // The pasted box -> one entry per player. Accepts commas, semicolons or new lines, and a final "and" / "&":
  // "Jayson Tatum, Jaylen Brown, and Nikola Jokic", "Tatum, Brown & Jokic", or one per line (numbered or bulleted).
  // A piece that is only a team code ("Josh Allen, BUF" or "Josh Allen (BUF)") stays with the name before it.
  function splitNames(text) {
    const out = [];
    for (const raw of String(text || '').split(/[\n,;]+/)) {
      for (let piece of raw.split(/\s+(?:and|&)\s+/i)) {
        piece = piece.replace(/^\s*(?:and|&)\s+/i, '').replace(/^\s*(\d+[.)]\s*|[-•*]\s*)/, '').trim();
        if (!piece) continue;
        if (/^\(?[A-Z]{2,4}\)?$/.test(piece) && out.length) { out[out.length - 1] += ` ${piece.replace(/[()]/g, '')}`; continue; }
        out.push(piece);
      }
    }
    return out;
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
  // House rule for a player who doesn't play (voided): if no game of the squad had started yet when the player was
  // voided, the whole squad is void. If a game of the squad had already started, the bet stays live: a win is paid as a
  // win, a loss becomes a void. A player who didn't play is taken to be voided when their own game starts, so this
  // compares each game's start time with the first game of the squad.
  // Rows with `listed` (not in any box score, on the injury list) count as players who very likely didn't play.
  function settle(rows, statKey, line, ou) {
    const found = rows.filter(r => r.player);
    const total = found.reduce((n, r) => n + (Number(r.player.stats[statKey]) || 0), 0);
    if (rows.some(r => !r.player && !r.duplicate && !r.listed)) return { total, label: 'Can\'t settle yet', why: 'Not every player was found.' };
    const voided = [
      ...found.filter(r => !r.player.played).map(r => ({ name: r.player.name, start: r.player.start, sure: true })),
      ...rows.filter(r => !r.player && r.listed).map(r => ({ name: r.listed.name, start: r.listed.start, sure: false })),
    ];
    const t = x => (x ? Date.parse(x) : NaN);
    const starts = [...found.map(r => t(r.player.start)), ...voided.map(v => t(v.start))].filter(x => !Number.isNaN(x));
    const first = starts.length ? Math.min(...starts) : NaN;
    const names = list => list.map(v => v.name).join(', ');
    const likely = voided.some(v => !v.sure) ? ' (very likely)' : '';
    const unsure = voided.some(v => !v.sure) ? ' Players not in any box score are on ESPN\'s injury list, so they most likely didn\'t play: confirm with the official game report.' : '';
    // Voided before any game of the squad had started (their game was the first to start, or the time is unknown).
    const early = voided.filter(v => Number.isNaN(first) || Number.isNaN(t(v.start)) || t(v.start) <= first);
    if (early.length) {
      return { total, label: `Void${likely}`, why: `${names(early)} didn't play, and no other game of the squad had started before ${early.length === 1 ? 'that game' : 'those games'}: the whole squad wager is void.${unsure}` };
    }
    const live = found.filter(r => r.player.gameState !== 'post');
    const stays = voided.length ? `${names(voided)} didn't play, but another game of the squad had already started, so the bet stays live: a win is paid as a win, a loss is void. If ${voided.length === 1 ? 'that player was' : 'they were'} ruled out before the first game started, the whole squad is void instead.${unsure}` : '';
    if (line == null || Number.isNaN(line)) return { total, label: voided.length ? `Stays live${likely} (a win is a win, a loss is void)` : '', why: stays };
    const res = total > line ? 'over' : total < line ? 'under' : 'push';
    if (live.length) return { total, label: `${total} so far`, why: `${live.length} of the games ${live.length === 1 ? 'isn\'t' : 'aren\'t'} finished yet.${stays ? ` ${stays}` : ''}` };
    const vs = `Squad total ${total} vs ${ou === 'over' ? 'Over' : 'Under'} ${line}.`;
    if (res === 'push') return { total, label: 'Push (void)', why: `${vs} ${stays}`.trim() };
    if (!voided.length) return { total, label: res === ou ? 'Win' : 'Loss', why: vs };
    return { total, label: res === ou ? `Win${likely}` : `Void${likely} (would have lost)`, why: `${vs} ${stays}` };
  }

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ymd = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

  const MAX_DAYS = 7;
  // Every date from `from` to `to` (YYYY-MM-DD), at most MAX_DAYS.
  function datesBetween(from, to) {
    if (!from) return [];
    if (!to || to < from) to = from;
    const out = [];
    for (let d = new Date(`${from}T12:00:00Z`); out.length < MAX_DAYS; d.setUTCDate(d.getUTCDate() + 1)) {
      const k = d.toISOString().slice(0, 10);
      if (k > to) break;
      out.push(k);
    }
    return out;
  }
  const shortDate = k => new Date(`${k}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const ident = p => `${norm(p.name)}|${p.team}`;

  // cfg: { league, stats: [{ key, label }], scope: 'date' | 'week', scopeLabel(): text for 'week',
  //        defaultDate(): 'YYYY-MM-DD', load(date): Promise<{ players, games }>, example: 'Name\nName', notFoundNote }
  function mount(el, cfg) {
    if (!el) return;
    const cache = {};
    const byWeek = cfg.scope === 'week';
    const loadFor = key => (cache[key] ??= cfg.load(byWeek ? null : key).catch(e => { delete cache[key]; throw e; }));
    const opt = (v, t, sel) => `<option value="${esc(v)}"${sel ? ' selected' : ''}>${esc(t)}</option>`;
    const where = () => (byWeek ? 'this week' : 'in this date range');
    el.innerHTML = `
      <details class="section squad"><summary>Squad bets</summary>
        <p class="hint">A squad bet adds up one stat for a group of ${esc(cfg.league)} players who can be in different games. <strong>1)</strong> ${byWeek
          ? 'Pick the week above (the squad uses the games of the week shown).'
          : `Pick the dates the games were played: for one night, leave both dates the same; for a squad spread over a few nights, set the first and last
             night (up to ${MAX_DAYS} days).`}
          <strong>2)</strong> Paste the players, <strong>separated by commas</strong> (e.g. <em>Jayson Tatum, Jaylen Brown, and Nikola Jokic</em>) or one per line.
          Add the team if two players share a name, e.g. <em>Josh Allen BUF</em>.
          <strong>3)</strong> Optionally pick the stat and type the line to get Over/Under. <strong>4)</strong> Press <strong>Check squad</strong>: each player's
          full-game stat line is shown with the combined total at the bottom. If a player played more than one game in the range, pick the game the bet
          was on from the list in his row. If a player didn't play: when no other game of the squad had started yet, the whole wager is void; when another game
          had already started, the bet stays live (a win is paid as a win, a loss is void).</p>
        <div class="race-form">
          ${byWeek ? `<span class="dim sq-week"></span>` : `<label class="inline">Games from <input type="date" class="sq-from" value="${esc(cfg.defaultDate())}" style="min-width:170px"></label>
            <label class="inline">to <input type="date" class="sq-to" value="${esc(cfg.defaultDate())}" style="min-width:170px"></label>`}
        </div>
        <textarea class="sq-names" rows="5" style="width:100%;max-width:520px" placeholder="${esc(cfg.example || 'Players separated by commas or one per line')}"></textarea>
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
    const syncWeek = () => { if (byWeek) $q('.sq-week').textContent = `Games: ${cfg.scopeLabel()}`; };
    syncWeek();

    let last = null;                 // { rows, data, days } from the last check
    const choices = new Map();       // pasted line -> chosen game key, for players who played more than once

    async function check() {
      syncWeek();
      const lines = splitNames($q('.sq-names').value);
      if (!lines.length) { $q('.sq-status').textContent = 'Paste at least one player.'; return; }
      const days = byWeek ? [cfg.scopeLabel()] : datesBetween($q('.sq-from').value, $q('.sq-to').value);
      if (!days.length) { $q('.sq-status').textContent = 'Pick a date.'; return; }
      $q('.sq-status').textContent = `Loading the games${days.length > 1 ? ` (${days.length} days)` : ''}…`;
      const data = { players: [], games: [], listed: [] };
      try {
        for (const k of days) {
          // Live games change: fetch a day again if any of its games wasn't finished.
          if (cache[k]) { const d = await cache[k].catch(() => null); if (!d || d.games.some(g => g.state !== 'post')) delete cache[k]; }
          const d = await loadFor(k);
          const label = days.length > 1 ? `${shortDate(k)} · ` : '';
          data.games.push(...d.games);
          (data.listed ??= []).push(...(d.listed || []).map(x => ({ ...x, game: label + x.game })));
          data.players.push(...d.players.map(p => ({ ...p, date: k, game: label + p.game, gameKey: `${k}|${p.game}` })));
        }
      } catch (e) { $q('.sq-status').textContent = `Couldn't load the games (${e.message}).`; return; }
      $q('.sq-status').textContent = '';
      if (!data.players.length) { $q('.sq-result').innerHTML = `<p class="status error">No ${esc(cfg.league)} games with stats ${where()}.</p>`; return; }
      const rows = lines.map(l => {
        const r = { line: l, ...match(l, data.players) };
        // Several matches that are all the same player (same name and team): he played more than one game in the range.
        if (r.candidates && new Set(r.candidates.map(ident)).size === 1) {
          r.games = r.candidates.sort((x, y) => (x.date || '').localeCompare(y.date || ''));
          delete r.candidates;
        }
        return r;
      });
      // Not in any box score but on ESPN's injury list for one of the games: say so.
      for (const r of rows) {
        if (r.player || r.games || r.candidates || !data.listed.length) continue;
        const m = match(r.line, data.listed);
        // The same player can be on the injury list of several games in the range: that's still one player.
        if (m.player) r.listed = m.player;
        else if (m.candidates && new Set(m.candidates.map(ident)).size === 1) r.listed = m.candidates[m.candidates.length - 1];
      }
      last = { rows, data, days };
      render();
    }

    function render() {
      const { rows: base, data, days } = last;
      // Apply the chosen games, then flag players pasted twice (counted once).
      const rows = base.map(r => {
        if (!r.games) return { ...r };
        const pick = r.games.find(g => g.gameKey === choices.get(r.line));
        return pick ? { ...r, player: pick } : { ...r };
      });
      const seen = new Set();
      for (const r of rows) {
        if (!r.player) continue;
        if (seen.has(ident(r.player))) { r.duplicate = r.player; delete r.player; } else seen.add(ident(r.player));
      }
      const statKey = $q('.sq-stat').value;
      const lineV = $q('.sq-line').value === '' ? null : Number($q('.sq-line').value);
      const allCols = statKey ? [cfg.stats.find(s => s.key === statKey), ...cfg.stats.filter(s => s.key !== statKey)] : cfg.stats;
      const status = p => (!p.played ? `<span class="peak-unsure">Didn't play${p.reason ? ` (${esc(p.reason)})` : ''}</span>` : p.gameState === 'post' ? 'Played' : p.gameState === 'in' ? 'In progress' : 'Not started');
      const gamePicker = r => `<select class="sq-game" data-line="${esc(r.line)}">${r.player ? '' : opt('', `Choose the game (${r.games.length} in range)`, true)}
        ${r.games.map(g => opt(g.gameKey, `${g.game}${statKey ? ` · ${cfg.stats.find(s => s.key === statKey).label} ${g.stats[statKey] ?? 0}` : ''}${g.played ? '' : ' · didn\'t play'}`, r.player === g)).join('')}</select>`;
      // Links for double-checking or sharing: the official game book / report and this tool's game page.
      const links = p => (p.links?.length ? `<div class="sq-links">${p.links.filter(l => l.url).map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join(' · ')}</div>` : '');
      // Automatic check against the official numbers (NBA game book), when the page supplies one.
      const checkNote = p => (!p.check ? '' : p.check.ok ? `<div class="sq-links dim small">✓ matches the ${esc(p.check.source)}</div>`
        : `<div class="peak-unsure small wrap">⚠ ${esc(p.check.source)} differs: ${p.check.diffs.map(esc).join('; ')}</div>`);
      const statCells = p => allCols.map((c, i) => `<td>${i === 0 && statKey ? '<strong>' : ''}${p.stats[c.key] ?? 0}${i === 0 && statKey ? '</strong>' : ''}</td>`).join('');
      const body = rows.map(r => {
        if (r.player) {
          const p = r.player;
          return `<tr><th>${esc(p.name)} <span class="dim">${esc(p.team)}</span></th><td class="dim">${r.games ? gamePicker(r) : esc(p.game)}${links(p)}${checkNote(p)}</td><td>${status(p)}</td>${statCells(p)}</tr>`;
        }
        if (r.games) {
          const g0 = r.games[0];
          return `<tr><th>${esc(g0.name)} <span class="dim">${esc(g0.team)}</span></th><td>${gamePicker(r)}<div class="sq-links dim small">${r.games.map(g => `${esc(g.game)}: ${(g.links || []).filter(l => l.url).map(l => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join(' · ')}`).join('<br>')}</div></td>
            <td colspan="${allCols.length + 1}" class="peak-unsure wrap">Played ${r.games.length} games ${where()}: choose the game the bet was on.</td></tr>`;
        }
        const msg = r.duplicate ? `${esc(r.duplicate.name)} is already in this squad (listed twice), so this line isn't counted.` : r.candidates ? `More than one match: ${r.candidates.map(c => `${esc(c.name)} (${esc(c.team)})`).join(', ')}. Add the team, e.g. "${esc(r.query)} ${esc(r.candidates[0].team)}".`
          : r.listed ? `Not in the box score of ${esc(r.listed.game)}. ESPN's injury list has ${esc(r.listed.name)} (${esc(r.listed.team)}) as <strong>${esc(r.listed.status)}</strong>, so he
              most likely didn't play (see the result above for whether that voids the squad). ESPN's list is the current status, so confirm with the official game report.`
          : `Not found in any game ${where()}. Check the spelling, and that his team played ${byWeek ? 'this week' : 'on these dates'}${cfg.notFoundNote ? `; ${esc(cfg.notFoundNote)}` : ''}.`;
        return `<tr><th>${esc(r.line)}</th><td colspan="${allCols.length + 2}" class="peak-unsure wrap">${msg}</td></tr>`;
      }).join('');
      const found = rows.filter(r => r.player);
      const totals = allCols.map(c => found.reduce((n, r) => n + (Number(r.player.stats[c.key]) || 0), 0));
      const unpicked = rows.filter(r => r.games && !r.player);
      let s = statKey ? settle(rows.map(r => (r.games && !r.player ? { ...r, duplicate: null } : r)), statKey, lineV, $q('.sq-ou').value) : settle(rows, cfg.stats[0].key, null, 'over');
      if (unpicked.length) s = { ...s, label: 'Can\'t settle yet', why: `Choose the game for ${unpicked.map(r => r.games[0].name).join(', ')}.` };
      const verdict = statKey
        ? `<p class="${s.label.startsWith('Win') ? 'data-ok' : ''}"><strong>${esc(cfg.stats.find(x => x.key === statKey).label)}: squad total ${s.total}${lineV != null ? ` · ${esc($q('.sq-ou').value === 'over' ? 'Over' : 'Under')} ${lineV}` : ''}
            → ${esc(s.label || 'no line entered')}</strong> <span class="dim">${esc(s.why)}</span></p>`
        : s.label.startsWith('Void') || s.label.startsWith('Can') ? `<p class="status error">${esc(s.label)}: ${esc(s.why)}</p>`
        : s.label ? `<p><strong>${esc(s.label)}.</strong> <span class="dim">${esc(s.why)}</span></p>` : '';
      const differs = found.filter(r => r.player.check && !r.player.check.ok);
      const diffNote = differs.length ? `<div class="data-warn"><strong>The ${esc(differs[0].player.check.source)} has different numbers for ${differs.map(r => esc(r.player.name)).join(', ')}.</strong>
        The totals here use ESPN's box score; settle on the official numbers (shown under ${differs.length === 1 ? 'that player' : 'each player'}).</div>` : '';
      $q('.sq-result').innerHTML = `${verdict}${diffNote}
        <div class="table-wrap-x"><table class="mkt-table num props"><thead><tr><th>Player</th><th>Game</th><th>Status</th>${allCols.map(c => `<th>${esc(c.label)}</th>`).join('')}</tr></thead>
          <tbody>${body}<tr class="hl"><th>Squad total (${found.length} of ${rows.filter(r => !r.duplicate).length} players)</th><td></td><td></td>${totals.map(t => `<td><strong>${t}</strong></td>`).join('')}</tr></tbody></table></div>
        <p class="dim small">Under each game: the official ${esc(cfg.officialName || 'game report')} and the game's page in this tool, to double-check or share. Full-game official box score numbers for each player. ${data.games.length} game${data.games.length === 1 ? '' : 's'} searched${byWeek ? ` (${esc(cfg.scopeLabel())})`
          : days.length > 1 ? ` over ${days.length} days (${esc(shortDate(days[0]))} – ${esc(shortDate(days[days.length - 1]))})` : ` on ${esc(shortDate(days[0]))}`}.
          Games still in progress are refreshed when you press Check squad again.</p>`;
      for (const sel of el.querySelectorAll('.sq-game')) sel.addEventListener('change', () => { choices.set(sel.dataset.line, sel.value); render(); });
    }

    $q('.sq-check').addEventListener('click', check);
    // Changing the stat or line re-settles without loading the games again.
    for (const c of ['.sq-stat', '.sq-ou']) $q(c).addEventListener('change', () => { if (last) render(); });
    $q('.sq-line').addEventListener('input', () => { if (last) render(); });
    if (!byWeek) $q('.sq-from').addEventListener('change', () => { if ($q('.sq-to').value < $q('.sq-from').value) $q('.sq-to').value = $q('.sq-from').value; });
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

  const api = { mount, match, settle, readLine, splitNames, norm, fetchAll, ymd, datesBetween };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SquadCheck = api;
})(typeof window !== 'undefined' ? window : globalThis);
