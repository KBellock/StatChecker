// Reads WhoScored "Player Statistics" tabs that a user copied from their browser (select all, copy, paste). Each team's table
// starts with a header line ("Player  Shots  ShotsOT  KeyPasses …"); each player is three lines: "<n><Name>",
// "<age>, <position> (<sub minute>′)", then the values in the header's column order. Several tabs (Summary, Offensive,
// Defensive, Passing) can be pasted one after another; their columns are merged per player.
// Works in the browser (window.WhoScoredParse) and in Node (module.exports).
(function (root) {
  // WhoScored column -> a stat the soccer page also shows (from ESPN), for the discrepancy check.
  const COMPARE = {
    shots: { label: 'Shots', espn: 'sh' }, shotsot: { label: 'Shots on target', espn: 'sot' },
    fouled: { label: 'Fouled (fouls won)', espn: 'fa' }, wasfouled: { label: 'Fouled (fouls won)', espn: 'fa' },
    fouls: { label: 'Fouls committed', espn: 'fc' }, foulscommitted: { label: 'Fouls committed', espn: 'fc' }, fouls_committed: { label: 'Fouls committed', espn: 'fc' },
    offsides: { label: 'Offsides', espn: 'off' }, offsidesgiven: { label: 'Offsides', espn: 'off' },
    assists: { label: 'Assists', espn: 'a' }, goals: { label: 'Goals', espn: 'g' },
  };
  const key = h => h.toLowerCase().replace(/[^a-z_%]/g, '');

  function parse(text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    const out = { teams: [], columns: [], errors: [] };
    let team = null, header = null;
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i], line = raw.trim();
      // "Nottingham Forest logo Nottingham Forest"
      const tm = /^(.+?) logo \1$/.exec(line);
      if (tm) { team = out.teams.find(t => t.name === tm[1]) || (out.teams.push({ name: tm[1], players: [] }), out.teams[out.teams.length - 1]); header = null; continue; }
      if (/^Player\t/.test(raw) || /^Player\s{2,}\S/.test(raw)) {
        header = raw.split('\t').map(s => s.trim()).filter(Boolean).slice(1).filter(h => !/^key events$/i.test(h));
        for (const h of header) if (!out.columns.includes(h)) out.columns.push(h);
        continue;
      }
      if (!team || !header) continue;
      // Player: "<n><Name>" then "<age>, <position>[ (<min>′)]" then the values.
      const pm = /^(\d{1,2})(\D.*)$/.exec(line);
      const info = /^(\d{1,2}),\s*([A-Za-z]+)\s*(?:\((\d+)\s*[′']\))?/.exec((lines[i + 1] || '').trim());
      if (!pm || !info) continue;
      const vals = (lines[i + 2] || '').split('\t').map(s => s.trim()).filter(s => s !== '');
      if (vals.length < header.length) { out.errors.push(`${pm[2].trim()}: expected ${header.length} values, found ${vals.length}.`); i += 2; continue; }
      const name = pm[2].trim();
      const isSub = /^sub$/i.test(info[2]);
      const minute = info[3] ? Number(info[3]) : null;
      let p = team.players.find(x => x.name === name);
      if (!p) {
        p = { name, age: Number(info[1]), pos: info[2], isSub, subOn: isSub ? minute : null, subOff: !isSub ? minute : null, stats: {} };
        team.players.push(p);
      }
      header.forEach((h, j) => {
        const v = vals[j];
        p.stats[h] = v === '-' ? null : /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v;
      });
      // Played: a starter, or a sub with a minute; a rating of "-" means he didn't play.
      p.played = !isSub || minute != null;
      if (p.stats.Rating === null) p.played = false;
      i += 2;
    }
    if (!out.teams.length) out.errors.push('No WhoScored player tables found. Copy the whole Player Statistics page (Ctrl+A, Ctrl+C) and paste it here.');
    out.ok = out.teams.some(t => t.players.length);
    return out;
  }

  const norm = x => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  const last = x => norm(x).split(' ').pop();

  // Several pasted tabs -> one table per team, columns merged per player.
  function merge(parsedList) {
    const teams = [], columns = [], errors = [];
    for (const r of parsedList) {
      errors.push(...r.errors.filter(e => !/No WhoScored player tables/.test(e)));
      for (const c of r.columns) if (!columns.includes(c)) columns.push(c);
      for (const t of r.teams) {
        const T = teams.find(x => x.name === t.name) || (teams.push({ name: t.name, players: [] }), teams[teams.length - 1]);
        for (const p of t.players) {
          const P = T.players.find(x => x.name === p.name);
          if (P) Object.assign(P.stats, p.stats); else T.players.push({ ...p, stats: { ...p.stats } });
        }
      }
    }
    return { teams, columns, errors, ok: teams.some(t => t.players.length) };
  }
  // Which tabs were pasted, from their columns.
  function tabsOf(columns) {
    const has = c => columns.some(x => key(x) === c);
    return [has('touches') && 'Summary', (has('dribbles') || has('dispossessed')) && 'Offensive', (has('tackles') || has('interceptions') || has('clearances')) && 'Defensive',
      (has('crosses') || has('longballs') || has('throughballs') || has('avgp')) && 'Passing'].filter(Boolean);
  }

  // Compare WhoScored with the soccer page's players (soccer-markets.js: { side, name, played, on, off, box: { sh, sot, fc, fa, off, a, g } }).
  // teamSides: { home: name, away: name } as on the soccer page.
  function compare(ws, players, teamSides) {
    const flags = [], matched = [];
    // ESPN gives the minute in progress ("84'" = 83:00–83:59, "90'+3'" = 92:xx); WhoScored gives minutes played (83, 92).
    // A half-time change is 45 in both. So they agree when WhoScored's number is ESPN's minute or one less.
    const espnMinute = d => { const m = /(\d+)'?\s*(?:\+\s*(\d+))?/.exec(d || ''); return m ? Number(m[1]) + Number(m[2] || 0) : null; };
    const sameMinute = (espnDisplay, wsMin) => { const m = espnMinute(espnDisplay); return m != null && (wsMin === m || wsMin === m - 1); };
    const sideOf = wsName => {
      const n = norm(wsName);
      for (const s of ['home', 'away']) {
        const e = norm(teamSides[s]);
        if (e === n || e.includes(n) || n.includes(e) || e.split(' ')[0] === n.split(' ')[0]) return s;
      }
      return null;
    };
    const used = new Set();
    for (const t of ws.teams) {
      const side = sideOf(t.name);
      if (!side) { flags.push({ team: t.name, player: '', what: `Team "${t.name}" isn't one of this match's teams (${teamSides.home} v ${teamSides.away}). Is this the right match?` }); continue; }
      const mine = players.filter(p => p.side === side);
      for (const w of t.players) {
        let e = mine.find(p => norm(p.name) === norm(w.name));
        if (!e) { const c = mine.filter(p => last(p.name) === last(w.name) || norm(p.name).includes(norm(w.name)) || norm(w.name).includes(norm(p.name))); if (c.length === 1) e = c[0]; }
        if (e) used.add(e);
        matched.push({ side, ws: w, espn: e || null });
        if (!e) { if (w.played) flags.push({ side, player: w.name, what: 'played per WhoScored but isn\'t on this page\'s team sheet' }); continue; }
        if (w.played !== e.played) flags.push({ side, player: e.name, what: w.played ? 'played per WhoScored, but this page says he didn\'t play' : 'didn\'t play per WhoScored, but this page says he played' });
        if (w.played && e.played) {
          if (w.subOff != null && !sameMinute(e.off, w.subOff)) flags.push({ side, player: e.name, what: `taken off at ${w.subOff}′ per WhoScored, ${e.off || 'not taken off'} on this page` });
          if (w.subOff == null && !w.isSub && e.off) flags.push({ side, player: e.name, what: `taken off at ${e.off} on this page, played the whole match per WhoScored` });
          if (w.subOn != null && !sameMinute(e.on, w.subOn)) flags.push({ side, player: e.name, what: `came on at ${w.subOn}′ per WhoScored, ${e.on || 'not as a sub'} on this page` });
        }
        for (const [col, v] of Object.entries(w.stats)) {
          const c = COMPARE[key(col)];
          if (!c || typeof v !== 'number') continue;
          const mineV = e.box?.[c.espn] ?? 0;
          if (mineV !== v) flags.push({ side, player: e.name, what: `${c.label}: ${mineV} on this page, ${v} on WhoScored`, stat: c.label });
        }
      }
      for (const e of mine) if (!used.has(e) && e.played) flags.push({ side, player: e.name, what: 'played per this page but isn\'t in the pasted WhoScored table' });
    }
    const compared = [...new Set(Object.keys(COMPARE).filter(k => ws.columns.some(c => key(c) === k)).map(k => COMPARE[k].label))];
    return { flags, matched, compared };
  }

  const api = { parse, merge, compare, tabsOf, COMPARE, key, norm };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WhoScoredParse = api;
})(typeof window !== 'undefined' ? window : globalThis);
