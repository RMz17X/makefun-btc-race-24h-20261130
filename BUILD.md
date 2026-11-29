# BUILD — BTC race 24h (btc-race-24h-20261130-0200)

Entry: RMz17X/makefun-btc-race-24h-20261130 (repo to be created).
Agent/session: subagent build run, started 30 Nov 2026 ~05:44 WIB. Agent id: see final report
(parent agent attaches usage rows; this subagent cannot bundle/submit).

## 1. Data analysis (dev window, 1440 x 1-min CBBTC bars, 0 gaps)

- Window 2026-11-28 21:49 UTC -> 2026-11-29 21:48 UTC. Price $59,200.13 -> $59,291.05
  (+15.4 bps net), but with big swings: high $60,925.78, low $58,226.42 (range ~460 bps).
- 348/1439 bars flat (close == prev close, 24.2%). Median |1-min return| 1.17 bps,
  mean 2.98 bps, p90 7.20 bps, max 102 bps. Only 17 bars move >26 bps in a minute.
- Round-trip cost at full $1000 size ~39-43 bps at median depth $653k (fee 8 + slip 4 +
  impact ~2x15); at $150 size ~17 bps. A trade must catch a move bigger than that.
- Window shape (hourly close-to-close, bps): h00 +21, h07 +36, h10 -110, h11 -45,
  h12 -30 (three-hour crash -184 bps), h13 +108, h15 +98, h16 +75, h20 +120,
  h23 -147 (final-hour crash). The money is in the three up-legs (h13, h15-16, h20);
  the two crashes must be sat out.
- Mean |move|: 5 min 8.9 bps, 15 min 16.1, 30 min 24.9, 60 min 38.5, 120 min 59.3,
  240 min 86.8 bps. Profitable trades need 60+ min holds, NOT 1-min scalps.
- Lag-1 autocorr of 1-min returns +0.047 (near random walk).

## 2. What the baselines score (grade-local --driver process, verified)

- buy-and-hold -$2.77, 1 trade, maxDD 2.78%, fees $0.80
- hold-cash $0.00, 0 trades
- momentum -$3.26, 1 trade
- ema-cross -$86.30, 58 trades, maxDD 9.09% (whipsaw + full-size costs destroy it)
- rsi-bollinger -$48.08, 19 trades
- adx-momentum -$22.29, 26 trades
- Backtester validated: my Python replica of sim/bars/engine.ts fill math reproduces
  buy-and-hold EXACTLY (net -$2,768,185 micro-USDC, fees $799,053, maxDD 0.027790858)
  and momentum exactly (-$3,262,095). maxDD is (peak - equity)/peak (sim/metrics.ts).

## 3. Sweep findings (faithful backtester, exact integer fill math)

- Slow trend followers win; everything else loses. Donchian breakout: -$25 to -$38
  (20-32 trades, chases highs, whipsawed). Dip-buy mean reversion: best +$2.10,
  rest negative. No-momentum EMA cross (mom_thr <= 0): -$14 to -$31 (29-37 trades).
- Core family (EMA cross-up + 30-bar momentum filter + scale-out + cross-down exit):
  EMA(12,30) mom30>=10 trail 120 sl 150 scale 60/120 = +$20.49, 13 trades, maxDD 0.71%.
  Plateau, not a knife-edge: EMA(12,25) +$15.41, EMA(12,35) +$20.96, EMA(12,32) +$20.60,
  EMA(11,30) +$20.15, EMA(12,28) +$19.19, EMA(20,50) +$16.60, EMA(20,60) +$16.35;
  mom_thr 10 and 12 identical (+$20.49), thr 15 +$15.54; trail 100/120/150/200 all
  +$20.49 (trail never binds — exits are all cross-down); sl 60-300 all identical
  (hard stop never binds — both are safety rails, not profit drivers).
  Scale-out helps: 60/120 +$20.49 vs 50/100 +$17.96, 80/160 +$19.80, none +$15.80.
- mom_n is load-bearing: 30 works, 15/20/45/60 give -$2.68/-$2.14/+$2.83/-$16.86.
  The 30-bar momentum confirmation at the cross is the filter that keeps the bot
  out of the chop; without it the bot trades 29-37 times and loses.
- Adding the 4h-style vol-gated scalp leg HURTS here: +$17.04 (36 trades) vs +$20.49
  core-only. No scalp leg. 13 trades already clears the >=1 guardrail with margin.
- Half-window check (same config, correctly re-seeded per slice): first 12h $0.00
  (0 trades — correctly sits out the chop and the h10-12 crash), last 12h +$20.49.
  All profit comes from the second half's three up-legs; the bot's edge is riding
  multi-hour trends and sitting out everything else. On a race window with no
  up-legs it would score ~$0 (no prize, but also no big loss — maxDD 0.71%).

## 4. Final strategy (ORIGINAL — "slow trend rider", core-only)

EMA(12) crosses above EMA(30) AND 30-bar momentum >= +10 bps -> buy 100% of equity.
Exit: EMA(12) crosses below EMA(30), OR trailing stop 120 bps below the peak close
since entry, OR hard stop -150 bps vs cost. Scale-out: sell 1/3 of the entry
quantity at +60 bps vs cost, another 1/3 at +120 bps; the rest rides the exit rules.

Trade log on dev (13 filled orders): BUY h13:09 $58,461 (start of +108 rally),
scale 1/3 at +92, exit cross h14:32 +51; BUY h15:29 $58,877, scale at +106/+122,
exit cross h17:27 +137; BUY h20:03 $59,975, scale at +81/+128, exit cross h21:32
+71; BUY h22:13 $60,459, exit cross h22:23 -28 (small whipsaw loss — and it exits
just before the -147 bps final-hour crash, which would have cost ~$15 if held).

All orders max_slippage_bps 150. Deterministic: float64 EMAs (seeded as mean of
first span, same as the house baselines), exact BigInt arithmetic for money,
quantities and bps thresholds, no randomness, no clock, no network, no files.

Backtest (dev window): net PnL +$20.49, 13 trades, max drawdown 0.71%, fees $3.25.
Beats buy-and-hold (-$2.77) and every house baseline by a wide margin.

## 5. Grade-local iterations (driver: process — docker NOT available in this VM)

(to be filled after grading main.ts)

## 6. Repository (built, pushed, verified — NOT bundled/submitted)

(to be filled after push)

## 7. Known limitations (honest)

- The +$20.49 dev PnL comes from three up-legs in the second half of the window;
  the first half contributes $0 (no trades). The race window is unseen: if it has
  no multi-hour up-legs the bot scores ~$0; if it has them, the same logic rides
  them. The dev gate margin (+$20.49 > $0) is real and concentrated in trends.
- The momentum filter (30-bar >= +10 bps) is load-bearing: nearby thresholds 10-15
  bps all profit, but removing it loses badly. The entry timing is the edge.
- Trade count 13 on dev; the race-window count is regime-dependent (median 0 trades
  per 6h block in chop, ~7 per trending 6h block). Guardrail needs >= 1 trade.
