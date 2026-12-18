// Settles basketball team markets and player props from ESPN game data, following the sportsbook's basketball house
// rules (pasted by the user). Handles NBA (4 x 12-minute quarters) and men's college (2 x 20-minute halves). Works in the browser (window.NBAMarkets) and in Node (module.exports) for testing.
(function (root) {
  const sum = a => a.reduce((x, y) => x + y, 0);
  // Period names: Q1-Q4 for quarters, 1H/2H for halves, then OT, 2OT, ...
  const periodLabel = (n, reg = 4) => (n <= reg ? (reg === 2 ? `${n}H` : `Q${n}`) : (n === reg + 1 ? 'OT' : `${n - reg}OT`));
  const num = v => { const m = String(v ?? '').match(/^\s*([-+]?\d+(?:\.\d+)?)/); return m ? Number(m[1]) : 0; };
  const FT = /free ?throw/i;   // NBA: "Free Throw - 1 of 2"; college: "MadeFreeThrow"

  // Minutes elapsed in the game at a play: regulation periods of `pm` minutes (12 NBA, 20 college), 5-minute overtimes.
  function elapsed(period, clock, reg = 4, pm = 12) {
    // ESPN shows "4:32", or just seconds ("39.5") in the last minute of a period.
    const c = String(clock || '0');
    const left = c.includes(':') ? Number(c.split(':')[0]) + Number(c.split(':')[1]) / 60 : Number(c) / 60;
    const len = period <= reg ? pm : 5;
    const before = period <= reg ? (period - 1) * pm : reg * pm + (period - reg - 1) * 5;
    return before + (len - left);
  }

  function topOf(list, how) {
    const best = how === 'max' ? Math.max(...list.map(x => x[1])) : Math.min(...list.map(x => x[1]));
    const tied = list.filter(x => x[1] === best).map(x => x[0]);
    return tied.length > 1 ? `Tie: ${tied.join(' & ')} (${best}) – dead heat` : `${tied[0]} (${best})`;
  }

  function compute(data, opts = {}) {
    const REG = opts.regPeriods || 4, PM = opts.periodMinutes || 12, HALF = REG / 2;
    const quartersGame = REG === 4;
    const qLabel = n => periodLabel(n, REG);
    const comp = data.header.competitions[0];
    const side = ha => {
      const c = comp.competitors.find(x => x.homeAway === ha);
      return { id: c.team.id, abbr: c.team.abbreviation, lines: (c.linescores || []).map(l => Number(l.displayValue ?? 0)), score: Number(c.score ?? 0) };
    };
    const away = side('away'), home = side('home');
    const byId = { [away.id]: away, [home.id]: home };
    const other = t => (t === away ? home : away);
    const completed = !!comp.status?.type?.completed;
    const nPeriods = Math.max(away.lines.length, home.lines.length, REG);
    const range = (t, a, b) => sum(t.lines.slice(a, b));
    const q = (t, i) => t.lines[i] ?? 0;

    // ---------- team markets ----------
    const periods = [
      ...(quartersGame ? [0, 1, 2, 3].map(i => ({ key: `Q${i + 1}`, label: `Q${i + 1}`, a: q(away, i), h: q(home, i) })) : []),
      ...(nPeriods > REG ? [{ key: 'OT', label: nPeriods > REG + 1 ? `Overtime (${nPeriods - REG})` : 'Overtime', a: range(away, REG), h: range(home, REG), ot: true }] : []),
      { key: 'H1', label: '1st Half', a: range(away, 0, HALF), h: range(home, 0, HALF) },
      ...(!quartersGame && nPeriods > REG ? [{ key: 'H2R', label: '2nd Half (no OT)', a: range(away, HALF, REG), h: range(home, HALF, REG) }] : []),
      { key: 'H2', label: '2nd Half (incl. OT)', a: range(away, HALF), h: range(home, HALF) },
      { key: 'REG', label: 'Regulation', a: range(away, 0, REG), h: range(home, 0, REG) },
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
    rows.game.push(['Overtime played', nPeriods > REG ? `Yes (${nPeriods - REG})` : 'No', `Regulation ended ${away.abbr} ${reg.a} – ${home.abbr} ${reg.h}.`]);
    rows.game.push(['Winning margin', g.winner === 'Tie' ? 'Tie' : `${g.winner} by ${g.margin}`, 'Includes OT.']);
    rows.game.push(['Winning margin (with tie option)', reg.winner === 'Tie' ? 'Tie (0)' : `${reg.winner} by ${reg.margin}`, 'Regulation only when a tie option is offered.']);
    rows.game.push(['Correct score', `${away.abbr} ${g.a} – ${home.abbr} ${g.h}`, 'Includes OT.']);
    rows.game.push(['Total points', String(g.total), `Includes OT. Regulation total ${reg.total}.`]);
    rows.game.push(['Double result (HT / FT)', `${P.H1.winner} / ${g.winner}`, 'Full time includes OT.']);
    const halves = [['1st Half', P.H1.total], ['2nd Half', range(away, HALF, REG) + range(home, HALF, REG)]];
    rows.game.push(['Highest scoring half', topOf(halves, 'max'), `Regulation only (${halves.map(h => `${h[0]} ${h[1]}`).join(', ')}).`]);
    rows.game.push(['Lowest scoring half', topOf(halves, 'min'), 'Regulation only.']);
    if (quartersGame) {
      const quarters = [0, 1, 2, 3].map(i => [`Q${i + 1}`, q(away, i) + q(home, i)]);
      rows.game.push(['Highest scoring quarter', topOf(quarters, 'max'), `Regulation only (${quarters.map(x => `${x[0]} ${x[1]}`).join(', ')}).`]);
      rows.game.push(['Lowest scoring quarter', topOf(quarters, 'min'), 'Regulation only.']);
    }
    // Comeback: the team trailing going into the last regulation period wins (after Q3 in the NBA, at half-time in college).
    const before = { a: range(away, 0, REG - 1), h: range(home, 0, REG - 1) };
    const trailing = before.a < before.h ? away : before.h < before.a ? home : null;
    const lastName = quartersGame ? '4th quarter comeback' : 'Comeback after trailing at half-time';
    const beforeName = quartersGame ? 'After Q3' : 'At half-time';
    rows.game.push([lastName, trailing && g.winner === trailing.abbr ? `Yes (${trailing.abbr})` : 'No',
      `${beforeName}: ${away.abbr} ${before.a} – ${home.abbr} ${before.h}. Yes only if the team trailing then wins (incl. OT).`]);
    const qcs = Array.from({ length: REG }, (_, i) => `${qLabel(i + 1)} ${range(away, 0, i + 1)}–${range(home, 0, i + 1)}`).join(' · ');
    rows.game.push([quartersGame ? 'Quarter correct score' : 'Score at the end of each half', qcs,
      `Game score (${away.abbr}–${home.abbr}) at the end of each ${quartersGame ? 'quarter' : 'half'}; OT not counted.`]);

    // ---------- plays ----------
    // ESPN's list is in game order. Don't sort by sequenceNumber: plays corrected after the game get late sequence
    // numbers (free throws at 2:54 of the 4th numbered after the final buzzer), which would move them to the end.
    const plays = [...(data.plays || [])];
    const scoring = plays.filter(p => p.scoringPlay && byId[p.team?.id] && Number(p.scoreValue) > 0);
    // Running score from each play's points, in game order. ESPN's own awayScore/homeScore can leave out a corrected
    // play (it stays 2 points short after it), while the points of the plays always add up to the final score.
    const run = new Map();
    {
      let ra = 0, rh = 0;
      for (const p of scoring) { if (p.team.id === away.id) ra += Number(p.scoreValue); else rh += Number(p.scoreValue); run.set(p, { a: ra, h: rh }); }
    }
    const scoreAt = p => run.get(p) || { a: Number(p.awayScore), h: Number(p.homeScore) };
    const firstScore = scoring[0], lastScore = scoring[scoring.length - 1];
    const when = p => `${qLabel(p.period?.number)} ${p.clock?.displayValue}`;
    rows.scoring.push(['First team to score', firstScore ? `${byId[firstScore.team.id].abbr} (${when(firstScore)}: ${firstScore.text})` : 'Void (no score)', 'Free throws count.']);
    rows.scoring.push(['Last team to score', lastScore ? `${byId[lastScore.team.id].abbr} (${when(lastScore)}: ${lastScore.text})` : 'Void', 'Includes OT.']);
    const lastP = scoring.length ? scoreAt(lastScore) : null;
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
      GAME: { label: 'Game (incl. OT)', from: 1, to: 99 }, H1: { label: '1st Half', from: 1, to: HALF },
      H2: { label: '2nd Half (incl. OT)', from: HALF + 1, to: 99 },
      ...(quartersGame ? {
        Q1: { label: '1st Quarter', from: 1, to: 1 }, Q2: { label: '2nd Quarter', from: 2, to: 2 },
        Q3: { label: '3rd Quarter', from: 3, to: 3 }, Q4: { label: '4th Quarter', from: 4, to: 4 },
      } : {}),
    };
    function race(x, key = 'GAME') {
      const per = RACE_PERIODS[key];
      const base = { a: range(away, 0, per.from - 1), h: range(home, 0, per.from - 1) };
      const reached = {};
      for (const p of scoring) {
        const n = p.period?.number;
        if (n < per.from || n > per.to) continue;
        const sc = scoreAt(p);
        for (const [t, k] of [[away, 'a'], [home, 'h']]) {
          const pts = sc[k] - (t === away ? base.a : base.h);
          if (pts >= x && !reached[t.abbr]) reached[t.abbr] = { when: when(p), min: elapsed(n, p.clock?.displayValue, REG, PM) };
        }
      }
      const order = Object.entries(reached).sort((a, b) => a[1].min - b[1].min);
      return { winner: order[0]?.[0] || 'Neither', reached };
    }
    function xthPoint(x) {
      for (const p of scoring) {
        const total = scoreAt(p).a + scoreAt(p).h;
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
        const isFT = FT.test(type) || FT.test(text), three = Number(p.pointsAttempted) === 3 || Number(p.scoreValue) === 3;
        if (isFT) { add(ids[0], n, 'fta'); if (p.scoringPlay) { add(ids[0], n, 'ftm'); add(ids[0], n, 'pts', 1); } }
        else {
          // A missed end-of-quarter heave isn't a field goal attempt in the official box score (ESPN's play-by-play lists it).
          const missedHeave = /heave/i.test(type + ' ' + text) && !p.scoringPlay;
          if (!missedHeave) { add(ids[0], n, 'fga'); if (three) add(ids[0], n, 'tpa'); }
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
      // College play-by-play logs steals and blocks as their own plays ("X Steal.", "X Block.").
      if (type === 'Steal' && ids[0]) add(ids[0], n, 'stl');
      if (type === 'Block Shot' && ids[0]) add(ids[0], n, 'blk');
      if (/Rebound/i.test(type) && ids[0] && box[ids[0]]) { add(ids[0], n, 'reb'); firsts.reb ??= { id: ids[0], p }; }
      if (/turnover/i.test(type) || /turnover/i.test(text)) {
        if (ids[0]) add(ids[0], n, 'to');
        if (/steals\)/i.test(text) && ids[1]) add(ids[1], n, 'stl');
      }
    }

    // ---------- who was on the court ----------
    // Starters at the opening tip, then every substitution (ESPN logs the changes between periods as substitutions at the
    // start of the period). A player seen in a play (not a foul or technical, which can be called on the bench) while not
    // on the court is put on from that moment. Checked against the NBA game books: every player's minutes in every
    // quarter matched to the second (4 games, 338 lines); total minutes match ESPN's box score for 99.6% of players.
    // A player whose rebuilt minutes don't match the box score (an ESPN substitution missing) is marked unsure.
    const court = (() => {
      const len = n => (n <= REG ? PM : 5) * 60;
      const sec = c => { c = String(c ?? '0'); return c.includes(':') ? Number(c.split(':')[0]) * 60 + Number(c.split(':')[1]) : Number(c); };
      const on = new Set(Object.values(box).filter(b => b.starter).map(b => b.id));
      const time = {}, since = {}, doubt = new Set();
      const add = (id, n, from, to) => { const e = ((time[id] ??= {})[n] ??= { sec: 0, stints: [] }); e.sec += Math.max(0, from - to); e.stints.push([from, to]); };
      let per = 0;
      for (const p of plays) {
        const n = p.period?.number; if (!n) continue;
        if (n !== per) { if (per) for (const id of on) add(id, per, since[id], 0); per = n; for (const id of on) since[id] = len(n); }
        const c = sec(p.clock?.displayValue);
        const ids = (p.participants || []).map(x => x.athlete?.id).filter(id => box[id]);
        if (/substitution/i.test(p.type?.text || '')) {
          const [inn, outId] = (p.participants || []).map(x => x.athlete?.id);
          if (outId && box[outId]) { if (!on.has(outId)) { doubt.add(outId); since[outId] = len(n); } add(outId, n, since[outId], c); on.delete(outId); }
          if (inn && box[inn]) { on.add(inn); since[inn] = c; }
          continue;
        }
        if (/technical|eject|foul/i.test(`${p.type?.text || ''} ${p.text || ''}`)) continue;
        for (const id of ids) if (!on.has(id)) { doubt.add(id); on.add(id); since[id] = c; }
      }
      // Still on the court: up to the current clock of a live game, or the end of the period.
      if (per) { const lastClock = completed ? 0 : sec(plays[plays.length - 1]?.clock?.displayValue); for (const id of on) add(id, per, since[id], completed ? 0 : lastClock); }
      const sure = {};
      for (const b of Object.values(box)) {
        const total = Object.values(time[b.id] || {}).reduce((x, e) => x + e.sec, 0);
        const boxMin = Number(String(b.st.minutes ?? '0').split(':')[0]) || 0;
        sure[b.id] = !completed || Math.abs(total - boxMin * 60) <= 60;
      }
      const secsIn = (id, from, to) => Object.entries(time[id] || {}).filter(([n]) => n >= from && n <= to).reduce((x, [, e]) => x + e.sec, 0);
      // Usable only when the feed logs substitutions and nearly every player's minutes add up.
      const playedIds = Object.values(box).filter(b => b.played).map(b => b.id);
      const reliable = plays.some(p => /substitution/i.test(p.type?.text || '')) && playedIds.filter(id => sure[id]).length >= 0.9 * playedIds.length;
      // Fair Play (NBA): players on the court in the 1st half who never came back. During a game, listed once the
      // 2nd half has had a full quarter's worth of time (the 4th quarter has started) so a resting player isn't flagged.
      const curPer = per;
      function firstHalfExits() {
        if (!reliable || (!completed && curPer < HALF + 2)) return [];
        const out = [];
        for (const b of Object.values(box)) {
          if (!b.played || !time[b.id]) continue;
          const first = secsIn(b.id, 1, HALF), later = secsIn(b.id, HALF + 1, 99);
          if (!first || later || on.has(b.id)) continue;
          const lastPer = Math.max(...Object.keys(time[b.id]).map(Number));
          const lastExit = Math.min(...time[b.id][lastPer].stints.map(x => x[1]));
          out.push({ id: b.id, name: b.name, team: b.team, starter: b.starter, lastPer, lastExit, firstHalfSec: first, sure: sure[b.id] });
        }
        return out.sort((a, b) => a.lastPer - b.lastPer || b.lastExit - a.lastExit);
      }
      return { time, sure, secsIn, onNow: on, reliable, firstHalfExits };
    })();

    const PROP_PERIODS = [

      { key: 'GAME', label: 'Full game', from: 1, to: 99 }, { key: 'H1', label: '1st Half', from: 1, to: HALF },
      { key: 'H2', label: '2nd Half (no OT)', from: HALF + 1, to: REG },
      ...(quartersGame ? [
        { key: 'Q1', label: '1st Quarter', from: 1, to: 1 }, { key: 'Q2', label: '2nd Quarter', from: 2, to: 2 },
        { key: 'Q3', label: '3rd Quarter', from: 3, to: 3 }, { key: 'Q4', label: '4th Quarter (no OT)', from: 4, to: 4 },
      ] : []),
      ...(nPeriods > REG ? [{ key: 'OT', label: 'Overtime', from: REG + 1, to: 99 }] : []),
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
        // Time on the court in this period (period props need at least 1 second in the period).
        const perSec = court.secsIn(b.id, per.from, per.to);
        const ten = ['pts', 'reb', 'ast', 'stl', 'blk'].filter(k => s[k] >= 10).length;
        out.push({
          ...s, id: b.id, name: b.name, team: b.team, starter: b.starter, played: b.played, reason: b.reason,
          perSec, inPeriod: perSec > 0, courtSure: court.sure[b.id],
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
      check: { byPeriod, box }, court,
    };
  }

  const api = { compute, elapsed };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NBAMarkets = api;
})(typeof window !== 'undefined' ? window : globalThis);
