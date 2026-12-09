# Strategy: one small, late, calm trade

## What is scored

The score is the final BTC times (1 − the worst drawdown of the equity curve). Every trade pays a 0.3% fee, and
every position held exposes the equity curve to a drawdown. On a 3-day window of 15-minute candles there is no
reliable edge against BTC, and active strategies give most of it back in fees and drawdown: the kit's momentum
baseline finishes the practice window at about 0.62 BTC.

Holding BTC alone would keep 1 BTC with no drawdown, but an entry needs at least one filled trade of its own to be
ranked for a prize. So the bot makes exactly one trade, as small and as short as the rules allow.

## How the bot decides

1. **Watch.** For every asset line (ETH, SOL, RAY, quoted in BTC), it records the close and keeps a running
   standard deviation of close-to-close log returns: each asset's volatility against BTC so far.
2. **Wait.** It answers `hold` on every line until step 285 of the 288-step window (counted from the first line's
   close time in 15-minute steps).
3. **Pick the calmest asset.** At step 285 it picks the asset with the lowest volatility so far (ties broken by
   name), the one least likely to move against it in the last half hour.
4. **Buy the minimum.** It buys 20% of total holdings, the smallest trade the rules allow. The order fills at the
   next candle's open.
5. **Make sure it fills.** If that asset had no candle at the next step, the order was rejected; the bot tries
   again on the next steps, up to step 286, and on step 286 it takes whichever asset line comes, so one missing
   candle cannot leave it without its trade.
6. **Never sell.** The replay closes every open position at the end, at its latest close and with the same 0.3%
   fee as a sell of the bot's own, so the position is held for only about half an hour (two candles).

## What it costs

About 0.12% of holdings in fees (0.3% in and out on 20%), plus that 20% position's move against BTC over roughly
two candles. On the practice window it scores 0.99683 BTC with one trade and a worst drawdown of 0.158% (an earlier version that bought at step 283 scored 0.99921 there; the shorter hold was kept because it exposes the score to less of the unknown final window).

## Determinism

No randomness, no clock and no network: every decision depends only on the lines read, so the two runs agree
line for line.
