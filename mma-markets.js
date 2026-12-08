// MMA (UFC) market results from ESPN's UFC scoreboard: winner, method (KO/TKO, submission, decision), round and time of the
// finish, and each judge's scorecard. Settles per the sportsbook's MMA house rules. Stat props (significant strikes,
// takedowns, knockdowns) and exact method (punch, kick, armbar…) settle on ufcstats.com, which ESPN doesn't cover.
// Works in the browser (window.MMAMarkets) and in Node (module.exports).
(function (root) {
  const ROUND_SECS = 300;

  // ESPN competition (one fight) -> settlement input.
  function fromEspn(c) {
    const comps = c.competitors || [];
    const names = comps.map(x => x.athlete?.displayName || x.athlete?.fullName || '?');
    const winner = comps.findIndex(x => x.winner);
    const outcome = (c.details || []).map(d => d.type?.text || '').find(t => /unofficial winner|draw|no contest/i.test(t)) || '';
    const method = /kotko|ko\b|tko/i.test(outcome) ? 'KO/TKO' : /submission/i.test(outcome) ? 'Submission' : /decision/i.test(outcome) ? 'Decision'
      : /no contest/i.test(outcome) ? 'No Contest' : /draw/i.test(outcome) ? 'Draw' : '';
    const judges = comps.map(x => (x.linescores?.[0]?.linescores || []).map(l => Number(l.value)));
    const m = /(\d+):(\d{2})/.exec(c.status?.displayClock || '');
    return {
      names, records: comps.map(x => x.records?.[0]?.summary || ''), winner: winner >= 0 ? winner : null, method, outcomeText: outcome,
      round: c.status?.period || null, clock: c.status?.displayClock || '', clockSec: m ? Number(m[1]) * 60 + Number(m[2]) : null,
      scheduled: c.format?.regulation?.periods || 3, weightClass: c.type?.abbreviation || '', state: c.status?.type?.state || '',
      judges: judges[0]?.length && judges[1]?.length ? judges : null, date: c.date,
    };
  }

  const ordinal = n => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th'}`;

  function compute(f) {
    const P = i => f.names[i];
    const notes = [];
    const done = f.state === 'post';
    if (!done) notes.push(f.state === 'pre' ? "This fight hasn't happened yet." : 'This fight is in progress; results below are as of now.');
    const fullTime = f.scheduled * ROUND_SECS;
    const elapsed = f.round && f.clockSec != null ? (f.round - 1) * ROUND_SECS + f.clockSec : null;
    const wentDistance = f.round === f.scheduled && f.clockSec === ROUND_SECS;

    // Judges: who each judge had winning.
    let cards = null, decisionType = '';
    if (f.judges) {
      cards = f.judges[0].map((a, i) => (a > f.judges[1][i] ? 0 : a < f.judges[1][i] ? 1 : -1));
      const for0 = cards.filter(x => x === 0).length, for1 = cards.filter(x => x === 1).length, even = cards.filter(x => x === -1).length;
      const wn = Math.max(for0, for1), ln = Math.min(for0, for1), w = for0 > for1 ? 0 : 1;
      // House rules: unanimous = all judges; majority = two judges and the third a draw; split = two judges and the third the opponent.
      if (for0 === for1) decisionType = even === cards.length ? 'Unanimous Draw' : 'Split Draw';
      else if (wn === cards.length) decisionType = 'Unanimous Decision';
      else if (wn === 2 && ln === 1) decisionType = 'Split Decision';
      else if (wn === 2 && even === 1) decisionType = 'Majority Decision';
      else if (wn === 1 && even === 2) decisionType = 'Majority Draw';
      else decisionType = 'Decision';
      if (f.winner != null && !/draw/i.test(decisionType) && w !== f.winner) notes.push("ESPN's winner doesn't match the judges' scores. Check the official result.");
      if (f.winner != null && /draw/i.test(decisionType)) notes.push(`ESPN lists ${f.names[f.winner]} as the winner but the judges' scores are a ${decisionType.toLowerCase()}. Check the official result.`);
    }
    if (f.winner == null && /winner/i.test(f.outcomeText) && /draw/i.test(decisionType)) notes.push(`ESPN says "${f.outcomeText}" but marks no winner; the judges' scores are a ${decisionType.toLowerCase()}. Check the official result.`);
    // Overall outcome
    let method = f.method;
    const isDraw = f.winner == null && cards && /draw/i.test(decisionType);
    if (!method) {
      if (isDraw) method = 'Draw';
      else if (f.winner != null && wentDistance && cards) method = 'Decision';
      else if (f.winner != null && !wentDistance) { method = 'Stoppage'; notes.push("ESPN doesn't say how this fight was stopped (KO/TKO, submission or disqualification). Check ufcstats.com."); }
      else if (done) notes.push("ESPN has no result for this fight. Check the official result (ufcstats.com).");
    }
    if (cards && !wentDistance && done) notes.push('The fight ended early but went to the scorecards: a technical decision or technical draw. Check the official result.');
    const decision = method === 'Decision' || isDraw;
    // Disqualification: a win inside the distance for spread, round betting and "go the distance" (No).
    const stoppage = /KO|Submission|Stoppage|Disqualification/.test(method);
    const noContest = method === 'No Contest';
    const winnerName = f.winner != null ? P(f.winner) : isDraw ? 'Draw' : '—';

    const rows = { result: [], time: [] };
    if (done && noContest) {
      rows.result.push(['All markets', 'Void (No Contest)', `${f.exact || 'No Contest'}: all bets are void except markets already decided before the fight was stopped`]);
    } else if (done) {
      const exact = f.exact || (method === 'Decision' ? decisionType || 'Decision' : method);
      rows.result.push(
        ['Fight winner (moneyline)', winnerName, isDraw ? `${decisionType}: the Draw wins where offered; 2-way moneyline bets are void` : ''],
        ['Method of victory', isDraw ? decisionType : f.winner != null ? `${P(f.winner)} by ${exact}` : '—', method === 'Stoppage' ? 'Stoppage type not in ESPN data' : ''],
        ['Stoppage or decision', decision ? 'Decision' : stoppage ? 'Stoppage (inside the distance)' : '—'],
        ['Will the fight go the distance?', decision ? 'Yes' : stoppage ? 'No' : '—', decision ? 'Went to the judges\' scorecards' : ''],
        ['Round betting', isDraw ? 'Draw (void if Draw not offered)' : decision ? `${P(f.winner)} by decision` : stoppage ? `${P(f.winner)} in round ${f.round}` : '—',
          stoppage ? `"Either fighter" round betting: round ${f.round}; grouped rounds win if the group includes round ${f.round}` : ''],
      );
      if (stoppage && f.clockSec != null) {
        const minute = Math.min(5, Math.floor(f.clockSec / 60) + 1);
        rows.result.push(['Winning minute', `${P(f.winner)}: ${ordinal(minute)} minute of round ${f.round}`, `Official time ${f.clock} (minute ${minute} covers ${String(minute - 1).padStart(2, '0')}:00–${String(minute - 1).padStart(2, '0')}:59). If a fighter didn't come out for a round, the last minute of the previous round wins.`]);
      }
      if (elapsed != null) {
        rows.time.push(['Fight ended', `Round ${f.round}, ${f.clock}`, `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')} of fight time (scheduled ${f.scheduled} rounds, ${fullTime / 60} minutes)`]);
        // Total rounds X.5: the halfway point of round X+1 (2:30) divides Over and Under.
        for (let x = 0; x < f.scheduled; x++) {
          const cut = x * ROUND_SECS + 150;   // Under X.5 needs the fight to end by the 149th second of round X+1
          const under = !decision && elapsed < cut;
          rows.time.push([`Total rounds ${x}.5`, under ? `Under ${x}.5` : `Over ${x}.5`, `Under needs a finish by ${ordinal(x + 1)} round 2:29`]);
        }
        rows.time.push(['Round X or earlier / later', decision ? `${ordinal(f.scheduled)} round or later (went the distance)` : `${ordinal(f.round)} round or earlier wins; ${ordinal(f.round)} round or later wins`, 'Split at each round\'s opening bell']);
      }
    }

    // Fight spread: a stoppage (or DQ) win covers any spread; a decision uses the combined judges' points.
    function spread(side, value) {
      if (!done) return { label: 'Not decided yet', detail: '' };
      if (noContest) return { label: 'Void (No Contest)', detail: '' };
      if (stoppage) return { label: f.winner === side ? 'Win' : 'Loss', detail: `${P(f.winner)} won inside the distance` };
      if (!f.judges) return { label: "Can't settle (no scorecards)", detail: '' };
      const mine = f.judges[side].reduce((a, b) => a + b, 0), theirs = f.judges[1 - side].reduce((a, b) => a + b, 0);
      const v = mine - theirs + value;
      return { label: v > 0 ? 'Win' : v < 0 ? 'Loss' : 'Push (void)', detail: `${P(side)} ${mine}-${theirs} on the combined scorecards, with ${value > 0 ? '+' : ''}${value}` };
    }
    // Total rounds with any line (X.5): Under if the fight ended before round X+1's 2:30.
    function totalRounds(line, ou) {
      if (!done || elapsed == null) return { label: 'Not decided yet', detail: '' };
      if (noContest) return { label: 'Void (No Contest)', detail: '' };
      const cut = Math.floor(line) * ROUND_SECS + (line % 1 ? 150 : 0);
      const under = !decision && (line % 1 ? elapsed < cut : elapsed <= cut);
      const res = line % 1 === 0 && !decision && elapsed === cut ? 'Push' : under ? 'Under' : 'Over';
      return { label: res === 'Push' ? 'Push (void)' : (ou === 'over') === (res === 'Over') ? 'Win' : 'Loss', detail: `${res} ${line}: ended round ${f.round} at ${f.clock}` };
    }

    return { ...f, notes, cards, decisionType, method, isDraw, decision, stoppage, noContest, elapsed, rows, spread, totalRounds };
  }

  const api = { fromEspn, compute };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MMAMarkets = api;
})(typeof window !== 'undefined' ? window : globalThis);
