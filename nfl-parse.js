// Parses ESPN NFL play-by-play text into rushing / receiving stats per drive.
// Works in the browser (window.NFLParse) and in Node (module.exports) for testing.
(function (root) {
  // Plays that never produce rushing or receiving yards for the offense.
  const SKIP_TYPES = new Set([
    'Kickoff', 'Punt', 'Field Goal Good', 'Field Goal Missed', 'Blocked Field Goal', 'Blocked Punt',
    'Timeout', 'Official Timeout', 'Two-minute warning', 'End Period', 'End of Half', 'End of Game',
    'Sack',
    'Kickoff Return Touchdown', 'Punt Return Touchdown', 'Extra Point Good', 'Extra Point Missed',
    'Two Point Pass', 'Two Point Rush', 'Coin Toss',
  ]);

  // NFL play text uses a few team codes that differ from ESPN's.
  const ALIAS = { HST: 'HOU', LA: 'LAR', CLV: 'CLE', WAS: 'WSH', ARZ: 'ARI', BLT: 'BAL', JAC: 'JAX', SL: 'STL', SD: 'SD' };
  const norm = c => ALIAS[c] || c;

  const YARDS = String.raw`for (?:(-?\d+) yards?|(no gain))`;
  const RUSH_DIR = String.raw`(?:(?:left|right) (?:end|tackle|guard)|up the middle|scrambles|kneels|rushed|pushed ob|ran ob|${YARDS})`;
  const NAME = String.raw`[A-Z][A-Za-z']*\.\s?[A-Z][A-Za-z'.\- ]*?`;

  const PASS_RE = new RegExp(String.raw`\bpass(?: (?:short|deep))?(?: (?:left|right|middle))? to (${NAME})(?= to | for | pushed | ran | at | \(|,)`);
  const RUSH_RE = new RegExp(String.raw`^(${NAME}) ${RUSH_DIR}`);
  const YARDS_RE = new RegExp(YARDS + '(, TOUCHDOWN)?');
  const PASSER_RE = new RegExp(String.raw`^(${NAME}) (?:pass|spiked)\b`);

  function cleanText(text) {
    let t = String(text || '');
    // After a replay reversal the text repeats the play as corrected: keep only that part.
    const rev = t.lastIndexOf('REVERSED.');
    if (rev !== -1) t = t.slice(rev + 'REVERSED.'.length);
    // Ignore anything after a two-point try or extra point: those aren't counted in player stats.
    t = t.split(/TWO-POINT CONVERSION ATTEMPT/i)[0];
    // Strip leading formation tags and eligibility announcements.
    for (let i = 0; i < 5; i++) {
      const before = t;
      t = t.replace(/^\s*\([^)]*\)\s*/, '')
           .replace(/^.*?reported in as eligible\.\s*/i, '')
           .replace(/^Direct snap to [A-Z][A-Za-z']*\.\s?[A-Za-z'.\- ]+?\.\s+(?=[A-Z])/, '');
      if (t === before) break;
    }
    return t.trim();
  }

  // Returns a list of {kind:'rush'|'rec'|'pass', player, yards, td, …} or null.
  // A completed pass gives two entries: the passer's and the receiver's.
  function parsePlay(play, offense) {
    const out = parseRushRec(play, offense);
    let pt = cleanText(play.text || '');
    // "X FUMBLES, and recovers at SF 29. X pass incomplete …": the pass comes after the recovery.
    const rec = /^[^]*?recovers at [A-Z]{2,3} -?\d+\.\s*(?=[A-Z][A-Za-z']*\.\S+ (?:pass|spiked)\b)/.exec(pt);
    if (rec) pt = pt.slice(rec[0].length);
    const passer = PASSER_RE.exec(pt);
    if (passer && !SKIP_TYPES.has(play.type?.text || '') && !/No Play\.?/i.test(play.text || '')) {
      const t = pt;
      const recs = [].concat(out || []).filter(r => r.kind === 'rec');
      if (recs.length) {
        out.push({ kind: 'pass', player: passer[1].trim(), cmp: 1, att: 1, int: 0,
          yards: recs.reduce((n, r) => n + r.yards, 0), td: recs.some(r => r.td) });
      } else if (!/\bsacked\b/.test(t)) {
        return [{ kind: 'pass', player: passer[1].trim(), cmp: 0, att: 1, int: /INTERCEPTED/.test(t) ? 1 : 0, yards: 0, td: false }];
      }
    }
    return out;
  }

  const fromFull = full => { const [first, ...rest] = full.split(' '); return `${first[0]}.${rest.join(' ')}`; };

  function parseRushRec(play, offense) {
    const r = parseRushRecOne(play, offense);
    return r == null ? null : [].concat(r);
  }

  function parseRushRecOne(play, offense) {
    const type = play.type?.text || '';
    // Occasionally ESPN only has the scoring-summary text: "Rome Odunze 6 Yd pass from Caleb Williams (…)".
    const NM = String.raw`[A-Z][\w'.-]*(?: [A-Z][\w'.-]*)+`;
    const sum = new RegExp(String.raw`^(${NM}) (\d+) Yd (pass from (${NM})|Run|Rush)\b`, 'i').exec(play.text || '');
    if (sum) {
      const yards = parseInt(sum[2], 10);
      if (!sum[4]) return { kind: 'rush', player: fromFull(sum[1]), yards, td: true };
      return [{ kind: 'rec', player: fromFull(sum[1]), yards, td: true },
              { kind: 'pass', player: fromFull(sum[4]), cmp: 1, att: 1, int: 0, yards, td: true }];
    }
    if (SKIP_TYPES.has(type)) return null;
    const raw = play.text || '';
    if (/No Play\.?/i.test(raw)) return null;
    const t = cleanText(raw);
    if (!t || /\bsacked\b/.test(t)) return null;

    // Aborted snap: scored as a 0-yard rush by the player who fumbled the exchange.
    const ab = new RegExp(String.raw`^(${NAME}) (?:FUMBLES \(Aborted\)|Aborted\.)`).exec(t);
    if (ab) return { kind: 'rush', player: ab[1].trim(), yards: 0, td: false };
    if (/\bAborted\b/.test(t)) return null;

    const pm = PASS_RE.exec(t);
    if (pm && !/\bincomplete\b|INTERCEPTED/.test(t.slice(0, pm.index + pm[0].length))) {
      const ym = YARDS_RE.exec(t.slice(pm.index));
      if (!ym) return null;
      if (/TOUCHDOWN NULLIFIED/.test(t)) {
        // Offensive foul during the play: yards count only up to the spot of the foul.
        const yds = yardsToSpot(play, t);
        return yds == null ? null : { kind: 'rec', player: pm[1].trim(), yards: yds, td: false };
      }
      const yards = fumbleSpot(play, t, offenseFoulCap(play, t, offense, spotCheck(play, t, pm.index, ym[2] ? 0 : parseInt(ym[1], 10))));
      return withLaterals({ kind: 'rec', player: pm[1].trim(), yards, td: !!ym[3] }, t);
    }
    if (/\bpass\b/.test(t.split(/\.\s/)[0])) return null; // incomplete / intercepted / spike

    const rm = RUSH_RE.exec(t);
    if (rm) {
      const ym = YARDS_RE.exec(t);
      if (!ym) return null;
      if (/TOUCHDOWN NULLIFIED/.test(t)) {
        const yds = yardsToSpot(play, t);
        return yds == null ? null : { kind: 'rush', player: rm[1].trim(), yards: yds, td: false };
      }
      let yards = ym[2] ? 0 : parseInt(ym[1], 10);
      if (/\bkneels\b/.test(t) && typeof play.statYardage === 'number' && !play.isPenalty) yards = play.statYardage;
      const staleStart = typeof play._prevEnd === 'number' && play._prevEnd !== play.start?.yardsToEndzone;
      if (!/\bkneels\b/.test(t) || !(typeof play.statYardage === 'number' && !play.isPenalty) || staleStart) yards = spotCheck(play, t, 0, yards);
      yards = fumbleSpot(play, t, offenseFoulCap(play, t, offense, yards));
      return withLaterals({ kind: 'rush', player: rm[1].trim(), yards, td: !!ym[3] }, t);
    }
    return null;
  }

  // "… Lateral to X to PIT 38 for 4 yards": those yards belong to X in the same category.
  const LATERAL_RE = new RegExp(String.raw`Lateral to (${NAME})(?= to | for | pushed | ran | at )[^.]*?` + YARDS + '(, TOUCHDOWN)?', 'g');
  function withLaterals(first, t) {
    const out = [first];
    for (const m of t.matchAll(LATERAL_RE)) {
      out.push({ kind: first.kind, player: m[1].trim(), yards: m[3] ? 0 : parseInt(m[2], 10), td: !!m[4], lateral: true });
      if (m[4]) first.td = false;
    }
    return out;
  }

  // Offensive foul during the play (e.g. holding) enforced at a spot short of where the play ended:
  // official stats only credit yards up to that spot.
  // The play text gives both the yards ("for 2 yards") and where the play ended ("to PHI 46"). When an official
  // correction changes a play, ESPN sometimes updates the spot but not the yards (game book: "to PHI 46 for 1 yard",
  // ESPN: "to PHI 46 for 2 yards"), so on a plain run or catch the spot wins.
  // ESPN can also keep a stale starting spot for such a play; then the previous play's end spot (in the same drive)
  // is where this one really started ("to PHI 47" then "to PHI 46 for 2 yards" = 1 yard, as in the game book).
  function spotCheck(play, t, from, yards) {
    if (/\bFUMBLES\b|\bLateral\b|NULLIFIED|REVERSED|\bPENALTY\b/i.test(t)) return yards;
    const m = /\bto ([A-Z]{2,3} -?\d+|50) for (?:-?\d+ yards?|no gain)/.exec(t.slice(from));
    if (!m) return yards;
    let spot = yardsToSpot(play, `enforced at ${m[1]}`);
    const prevEnd = play._prevEnd;
    const start = play.start?.yardsToEndzone;
    if (spot != null && typeof prevEnd === 'number' && typeof start === 'number' && prevEnd !== start) {
      spot += prevEnd - start;   // measure from where the previous play actually ended
    }
    return spot == null ? yards : spot;
  }

  // A run or catch that ends in a fumble: official NFL stats credit the ball carrier with the smaller of the yards in
  // the text and the yards to where the ball was recovered (or went out of bounds). A ball recovered behind him cuts
  // his yards ("for 3 yards … recovered by TB at CAR 2" = 2); a loose ball that goes forward adds nothing ("for 10
  // yards … RECOVERED by LA at LA 45" = 10). Measured from where the text says the play ended, not ESPN's starting
  // spot, which can be stale. Checked against ESPN box scores for weeks 12-13 (one exception: a runner who lost the
  // ball a yard before being tackled, which the text doesn't record).
  function fumbleSpot(play, t, yards) {
    if (!/\bFUMBLES\b/.test(t) || /\(Aborted\)|\bAborted\b/.test(t)) return yards;
    const i = t.search(/\bFUMBLES\b/);
    const after = t.slice(i);
    const rec = /(?:recovered by [A-Z]{2,3}-[^ ]+(?: [A-Z][\w.'-]+)* at|and recovers at|out of bounds at) ([A-Z]{2,3} -?\d+|50)\b/i.exec(after);
    const endSpot = [...t.slice(0, i).matchAll(/\bto ([A-Z]{2,3} -?\d+|50)\b/g)].pop();
    if (!rec || !endSpot) return yards;
    const a = yardsToSpot(play, `enforced at ${endSpot[1]}`), b = yardsToSpot(play, `enforced at ${rec[1]}`);
    if (a == null || b == null) return yards;
    return Math.min(yards, yards + (b - a));
  }

  function offenseFoulCap(play, t, offense, yards) {
    if (!offense) return yards;
    const pen = /PENALTY on ([A-Z]{2,3})-[^,]*,[^,]*,\s*\d+ yards?, enforced at ([A-Z]{2,3} \d+|50)/.exec(t);
    if (!pen || norm(pen[1]) !== norm(offense)) return yards;
    const spot = yardsToSpot(play, 'enforced at ' + pen[2]);
    return spot != null && spot < yards ? spot : yards;
  }

  // Yards from the line of scrimmage to "enforced at TEAM NN" (spot fouls).
  function yardsToSpot(play, t) {
    const start = play.start || {};
    if (/enforced at 50\b/.test(t) && start.yardsToEndzone != null) return start.yardsToEndzone - 50;
    const spot = /enforced at ([A-Z]{2,3}) (\d+)/.exec(t);
    const pos = /^([A-Z]{2,3}) (\d+)$/.exec(start.possessionText || '');
    if (!spot || !pos || start.yardsToEndzone == null) return null;
    const startOnDefSide = start.yardsToEndzone === Number(pos[2]);
    const sameSide = norm(spot[1]) === norm(pos[1]);
    const n = Number(spot[2]);
    const spotToEndzone = (sameSide === startOnDefSide) ? n : 100 - n;
    return start.yardsToEndzone - spotToEndzone;
  }

  // Records on each snap where the previous snap of the same drive ended (skipping kicks, timeouts and penalties,
  // whose spots don't carry over), so spotCheck can tell when ESPN's own starting spot is stale.
  function markPreviousEnds(drive) {
    let prev = null;
    for (const p of drive.plays || []) {
      const type = p.type?.text || '';
      if (/Kickoff|Punt|Timeout|Two-minute|End Period|End of|Penalty/i.test(type) || /\bPENALTY\b|No Play/i.test(p.text || '')) { prev = null; continue; }
      p._prevEnd = prev && prev.end?.team?.id === p.start?.team?.id ? prev.end?.yardsToEndzone : undefined;
      prev = p;
    }
  }

  // Aggregates a drive's plays into per-player totals, in order of first appearance.
  function driveStats(drive) {
    const players = new Map();
    const get = name => {
      if (!players.has(name)) players.set(name, {
        name, pass: { cmp: 0, att: 0, yds: 0, td: 0, int: 0 }, rush: { att: 0, yds: 0, td: 0 }, rec: { rec: 0, yds: 0, td: 0 },
      });
      return players.get(name);
    };
    const offense = drive.team?.abbreviation;
    markPreviousEnds(drive);
    for (const play of drive.plays || []) {
      const parsed = parsePlay(play, offense);
      if (!parsed) continue;
      for (const r of [].concat(parsed)) {
        const p = get(r.player);
        const add = r.lateral ? 0 : 1; // a lateral adds yards, not an attempt or catch
        if (r.kind === 'pass') {
          p.pass.cmp += r.cmp; p.pass.att += r.att; p.pass.yds += r.yards; p.pass.td += r.td ? 1 : 0; p.pass.int += r.int;
        } else if (r.kind === 'rush') {
          p.rush.att += add; p.rush.yds += r.yards; p.rush.td += r.td ? 1 : 0;
        }
        else if (r.kind === 'rec') { p.rec.rec += add; p.rec.yds += r.yards; p.rec.td += r.td ? 1 : 0; }
      }
    }
    return [...players.values()];
  }

  // Key used to match "A.St. Brown" with box-score "Amon-Ra St. Brown".
  function nameKey(abbrev) {
    const m = /^([A-Za-z])[A-Za-z']*\.\s?(.+)$/.exec(abbrev || '');
    if (!m) return (abbrev || '').toLowerCase();
    return m[1].toLowerCase() + '|' + lastKey(m[2]);
  }
  function lastKey(last) {
    return String(last).replace(/\b(Jr|Sr|II|III|IV|V)\b\.?/g, '').replace(/[^A-Za-z]/g, '').toLowerCase();
  }
  function athleteKey(a) {
    return (a.firstName || a.displayName || '?')[0].toLowerCase() + '|' + lastKey(a.lastName || '');
  }

  const api = { parsePlay, driveStats, markPreviousEnds, cleanText, nameKey, athleteKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NFLParse = api;
})(typeof window !== 'undefined' ? window : globalThis);
