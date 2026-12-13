// NHL Fair Play "1st Period Injury" check, from the NHL's official Time On Ice reports (TH = home team, TV = visitor,
// e.g. https://www.nhl.com/scores/htmlreports/20262027/TH020476.HTM). Each report lists every shift of every player,
// with its period and time, so it is the official record of whether a player came back after the 1st period.
// nhl.com serves these reports to other websites, so the page reads them directly.
// Works in the browser (window.NhlToi) and in Node (module.exports) for testing.
(function (root) {
  const unesc = s => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n));
  const secs = t => { const [m, s] = t.split(':').map(Number); return m * 60 + s; };
  const mmss = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  const perNum = p => (p === 'OT' ? 4 : Number(p));
  // "MCGROARTY, RUTGER" -> "Rutger Mcgroarty" (for display only; players are matched by jersey number).
  const nice = n => n.split(',').reverse().map(x => x.trim().toLowerCase().replace(/(^|[\s'’-])\S/g, c => c.toUpperCase())).join(' ');

  // Returns { team: 'PITTSBURGH PENGUINS', players: [{ num, name, shifts: [{ per, start, end }] }] }, times in seconds into the period.
  function parse(html) {
    const t = unesc(String(html).replace(/<[^>]+>/g, '|')).replace(/\s*\|\s*/g, '|').replace(/\|+/g, '|');
    const head = /\|(\d{1,2}) ([A-Z\u00C0-\u017F][A-Z\u00C0-\u017F'’.\- ]*, [A-Z\u00C0-\u017F][A-Z\u00C0-\u017F'’.\- ]*)\|Shift #/g;
    const starts = [];
    let m;
    while ((m = head.exec(t))) starts.push({ i: m.index, num: m[1], raw: m[2] });
    const players = starts.map((s, k) => {
      const block = t.slice(s.i, k + 1 < starts.length ? starts[k + 1].i : t.length);
      const shifts = [];
      const row = /\|\d+\|(1|2|3|4|5|6|7|OT)\|(\d+:\d\d) \/ \d+:\d\d\|(\d+:\d\d) \/ \d+:\d\d\|/g;
      let r;
      while ((r = row.exec(block))) shifts.push({ per: perNum(r[1]), start: secs(r[2]), end: secs(r[3]) });
      return { num: s.num, name: nice(s.raw), shifts };
    });
    return { players };
  }

  // How far the report goes: the latest period with a shift, and the latest shift end in it (seconds).
  function progress(report) {
    let per = 0, end = 0;
    for (const p of report.players) for (const s of p.shifts) if (s.per > per || (s.per === per && s.end > end)) { per = s.per; end = s.end; }
    return { per, end };
  }

  // Players who were on the ice in the 1st period and had no shift after it. Also lists players whose last shift was
  // in the 2nd (not covered by the 1st Period Injury rule, shown for reference).
  // final: the game is over. During a game, a player is only listed once the report has reached the period after next
  // (a skater can go several minutes without a shift, and a goalie's shift only shows once it ends).
  // A goalie is only listed when another goalie of his team played after him (he was replaced).
  function leftEarly(report, final = true) {
    const out = [];
    const pr = progress(report);
    const pastIt = per => pr.per >= per + 2 || (final && pr.per > per);
    const isGoalie = p => p.shifts.some(s => s.end - s.start >= 240);   // goalies play whole stretches; skaters' shifts are short
    for (const p of report.players) {
      if (!p.shifts.length) continue;
      const last = p.shifts.reduce((a, b) => (b.per > a.per || (b.per === a.per && b.end > a.end) ? b : a));
      const first = p.shifts.reduce((a, b) => (b.per < a.per || (b.per === a.per && b.start < a.start) ? b : a));
      if (last.per > 2 || !pastIt(last.per)) continue;
      const inPer = n => p.shifts.filter(s => s.per === n);
      const goalie = isGoalie(p);
      if (goalie && !report.players.some(q => q !== p && isGoalie(q) && q.shifts.some(s => s.per > last.per || (s.per === last.per && s.start >= last.end)))) continue;
      out.push({
        num: p.num, name: p.name, lastPer: last.per, firstPer: first.per,
        lastShiftEnd: mmss(last.end), lastShiftEndSec: last.end,
        p1Shifts: inPer(1).length, p1Toi: mmss(inPer(1).reduce((n, s) => n + (s.end - s.start), 0)),
        goalie,
      });
    }
    return out;
  }

  const api = { parse, leftEarly, progress, mmss };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NhlToi = api;
})(typeof window !== 'undefined' ? window : globalThis);
