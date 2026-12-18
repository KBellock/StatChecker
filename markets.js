// Settles team-level football betting markets from ESPN game data, following the Fanatics Sportsbook
// football house rules (pasted by the user). Shared by the NFL and NCAA football pages.
// Works in the browser (window.Markets) and in Node (module.exports) for testing.
(function (root) {
  // NFL play text uses a few team codes that differ from ESPN's.
  const NFL_ALIAS = { HST: 'HOU', LA: 'LAR', CLV: 'CLE', WAS: 'WSH', ARZ: 'ARI', BLT: 'BAL', JAC: 'JAX' };

  const typeOf = p => p?.type?.text || '';
  const isNoPlay = p => /\bNo Play\b/i.test(p?.text || '');
  const KICK_TYPES = /Kickoff|Punt|Field Goal|Extra Point|Two Point|Timeout|End |Coin Toss|Two-minute|End of/i;
  const FG_ATTEMPT = /^(Field Goal Good|Field Goal Missed|Blocked Field Goal|Blocked Field Goal Touchdown)$/;
  const PUNT_TYPE = /Punt/i;
  const INT_TYPE = /Interception/i;
  const FUMBLE_LOST_TYPE = /Fumble Recovery \(Opponent\)|Sack Opp Fumble Recovery|Fumble Return Touchdown/i;

  // The play as it stands: after a replay reversal ESPN repeats the corrected play; college texts append review notes.
  function finalText(t) {
    t = String(t || '');
    const rev = t.lastIndexOf('REVERSED.');
    if (rev !== -1) t = t.slice(rev + 9);
    return t.split(/The previous play is under|\(Original Play:/i)[0];
  }

  function ordinalQ(n) { return n <= 4 ? `Q${n}` : (n === 5 ? 'OT' : `${n - 4}OT`); }
  const sum = a => a.reduce((x, y) => x + y, 0);

  // A scrimmage play: a snap (run, pass, sack, kneel, spike, scramble), not kicks, timeouts or pre-snap fouls.
  function isScrimmage(p) {
    const t = typeOf(p);
    if (!p?.text || KICK_TYPES.test(t)) return false;
    // Pre-snap fouls ("PENALTY on X, False Start … No Play") describe no play before the penalty.
    if (/^\s*(\(\d{1,2}:\d{2}\)\s*)?(PENALTY|Penalty on)\b/.test(p.text)) return false;
    return true;
  }

  // ---------- main ----------
  function compute(data, opts = {}) {
    const league = opts.league || 'nfl';
    const parser = opts.parser;
    const comp = data.header.competitions[0];
    const side = ha => {
      const c = comp.competitors.find(x => x.homeAway === ha);
      return {
        id: c.team.id, abbr: c.team.abbreviation, name: c.team.displayName,
        location: c.team.location || '', nick: c.team.name || '',
        lines: (c.linescores || []).map(l => Number(l.displayValue ?? l.value ?? 0)),
        score: Number(c.score ?? 0),
      };
    };
    const away = side('away'), home = side('home');
    const byId = { [away.id]: away, [home.id]: home };
    const other = t => (t === away ? home : away);
    const completed = !!comp.status?.type?.completed;
    const postseason = Number(data.header.season?.type) === 3;
    const nPeriods = Math.max(away.lines.length, home.lines.length, 4);
    const q = (t, i) => t.lines[i] ?? 0;

    // ---------- periods ----------
    const range = (t, from, to) => sum(t.lines.slice(from, to));
    const periods = [
      ...[0, 1, 2, 3].map(i => ({ key: `Q${i + 1}`, label: `${ordinalQ(i + 1)}`, a: q(away, i), h: q(home, i), ot: false })),
      ...(nPeriods > 4 ? [{ key: 'OT', label: nPeriods > 5 ? `Overtime (${nPeriods - 4} periods)` : 'Overtime', a: range(away, 4), h: range(home, 4), ot: true }] : []),
      { key: 'H1', label: '1st Half', a: range(away, 0, 2), h: range(home, 0, 2) },
      { key: 'H2', label: '2nd Half (incl. OT)', a: range(away, 2), h: range(home, 2), note: 'includes OT' },
      { key: 'REG', label: 'Regulation', a: range(away, 0, 4), h: range(home, 0, 4) },
      { key: 'GAME', label: 'Full game (incl. OT)', a: away.score, h: home.score, note: 'includes OT' },
    ];
    for (const p of periods) {
      p.total = p.a + p.h;
      p.winner = p.a > p.h ? away.abbr : p.h > p.a ? home.abbr : 'Tie';
      p.margin = Math.abs(p.a - p.h);
    }
    const P = Object.fromEntries(periods.map(p => [p.key, p]));
    const resultOf = (a, h) => (a > h ? away.abbr : h > a ? home.abbr : 'Tie');

    const rows = { game: [], scoring: [], firsts: [], each: [], notes: [] };
    if (!completed) rows.notes.push('Game not final: results below are as of now and can change.');

    // ---------- game result ----------
    const g = P.GAME, reg = P.REG;
    rows.game.push(['Moneyline (2-way)', g.winner === 'Tie' ? 'Push (tie)' : g.winner, 'Includes OT; a tie is a push.']);
    const threeWayAtReg = league !== 'nfl' || postseason;
    rows.game.push(['Moneyline (3-way)', threeWayAtReg ? reg.winner : g.winner,
      threeWayAtReg ? (league === 'nfl' ? 'NFL postseason: settled at end of regulation.' : 'NCAA: settled at end of regulation.')
        : 'NFL regular season: settled at end of overtime.']);
    rows.game.push(['Will there be overtime', reg.a === reg.h ? 'Yes' : 'No', `Regulation ended ${away.abbr} ${reg.a} – ${home.abbr} ${reg.h}.`]);
    rows.game.push(['Winning margin', g.winner === 'Tie' ? 'Tie' : `${g.winner} by ${g.margin}`, 'Includes OT.']);
    rows.game.push(['Correct score', `${away.abbr} ${g.a} – ${home.abbr} ${g.h}`, 'Includes OT.']);
    rows.game.push(['Total points', String(g.total), `Includes OT. Regulation total ${reg.total}.`]);
    rows.game.push(['Double result (HT / FT)', `${P.H1.winner} / ${reg.winner}`, 'Half-time / end of regulation; OT not counted.']);
    const halves = [['1st Half', P.H1.total], ['2nd Half', range(away, 2, 4) + range(home, 2, 4)]];
    rows.game.push(['Highest scoring half', topOf(halves, 'max'), `Regulation only (${halves.map(h => `${h[0]} ${h[1]}`).join(', ')}).`]);
    rows.game.push(['Lowest scoring half', topOf(halves, 'min'), 'Regulation only.']);
    const quarters = [0, 1, 2, 3].map(i => [`Q${i + 1}`, q(away, i) + q(home, i)]);
    rows.game.push(['Highest scoring quarter', topOf(quarters, 'max'), `Regulation only (${quarters.map(x => `${x[0]} ${x[1]}`).join(', ')}).`]);
    rows.game.push(['Lowest scoring quarter', topOf(quarters, 'min'), 'Regulation only.']);

    // ---------- plays ----------
    const drives = [...(data.drives?.previous || [])];
    if (data.drives?.current && !drives.some(d => d.id === data.drives.current.id)) drives.push(data.drives.current);
    const plays = [];
    drives.forEach(d => parser?.markPreviousEnds?.(d));   // lets the NFL parser catch stale yardage (see nfl-parse.js)
    drives.forEach((d, di) => (d.plays || []).forEach(p => plays.push({ p, d, di })));

    // ---------- scoring ----------
    const sp = (data.scoringPlays || []).map(s => ({
      team: byId[s.team?.id], type: s.type?.text || '', kind: s.scoringType?.name || '',
      period: s.period?.number, clock: s.clock?.displayValue, a: Number(s.awayScore), h: Number(s.homeScore), text: s.text || '', id: s.id,
    }));
    const first = sp[0], last = sp[sp.length - 1];
    rows.scoring.push(['First team to score', first ? `${first.team?.abbr} (${first.type}, ${ordinalQ(first.period)} ${first.clock})` : 'Void (no score)', 'Void if neither team scores.']);
    rows.scoring.push(['Last team to score', last ? `${last.team?.abbr} (${last.type}, ${ordinalQ(last.period)} ${last.clock})` : 'Void (no score)', 'Includes OT. Extra points and 2-pt tries not counted as separate scores.']);
    rows.scoring.push(['First team to score wins game', !first ? 'Void' : g.winner === 'Tie' ? 'No (game tied)' : first.team?.abbr === g.winner ? `Yes (${g.winner})` : `No (${first.team?.abbr} scored first, ${g.winner} won)`, 'Includes OT.']);
    if (sp.length && (last.a !== g.a || last.h !== g.h)) {
      rows.notes.push(`ESPN's scoring plays end at ${last.a}–${last.h} but the final score is ${g.a}–${g.h}; scoring-order markets may be incomplete.`);
    }

    // Touchdowns: offensive vs defense/special teams
    const playById = new Map(plays.map(x => [x.p.id, x]));
    const tds = sp.filter(s => s.kind === 'touchdown').map(s => {
      const pl = playById.get(s.id);
      const raw = pl?.p?.text || '';
      const offenseId = pl?.d?.team?.id;
      const fake = /punt formation|field goal formation|fake punt|fake field goal/i.test(raw);
      const offensiveType = /^(Passing Touchdown|Rushing Touchdown|Pass Reception|Rush|Fumble Recovery \(Own\))$/.test(s.type);
      const defST = fake || !offensiveType || (offenseId && s.team && offenseId !== s.team.id && !/^(Passing|Rushing) Touchdown$/.test(s.type));
      return { ...s, defST, fake };
    });
    const dst = tds.filter(t => t.defST);
    rows.scoring.push(['Defensive / special teams TD scored', dst.length ? `Yes: ${dst.map(t => `${t.team?.abbr} ${t.fake ? 'fake kick TD' : t.type}`).join('; ')}` : 'No', 'Fake punt / fake field goal TDs count as special teams.']);
    const safeties = sp.filter(s => s.kind === 'safety');
    rows.scoring.push(['Safety scored', safeties.length ? `Yes: ${safeties.map(s => `${s.team?.abbr} (${ordinalQ(s.period)} ${s.clock})`).join('; ')}` : 'No', 'Includes OT.']);

    // Tries after touchdowns, from the scoring summary text: "(X Kick)", "(X PAT failed)", "(… Two-Point Conversion)"
    const tries = { [away.abbr]: { xpA: 0, xpM: 0, twoA: 0, twoM: 0 }, [home.abbr]: { xpA: 0, xpM: 0, twoA: 0, twoM: 0 } };
    for (const t of tds) {
      const k = tries[t.team?.abbr]; if (!k) continue;
      const m = /\(([^()]*)\)\s*$/.exec(t.text.trim()); if (!m) continue;
      const s = m[1];
      if (/two-point/i.test(s)) { k.twoA++; if (!/failed/i.test(s)) k.twoM++; }
      else if (/\bkick\b|\bPAT\b/i.test(s)) { k.xpA++; if (!/failed|blocked|no good|missed/i.test(s)) k.xpM++; }
    }
    const teamsLine = f => `${away.abbr} ${f(tries[away.abbr])} · ${home.abbr} ${f(tries[home.abbr])}`;
    const xpMissed = tries[away.abbr].xpA - tries[away.abbr].xpM + tries[home.abbr].xpA - tries[home.abbr].xpM;
    const xpAtt = tries[away.abbr].xpA + tries[home.abbr].xpA;
    rows.scoring.push(['Extra point missed (any)', xpAtt ? (xpMissed ? `Yes (${xpMissed})` : 'No') : 'Void (no extra point attempted)', teamsLine(k => `${k.xpM}/${k.xpA} made`)]);
    // Two-point conversion tries, from the play-by-play: "TWO-POINT CONVERSION ATTEMPT. … ATTEMPT SUCCEEDS / FAILS", in the
    // touchdown play or a play of its own (a try wiped out by a penalty is marked "No Play"). "DEFENSIVE TWO-POINT ATTEMPT"
    // (the defense returning a blocked kick or a turnover on a try) isn't a two-point conversion and is left out.
    const sideAbbr = { away: away.abbr, home: home.abbr };
    const twoPoint = [];
    let lastScorer = null, prevA = 0, prevH = 0;
    for (const { p } of plays) {
      const a = Number(p.awayScore ?? prevA), h = Number(p.homeScore ?? prevH), txt = p.text || '';
      if (/TOUCHDOWN/i.test(txt) && (a - prevA >= 6 || h - prevH >= 6)) lastScorer = a - prevA >= 6 ? 'away' : 'home';
      const re = /(DEFENSIVE )?TWO-POINT CONVERSION ATTEMPT\.\s*(.*?)\s*ATTEMPT (SUCCEEDS|FAILS)/gi;
      let m;
      while ((m = re.exec(txt))) {
        if (m[1]) continue;
        const noPlay = /No Play/i.test(txt.slice(m.index));
        twoPoint.push({ n: twoPoint.length + 1, team: lastScorer ? sideAbbr[lastScorer] : '', how: m[2].replace(/\.$/, ''), made: /SUCCEEDS/i.test(m[3]),
          noPlay, period: p.period?.number, clock: p.clock?.displayValue });
      }
      prevA = a; prevH = h;
    }
    const tries2 = twoPoint.filter(t => !t.noPlay);
    const twoAtt = tries2.length, twoMade = tries2.filter(t => t.made).length;
    const twoBy = ab => `${tries2.filter(t => t.team === ab && t.made).length}/${tries2.filter(t => t.team === ab).length}`;
    rows.scoring.push(['2-pt conversion attempted', tds.length ? (twoAtt ? `Yes (${twoAtt})` : 'No') : 'Void (no touchdown)', `Made/attempted: ${away.abbr} ${twoBy(away.abbr)} · ${home.abbr} ${twoBy(home.abbr)}. Each try is listed below.`]);
    rows.scoring.push(['2-pt conversion successful', tds.length ? (twoMade ? `Yes (${twoMade})` : 'No') : 'Void (no touchdown)', 'Any successful 2-pt try in the game.']);

    // Kickoffs, in order (touchback markets: "Opening / Next / Xth kickoff to be a touchback"). House rule: void if any
    // penalty is called on the kick, and void for an onside kick.
    const kickTeam = txt => {
      const m = /\bfrom\s+([A-Z]{2,4})\s+\d+/.exec(txt); if (!m) return '';
      // Play text uses NFL codes that can differ from ESPN's team codes.
      const alias = { BLT: 'BAL', WAS: 'WSH', HST: 'HOU', CLV: 'CLE', ARZ: 'ARI', LA: 'LAR' }[m[1]];
      const t = alias && [away.abbr, home.abbr].includes(alias) ? alias : m[1];
      return [away.abbr, home.abbr].find(x => x === t) || [away.abbr, home.abbr].find(x => x[0] === t[0] && x.slice(-1) === t.slice(-1))
        || [away.abbr, home.abbr].find(x => x.slice(0, 2) === t.slice(0, 2)) || t;
    };
    const kickoffs = plays.filter(({ p }) => /kickoff/i.test(typeOf(p))).map(({ p }, i) => {
      const txt = p.text || '';
      let result, touchback;
      if (/onside/i.test(txt)) { result = 'Onside kick'; touchback = 'Void (onside kick)'; }
      else if (/\bpenalty\b/i.test(txt)) { result = /touchback/i.test(txt) ? 'Touchback, with a penalty' : 'Penalty on the kick'; touchback = `Void (penalty${/declined/i.test(txt) ? ', declined' : ''}${/No Play/i.test(txt) ? ', kicked again' : ''})`; }
      else if (/touchback/i.test(txt)) { result = 'Touchback'; touchback = 'Yes'; }
      else if (/out of bounds/i.test(txt) && !/\bfor (-?\d+ yards?|no gain)/i.test(txt.split(/FUMBLE/i)[0])) { result = 'Out of bounds'; touchback = 'No'; }
      else if (/fair catch/i.test(txt)) { result = 'Fair catch'; touchback = 'No'; }
      else if (/touchdown/i.test(txt) || /Return Touchdown/i.test(typeOf(p))) { result = 'Returned for a touchdown'; touchback = 'No'; }
      else { result = 'Returned'; touchback = 'No'; }
      // ESPN's "start" team on a kickoff is the kicking team (308 of 308 NFL kickoffs checked); the play text as a fallback.
      const startTeam = [away, home].find(t => t.id === p.start?.team?.id)?.abbr;
      return { n: i + 1, team: startTeam || kickTeam(txt), period: p.period?.number, clock: p.clock?.displayValue, result, touchback, text: txt };
    });

    // Field goals from the plays
    const fgs = plays.filter(x => FG_ATTEMPT.test(typeOf(x.p)) && !isNoPlay(x.p));
    const fgBy = t => fgs.filter(x => x.p.start?.team?.id === t.id);
    const fgLine = t => `${fgBy(t).filter(x => typeOf(x.p) === 'Field Goal Good').length}/${fgBy(t).length}`;
    const fgMissed = fgs.filter(x => typeOf(x.p) !== 'Field Goal Good').length;
    rows.scoring.push(['Field goal missed (any)', fgs.length ? (fgMissed ? `Yes (${fgMissed})` : 'No') : 'Void (no field goal attempted)', `Made/attempted: ${away.abbr} ${fgLine(away)} · ${home.abbr} ${fgLine(home)}`]);
    const tdCount = t => tds.filter(x => x.team === t).length;
    rows.scoring.push(['Touchdowns', `${tds.length} total`, `${away.abbr} ${tdCount(away)} · ${home.abbr} ${tdCount(home)}${dst.length ? ` (${dst.length} defense/special teams)` : ''}`]);

    // ---------- race to X ----------
    // Score timeline: cumulative score after each scoring play (includes the try after a TD).
    const startOf = idx => ({ a: range(away, 0, idx), h: range(home, 0, idx) });
    const RACE_PERIODS = {
      GAME: { label: 'Game (incl. OT)', from: 1, to: 99 },
      H1: { label: '1st Half', from: 1, to: 2 }, H2: { label: '2nd Half (incl. OT)', from: 3, to: 99 },
      Q1: { label: '1st Quarter', from: 1, to: 1 }, Q2: { label: '2nd Quarter', from: 2, to: 2 },
      Q3: { label: '3rd Quarter', from: 3, to: 3 }, Q4: { label: '4th Quarter', from: 4, to: 4 },
    };
    function race(x, periodKey = 'GAME') {
      const per = RACE_PERIODS[periodKey];
      const base = startOf(per.from - 1);
      for (const s of sp) {
        if (s.period < per.from || s.period > per.to) continue;
        if (s.a - base.a >= x) return { winner: away.abbr, when: `${ordinalQ(s.period)} ${s.clock}` };
        if (s.h - base.h >= x) return { winner: home.abbr, when: `${ordinalQ(s.period)} ${s.clock}` };
      }
      return { winner: 'Neither', when: '' };
    }

    // ---------- each quarter / half ----------
    for (const t of [away, home]) {
      const o = other(t);
      const scoredQ = [0, 1, 2, 3].map(i => q(t, i) > 0);
      const wonQ = [0, 1, 2, 3].map(i => q(t, i) > q(o, i));
      const ledQ = [1, 2, 3, 4].map(n => range(t, 0, n) > range(o, 0, n));
      const h = [[0, 2], [2, 4]];
      const scoredH = h.map(([a, b]) => range(t, a, b) > 0);
      const wonH = h.map(([a, b]) => range(t, a, b) > range(o, a, b));
      const ledH = [2, 4].map(n => range(t, 0, n) > range(o, 0, n));
      const yn = (arr, labels) => `${arr.every(Boolean) ? 'Yes' : 'No'} <span class="dim">(${arr.map((v, i) => `${labels[i]} ${v ? '✓' : '✗'}`).join(' ')})</span>`;
      const QL = ['Q1', 'Q2', 'Q3', 'Q4'], HL = ['1H', '2H'];
      rows.each.push({ team: t.abbr, cells: [yn(scoredQ, QL), yn(wonQ, QL), yn(ledQ, QL), yn(scoredH, HL), yn(wonH, HL), yn(ledH, HL)] });
    }

    // ---------- firsts ----------
    // First offensive play: first snap, skipping pre-snap fouls. Sacks: pass in the NFL, rush in the NCAA.
    const firstSnap = plays.find(x => isScrimmage(x.p));
    if (firstSnap) {
      const t = typeOf(firstSnap.p), txt = firstSnap.p.text;
      let kind;
      if (/sack/i.test(t) || /\bsacked\b/i.test(txt)) kind = league === 'nfl' ? 'Pass (sack)' : 'Rush (sack)';
      else if (/pass|interception|reception/i.test(t) || /\bpass(es|ed)?\b|\bspiked?\b/i.test(txt.split(/PENALTY/)[0])) kind = 'Pass';
      else kind = 'Rush';
      rows.firsts.push(['First offensive play', kind, `${firstSnap.d.team?.abbreviation}: ${txt.slice(0, 140)}`]);
    }
    const firstPunt = plays.find(x => PUNT_TYPE.test(typeOf(x.p)) && !isNoPlay(x.p) && /punt/i.test(x.p.text));
    rows.firsts.push(['First punt', firstPunt ? byId[firstPunt.p.start?.team?.id]?.abbr || firstPunt.d.team?.abbreviation : 'None (2-way void / 3-way tie)', firstPunt ? `${ordinalQ(firstPunt.p.period?.number)} ${firstPunt.p.clock?.displayValue}` : '']);
    const firstFgAtt = fgs[0], firstFgMade = fgs.find(x => typeOf(x.p) === 'Field Goal Good');
    rows.firsts.push(['First field goal (made)', firstFgMade ? byId[firstFgMade.p.start?.team?.id]?.abbr : 'None (2-way void / 3-way tie)', firstFgMade ? `${ordinalQ(firstFgMade.p.period?.number)} ${firstFgMade.p.clock?.displayValue}` : '']);
    rows.firsts.push(['First field goal attempt', firstFgAtt ? byId[firstFgAtt.p.start?.team?.id]?.abbr : 'None', firstFgAtt ? `${typeOf(firstFgAtt.p)}, ${ordinalQ(firstFgAtt.p.period?.number)} ${firstFgAtt.p.clock?.displayValue}` : '']);

    // Turnovers (interceptions and fumbles lost only)
    const codeMap = teamCodeMap(plays, byId, league);
    const turnovers = [];
    for (const x of plays) {
      const p = x.p, t = typeOf(p), txt = finalText(p.text);
      if (isNoPlay(p)) continue;
      const startTeam = byId[p.start?.team?.id] || byId[x.d.team?.id], endTeam = byId[p.end?.team?.id];
      const kick = /Kickoff|Punt/i.test(t);
      if (!kick && (/\bINTERCEPTED\b|pass intercepted/i.test(txt) || (INT_TYPE.test(t) && !/incomplete/i.test(txt)))) {
        turnovers.push({ kind: 'Interception', team: startTeam, x });
      } else if (kick && /muff|fumble/i.test(txt) && startTeam && endTeam === startTeam) {
        turnovers.push({ kind: 'Fumble (muffed kick)', team: other(startTeam), x });   // kicking team recovered
      } else if (!kick && FUMBLE_LOST_TYPE.test(t)) {
        turnovers.push({ kind: 'Fumble', team: startTeam, x });
      } else if (!kick && t === 'Fumble') {
        // College "Fumble" plays: lost when the recovering team ("recovered by UK …") isn't the offense.
        const m = /recovered by ([A-Za-z&.]+)/i.exec(txt);
        const rec = m && codeMap(m[1]);
        if (rec && startTeam && rec !== startTeam.abbr) turnovers.push({ kind: 'Fumble', team: startTeam, x });
      }
    }
    const ft = turnovers[0];
    rows.firsts.push(['First turnover', ft ? `${ft.kind}, committed by ${ft.team?.abbr}` : 'None', ft ? `${ordinalQ(ft.x.p.period?.number)} ${ft.x.p.clock?.displayValue}: ${ft.x.p.text.slice(0, 120)}` : 'Interceptions and fumbles lost only.']);

    // Penalties (accepted only)
    const pens = [];
    for (const x of plays) for (const pen of parsePenalties(x.p.text || '', league)) pens.push({ ...pen, team: codeMap(pen.code), x });
    const fp = pens.find(p => p.status !== 'declined');
    if (fp) {
      const team = codeMap(fp.code);
      rows.firsts.push(['First penalty', fp.status === 'offsetting' ? 'Void (offsetting)' : `${fp.type} on ${team || fp.code || '?'}`,
        `${ordinalQ(fp.x.p.period?.number)} ${fp.x.p.clock?.displayValue}: ${fp.x.p.text.slice(0, 120)}`]);
    } else rows.firsts.push(['First penalty', 'None', 'Accepted penalties only.']);

    // Offensive score on the first drive (first possession with a snap)
    const firstDrive = drives.find(d => (d.plays || []).some(isScrimmage));
    if (firstDrive) {
      const r = (firstDrive.result || '').toUpperCase();
      const yes = r === 'TD' || r === 'FG';
      rows.firsts.push(['Offensive score on 1st drive', yes ? `Yes (${firstDrive.team?.abbreviation} ${r === 'TD' ? 'touchdown' : 'field goal'})` : `No (${firstDrive.team?.abbreviation}: ${firstDrive.displayResult || r})`, 'Touchdown or field goal on the first offensive possession.']);
    }
    const firstTd = tds[0];
    if (firstTd) rows.firsts.push(['First touchdown', `${firstTd.team?.abbr}${firstTd.defST ? ' (defense/special teams)' : ''}`, firstTd.text]);

    // ---------- team yards by period ----------
    const yards = {};
    for (const t of [away, home]) yards[t.abbr] = { rush: Array(nPeriods + 1).fill(0), pass: Array(nPeriods + 1).fill(0) };
    if (parser) {
      for (const x of plays) {
        const team = byId[x.d.team?.id]; if (!team) continue;
        const per = x.p.period?.number || 1;
        for (const r of [].concat(parser.parsePlay(x.p, x.d.team?.abbreviation) || [])) {
          if (r.kind === 'rush') yards[team.abbr].rush[per] += r.yards;
          else if (r.kind === 'pass') yards[team.abbr].pass[per] += r.yards;
        }
      }
    }
    const yRange = (arr, a, b) => sum(arr.slice(a, b + 1));
    const yardCols = [['Q1', 1, 1], ['Q2', 2, 2], ['Q3', 3, 3], ['Q4', 4, 4], ...(nPeriods > 4 ? [['OT', 5, 99]] : []), ['1st Half', 1, 2], ['2nd Half*', 3, 99], ['Game', 1, 99]];
    const yardRows = [];
    for (const t of [away, home]) for (const k of ['rush', 'pass']) {
      yardRows.push({ label: `${t.abbr} ${k === 'rush' ? 'rushing' : 'passing'}`, cells: yardCols.map(([, a, b]) => yRange(yards[t.abbr][k], a, b)) });
    }

    // ---------- per drive ----------
    const driveMarkets = drives.map(d => driveMarket(d, byId, league));

    return {
      away, home, periods, rows, race, RACE_PERIODS, yardCols: yardCols.map(c => c[0]), yardRows, driveMarkets, twoPoint, kickoffs,
      check: { turnovers, pens, firstDownsByTeam: countFirstDowns(driveMarkets, byId) },
    };
  }

  function topOf(list, how) {
    const best = how === 'max' ? Math.max(...list.map(x => x[1])) : Math.min(...list.map(x => x[1]));
    const tied = list.filter(x => x[1] === best).map(x => x[0]);
    return tied.length > 1 ? `Tie: ${tied.join(' & ')} (${best}) – dead heat` : `${tied[0]} (${best})`;
  }

  // ---------- drives ----------
  function driveMarket(d, byId, league) {
    const snaps = (d.plays || []).filter(isScrimmage);
    const r = (d.result || '').toUpperCase();
    let category;
    if (!snaps.length) category = 'Void (no snap)';
    else if (!r || /END OF (HALF|GAME|QUARTER)/.test(r)) category = r ? 'Void (incomplete)' : 'In progress';
    else if (r === 'TD') category = 'Offensive TD';
    else if (/FG/.test(r)) category = 'Field Goal Attempt';
    else if (/PUNT/.test(r)) category = 'Punt';
    else category = 'Other';

    // New first down: after a snap the offense keeps the ball with 1st down, having advanced the line to gain;
    // a rushing/passing touchdown also counts as a first down.
    const offId = d.team?.id;
    let firstDowns = 0, statFirstDowns = 0;
    // Every play after the kick counts here, including pre-snap fouls that give an automatic first down.
    const downPlays = (d.plays || []).filter(p => !KICK_TYPES.test(typeOf(p)) || /^Penalty$/i.test(typeOf(p)));
    for (const p of downPlays) {
      const s = p.start || {}, e = p.end || {};
      if (league === 'ncaaf') {
        // College play text marks each new set of downs ("…, 1ST DOWN"), including penalty first downs.
        const ret = /Interception|Fumble Recovery \(Opponent\)|Fumble Return|Return/i.test(typeOf(p));
        const offTD = p.scoringPlay && /Touchdown|Reception|Rush/.test(typeOf(p)) && !ret;
        const marked = /\b1ST DOWN\b/.test(p.text || '');
        if (!ret && marked) statFirstDowns++;
        if (!ret && (marked || offTD)) firstDowns++;   // house rules: every rushing/passing TD counts as a first down
        continue;
      }
      const offensiveTD = p.scoringPlay && /Touchdown|Reception|Rush/.test(typeOf(p)) && !/Return|Interception|Fumble Recovery \(Opponent\)/.test(typeOf(p));
      if (offensiveTD) { firstDowns++; statFirstDowns++; continue; }
      if (e.down !== 1 || e.team?.id !== offId || s.team?.id !== offId || !(s.distance > 0)) continue;
      const gained = e.yardsToEndzone <= s.yardsToEndzone - s.distance;
      // From 2nd-4th down, keeping the ball at 1st down means a new set (gain or automatic first down by penalty).
      // From 1st down, it must be a full new set: gained the distance, or reset to 1st & 10 (or goal) further upfield.
      const freshSet = (e.distance === 10 || e.distance === e.yardsToEndzone) && e.yardsToEndzone < s.yardsToEndzone;
      if (s.down > 1 || gained || freshSet) { firstDowns++; statFirstDowns++; }
    }
    // Furthest the ball reached (end of each play, offense in possession); 0 means the end zone.
    let furthest = null;
    for (const p of d.plays || []) {
      if (!isScrimmage(p) && !/Penalty/i.test(typeOf(p))) continue;
      const e = p.end || {};
      if (e.team?.id === offId && typeof e.yardsToEndzone === 'number' && e.yardsToEndzone >= 0) {
        furthest = furthest == null ? e.yardsToEndzone : Math.min(furthest, e.yardsToEndzone);
      }
      if (p.scoringPlay && /Touchdown/.test(typeOf(p)) && byId[d.team?.id]) furthest = 0;
    }
    if (r === 'TD') furthest = 0;
    return { category, snaps: snaps.length, firstDown: snaps.length ? (firstDowns ? 'Yes' : 'No') : 'Void', firstDowns, statFirstDowns, furthest };
  }

  function countFirstDowns(dms, byId) {
    return dms;
  }

  // ---------- penalties ----------
  // NFL: "PENALTY on KC-K.Benson, Offensive Holding, 10 yards, enforced at KC 47 - No Play."
  //      "Penalty on NYG-D.Smoot, Defensive Holding, declined."
  // NCAA: "PENALTY UNM Pass Interference (#25 A.Levells) 12 yards from …", "PENALTY CON Holding declined"
  function parsePenalties(text, league) {
    const out = [];
    const parts = text.split(/(?=\bPENALTY\b|\bPenalty on\b)/).filter(s => /^(PENALTY\b|Penalty on\b)/.test(s));
    for (const seg of parts) {
      let m, code = '', type = '';
      if ((m = /^P(?:ENALTY|enalty) on ([A-Z]{2,3})(?:-[^,]*)?,\s*([^,]+?)\s*(?:,|$)/.exec(seg))) { code = m[1]; type = m[2]; }
      else if ((m = /^PENALTY (#\d+|[A-Za-z&.]+)\s+(.+?)(?=\s+\(|\s+\d+ yards?|\s+declined|\s+offsetting|\.|,|$)/.exec(seg))) { code = m[1].startsWith('#') ? '' : m[1]; type = m[2]; }
      else continue;
      const status = /\bdeclined\b/i.test(seg) ? 'declined' : /\boffsetting\b/i.test(seg) ? 'offsetting' : 'accepted';
      out.push({ code, type: type.replace(/\s+/g, ' ').trim(), status });
    }
    return out;
  }

  // Maps a team code from play text ("LA", "OhioSt", "A&M") to the ESPN team abbreviation by matching yard lines:
  // "to the A&M34" in the text vs ESPN's end-of-play field position "TA&M 34".
  function teamCodeMap(plays, byId, league) {
    const votes = {};
    for (const { p } of plays) {
      const pos = /^(\S+) (\d+)$/.exec(p.end?.possessionText || '');
      if (!pos) continue;
      const re = /\bto (?:the )?([A-Z][A-Za-z&]{0,9}) ?(\d{1,2})\b/g;
      let m, last = null;
      while ((m = re.exec((p.text || '').split(/PENALTY|Penalty on/)[0]))) last = m;
      if (last && last[2] === pos[2] && last[2] !== '50') {
        const v = votes[last[1]] ??= {};
        v[pos[1]] = (v[pos[1]] || 0) + 1;
      }
    }
    const abbrs = Object.values(byId);
    return code => {
      if (!code) return '';
      const direct = abbrs.find(t => t.abbr.toLowerCase() === code.toLowerCase());
      if (direct) return direct.abbr;
      if (league === 'nfl' && NFL_ALIAS[code]) return NFL_ALIAS[code];
      const v = votes[code];
      if (v) return Object.entries(v).sort((a, b) => b[1] - a[1])[0][0];
      // Fuzzy fallback: code letters at the start of the school's location or nickname.
      const lc = code.toLowerCase();
      const fuzzy = abbrs.filter(t => t.location.toLowerCase().replace(/[^a-z&]/g, '').startsWith(lc) || t.nick.toLowerCase().startsWith(lc));
      return fuzzy.length === 1 ? fuzzy[0].abbr : '';
    };
  }

  const api = { compute, parsePenalties, isScrimmage };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Markets = api;
})(typeof window !== 'undefined' ? window : globalThis);
