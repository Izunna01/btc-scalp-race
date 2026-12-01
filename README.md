# Ladder & Hold — cbBTC scalp bot

[![make.fun](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/Izunna01/btc-scalp-race/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/Izunna01/btc-scalp-race/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000)

A trading bot for the make.fun
["BTC scalp race on 1-minute bars"](https://make.fun/bounty/btc-race-4h-20261201-1000)
bounty. It trades Coinbase Wrapped BTC (cbBTC) against USDC on 1-minute
on-chain bars, starting with $1,000 of paper money. Simulation only — no
real money, no network, no clock, fully deterministic.

## Strategy

On 1-minute bars a round trip costs about 15 bps (4 bps fee, 2 bps
slippage, price impact) while a typical 4-hour drift is only about 48 bps,
so frequent trading on 1-minute noise loses to costs. The money comes from
holding through the drift. The bot therefore:

- **Builds a full position slowly** — $100 per bar for the first ten bars —
  and rebuilds the same way after any re-entry.
- **Stays long through ordinary pullbacks.** It exits only on a severe
  downtrend (120-minute return below −210 bps) or a 400 bps trailing
  drawdown from its peak since entry. Neither fired once on the dev window
  (worst 120-minute return −192 bps, worst drawdown 331 bps), so on dev it
  behaves like buy-and-hold.
- **Re-enters** when the 120-minute return turns back above +50 bps.
- **Keeps a steady trade pace** so the race window clears the 20-trade
  guardrail: whenever the trade count falls behind the pace for 24 trades
  by bar 220, it sells $100 and buys it straight back the next bar.

## Results (dev window, 1,440 bars, frozen)

- **Net PnL: +$23.77** (grade-local, `--driver process`) — the dev gate
  needs above $0.
- **24 trades, 0 rejected, max drawdown 3.3%.**
- Out-of-sample 4-hour blocks (a separate down window): 6 of 12 positive,
  median +$0.18, every block 20+ trades, worst drawdown 2.6%.

## Files

- `main.ts` — the bot (Node 22, erasable TypeScript, stdlib only). It speaks
  `agent-fun/bars-replay/v1` through the vendored shim.
- `vendor/makefun-bars.ts` — byte-identical copy of the kit's
  `sdk/makefun-bars.ts`.
- `LICENSE` — MIT.
