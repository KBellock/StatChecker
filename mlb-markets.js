// Settles MLB team markets and player props from MLB's official game feed (statsapi.mlb.com), following the
// sportsbook's baseball house rules (pasted by the user). Works in the browser (window.MLBMarkets) and in Node.
(function (root) {
  const sum = a => a.reduce((x, y) => x + y, 0);
  const n0 = v => Number(v) || 0;
  const HITS = new Set(['single', 'double', 'triple', 'home_run']);
  const inn = (i, half) => `${half === 'top' ? 'Top' : 'Bot'} ${i}`;

  function topOf(list, how, tieNote = 'dead heat') {
    const best = how === 'max' ? Math.max(...list.map(x => x[1])) : Math.min(...list.map(x => x[1]));
    const tied = list.filter(x => x[1] === best).map(x => x[0]);
    return { text: tied.length > 1 ? `Tie: ${tied.join(' & ')} (${best}) – ${tieNote}` : `${tied[0]} (${best})`, tied, best };
  }

  function compute(feed) {
    const gd = feed.gameData, ld = feed.liveData, ls = ld.linescore || {};
    const A = gd.teams.away, H = gd.teams.home;
    const away = { abbr: A.abbreviation, name: A.name, id: A.id }, home = { abbr: H.abbreviation, name: H.name, id: H.id };
    const sched = ls.scheduledInnings || 9;
    const innings = (ls.innings || []).map(i => ({
      num: i.num, a: i.away?.runs, h: i.home?.runs, aH: n0(i.away?.hits), hH: n0(i.home?.hits),
    }));
    const played = innings.length;
    const final = { a: n0(ls.teams?.away?.runs), h: n0(ls.teams?.home?.runs) };
    const runsThrough = (k, t) => sum(innings.slice(0, k).map(i => n0(t === 'a' ? i.a : i.h)));
    const res = (a, h) => (a > h ? away.abbr : h > a ? home.abbr : 'Tie');
    const status = gd.status || {};
    const completed = status.abstractGameState === 'Final';
    const rows = { game: [], scoring: [], firsts: [], notes: [] };
    if (!completed) rows.notes.push('Game not final: results below are as of now and can change.');
    if (completed && played < sched) rows.notes.push(`The game ended after ${played} innings (scheduled ${sched}). Check the shortened-game rules before settling.`);

    // ---------- score by inning group ----------
    const groups = [
      { label: '1st inning', k: 1 }, { label: 'First 3 innings', k: 3 }, { label: 'First 5 innings', k: 5 },
      ...(sched > 7 ? [{ label: 'First 7 innings', k: 7 }] : []),
      { label: `Regulation (${sched} innings)`, k: sched },
      { label: 'Full game (incl. extras)', k: 99 },
    ].map(g => {
      const a = g.k === 99 ? final.a : runsThrough(g.k, 'a'), h = g.k === 99 ? final.h : runsThrough(g.k, 'h');
      // A group is complete when its innings were played, or the home team was ahead with only the bottom half left.
      const complete = g.k === 99 || played > g.k || (played === g.k && (innings[g.k - 1]?.h != null || h > a)) || completed;
      return { ...g, a, h, total: a + h, winner: res(a, h), margin: Math.abs(a - h), complete };
    });
    const G = Object.fromEntries(groups.map(g => [g.k, g]));
    const reg = G[sched], full = G[99], f5 = G[5];
    const extras = played > sched;

    // ---------- game result ----------
    rows.game.push(['Moneyline (2-way)', full.winner === 'Tie' ? 'Push (tie)' : full.winner, `Includes extra innings${extras ? ` (${played - sched} played)` : ''}.`]);
    rows.game.push(['Moneyline (3-way)', reg.winner, `Result after ${sched} innings; a game that went to extras is a "Tie".`]);
    rows.game.push(['Extra innings played', extras ? `Yes (${played - sched})` : 'No', `After ${sched}: ${away.abbr} ${reg.a} – ${home.abbr} ${reg.h}.`]);
    rows.game.push(['Run line / spread', full.winner === 'Tie' ? 'Tie' : `${full.winner} by ${full.margin}`, `Final ${away.abbr} ${final.a} – ${home.abbr} ${final.h}, incl. extras.`]);
    rows.game.push(['Winning margin', full.winner === 'Tie' ? 'Tie' : `${full.winner} by ${full.margin}`, 'Includes extra innings.']);
    rows.game.push(['Correct score', `${away.abbr} ${reg.a} – ${home.abbr} ${reg.h}`, extras ? `Excludes extras by default. Including extras: ${away.abbr} ${final.a} – ${home.abbr} ${final.h}.` : 'Excludes extras by default (none played).']);
    rows.game.push(['Total runs', String(full.total), `Includes extras. ${away.abbr} ${final.a}, ${home.abbr} ${final.h}.`]);
    const oe = v => (v % 2 ? 'Odd' : 'Even');
    rows.game.push(['Total runs odd/even', `${oe(full.total)} (${full.total})`, `First 5: ${oe(f5.total)} · ${away.abbr} ${oe(final.a)} · ${home.abbr} ${oe(final.h)}. Zero counts as even.`]);
    rows.game.push(['1st 5 innings & moneyline double result', `${f5.winner} / ${full.winner}`, 'Leader after 5 innings / game winner.']);
    rows.game.push(['Both teams to score X runs', `Yes for X up to ${Math.min(final.a, final.h)}`, `${away.abbr} ${final.a}, ${home.abbr} ${final.h} (incl. extras).`]);
    const hitsA = n0(ls.teams?.away?.hits), hitsH = n0(ls.teams?.home?.hits);
    rows.game.push(['Total hits / most hits', `${hitsA + hitsH} total · most: ${res(hitsA, hitsH)}`, `${away.abbr} ${hitsA}, ${home.abbr} ${hitsH} hits; errors ${away.abbr} ${n0(ls.teams?.away?.errors)}, ${home.abbr} ${n0(ls.teams?.home?.errors)}.`]);

    // Highest scoring inning: regulation innings; void if an extra inning scored more than all of them.
    const innTot = innings.map(i => [`Inning ${i.num}`, n0(i.a) + n0(i.h), i.num]);
    const regTot = innTot.filter(x => x[2] <= sched);
    const hi = topOf(regTot, 'max', '"Tie" wins if offered, otherwise dead heat');
    const extraMax = Math.max(-1, ...innTot.filter(x => x[2] > sched).map(x => x[1]));
    rows.game.push(['Highest scoring inning', extraMax > hi.best ? 'Void (an extra inning scored the most)' : hi.text, 'Regulation innings.']);
    // Team with the highest scoring half-inning
    const halfA = Math.max(0, ...innings.map(i => n0(i.a))), halfH = Math.max(0, ...innings.map(i => n0(i.h)));
    rows.game.push(['Team with the highest scoring inning', halfA === halfH ? 'Tie ("Tie" wins if offered, otherwise void)' : `${halfA > halfH ? away.abbr : home.abbr} (${Math.max(halfA, halfH)} runs)`, `Best half-inning: ${away.abbr} ${halfA}, ${home.abbr} ${halfH}.`]);
    // Team to win the most innings (regulation only; an unplayed bottom half counts as 0)
    let wA = 0, wH = 0;
    for (const i of innings.filter(x => x.num <= sched)) { const a = n0(i.a), h = n0(i.h); if (a > h) wA++; else if (h > a) wH++; }
    rows.game.push(['Team to win the most innings', wA === wH ? 'Tie ("Tie" wins if offered, otherwise void)' : (wA > wH ? away.abbr : home.abbr), `Innings won: ${away.abbr} ${wA}, ${home.abbr} ${wH} (extras excluded).`]);
    // No-hitter / perfect game by a team (multiple pitchers allowed)
    const reached = side => {
      const b = ld.boxscore?.teams?.[side]?.teamStats?.batting || {};
      return { hits: n0(b.hits), bb: n0(b.baseOnBalls), hbp: n0(b.hitByPitch) };
    };
    const ra = reached('away'), rh = reached('home');
    const errA = n0(ls.teams?.away?.errors), errH = n0(ls.teams?.home?.errors);
    const nh = [rh.hits === 0 && away.abbr, ra.hits === 0 && home.abbr].filter(Boolean);
    const pg = [rh.hits + rh.bb + rh.hbp + errA === 0 && away.abbr, ra.hits + ra.bb + ra.hbp + errH === 0 && home.abbr].filter(Boolean);
    rows.game.push(['Team throws a no-hitter / perfect game', `${nh.length ? `No-hitter: ${nh.join(', ')}` : 'No no-hitter'}${pg.length ? `; perfect game: ${pg.join(', ')}` : ''}`, 'Multiple pitchers allowed.']);

    // ---------- plays ----------
    const plays = ld.plays?.allPlays || [];
    const batTeam = p => (p.about.isTopInning ? away : home);
    const fieldTeam = p => (p.about.isTopInning ? home : away);
    // Runs in order: each scoring runner, with the team batting.
    const runs = [];
    const ghost = new Set();   // "inning|half|runnerId" for runners placed on 2nd to start extra innings
    for (const p of plays) {
      for (const e of p.playEvents || []) {
        if (e.details?.eventType === 'runner_placed' && e.player?.id) ghost.add(`${p.about.inning}|${p.about.halfInning}|${e.player.id}`);
      }
      for (const r of p.runners || []) {
        if (r.details?.isScoringEvent && r.movement?.end === 'score') {
          runs.push({ team: batTeam(p), runner: r.details.runner, p,
            ghost: ghost.has(`${p.about.inning}|${p.about.halfInning}|${r.details.runner?.id}`) });
        }
      }
    }
    const when = p => inn(p.about.inning, p.about.halfInning);
    const firstRun = runs[0], lastRun = runs[runs.length - 1];
    rows.scoring.push(['When will the first run be scored', firstRun ? `Inning ${firstRun.p.about.inning}${firstRun.p.about.inning > 3 ? ' ("any other inning")' : ''}` : 'No run (void if abandoned)', firstRun ? `${firstRun.team.abbr}, ${when(firstRun.p)}: ${firstRun.p.result.description}` : '']);
    rows.scoring.push(['First team to score', firstRun ? firstRun.team.abbr : 'No run', '']);
    rows.scoring.push(['Last team to score', lastRun ? lastRun.team.abbr : 'Void (no runs)', lastRun ? `${when(lastRun.p)}: ${lastRun.p.result.description}` : '']);
    if (runs.length !== final.a + final.h) rows.notes.push(`MLB's play-by-play shows ${runs.length} runs but the score has ${final.a + final.h}; run-order markets may be incomplete.`);

    // Hits in order
    const hits = plays.filter(p => HITS.has(p.result?.eventType)).map(p => ({ team: batTeam(p), p }));
    function race(x, what = 'runs') {
      const list = what === 'runs' ? runs : hits;
      const c = { [away.abbr]: 0, [home.abbr]: 0 };
      for (const r of list) if (++c[r.team.abbr] >= x) return { winner: r.team.abbr, when: when(r.p) };
      return { winner: 'Neither', when: '' };
    }
    function xthRun(x) {
      const r = runs[x - 1];
      return r ? { team: r.team.abbr, when: when(r.p), text: r.p.result.description } : null;
    }

    // First team to: hit, home run, single, double, triple, error, stolen base
    const firstEvent = (test, team) => { for (const p of plays) { const t = test(p); if (t) return { team: t === true ? team(p) : t, p }; } return null; };
    const fe = (label, f, none) => rows.firsts.push([label, f ? f.team.abbr : none, f ? `${when(f.p)}: ${f.p.result.description}` : '']);
    fe('First hit', firstEvent(p => HITS.has(p.result?.eventType), batTeam), 'None (2-way void / "No hit" wins)');
    fe('First home run', firstEvent(p => p.result?.eventType === 'home_run', batTeam), 'None ("No home run" wins if offered)');
    fe('First single', firstEvent(p => p.result?.eventType === 'single', batTeam), 'None');
    fe('First double', firstEvent(p => p.result?.eventType === 'double', batTeam), 'None');
    fe('First triple', firstEvent(p => p.result?.eventType === 'triple', batTeam), 'None');
    // Errors: credited to a fielder on a runner's movement, or logged on their own (e.g. a dropped foul pop).
    fe('First error', firstEvent(p => ((p.runners || []).some(r => (r.credits || []).some(c => /error/i.test(c.credit))) ||
      (p.playEvents || []).some(e => e.details?.eventType === 'error')) && fieldTeam(p), null), 'None');
    fe('First stolen base', firstEvent(p => (p.runners || []).some(r => /^stolen_base/.test(r.details?.eventType || '')) ||
      (p.playEvents || []).some(e => /^stolen_base/.test(e.details?.eventType || '')), batTeam), 'None');

    // ---------- players ----------
    const box = ld.boxscore?.teams || {};
    const ghostRuns = {};
    for (const r of runs) if (r.ghost && r.runner?.id) ghostRuns[r.runner.id] = (ghostRuns[r.runner.id] || 0) + 1;
    const batters = [], pitchers = [];
    for (const side of ['away', 'home']) {
      const t = side === 'away' ? away : home;
      const tb = box[side] || {};
      for (const id of tb.batters || []) {
        const pl = tb.players?.[`ID${id}`]; const b = pl?.stats?.batting || {};
        if (!pl || b.plateAppearances == null && b.atBats == null) continue;
        const starter = /00$/.test(String(pl.battingOrder || ''));
        const h = n0(b.hits), d2 = n0(b.doubles), d3 = n0(b.triples), hr = n0(b.homeRuns);
        const r = n0(b.runs) - (ghostRuns[id] || 0);
        batters.push({ id, name: pl.person.fullName, team: t.abbr, starter, order: Number(pl.battingOrder) || 999,
          pa: n0(b.plateAppearances), ab: n0(b.atBats), h, s1: h - d2 - d3 - hr, d2, d3, hr, tb: n0(b.totalBases),
          r, ghostR: ghostRuns[id] || 0, rbi: n0(b.rbi), sb: n0(b.stolenBases), bb: n0(b.baseOnBalls), k: n0(b.strikeOuts),
          hrr: h + r + n0(b.rbi), cycle: h - d2 - d3 - hr > 0 && d2 > 0 && d3 > 0 && hr > 0 });
      }
      for (const id of tb.pitchers || []) {
        const pl = tb.players?.[`ID${id}`]; const s = pl?.stats?.pitching || {};
        if (!pl) continue;
        pitchers.push({ id, name: pl.person.fullName, team: t.abbr, starter: n0(s.gamesStarted) > 0, ip: s.inningsPitched, outs: n0(s.outs),
          k: n0(s.strikeOuts), h: n0(s.hits), r: n0(s.runs), er: n0(s.earnedRuns), bb: n0(s.baseOnBalls), hbp: n0(s.hitByPitch),
          pitches: n0(s.numberOfPitches ?? s.pitchesThrown), bf: n0(s.battersFaced), hr: n0(s.homeRuns) });
      }
    }
    batters.sort((a, b) => (a.team === away.abbr ? 0 : 1) - (b.team === away.abbr ? 0 : 1) || a.order - b.order);
    const dec = ld.decisions || {};
    for (const p of pitchers) p.decision = dec.winner?.id === p.id ? 'W' : dec.loser?.id === p.id ? 'L' : dec.save?.id === p.id ? 'S' : '';

    // Pitching: first inning for each starter, no-hitters by one pitcher
    const starters = pitchers.filter(p => p.starter);
    const firstInning = {};
    for (const sp of starters) {
      const pa = plays.filter(p => p.about.inning === 1 && p.matchup?.pitcher?.id === sp.id && p.result?.type === 'atBat');
      firstInning[sp.id] = { bf: pa.length, k: pa.filter(p => /^strikeout/.test(p.result.eventType)).length, outs: sum(pa.map(p => (p.runners || []).filter(r => r.movement?.isOut).length)) };
    }
    const firstK = plays.find(p => /^strikeout/.test(p.result?.eventType || ''));
    const firstKStarter = firstK && starters.find(s => s.id === firstK.matchup.pitcher.id);
    const nameOf = id => batters.find(b => b.id === id)?.name || pitchers.find(b => b.id === id)?.name || gd.players?.[`ID${id}`]?.fullName || '?';
    const firstOf = test => plays.find(test);
    const fHit = firstOf(p => HITS.has(p.result?.eventType)), fHR = firstOf(p => p.result?.eventType === 'home_run');
    const fRbi = firstOf(p => n0(p.result?.rbi) > 0), fRun = runs[0];
    const leadoff = plays.find(p => p.result?.type === 'atBat');
    const grand = plays.filter(p => p.result?.eventType === 'home_run' && n0(p.result.rbi) === 4).map(p => `${nameOf(p.matchup.batter.id)} (${when(p)})`);
    const playerFirsts = [
      ['First hit', fHit ? nameOf(fHit.matchup.batter.id) : 'None', fHit ? `${when(fHit)}: ${fHit.result.description}` : ''],
      ['First home run', fHR ? nameOf(fHR.matchup.batter.id) : 'None ("No player" wins if offered)', fHR ? `${when(fHR)}: ${fHR.result.description}` : ''],
      ['First RBI', fRbi ? nameOf(fRbi.matchup.batter.id) : 'None', fRbi ? `${when(fRbi)}: ${fRbi.result.description}` : ''],
      ['First run scored', fRun ? nameOf(fRun.runner.id) : 'None', fRun ? `${when(fRun.p)}: ${fRun.p.result.description}` : ''],
      ['Result of first plate appearance', leadoff ? `${leadoff.result.event}` : '—', leadoff ? `${nameOf(leadoff.matchup.batter.id)}: ${leadoff.result.description}` : ''],
      ['First pitcher to record a strikeout', !firstK ? 'None' : firstKStarter ? firstKStarter.name : 'Void (a reliever got the first strikeout)', firstK ? `${when(firstK)}: ${firstK.result.description}` : ''],
      ['Grand slam', grand.length ? `Yes: ${grand.join(', ')}` : 'No', ''],
      ['Hit for the cycle', batters.filter(b => b.cycle).map(b => b.name).join(', ') || 'No', 'Starters only.'],
      ['Save', dec.save ? dec.save.fullName : 'No save', 'All-in: a player who did not pitch loses.'],
    ];
    const pitcherNoHit = starters.filter(s => s.h === 0 && pitchers.filter(p => p.team === s.team).length === 1);
    playerFirsts.push(['Pitcher no-hitter / perfect game', pitcherNoHit.length ? pitcherNoHit.map(p => `${p.name}${p.bb + p.hbp === 0 && (p.team === away.abbr ? errA : errH) === 0 ? ' (perfect game)' : ''}`).join(', ') : 'No', 'The starter must pitch the whole game.']);

    // ---------- plate appearances ----------
    // Each batter's plate appearances in order. Entries where the inning ended before the plate appearance finished
    // (a runner caught stealing or picked off for the 3rd out) aren't numbered: bets on them are void, and the batter
    // starts that plate appearance again next inning.
    const INTERRUPTED = /^(caught_stealing|pickoff|other_out|runner_double_play|stolen_base)/;
    const pitchKind = e => {
      const c = e.details?.code || '', d = e.details?.description || '';
      if (/automatic/i.test(d)) return /ball/i.test(d) ? 'Ball' : 'Strike';
      if (['B', '*B', 'P', 'I', 'V'].includes(c)) return 'Ball';
      if (['C', 'S', 'W', 'T', 'M', 'Q'].includes(c)) return 'Strike';
      if (['F', 'L', 'R'].includes(c)) return 'Foul';
      if (['X', 'D', 'E'].includes(c)) return 'In play';
      if (c === 'H') return 'Hit by pitch';
      return d || 'Other';
    };
    // Who threw each pitch: a pitching change can happen during a plate appearance ("Pitching Change: X replaces Y"),
    // and the pitches before it belong to the pitcher who was replaced.
    const pitchBy = new Map();   // playEvent -> pitcher id
    const onMound = {};          // fielding team id -> current pitcher
    for (const p of plays) {
      const ft = fieldTeam(p).id;
      let cur = onMound[ft] ?? p.matchup?.pitcher?.id;
      for (const e of p.playEvents || []) {
        if (e.details?.eventType === 'pitching_substitution' && e.player?.id) cur = e.player.id;
        if (e.isPitch) pitchBy.set(e, cur);
      }
      onMound[ft] = p.matchup?.pitcher?.id ?? cur;
    }

    // role 'batter': a batter's plate appearances. role 'pitcher': the batters a pitcher faced (with only his pitches).
    function plateAppearances(playerId, role = 'batter') {
      const out = [];
      let n = 0;
      for (const p of plays) {
        if (p.result?.type !== 'atBat') continue;
        const allPitches = (p.playEvents || []).filter(e => e.isPitch);
        const charged = p.matchup?.pitcher?.id;
        let relieved = false, entered = false;
        if (role === 'batter') {
          if (p.matchup?.batter?.id !== playerId) continue;
        } else {
          const mine = allPitches.some(e => pitchBy.get(e) === playerId);
          if (charged !== playerId && !mine) continue;
          relieved = charged !== playerId;                                    // he left during this plate appearance
          entered = charged === playerId && allPitches.some(e => pitchBy.get(e) !== playerId);   // he came in during it
        }
        const batterId = p.matchup?.batter?.id;
        const et = p.result.eventType || '';
        const interrupted = INTERRUPTED.test(et);
        if (!interrupted && !relieved) n++;
        const pitchesAll = role === 'pitcher' ? allPitches.filter(e => pitchBy.get(e) === playerId) : allPitches;
        const pitches = pitchesAll.map(e => ({
          kind: pitchKind(e), desc: e.details?.description || '', type: e.details?.type?.description || '',
          speed: e.pitchData?.startSpeed, count: e.count ? `${e.count.balls}-${e.count.strikes}` : '',
          automatic: /automatic/i.test(e.details?.description || ''),
        }));
        const counted = pitches.filter(x => !x.automatic);
        const me = (p.runners || []).filter(r => r.details?.runner?.id === batterId && r.movement?.originBase == null);
        const fullPitches = allPitches.map(e => ({ kind: pitchKind(e) }));
        const batterOut = me.some(r => r.movement?.isOut);
        const batterSafe = me.some(r => !r.movement?.isOut && r.movement?.end);
        const hit = HITS.has(et), ibb = et === 'intent_walk';
        const inPlay = fullPitches.length && fullPitches[fullPitches.length - 1].kind === 'In play';
        const void_ = interrupted ? 'Void (plate appearance not completed)' : null;
        const yn = (b, why) => void_ || (b ? `Yes${why ? ` (${why})` : ''}` : 'No');
        out.push({
          n: interrupted || relieved ? null : n, interrupted, relieved, entered, batter: nameOf(batterId),
          prevPitcher: entered ? nameOf(pitchBy.get(allPitches.find(e => pitchBy.get(e) !== playerId))) : '',
          nextPitcher: relieved ? nameOf(charged) : '', inning: p.about.inning, half: p.about.halfInning, when: when(p),
          pitcher: nameOf(p.matchup?.pitcher?.id), event: p.result.event, eventType: et, description: p.result.description,
          rbi: n0(p.result.rbi), outsBefore: Math.max(0, n0(p.count?.outs) - (p.runners || []).filter(r => r.movement?.isOut).length), pitches,
          results: interrupted ? [['All plate appearance markets', void_, `The inning ended during the plate appearance: ${p.result.event}.`]] : [
            ['Exact result', p.result.event, ''],
            ['Player to record a hit', ibb ? 'Void (intentional walk)' : yn(hit, hit && p.result.event), 'Single, double, triple or home run.'],
            ['Reach base', ibb ? 'Void (intentional walk)' : yn(hit || batterSafe || ['walk', 'hit_by_pitch'].includes(et)), 'Hits, walks, hit by pitch, errors and fielder\'s choice count.'],
            ['In-play out', ibb ? 'Void (intentional walk)' : yn(inPlay && !hit && batterOut), 'Out on a ball put in play (caught, forced or tagged out).'],
            ['Strikeout', ibb ? 'Void (intentional walk)' : /^strikeout/.test(et) && batterSafe ? 'No (reached on a dropped third strike)' : yn(/^strikeout/.test(et)), ''],
            ['Walk', yn(et === 'walk' || ibb, ibb && 'intentional walk'), 'Intentional walks count.'],
            ['Pitch count', ibb && !counted.length ? 'Void (intentional walk)' : String(counted.length), [
              role === 'pitcher' && (entered || relieved)
                ? `Pitches by this pitcher only; the plate appearance had ${allPitches.length} in all (pitching change during it).`
                : 'Pitches thrown in the plate appearance.',
              counted.length !== pitches.length ? `${pitches.length - counted.length} automatic ball/strike (pitch clock) not counted.` : '',
            ].filter(Boolean).join(' ')],
            ['Result of first pitch', counted[0] ? counted[0].kind : '—', counted[0] ? `${counted[0].desc}${counted[0].type ? ` (${counted[0].type})` : ''}${
              role === 'pitcher' && entered ? `. This is his first pitch; the plate appearance's first pitch was thrown by ${nameOf(pitchBy.get(allPitches[0]))} (${pitchKind(allPitches[0])}).` : ''}` : ''],
            ['RBI', String(n0(p.result.rbi)), ''],
          ],
        });
      }
      return out;
    }

    // ---------- Fair Play injury checks ----------
    // Pitcher: started, threw a pitch, left injured before facing 9 batters. Batter: started, had 1 plate appearance, left
    // before a 2nd. The feed has "Injury" events naming the player ("… left the game due to an injured leg"), "Injury Delay"
    // advisories, and the substitutions (who replaced whom, and when).
    const actions = [];
    plays.forEach((p, pi) => (p.playEvents || []).forEach((e, ei) => { if (e.type === 'action') actions.push({ p, e, seq: pi * 1000 + ei }); }));
    const desc = a => a.e.details?.description || '';
    const isInjury = a => /injur/i.test(a.e.details?.eventType || '') || /^injury$/i.test(a.e.details?.event || '') || /due to (an? )?injur|left the game/i.test(desc(a));
    const isDelay = a => /injury delay/i.test(desc(a));
    const injuryEvents = actions.filter(a => isInjury(a) || isDelay(a)).map(a => ({ when: when(a.p), seq: a.seq, delay: isDelay(a) && !isInjury(a), text: desc(a), playerId: a.e.player?.id, player: a.e.player?.id ? nameOf(a.e.player.id) : '' }));
    const lastName = n => String(n || '').split(' ').filter(w => !/^(jr\.?|sr\.?|ii|iii|iv)$/i.test(w)).pop() || '';
    // The substitution that took the player out of the game.
    const removal = pl => actions.find(a => /substitution/i.test(a.e.details?.eventType || '')
      && (a.e.replacedPlayer?.id === pl.id || new RegExp(`replaces (?:[a-z ]+ )?${pl.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(desc(a))));
    // Injury delays carry the player being treated; "Injury" events are the team's announcement, often innings later.
    const evidence = (pl, rem) => {
      const named = injuryEvents.find(i => !i.delay && (i.playerId === pl.id || new RegExp(`\\b${lastName(pl.name)}\\b`, 'i').test(i.text)));
      const myDelay = injuryEvents.find(i => i.delay && i.playerId === pl.id && (!rem || i.seq <= rem.seq));
      const nearDelay = !myDelay && rem && injuryEvents.find(i => i.delay && i.seq < rem.seq && rem.seq - i.seq < 2000);
      const parts = [];
      if (myDelay) parts.push(`Injury delay for him in the ${myDelay.when}`);
      else if (nearDelay) parts.push(`Injury delay in the ${nearDelay.when}, just before he was replaced`);
      if (named) parts.push(`Announced ${named.when}: ${named.text}`);
      return parts.length ? { strong: !!(named || myDelay), text: parts.join(' · '), injuredAt: myDelay?.when || nearDelay?.when || '' } : null;
    };
    const fairPlay = { injuries: injuryEvents, pitchers: [], batters: [] };
    for (const sp of pitchers.filter(p => p.starter && p.pitches >= 1 && p.bf < 9)) {
      const rem = removal(sp);
      fairPlay.pitchers.push({ ...sp, left: rem ? when(rem.p) : '', replacedBy: rem ? nameOf(rem.e.player?.id) : '', evidence: evidence(sp, rem) });
    }
    for (const b of batters.filter(b => b.starter && b.pa === 1)) {
      const rem = removal(b);
      if (!rem) continue;   // still in the game, just didn't bat again
      fairPlay.batters.push({ ...b, left: when(rem.p), replacedBy: nameOf(rem.e.player?.id), how: desc(rem), evidence: evidence(b, rem) });
    }

    return {
      fairPlay,
      plateAppearances,
      away, home, innings, sched, played, final, groups, rows, race, xthRun, batters, pitchers, firstInning, playerFirsts,
      hitsTotals: { a: hitsA, h: hitsH }, errors: { a: errA, h: errH },
      check: { runs, hits },
    };
  }

  const api = { compute };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MLBMarkets = api;
})(typeof window !== 'undefined' ? window : globalThis);
