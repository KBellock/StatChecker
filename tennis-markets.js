// Tennis market results from ESPN's tennis scoreboard (set scores with tiebreak points), using the sportsbook's tennis rules.
// ESPN has no point-by-point data or match stats, so point/game-level markets (aces, breaks, game winner, deuce, point
// betting) can't be settled here. Works in the browser (window.TennisMarkets) and in Node (module.exports).
(function (root) {
  const SLAMS = /australian open|roland garros|french open|wimbledon|us open/i;

  // A completed set? Normal sets: 6 with a 2-game lead, or 7-5 / 7-6. Match tiebreak (super tiebreak): 10+ with a 2-point lead.
  function setDone(a, b, superTb, short) {
    const hi = Math.max(a, b), lo = Math.min(a, b);
    if (superTb) return true;
    // Short sets (first to 4 games, tiebreak at 4-4), e.g. US Open mixed doubles.
    if (short) return (hi === 4 && lo <= 2) || (hi === 5 && lo >= 3);
    return (hi >= 6 && hi - lo >= 2) || (hi === 7 && (lo === 5 || lo === 6));
  }

  const isShort = sets => sets.some(([a, b]) => Math.max(a, b) >= 4 && Math.max(a, b) <= 5) && sets.every(([a, b]) => Math.max(a, b) <= 5 || Math.max(a, b) >= 10 || (Math.max(a, b) === 1 && Math.min(a, b) === 0));

  // match: { players: [nameA, nameB], sets: [[gA, gB, tbA|null, tbB|null], …], status, winner (0|1|null), bestOf, doubles }
  function analyze(m) {
    const short = isShort(m.sets);
    const sets = m.sets.map(([a, b, ta, tb], i) => {
      // A deciding match tiebreak (super tiebreak) counts as one game and one set. ESPN writes it either as the points
      // ("10-8") or as a 1-0 set with the tiebreak points.
      const deciding = i === m.bestOf - 1;
      const superTb = deciding && (Math.max(a, b) >= 10 || (Math.max(a, b) === 1 && Math.min(a, b) === 0 && (ta ?? 0) + (tb ?? 0) >= 7));
      const pts = superTb ? (Math.max(a, b) >= 10 ? [a, b] : [ta ?? 0, tb ?? 0]) : null;
      const done = setDone(a, b, superTb, short);
      const tiebreak = !superTb && ((ta != null || tb != null) || (Math.max(a, b) === 7 && Math.min(a, b) === 6) || (short && Math.max(a, b) === 5 && Math.min(a, b) === 4));
      const win = superTb ? (pts[0] > pts[1] ? 0 : 1) : a > b ? 0 : 1;
      return { a, b, ta, tb, pts, superTb, tiebreak, done, games: superTb ? [win === 0 ? 1 : 0, win === 1 ? 1 : 0] : [a, b], winner: done ? win : null };
    });
    const setsWon = [0, 1].map(p => sets.filter(s => s.winner === p).length);
    const games = [0, 1].map(p => sets.reduce((n, s) => n + s.games[p], 0));
    return { sets, setsWon, games, totalGames: games[0] + games[1] };
  }

  // Every way an unfinished (retired) match could have ended, as ranges of additive metrics:
  // sets margin and games margin (player A minus B), total games, games for A and B, total sets.
  function remainingRanges(m, a) {
    const need = Math.ceil(m.bestOf / 2);
    const normal = [];
    for (const [x, y] of [[6, 0], [6, 1], [6, 2], [6, 3], [6, 4], [7, 5], [7, 6]]) { normal.push([x, y]); normal.push([y, x]); }
    const metrics = ([ga, gb], sw) => ({ sm: sw === 0 ? 1 : -1, gm: ga - gb, tg: ga + gb, ga, gb, ts: 1 });
    // Ways to finish the current set from (a0, b0).
    const finishes = (a0, b0) => normal.filter(([x, y]) => x >= a0 && y >= b0 && !(x === 7 && y === 5 && a0 === 6 && b0 === 6) && !(y === 7 && x === 5 && a0 === 6 && b0 === 6))
      .map(([x, y]) => ({ g: [x, y], w: x > y ? 0 : 1 }));
    const KEYS = ['sm', 'gm', 'tg', 'ga', 'gb', 'ts'];
    const add = (x, y) => Object.fromEntries(KEYS.map(k => [k, [x[k][0] + y[k][0], x[k][1] + y[k][1]]]));
    const point = mt => Object.fromEntries(KEYS.map(k => [k, [mt[k], mt[k]]]));
    const merge = (r, x) => (r ? Object.fromEntries(KEYS.map(k => [k, [Math.min(r[k][0], x[k][0]), Math.max(r[k][1], x[k][1])]])) : x);
    const memo = new Map();
    const future = (sa, sb) => {   // ranges for all sets still to be played from a set score of sa-sb
      if (sa === need || sb === need) return Object.fromEntries(KEYS.map(k => [k, [0, 0]]));
      const key = `${sa}-${sb}`;
      if (memo.has(key)) return memo.get(key);
      const deciding = sa === need - 1 && sb === need - 1;
      const outcomes = deciding && m.doubles ? [{ g: [1, 0], w: 0 }, { g: [0, 1], w: 1 }] : normal.map(([x, y]) => ({ g: [x, y], w: x > y ? 0 : 1 }));
      let r = null;
      for (const o of outcomes) r = merge(r, add(point(metrics(o.g, o.w)), future(sa + (o.w === 0), sb + (o.w === 1))));
      memo.set(key, r);
      return r;
    };
    // Played so far (completed sets) plus the unfinished set.
    const doneSets = a.sets.filter(s => s.done);
    const base = { sm: a.setsWon[0] - a.setsWon[1], gm: 0, tg: 0, ga: 0, gb: 0, ts: doneSets.length };
    for (const s of doneSets) { base.gm += s.games[0] - s.games[1]; base.tg += s.games[0] + s.games[1]; base.ga += s.games[0]; base.gb += s.games[1]; }
    const open = a.sets.find(s => !s.done);
    const sa = a.setsWon[0], sb = a.setsWon[1];
    let r = null;
    const deciding = sa === need - 1 && sb === need - 1;
    const curFinishes = open ? (deciding && m.doubles ? [{ g: [1, 0], w: 0 }, { g: [0, 1], w: 1 }] : finishes(open.a, open.b)) : null;
    if (curFinishes) {
      for (const o of curFinishes) r = merge(r, add(point(metrics(o.g, o.w)), future(sa + (o.w === 0), sb + (o.w === 1))));
    } else r = future(sa, sb);
    return Object.fromEntries(KEYS.map(k => [k, [base[k] + r[k][0], base[k] + r[k][1]]]));
  }

  // value: the selection's number (margin with the handicap added, or total minus line for Over, line minus total for Under).
  const verdict = v => (v > 1e-9 ? 'Win' : v < -1e-9 ? 'Loss' : 'Push (void)');

  function compute(m) {
    const a = analyze(m);
    const [A, B] = m.players;
    const P = i => m.players[i];
    const retired = /retire/i.test(m.status || '');
    const walkover = /walkover/i.test(m.status || '');
    const done = /final|retire|walkover/i.test(m.status || '');
    const notes = [];
    if (walkover) notes.push('Walkover: the match never started. Check the general tennis rules (bets are normally void).');
    if (retired) notes.push(`Retirement: ${P(1 - m.winner)} retired. Set betting is void; handicaps, totals and other markets are void unless already decided (shown below).`);
    if (!done) notes.push('This match isn\'t finished yet; results below are as of the current score.');
    const ranges = retired && !isShort(m.sets) ? remainingRanges(m, a) : null;

    // Settle a market whose number is `metric` (from player A's view for margins). For retirements, decided only if
    // every way the match could have finished gives the same answer.
    function settle(metricKey, valueOf, finalValue) {
      if (!retired) return verdict(valueOf(finalValue));
      if (!ranges) return 'Void (retired)';
      const [lo, hi] = ranges[metricKey];
      const vLo = verdict(valueOf(lo)), vHi = verdict(valueOf(hi));
      return vLo === vHi ? `${vLo} (decided before the retirement)` : 'Void (retired, not yet decided)';
    }

    const setScore = s => (s.superTb ? `${s.pts[0]}-${s.pts[1]} (match tiebreak)` : `${s.a}-${s.b}${s.tiebreak && (s.ta != null || s.tb != null) ? ` (${Math.min(s.ta ?? 0, s.tb ?? 0)})` : ''}`);
    const score = a.sets.map(setScore).join(', ');
    const rows = { match: [], sets: [], games: [] };
    if (!walkover) {
      const w = m.winner;
      rows.match.push(
        ['Match winner', w != null ? P(w) : '—', retired ? `${P(1 - w)} retired at ${score}` : score],
        ['Set betting', retired ? 'Void (retirement)' : `${P(w)} ${a.setsWon[w]}-${a.setsWon[1 - w]}`],
        ['Exact number of sets', retired ? settleExactSets() : String(a.sets.filter(s => s.done).length)],
        ['Tiebreak in match', retired && !a.sets.some(s => s.tiebreak) ? 'Void (retired, not yet decided)' : a.sets.some(s => s.tiebreak) ? 'Yes' : 'No', 'A match tiebreak (super tiebreak) doesn\'t count'],
        ['Any set to nil (6-0)', retired && !a.sets.some(s => s.done && !s.superTb && Math.min(s.a, s.b) === 0) ? 'Void (retired, not yet decided)' : a.sets.some(s => s.done && !s.superTb && Math.min(s.a, s.b) === 0) ? 'Yes' : 'No'],
        ...[0, 1].map(p => [`${P(p)} to win a set`, a.setsWon[p] > 0 ? 'Yes' : retired ? 'Void (retired, not yet decided)' : 'No']),
        ...[0, 1].map(p => [`${P(p)} to win exactly 1 set / exactly 2 sets`, retired ? 'Void (retired, not yet decided)' : `${a.setsWon[p] === 1 ? 'Yes' : 'No'} / ${a.setsWon[p] === 2 ? 'Yes' : 'No'}`]),
      );
      if (a.sets[0]?.done && w != null) rows.match.push(['1st set winner / match winner', retired ? 'Void (retirement)' : `${P(a.sets[0].winner)} / ${P(w)}`]);
      a.sets.forEach((s, i) => {
        rows.sets.push(s.done ? [`Set ${i + 1}`, P(s.winner), `${setScore(s)} · ${s.superTb ? 'counts as 1 game' : `${s.a + s.b} games (${(s.a + s.b) % 2 ? 'odd' : 'even'})`}${s.tiebreak ? ' · tiebreak' : ''}`]
          : [`Set ${i + 1}`, retired ? 'Not finished (void unless decided)' : 'In progress', `${s.a}-${s.b} ${retired ? 'at the retirement' : 'so far'}`]);
      });
      rows.games.push(retired
        ? ['Total games', `${a.totalGames} at the retirement`, 'Odd/even void; Over/Under only if already decided — use the tool below']
        : ['Total games', String(a.totalGames), `${a.totalGames % 2 ? 'Odd' : 'Even'} · a match tiebreak counts as one game`],
        [`${A} games`, String(a.games[0])], [`${B} games`, String(a.games[1])],
        ['Games margin', a.games[0] === a.games[1] ? 'Level' : `${P(a.games[0] > a.games[1] ? 0 : 1)} by ${Math.abs(a.games[0] - a.games[1])}`],
        ['Sets margin', a.setsWon[0] === a.setsWon[1] ? `Level ${a.setsWon[0]}-${a.setsWon[1]}` : `${P(a.setsWon[0] > a.setsWon[1] ? 0 : 1)} ${Math.max(...a.setsWon)}-${Math.min(...a.setsWon)}`],
      );
    }
    function settleExactSets() {
      if (!ranges) return 'Void (retired)';
      const [lo, hi] = ranges.ts;
      return lo === hi ? `${lo} (decided before the retirement)` : 'Void (retired)';
    }

    // Handicap / totals tool. market: 'games-handicap' | 'sets-handicap' | 'total-games' | 'player-games' | 'set-games' |
    // 'set-handicap' | 'total-sets'; side: 0/1 (player) ; ou: 'over'|'under' ; set: 1-based for set markets.
    function line({ market, side = 0, value, ou = 'over', set = 1 }) {
      const sign = side === 0 ? 1 : -1;
      const OU = t => (ou === 'over' ? t - value : value - t);
      switch (market) {
        case 'games-handicap': return { label: settle('gm', x => sign * x + value, a.games[0] - a.games[1]), detail: `${P(side)} games ${a.games[side]}-${a.games[1 - side]}` };
        case 'sets-handicap': return { label: settle('sm', x => sign * x + value, a.setsWon[0] - a.setsWon[1]), detail: `${P(side)} sets ${a.setsWon[side]}-${a.setsWon[1 - side]}` };
        case 'total-games': return { label: settle('tg', OU, a.totalGames), detail: `Total games ${a.totalGames}` };
        case 'player-games': return { label: settle(side === 0 ? 'ga' : 'gb', OU, a.games[side]), detail: `${P(side)} games ${a.games[side]}` };
        case 'total-sets': return { label: settle('ts', OU, a.sets.filter(s => s.done).length), detail: `Sets played ${a.sets.filter(s => s.done).length}` };
        case 'set-games': case 'set-handicap': {
          const s = a.sets[set - 1];
          if (!s) return { label: retired ? 'Void (set not played)' : 'Set not played', detail: '' };
          if (!s.done) {
            if (market === 'set-games' && ou === 'over' && s.a + s.b > value) return { label: 'Win (decided before the retirement)', detail: `Set ${set}: ${s.a}-${s.b}` };
            if (market === 'set-games' && ou === 'under' && s.a + s.b > value) return { label: 'Loss (decided before the retirement)', detail: `Set ${set}: ${s.a}-${s.b}` };
            return { label: 'Void (set not finished)', detail: `Set ${set}: ${s.a}-${s.b}` };
          }
          const g = s.games;
          if (market === 'set-games') return { label: verdict(OU(g[0] + g[1])), detail: `Set ${set}: ${setScore(s)}, ${g[0] + g[1]} game${g[0] + g[1] === 1 ? '' : 's'}` };
          return { label: verdict(sign * (g[0] - g[1]) + value), detail: `Set ${set}: ${P(side)} ${g[side]}-${g[1 - side]}` };
        }
        default: return { label: '?', detail: '' };
      }
    }

    return { ...a, players: m.players, score, rows, notes, retired, walkover, done, bestOf: m.bestOf, line, ranges };
  }

  // ESPN competition -> match input for compute().
  function fromEspn(c, tournamentName) {
    const comps = c.competitors || [];
    const name = x => x.athlete?.displayName || x.roster?.displayName || x.team?.displayName || '?';
    const doubles = comps.some(x => x.roster?.athletes?.length > 1) || /doubles/i.test(c.type?.text || '');
    const ls = x => (x.linescores || []).map(l => ({ v: Number(l.value), tb: l.tiebreak != null ? Number(l.tiebreak) : null }));
    const [l0, l1] = comps.map(ls);
    const sets = (l0 || []).map((s, i) => [s.v, l1?.[i]?.v ?? 0, s.tb, l1?.[i]?.tb ?? null]);
    const winner = comps.findIndex(x => x.winner);
    const slamMen = SLAMS.test(tournamentName || '') && /men's singles/i.test(c.type?.text || '') && !/women/i.test(c.type?.text || '') && !/qualif/i.test(c.round?.displayName || '');
    const maxSets = Math.max(0, ...[0, 1].map(p => sets.filter(([x, y]) => (p === 0 ? x > y : y > x) && setDone(x, y, false, isShort(sets))).length));
    const bestOf = slamMen || maxSets >= 3 ? 5 : 3;
    return {
      players: comps.map(name), seeds: comps.map(x => x.seed || x.curatedRank?.current || ''), sets, winner: winner >= 0 ? winner : null,
      status: c.status?.type?.name || '', statusText: c.status?.type?.detail || '', note: c.notes?.[0]?.text || '', bestOf, doubles,
      round: c.round?.displayName || '', draw: c.type?.text || '', date: c.date,
    };
  }

  const api = { compute, analyze, fromEspn, setDone, remainingRanges };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TennisMarkets = api;
})(typeof window !== 'undefined' ? window : globalThis);
