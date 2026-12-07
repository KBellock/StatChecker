// Parses ESPN college football play-by-play text into passing / rushing / receiving stats per drive.
// College scoring differs from the NFL: a sack counts as a rushing attempt (negative yards) for the passer.
// Works in the browser (window.CFBParse) and in Node (module.exports) for testing.
(function (root) {
  const SKIP_TYPES = new Set([
    'Kickoff', 'Kickoff Return Touchdown', 'Punt', 'Punt Return', 'Punt Return Touchdown', 'Blocked Punt',
    'Blocked Punt Touchdown', 'Field Goal Good', 'Field Goal Missed', 'Blocked Field Goal',
    'Blocked Field Goal Touchdown', 'Timeout', 'End Period', 'End of Half', 'End of Game', 'End of Regulation',
    'Coin Toss', 'Extra Point Good', 'Extra Point Missed', 'Two Point Pass', 'Two Point Rush',
  ]);

  // "#23 C.Bowers" style name; stops before the next keyword.
  const HN = String.raw`#\d+ ([A-Z][A-Za-z'.,\- ]*?)`;
  const STOP = String.raw`(?= rush\b| pass\b| sacked\b| caught\b| for\b| fumbled\b| at\b| to\b|,(?! (?:Jr|Sr|II|III|IV)\b)|\s*$)`;
  const YDS = String.raw`for (?:(-?\d+) yards?(?: (gain|loss))?|(no gain))(?: \((-?\d+)\))?`;

  const RUSH_RE = new RegExp(String.raw`^${HN}${STOP} rush\b.*?${YDS}`);
  const SACK_RE = new RegExp(String.raw`^${HN}${STOP} sacked\b.*?for (?:loss of (\d+) yards?|(\d+) yards?|(no gain))`);
  const COMP_RE = new RegExp(String.raw`^${HN}${STOP} pass complete\b.*? to ${HN}${STOP}.*?${YDS}`);
  const INC_RE = new RegExp(String.raw`^${HN}${STOP} pass incomplete\b`);
  const INT_RE = new RegExp(String.raw`^${HN}${STOP} pass intercepted\b`);

  // Short formats: "J. Baugh run for 0 yds", "T. Woodgett run for 65 yds, for a TD", "KJ Jackson pass incomplete"
  const SN = String.raw`([A-Z][A-Za-z'.\-]*\.? ?[A-Z][A-Za-z'.\-]*(?: (?:Jr\.|Sr\.|II|III|IV))?)`;
  const S_RUSH_RE = new RegExp(String.raw`^${SN} run for (?:(-?\d+) yds?|(no gain))(, for a TD)?`);
  const S_COMP_RE = new RegExp(String.raw`^${SN} pass (?:complete )?to ${SN}(?: for (-?\d+) yds?)?(, for a TD)?`);
  const S_INC_RE = new RegExp(String.raw`^${SN} pass incomplete`);
  const S_INT_RE = new RegExp(String.raw`^${SN} pass intercepted`);
  const S_SACK_RE = new RegExp(String.raw`^${SN} sacked by .*? for a loss of (\d+) yards?`);
  // Scoring-summary text: "Craig Dandridge 22 Yd pass from Gunner Stockton (…)", "Byrum Brown 1 Yd Run (…)"
  const FULL = String.raw`[A-Z][\w'.-]*(?: [A-Z][\w'.-]*)+`;
  const SUM_RE = new RegExp(String.raw`^(${FULL}) (\d+) Yd (?:pass from (${FULL})|Run|Rush)\b`, 'i');

  // "C. Bowers" / "Craig Dandridge" / "KJ Jackson" -> "C.Bowers" so one player gets one row.
  function shortName(name) {
    const n = String(name).trim().replace(/,\s*/g, ' ').replace(/\s+/g, ' ');
    const m = /^([A-Z])[A-Za-z']*\.\s?(.+)$/.exec(n);
    if (m) return `${m[1]}.${m[2]}`;
    const [first, ...rest] = n.split(' ');
    return rest.length ? `${first[0]}.${rest.join(' ')}` : n;
  }

  function cleanText(text) {
    let t = String(text || '');
    // Ignore the try after a touchdown and any review notes.
    t = t.split(/\bkick attempt\b|two-point|2pt conversion|\bPAT\b|The previous play is under/i)[0];
    t = t.replace(/^\s*\(\d{1,2}:\d{2}\)\s*/, '');                       // "(10:47) "
    t = t.replace(/^(?:No Huddle-|No Huddle )?(?:Shotgun|Pistol|Under Center|Wildcat)\s+/i, '');
    t = t.replace(/^No Huddle\s+/i, '');
    return t.trim();
  }

  const ownTD = seg => /TOUCHDOWN|for a TD/i.test(seg.split(/fumbled|fumble by|intercepted|\breturn\b/i)[0]);
  // When a penalty changes the yardage, ESPN puts the official figure in parentheses: "for 37 yards gain (1)".
  const yardsOf = (n, dir, none, official) => (official != null ? parseInt(official, 10)
    : none ? 0 : (dir === 'loss' ? -Math.abs(parseInt(n, 10)) : parseInt(n, 10)));
  const nullified = t => /nullified by penalty/i.test(t);

  // Returns a list of {kind:'rush'|'rec'|'pass', player, yards, td, cmp, att, int} or null.
  function parsePlay(play) {
    const type = play.type?.text || '';
    const raw = play.text || '';
    if (SKIP_TYPES.has(type) || /\bNO PLAY\b/i.test(raw)) return null;

    const sum = SUM_RE.exec(raw);
    if (sum) {
      const yards = parseInt(sum[2], 10);
      if (!sum[3]) return [{ kind: 'rush', player: shortName(sum[1]), yards, td: true }];
      return [{ kind: 'rec', player: shortName(sum[1]), yards, td: true },
              { kind: 'pass', player: shortName(sum[3]), cmp: 1, att: 1, int: 0, yards, td: true }];
    }

    const t = cleanText(raw);
    if (/Illegal Forward Pass/i.test(t)) return null; // not counted in the box score
    let m;
    if ((m = COMP_RE.exec(t))) {
      // A touchdown wiped out by an offensive foul keeps only the yards up to the foul (ESPN's statYardage).
      const yards = nullified(t) ? (play.statYardage ?? 0) : yardsOf(m[3], m[4], m[5], m[6]);
      const td = !nullified(t) && ownTD(t);
      return [{ kind: 'rec', player: shortName(m[2]), yards, td },
              { kind: 'pass', player: shortName(m[1]), cmp: 1, att: 1, int: 0, yards, td }];
    }
    if ((m = INT_RE.exec(t))) return [{ kind: 'pass', player: shortName(m[1]), cmp: 0, att: 1, int: 1, yards: 0, td: false }];
    if ((m = INC_RE.exec(t))) {
      // Intentional grounding is scored as a sack: a rush for the passer, not a pass attempt.
      if (/Intentional Grounding/i.test(t) && type === 'Sack') {
        return [{ kind: 'rush', player: shortName(m[1]), yards: play.statYardage ?? 0, td: false, sack: true }];
      }
      if (/\bSpike\b/i.test(t)) return null; // spikes aren't counted as attempts in college box scores
      return [{ kind: 'pass', player: shortName(m[1]), cmp: 0, att: 1, int: 0, yards: 0, td: false }];
    }
    if ((m = SACK_RE.exec(t))) {
      const yards = m[4] ? 0 : -Math.abs(parseInt(m[2] ?? m[3], 10));
      return [{ kind: 'rush', player: shortName(m[1]), yards, td: false, sack: true }];
    }
    if ((m = RUSH_RE.exec(t))) {
      const yards = nullified(t) ? (play.statYardage ?? 0) : yardsOf(m[2], m[3], m[4], m[5]);
      return [{ kind: 'rush', player: shortName(m[1]), yards, td: !nullified(t) && ownTD(t) }];
    }

    // Short formats
    if ((m = S_COMP_RE.exec(t))) {
      const yards = m[3] != null ? parseInt(m[3], 10) : (play.statYardage ?? 0), td = !!m[4];
      return [{ kind: 'rec', player: shortName(m[2]), yards, td },
              { kind: 'pass', player: shortName(m[1]), cmp: 1, att: 1, int: 0, yards, td }];
    }
    if ((m = S_INT_RE.exec(t))) return [{ kind: 'pass', player: shortName(m[1]), cmp: 0, att: 1, int: 1, yards: 0, td: false }];
    if ((m = S_INC_RE.exec(t))) return [{ kind: 'pass', player: shortName(m[1]), cmp: 0, att: 1, int: 0, yards: 0, td: false }];
    if ((m = S_SACK_RE.exec(t))) return [{ kind: 'rush', player: shortName(m[1]), yards: -parseInt(m[2], 10), td: false, sack: true }];
    if ((m = S_RUSH_RE.exec(t))) return [{ kind: 'rush', player: shortName(m[1]), yards: m[3] ? 0 : parseInt(m[2], 10), td: !!m[4] }];

    // Kneel-downs are credited to the team in college box scores, even when the quarterback is named.
    if ((m = /^Kneel down\b.*?for (?:loss of (\d+) yards?|(no gain))/i.exec(t))) {
      return [{ kind: 'rush', player: 'Team', yards: m[2] ? 0 : -parseInt(m[1], 10), td: false }];
    }
    return null;
  }

  function driveStats(drive) {
    const players = new Map();
    const get = name => {
      if (!players.has(name)) players.set(name, {
        name, pass: { cmp: 0, att: 0, yds: 0, td: 0, int: 0 }, rush: { att: 0, yds: 0, td: 0, sacks: 0 }, rec: { rec: 0, yds: 0, td: 0 },
      });
      return players.get(name);
    };
    for (const play of drive.plays || []) {
      for (const r of parsePlay(play) || []) {
        const p = get(r.player);
        if (r.kind === 'pass') {
          p.pass.cmp += r.cmp; p.pass.att += r.att; p.pass.yds += r.yards; p.pass.td += r.td ? 1 : 0; p.pass.int += r.int;
        } else if (r.kind === 'rush') {
          p.rush.att++; p.rush.yds += r.yards; p.rush.td += r.td ? 1 : 0; p.rush.sacks += r.sack ? 1 : 0;
        } else {
          p.rec.rec++; p.rec.yds += r.yards; p.rec.td += r.td ? 1 : 0;
        }
      }
    }
    return [...players.values()];
  }

  function lastKey(last) {
    return String(last).replace(/\b(Jr|Sr|II|III|IV|V)\b\.?/g, '').replace(/[^A-Za-z]/g, '').toLowerCase();
  }
  function nameKey(abbrev) {
    const m = /^([A-Za-z])[A-Za-z']*\.\s?(.+)$/.exec(abbrev || '');
    return m ? m[1].toLowerCase() + '|' + lastKey(m[2]) : (abbrev || '').toLowerCase();
  }
  function athleteKey(a) {
    return (a.firstName || a.displayName || '?')[0].toLowerCase() + '|' + lastKey(a.lastName || '');
  }

  const api = { parsePlay, driveStats, cleanText, nameKey, athleteKey, shortName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CFBParse = api;
})(typeof window !== 'undefined' ? window : globalThis);
