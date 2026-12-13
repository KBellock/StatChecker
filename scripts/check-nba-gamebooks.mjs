// Nightly check of the NBA page's numbers against the NBA's official game books.
// For each finished NBA game of the last few days, downloads the official game book (PDF) from statsdmz.nba.com, reads
// its box scores (full game, each quarter, each half) and its play-by-play, and compares them with what the NBA page
// shows from ESPN (the same nba-markets.js code the page runs). Results go to data/nba-checks.json, keyed by ESPN game
// id; the NBA page shows "matches the official game book" or the differences, and squad bets flag affected players.
// The game book can't be read from the browser (no cross-site access), so this runs ahead of time
// (.github/workflows/nfl-gamebooks.yml). Needs pdfjs-dist (installed by the workflow).
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

const require = createRequire(import.meta.url);
const NBA = require('../nba-markets.js');
const { toLines } = require('../gamebook-check.js');

const OUT = new URL('../data/nba-checks.json', import.meta.url);
const UA = 'StatChecker game book check (GitHub Actions)';
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';
const NBA_TO_ESPN = { WAS: 'WSH', NYK: 'NY', GSW: 'GS', NOP: 'NO', SAS: 'SA', UTA: 'UTAH' };
const ESPN_TO_NBA = Object.fromEntries(Object.entries(NBA_TO_ESPN).map(([n, e]) => [e, n]));
const RECHECK_DAYS = 3;    // keep re-checking a game this long (the NBA and ESPN both correct stats after games)
const RECHECK_HOUR = 12;   // ...once a day, on the run in this UTC hour; other runs only fetch game books not read yet
const PAUSE_MS = 3000;     // between game book downloads, to go easy on the NBA's site
const MAX_FAILS = 3;       // stop downloading for this run after this many failures in a row (site not answering)
const KEEP_DAYS = 60;      // drop results older than this

// ---------- helpers ----------
const etDate = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+(Jr|Sr|II|III|IV|V)\.?$/i, '').toLowerCase().replace(/[^a-z]/g, '');
const secs = t => { const m = /^(\d*):(\d+(?:\.\d+)?)$/.exec(String(t)); return m ? Number(m[1] || 0) * 60 + Number(m[2]) : Number(t); };
const clockText = s => (s >= 60 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : `${s.toFixed(1)}`);
async function get(url, as = 'json') {
  const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.status = res.status; throw e; }
  return as === 'json' ? res.json() : new Uint8Array(await res.arrayBuffer());
}

// ---------- reading the game book ----------
export async function bookLines(bytes) {
  const doc = await pdfjs.getDocument({ data: bytes, verbosity: 0 }).promise;
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const c = await (await doc.getPage(i)).getTextContent();
    out.push('=== page ' + i, ...toLines(c.items.map(it => ({ str: it.str, x: it.transform[4], y: it.transform[5] }))));
  }
  return out;
}

// Player row: jersey, name, (position), minutes, then 16 numbers.
const ROW = /^(\d+)\s+(.+?)\s+(?:[FCG]\s+)?(\d{1,2}:\d{2})\s+((?:-?\d+\s+){15}-?\d+)$/;
const COLS = ['fgm', 'fga', 'fg3', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'reb', 'ast', 'pf', 'stl', 'to', 'blk', 'pm', 'pts'];
export function parseBook(lines) {
  const boxes = {}, plays = [];
  let sec = null, per = null, pbp = false;
  for (const l of lines) {
    if (/^=== page/.test(l)) sec = null;                  // each page names its own section
    if (/^FINAL BOX/.test(l)) sec = 'GAME';
    const q = /^(\d)(?:st|nd|rd|th) QUARTER ONLY/.exec(l); if (q) sec = 'Q' + q[1];
    if (/^FIRST HALF$/.test(l)) sec = 'H1';
    if (/^SECOND HALF$/.test(l)) sec = 'H2';
    if (/OVERTIME ONLY|^OVERTIME$/.test(l) && !pbp) sec = 'OT';
    const m = ROW.exec(l);
    if (m && sec) {
      const v = m[4].trim().split(/\s+/).map(Number);
      (boxes[sec] ??= {})[norm(m[2])] = { name: m[2], min: m[3], ...Object.fromEntries(COLS.map((c, i) => [c, v[i]])) };
    }
    // Official play-by-play: every line with a score ("102-98 +4") is a scoring play.
    if (/OFFICIAL PLAY-BY-PLAY/.test(l)) { pbp = true; sec = null; }
    if (!pbp) continue;
    const pq = /^(\d)(?:st|nd|rd|th) QUARTER$/.exec(l), ot = /^(\d)?(?:st|nd|rd|th)? ?OVERTIME/.exec(l);
    if (pq) per = Number(pq[1]); else if (ot) per = 4 + Number(ot[1] || 1);
    const pm = /^(\d*:\d+(?:\.\d)?)\s+(.*?)\b(\d{1,3})-(\d{1,3})\s+(?:\+\d+|-\d+|TIE)\b/.exec(l);
    if (per && pm && !/Possession:|Start of Period/.test(l)) plays.push({ period: per, sec: secs(pm[1]), clock: pm[1], home: Number(pm[3]), away: Number(pm[4]), text: l });
  }
  const i = lines.findIndex(l => /^SCORE BY PERIOD/.test(l));
  const row = k => (i < 0 ? null : lines[i + k].trim().split(/\s+/).map(Number).filter(n => !isNaN(n)).slice(0, -1));
  return { boxes, plays, ls: { away: row(1), home: row(2) } };
}

// ---------- comparing ----------
const PERIODS = ['GAME', 'H1', 'H2', 'Q1', 'Q2', 'Q3', 'Q4'];
const FIELDS = ['pts', 'reb', 'ast', 'fg3', 'stl', 'blk', 'to', 'fgm', 'fga', 'tpa', 'ftm', 'fta'];
const GAME_ONLY = ['pf', 'oreb', 'dreb'];
export function compare(book, data) {
  const mk = NBA.compute(data, { regPeriods: 4, periodMinutes: 12 });
  const comp = data.header.competitions[0];
  const ot = Math.max(...comp.competitors.map(c => (c.linescores || []).length)) > 4;
  const out = { periods: [], players: [], plays: [], counts: { lines: 0, plays: book.plays.length } };

  for (const ha of ['away', 'home']) {
    const espn = (comp.competitors.find(c => c.homeAway === ha).linescores || []).map(l => Number(l.displayValue));
    if (book.ls[ha] && JSON.stringify(espn) !== JSON.stringify(book.ls[ha]))
      out.periods.push({ team: comp.competitors.find(c => c.homeAway === ha).team.abbreviation, espn: espn.join(' '), book: book.ls[ha].join(' ') });
  }

  // The NBA page's 2nd half excludes overtime; skip the game book's 2nd half when it might include it.
  const periods = PERIODS.filter(p => !(p === 'H2' && ot));
  const teamOf = {};
  for (const per of periods) {
    const bk = book.boxes[per] || {};
    const espn = mk.players(per);
    for (const p of espn) teamOf[norm(p.name)] = p.team;
    const used = new Set();
    for (const [k, b] of Object.entries(bk)) {
      const e = espn.find(p => norm(p.name) === k)
        || espn.find(p => norm(p.name).slice(-6) === k.slice(-6) && norm(p.name)[0] === k[0])   // "Nicolas"/"Nic" Claxton
        || null;
      if (e) used.add(e);
      const ev = e || {};
      const fields = [...FIELDS, ...(per === 'GAME' ? GAME_ONLY : [])];
      out.counts.lines++;
      for (const f of fields) {
        if ((ev[f] ?? 0) !== b[f]) out.players.push({ period: per, player: e?.name || b.name, team: e?.team || '', stat: f, espn: ev[f] ?? 0, book: b[f], missing: !e || undefined });
      }
    }
    // Played according to ESPN but not in the game book's full-game box.
    if (per === 'GAME') for (const p of espn.filter(p => p.played && !used.has(p) && (p.pts || p.reb || p.ast || p.fga || p.min !== '0')))
      if (Object.keys(bk).length) out.players.push({ period: per, player: p.name, team: p.team, stat: 'played', espn: 'played', book: 'not listed' });
  }

  // Scoring timeline: every score in the official play-by-play should be in ESPN's, at the same time.
  const espnPlays = (data.plays || []).filter(p => p.scoringPlay).map(p => ({ period: p.period.number, sec: secs(p.clock.displayValue), home: p.homeScore, away: p.awayScore, text: p.text }));
  for (const b of book.plays) {
    const e = espnPlays.find(x => x.period === b.period && x.home === b.home && x.away === b.away);
    const per = b.period <= 4 ? `Q${b.period}` : b.period === 5 ? 'OT' : `${b.period - 4}OT`;
    if (!e) out.plays.push({ period: per, score: `${b.away}-${b.home}`, book: b.clock, espn: null, text: b.text.replace(/\s+\d{1,3}-\d{1,3}\s+(?:\+\d+|-\d+|TIE).*$/, '') });
    else if (Math.abs(e.sec - b.sec) >= 1) out.plays.push({ period: per, score: `${b.away}-${b.home}`, book: b.clock, espn: clockText(e.sec), text: e.text });
  }
  out.ok = !out.periods.length && !out.players.length && !out.plays.length;
  return out;
}

// ---------- main ----------
async function main() {
  let checks = null;
  try { checks = JSON.parse(await readFile(OUT, 'utf8')); } catch { /* first run */ }
  // First run: the last week; afterwards the last few days. NBA_CHECK_DAYS overrides (for a manual backfill).
  const back = Number(process.env.NBA_CHECK_DAYS) || (checks ? RECHECK_DAYS : 7);
  checks ??= {};
  const now = new Date();
  const days = [];
  for (let i = 0; i <= back; i++) days.push(etDate(new Date(now.getTime() - i * 864e5)));
  const cutoff = etDate(new Date(now.getTime() - KEEP_DAYS * 864e5));
  for (const k of Object.keys(checks)) if (checks[k].date < cutoff) delete checks[k];

  const daily = now.getUTCHours() === RECHECK_HOUR || !!process.env.NBA_CHECK_DAYS;
  let fails = 0;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  for (const date of days) {
    if (fails >= MAX_FAILS) break;
    let events = [];
    try { events = (await get(`${ESPN}/scoreboard?dates=${date.replaceAll('-', '')}`)).events || []; }
    catch (e) { console.log(`${date}: scoreboard ${e.message}`); continue; }
    for (const ev of events.filter(e => e.status?.type?.completed)) {
      const prev = checks[ev.id];
      if (prev && (prev.status === 'match' || prev.status === 'diff') && !daily) continue;   // already read
      if (fails >= MAX_FAILS) break;
      const comp = ev.competitions[0];
      const t = ha => comp.competitors.find(c => c.homeAway === ha).team.abbreviation;
      const code = ha => ESPN_TO_NBA[t(ha)] || t(ha);
      const d = date.replaceAll('-', '');
      const url = `https://statsdmz.nba.com/pdfs/${d}/${d}_${code('away')}${code('home')}_book.pdf`;
      const base = { date, game: `${t('away')} @ ${t('home')}`, book: url };
      try {
        await sleep(PAUSE_MS);
        const bytes = await get(url, 'bytes');
        fails = 0;
        const data = await get(`${ESPN}/summary?event=${ev.id}`);
        const book = parseBook(await bookLines(bytes));
        if (!book.boxes.GAME) throw new Error("couldn't read the game book's box score");
        const r = compare(book, data);
        checks[ev.id] = { ...base, status: r.ok ? 'match' : 'diff', counts: r.counts, periods: r.periods, players: r.players, plays: r.plays };
        console.log(`${date} ${base.game}: ${r.ok ? 'matches' : `${r.periods.length + r.players.length + r.plays.length} differences`} (${r.counts.lines} player lines, ${r.counts.plays} scores)`);
      } catch (e) {
        if (!e.status) fails++; else fails = 0;
        // Not posted yet (game books appear a while after the game): keep any earlier result.
        if (!checks[ev.id] || checks[ev.id].status === 'waiting' || checks[ev.id].status === 'error')
          checks[ev.id] = { ...base, status: e.status === 404 || e.status === 403 ? 'waiting' : 'error', note: e.status ? undefined : e.message };
        console.log(`${date} ${base.game}: ${e.message}`);
      }
    }
  }
  if (fails >= MAX_FAILS) console.log(`Stopped after ${MAX_FAILS} failed downloads in a row; the rest are tried on the next run.`);
  const sorted = Object.fromEntries(Object.entries(checks).sort(([, a], [, b]) => b.date.localeCompare(a.date) || a.game.localeCompare(b.game)));
  await writeFile(OUT, JSON.stringify(sorted, null, 1) + '\n');
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
