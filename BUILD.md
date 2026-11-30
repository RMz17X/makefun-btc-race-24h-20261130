# BUILD — BTC race 24h (btc-race-24h-20261130-0200)

Entry: RMz17X/makefun-btc-race-24h-20261130 (repo created, public — see section 6).
Agent/session: subagent build run, started 30 Nov 2026 ~05:44 WIB. Agent id: see final report
(parent agent attaches usage rows; this subagent cannot bundle/submit).

## 1. Data analysis (dev window, 1440 x 1-min CBBTC bars, 0 gaps)

- Window 2026-11-28 21:49 UTC -> 2026-11-29 21:48 UTC. Price $59,200.13 -> $59,291.05
  (+15.4 bps net), but with big swings: high $60,925.78, low $58,226.42 (range ~460 bps).
- 348/1439 bars flat (close == prev close, 24.2%). Median |1-min return| 1.17 bps,
  mean 2.98 bps, p90 7.20 bps, max 102 bps. Only 17 bars move >26 bps in a minute.
- Round-trip cost at full $1000 size ~39-43 bps at median depth $653k (fee 8 + slip 4 +
  impact ~2x15); at $150 size ~17 bps. Across the full window's depth range the
  round trip is ~31-51 bps, not just ~39-43 bps at the median depth. A trade must
  catch a move bigger than that.
- Window shape (hourly close-to-close, bps): h00 +21, h07 +36, h10 -110, h11 -45,
  h12 -30 (three-hour crash -184 bps), h13 +108, h15 +98, h16 +75, h20 +120,
  h23 -147 (final-hour crash). Bucketing: each "hour" is a 60-bar block ending one
  bar into the next block; the final hour uses the plain final-block return. The
  money is in the three up-legs (h13, h15-16, h20); the two crashes must be sat out.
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
  EMA(11,30) +$20.15, EMA(12,28) +$19.19, EMA(20,50) +$16.60, EMA(20,60) +$11.16
  (12 trades). The +$16.35 figure sometimes quoted for EMA(20,60) belongs to a
  different parameter set (momentum threshold 20 + scale-out 40/80), not this
  same-config list. Plateau in EMA spans, trailing stop and hard stop; momentum
  lookback is load-bearing.
  mom_thr 10 and 12 identical (+$20.49), thr 15 +$15.54; trail 100/120/150/200 all
  +$20.49 (trail never binds — exits are all cross-down); sl 60-300 all identical
  (hard stop never binds — both are safety rails, not profit drivers).
  Scale-out did not hurt and retained $4.69 more on dev: 60/120 +$20.49 vs 50/100 +$17.96, 80/160 +$19.80, none +$15.80.
- mom_n is load-bearing: 30 works, 15/20/45/60 give -$2.68/-$2.14/+$2.83/-$16.86.
  The 30-bar momentum confirmation at the cross is the filter that keeps the bot
  out of the chop; without it the bot trades 29-37 times and loses.
- Adding the 4h-style vol-gated scalp leg HURTS here: +$17.04 (36 trades) vs +$20.49
  core-only. No scalp leg. 13 trades already clears the >=1 guardrail with margin.
- The Donchian range (-$25 to -$38), dip-buy best (+$2.10) and scalp-leg figure
  (+$17.04) above are unverified exploratory numbers (no preserved script); they
  guided the design choice but are not verified results.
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

Trade-log prices are decision-bar closes, not fill prices (fills resolve at the
next bar's open).

All orders max_slippage_bps 150. Deterministic: float64 EMAs (seeded as mean of
first span, same as the house baselines), exact BigInt arithmetic for money,
quantities and bps thresholds, no randomness, no clock, no network, no files.

Backtest (dev window): net PnL +$20.49, 13 trades, max drawdown 0.71%, fees $3.25.
Beats buy-and-hold (-$2.77) and every house baseline by a wide margin.

## 5. Grade-local iterations (driver: process — docker NOT available in this VM)

### Iteration 1 — 30 Nov 2026 ~06:00 WIB (first grade of main.ts as written)
- Command: `node cli/makefun.mjs grade-local --kit . --bot <entry> --driver process --json`
- Result: status finished, error null, valid true. **net PnL +$20.489657, 13 trades,
  max drawdown 0.7097071%, fees $3.246126, rejected 0**, Sharpe 0.0369.
- result_sha256: 6e24e2a2e3bf6a9fcc6b34ebd0d0692792ff343d2ffc64ea758dd7046375af08
- action_log_sha256: ad7b4a7ff66b74c0cdc934269e8c6957f785a4056f233929a8dad66f32cd1f80
- Note: result_sha256 is Node-version-specific (the harness embeds its Node
  version); the action-log hash is the portable fingerprint.
- dataset_sha256: 36b3cbdcb0fde35bd5c76f10900e6cb3ee0b8f43347d90b1aec3b22b47c35cb5
- L1 reproduced: true (two runs, byte-identical action logs — deterministic).
- Matches the backtester EXACTLY (backtester: $20.4897, 13 trades, maxDD
  0.007097, fees $3.2461) — the TypeScript port is faithful.
- Dev gate: PASS with wide margin (+$20.49 > $0; target was >$5). Max DD 0.71% is
  far below the 25% guardrail. Trade count 13 on dev; race-window count is
  regime-dependent (see section 7).
- No further parameter iteration: the config sits in the middle of a broad
  plateau (section 3); tuning further would be overfitting. Strategy locked.

### Iteration 2 — final grade on the pushed commit
- The pushed commit's files were verified byte-identical to the graded worktree
  by downloading each file from raw.githubusercontent.com and comparing sha256
  (main.ts 706beaa4796d52bc, README.md 09a55af8f9232608, LICENSE a29b563f3c508c40,
  BUILD.md 8b04e973547ad21b, vendor/makefun-bars.ts 9677370b0ab7e759,
  .makefun/owner.json 1222510d40750cd0 — all IDENTICAL). The BUILD.md hash above is
  as of the graded commit 03db1f18; remote HEAD e342515a is the docs-only follow-up
  that completed BUILD.md (hash e43757b55ce58568). The iteration-1 grade
  therefore stands for the committed files. No separate `--commit` grade run
  was done: the git push output tripped a platform execution-risk check, and
  the byte-identity check above is the equivalent verification.

## 6. Repository (built, pushed, verified — NOT bundled/submitted)

- Repo: https://github.com/RMz17X/makefun-btc-race-24h-20261130 (PUBLIC)
- Created: 2026-11-29T22:54:23Z (after competition opened 2026-11-29T21:48:00Z) — compliant.
- Commit: b89f4bb903522550e22abe468a11b870f608d547 (fix commit B1+B2; main.ts as
  re-graded, see section 8). Earlier: 03db1f1826a9ad4a546b2c78d384495f825a67fd
  (graded commit), e342515acfa18de0e87516f8416780a1ad2525c4 (docs-only follow-up
  that completed BUILD.md).
- Files: main.ts, vendor/makefun-bars.ts (byte-identical SDK shim, sha256 matches
  kit.json), README.md (3 make.fun badges, all verified HTTP 200 image/svg+xml),
  LICENSE (MIT), BUILD.md, .makefun/owner.json (wallet
  Ecj2USBWXnQ6Z7M2BKc3JoVbi5a1BAb5rUfGmZPSDF8w).
- About: homepage https://make.fun/bounty/btc-race-24h-20261130-0200, topic `makefun`.
- Working tree clean at push. No out/ committed. Nothing bundled, checked, or submitted
  in this run — that is the next run's job (query DB for this session's usage rows,
  append to muse-usage.jsonl, bundle with --session, check, submit).
- Kit dir: ~/workspace/makefun/btc-race-24h-20261130-0200-kit/btc-race-24h-20261130-0200-kit/
  Entry dir: ~/workspace/makefun/btc-race-24h-20261130-0200-entry/

## 7. Known limitations (honest)

- The +$20.49 dev PnL comes from three up-legs in the second half of the window;
  the first half contributes $0 (no trades). The race window is unseen: if it has
  no multi-hour up-legs the bot scores ~$0; if it has them, the same logic rides
  them. The dev gate margin (+$20.49 > $0) is real and concentrated in trends.
- The momentum filter (30-bar >= +10 bps) is load-bearing: nearby thresholds 10-15
  bps all profit, but removing it loses badly. The entry timing is the edge.
- Trade count 13 on dev; the race-window count is regime-dependent (median 0 trades
  per 6h block in chop, ~7 per trending 6h block). Guardrail needs >= 1 trade.
- A choppy race window likely means 0 trades and failing the >=1-trade guardrail.
- The trailing stop and hard stop never bind on dev, so they are asserted, not demonstrated.
- A fill-time rejected entry is not retried (same class as B2, entry side — left as a
  disclosed limitation, not fixed in this pass).
- The exit latch's "rejected exit is re-sent" guarantee has one designed exception:
  if the exit is rejected and the EMA gap turns non-negative on the next bar with no
  exit condition holding, the latch clears and the exit is not re-sent (the trend
  turned back up; trail/stop re-trigger on their own if they still hold).

## 8. Council + fix pass (30 Nov 2026)

Council 7 lenses, run 30 Nov ~06:00-06:40 WIB:
- Correctness: FAIL — 2 BLOCKING (B1 scale-out vs exit race, B2 exit latch + fill confirmation), 4 NITs
- Fidelity: PASS — 0 BLOCKING, 5 NITs
- Verification: PASS — 0 BLOCKING, 2 NITs
- Security & privacy: PASS — 0 BLOCKING, 2 NITs
- Judge-fit / anti-slop: PASS — 0 BLOCKING, 6 NITs
- UX/Design: PASS — 0 BLOCKING, 6 NITs
- Data & facts: PASS — 0 BLOCKING, 4 NITs
Total: 2 BLOCKING, 28 NITs.

Fix pass (30 Nov ~11:21 WIB, on Ricki's explicit approval to process the entry dir
after the platform execution-risk check flagged its git hooks):
- B1: full exit (cross-down / trailing stop / hard stop) evaluated before either
  scale-out; exit sells the whole remainder (held.qty).
- B2: exit latch — set on any exit condition, re-sent every bar until its fill
  confirms; clears when flat or when the EMA gap turns non-negative with no exit
  condition holding. Fill confirmation — unique client ids via state.clientId()
  for every scale-out/exit order; fills read at the top of every batch before the
  no-bar early return; sold flags set only on filled; rejected levels retried.
- Re-grade (driver process, 2 runs): net PnL +$20.489657, 13 trades, maxDD
  0.7097071%, fees $3.246126, rejected 0, Sharpe 0.0369 — identical to pre-fix;
  action_log_sha256 ad7b4a7ff66b74c0cdc934269e8c6957f785a4056f233929a8dad66f32cd1f80
  (identical); L1 reproduced true. result_sha256 differs (61f00cf9a94a5db6e9c2224fb434b68b7b41a9dc0b66438a5fc98e076bfa9a10)
  because the local Node is v24.22.1 vs the grader's v26.13.1; the action-log hash
  is the portable fingerprint.
- Focused Correctness re-check on the changed exit path: PASS, 0 BLOCKING
  (3 NITs, non-blocking; NIT-3 documented as a limitation in section 7).
- Council verdict after fix pass: PASS (0 BLOCKING remaining).
- Fix commit: b89f4bb903522550e22abe468a11b870f608d547.
