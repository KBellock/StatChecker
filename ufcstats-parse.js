// Reads a ufcstats.com fight page that the user copied from their browser (select all, copy, paste) and returns the official
// result and stats. ufcstats.com can't be read by other websites, so the text is pasted in. Works with plain-text copies and
// copies that keep links as [Name](url). Works in the browser (window.UFCStatsParse) and in Node (module.exports).
(function (root) {
  const ofPair = v => { const m = /^(\d+)\s+of\s+(\d+)$/.exec(v || ''); return m ? { landed: Number(m[1]), attempted: Number(m[2]) } : null; };
  const num = v => (/^\d+$/.test(v || '') ? Number(v) : null);
  const secs = v => { const m = /^(\d+):(\d{2})$/.exec(v || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

  // Method codes on ufcstats.com -> settlement method.
  function methodOf(raw) {
    const m = String(raw || '').trim();
    // Long form: "Decision - Unanimous", "Decision - Split", "Decision - Majority", "Decision - Technical"
    const dm = /^decision\s*-\s*(unanimous|split|majority|technical)/i.exec(m);
    if (dm) { const k = dm[1][0].toUpperCase() + dm[1].slice(1).toLowerCase(); return { method: 'Decision', exact: `${k} Decision` }; }
    if (/^KO\/TKO/i.test(m)) return { method: 'KO/TKO', exact: 'KO/TKO' };
    if (/^SUB/i.test(m)) return { method: 'Submission', exact: 'Submission' };
    if (/^U-DEC/i.test(m)) return { method: 'Decision', exact: 'Unanimous Decision' };
    if (/^S-DEC/i.test(m)) return { method: 'Decision', exact: 'Split Decision' };
    if (/^M-DEC/i.test(m)) return { method: 'Decision', exact: 'Majority Decision' };
    if (/^DEC/i.test(m)) return { method: 'Decision', exact: 'Decision' };
    if (/^DQ/i.test(m)) return { method: 'Disqualification', exact: 'Disqualification' };
    if (/overturn/i.test(m)) return { method: 'No Contest', exact: 'Overturned (No Contest)' };
    if (/^CNC|could not continue/i.test(m)) return { method: 'No Contest', exact: 'Could Not Continue (No Contest)' };
    if (/draw/i.test(m)) return { method: 'Draw', exact: m };
    return { method: m, exact: m };
  }

  function parse(text) {
    // Drop markdown links, keep their text; normalise whitespace.
    const clean = String(text || '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\r/g, '').replace(/[ \t]+$/gm, '');
    const lines = clean.split('\n').map(l => l.trim());
    const flat = lines.filter(Boolean).join(' ');
    const out = { fighters: [], errors: [] };

    // Fighters: a result marker line (W, L, D, NC) followed by the name.
    for (let i = 0; i < lines.length && out.fighters.length < 2; i++) {
      if (/^(W|L|D|NC)$/.test(lines[i])) {
        const name = lines.slice(i + 1).find(Boolean);
        if (name) out.fighters.push({ result: lines[i], name });
      }
    }
    if (out.fighters.length < 2) out.errors.push("Couldn't find the two fighters (the W/L lines).");

    const ev = lines.find(l => /^(UFC|Noche UFC|Dana White)/i.test(l) && !/^UFC Stats/i.test(l));
    if (ev) out.event = ev;
    const bout = lines.find(l => /\bBout$/i.test(l));
    if (bout) { out.bout = bout; out.titleFight = /title/i.test(bout); }

    const field = (label, next) => {
      const m = new RegExp(`${label}:\\s*(.+?)\\s*(?=${next.map(n => `${n}:`).join('|')}|$)`, 'i').exec(flat);
      return m ? m[1].trim() : '';
    };
    const methodRaw = field('Method', ['Round', 'Time', 'Time format', 'Referee', 'Details']);
    out.methodRaw = methodRaw;
    Object.assign(out, methodOf(methodRaw));
    out.round = Number(field('Round', ['Time', 'Time format', 'Referee', 'Details'])) || null;
    const time = field('Time', ['Time format', 'Referee', 'Details']);
    out.time = /^\d+:\d{2}/.exec(time)?.[0] || '';
    out.timeSec = secs(out.time);
    out.timeFormat = field('Time format', ['Referee', 'Details']);
    out.scheduled = Number(/^(\d+)\s*Rnd/i.exec(out.timeFormat)?.[1]) || null;
    out.referee = field('Referee', ['Details', 'Totals']);
    out.details = (/Details:\s*(.+?)\s*(?=Totals\b|$)/i.exec(flat)?.[1] || '').trim();
    // Decision details: "Sal D'Amato 29 - 28. Derek Cleary 28 - 29. …" (fighter order as on the page).
    const judges = [...out.details.matchAll(/([A-Z][^.\d]*?)\s+(\d{2})\s*-\s*(\d{2})\.?/g)].map(m => ({ judge: m[1].trim(), a: Number(m[2]), b: Number(m[3]) }));
    if (judges.length) out.judges = judges;
    if (!methodRaw) out.errors.push("Couldn't find the Method / Round / Time line.");

    // Tables: the values after a header line, two per column (fighter 1, fighter 2), skipping the fighter-name lines.
    const names = new Set(out.fighters.map(f => f.name));
    const valuesAfter = (startIdx, count) => {
      const vals = [];
      for (let i = startIdx; i < lines.length && vals.length < count; i++) {
        const l = lines[i];
        if (!l || names.has(l)) continue;
        if (/^(Per round|Significant Strikes|Totals|Round \d+)$/i.test(l)) break;
        vals.push(l);
      }
      return vals;
    };
    const pairs = (vals, cols) => cols.map((c, i) => [c, [vals[i * 2], vals[i * 2 + 1]]]);
    const TOTAL_COLS = ['kd', 'sig', 'sigPct', 'total', 'td', 'tdPct', 'sub', 'rev', 'ctrl'];
    const SIG_COLS = ['sig', 'sigPct', 'head', 'body', 'leg', 'distance', 'clinch', 'ground'];
    const toStats = (vals, cols) => [0, 1].map(p => Object.fromEntries(pairs(vals, cols).map(([c, v]) => {
      const x = v[p];
      return [c, /Pct$/.test(c) ? x : c === 'ctrl' ? { text: x, sec: secs(x) } : (ofPair(x) || (num(x) ?? x))];
    })));

    // Totals header, then (if the "Per round" section was opened before copying) one block per round.
    const headers = lines.map((l, i) => [l, i]).filter(([l]) => /^Fighter\s+KD\s+Sig\. str\./.test(l));
    const sigHeaders = lines.map((l, i) => [l, i]).filter(([l]) => /^Fighter\s+Sig\. str\s+Sig\. str\. %\s+Head/.test(l));
    if (headers.length) {
      const v = valuesAfter(headers[0][1] + 1, 18);
      if (v.length === 18) out.totals = toStats(v, TOTAL_COLS);
      else out.errors.push(`The Totals table had ${v.length} values instead of 18.`);
    } else out.errors.push("Couldn't find the Totals table.");
    if (sigHeaders.length) {
      const v = valuesAfter(sigHeaders[0][1] + 1, 16);
      if (v.length === 16) out.sigTotals = toStats(v, SIG_COLS);
    }
    // Per-round tables (only in the copy if "Per round" was expanded): "Round 1" followed by the same columns.
    const roundBlocks = lines.map((l, i) => [l, i]).filter(([l]) => /^Round \d+$/i.test(l));
    if (roundBlocks.length) {
      out.rounds = [];
      for (const [l, i] of roundBlocks) {
        const v = valuesAfter(i + 1, 18);
        const n = Number(/\d+/.exec(l)[0]);
        if (v.length === 18 && /^\d+$/.test(v[0]) && !out.rounds[n - 1]) out.rounds[n - 1] = toStats(v, TOTAL_COLS);
      }
      out.rounds = out.rounds.filter(Boolean);
    }
    // The per-round significant strikes chart: "RD1" then "7 of 20 - 35%" for each fighter.
    const rd = [];
    lines.forEach((l, i) => {
      const m = /^RD(\d+)$/.exec(l);
      if (!m) return;
      const v = lines.slice(i + 1, i + 4).filter(Boolean).slice(0, 2).map(x => ofPair(x.replace(/\s*-\s*\d+%$/, '')));
      if (v.length === 2 && v[0] && v[1]) rd[Number(m[1]) - 1] = v;
    });
    if (rd.length) out.sigByRound = rd;
    // Cross-check: the round chart should add up to the totals.
    if (out.sigByRound && out.totals) {
      for (const p of [0, 1]) {
        const sum = out.sigByRound.reduce((n, r) => n + (r?.[p]?.landed || 0), 0);
        if (sum !== out.totals[p].sig?.landed) out.errors.push(`Per-round significant strikes for ${out.fighters[p]?.name} add up to ${sum}, but the total is ${out.totals[p].sig?.landed}.`);
      }
    }
    out.winner = out.fighters.findIndex(f => f.result === 'W');
    if (out.winner < 0) out.winner = null;
    // The W/L/D/NC markers decide the outcome. A fight is only a No Contest when both fighters are marked NC: a fighter who
    // "Could Not Continue" (e.g. an injury in the fight) with the other marked W is a TKO win, not a void. Any other method
    // wording with a winner, ended inside the distance, is settled as a TKO too.
    const nc = out.fighters.length === 2 && out.fighters.every(f => f.result === 'NC');
    const KNOWN = ['KO/TKO', 'Submission', 'Decision', 'Disqualification', 'Draw'];
    if (nc) { out.method = 'No Contest'; out.exact = out.exact && /no contest/i.test(out.exact) ? out.exact : `No Contest${methodRaw ? ` (${methodRaw})` : ''}`; }
    else if (out.winner != null && !KNOWN.includes(out.method)) {
      out.method = 'KO/TKO';
      out.exact = /^T?KO\b/i.test(methodRaw) ? methodRaw : `TKO (${methodRaw || 'stoppage'})`;
    }
    out.ok = !!(out.fighters.length === 2 && methodRaw && out.totals);
    return out;
  }

  const api = { parse, methodOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.UFCStatsParse = api;
})(typeof window !== 'undefined' ? window : globalThis);
