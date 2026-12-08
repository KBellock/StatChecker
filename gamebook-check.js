// Reads the "Final Defensive Statistics" page of an NFL official game book (PDF) and compares it with ESPN's box score.
// In the browser, PDF.js is loaded on demand from a CDN when the check runs. Works in Node for testing (module.exports).
(function (root) {
  const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
  const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';

  // Text items ({str, x, y}) -> lines of text, top to bottom, left to right.
  function toLines(items) {
    const rows = [];
    for (const it of items) {
      if (!it.str.trim()) continue;
      let row = rows.find(r => Math.abs(r.y - it.y) <= 2.5);
      if (!row) rows.push(row = { y: it.y, items: [] });
      row.items.push(it);
    }
    return rows.sort((a, b) => b.y - a.y).map(r => r.items.sort((a, b) => a.x - b.x).map(i => i.str.trim()).join(' ').replace(/\s+/g, ' '));
  }

  // Columns of the table: regular defensive plays, then special teams, then misc.
  const COLS = ['tkl', 'ast', 'comb', 'sk', 'skYds', 'tfl', 'qh', 'int', 'pd', 'ff', 'fr',
    'stTkl', 'stAst', 'stFf', 'stFr', 'bl', 'miscTkl', 'miscAst', 'miscFf', 'miscFr'];

  // pages: array of arrays of text lines. teamNames: the two teams' full names ("Kansas City Chiefs").
  function parseDefense(pages, teamNames) {
    // Usually one page for both teams, sometimes one page per team.
    const page = pages.filter(lines => lines.some(l => /Final Defensive Statistics/i.test(l))).flat();
    if (!page.length) return null;
    const out = {};
    let team = null;
    for (const line of page) {
      const t = teamNames.find(n => line.startsWith(n));
      if (t) { team = t; continue; }
      const m = /^([A-Z][A-Za-z.'’\- ]*?[A-Za-z.])\s+((?:-?\d+(?:\.\d+)?\s+){19}-?\d+(?:\.\d+)?)$/.exec(line);
      if (!m || !team || /^Total$/i.test(m[1])) continue;
      const nums = m[2].trim().split(/\s+/).map(Number);
      (out[team] ??= []).push({ name: m[1].trim(), ...Object.fromEntries(COLS.map((c, i) => [c, nums[i]])) });
    }
    return out;
  }

  async function loadPdfLines(url) {
    const pdfjs = await import(PDFJS);
    pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
    const doc = await pdfjs.getDocument({ url }).promise;
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const content = await (await doc.getPage(i)).getTextContent();
      const items = content.items.map(it => ({ str: it.str, x: it.transform[4], y: it.transform[5] }));
      const lines = toLines(items);
      lines.items = items;   // raw positions, for two-column pages
      pages.push(lines);
    }
    return pages;
  }

  // ESPN box score defensive rows: [{ name, team, tot, solo, sacks, int, pd }] (team = full name).
  // nameKey: abbreviated "D.Tranquill" -> key; athleteKey: ESPN athlete -> key (same key for the same player).
  // Match game book players ("D.Tranquill") with ESPN rows by first initial + last name; the game book uses legal first
  // names ("A.Phillips" for ESPN's "Dru Phillips"), so fall back to the last name when it's unique on the team.
  function matchPlayers(players, espnTeam, nameKey, athleteKey) {
    const used = new Set();
    const last = k => k.split('|')[1];
    const matchOf = new Map();
    for (const p of players) {
      const e = espnTeam.find(r => !used.has(r) && athleteKey(r.athlete) === nameKey(p.name));
      if (e) { used.add(e); matchOf.set(p, e); }
    }
    for (const p of players) {
      if (matchOf.has(p)) continue;
      const cands = espnTeam.filter(r => !used.has(r) && last(athleteKey(r.athlete)) === last(nameKey(p.name)));
      if (cands.length === 1) { used.add(cands[0]); matchOf.set(p, cands[0]); }
    }
    return { matchOf, used };
  }

  function compare(book, espnRows, nameKey, athleteKey) {
    const rows = [];
    for (const [team, players] of Object.entries(book)) {
      const espnTeam = espnRows.filter(r => r.team === team);
      const { matchOf, used } = matchPlayers(players, espnTeam, nameKey, athleteKey);
      for (const p of players) {
        const e = matchOf.get(p);
        const espnTot = e ? e.tot : 0, espnSolo = e ? e.solo : 0;
        const diffs = [];
        if (espnTot !== p.comb) diffs.push(`tackles + assists: ESPN ${espnTot}, game book ${p.comb}`);
        if (espnSolo !== p.tkl) diffs.push(`solo tackles: ESPN ${espnSolo}, game book ${p.tkl}`);
        if (e && Number(e.sacks) !== p.sk) diffs.push(`sacks: ESPN ${e.sacks}, game book ${p.sk}`);
        if (e && e.int !== p.int) diffs.push(`interceptions: ESPN ${e.int}, game book ${p.int}`);
        // Explain the usual difference: ESPN adds special-teams and "misc" (after a turnover) tackles to defensive ones.
        const st = p.stTkl + p.stAst, misc = p.miscTkl + p.miscAst;
        let why = '';
        if (diffs.length && espnTot === p.comb + st + misc && st + misc > 0) {
          const n = (k, w) => `${k} ${w}${k > 1 ? 's' : ''}`;
          why = 'ESPN also counts ' + [st && n(st, 'special-teams tackle'), misc && `${n(misc, 'tackle')} after a turnover (game book "misc")`]
            .filter(Boolean).join(' and ');
        }
        rows.push({ team, name: e?.name || p.name, book: p, espn: e || null, diffs, why });
      }
      for (const e of espnTeam) {
        if (!used.has(e) && (e.tot || e.solo)) {
          rows.push({ team, name: e.name, book: null, espn: e, diffs: [`not in the game book's defensive table (ESPN: ${e.tot} tackles + assists)`] });
        }
      }
    }
    return rows;
  }

  // ---------- passing, rushing, receiving ----------
  // "Final Individual Statistics": the visiting team on the left half of the page, the home team on the right.
  // Returns { 'Denver Broncos': [{ name, rush: {att, yds}, pass: {att, cmp, yds}, rec: {tgt, rec, yds} }], … }.
  function parseOffense(pages, teamNames) {
    const page = pages.find(lines => lines.some(l => /Final Individual Statistics/i.test(l)));
    if (!page?.items) return null;
    const heads = page.items.filter(it => it.str.trim() === 'RUSHING').map(it => it.x).sort((a, b) => a - b);
    if (heads.length < 2) return null;
    const split = heads[heads.length - 1] - 5;
    const out = {};
    for (const side of [page.items.filter(it => it.x < split), page.items.filter(it => it.x >= split)]) {
      const lines = toLines(side);
      const team = lines.map(l => teamNames.find(n => l === n)).find(Boolean);
      if (!team) continue;
      const players = out[team] = [];
      const get = name => players.find(p => p.name === name) || (players.push({ name, rush: null, pass: null, rec: null }), players[players.length - 1]);
      const N = String.raw`(-?\d+(?:\.\d+)?)`, LG = String.raw`(-?\d+)t?`, NAME = String.raw`^(.+?)`;
      let sec = null;
      for (const line of lines) {
        if (/^RUSHING\b/.test(line)) { sec = 'rush'; continue; }
        if (/^PASSING\b/.test(line)) { sec = 'pass'; continue; }
        if (/^PASS RECEIVING\b/.test(line)) { sec = 'rec'; continue; }
        if (/^(INTERCEPTIONS|PUNTING|PUNT RETURNS|KICKOFF RETURNS|FUMBLES|KICKING|FIELD GOALS|SACKS|TACKLES)\b/.test(line)) { sec = null; continue; }
        if (!sec || /^Total\b/.test(line) || /^\[/.test(line)) continue;
        let m;
        if (sec === 'rush' && (m = new RegExp(`${NAME} ${N} ${N} ${N} ${LG} ${N}$`).exec(line))) {
          get(m[1]).rush = { att: +m[2], yds: +m[3] };
        } else if (sec === 'pass' && (m = new RegExp(`${NAME} ${N} ${N} ${N} (\\d+)/(-?\\d+) ${N} ${LG} ${N} ${N}$`).exec(line))) {
          get(m[1]).pass = { att: +m[2], cmp: +m[3], yds: +m[4] };
        } else if (sec === 'rec' && (m = new RegExp(`${NAME} ${N} ${N} ${N} ${N} ${LG} ${N}$`).exec(line))) {
          get(m[1]).rec = { tgt: +m[2], rec: +m[3], yds: +m[4] };
        } else if (sec === 'rec' && (m = new RegExp(`${NAME} ${N} ${N} ${N} ${LG} ${N}$`).exec(line))) {
          get(m[1]).rec = { tgt: null, rec: +m[2], yds: +m[3] };   // older layout without targets
        }
      }
    }
    return Object.keys(out).length ? out : null;
  }

  // ESPN rows: [{ name, athlete, team (full name), rush: {att, yds} | null, pass: {att, cmp, yds} | null, rec: {rec, yds, tgt} | null }].
  function compareOffense(book, espnRows, nameKey, athleteKey) {
    const rows = [];
    const FIELDS = [['pass', 'cmp', 'completions'], ['pass', 'att', 'pass attempts'], ['pass', 'yds', 'passing yards'],
      ['rush', 'att', 'rushing attempts'], ['rush', 'yds', 'rushing yards'], ['rec', 'rec', 'receptions'], ['rec', 'yds', 'receiving yards']];
    for (const [team, players] of Object.entries(book)) {
      const espnTeam = espnRows.filter(r => r.team === team);
      const { matchOf, used } = matchPlayers(players, espnTeam, nameKey, athleteKey);
      const add = (p, e) => {
        const diffs = [];
        for (const [cat, f, label] of FIELDS) {
          if (!p?.[cat] && !e?.[cat]) continue;
          const b = p?.[cat]?.[f] ?? 0, x = e?.[cat]?.[f] ?? 0;
          if (b !== x) diffs.push({ label, espn: x, book: b });
        }
        rows.push({ team, name: e?.name || p.name, bookName: p?.name || null, book: p || null, espn: e || null, diffs });
      };
      for (const p of players) add(p, matchOf.get(p));
      for (const e of espnTeam) if (!used.has(e) && (e.rush || e.pass || e.rec)) add(null, e);
    }
    return rows;
  }

  // Game book play-by-play: [{ period, clock, text }]. Quarters come from the "Play By Play Second Quarter" headings;
  // continuation pages start with "Team vs Team at Stadium". Later pages ("Ten Longest Plays", …) repeat plays, so stop there.
  const QUARTERS = { first: 1, second: 2, third: 3, fourth: 4, overtime: 5 };
  function parsePlays(pages) {
    const plays = [];
    let period = null;
    for (const lines of pages) {
      const head = lines.find(l => /^Play By Play\b/i.test(l));
      if (!head && !(period && / vs .+ at /.test(lines[0] || ''))) { period = null; continue; }
      let cur = null;
      for (const raw of lines) {
        const line = raw.replace(/\s+[A-Z]{1,2}\d+$/, '');   // drive markers at the right edge ("R11", "P1")
        const q = /^Play By Play (First|Second|Third|Fourth) Quarter|^Play By Play (Overtime)/i.exec(line);
        if (q) { period = QUARTERS[(q[1] || q[2]).toLowerCase()]; cur = null; continue; }
        if (!period || / vs .+ at /.test(line) || /^(END OF|.* at \d{1,2}:\d{2}, \(1st play)/i.test(line)) { cur = null; continue; }
        const m = /\((\d{0,2}:\d{2})\)\s*(.*)$/.exec(line);
        if (m) { cur = { period, clock: m[1].replace(/^:/, '0:'), text: m[2] }; plays.push(cur); }
        else if (cur && !/\.\s*$/.test(cur.text) && !/^\d+-\d+-/.test(line)) cur.text += ' ' + line;   // a play wrapped onto the next line
        else cur = null;
      }
    }
    return plays;
  }

  // Game book plays where `bookName` ("J.Warren") gained or lost yards that have no ESPN play in the same quarter with
  // the same player and the same yardage. espnPlays: [{ period, clock, text }].
  function missingPlays(bookPlays, espnPlays, bookName) {
    const last = bookName.split('.').pop().trim().toLowerCase();
    const esc = bookName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Player, then (within the same sentence) the yardage: "J.Warren up the middle … for -1 yards, SAFETY".
    const re = new RegExp(`(?:^|[^A-Za-z])${esc}(?![A-Za-z])(?:(?!\\.\\s)[\\s\\S]){0,160}?\\b(for (-?\\d+) yards?|for no gain)`, 'i');
    const yardsOf = t => { const m = /\bfor (-?\d+) yards?|\bfor (no gain)/i.exec(t); return m ? (m[2] ? 0 : Number(m[1])) : null; };
    const secs = c => { const [m, x] = String(c || '').split(':').map(Number); return (m || 0) * 60 + (x || 0); };
    const out = [];
    for (const b of bookPlays) {
      if (/No Play|TWO-POINT CONVERSION ATTEMPT|REVERSED|\bsacked\b/i.test(b.text)) continue;
      const m = re.exec(b.text);
      if (!m) continue;
      const yds = m[2] != null ? Number(m[2]) : 0;
      const mine = espnPlays.filter(e => e.period === b.period && new RegExp(`\\b${last}\\b`, 'i').test(e.text));
      const espnYds = e => yardsOf(e.text.slice(e.text.toLowerCase().indexOf(last)));
      if (mine.some(e => espnYds(e) === yds)) continue;
      // Same player, same quarter, within 20 seconds: ESPN has the play but with different yards.
      const near = mine.filter(e => Math.abs(secs(e.clock) - secs(b.clock)) <= 20)
        .sort((x, y) => Math.abs(secs(x.clock) - secs(b.clock)) - Math.abs(secs(y.clock) - secs(b.clock)))[0];
      out.push({ ...b, yards: yds, espnText: near?.text || null, espnYards: near ? espnYds(near) : null });
    }
    return out;
  }

  const api = { toLines, parseDefense, loadPdfLines, compare, parseOffense, compareOffense, parsePlays, missingPlays, COLS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GameBookCheck = api;
})(typeof window !== 'undefined' ? window : globalThis);
