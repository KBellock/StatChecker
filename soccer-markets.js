// Soccer market results from ESPN's match summary (key events, commentary, box score, rosters), using the sportsbook's
// soccer house rules: markets settle on regulation time (90 minutes + stoppage) unless they say otherwise.
// Works in the browser (window.SoccerMarkets) and in Node for testing (module.exports).
(function (root) {
  const PERIOD_NAMES = { 1: '1st half', 2: '2nd half', 3: 'Extra time 1st half', 4: 'Extra time 2nd half', 5: 'Penalty shootout' };
  const HALF_END = { 1: 45, 2: 90, 3: 105, 4: 120 };

  // "49'" -> 49th minute (48:00–48:59 on the match clock); "90'+2'" -> 2nd minute of stoppage time after 90.
  function parseClock(display, period) {
    const m = /(\d+)'?\s*(?:\+\s*(\d+)'?)?/.exec(display || '');
    if (!m) return null;
    const base = Number(m[1]), added = m[2] != null ? Number(m[2]) : 0;
    // Minute index on the match clock (0 = 00:00–00:59). Stoppage time belongs to the last minute of its half, so a
    // window ending at 45 or 90 ("…to half time", "85:00 – FT") includes it, as the rules say.
    const end = HALF_END[period];
    const stoppage = added > 0 || (end != null && base > end);
    const idx = stoppage ? end - 1 : Math.max(0, base - 1);
    return { display: String(display).replace(/\s+/g, ''), base, added, idx, stoppage };
  }

  // Asian handicap / goal line settlement. value = (selection's margin or total vs the line); quarter lines split the stake.
  function settleLine(value) {
    const one = v => (v > 1e-9 ? 'W' : v < -1e-9 ? 'L' : 'P');
    return one(value);
  }
  function settleQuarter(score, line, side) {
    // side: 'handicap' -> score = team margin, win if score + line > 0; 'over' -> score = total, win if score - line > 0;
    // 'under' -> win if line - score > 0.
    const val = l => (side === 'handicap' ? score + l : side === 'over' ? score - l : l - score);
    const frac = Math.round(Math.abs(line * 4)) % 2 === 1;   // .25 / .75
    const parts = frac ? [line - 0.25, line + 0.25] : [line];
    const res = parts.map(l => settleLine(val(l)));
    const key = [...res].sort().join('');
    const label = { W: 'Win', L: 'Loss', P: 'Push (void)', WW: 'Win', LL: 'Loss', PP: 'Push (void)', PW: 'Half win (win/push)', LP: 'Half loss (loss/push)', LW: 'Win/loss' }[key] || key;
    return { label, parts: parts.map((l, i) => ({ line: l, res: res[i] })) };
  }

  function compute(data) {
    const comp = data.header?.competitions?.[0] || {};
    const side = ha => {
      const c = (comp.competitors || []).find(x => x.homeAway === ha) || {};
      const t = c.team || {};
      return {
        id: t.id, abbr: t.abbreviation || '', name: t.displayName || t.name || '', short: t.shortDisplayName || t.displayName || '',
        score: Number(c.score) || 0, shootout: c.shootoutScore != null ? Number(c.shootoutScore) : null,
        linescores: (c.linescores || []).map(l => Number(l.displayValue ?? l.value)), winner: c.winner,
        logo: (t.logos || []).find(l => (l.rel || []).includes('default'))?.href || t.logos?.[0]?.href || t.logo || '',
      };
    };
    const home = side('home'), away = side('away');
    // Short names ("Deportivo") can be ambiguous ("Deportivo Mixco" v "Deportivo San Pedro"): use full names then.
    const first = x => x.toLowerCase().split(' ')[0];
    if (!home.short || !away.short || first(home.short) === first(away.short) || first(home.name) === first(away.name)) { home.short = home.name; away.short = away.name; }
    const sideOf = team => {
      if (!team) return null;
      if (team.id != null && (team.id === home.id || team.id === away.id)) return team.id === home.id ? 'home' : 'away';
      const n = (team.displayName || team.name || '').toLowerCase();
      if (n && [home.name, home.short].some(x => x.toLowerCase() === n)) return 'home';
      if (n && [away.name, away.short].some(x => x.toLowerCase() === n)) return 'away';
      return null;
    };
    const T = s => (s === 'home' ? home : away);
    const other = s => (s === 'home' ? 'away' : 'home');
    const statusName = comp.status?.type?.name || '';
    const notes = [];

    // ---------- events ----------
    const ke = data.keyEvents?.length ? data.keyEvents : (comp.details || []).map(d => ({ ...d, type: d.type || { text: d.scoringPlay ? 'Goal' : '' } }));
    const plays = (data.commentary || []).map(c => c.play).filter(Boolean);
    const who = (e, i = 0) => e.participants?.[i]?.athlete?.displayName || '';
    const ev = e => {
      const period = e.period?.number || 1;
      return { period, t: parseClock(e.clock?.displayValue, period), side: sideOf(e.team), type: e.type?.text || '', text: e.text || '' };
    };

    // Goals (not shootout kicks). An own goal is credited to the team that benefits, as ESPN lists it.
    const goals = [];
    for (const e of ke) {
      const x = ev(e);
      if (!e.scoringPlay || e.shootout || x.period > 4) continue;
      const own = /own goal/i.test(x.type);
      const pen = /^penalty/i.test(x.type);
      const kind = own ? 'Own goal' : pen ? 'Penalty' : (/ - (.+)$/.exec(x.type)?.[1] || 'Goal');
      goals.push({ ...x, own, pen, kind, scorer: who(e, 0), assist: !own && !pen ? who(e, 1) : '' });
    }
    goals.sort((a, b) => a.period - b.period || (a.t?.base ?? 0) - (b.t?.base ?? 0) || (a.t?.added ?? 0) - (b.t?.added ?? 0));
    let ch = 0, ca = 0;
    goals.forEach((g, i) => { g.n = i + 1; if (g.side === 'home') ch++; else ca++; g.after = [ch, ca]; });

    const cards = ke.filter(e => /card/i.test(e.type?.text || '')).map(e => {
      const x = ev(e);
      return { ...x, red: /red/i.test(x.type), player: who(e, 0) };
    });
    const subs = ke.filter(e => /^substitution/i.test(e.type?.text || '')).map(e => ({ ...ev(e), on: who(e, 0), off: who(e, 1) }));
    // Penalties in play (awarded and taken) and the shootout. Shootout kicks are in the commentary as period 5.
    const pensInPlay = ke.filter(e => /^penalty/i.test(e.type?.text || '') && !e.shootout && (e.period?.number || 1) <= 4)
      .map(e => ({ ...ev(e), player: who(e, 0), scored: /scored/i.test(e.type?.text || '') }));
    const shootSrc = [...ke.filter(e => e.shootout), ...plays.filter(p => p.period?.number === 5 && /penalty/i.test(p.type?.text || ''))];
    const seenKick = new Set();
    const shootout = [];
    for (const e of shootSrc) {
      const key = `${e.clock?.value}|${e.text}`;
      if (seenKick.has(key)) continue;
      seenKick.add(key);
      const player = who(e, 0) || (/^(.+?) \(/.exec(e.text || '')?.[1] ?? '');
      let s = sideOf(e.team);
      if (!s) {   // commentary kicks name the team in brackets: "Kaue Furquim (Brazil U17) Penalty - Saved at 92'"
        const t = /\(([^)]+)\)/.exec(e.text || '')?.[1]?.toLowerCase();
        s = t && [home.name, home.short].some(n => n.toLowerCase() === t) ? 'home' : t && [away.name, away.short].some(n => n.toLowerCase() === t) ? 'away' : null;
      }
      shootout.push({ side: s, player, scored: /scored/i.test(e.type?.text || ''), result: (e.type?.text || '').replace(/^Penalty - /, ''), order: e.clock?.value ?? 0 });
    }
    shootout.sort((a, b) => a.order - b.order);

    // Corners: "Corner Awarded" in the commentary, timed when awarded (lightning bets). Match corner markets count corners
    // taken, so a corner awarded right before the half/full-time whistle may not count — flagged.
    const corners = [];
    plays.forEach((p, i) => {
      if (p.type?.type !== 'corner-awarded' && !/^Corner,/.test(p.text || '')) return;
      const period = p.period?.number || 1;
      const next = plays.slice(i + 1).find(q => q.type?.type !== 'corner-awarded');
      const endOfHalf = next && /halftime|end regular time|end extra time|end of|full time/i.test(next.type?.text || '') ;
      const t = parseClock(p.clock?.displayValue, period);
      corners.push({ period, t, side: sideOf(p.team) || (/^Corner, ([^.]+)\./.exec(p.text || '') ? sideOf({ displayName: /^Corner, ([^.]+)\./.exec(p.text)[1] }) : null), maybeNotTaken: !!endOfHalf && !!t?.stoppage, text: p.text });
    });

    // In-game injuries from the commentary (Fair Play: 1st half injury or substitution):
    // "Substitution, Colo-Colo. Vicente Martínez replaces Rodrigo Catalán because of an injury."
    // "Delay in match because of an injury Sebastian Vega (Colo-Colo)."
    const injuries = [];
    const norm = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const rosterSide = name => {
      for (const r of data.rosters || []) if ((r.roster || []).some(p => norm(p.athlete?.displayName) === norm(name))) return sideOf(r.team);
      return null;
    };
    for (const c of data.commentary || []) {
      const text = c.text || c.play?.text || '';
      const period = c.play?.period?.number || (c.time?.value != null && c.time.value > 2700 ? 2 : 1);
      const t = parseClock(c.time?.displayValue || c.play?.clock?.displayValue, period);
      let m = /^Substitution, ([^.]+)\. (.+?) replaces (.+?) because of an injury/i.exec(text);
      if (m) { injuries.push({ period, t, side: sideOf({ displayName: m[1] }) || rosterSide(m[3]) || rosterSide(m[2]), player: m[3].trim(), kind: 'Taken off injured', replacedBy: m[2].trim() }); continue; }
      m = /^Delay in match because of an injury (.+?) \(([^)]+)\)/i.exec(text);
      if (m) injuries.push({ period, t, side: sideOf({ displayName: m[2] }) || rosterSide(m[1]), player: m[1].trim(), kind: 'Treated for an injury' });
    }

    const has = { events: !!data.keyEvents?.length, commentary: plays.length > 20, box: !!data.boxscore?.teams?.[0]?.statistics?.length, rosters: !!data.rosters?.some(r => r.roster?.length) };
    const extraTime = goals.some(g => g.period > 2) || ke.some(e => (e.period?.number || 1) > 2 && !e.shootout && (e.period?.number || 1) <= 4) || /AET|PEN/.test(statusName);
    const hadShootout = /PEN/.test(statusName) || home.shootout != null || shootout.length > 0;

    // ---------- checks ----------
    if (!has.events) notes.push("ESPN has no match events for this game, so only the final score can be checked. Use the official result.");
    const regGoals = s => goals.filter(g => g.side === s && g.period <= 2).length;
    if (has.events && home.linescores.length >= 2 && away.linescores.length >= 2) {
      for (const [s, t] of [['home', home], ['away', away]]) {
        for (const p of [1, 2]) {
          const fromEvents = goals.filter(g => g.side === s && g.period === p).length;
          if (Number.isFinite(t.linescores[p - 1]) && fromEvents !== t.linescores[p - 1]) {
            notes.push(`ESPN's goal list has ${fromEvents} ${t.name} goal${fromEvents === 1 ? '' : 's'} in the ${PERIOD_NAMES[p]} but its score by half says ${t.linescores[p - 1]}. Results below use the score by half; goal times, first/last team to score, 2UP, race and timed markets may be wrong. Check the official result.`);
          }
        }
      }
    }
    if (has.events && !extraTime && (regGoals('home') !== home.score || regGoals('away') !== away.score)) {
      notes.push(`ESPN's goal list (${regGoals('home')}–${regGoals('away')}) doesn't match the final score (${home.score}–${away.score}). Check the official result.`);
    }

    // ---------- helpers ----------
    const inPer = (x, per) => (per === 'REG' ? x.period <= 2 : per === 'H1' ? x.period === 1 : per === 'H2' ? x.period === 2 : per === 'ET' ? x.period === 3 || x.period === 4 : true);
    const count = (list, per, s) => list.filter(x => inPer(x, per) && (!s || x.side === s)).length;
    // Goals per period: ESPN's score by half (linescores) when it has one, else the goal list.
    const ls = (t, i) => (Number.isFinite(t.linescores[i]) ? t.linescores[i] : null);
    const haveLs = [0, 1].every(i => ls(home, i) != null && ls(away, i) != null);
    const goalsIn = (per, s) => {
      const t = T(s);
      if (haveLs && per === 'H1') return ls(t, 0);
      if (haveLs && per === 'H2') return ls(t, 1);
      if (haveLs && per === 'REG') return ls(t, 0) + ls(t, 1);
      if (haveLs && per === 'ET' && ls(t, 2) != null) return ls(t, 2) + (ls(t, 3) ?? 0);
      return count(goals, per, s);
    };
    const score = per => ({ h: goalsIn(per, 'home'), a: goalsIn(per, 'away') });
    const res = sc => (sc.h > sc.a ? 'home' : sc.a > sc.h ? 'away' : 'draw');
    const resName = r => (r === 'draw' ? 'Draw' : T(r).name);
    const reg = score('REG'), h1 = score('H1'), h2 = score('H2'), et = score('ET');
    // Does the goal list account for every goal? If not, anything that depends on goal order or timing is uncertain.
    const goalListOk = ['H1', 'H2'].every(per => count(goals, per, 'home') === goalsIn(per, 'home') && count(goals, per, 'away') === goalsIn(per, 'away'));
    const unsure = v => (goalListOk ? v : `${v} — not certain: ESPN's goal list is incomplete`);
    const yn = b => (b ? 'Yes' : 'No');

    // Periods table
    const periods = [
      { key: 'H1', label: '1st half', ...h1 },
      { key: 'H2', label: '2nd half', ...h2 },
      { key: 'REG', label: 'Match (90 min + stoppage)', ...reg },
    ];
    if (extraTime) periods.push({ key: 'ET', label: 'Extra time (30 min)', ...et, dim: true });
    if (extraTime) periods.push({ key: 'AET', label: 'After extra time', h: reg.h + et.h, a: reg.a + et.a, dim: true });
    if (hadShootout) periods.push({ key: 'SO', label: 'Penalty shootout', h: home.shootout ?? shootout.filter(k => k.side === 'home' && k.scored).length, a: away.shootout ?? shootout.filter(k => k.side === 'away' && k.scored).length, dim: true });
    for (const p of periods) { p.total = p.h + p.a; p.result = p.h > p.a ? home.name : p.a > p.h ? away.name : 'Draw'; p.margin = Math.abs(p.h - p.a); }

    // 2UP: first team to lead by 2+ at any point in regulation.
    let twoUp = null;
    for (const g of goals.filter(x => x.period <= 2)) {
      const d = g.after[0] - g.after[1];
      if (Math.abs(d) >= 2) { twoUp = { side: d > 0 ? 'home' : 'away', when: g.t?.display, score: g.after }; break; }
    }
    const regGoalsList = goals.filter(g => g.period <= 2);
    const firstGoal = regGoalsList[0], lastGoal = regGoalsList[regGoalsList.length - 1];
    const r90 = res(reg), rH1 = res(h1), rH2 = res(h2);
    const dc = r => ({ home: ['Home/Draw', 'Home/Away'], away: ['Away/Draw', 'Home/Away'], draw: ['Home/Draw', 'Away/Draw'] }[r]
      .map(k => k.replace('Home', home.short).replace('Away', away.short)).join(' and '));
    const cleanSheet = (s, per) => goalsIn(per, other(s)) === 0;
    const csText = per => ['home', 'away'].map(s => `${T(s).short}: ${yn(cleanSheet(s, per))}`).join(' · ');

    const rows = {
      result: [
        ['Match result (1X2)', resName(r90), `${home.name} ${reg.h} – ${reg.a} ${away.name} after 90 minutes + stoppage`],
        ['Draw no bet', r90 === 'draw' ? 'Push (void)' : resName(r90)],
        ['Double chance — winning selections', dc(r90)],
        ['Correct score', `${reg.h}-${reg.a}`, `${home.name}–${away.name}${r90 === 'draw' ? '' : `; ${resName(r90)} to win ${Math.max(reg.h, reg.a)}-${Math.min(reg.h, reg.a)}`}`],
        ['Half time / full time', `${resName(rH1)} / ${resName(r90)}`],
        ['1st half result', resName(rH1), `${h1.h}-${h1.a}`],
        ['2nd half result', resName(rH2), `${h2.h}-${h2.a} (2nd half goals only)`],
        ['Winning margin', r90 === 'draw' ? `Draw (${reg.h}-${reg.a})` : `${resName(r90)} by ${Math.abs(reg.h - reg.a)}`],
        ['2UP 3-way moneyline', !goalListOk ? "Can't tell: ESPN's goal list is incomplete" : twoUp ? `${T(twoUp.side).name} (went 2 up at ${twoUp.when}, ${twoUp.score[0]}-${twoUp.score[1]})` : `Neither team went 2 up — settles as the match result: ${resName(r90)}`],
      ],
      goals: [
        ['Total goals', String(reg.h + reg.a), `${(reg.h + reg.a) % 2 ? 'Odd' : 'Even'} (zero counts as even)`],
        [`${home.name} goals`, String(reg.h)], [`${away.name} goals`, String(reg.a)],
        ['1st half goals', String(h1.h + h1.a)], ['2nd half goals', String(h2.h + h2.a)],
        ['Both teams to score', yn(reg.h > 0 && reg.a > 0), `1st half: ${yn(h1.h > 0 && h1.a > 0)} · 2nd half: ${yn(h2.h > 0 && h2.a > 0)}`],
        ['Clean sheet (match)', csText('REG')], ['Clean sheet (1st half)', csText('H1')], ['Clean sheet (2nd half)', csText('H2')],
        ['To win either half', ['home', 'away'].map(s => `${T(s).short}: ${yn(rH1 === s || rH2 === s)}`).join(' · ')],
        ['To win both halves', ['home', 'away'].map(s => `${T(s).short}: ${yn(rH1 === s && rH2 === s)}`).join(' · ')],
        ['Highest scoring half', h1.h + h1.a > h2.h + h2.a ? '1st half' : h2.h + h2.a > h1.h + h1.a ? '2nd half' : 'Equal'],
        ['First team to score', unsure(firstGoal ? T(firstGoal.side).name : 'No goal'), firstGoal ? `${firstGoal.t?.display}${firstGoal.own ? ' (own goal)' : ''}` : ''],
        ['Last team to score', unsure(lastGoal ? T(lastGoal.side).name : 'No goal'), lastGoal ? `${lastGoal.t?.display}${lastGoal.own ? ' (own goal)' : ''}` : ''],
      ],
      knockout: [],
    };
    if (extraTime || hadShootout) {
      const aet = { h: reg.h + et.h, a: reg.a + et.a };
      const so = periods.find(p => p.key === 'SO');
      const winner = hadShootout ? (so.h > so.a ? 'home' : 'away') : res(aet);
      rows.knockout.push(
        ['Method of victory', hadShootout ? `${T(winner).name} on penalties` : `${T(winner).name} in extra time`],
        ['To qualify / win the tie', T(winner).name],
        ['Extra time result', resName(res(et)), `${et.h}-${et.a} in extra time only`],
        ['Extra time correct score', `${et.h}-${et.a}`],
        ['Extra time total goals', String(et.h + et.a)],
        ['Extra time both teams to score', yn(et.h > 0 && et.a > 0)],
      );
      if (hadShootout) rows.knockout.push(['Penalty shootout', `${T(winner).name} ${Math.max(so.h, so.a)}-${Math.min(so.h, so.a)}`, `${shootout.length} kicks taken`]);
    } else {
      rows.knockout.push(['Method of victory', r90 === 'draw' ? 'Draw (no extra time played)' : `${resName(r90)} in regulation`]);
    }

    // Corners (regulation)
    const regCorners = corners.filter(c => c.period <= 2);
    const cTot = (per, s) => count(corners, per, s);
    const boxCorners = s => Number(data.boxscore?.teams?.find(t => sideOf(t.team) === s)?.statistics?.find(x => x.name === 'wonCorners')?.displayValue);
    const cornerNotes = [];
    if (has.box && corners.length && ['home', 'away'].some(s => Number.isFinite(boxCorners(s)) && boxCorners(s) !== count(corners, 'ALL', s))) {
      cornerNotes.push(`ESPN's commentary lists ${count(corners, 'ALL', 'home')}–${count(corners, 'ALL', 'away')} corners but its match stats say ${boxCorners('home')}–${boxCorners('away')}. Check the official data before settling corner markets.`);
    }
    if (!corners.length && has.box && (boxCorners('home') || boxCorners('away'))) {
      cornerNotes.push(`ESPN has no corner-by-corner detail for this match, only its match totals (${boxCorners('home')}–${boxCorners('away')}${extraTime ? ', including extra time' : ''}). Half, first/last corner, race and timed corner markets can't be checked here.`);
    }
    const maybe = regCorners.filter(c => c.maybeNotTaken);
    if (maybe.length) cornerNotes.push(`${maybe.length} corner${maybe.length > 1 ? 's were' : ' was'} awarded right before the ${maybe.map(c => (c.period === 1 ? 'half-time' : 'full-time')).join(' / ')} whistle (${maybe.map(c => `${T(c.side)?.short || '?'} ${c.t?.display}`).join(', ')}). If it wasn't taken, it doesn't count for match/team/half corner markets (it still counts for lightning bets, which use the time awarded).`);
    const firstC = regCorners[0], lastC = regCorners[regCorners.length - 1];
    const ch1 = cTot('H1', 'home'), ca1 = cTot('H1', 'away'), chR = cTot('REG', 'home'), caR = cTot('REG', 'away');
    rows.corners = corners.length ? [
      ['Total corners', String(chR + caR), `${(chR + caR) % 2 ? 'Odd' : 'Even'} · ${home.short} ${chR}, ${away.short} ${caR}`],
      ['1st half corners', String(ch1 + ca1), `${home.short} ${ch1}, ${away.short} ${ca1}`],
      ['2nd half corners', String(chR + caR - ch1 - ca1), `${home.short} ${chR - ch1}, ${away.short} ${caR - ca1}`],
      ['Most corners (3-way)', chR > caR ? home.name : caR > chR ? away.name : 'Tie'],
      ['First corner', firstC ? T(firstC.side)?.name || '?' : 'No corner', firstC?.t?.display || ''],
      ['Last corner', lastC ? T(lastC.side)?.name || '?' : 'No corner', lastC?.t?.display || ''],
    ] : Number.isFinite(boxCorners('home')) && Number.isFinite(boxCorners('away')) ? [
      // No corner-by-corner commentary: ESPN's match stats only (whole match, so no halves, first/last corner or timing).
      ['Total corners', String(boxCorners('home') + boxCorners('away')), `${(boxCorners('home') + boxCorners('away')) % 2 ? 'Odd' : 'Even'} · ${home.short} ${boxCorners('home')}, ${away.short} ${boxCorners('away')}${extraTime ? ' — includes extra time' : ''}`],
      ['Most corners (3-way)', boxCorners('home') > boxCorners('away') ? home.name : boxCorners('away') > boxCorners('home') ? away.name : 'Tie'],
    ] : [];
    const cornersFromBox = !corners.length && rows.corners.length > 0;

    // Cards (regulation): only players on the pitch count; ESPN lists player cards (managers' cards aren't in the key events).
    const regCards = cards.filter(c => c.period <= 2);
    rows.cards = [
      ['Total cards', String(regCards.length), `Yellow ${regCards.filter(c => !c.red).length}, red ${regCards.filter(c => c.red).length}`],
      ...['home', 'away'].map(s => [`${T(s).name} cards`, String(regCards.filter(c => c.side === s).length), `Yellow ${regCards.filter(c => c.side === s && !c.red).length}, red ${regCards.filter(c => c.side === s && c.red).length}`]),
      ['First card', regCards[0] ? `${regCards[0].player} (${T(regCards[0].side)?.short || '?'})` : 'No card', regCards[0]?.t?.display || ''],
      ['Penalties in the match', String(pensInPlay.filter(p => p.period <= 2).length), pensInPlay.filter(p => p.period <= 2).map(p => `${p.player} ${p.t?.display} ${p.scored ? 'scored' : p.type.replace(/^Penalty - /, '').toLowerCase()}`).join('; ')],
    ];

    // ---------- tools ----------
    // Score at exactly X minutes ("Match Result After X Minutes"): stoppage time isn't counted; X > 45 is in the 2nd half.
    function scoreAt(x) {
      const inc = g => g.period <= 2 && (x <= 45 ? g.period === 1 && !g.t?.stoppage && g.t?.base <= x : g.period === 1 || (!g.t?.stoppage && g.t?.base <= x));
      const sc = { h: goals.filter(g => g.side === 'home' && inc(g)).length, a: goals.filter(g => g.side === 'away' && inc(g)).length };
      return { ...sc, result: resName(res(sc)) };
    }
    // Events in a window of the match clock: from minute `from`:00 up to `to`:00 (exclusive); a window ending at 45 or 90
    // includes that half's stoppage time.
    function window(from, to) {
      const inW = x => x.t && x.period <= 2 && x.t.idx >= from && x.t.idx < to;
      const pick = list => list.filter(inW);
      return { goals: pick(goals), corners: pick(corners), cards: pick(cards), pens: pick(pensInPlay) };
    }
    // First to X goals/corners in a period.
    function race(x, what = 'goals', per = 'REG') {
      const list = (what === 'corners' ? corners : goals).filter(e => inPer(e, per));
      const n = { home: 0, away: 0 };
      for (const e of list) {
        if (!e.side) continue;
        if (++n[e.side] === x) return { winner: T(e.side).name, when: e.t?.display || '' };
      }
      return { winner: 'Neither', when: '' };
    }
    // Asian handicap / goal line / corner lines.
    function line({ market, per = 'REG', side: s = 'home', value, ou = 'over' }) {
      const list = market.startsWith('corners') ? corners : market.startsWith('cards') ? cards : goals;
      const fromBox = market.startsWith('corners') && !corners.length;
      if (fromBox && per !== 'REG') return { label: "Can't check", parts: [], detail: 'ESPN has corner totals for the whole match only' };
      const isGoals = list === goals;
      const hh = fromBox ? boxCorners('home') : isGoals ? goalsIn(per, 'home') : count(list, per, 'home');
      const aa = fromBox ? boxCorners('away') : isGoals ? goalsIn(per, 'away') : count(list, per, 'away');
      if (market.endsWith('handicap')) {
        const margin = s === 'home' ? hh - aa : aa - hh;
        return { ...settleQuarter(margin, value, 'handicap'), detail: `${T(s).name} ${hh === aa ? 'level' : margin > 0 ? 'won' : 'lost'} ${s === 'home' ? hh : aa}-${s === 'home' ? aa : hh}; with ${value > 0 ? '+' : ''}${value}` };
      }
      const tot = market.endsWith('team-total') ? (s === 'home' ? hh : aa) : hh + aa;
      return { ...settleQuarter(tot, value, ou), detail: `Total ${tot}` };
    }

    // ---------- players ----------
    const subOn = {}, subOff = {};
    for (const s of subs) { if (s.on) subOn[`${s.side}|${s.on}`] = s; if (s.off) subOff[`${s.side}|${s.off}`] = s; }
    const players = [];
    for (const r of data.rosters || []) {
      const s = sideOf(r.team);
      for (const p of r.roster || []) {
        const st = Object.fromEntries((p.stats || []).map(x => [x.abbreviation, Number(x.value) || 0]));
        const name = p.athlete?.displayName || '';
        const on = subOn[`${s}|${name}`], off = subOff[`${s}|${name}`];
        const played = !!p.starter || !!p.subbedIn || st.APP > 0 || st.SUB > 0;
        // Started but taken off during the 1st half (incl. 1st half stoppage, not at half time): props void (except friendlies).
        const offFirstHalf = !!p.starter && off && off.period === 1;
        const myGoals = goals.filter(g => g.side === s && !g.own && g.scorer === name);
        players.push({
          side: s, team: T(s)?.short || '', abbr: T(s)?.abbr || '', name, pos: p.position?.abbreviation || '', starter: !!p.starter, played,
          on: on?.t?.display || '', off: off?.t?.display || '', offFirstHalf,
          goals90: myGoals.filter(g => g.period <= 2).length, goalsAll: myGoals.length,
          assists90: goals.filter(g => g.side === s && g.period <= 2 && g.assist === name).length,
          box: { g: st.G, a: st.A, sh: st.SHOT, sot: st.SOG, fc: st.FC, fa: st.FA, off: st.OFF, yc: st.YC, rc: st.RC, sv: st.SV, og: st.OG },
          yc90: regCards.filter(c => c.side === s && c.player === name && !c.red).length,
          rc90: regCards.filter(c => c.side === s && c.player === name && c.red).length,
        });
      }
    }
    // Box-score goals include extra time; compare with the goal list when there was none.
    if (has.rosters && has.events && !extraTime) {
      for (const p of players) {
        if (p.played && p.box.g !== p.goalsAll) notes.push(`${p.name}: ESPN's player stats show ${p.box.g} goal${p.box.g === 1 ? '' : 's'} but its goal list has ${p.goalsAll}. Check the official data.`);
      }
    }
    const scorers = goals.filter(g => g.period <= 2 && !g.own);

    return {
      home, away, T, PERIOD_NAMES, statusName, has, extraTime, hadShootout, notes, cornerNotes,
      goalListOk, injuries, goals, cards, subs, corners, cornersFromBox, shootout, pensInPlay, periods, rows, players, scorers, twoUp,
      scoreAt, window, race, line, settleQuarter, parseClock,
    };
  }

  const api = { compute, settleQuarter, parseClock };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SoccerMarkets = api;
})(typeof window !== 'undefined' ? window : globalThis);
