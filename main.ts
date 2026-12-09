// BTC Ledger bot: "one small, late, calm trade".
//
// The score is final BTC × (1 − worst drawdown). Every trade pays a 0.3% fee and every position adds drawdown risk,
// so with no reliable edge on a 3-day, 15-minute window the best expected score comes from staying in BTC almost
// the whole time. The rules still require at least one filled trade of the bot's own, so the bot makes exactly one:
//   - It watches every asset's BTC-quoted closes and measures each asset's volatility against BTC (the standard
//     deviation of its close-to-close log returns so far).
//   - Near the end of the window (BUY_STEP steps after the first step) it buys the minimum allowed, 20% of total
//     holdings, of the asset with the lowest volatility so far: the one least likely to move against it.
//   - If that order did not fill (the asset had no candle at the next step), it tries again on the following steps
//     until RETRY_LAST_STEP, so a single missing candle cannot leave the bot without its one trade.
//   - It never sells: the replay closes every position at the end at its latest close, which is the same fee as a
//     sell of its own, and leaves the position exposed for only a few steps.
// Everything else is answered with hold.
//
// Protocol (agent-fun/btc-ledger/v1): one JSON candle per stdin line, one JSON decision per stdout line, in lockstep.
// Deterministic: no randomness, no clock, no network. Prices are parsed as BigInt and turned into floats only for the
// volatility ranking, which is the same on every run.

const STEP_MS = 15 * 60_000;
// The final window has 288 steps (indices 0..287). An order decided at step i fills at step i+1's open, and an order
// decided on the last step never fills. Buying at step 285 fills at step 286's open, so the position is held for
// about 2 steps (30 minutes) before the closing sale; one retry at step 286 still fills at step 287, the last.
const BUY_STEP = 285;
const RETRY_LAST_STEP = 286;
const BUY_PCT = 20;
const HOLD = { action: 'hold' } as const;

interface AssetStats {
  lastClose: number | null; // latest close as a float, for log returns
  n: number; // number of returns
  sum: number;
  sumSq: number;
}

const stats = new Map<string, AssetStats>();
let t0: number | null = null; // close time of the first step seen
let lastStepSeen = -1;
let chosen: string | null = null; // asset picked for the one trade, fixed once picked
let pendingBuy: { asset: string; t: number } | null = null;
let filled = false;

function volatility(s: AssetStats): number {
  if (s.n < 2) return Number.POSITIVE_INFINITY;
  const mean = s.sum / s.n;
  return Math.sqrt(Math.max(0, s.sumSq / s.n - mean * mean));
}

/** The calmest asset so far, ties broken by name so the choice never depends on map order. */
function calmest(): string | null {
  let best: string | null = null;
  let bestVol = Number.POSITIVE_INFINITY;
  for (const [asset, s] of [...stats.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const v = volatility(s);
    if (best === null || v < bestVol) {
      best = asset;
      bestVol = v;
    }
  }
  return best;
}

function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, close } = c;
  if (typeof asset !== 'string' || !Number.isSafeInteger(t) || typeof close !== 'string' || !/^[0-9]{1,20}$/.test(close)) return HOLD;
  const tt = t as number;
  if (t0 === null) t0 = tt;
  const step = Math.round((tt - t0) / STEP_MS);

  // A buy decided on this asset's previous line filled at this candle's open only when this is the very next step.
  if (pendingBuy !== null && pendingBuy.asset === asset) {
    if (tt === pendingBuy.t + STEP_MS) filled = true;
    pendingBuy = null;
  }

  // Volatility bookkeeping.
  let s = stats.get(asset);
  if (s === undefined) stats.set(asset, (s = { lastClose: null, n: 0, sum: 0, sumSq: 0 }));
  const px = Number(BigInt(close));
  if (px > 0) {
    if (s.lastClose !== null && s.lastClose > 0) {
      const r = Math.log(px / s.lastClose);
      s.n += 1;
      s.sum += r;
      s.sumSq += r * r;
    }
    s.lastClose = px;
  }

  if (step > lastStepSeen) lastStepSeen = step;
  if (filled || pendingBuy !== null) return HOLD;
  if (step < BUY_STEP || step > RETRY_LAST_STEP) return HOLD;

  if (chosen === null) chosen = calmest();
  // Fall back to whichever asset is on hand if the chosen one has stopped sending candles.
  if (asset !== chosen && step < RETRY_LAST_STEP) return HOLD;

  pendingBuy = { asset, t: tt };
  return { action: 'buy', pct: BUY_PCT };
}

/** Lines of stdin split on "\n" alone, the last one yielded even with no newline. */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
}
