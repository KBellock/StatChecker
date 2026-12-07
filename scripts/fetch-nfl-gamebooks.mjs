// Collects links to the NFL's official game books (PDFs) from nfl.com's weekly schedule pages and saves them to
// data/nfl-gamebooks.json as { "<nfl.com game slug>": "<PDF URL>" }. Run by .github/workflows/nfl-gamebooks.yml.
// The site can't read nfl.com from the browser (nfl.com doesn't allow other websites to), so links are collected here.
import { readFile, writeFile } from 'node:fs/promises';

const OUT = new URL('../data/nfl-gamebooks.json', import.meta.url);
const UA = 'StatChecker game book links (GitHub Actions)';

async function page(path) {
  const url = `https://www.nfl.com${path}`;
  const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html' }, redirect: 'follow' });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return (await res.text()).replace(/\\"/g, '"');
}

// Each game on the page lists its slug in externalIds, followed by a summary with gameBookUrl once it's posted.
function parse(html) {
  const out = {};
  const re = /\{"source":"slug","id":"([a-z0-9-]+)"\}[\s\S]{0,6000}?"summary":\{"gameId":"[0-9a-f-]{36}"[^{}]*?"gameBookUrl":(null|"[^"]+")/g;
  let m;
  while ((m = re.exec(html))) if (m[2] !== 'null') out[m[1]] = JSON.parse(m[2]);
  return out;
}

const now = new Date();
// NFL seasons start in September; January-July games belong to the previous year's season.
const season = Number(process.env.SEASON) || (now.getUTCMonth() < 7 ? now.getUTCFullYear() - 1 : now.getUTCFullYear());
let books = {};
try { books = JSON.parse(await readFile(OUT, 'utf8')); } catch { /* first run */ }
const before = Object.keys(books).length;

// Week pages (regular season and, once scheduled, postseason) are linked from the season's first week page.
const first = await page(`/schedules/${season}/by-week/week-1`);
const weekPaths = [...new Set(first.match(new RegExp(`/schedules/${season}/by-week/[a-z0-9-]+`, 'g')) || [])]
  .filter(p => !/hall-of-fame|preseason/.test(p));
for (const path of weekPaths) {
  const kind = /\/week-\d+$/.test(path) ? 'reg' : 'post';
  const week = kind === 'reg' ? Number(path.split('-').pop()) : null;
  // Skip regular-season weeks whose games all have a book already (at most 16 games a week).
  if (week && Object.keys(books).filter(s => s.endsWith(`-${season}-reg-${week}`)).length >= 16) continue;
  try {
    const found = parse(path.endsWith('week-1') ? first : await page(path));
    Object.assign(books, found);
    console.log(`${path}: ${Object.keys(found).length} game books`);
  } catch (e) {
    console.log(`${path}: ${e.message}`);
  }
}

const sorted = Object.fromEntries(Object.entries(books).sort(([a], [b]) => a.localeCompare(b)));
await writeFile(OUT, JSON.stringify(sorted, null, 1) + '\n');
console.log(`game books: ${before} -> ${Object.keys(sorted).length}`);
