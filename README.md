# StatChecker (NBA · NFL · MLB · NHL · Soccer · Tennis · UFC · NCAA Football · NCAA Basketball)

Nine pages, linked from the nav bar at the top:

- `index.html`: **NBA Field Goal Checker**
- `nfl.html`: **NFL Drive Results**
- `mlb.html`: **MLB** line score, market results and player props
- `nhl.html`: **NHL** market results and player props
- `soccer.html`: **Soccer** market results and player props (every league ESPN covers)
- `tennis.html`: **Tennis** (ATP and WTA) set, game, handicap and total market results
- `mma.html`: **UFC** fight results and market settlement
- `ncaaf.html`: **NCAA Football Drive Results**
- `ncaab.html`: **NCAA Basketball** (men's Division I)

## Help for colleagues

Every page starts with a **How to use this page** guide (`help.js`): numbered steps for that page, what each section is for and
where its data comes from. It's open on someone's first visit and then remembers whether they closed it. Every input on the
game pages has a short hint underneath saying what to type (with an example) and what the answer means.

## Squad bets (NBA, NFL, NHL, MLB)

On each of those tabs' game list, **Squad bets** (`squad.js`) checks a squad wager: a group of players from different games in
the same league whose combined stat has to reach a line. Pick the date, or a range of up to 7 days for squads spread over several nights (NFL: the week shown), paste the players (separated by commas, with or without a final "and", or one per line)
(add the team if two share a name, e.g. `Josh Allen BUF`) and press Check squad. It loads every game that day or week, finds each
player, shows their full-game box score line and the combined total, and with a stat and line gives Over/Under/Push. A player
who didn't play follows the house rule: if no other game of the squad had started before that player's game, the whole wager is
void; if another game had already started, the bet stays live and a win is paid as a win while a loss is void (game start times
decide which). A player who played more than one game in the range (back-to-backs, MLB doubleheaders) gets
a list to choose the game the bet was on. A player missing from the box scores but on ESPN's injury list is treated as very likely
not playing, under the same rule (ESPN's list is the current status, so confirm). NBA and MLB box scores list players who didn't play; NHL scratches and NFL players without
a stat aren't in the box score, so a player not found there may not have played (the page says so).

## Auto-refresh

`autorefresh.js` adds an **Auto-refresh** control to the header of every page (every 1, 2 or 5 minutes, or off; default 2,
remembered in the browser). While a game shown on the page is in progress (the open game, or any game in the list), the page
reloads its data on that schedule without a click. It waits while someone is typing or has a dropdown open, keeps typed values
and the scroll position, pauses while the browser tab is hidden, and does nothing when nothing is live.

## NBA Field Goal Checker

Answers "what was the Nth made field goal of this game, and was it a 2 or a 3?"

1. Pick a game from the last 14 days (or paste an nba.com game link).
2. Type the field goal number (e.g. `12` for the 12th basket).
3. Optionally count for one team only.

The answer shows 2-POINTER / 3-POINTER, the player, the quarter and clock, the play description and the score.
The table below lists every made field goal in order. Links can be shared: the URL keeps the game and the number,
e.g. `.../#game=401937096&fg=12`.

### Who was on the court (period props and Fair Play)

`nba-markets.js` rebuilds each team's five on the court from the starters and ESPN's substitutions (changes between periods
are logged as substitutions at the start of the period). Checked against the NBA game books for 4 games: every player's minutes
in every quarter matched to the second (338 lines); over two weeks (74 games, 1,913 player-games), total minutes match ESPN's box
score for 99.6% of players. Players whose minutes don't add up (an ESPN substitution missing) are marked "?".

- **Quarter and half props** show each player's minutes in the period. Players who didn't play in it are listed as void (house
  rule: at least 1 second on the court in the period); a player who played with no stats has action (a 0).
- **Fair Play: 1st half injury** lists players on the court in the 1st half who never came back, with when they last left and
  why: ESPN's injury list (updated after the game), the recap, or an ejection. Those with an injury reported come first;
  the rest (usually the coach's decision) are folded away. In 129 games checked it found the 1st half injury exits the recaps describe
  (e.g. Alex Caruso, Darryn Peterson, Jalen Johnson, Dylan Harper).

### Lightning markets

Under the field goal checker, type a lightning market as listed and get the result with the plays behind it:
`Q3 02:00-01:01 3 Point Fg Scored`, `Q3 02:00-01:01 both teams to score`, `Q3 08:00-04:01 result` (3-way, draw if level),
`Q3 08:00-04:01 total points o 9.5`, `Q4 5:00-4:01 MIA to score`, `team to score 50th point` (the game's Xth point; free
throws count point by point) and `Q3 5:00 type of next field goal` (4-way: home/away, 2 or 3 pointer; free throws skipped).
College halves work as `H2 2:00-1:01 …`. Or pick a period and 1- or 4-minute windows for a table with 3 point FG scored, both
teams to score, result, total and each team's points. A window runs from its first time down to the second before the next
window (02:00-01:01 includes 1:01; a play at 1:00 is in the next minute); the last window ends at 00:00. All points, free
throws included, count for both teams to score, result and totals.

### Market results and player props

Below the field goal table, `nba-markets.js` settles NBA markets using the sportsbook's basketball house rules:
score by period (quarters and 1st half exclude OT; 2nd half and full game include it), 2-way/3-way moneyline,
winning margin, correct score, double result, highest/lowest scoring half and quarter, quarter correct score,
4th quarter comeback, first/last team to score, largest scoring run, team threes, race to X (with time to reach),
team to score the Xth point, and first field goal/three/rebound/assist. Player props show points, rebounds, assists,
threes, steals, blocks, turnovers, fouls, combos (P+R, P+A, R+A, P+R+A, S+B), double/triple-doubles, "1+ in all six",
shooting percentages and leaders, for the full game (box score) or any quarter/half (play-by-play). Players who
didn't play are listed as void.

Finished games link the NBA's official game book (PDF) in the header and the player-props notes. Its address is built
from the game date and the NBA team codes: `https://statsdmz.nba.com/pdfs/YYYYMMDD/YYYYMMDD_AWAYHOME_book.pdf`.

**Automatic game book check.** Every two hours the GitHub Action runs `scripts/check-nba-gamebooks.mjs`: for each
finished game of the last few days it downloads the official game book, reads its box scores (full game, each quarter,
each half) and its play-by-play, and compares them with what this page shows from ESPN (the same `nba-markets.js`
code): every player's stats, the score by period, and every scoring play with its game clock. Results are saved in
`data/nba-checks.json`. A finished game's page then shows "✓ Matches the NBA's official game book" or lists each
difference (settle those on the official numbers), and squad bets mark each player ✓ or show the official numbers.
Scoring plays are lined up by team, points and
clock (not by score), so one play missing on either side is reported once, and a stretch where this page's running score
differs from the official one is reported as one line. Game books are posted a while after the game, so a late game's check appears by the next morning. Results are re-checked
for 3 days (both the NBA and ESPN correct stats after games). For overtime games the game book's 2nd half isn't compared
(this page's 2nd half excludes overtime). To run it yourself: `npm install --no-save pdfjs-dist@4.10.38`, then
`node scripts/check-nba-gamebooks.mjs` (`NBA_CHECK_DAYS=14` to go further back). It downloads one game book at a time with a pause between, re-reads finished checks once a day, and stops a run early if the NBA site stops answering.

Checked against the box scores of 33 games: per-quarter player points, made threes, field goals and free throws add
up exactly to the official totals; rebounds, assists, steals, blocks and turnovers match for 99% of players.

**Play order.** ESPN's play list is in game order; the page uses that order and adds up each play's points for the
running score. (Sorting by ESPN's sequence numbers put plays corrected after the game at the end: in 70 of 74 games
checked some plays went out of order, which changed field goal numbering in 3 games and race-to-X results in others.
ESPN's own running-score field can also leave out a corrected play.)

### How it works

It's a static page (no server). nba.com's data feed refuses requests from other websites, so the page uses ESPN's
public NBA feed, which allows them:

- Games: `site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=YYYYMMDD`
- Play-by-play: `site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=<id>`

A "made field goal" is any made shot that isn't a free throw; it's a 3-pointer when the shot was worth 3.
Checked against the official box scores for every game of Dec 1–6, 2026: made field goals and made 3-pointers
matched for all 66 team totals.

Pasting an nba.com link works too: nba.com game IDs don't include the date, so the page reads the two teams from the
link and opens their most recent game (searching back 45 days).

## NFL Drive Results

1. Pick a week (arrows or dropdown) and a game, or paste an nfl.com game link
   (e.g. `https://www.nfl.com/games/chiefs-at-rams-2026-reg-13?tab=recap`) or an ESPN game link.
2. Every drive is listed in order with its result (Offensive TD, Field Goal, Missed FG, Punt, Interception,
   Fumble, Turnover on Downs, Safety, End of Half…), start time and field position, plays/yards/time,
   and the score after the drive.
3. Under each drive: each player's passing (cmp/att, yards, TD, INT), rushing and receiving totals for that drive.
4. Filter by team or result; tick **Show plays** to see the play-by-play for each drive.

Links can be shared: `nfl.html#game=401873096`.

### How it works

nfl.com's own data API needs a login token, so this page uses ESPN's public NFL feed, which has the same drives and plays
(`site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=<id>`). ESPN doesn't tag players on each play, so
`nfl-parse.js` reads the standard play text ("P.Mahomes pass short left to K.Walker … for 18 yards").

Checked against ESPN's official box scores for every game of 2026 weeks 12 and 13: every completion, attempt, carry,
catch, touchdown and interception matches. Yardage matches for nearly all players; a few are off by 1–4 yards where the
official stats were corrected after the play text was written, or where a fumble was recovered behind the ball carrier.

## NCAA Football Drive Results

Works like the NFL page (week picker, team filter, drive results, per-player totals, Show plays), for all FBS games.
Paste an ESPN college football game link to open any game, including FCS.

College scoring differs from the NFL, and the totals follow the college box score:
- **Sacks count as rushing attempts with negative yards** for the quarterback (shown as e.g. "6 car, 12 yds (1 sack)").
  Intentional grounding is scored the same way.
- Kneel-downs are credited to "Team", not the quarterback.
- Spikes aren't counted as pass attempts.

`cfb-parse.js` reads ESPN's college play text ("#23 C.Bowers rush middle for 2 yards gain …"). Checked against the
official box scores for 50 games from 2026 weeks 13 and 14: 1,301 of 1,326 player lines match exactly; the rest are off
by a few yards on plays with fumbles or penalties.

`football.js` is shared by both football pages; each page sets `window.FOOTBALL` (data source, parser, link format).

## Market results (NFL and NCAA game pages)

**Two-point conversions and kickoffs.** Every two-point try is listed in order with the team and result, from the play-by-play
("TWO-POINT CONVERSION ATTEMPT … ATTEMPT SUCCEEDS/FAILS"); a try wiped out by a penalty is shown as "No play" and not counted, and a
defensive two-point return isn't a conversion. Every kickoff is listed in order (opening kickoff #1; after safeties and in OT too)
with Touchback Yes/No, void for an onside kick or any penalty on the kick (house rules). Checked on 29 NFL games (308 kickoffs, 51
touchbacks, 8 two-point tries): kicking team found for every kickoff (ESPN's start team on the kickoff).

At the bottom of each football game page, `markets.js` settles team-level betting markets from ESPN's game data,
following the sportsbook's football house rules:

- **Score by period** (Q1–Q4, OT, halves, regulation, full game) for moneyline, spread, total and team-total markets
  of any period. Quarter, 1st half and regulation exclude OT; 2nd half and full game include it.
- **Game result:** 2-way and 3-way moneyline (NFL regular season settles after OT; NFL postseason and all NCAA games at
  the end of regulation), overtime yes/no, winning margin, correct score, total points, double result (HT/FT),
  highest/lowest scoring half and quarter (dead heat on ties).
- **Scoring:** first/last team to score, first team to score wins, defensive/special teams TD, safety, extra point
  missed, 2-pt conversion attempted/successful, field goal missed, touchdowns; race to X points for the game,
  either half or any quarter.
- **Firsts:** first offensive play (a sack is a pass in the NFL and a rush in the NCAA), first punt, first field goal,
  first turnover (interceptions and fumbles lost), first accepted penalty, offensive score on the first drive.
- **Each quarter/half:** team to score in / win / lead after every quarter and both halves.
- **Team rushing/passing yards** by quarter and half (passing yards are completions; sack yards don't reduce them).
- **Each drive** shows its "Result of drive" category (Offensive TD / Field Goal Attempt / Punt / Other / Void),
  whether it made a new first down (TDs count, per the house rules), the furthest yard line reached, and team
  rushing/passing yards on the drive.

**Player props** (`props.js`), below the team markets, with a team and period picker:
- Passing, rushing and receiving: full-game totals from the box score (props settle on the box score), plus longest
  play and yards on the first completion/rush/reception. In the NFL, a **peak** column shows the highest running total
  when it was above the final number, since an Over reached at any point wins.
- Rushing + receiving (scrimmage) yards; most passing/rushing/receiving yards, receptions, attempts (dead heats on ties).
- Touchdown scorers in order, first and last scorer, anytime scorers (and per quarter/half).
- Kicking (FG, combined made-FG yardage, kicking points), punting, defense (tackles + assists, solo, sacks, INT).
- Quarter/half numbers are added up from the play-by-play. In college, sacks count toward rushing props.

Checked against ESPN's box scores for 30 NFL and 50 college games: scoring order, extra points and field goals match
every game; turnovers match 151 of 158 team totals; first downs are within one in nearly all games.

## NFL official game books

NFL game pages link each game's official game book (PDF), which has the official defensive stats for tackle props.
nfl.com can't be read from the browser, so the links are collected ahead of time into `data/nfl-gamebooks.json` by
`scripts/fetch-nfl-gamebooks.mjs` (reads nfl.com's weekly schedule pages). A GitHub Action (`.github/workflows/nfl-gamebooks.yml`, "Update official game links") runs it every two hours and commits new links; it can also be
started by hand from the Actions tab ("Update NFL game book links" → Run workflow). To run it yourself:

    node scripts/fetch-nfl-gamebooks.mjs

and commit `data/nfl-gamebooks.json`. Games not in the file link to their nfl.com game page instead, where the game
book is posted after the game.


**Check against the official game book** (button above the Defense props): loads the game book PDF in the browser
(PDF.js, loaded from cdn.jsdelivr.net only when clicked), reads its "Final Defensive Statistics" tables
(`gamebook-check.js`) and compares them with ESPN's numbers. It lists any differences with the reason (ESPN also
counts special-teams tackles and tackles after a turnover, which the game book lists separately) and shows the
official defensive table to settle tackle props on. Tested on all 13 week-13 game books: 535 players; every
difference (153 players) came from special-teams or after-turnover tackles.

## In-game injuries (NFL, NCAA Football)

For the sportsbook's Fair Play injury protection, football game pages list players hurt during the game (`injuries.js`):
when they were injured (quarter, clock, 1st or 2nd half), whether they returned, and when they were ruled out. ESPN's
play-by-play has "was injured during the play" and "has returned to the game"; the official NFL game book adds the
"return is Questionable" and "is Out of the game" updates ESPN leaves out, merged in after the game book check runs.

## Injury checks on the other tabs (Fair Play)

- **Soccer:** ESPN's commentary has "X replaces Y because of an injury" and "Delay in match because of an injury" with the
  minute; starters taken off injured in the 1st half are flagged.
- **MLB:** starting pitchers who threw a pitch and left before facing 9 batters, and starting batters replaced after 1 plate
  appearance, with the game feed's "Injury Delay" stoppages and "left the game due to…" announcements as evidence.
- **NHL (1st Period Injury):** `nhl-toi.js` reads the NHL's official Time On Ice reports (TH/TV, which nhl.com lets other
  websites read) and lists every player who was on the ice in the 1st period with no shift after it, with when his last
  shift ended. Why he left comes from ESPN's injury list (updated after the game), the recap, and ESPN's penalties
  (game misconduct / match penalty = ejected, not covered); a goalie is listed only if another goalie replaced him. During a
  game a player is listed once the report reaches the 3rd period. Players who left in the 2nd are shown as not covered.
  Checked on 82 games (Dec 2–12): every player listed was a real exit (injured skaters, goalies pulled), including
  Zadorov, Chychrun and Girgensons, whose recaps say they left in the 1st and didn't return.
- **All tabs:** injury sentences picked out of the game recap written after the game (`recap-injuries.js`): ESPN's AP recap
  for NFL, NBA, NHL, college and soccer, MLB.com's recap for MLB. NBA's play-by-play records no injuries, so for NBA the
  recap is the only in-game source.

## NCAA Basketball

The tab has a **Men's / Women's** switch under the title. ESPN keeps them apart (`mens-college-basketball` and
`womens-college-basketball`), and the formats differ: men play two 20-minute halves, women four 10-minute quarters, and the
periods, props and lightning windows follow the choice. The choice is kept in the address (`?g=w` / `?g=m`, so shared links
open the right one) and remembered in the browser; pasting a game link for the other one switches over automatically.

Works like the NBA page (field goal checker, market results, player props) for men's Division I games from the last
7 days. It shares `app.js` and `nba-markets.js` with the NBA page; `ncaab.html` sets `window.HOOPS` for college:
ESPN's men's college basketball feed, two 20-minute halves, all Division I games (`groups=50`). With halves instead of
quarters, quarter markets are replaced by their half equivalents (score at the end of each half, comeback after
trailing at half-time); the 2nd half includes OT for team markets and excludes it for player props.

Checked against the box scores of 29 games: per-half player points, rebounds, threes, steals, blocks, turnovers,
field goals and free throws add up exactly to the official totals; assists match for 96% of players (ESPN's
play-by-play occasionally misses an assist that the box score credits).

## MLB

Uses MLB's official game data (`statsapi.mlb.com`), which allows other websites to read it (`mlb.js`, `mlb-markets.js`).
Games are picked by date; the page opens on the most recent day with games (useful in the off-season) and accepts
mlb.com Gameday links. Market results follow the sportsbook's baseball house rules: extra innings count by default;
the 3-way moneyline settles after the scheduled innings; correct score excludes extras; inning groups (1st, first
3/5/7) for moneyline, run line and totals; highest scoring inning (void if an extra inning scored the most), team to
win the most innings (extras excluded), race to X runs/hits, team to score the Xth run, first team to get a
hit/HR/single/double/triple/error/stolen base, no-hitters. Player props from the official box score: batters (H, 1B,
2B, 3B, HR, total bases, runs excluding the extra-innings runner placed on 2nd, RBI, H+R+RBI, SB, BB, K) and pitchers
(IP, outs, K, H, R, ER, BB excluding HBP, pitches, decision), starters' 1st inning, first hit/HR/RBI/run, first
plate appearance, first strikeout by a starter, grand slams, cycles, saves.

**Plate appearance lookup** (bottom of each game): pick a batter and a plate appearance (1st, 2nd, 3rd …) to see the
inning, pitcher, result and every pitch, with plate-appearance markets settled: exact result, hit, reach base, in-play
out, strikeout, walk, pitch count (automatic balls/strikes not counted), first pitch and RBI. Intentional walks void all
but "Walk"; a plate appearance cut short when the inning ends (runner caught stealing/picked off) isn't numbered and is
void. Selections are kept in the page address (`#game=…&pa=<batter>-<n>`) so they can be shared. Plate appearance
numbering matches the official box score for all 779 player-games tested.

**Pitcher lookup** (below it): pick a pitcher and which batter faced (1st, 2nd, 3rd …) to see the result and the pitches
he threw, with the same markets. Each pitch is credited to the pitcher on the mound when it was thrown, so a pitching
change during a plate appearance splits its pitches; the plate appearance is numbered for the pitcher charged with it
(as in the box score) and listed unnumbered for the pitcher who was relieved. Batters faced and pitch counts match the
official box score for all 334 pitcher-games tested.

Checked on 34 games (incl. 12 extra-inning games and the World Series): play-by-play hits, home runs, RBIs, walks,
strikeouts, stolen bases and runs match the official box score for all 779 player-games; errors are found in every
game that had one.

## NHL

NHL.com's data API (`api-web.nhle.com`) doesn't allow other websites to read it, so the NHL page uses ESPN's public NHL
feed like the other tabs (`nhl.js`, `nhl-markets.js`). Pasted nhl.com gamecenter links are matched to ESPN by date and
teams. Market results follow the sportsbook's ice hockey house rules: full-game markets include OT and one goal for a
shootout winner; period markets, correct score, 3-way/60-minute, both teams to score, race to X and Nth goal are
regulation only by default; shootout goals don't count for goalscorer or player markets; 3rd period props exclude OT.
Player props: goals, assists, points, shots on goal (kept separate from missed and blocked attempts and total shot attempts), power play goals/points, blocks made, hits (full game from the
box score, periods from the play-by-play), goalscorers, goalies (saves, shutout), leaders.

Each finished game links the NHL's official game reports (Game Summary, Event Summary, Play-by-Play, Rosters) and its
NHL.com game page. Those need NHL.com's game number, which ESPN doesn't have, so `scripts/fetch-nhl-games.mjs` collects
them from NHL.com's daily schedule into `data/nhl-games.json` (run by the same GitHub Action as the NFL game books).

ESPN's skater "S" column is shots on goal: compared with NHL.com's official box scores for 20 games (720 player-games),
ESPN's shots on goal, missed shots, blocked attempts, goals and power play goals all matched exactly.

Checked against the box scores of 104 games (incl. 9 OT and 7 shootout games): per-period player goals, assists,
shots on goal, blocked shots and hits add up exactly to the official totals.

## Soccer

`soccer.html` uses ESPN's all-leagues soccer feed (`soccer.js`, `soccer-markets.js`): pick a day from the last 14 (one day's
matches load at a time, grouped by league) or paste an ESPN match link. Everything settles on regulation time (90 minutes +
stoppage) per the soccer house rules; extra time and shootouts are shown separately for the markets that use them.

- Match result, draw no bet, double chance, correct score, HT/FT, BTTS, clean sheets, win either/both halves, odd/even,
  2UP, first/last team to score, method of victory, extra time and the penalty shootout kick by kick.
- A settlement tool for Asian handicaps, goal lines, corner lines and card totals, including quarter lines (half win/half loss).
- Timed markets: goals, corners (when awarded), cards and penalties between any two minutes, and the result after X minutes.
- Corners from ESPN's commentary ("Corner Awarded"), cross-checked with its match stats; corners awarded right before the
  whistle are flagged because match corner markets count corners taken. Some leagues have no corner-by-corner data, so only
  the match totals are shown.
- Player props: regulation goals (own goals excluded), assists, shots, shots on target, fouls, offsides, cards and saves;
  starters taken off in the 1st half are marked void, players who didn't play are listed as void.
- Warnings when ESPN's goal list doesn't add up to its score by half (results then use the score by half), when there are no
  match events, or when a match went to extra time (ESPN's player stats then include extra time).

Stat props settle on the sportsbook's official data provider, so ESPN's shots/fouls/tackles are a guide for close lines.

**WhoScored check:** in Player props, "Find this match on WhoScored" opens WhoScored's search (save the match's WhoScored link to open
its player statistics directly next time). Paste a WhoScored Player Statistics tab (Summary, Offensive, Defensive, Passing; select
all, copy) into "Check this page against WhoScored" (`whoscored-parse.js`): every player is compared with this page (who played,
substitution minutes, and shots, shots on target, fouls, fouls won, offsides and assists where the tab has them). Differences are
listed and marked ⚠ in the player table. WhoScored counts minutes played (83) where ESPN gives the minute in progress (84'), so a
one-minute gap in substitution times isn't flagged. Pasted stats are saved in the browser per match.

## Tennis

`tennis.html` lists ATP and WTA tournaments from ESPN's tennis scoreboard (`tennis.js`, `tennis-markets.js`) for the last
14 days ("Show earlier" goes back further, and empty off-season weeks reach back automatically). Search by player or
tournament, or open a tournament and pick a draw (singles, doubles, mixed, qualifying) to see its matches by round.

Each match shows match winner, set betting, exact sets, set winners and set correct scores, tiebreak in match/set, any set
to nil, player to win a set / exactly 1 or 2 sets, 1st set winner/match winner, total games (odd/even), player games and the
games/sets margins, plus a tool for games and set handicaps, total games/sets, player games and set-specific lines. A match
tiebreak (super tiebreak) counts as one game and one set and isn't a "tiebreak". Retirements: set betting is void and every
other market stands only if it was already decided, worked out from every way the match could have finished.

ESPN has no point-by-point data or match stats, so aces, breaks of serve, game-level and point markets aren't covered.
Other sources were checked: ESPN's core API has no tennis plays or stats either; Sofascore and atptour.com refuse automated
requests and the WTA's API only answers its own site, so none of them can be read from this page. Point-level data would
need a licensed feed (e.g. a paid tennis data API) fetched by a scheduled job with an API key kept as a secret.

## UFC

`mma.html` uses ESPN's UFC scoreboard (`mma.js`, `mma-markets.js`): events from the last 60 days ("Show earlier" for more),
each card with results, and per fight: winner, method (KO/TKO, submission, decision), round and time of the finish, and each
judge's scorecard. From those it settles fight winner, method of victory (unanimous/majority/split decision or draw from the
judges' scores), go the distance, round betting, winning minute, total rounds (X.5 split at 2:30 of the next round) and fight
spread (stoppage covers; a decision uses the combined judges' points).

**Official results from ufcstats.com:** ufcstats.com (the source the house rules grade stats and exact method on) puts a
browser check in front of every page, so it can't be read automatically. Instead, open the fight there, select the page,
copy and paste it into the fight's box (`ufcstats-parse.js` reads it; it's saved in that browser). The fight is then settled on
the official result (exact method such as "KO/TKO — Punches to Head On Ground", DQ, no contest), with any differences from ESPN
listed, plus the official stats (knockdowns, significant and total strikes, takedowns, submission attempts, control time,
strikes by target and position, significant strikes by round) and stat markets: most significant strikes / takedowns (ties
lose), in-every-round markets and an Over/Under tool per fighter or combined. Expand "Per round" on ufcstats.com before
copying to get takedowns and knockdowns by round.

ESPN marks its results "unofficial", doesn't split KO from TKO, and has no disqualification, technical decision or no-contest
detail; the page flags fights where ESPN is missing the method or its winner disagrees with the scorecards. Stat props and the
exact method settle on ufcstats.com per the house rules; the page links there (reading it automatically would need a scheduled
job, as ufcstats.com can't be read by other websites).

## Hosting on GitHub Pages

1. Push this folder to a GitHub repository.
2. Repository **Settings → Pages → Build and deployment**: Source = *Deploy from a branch*, Branch = `main`, folder `/ (root)`.
3. The site will be at `https://<your-username>.github.io/<repo-name>/`.
