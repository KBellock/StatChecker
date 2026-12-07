// Settles NBA team markets and player props from ESPN game data, following the sportsbook's basketball house rules
// (pasted by the user). Works in the browser (window.NBAMarkets) and in Node (module.exports) for testing.
(function (root) {
  const sum = a => a.reduce((x, y) => x + y, 0);
  const qLabel = n => (n <= 4 ? `Q${n}` : (n === 5 ? 'OT' : `${n - 4}OT`));
  const num = v => (v == null || v === '' || v === '--' ? 0 : Number(String(v).split('-')[0]));
  const FT = /free throw/i;

  // Minutes elapsed in the game at a play: 12-minute quarters, 5-minute overtimes.
  function elapsed(period, clock) {
    // ESPN shows "4:32", or just seconds ("39.5") in the last minute of a period.
    const c = String(clock || '0');
    const left = c.includes(':') ? Number(c.split(':')[0]) + Number(c.split(':')[1]) / 60 : Number(c) / 60;
    const len = period <= 4 ? 12 : 5;
    const before = period <= 4 ? (period - 1) * 12 : 48 + (period - 5) * 5;
    return before + (len - left);
  }

  function topOf(list, how) {
    const best = how === 'max' ? Math.max(...list.map(x => x[1])) : Math.min(...list.map(x => x[1]));
    const tied = list.filter(x => x[1] === best).map(x => x[0]);
    return tied.length > 1 ? `Tie: ${tied.join(' & ')} (${best}) – dead heat` : `${tied[0]} (${best})`;
  }

  function compute(data) {
    const comp = data.header.competitions[0];
    const side = ha => {
      const c = comp.competitors.find(x => x.homeAway === ha);
      return { id: c.team.id, abbr: c.team.abbreviation, lines: (c.linescores || []).map(l => Number(l.displayValue ?? 0)), score: Number(c.score ?? 0) };
    };
    const away = side('away'), home = side('home');
    const byId = { [away.id]: away, [home.id]: home };
    const other = t => (t === away ? home : away);
    const completed = !!comp.status?.type?.completed;
    const nPeriods = Math.max(away.lines.length, home.lines.length, 4);
    const range = (t, a, b) => sum(t.lines.slice(a, b));
    const q = (t, i) => t.lines[i] ?? 0;

    // ---------- team markets ----------
    const periods = [
      ...[0, 1, 2, 3].map(i => ({ key: `Q${i + 1}`, label: `Q${i + 1}`, a: q(away, i), h: q(home, i) })),
      ...(nPeriods > 4 ? [{ key: 'OT', label: nPeriods > 5 ? `Overtime (${nPeriods - 4})` : 'Overtime', a: range(away, 4), h: range(home, 4), ot: true }] : []),
      { key: 'H1', label: '1st Half', a: range(away, 0, 2), h: range(home, 0, 2) },
      { key: 'H2', label: '2nd Half (incl. OT)', a: range(away, 2), h: range(home, 2) },
      { key: 'REG', label: 'Regulation', a: range(away, 0, 4), h: range(home, 0, 4) },
      { key: 'GAME', label: 'Full game (incl. OT)', a: away.score, h: home.score },
    ];
    for (const p of periods) {
      p.total = p.a + p.h; p.margin = Math.abs(p.a - p.h);
      p.winner = p.a > p.h ? away.abbr : p.h > p.a ? home.abbr : 'Tie';
    }
    const P = Object.fromEntries(periods.map(p => [p.key, p]));
    const rows = { game: [], scoring: [], notes: [] };
    if (!completed) rows.notes.push('Game not final: results below are as of now and can change.');

    const g = P.GAME, reg = P.REG;
    rows.game.push(['Moneyline (2-way)', g.winner === 'Tie' ? 'Push (tie)' : g.winner, 'Includes OT.']);
    rows.game.push(['Moneyline (3-way) / regulation result', reg.winner, 'End of regulation; OT not counted.']);
    rows.game.push(['Overtime played', nPeriods > 4 ? `Yes (${nPeriods - 4})` : 'No', `Regulation ended ${away.abbr} ${reg.a} – ${home.abbr} ${reg.h}.`]);
    rows.game.push(['Winning margin', g.winner === 'Tie' ? 'Tie' : `${g.winner} by ${g.margin}`, 'Includes OT.']);
    rows.game.push(['Winning margin (with tie option)', reg.winner === 'Tie' ? 'Tie (0)' : `${reg.winner} by ${reg.margin}`, 'Regulation only when a tie option is offered.']);
    rows.game.push(['Correct score', `${away.abbr} ${g.a} – ${home.abbr} ${g.h}`, 'Includes OT.']);
    rows.game.push(['Total points', String(g.total), `Includes OT. Regulation total ${reg.total}.`]);
    rows.game.push(['Double result (HT / FT)', `${P.H1.winner} / ${g.winner}`, 'Full time includes OT.']);
    const halves = [['1st Half', P.H1.total], ['2nd Half', range(away, 2, 4) + range(home, 2, 4)]];
    rows.game.push(['Highest scoring half', topOf(halves, 'max'), `Regulation only (${halves.map(h => `${h[0]} ${h[1]}`).join(', ')}).`]);
    rows.game.push(['Lowest scoring half', topOf(halves, 'min'), 'Regulation only.']);
    const quarters = [0, 1, 2, 3].map(i => [`Q${i + 1}`, q(away, i) + q(home, i)]);
    rows.game.push(['Highest scoring quarter', topOf(quarters, 'max'), `Regulation only (${quarters.map(x => `${x[0]} ${x[1]}`).join(', ')}).`]);
    rows.game.push(['Lowest scoring quarter', topOf(quarters, 'min'), 'Regulation only.']);
    const afterQ3 = { a: range(away, 0, 3), h: range(home, 0, 3) };
    const trailing = afterQ3.a < afterQ3.h ? away : afterQ3.h < afterQ3.a ? home : null;
    rows.game.push(['4th quarter comeback', trailing && g.winner === trailing.abbr ? `Yes (${trailing.abbr})` : 'No',
      `After Q3: ${away.abbr} ${afterQ3.a} – ${home.abbr} ${afterQ3.h}. Yes only if the team trailing after Q3 wins (incl. OT).`]);
    const qcs = [1, 2, 3, 4].map(n => `Q${n} ${range(away, 0, n)}–${range(home, 0, n)}`).join(' · ');
    rows.game.push(['Quarter correct score', qcs, `Game score (${away.abbr}–${home.abbr}) at the end of each quarter; OT not counted.`]);

    // ---------- plays ----------
    const plays = [...(data.plays || [])].sort((a, b) => Number(a.sequenceNumber) - Number(b.sequenceNumber));
    const scoring = plays.filter(p => p.scoringPlay && byId[p.team?.id] && Number(p.scoreValue) > 0);
    const firstScore = scoring[0], lastScore = scoring[scoring.length - 1];
    const when = p => `${qLabel(p.period?.number)} ${p.clock?.displayValue}`;
    rows.scoring.push(['First team to score', firstScore ? `${byId[firstScore.team.id].abbr} (${when(firstScore)}: ${firstScore.text})` : 'Void (no score)', 'Free throws count.']);
    rows.scoring.push(['Last team to score', lastScore ? `${byId[lastScore.team.id].abbr} (${when(lastScore)}: ${lastScore.text})` : 'Void', 'Includes OT.']);
    const lastP = scoring.length ? { a: Number(lastScore.awayScore), h: Number(lastScore.homeScore) } : null;
    if (lastP && (lastP.a !== g.a || lastP.h !== g.h)) rows.notes.push(`ESPN's play-by-play ends at ${lastP.a}–${lastP.h} but the final score is ${g.a}–${g.h}; scoring-order markets may be incomplete.`);

    // Largest unanswered run per team
    const runs = { [away.abbr]: { pts: 0, at: '' }, [home.abbr]: { pts: 0, at: '' } };
    let cur = null, curPts = 0;
    for (const p of scoring) {
      const t = byId[p.team.id].abbr;
      if (t === cur) curPts += Number(p.scoreValue); else { cur = t; curPts = Number(p.scoreValue); }
      if (curPts > runs[t].pts) runs[t] = { pts: curPts, at: when(p) };
    }
    rows.scoring.push(['Largest scoring run', `${away.abbr} ${runs[away.abbr].pts}–0 · ${home.abbr} ${runs[home.abbr].pts}–0`,
      `Unanswered points (ending ${away.abbr} ${runs[away.abbr].at}, ${home.abbr} ${runs[home.abbr].at}).`]);
    const tm = t => sum(plays.filter(p => p.scoringPlay && p.shootingPlay && Number(p.scoreValue) === 3 && p.team?.id === t.id).map(() => 1));
    rows.scoring.push(['Team threes made', `${away.abbr} ${tm(away)} · ${home.abbr} ${tm(home)}`, `Total ${tm(away) + tm(home)}.`]);

    // Race to X / team time to reach, and the team that scores the Xth point.
    const RACE_PERIODS = {
      GAME: { label: 'Game (incl. OT)', from: 1, to: 99 }, H1: { label: '1st Half', from: 1, to: 2 },
      H2: { label: '2nd Half (incl. OT)', from: 3, to: 99 }, Q1: { label: '1st Quarter', from: 1, to: 1 },
      Q2: { label: '2nd Quarter', from: 2, to: 2 }, Q3: { label: '3rd Quarter', from: 3, to: 3 }, Q4: { label: '4th Quarter', from: 4, to: 4 },
    };
    function race(x, key = 'GAME') {
      const per = RACE_PERIODS[key];
      const base = { a: range(away, 0, per.from - 1), h: range(home, 0, per.from - 1) };
      const reached = {};
      for (const p of scoring) {
        const n = p.period?.number;
        if (n < per.from || n > per.to) continue;
        for (const [t, k] of [[away, 'awayScore'], [home, 'homeScore']]) {
          const pts = Number(p[k]) - (t === away ? base.a : base.h);
          if (pts >= x && !reached[t.abbr]) reached[t.abbr] = { when: when(p), min: elapsed(n, p.clock?.displayValue) };
        }
      }
      const order = Object.entries(reached).sort((a, b) => a[1].min - b[1].min);
      return { winner: order[0]?.[0] || 'Neither', reached };
    }
    function xthPoint(x) {
      for (const p of scoring) {
        const total = Number(p.awayScore) + Number(p.homeScore);
        if (total >= x) return { team: byId[p.team.id].abbr, when: when(p), text: p.text };
      }
      return null;
    }

    // ---------- players ----------
    const box = {};
    for (const t of data.boxscore?.players || []) {
      const s = t.statistics?.[0]; if (!s) continue;
      for (const a of s.athletes || []) {
        const st = Object.fromEntries((s.keys || s.labels).map((k, i) => [k, a.stats?.[i]]));
        box[a.athlete.id] = {
          id: a.athlete.id, name: a.athlete.displayName, team: t.team.abbreviation, starter: !!a.starter,
          played: !a.didNotPlay && (a.stats || []).length > 0 && st.minutes !== '0' && st.minutes != null,
          reason: a.reason || '', st,
        };
      }
    }
    const nameOf = id => box[id]?.name || id;

    // Per-period counting stats from the play-by-play.
    const blank = () => ({ pts: 0, reb: 0, ast: 0, fg3: 0, blk: 0, stl: 0, to: 0, fgm: 0, fga: 0, ftm: 0, fta: 0, tpa: 0 });
    const byPeriod = {};   // athleteId -> period -> stats
    const add = (id, period, k, v = 1) => {
      if (!id || !box[id]) return;
      const pp = (byPeriod[id] ??= {});
      (pp[period] ??= blank())[k] += v;
    };
    const firsts = { fg: null, reb: null, ast: null, fg3: null, fgTeam: {} };
    for (const p of plays) {
      const n = p.period?.number || 1, type = p.type?.text || '', text = p.text || '';
      const ids = (p.participants || []).map(x => x.athlete?.id);
      if (p.shootingPlay) {
        const isFT = FT.test(type), three = Number(p.pointsAttempted) === 3 || Number(p.scoreValue) === 3;
        if (isFT) { add(ids[0], n, 'fta'); if (p.scoringPlay) { add(ids[0], n, 'ftm'); add(ids[0], n, 'pts', 1); } }
        else {
          add(ids[0], n, 'fga'); if (three) add(ids[0], n, 'tpa');
          if (p.scoringPlay) {
            const v = Number(p.scoreValue) || 2;
            add(ids[0], n, 'fgm'); add(ids[0], n, 'pts', v); if (v === 3) add(ids[0], n, 'fg3');
            if (/assists\)/i.test(text) && ids[1]) { add(ids[1], n, 'ast'); firsts.ast ??= { id: ids[1], p }; }
            firsts.fg ??= { id: ids[0], p };
            const tAbbr = byId[p.team?.id]?.abbr; if (tAbbr) firsts.fgTeam[tAbbr] ??= { id: ids[0], p };
            if (v === 3) firsts.fg3 ??= { id: ids[0], p };
          } else if (/ blocks /i.test(text) && ids[1]) add(ids[1], n, 'blk');
        }
      }
      if (/Rebound/i.test(type) && ids[0] && box[ids[0]]) { add(ids[0], n, 'reb'); firsts.reb ??= { id: ids[0], p }; }
      if (/turnover/i.test(type) || /turnover/i.test(text)) {
        if (ids[0]) add(ids[0], n, 'to');
        if (/steals\)/i.test(text) && ids[1]) add(ids[1], n, 'stl');
      }
    }

    const PROP_PERIODS = [
      { key: 'GAME', label: 'Full game', from: 1, to: 99 }, { key: 'H1', label: '1st Half', from: 1, to: 2 },
      { key: 'H2', label: '2nd Half (no OT)', from: 3, to: 4 }, { key: 'Q1', label: '1st Quarter', from: 1, to: 1 },
      { key: 'Q2', label: '2nd Quarter', from: 2, to: 2 }, { key: 'Q3', label: '3rd Quarter', from: 3, to: 3 },
      { key: 'Q4', label: '4th Quarter (no OT)', from: 4, to: 4 },
      ...(nPeriods > 4 ? [{ key: 'OT', label: 'Overtime', from: 5, to: 99 }] : []),
    ];
    function players(periodKey = 'GAME') {
      const per = PROP_PERIODS.find(p => p.key === periodKey) || PROP_PERIODS[0];
      const out = [];
      for (const b of Object.values(box)) {
        let s;
        if (per.key === 'GAME') {
          const st = b.st;
          const [fgm, fga] = String(st['fieldGoalsMade-fieldGoalsAttempted'] || '0-0').split('-').map(Number);
          const [fg3, tpa] = String(st['threePointFieldGoalsMade-threePointFieldGoalsAttempted'] || '0-0').split('-').map(Number);
          const [ftm, fta] = String(st['freeThrowsMade-freeThrowsAttempted'] || '0-0').split('-').map(Number);
          s = { min: st.minutes, pts: num(st.points), reb: num(st.rebounds), ast: num(st.assists), fg3, tpa, blk: num(st.blocks), stl: num(st.steals),
            to: num(st.turnovers), pf: num(st.fouls), fgm, fga, ftm, fta, oreb: num(st.offensiveRebounds), dreb: num(st.defensiveRebounds) };
        } else {
          s = blank();
          for (const [n, v] of Object.entries(byPeriod[b.id] || {})) {
            if (n < per.from || n > per.to) continue;
            for (const k of Object.keys(s)) s[k] += v[k];
          }
          if (!b.played) continue;
        }
        const ten = ['pts', 'reb', 'ast', 'stl', 'blk'].filter(k => s[k] >= 10).length;
        out.push({
          ...s, id: b.id, name: b.name, team: b.team, starter: b.starter, played: b.played, reason: b.reason,
          pr: s.pts + s.reb, pa: s.pts + s.ast, ra: s.reb + s.ast, pra: s.pts + s.reb + s.ast, sb: s.stl + s.blk,
          dd: ten >= 2, td: ten >= 3,
          allSix: ['pts', 'reb', 'ast', 'blk', 'stl', 'to'].every(k => s[k] >= 1),
          pct: { fg: s.fga ? (100 * s.fgm / s.fga).toFixed(2) : null, fg3: s.tpa ? (100 * s.fg3 / s.tpa).toFixed(2) : null, ft: s.fta ? (100 * s.ftm / s.fta).toFixed(2) : null },
        });
      }
      return out.sort((a, b) => b.pts - a.pts || a.name.localeCompare(b.name));
    }

    function leaders(periodKey = 'GAME', team = '') {
      const list = players(periodKey).filter(p => p.played && (!team || p.team === team));
      const top = (k, label) => {
        if (!list.length) return [label, '—'];
        const best = Math.max(...list.map(p => p[k]));
        const who = list.filter(p => p[k] === best);
        return [label, `${who.map(p => `${p.name} (${p.team})`).join(', ')}: ${best}${who.length > 1 ? ' – tie' : ''}`];
      };
      return [top('pts', 'Most points'), top('reb', 'Most rebounds'), top('ast', 'Most assists'), top('fg3', 'Most threes made'),
        top('stl', 'Most steals'), top('blk', 'Most blocks')];
    }

    const firstRow = (label, f, note) => [label, f ? `${nameOf(f.id)} (${box[f.id]?.team || ''})` : 'None', f ? `${when(f.p)}: ${f.p.text}` : note || ''];
    const firstRows = [
      firstRow('First field goal (game)', firsts.fg, 'Free throws do not count.'),
      firstRow(`First field goal (${away.abbr})`, firsts.fgTeam[away.abbr]),
      firstRow(`First field goal (${home.abbr})`, firsts.fgTeam[home.abbr]),
      firstRow('First three made', firsts.fg3),
      firstRow('First rebound', firsts.reb),
      firstRow('First assist', firsts.ast),
    ];
    if (firsts.fg && box[firsts.fg.id] && !box[firsts.fg.id].starter) firstRows[0][2] += ' (not a starter: first basket bets on non-starters are void)';

    return {
      away, home, periods, rows, race, RACE_PERIODS, xthPoint, players, leaders, firstRows,
      propPeriods: PROP_PERIODS.map(p => ({ key: p.key, label: p.label })),
      check: { byPeriod, box },
    };
  }

  const api = { compute, elapsed };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NBAMarkets = api;
})(typeof window !== 'undefined' ? window : globalThis);
