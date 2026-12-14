# LAUNCH RADAR — Token Launch Radar: 197 pre-token protocols ranked, market-priced multiples, FARM NOW / WATCH / LONG SHOT verdicts, 7-step farm plans

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/khayzui/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/khayzui/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**758 protocols scanned · 40/40 watchlist covered · 197 pre-token protocols ranked · 10 FARM NOW · 120 live-token comps — a token launch radar that prices every protocol with no token yet at what the market already pays its traded peers: category median mcap/TVL multiples from the same sealed DefiLlama snapshot, shrunk toward the market median, adjusted for seven-day momentum, maturity and chain breadth. Every row carries an implied value with a p25–p75 range, a 0–100 signal score, a plain-words risk check, and a seven-step farm plan with costs and times. The dashboard recomputes every number in the page, so the board and the code are visibly the same arithmetic.**

![Board: 197 pre-token protocols ranked by implied value with signal scores and verdict badges](screenshots/1-board.jpg)
![Detail: Steakhouse Financial value build-up, implied range, score breakdown, risk check and farm plan](screenshots/2-detail.jpg)
![Filtered view: FARM NOW verdicts sorted by signal score](screenshots/3-filtered.jpg)
![Market comps: category multiples from 120 live-token protocols beside the market's own values](screenshots/4-comps.jpg)

## What it does

`main.ts` reads the sealed snapshot at `/input/snapshot.json` (758 protocols, fetched once from DefiLlama's public API), prices every pre-token protocol with the model in `lib/model.ts`, and writes:

- `/output/board.json` — the ranked board (197 rows: the full 40-protocol watchlist plus every other rankable pre-token protocol, at any size)
- `/output/data.js` — the dashboard's dataset
- `/output/dashboard/` — the static dashboard (board, detail drawer, market comps, model)
- `/output/screenshots/` — the four screenshots above
- `/output/dossier.json` — written last with the vendored make.fun library, byte for byte as the scorer rebuilds it

## The model (launch-radar-2)

```
multiple  = shrink(category median mcap/TVL of live peers, market median 0.246x, k=4), clamped 0.02x–2.5x
momentum  = 1 + clamp(change_7d, -50, 100) / 100 × 0.35
maturity  = 0.55 + 0.45 × min(age_days, 1095) / 1095        (unknown age: 300 days)
breadth   = 1 + min(chains − 1, 10) × 0.01
implied   = TVL × multiple × momentum × maturity × breadth
```

The p25–p75 spread of the same comparable multiples gives every row an implied range. A separate Signal Score (size 30, momentum 20, maturity 20, chain breadth 15, category token precedent 15) grades launch readiness: **FARM NOW** ≥ 68, **WATCH** 45–67, **LONG SHOT** < 45. Farm plans size down and hold longer as the verdict weakens, and the risk step is written from the row's own flags (falling TVL, young listing, single chain, no token precedent). Products of tokens that already trade — bridges, liquid staking, wrapped/staked products, exchange products, versioned pools — are excluded by the same rule the watchlist uses. Live-token protocols are never ranked; they appear only as the comps the board is priced from.

Honesty note: "pre-token" means DefiLlama's record carries no token for the protocol. That is not proof it has none, and no score here predicts whether or when a token launches. Implied value is this radar's claim if the record holds — not financial advice.

## Run it

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node 22+, standard library only, no build step, no network at render.

## Layout

- `main.ts` — the program: snapshot in, board + dashboard + dossier out
- `lib/model.ts` — comparable-multiple pricing, signal score, risk flags, farm plans, gate self-check
- `vendor/makefun-board.ts` — the vendored make.fun dossier library
- `dashboard/` — `index.html`, `app.css`, `app.js` (dark terminal, sortable/filterable board, detail drawer, comps, model)
- `screenshots/` — board, detail, filtered, comps (1440×900)
