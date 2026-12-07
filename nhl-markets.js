// Settles NHL team markets and player props from ESPN game data, following the sportsbook's ice hockey house rules
// (pasted by the user). Works in the browser (window.NHLMarkets) and in Node (module.exports) for testing.
(function (root) {
  const sum = a => a.reduce((x, y) => x + y, 0);
  const num = v => (v == null || v === '' || v === '--' ? 0 : Number(v));

  function topOf(list, how, tieWord = 'dead heat') {
    const best = how === 'max' ? Math.max(...list.map(x => x[1])) : Math.min(...list.map(x => x[1]));
    const tied = list.filter(x => x[1] === best).map(x => x[0]);
    return tied.length > 1 ? `Tie: ${tied.join(' & ')} (${best}) – ${tieWord}` : `${tied[0]} (${best})`;
  }

  // "m:ss" -> seconds
  const secs = c => { const [m, s] = String(c || '0:00').split(':').map(Number); return (m || 0) * 60 + (s || 0); };
  const mmss = t => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`;

  function compute(data) {
    const comp = data.header.competitions[0];
    const status = comp.status?.type || {};
    const shootout = /\bSO\b/.test(`${status.detail || ''} ${status.shortDetail || ''}`);
    const playoffs = Number(data.header.season?.type) === 3;
    const side = ha => {
      const c = comp.competitors.find(x => x.homeAway === ha);
      return { id: c.team.id, abbr: c.team.abbreviation, name: c.team.displayName, lines: (c.linescores || []).map(l => Number(l.displayValue ?? 0)), score: Number(c.score ?? 0) };
    };
    const away = side('away'), home = side('home');
    const byId = { [away.id]: away, [home.id]: home };
    const other = t => (t === away ? home : away);
    const completed = !!status.completed;
    const nLines = Math.max(away.lines.length, home.lines.length, 3);
    // Linescore columns: P1, P2, P3, then overtime period(s), then the shootout column when there was one.
    const otCols = Math.max(0, nLines - 3 - (shootout ? 1 : 0));
    const per = (t, i) => t.lines[i] ?? 0;
    const reg = t => sum(t.lines.slice(0, 3));
    const ot = t => sum(t.lines.slice(3, 3 + otCols));
    const so = t => (shootout ? (t.lines[nLines - 1] ?? 0) : 0);
    const periodName = n => (n <= 3 ? `P${n}` : (n - 3 <= otCols ? (otCols > 1 ? `OT${n - 3}` : 'OT') : 'SO'));
    const rows = { game: [], scoring: [], notes: [] };
    if (!completed) rows.notes.push('Game not final: results below are as of now and can change.');

    const R = { a: reg(away), h: reg(home) }, F = { a: away.score, h: home.score };
    const res = (a, h) => (a > h ? away.abbr : h > a ? home.abbr : 'Tie');
    const periods = [
      ...[0, 1, 2].map(i => ({ label: `Period ${i + 1}`, a: per(away, i), h: per(home, i) })),
      ...(otCols ? [{ label: otCols > 1 ? `Overtime (${otCols})` : 'Overtime', a: ot(away), h: ot(home), dim: true }] : []),
      ...(shootout ? [{ label: 'Shootout (winner +1)', a: so(away), h: so(home), dim: true }] : []),
      { label: 'Regulation (60 min)', a: R.a, h: R.h },
      { label: 'Full game (incl. OT/SO)', a: F.a, h: F.h },
    ].map(p => ({ ...p, total: p.a + p.h, winner: res(p.a, p.h), margin: Math.abs(p.a - p.h) }));

    // ---------- game result ----------
    const fw = res(F.a, F.h), rw = res(R.a, R.h);
    rows.game.push(['Moneyline (2-way)', fw === 'Tie' ? 'Push (tie)' : fw, `Includes OT and shootout${shootout ? ' (decided by shootout)' : otCols ? ' (decided in OT)' : ''}.`]);
    rows.game.push(['Moneyline (3-way) / 60-minute result', rw, 'End of regulation; OT and shootout not counted. If the game went to OT, "Tie" wins.']);
    const dc = rw === 'Tie' ? [`${away.abbr}/Tie`, `${home.abbr}/Tie`] : [`${rw}/Tie`, `${away.abbr}/${home.abbr}`];
    rows.game.push(['Double chance (regulation)', `${dc.join(' and ')} win`, 'Excludes OT and shootout.']);
    rows.game.push(['Puck line / spread', fw === 'Tie' ? 'Tie' : `${fw} by ${Math.abs(F.a - F.h)}`, `Final ${away.abbr} ${F.a} – ${home.abbr} ${F.h}, incl. OT${shootout ? ' and the shootout goal' : ''}.`]);
    rows.game.push(['Winning margin', fw === 'Tie' ? 'Tie' : `${fw} by ${Math.abs(F.a - F.h)}`, 'Includes OT and the shootout goal.']);
    rows.game.push(['Correct score', `${away.abbr} ${R.a} – ${home.abbr} ${R.h}`, `Regulation only by default. Including OT/SO: ${away.abbr} ${F.a} – ${home.abbr} ${F.h}.`]);
    rows.game.push(['Total goals', String(F.a + F.h), `Includes OT${shootout ? ' and the shootout goal' : ''}. Regulation total ${R.a + R.h}.`]);
    const oe = n => (n % 2 ? 'Odd' : 'Even');
    rows.game.push(['Total goals odd/even', `${oe(F.a + F.h)} (${F.a + F.h})`, `Regulation: ${oe(R.a + R.h)} (${R.a + R.h}); periods: ${[0, 1, 2].map(i => `P${i + 1} ${oe(per(away, i) + per(home, i))}`).join(', ')}.`]);
    rows.game.push(['Overtime / shootout', shootout ? 'Shootout' : otCols ? 'Overtime' : 'No', `Regulation ended ${away.abbr} ${R.a} – ${home.abbr} ${R.h}.`]);
    const pTot = [0, 1, 2].map(i => [`Period ${i + 1}`, per(away, i) + per(home, i)]);
    rows.game.push(['Highest scoring period', topOf(pTot, 'max', '"Tie" wins if offered, otherwise dead heat'), `Regulation only (${pTot.map(p => `${p[0].replace('eriod ', '')} ${p[1]}`).join(', ')}).`]);
    rows.game.push(['Both teams to score', R.a > 0 && R.h > 0 ? 'Yes' : 'No', 'Regulation only.']);
    for (const t of [away, home]) {
      const all = [0, 1, 2].every(i => per(t, i) > 0);
      rows.game.push([`${t.abbr} to score in all periods`, all ? 'Yes' : 'No', `${[0, 1, 2].map(i => `P${i + 1} ${per(t, i)}`).join(', ')}; excludes OT/SO.`]);
    }
    const winner = fw === away.abbr ? away : fw === home.abbr ? home : null;
    rows.game.push(['Win to nil (shutout win)', winner && reg(other(winner)) === 0 ? `Yes (${winner.abbr})` : 'No', 'Winner conceded no goals in regulation.']);
    for (const t of [away, home]) {
      const leads = [1, 2, 3].map(n => sum(t.lines.slice(0, n)) > sum(other(t).lines.slice(0, n)));
      rows.game.push([`Wire to wire: ${t.abbr}`, leads.every(Boolean) && fw === t.abbr ? 'Yes' : 'No', `Led after ${leads.map((l, i) => `P${i + 1} ${l ? '✓' : '✗'}`).join(' ')}.`]);
    }

    // ---------- goals ----------
    const plays = [...(data.plays || [])].sort((a, b) => Number(a.sequenceNumber) - Number(b.sequenceNumber));
    const isSO = p => p.period?.displayValue === 'SO' || (shootout && p.period?.number === 3 + otCols + 1);
    const goals = plays.filter(p => p.scoringPlay && !isSO(p) && byId[p.team?.id]);
    const role = (p, r) => (p.participants || []).filter(x => x.type === r).map(x => x.athlete?.id);
    // ESPN's NHL clock counts up (time elapsed in the period, as on NHL game sheets). Elapsed game time:
    const gameSec = p => ((p.period?.number || 1) - 1) * 20 * 60 + secs(p.clock?.displayValue);
    const when = p => `${periodName(p.period?.number)} ${p.clock?.displayValue}`;
    const regGoals = goals.filter(p => p.period?.number <= 3);
    const fg = goals[0];
    rows.scoring.push(['First team to score', fg ? `${byId[fg.team.id].abbr} (${when(fg)})` : 'No goal', '']);
    rows.scoring.push(['First team to score wins game', !fg ? (fw === 'Tie' ? 'Void' : 'No goal') : byId[fg.team.id].abbr === fw ? `Yes (${fw})` : `No (${byId[fg.team.id].abbr} scored first, ${fw} won)`, 'Includes OT.']);
    const t1 = regGoals[0];
    rows.scoring.push(['Time of 1st goal', t1 ? `${mmss(gameSec(t1))} into the game (${when(t1)})` : 'No goal in regulation ("over" wins)', 'Elapsed game time.']);
    const ten = regGoals.filter(p => p.period.number === 1 && gameSec(p) < 600);
    const tenA = ten.filter(p => p.team.id === away.id).length, tenH = ten.length - tenA;
    rows.scoring.push(['First ten minutes (20:00–10:00 of P1)', `${away.abbr} ${tenA} – ${home.abbr} ${tenH}: ${res(tenA, tenH)}`, `Total goals ${ten.length}.`]);
    if (shootout) {
      const soGoals = plays.filter(p => p.scoringPlay && isSO(p));
      rows.scoring.push(['Shootout', `${fw} won`, `Shootout goals: ${soGoals.map(p => p.text.split(' Goal')[0]).join(', ') || '—'}. Shootout goals don't count for goalscorer or player markets.`]);
    }
    if (goals.length !== reg(away) + reg(home) + ot(away) + ot(home)) {
      rows.notes.push(`ESPN's play-by-play has ${goals.length} goals but the score shows ${reg(away) + reg(home) + ot(away) + ot(home)}; goal-order markets may be incomplete.`);
    }

    // Race to X / Xth goal (regulation only unless the market says otherwise)
    const RACE = { GAME: { label: 'Regulation', from: 1, to: 3 }, GAMEOT: { label: 'Game incl. OT', from: 1, to: 99 },
      P1: { label: 'Period 1', from: 1, to: 1 }, P2: { label: 'Period 2', from: 2, to: 2 }, P3: { label: 'Period 3', from: 3, to: 3 } };
    function race(x, key = 'GAME') {
      const r = RACE[key]; const c = { [away.abbr]: 0, [home.abbr]: 0 };
      for (const p of goals) {
        const n = p.period.number; if (n < r.from || n > r.to) continue;
        const t = byId[p.team.id].abbr;
        if (++c[t] >= x) return { winner: t, when: when(p) };
      }
      return { winner: 'Neither', when: '' };
    }
    function xthGoal(x, includeOT = false) {
      const list = includeOT ? goals : regGoals;
      const p = list[x - 1];
      return p ? { team: byId[p.team.id].abbr, when: when(p), text: p.text } : null;
    }

    // ---------- players ----------
    const box = {}, goalies = [];
    for (const t of data.boxscore?.players || []) {
      for (const g of t.statistics || []) {
        for (const a of g.athletes || []) {
          const st = Object.fromEntries((g.keys || g.labels).map((k, i) => [k, a.stats?.[i]]));
          if (g.name === 'goalies') {
            goalies.push({ id: a.athlete.id, name: a.athlete.displayName, team: t.team.abbreviation, st });
          } else if (!box[a.athlete.id]) {
            box[a.athlete.id] = { id: a.athlete.id, name: a.athlete.displayName, team: t.team.abbreviation, st, played: !!st.timeOnIce && st.timeOnIce !== '0:00' };
          }
        }
      }
    }
    // Starting goalie: the one making the team's first save (fallback: first listed).
    for (const t of [away, home]) {
      const first = plays.find(p => p.type?.text === 'Shot' && p.team?.id === other(t).id && role(p, 'saver')[0]);
      const gid = first && role(first, 'saver')[0];
      const list = goalies.filter(g => g.team === t.abbr);
      (list.find(g => g.id === gid) || list[0] || {}).starter = true;
    }

    // Per-period counting stats from the play-by-play (shootouts excluded).
    // sog = shots on goal (saved or scored); miss = missed the net; blkd = own attempts blocked by an opponent.
    const blank = () => ({ g: 0, a: 0, sog: 0, miss: 0, blkd: 0, blk: 0, ppg: 0, ppp: 0, hits: 0 });
    const byPer = {};
    const add = (id, n, k) => { if (id && box[id]) ((byPer[id] ??= {})[n] ??= blank())[k]++; };
    for (const p of plays) {
      if (isSO(p)) continue;
      const n = p.period?.number || 1, type = p.type?.text;
      if (p.scoringPlay) {
        const pp = /power play/i.test(p.strength?.text || '');
        const sc = role(p, 'scorer')[0]; add(sc, n, 'g'); add(sc, n, 'sog'); if (pp) { add(sc, n, 'ppg'); add(sc, n, 'ppp'); }
        for (const a of role(p, 'assister')) { add(a, n, 'a'); if (pp) add(a, n, 'ppp'); }
      } else if (type === 'Shot') add(role(p, 'shooter')[0], n, 'sog');
      else if (type === 'Missed') add(role(p, 'shooter')[0], n, 'miss');
      else if (type === 'Blocked') {
        // A shot that hits a teammate is logged as "blocked" too, but only opponents get credit for a blocked shot.
        const sh = role(p, 'shooter')[0], bl = role(p, 'defender')[0];
        if (bl && box[bl] && box[sh]?.team !== box[bl].team) { add(bl, n, 'blk'); add(sh, n, 'blkd'); }
      }
      else if (type === 'Hit') add(role(p, 'hit-credited')[0], n, 'hits');
    }

    const PROP_PERIODS = [
      { key: 'GAME', label: 'Full game', from: 1, to: 99 },
      { key: 'P1', label: 'Period 1', from: 1, to: 1 }, { key: 'P2', label: 'Period 2', from: 2, to: 2 },
      { key: 'P3', label: 'Period 3 (no OT)', from: 3, to: 3 },
      ...(otCols ? [{ key: 'OT', label: 'Overtime', from: 4, to: 99 }] : []),
    ];
    function players(key = 'GAME') {
      const pr = PROP_PERIODS.find(p => p.key === key) || PROP_PERIODS[0];
      const out = [];
      for (const b of Object.values(box)) {
        const sp = blank();
        for (const [n, v] of Object.entries(byPer[b.id] || {})) {
          if (n < pr.from || n > pr.to) continue;
          for (const k of Object.keys(sp)) sp[k] += v[k];
        }
        let s;
        if (pr.key === 'GAME') {
          const st = b.st;
          // Power-play goals/points aren't in ESPN's box score; they come from the play-by-play (goal strength).
          // ESPN's "S" (shotsTotal) is shots on goal: it matches NHL.com's official SOG; "SM" is missed shots.
          s = { g: num(st.goals), a: num(st.assists), sog: num(st.shotsTotal), miss: num(st.shotsMissed), blkd: sp.blkd, blk: num(st.blockedShots), hits: num(st.hits),
            ppg: sp.ppg, ppp: sp.ppp, toi: st.timeOnIce, pm: st.plusMinus, pim: num(st.penaltyMinutes) };
        } else {
          if (!Object.values(sp).some(Boolean)) continue;
          s = sp;
        }
        const periodsScored = [1, 2, 3].filter(n => (byPer[b.id]?.[n]?.g || 0) > 0).length;
        out.push({ ...s, att: s.sog + s.miss + s.blkd, pts: s.g + s.a, id: b.id, name: b.name, team: b.team, played: b.played, allThree: periodsScored === 3 });
      }
      return out.sort((a, b) => b.pts - a.pts || b.sog - a.sog || a.name.localeCompare(b.name));
    }
    function leaders(key = 'GAME', team = '') {
      const list = players(key).filter(p => !team || p.team === team);
      const top = (k, label) => {
        if (!list.length) return [label, '—'];
        const best = Math.max(...list.map(p => p[k]));
        if (best <= 0) return [label, 'Nobody (0)'];
        const who = list.filter(p => p[k] === best);
        return [label, `${who.length > 6 ? `${who.length} players` : who.map(p => `${p.name} (${p.team})`).join(', ')}: ${best}${who.length > 1 ? ' – dead heat' : ''}`];
      };
      const rowsL = [top('sog', 'Most shots on goal'), top('pts', 'Most points'), top('a', 'Most assists'), top('ppp', 'Most power play points'), top('blk', 'Most blocked shots')];
      if (key === 'GAME') {
        const gl = goalies.filter(g => !team || g.team === team);
        if (gl.length) {
          const best = Math.max(...gl.map(g => num(g.st.saves)));
          const who = gl.filter(g => num(g.st.saves) === best);
          rowsL.push(['Most goalie saves', `${who.map(g => `${g.name} (${g.team})`).join(', ')}: ${best}${who.length > 1 ? ' – dead heat' : ''}`]);
        }
      }
      return rowsL;
    }

    const nameOf = id => box[id]?.name || '?';
    const scorers = goals.map((p, i) => ({
      n: i + 1, name: nameOf(role(p, 'scorer')[0]), team: byId[p.team.id].abbr, when: when(p), period: p.period.number,
      strength: p.strength?.text || '', assists: role(p, 'assister').map(nameOf), text: p.text,
    }));
    const goalieRows = goalies.map(g => ({
      ...g, sv: num(g.st.saves), sa: num(g.st.shotsAgainst), ga: num(g.st.goalsAgainst), toi: g.st.timeOnIce, svPct: g.st.savePct,
      // Shutout: the goalie played the whole game (started and no other goalie for his team played) and allowed no goals.
      fullGame: g.starter && goalies.filter(x => x.team === g.team && x.id !== g.id && x.st.timeOnIce && x.st.timeOnIce !== '0:00').length === 0,
    }));

    return {
      away, home, periods, rows, race, RACE, xthGoal, players, leaders, scorers, goalies: goalieRows,
      propPeriods: PROP_PERIODS.map(p => ({ key: p.key, label: p.label })), shootout, otCols,
      check: { byPer, box },
    };
  }

  const api = { compute };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NHLMarkets = api;
})(typeof window !== 'undefined' ? window : globalThis);
