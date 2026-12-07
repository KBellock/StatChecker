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
      pages.push(toLines(content.items.map(it => ({ str: it.str, x: it.transform[4], y: it.transform[5] }))));
    }
    return pages;
  }

  // ESPN box score defensive rows: [{ name, team, tot, solo, sacks, int, pd }] (team = full name).
  // nameKey: abbreviated "D.Tranquill" -> key; athleteKey: ESPN athlete -> key (same key for the same player).
  function compare(book, espnRows, nameKey, athleteKey) {
    const rows = [];
    for (const [team, players] of Object.entries(book)) {
      const espnTeam = espnRows.filter(r => r.team === team);
      const used = new Set();
      // Match by first initial + last name; the game book uses legal first names ("A.Phillips" for ESPN's "Dru Phillips"),
      // so fall back to the last name when it's unique on the team.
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

  const api = { toLines, parseDefense, loadPdfLines, compare, COLS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GameBookCheck = api;
})(typeof window !== 'undefined' ? window : globalThis);
