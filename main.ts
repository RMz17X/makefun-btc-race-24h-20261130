// BTC race bot (24h): a slow trend rider, core-only.
//
// The market this races on is a thin on-chain pool: 24% of its 1-minute bars are
// flat, the median 1-minute move is 1.17 bps, and a full-size round trip costs
// ~39-43 bps in fees, slippage and price impact at the dev window's median depth
// ($653k). One-minute scalping therefore cannot pay: the move is smaller than
// the cost of taking it. The dev window's money sits in three multi-hour up-legs
// (+108 bps in hour 13, +98/+75 bps in hours 15-16, +120 bps in hour 20), with
// two crashes in between (-184 bps over hours 10-12, -147 bps in hour 23), so
// this bot is built to ride those legs and to sit out everything else.
//
// One rule set, one position (the replay allows at most one):
//
//   ENTRY: when EMA(12) of closes crosses above EMA(30) AND the 30-bar return
//     is at least +10 bps, buy with all the cash. The momentum filter is what
//     keeps the bot out of the chop: without it the same cross trades 29-37
//     times on the dev window and loses; with it, 13 trades and +$20.49.
//   SCALE-OUT: sell a third of the entry quantity at +60 bps over cost, another
//     third at +120 bps, so a mid-trend dip cannot give the whole gain back;
//     the last third rides the exit rules to the end of the trend. A level
//     counts as sold only when its fill arrives, not when the order is sent.
//   EXIT: the whole remainder when EMA(12) crosses back below EMA(30), or on a
//     120 bps trailing stop below the peak close since entry, or on a 150 bps
//     hard stop against cost. (On the dev window every exit is the cross-down;
//     the trail and the stop are safety rails that never bind there.) The full
//     exit is checked before any scale-out, and the exit signal is latched and
//     re-sent until its fill confirms — a one-bar cross-down must not be lost
//     to a fill-time rejection.
//
// Every decision is a pure function of the bars seen so far: float64 EMAs seeded
// as the mean of their first span (the same seeding the house baselines use),
// exact BigInt arithmetic for money, quantities and bps thresholds, no
// randomness, no clock, no network, no files. Two runs on the same bars give
// the same orders.
//
// Dev-window backtest (faithful replica of the harness fill math, validated to
// reproduce the buy-and-hold grade exactly): net PnL +$20.49, 13 trades, max
// drawdown 0.71%, fees $3.25. The grade-local runs in BUILD.md are the authority.

import { runBars, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// ---- trend parameters (swept on the dev window; see BUILD.md section 3) ----
/** Fast and slow EMA spans, in bars. */
const FAST_SPAN = 12;
const SLOW_SPAN = 30;
/** Entry needs the return over this many bars at least this far up, in bps. */
const MOM_BARS = 30;
const MOM_MIN_BPS = 10n;
/** Trailing stop below the peak close since entry, in bps. */
const TRAIL_BPS = 120n;
/** Hard stop against cost, in bps. */
const STOP_BPS = 150n;
/** Scale out a third of the entry quantity at these gains over cost, in bps. */
const SCALE_OUT_1_BPS = 60n;
const SCALE_OUT_2_BPS = 120n;
/** Orders may fill at most this far from the close they were decided on, in bps. */
const MAX_SLIPPAGE_BPS = 150;

/** One EMA: the closes it has seen until it starts, then its value. */
interface Ema {
  span: number;
  warm: number[];
  value: number | null;
}

function ema(span: number): Ema {
  return { span, warm: [], value: null };
}

function step(e: Ema, close: number): void {
  if (e.value !== null) {
    const k = 2 / (e.span + 1);
    e.value = close * k + e.value * (1 - k);
    return;
  }
  e.warm.push(close);
  if (e.warm.length === e.span) e.value = e.warm.reduce((a, x) => a + x, 0) / e.span;
}

// ---- state ----
/** Closes seen so far, oldest first: as floats for the EMAs, as exact bigints for bps math. */
const closes: number[] = [];
const closesBig: bigint[] = [];
const fast = ema(FAST_SPAN);
const slow = ema(SLOW_SPAN);
/** fast - slow after the previous bar, once both EMAs are set. */
let prevGap: number | null = null;
/** Highest close seen while a position is held; null while flat. */
let peakClose: bigint | null = null;
/** The quantity the entry bought, for sizing the scale-outs. */
let entryQty = 0n;
/** Scale-out levels confirmed filled — set on the fill, not on the submit (B2). */
let soldFirstThird = false;
let soldSecondThird = false;
/** Exit latched: an exit condition triggered and the full-exit sale is outstanding (B2). */
let exitLatched = false;
/** Client ids of scale-out / exit orders awaiting their fill, to match fills (B2). */
let pendingFirstThird: string | null = null;
let pendingSecondThird: string | null = null;
let pendingExit: string | null = null;

await runBars({
  onBatch(state: BarsState, batch) {
    // Settle last bar's scale-out / exit orders from this batch's fills before
    // any decision (B2): a filled scale-out marks its level sold, a rejected
    // one leaves it unsold for a retry; a filled exit needs nothing more, a
    // rejected one stays latched and is re-sent below. This runs before the
    // no-bar early return so a fill is never missed on a gapped batch.
    for (const fill of batch.fills) {
      if (fill.symbol !== SYMBOL) continue;
      if (pendingFirstThird !== null && fill.client_id === pendingFirstThird) {
        if (fill.status === 'filled') soldFirstThird = true;
        pendingFirstThird = null;
      } else if (pendingSecondThird !== null && fill.client_id === pendingSecondThird) {
        if (fill.status === 'filled') soldSecondThird = true;
        pendingSecondThird = null;
      } else if (pendingExit !== null && fill.client_id === pendingExit) {
        pendingExit = null;
        if (fill.status === 'filled') exitLatched = false;
        // Rejected: the latch stays set, the exit is re-sent below.
      }
    }

    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return [];
    const close = Number(bar.c);
    const closeBig = BigInt(bar.c);
    closes.push(close);
    closesBig.push(closeBig);
    step(fast, close);
    step(slow, close);

    const gapNow: number | null = fast.value !== null && slow.value !== null ? fast.value - slow.value : null;
    const gapPrev = prevGap;
    prevGap = gapNow;

    // While warming up every order would be rejected (warmup): watch, don't trade.
    // No decision before both EMAs have a previous bar to cross from.
    if (state.warmingUp || closes.length < SLOW_SPAN + 1 || gapPrev === null) return [];

    const held = state.positions.get(SYMBOL);
    const minNotional = BigInt(state.hello.fees.min_notional_quote_units);
    const mom =
      closesBig.length > MOM_BARS
        ? ((closeBig - closesBig[closesBig.length - 1 - MOM_BARS]!) * 10_000n) /
          closesBig[closesBig.length - 1 - MOM_BARS]!
        : null;
    const crossUp = gapNow !== null && gapNow > 0 && gapPrev <= 0;
    const crossDown = gapNow !== null && gapNow < 0 && gapPrev >= 0;
    const entrySignal = crossUp && mom !== null && mom >= MOM_MIN_BPS;

    if (held === undefined || held.qty === 0n) {
      // Flat: forget the last position entirely, then look for an entry.
      peakClose = null;
      entryQty = 0n;
      soldFirstThird = false;
      soldSecondThird = false;
      exitLatched = false;
      pendingFirstThird = null;
      pendingSecondThird = null;
      pendingExit = null;

      if (entrySignal && state.cash >= minNotional) {
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: state.cash, max_slippage_bps: MAX_SLIPPAGE_BPS } satisfies BuyInput];
      }
      return [];
    }

    // Holding a position.
    if (peakClose === null || closeBig > peakClose) peakClose = closeBig;
    if (entryQty === 0n) entryQty = held.qty;
    const value = state.value(SYMBOL, held.qty);
    const gainBps = ((value - held.cost) * 10_000n) / held.cost;
    const trailBps = ((peakClose - closeBig) * 10_000n) / peakClose;

    // B2: latch a transient exit signal — the cross-down is true on one bar
    // only — so a fill-time rejection is re-sent instead of lost. The latch
    // is only cleared when no exit condition holds this bar and the trend
    // turned back up (gap non-negative); the trail and hard stop re-trigger
    // on their own every bar they still hold, so clearing costs nothing there.
    // It also clears when flat (the flat branch resets it).
    const exitSignal = crossDown || trailBps >= TRAIL_BPS || gainBps <= -STOP_BPS;
    if (exitSignal) exitLatched = true;
    if (!exitSignal && exitLatched && gapNow !== null && gapNow >= 0) exitLatched = false;

    // B1: the full exit is evaluated before either scale-out, so a bar where
    // the cross-down and a scale-out level coincide sells the whole remainder
    // instead of one third — and losing the exit signal on the next bar.
    if (exitLatched) {
      const id = state.clientId();
      pendingExit = id;
      return [{ side: 'sell', symbol: SYMBOL, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: id } satisfies SellInput];
    }

    // Scale out a third of the entry quantity at each profit level. A level
    // counts as sold only when its fill arrives (B2); while an order for it
    // is still in flight it is not sent again.
    if (!soldFirstThird && pendingFirstThird === null && gainBps >= SCALE_OUT_1_BPS) {
      const third = entryQty / 3n;
      if (third > 0n && third < held.qty && state.value(SYMBOL, third) >= minNotional) {
        const id = state.clientId();
        pendingFirstThird = id;
        return [{ side: 'sell', symbol: SYMBOL, qty: third, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: id } satisfies SellInput];
      }
    }
    if (!soldSecondThird && pendingSecondThird === null && gainBps >= SCALE_OUT_2_BPS) {
      const third = entryQty / 3n;
      if (third > 0n && third < held.qty && state.value(SYMBOL, third) >= minNotional) {
        const id = state.clientId();
        pendingSecondThird = id;
        return [{ side: 'sell', symbol: SYMBOL, qty: third, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: id } satisfies SellInput];
      }
    }
    return [];
  },
});
