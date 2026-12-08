// Player prop results for the NFL and NCAA football game pages, following the sportsbook's player prop house rules:
// full-game stats come from the box score; quarter/half stats, longest plays, first-action yards, peak yardage and
// touchdown scorers come from the play-by-play. Works in the browser (window.Props) and in Node (module.exports).
(function (root) {
  const PERIODS = [
    { key: 'GAME', label: 'Full game', from: 1, to: 99 },
    { key: 'H1', label: '1st Half', from: 1, to: 2 },
    { key: 'H2', label: '2nd Half (incl. OT)', from: 3, to: 99 },
    { key: 'Q1', label: '1st Quarter', from: 1, to: 1 },
    { key: 'Q2', label: '2nd Quarter', from: 2, to: 2 },
    { key: 'Q3', label: '3rd Quarter', from: 3, to: 3 },
    { key: 'Q4', label: '4th Quarter', from: 4, to: 4 },
    { key: 'OT', label: 'Overtime', from: 5, to: 99 },
  ];
  const qLabel = n => (n <= 4 ? `Q${n}` : (n === 5 ? 'OT' : `${n - 4}OT`));
  const num = v => { const m = String(v ?? '').match(/^\s*([-+]?\d+(?:\.\d+)?)/); return m ? Number(m[1]) : 0; };

  function compute(data, opts = {}) {
    const P = opts.parser;
    const league = opts.league || 'nfl';
    const comp = data.header.competitions[0];
    const teams = comp.competitors.map(c => ({ id: c.team.id, abbr: c.team.abbreviation, homeAway: c.homeAway }));
    const abbrById = Object.fromEntries(teams.map(t => [t.id, t.abbr]));
    const nPeriods = Math.max(...comp.competitors.map(c => (c.linescores || []).length), 4);

    // ---------- box score ----------
    const box = {};       // key -> { name, team, cats: { passing: {LABEL: value}, … } }
    const dupes = new Set();
    for (const t of data.boxscore?.players || []) {
      const abbr = t.team.abbreviation;
      for (const s of t.statistics || []) for (const a of s.athletes || []) {
        const key = `${abbr}|${P.athleteKey(a.athlete)}`;
        const cur = box[key];
        if (cur && cur.name !== a.athlete.displayName) dupes.add(key);
        const rec = box[key] ??= { key, name: a.athlete.displayName, team: abbr, cats: {} };
        rec.cats[s.name] = Object.fromEntries(s.labels.map((l, i) => [l, a.stats[i]]));
      }
    }
    const nameFor = (abbr, short) => {
      let key = `${abbr}|${P.nameKey(short)}`;
      if (!box[key]) {
        // Nicknames: plays say "Z.Knight", box says "Bam Knight". Fall back to the
        // only player on that team with the same last name, if there is exactly one.
        const last = key.slice(key.lastIndexOf('|'));
        const same = Object.keys(box).filter(k => k.startsWith(abbr + '|') && k.endsWith(last));
        if (same.length === 1) key = same[0];
      }
      return { key, name: (!dupes.has(key) && box[key]?.name) || short };
    };

    // ---------- play-by-play entries, in game order ----------
    const drives = [...(data.drives?.previous || [])];
    if (data.drives?.current && !drives.some(d => d.id === data.drives.current.id)) drives.push(data.drives.current);
    const entries = [];
    for (const d of drives) {
      P.markPreviousEnds?.(d);   // lets the NFL parser catch stale yardage (see nfl-parse.js)
      const abbr = d.team?.abbreviation;
      for (const p of d.plays || []) {
        for (const r of [].concat(P.parsePlay(p, abbr) || [])) {
          const who = nameFor(abbr, r.player);
          entries.push({ ...r, ...who, team: abbr, period: p.period?.number || 1, clock: p.clock?.displayValue });
        }
      }
    }

    // Peak running yardage (NFL rule: an Over reached at any point stands even if later plays reduce the total).
    const peak = {};
    const running = {};
    for (const e of entries) {
      const k = `${e.key}|${e.kind}`;
      running[k] = (running[k] || 0) + e.yards;
      peak[k] = Math.max(peak[k] ?? -Infinity, running[k]);
    }

    function aggregate(periodKey) {
      const per = PERIODS.find(p => p.key === periodKey) || PERIODS[0];
      const players = {};
      const get = e => players[e.key] ??= {
        key: e.key, name: e.name, team: e.team,
        pass: { cmp: 0, att: 0, yds: 0, td: 0, int: 0, long: null, first: null },
        rush: { att: 0, yds: 0, td: 0, long: null, first: null },
        rec: { rec: 0, yds: 0, td: 0, long: null, first: null },
      };
      for (const e of entries) {
        if (e.period < per.from || e.period > per.to) continue;
        const p = get(e);
        if (e.kind === 'pass') {
          p.pass.att += e.att; p.pass.cmp += e.cmp; p.pass.yds += e.yards; p.pass.td += e.td ? 1 : 0; p.pass.int += e.int;
          if (e.cmp) { p.pass.long = Math.max(p.pass.long ?? -99, e.yards); if (p.pass.first == null) p.pass.first = e.yards; }
        } else if (e.kind === 'rush') {
          p.rush.att += e.lateral ? 0 : 1; p.rush.yds += e.yards; p.rush.td += e.td ? 1 : 0;
          if (!e.lateral) { p.rush.long = Math.max(p.rush.long ?? -99, e.yards); if (p.rush.first == null) p.rush.first = e.yards; }
        } else if (e.kind === 'rec') {
          p.rec.rec += e.lateral ? 0 : 1; p.rec.yds += e.yards; p.rec.td += e.td ? 1 : 0;
          if (!e.lateral) { p.rec.long = Math.max(p.rec.long ?? -99, e.yards); if (p.rec.first == null) p.rec.first = e.yards; }
        }
      }
      return players;
    }

    // Full game: box-score totals (the official numbers props settle on), plus play-derived extras.
    function stats(periodKey) {
      const fromPlays = aggregate(periodKey);
      const rows = { pass: [], rush: [], rec: [] };
      if (periodKey === 'GAME') {
        for (const b of Object.values(box)) {
          const pl = fromPlays[b.key];
          const c = b.cats;
          if (c.passing) {
            const [cmp, att] = String(c.passing['C/ATT'] || '0/0').split('/').map(Number);
            rows.pass.push({ name: b.name, team: b.team, cmp, att, yds: num(c.passing.YDS), td: num(c.passing.TD), int: num(c.passing.INT),
              long: pl?.pass.long ?? null, first: pl?.pass.first ?? null, peak: peak[`${b.key}|pass`], peakSure: running[`${b.key}|pass`] === num(c.passing.YDS) });
          }
          if (c.rushing) rows.rush.push({ name: b.name, team: b.team, att: num(c.rushing.CAR), yds: num(c.rushing.YDS), td: num(c.rushing.TD),
            long: num(c.rushing.LONG), first: pl?.rush.first ?? null, peak: peak[`${b.key}|rush`], peakSure: running[`${b.key}|rush`] === num(c.rushing.YDS) });
          if (c.receiving) rows.rec.push({ name: b.name, team: b.team, rec: num(c.receiving.REC), yds: num(c.receiving.YDS), td: num(c.receiving.TD),
            long: num(c.receiving.LONG), first: pl?.rec.first ?? null, tgts: c.receiving.TGTS, peak: peak[`${b.key}|rec`], peakSure: running[`${b.key}|rec`] === num(c.receiving.YDS) });
        }
      } else {
        for (const p of Object.values(fromPlays)) {
          if (p.pass.att) rows.pass.push({ name: p.name, team: p.team, ...p.pass });
          if (p.rush.att || p.rush.yds) rows.rush.push({ name: p.name, team: p.team, ...p.rush });
          if (p.rec.rec || p.rec.yds) rows.rec.push({ name: p.name, team: p.team, ...p.rec });
        }
      }
      // Rushing + receiving (scrimmage) yards
      const scrim = {};
      for (const r of rows.rush) (scrim[`${r.team}|${r.name}`] ??= { name: r.name, team: r.team, rush: 0, rec: 0 }).rush += r.yds;
      for (const r of rows.rec) (scrim[`${r.team}|${r.name}`] ??= { name: r.name, team: r.team, rush: 0, rec: 0 }).rec += r.yds;
      rows.scrim = Object.values(scrim).map(s => ({ ...s, total: s.rush + s.rec }));
      rows.pass.sort((a, b) => b.yds - a.yds);
      rows.rush.sort((a, b) => b.yds - a.yds);
      rows.rec.sort((a, b) => b.yds - a.yds || b.rec - a.rec);
      rows.scrim.sort((a, b) => b.total - a.total);
      return rows;
    }

    function leaders(periodKey) {
      const s = stats(periodKey);
      const top = (list, f, label) => {
        if (!list.length) return [label, '—'];
        const best = Math.max(...list.map(f));
        const who = list.filter(x => f(x) === best);
        return [label, `${who.map(x => `${x.name} (${x.team})`).join(', ')}: ${best}${who.length > 1 ? ' – dead heat' : ''}`];
      };
      return [
        top(s.pass, x => x.yds, 'Most passing yards'),
        top(s.pass, x => x.cmp, 'Most completions'),
        top(s.rush, x => x.yds, 'Most rushing yards'),
        top(s.rush, x => x.att, 'Most rush attempts'),
        top(s.rec, x => x.yds, 'Most receiving yards'),
        top(s.rec, x => x.rec, 'Most receptions'),
        top(s.scrim, x => x.total, 'Most rushing + receiving yards'),
      ];
    }

    // ---------- touchdown scorers ----------
    const tds = (data.scoringPlays || []).filter(s => s.scoringType?.name === 'touchdown').map((s, i) => {
      const text = (s.text || '').trim();
      const m = /^(.+?) (\d+) Yd (pass from|Rush|Run|.+?)(?: \(|$)/i.exec(text);
      const how = m ? (/pass from/i.test(m[3]) ? 'Receiving' : /^(Rush|Run)$/i.test(m[3]) ? 'Rushing' : m[3].trim()) : (s.type?.text || '');
      return { n: i + 1, name: m ? m[1] : text, team: abbrById[s.team?.id] || '', yds: m ? Number(m[2]) : null, how,
        period: s.period?.number, clock: s.clock?.displayValue };
    });
    const tdCounts = {};
    for (const t of tds) (tdCounts[`${t.team}|${t.name}`] ??= { name: t.name, team: t.team, n: 0, periods: [] }).n++;
    for (const t of tds) tdCounts[`${t.team}|${t.name}`].periods.push(qLabel(t.period));

    // ---------- kicking / punting / defense (box score) ----------
    const fgYards = {};
    for (const s of data.scoringPlays || []) {
      const m = /^(.+?) (\d+) Yd Field Goal/i.exec((s.text || '').trim());
      if (m) (fgYards[m[1]] ??= []).push(Number(m[2]));
    }
    const kicking = [], punting = [], defense = [];
    for (const b of Object.values(box)) {
      const c = b.cats;
      if (c.kicking) {
        const made = fgYards[b.name] || [];
        kicking.push({ name: b.name, team: b.team, fg: c.kicking.FG, long: c.kicking.LONG, xp: c.kicking.XP, pts: num(c.kicking.PTS),
          fgMade: num(c.kicking.FG), fgYds: made.reduce((x, y) => x + y, 0), fgList: made });
      }
      if (c.punting) punting.push({ name: b.name, team: b.team, no: num(c.punting.NO), yds: num(c.punting.YDS), avg: c.punting.AVG, long: num(c.punting.LONG), in20: c.punting['In 20'], tb: c.punting.TB });
      if (c.defensive || c.interceptions) {
        const d = c.defensive || {};
        const tot = num(d.TOT), solo = num(d.SOLO);
        const row = { name: b.name, team: b.team, tot, solo, ast: Math.max(0, tot - solo), sacks: Number(d.SACKS || 0), tfl: Number(d.TFL || 0),
          pd: num(d.PD), int: num(c.interceptions?.INT) };
        if (row.tot || row.sacks || row.int || row.pd) defense.push(row);
      }
    }
    kicking.sort((a, b) => b.pts - a.pts);
    defense.sort((a, b) => b.tot - a.tot || b.sacks - a.sacks);

    const periods = PERIODS.filter(p => p.key !== 'OT' || nPeriods > 4).map(p => ({ key: p.key, label: p.label }));
    // Play-by-play totals vs the official box score, per player. Differences come from plays missing in ESPN's
    // play-by-play or official corrections not reflected in the play text; drive and quarter numbers for these
    // players may be off by the difference.
    function reconcile() {
      const pbp = aggregate('GAME');
      const diffs = [];
      const cmp = (name, team, label, mine, official) => { if (mine !== official) diffs.push({ name, team, label, pbp: mine, box: official }); };
      for (const b of Object.values(box)) {
        if (/^team$/i.test(b.name.trim())) continue;   // college "Team" lines (kneels, team rushes) aren't players
        const p = pbp[b.key], c = b.cats;
        if (c.rushing) {
          cmp(b.name, b.team, 'rushing yards', p?.rush.yds ?? 0, num(c.rushing.YDS));
          cmp(b.name, b.team, 'rushing attempts', p?.rush.att ?? 0, num(c.rushing.CAR));
        }
        if (c.receiving) {
          cmp(b.name, b.team, 'receiving yards', p?.rec.yds ?? 0, num(c.receiving.YDS));
          cmp(b.name, b.team, 'receptions', p?.rec.rec ?? 0, num(c.receiving.REC));
        }
        if (c.passing) {
          const [cm, at] = String(c.passing['C/ATT'] || '0/0').split('/').map(Number);
          cmp(b.name, b.team, 'passing yards', p?.pass.yds ?? 0, num(c.passing.YDS));
          cmp(b.name, b.team, 'completions', p?.pass.cmp ?? 0, cm);
          cmp(b.name, b.team, 'pass attempts', p?.pass.att ?? 0, at);
        }
      }
      return diffs;
    }
    return { reconcile, periods, stats, leaders, tds, tdCounts: Object.values(tdCounts).sort((a, b) => b.n - a.n), kicking, punting, defense, league, teams };
  }

  const api = { compute };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Props = api;
})(typeof window !== 'undefined' ? window : globalThis);
