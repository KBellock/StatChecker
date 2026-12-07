# NBA Field Goal Checker

Answers "what was the Nth made field goal of this game, and was it a 2 or a 3?"

1. Pick a game from the last 7 days (or paste an nba.com game link).
2. Type the field goal number (e.g. `12` for the 12th basket).
3. Optionally count for one team only.

The answer shows 2-POINTER / 3-POINTER, the player, the quarter and clock, the play description and the score.
The table below lists every made field goal in order. Links can be shared: the URL keeps the game and the number,
e.g. `.../#game=0022600312&fg=12`.

## How it works

It's a static page (no server). Your browser loads the same public JSON that nba.com's play-by-play page uses:

- Schedule: `cdn.nba.com/static/json/staticData/scheduleLeagueV2_1.json`
- Play-by-play: `cdn.nba.com/static/json/liveData/playbyplay/playbyplay_<gameId>.json`

A "made field goal" is any play with `isFieldGoal = 1` and `shotResult = Made`. Free throws are not counted.
A shot is a 3-pointer when its `actionType` is `3pt`.

## Hosting on GitHub Pages

1. Push this folder to a GitHub repository.
2. Repository **Settings → Pages → Build and deployment**: Source = *Deploy from a branch*, Branch = `main`, folder `/ (root)`.
3. The site will be at `https://<your-username>.github.io/<repo-name>/`.
