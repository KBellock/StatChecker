// Collects NHL.com game numbers (e.g. 2026020476) from NHL.com's daily schedule and saves them to data/nhl-games.json
// as { "<YYYY-MM-DD>|<AWAY>|<HOME>": 2026020476 } (NHL team codes). The NHL page builds links to the official game
// reports from these numbers, e.g. https://www.nhl.com/scores/htmlreports/20262027/GS020476.HTM.
// NHL.com's data can't be read from the browser, so this runs ahead of time (.github/workflows/nfl-gamebooks.yml).
import { readFile, writeFile } from 'node:fs/promises';

const OUT = new URL('../data/nhl-games.json', import.meta.url);
const UA = 'StatChecker game report links (GitHub Actions)';
const day = d => d.toISOString().slice(0, 10);

async function scores(date) {
  const res = await fetch(`https://api-web.nhle.com/v1/score/${date}`, { headers: { 'user-agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).games || [];
}

let games = {};
try { games = JSON.parse(await readFile(OUT, 'utf8')); } catch { /* first run */ }
const before = Object.keys(games).length;

// First run: back to the start of the season (October 1); afterwards: the last few days and the next two.
const now = new Date();
const seasonYear = now.getUTCMonth() < 7 ? now.getUTCFullYear() - 1 : now.getUTCFullYear();
const start = before ? new Date(now.getTime() - 4 * 864e5) : new Date(Date.UTC(seasonYear, 9, 1));
const end = new Date(now.getTime() + 2 * 864e5);
for (let d = start; d <= end; d = new Date(d.getTime() + 864e5)) {
  try {
    for (const g of await scores(day(d))) {
      games[`${g.gameDate}|${g.awayTeam.abbrev}|${g.homeTeam.abbrev}`] = g.id;
    }
  } catch (e) {
    console.log(`${day(d)}: ${e.message}`);
  }
}

const sorted = Object.fromEntries(Object.entries(games).sort(([a], [b]) => a.localeCompare(b)));
await writeFile(OUT, JSON.stringify(sorted, null, 1) + '\n');
console.log(`NHL games: ${before} -> ${Object.keys(sorted).length}`);
