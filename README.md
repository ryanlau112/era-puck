# Era Puck

An NHL hockey version of the 82-0 draft challenge, inspired by [Era Ball](https://eraball.com/) and the 82-0 NBA format.

Draft legends from across hockey history, build your starting six, and simulate an 82-game season. Can you go **82-0**?

## How to Play

1. **Pick a simulation era** (60s–2020s) — this sets the rules and pace of the season
2. **Spin to draft** — each round lands on a random NHL team + decade; pick one player from that pool
3. **Fill 6 positions** — C, LW, RW, LD, RD, G
4. **Era diversity** — your lineup must include at least one player from each of: 60s, 70s, 80s, 90s, 2000s, 2010s
5. **Simulate** — watch your 82-game season play out and chase the perfect record

## Run Locally

No build step required. Open `index.html` in a browser, or serve the folder:

```bash
# Python
python -m http.server 8080

# Node (if available)
npx serve .
```

Then visit `http://localhost:8080`.

## Features

- Spin-to-draft mechanic with one respin per run
- 70+ curated NHL legends with era-accurate stats
- Position fit penalties and era modifiers
- Special player tags (OFF_ANCHOR, DEF_ANCHOR, TIMELESS, CHAMPION, FLEX)
- Team rating based on goals, assists, points, plus/minus, save %, and GAA
- Full 82-game season simulation with game-by-game reveal

## Disclaimer

Era Puck is an unofficial fan project and is not affiliated with, endorsed by, or licensed by the NHL or any of its teams.
