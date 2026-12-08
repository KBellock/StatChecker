// In-game injuries for football, from play text: "GB-K.Zeitler was injured during the play." and
// "** Injury Update: GB-C.Watson has returned to the game." (ESPN play-by-play), plus the official game book's
// "** Injury Update: PIT-J.Sawyer return is Questionable." / "… is Out of the game." lines, which ESPN leaves out.
// Used for the sportsbook's Fair Play injury protection (when a player got hurt and whether they were ruled out).
// Works in the browser (window.Injuries) and in Node (module.exports).
(function (root) {
  const NAME = String.raw`([A-Z]{2,4})-([A-Z][A-Za-z'.\- ]*?[A-Za-z])`;
  const PATTERNS = [
    [new RegExp(`${NAME} was injured during the play`, 'g'), 'injured'],
    [new RegExp(`Injury Update: ${NAME} has returned to the game`, 'g'), 'returned'],
    [new RegExp(`Injury Update: ${NAME} return is (Questionable|Probable|Doubtful)`, 'g'), 'return'],
    [new RegExp(`Injury Update: ${NAME} (?:is|has been ruled) Out(?: of the game)?`, 'gi'), 'out'],
  ];

  // items: [{ period, clock, text, source }] in game order. Returns one row per player with what happened and when.
  function build(items) {
    const players = new Map();
    for (const it of items) {
      for (const [re, kind] of PATTERNS) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(it.text || ''))) {
          const key = `${m[1]}|${m[2]}`;
          const p = players.get(key) || { team: m[1], name: m[2], events: [] };
          const ev = { kind, period: it.period, clock: it.clock, source: it.source, status: m[3] || '' };
          // The same update can come from ESPN and the game book (whose clocks can differ by a play): keep one.
          if (!p.events.some(e => e.kind === ev.kind && e.period === ev.period && e.status === ev.status
            && (e.clock === ev.clock || (e.source !== ev.source && Math.abs(secs(e.clock) - secs(ev.clock)) <= 90)))) p.events.push(ev);
          players.set(key, p);
        }
      }
    }
    const order = e => (e.period || 0) * 10000 - secs(e.clock);
    for (const p of players.values()) {
      p.events.sort((a, b) => order(a) - order(b));
      p.injuries = p.events.filter(e => e.kind === 'injured');
      p.out = p.events.find(e => e.kind === 'out') || null;
      // Status from the latest update: ruled out, returned, questionable/doubtful to return, or hurt with no update after.
      const last = [...p.events].reverse().find(e => ['out', 'returned', 'return', 'injured'].includes(e.kind));
      p.state = p.out ? 'Ruled out' : !last ? '' : last.kind === 'returned' ? 'Returned' : last.kind === 'return' ? `${last.status} to return`
        : 'No return reported';
    }
    return [...players.values()].filter(p => p.injuries.length || p.out || p.events.some(e => e.kind === 'return'));
  }
  const secs = c => { const m = /(\d+):(\d+)/.exec(c || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : 0; };

  // Game book pages (lines from GameBookCheck.loadPdfLines): injury updates with the quarter and the clock of the play
  // they follow (standalone update lines have no clock of their own).
  const QUARTERS = { first: 1, second: 2, third: 3, fourth: 4, overtime: 5 };
  function fromGameBook(pages) {
    const out = [];
    let period = null, clock = null;
    for (const lines of pages) {
      const head = lines.find(l => /^Play By Play\b/i.test(l));
      if (!head && !(period && / vs .+ at /.test(lines[0] || ''))) { period = null; continue; }
      for (const line of lines) {
        const q = /^Play By Play (First|Second|Third|Fourth) Quarter|^Play By Play (Overtime)/i.exec(line);
        if (q) { period = QUARTERS[(q[1] || q[2]).toLowerCase()]; clock = '15:00'; continue; }
        if (!period) continue;
        const c = /\((\d{0,2}:\d{2})\)/.exec(line);
        if (c) clock = c[1].replace(/^:/, '0:');
        if (/injur|Out of the game|ruled out/i.test(line)) out.push({ period, clock, text: line, source: 'game book' });
      }
    }
    return out;
  }

  const api = { build, fromGameBook };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Injuries = api;
})(typeof window !== 'undefined' ? window : globalThis);
