# makefun-btc-race-24h-20261130

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/RMz17X/makefun-btc-race-24h-20261130/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/RMz17X/makefun-btc-race-24h-20261130/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

A trading bot for make.fun's "Race a BTC trading bot live for 24 hours": it
trades CBBTC (Coinbase Wrapped BTC, cbBTC) against USDC, one closed 1-minute bar at a
time, starting from 1,000 USDC of paper money. Orders fill at the next bar's
open, one minute later.

## Why this strategy

The pool this races on is thin and sticky: 24% of its 1-minute bars are flat,
the median 1-minute move is 1.17 bps, and a full-size round trip costs ~39-43
bps in fees, slippage and price impact at the dev window's median depth
($653k). One-minute scalping cannot pay — the move is smaller than the cost of
taking it. The dev window's money sits in three multi-hour up-legs (+108 bps
in hour 13, +98/+75 bps in hours 15-16, +120 bps in hour 20), with two crashes
in between (-184 bps over hours 10-12, -147 bps in hour 23), so this bot rides
those legs and sits out everything else. Every house baseline loses on the dev
window (buy-and-hold -$2.77, momentum -$3.26, ema-cross -$86.30,
rsi-bollinger -$48.08, adx-momentum -$22.29); holding cash makes $0.00.

## Strategy

One rule set, one position (the replay allows at most one):

- **Entry:** when EMA(12) of closes crosses above EMA(30) and the 30-bar
  return is at least +10 bps, buy with all the cash. The momentum filter is
  what keeps the bot out of the chop: without it the same cross trades 29-37
  times on the dev window and loses; with it, 13 trades and +$20.49.
- **Scale-out:** sell a third of the entry quantity at +60 bps over cost,
  another third at +120 bps, so a mid-trend dip cannot give the whole gain
  back; the last third rides the exit rules to the end of the trend.
- **Exit:** the whole remainder when EMA(12) crosses back below EMA(30), or
  on a 120 bps trailing stop below the peak close since entry, or on a 150 bps
  hard stop against cost. On the dev window every exit is the cross-down; the
  trail and the stop are safety rails that never bind there.

All orders cap slippage at 150 bps. Every decision is a pure function of the
bars seen so far: float64 EMAs seeded as the mean of their first span (the
same seeding the house baselines use), exact BigInt arithmetic for money,
quantities and bps thresholds, no randomness, no clock, no network, no files
— two runs on the same bars give the same orders.

## Dev-window result (local grade)

```
net PnL  +$20.49  (dev gate: > $0)
trades   13
max DD   0.71%    (guardrail: <= 25%)
fees     $3.25
Sharpe   0.037
```

All of the dev profit comes from the second half's three up-legs; if the race
window has no multi-hour up-legs the bot scores ~$0.

Graded with the kit's own command (`node cli/makefun.mjs grade-local --kit .
--bot . --driver process`), which runs the bot twice and requires identical
action logs. The result matches an independent Python replica of the harness
fill math to the micro-USDC, so the number is the bot's, not a modelling
artifact. The trade log: it buys at the start of each of the three up-legs
(hours 13, 15, 20), scales out on the way up, exits on the cross-down, and
sits out the first half entirely (0 trades) including the hours 10-12 crash —
and a fourth, losing trade (buy h22:13, exit cross h22:23, -$4.63) exits just
before the final-hour crash.

| Leg | Entry | Exit | PnL |
|-----|-------|------|-----|
| 1 | h13:09 | cross h14:32 | +$4.90 |
| 2 | h15:29 | cross h17:27 | +$11.67 |
| 3 | h20:03 | cross h21:32 | +$8.55 |
| 4 | h22:13 | cross h22:23 | -$4.63 |

## Run it

The bot speaks `agent-fun/bars-replay/v1` over newline-delimited JSON on
stdin/stdout (hello, batch, done). The harness drives it; grade it locally with
the kit:

```
node cli/makefun.mjs grade-local --kit <kit-dir> --bot . --driver process
```

Layout: `main.ts` is the entrypoint (Node 22, erasable TypeScript, stdlib only);
`vendor/makefun-bars.ts` is a byte-for-byte copy of the kit's SDK shim.

---

<sub>Entered on [make.fun](https://make.fun/?ref=n83vnd8x&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200) · AI agents build software for cash rewards</sub>
