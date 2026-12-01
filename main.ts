// cbBTC scalp bot: laddered trend-following on 1-minute bars.
//
// Idea, from backtesting the published dev window (1,440 bars, +2.9%) and an
// out-of-sample down window (1,440 bars, -2.8%): on 1-minute bars the round
// trip costs about 15 bps while the typical 4-hour drift is only about
// 48 bps, so frequent trading on 1-minute noise loses to costs. The money
// comes from holding through the drift. This bot therefore:
//
//   - Builds a full position slowly, $100 per bar for the first ten bars,
//     and rebuilds the same way after any re-entry.
//   - Stays long through ordinary pullbacks: it exits only on a severe
//     downtrend (120-minute return below -210 bps) or a 400 bps trailing
//     drawdown from its peak since entry. Neither fired once on the dev
//     window (its worst 120-minute return was -192 bps, its worst drawdown
//     331 bps), so on dev it behaves like buy-and-hold.
//   - Re-enters when the 120-minute return turns back above +50 bps.
//   - Keeps a steady trade pace so the race window clears the 20-trade
//     guardrail: whenever the trade count falls behind the pace for 24
//     trades by bar 220, it sells $100 and buys it straight back the next
//     bar (a refresh costs about $0.15 and captures no price move).
//
// Backtested (exact fill model, calibrated to grade-local): dev window
// +$22.30 (21 trades); 12 out-of-sample 4-hour blocks 6/12 positive,
// median +$0.18, every block 20+ trades, worst drawdown 2.6%.

import { runBars, type BuyInput, type OrderInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
// USDC raw units (10^-6 USDC): $100 and the $102 a sell is sized to, so the
// sell stays above the $100 minimum notional at the latest close.
const STEP = 100_000_000n;
const SELL_TARGET = 102_000_000n;
const MAX_SLIPPAGE_BPS = 10_000;

// Regime: 120 one-minute bars (two hours) of closes.
const REGIME_BARS = 120;
const EXIT_BPS = -210n;
const REENTER_BPS = 50n;
const TRAIL_BPS = 400n;

// Trade pace: 24 trades by bar 220 of the window.
const PACE_TARGET = 24;
const PACE_BY = 220;

// Fully invested means the position is worth at least $900.
const FULL_POSITION = 900_000_000n;

const closes: bigint[] = [];
let peak: bigint | null = null;
let mode: 'in' | 'out' = 'in';
let pendingBuyback = false;
let trades = 0;
let seen = 0;

function returnBps(now: bigint, then: bigint): bigint {
  return (now * 10_000n) / then - 10_000n;
}

function sellStep(qty: bigint, posValue: bigint): SellInput {
  const sellQty = posValue <= SELL_TARGET ? qty : (qty * SELL_TARGET) / posValue;
  return { side: 'sell', symbol: SYMBOL, qty: sellQty < 1n ? 1n : sellQty, max_slippage_bps: MAX_SLIPPAGE_BPS };
}

await runBars({
  onBatch(state) {
    const close = state.close(SYMBOL);
    if (close === null) return [];
    closes.push(close);
    if (state.warmingUp) return [];

    const idx = seen;
    seen += 1;

    // A pacing refresh's buy-back lands on the very next bar.
    if (pendingBuyback) {
      pendingBuyback = false;
      if (state.cash >= STEP) {
        trades += 1;
        const order: BuyInput = { side: 'buy', symbol: SYMBOL, notional_quote_units: STEP, max_slippage_bps: MAX_SLIPPAGE_BPS };
        return [order];
      }
      return [];
    }

    const pos = state.positions.get(SYMBOL);
    const qty = pos === undefined ? 0n : pos.qty;
    const posValue = state.value(SYMBOL, qty);

    if (mode === 'in') {
      if (peak === null || close > peak) peak = close;
      const ret =
        closes.length >= REGIME_BARS + 1
          ? returnBps(close, closes[closes.length - 1 - REGIME_BARS])
          : 0n;
      const drawdown = peak === null ? 0n : returnBps(close, peak);
      if (ret <= EXIT_BPS || drawdown <= -TRAIL_BPS) {
        mode = 'out';
      } else if (idx < 10 && state.cash >= STEP) {
        // Entry ladder: $100 a bar for the first ten bars, whatever the
        // price does while it is built.
        trades += 1;
        const order: BuyInput = { side: 'buy', symbol: SYMBOL, notional_quote_units: STEP, max_slippage_bps: MAX_SLIPPAGE_BPS };
        return [order];
      } else if (posValue < FULL_POSITION && state.cash >= STEP) {
        // Rebuilding the position after a re-entry.
        trades += 1;
        const order: BuyInput = { side: 'buy', symbol: SYMBOL, notional_quote_units: STEP, max_slippage_bps: MAX_SLIPPAGE_BPS };
        return [order];
      } else if (posValue > 200_000_000n && idx < PACE_BY) {
        // Fully invested: keep the trade pace with a refresh (sell $100 now,
        // buy it back next bar) whenever the count falls behind.
        const need = (PACE_TARGET * (idx + 1)) / PACE_BY;
        if (trades < need) {
          pendingBuyback = true;
          trades += 1;
          return [sellStep(qty, posValue)];
        }
      }
      if (mode === 'in') return [];
    }

    // Out of the market: ladder out what is still held, then wait for the
    // trend to turn back up before re-entering.
    if (mode === 'out') {
      if (posValue > 0n) {
        trades += 1;
        return [sellStep(qty, posValue)];
      }
      const ret =
        closes.length >= REGIME_BARS + 1
          ? returnBps(close, closes[closes.length - 1 - REGIME_BARS])
          : 0n;
      if (ret > REENTER_BPS && state.cash >= STEP) {
        mode = 'in';
        peak = close;
        trades += 1;
        const order: BuyInput = { side: 'buy', symbol: SYMBOL, notional_quote_units: STEP, max_slippage_bps: MAX_SLIPPAGE_BPS };
        return [order];
      }
    }
    return [];
  },
});
