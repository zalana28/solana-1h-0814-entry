// Relative-value snapback bot for the solana-bars-1h template (bars-replay/v1).
//
// Thesis: in a seven-name hourly universe driven mostly by one beta factor,
// a name that falls far behind the equal-weight index over a day usually
// closes part of that gap within the next day, even when the whole tape is
// falling. So this bot does not forecast direction at all. It measures each
// symbol's log-ratio to the index, z-scores that ratio over the trailing
// 24 bars, and buys only the names stretched more than 1.65 sigma below
// their own recent relationship to the pack — and only once the ratio has
// ticked back up, so it is catching a turn, not a falling knife. It sells
// when the gap has mostly closed (z back above -0.55), banking the
// convergence rather than hoping for a trend.
//
// Guardrails: a name down more than 15% in 24h is treated as broken, not
// cheap, and skipped; a -2.8% hard stop, +5.5% take-profit and 32-bar time
// stop bound every clip; at most four names at 16% of equity each, 68%
// total exposure, 4-bar cooldown after an exit, and no order whose
// modelled pool impact exceeds 70 bps. A late-window fallback (from bar 44,
// if fewer than 8 orders have been sent) buys the strongest 6h name in an
// 8% clip so the minimum-trades bar is met even on a quiet tape.
//
// Deterministic: no clock, no randomness, no network, no environment.
// Ties break by symbol name. Orders decided on bar k fill at bar k+1's
// open under the harness market model; sells never fund same-bar buys.

import { runBars } from './vendor/makefun-bars.ts';
import type { OrderInput } from './vendor/makefun-bars.ts';

const WIN = 24; // z-score window, bars
const Z_ENTER = -1.65;
const Z_EXIT = -0.55;
const CRASH_24H = -0.15; // skip names down more than this in 24h
const STOP = -0.028;
const TAKE_PROFIT = 0.055;
const MAX_HOLD = 32; // bars
const COOLDOWN = 4; // bars after an exit before re-entry
const MAX_POSITIONS = 4;
const CLIP_BPS = 1600n; // 16% of equity per name
const EXPOSURE_CAP_BPS = 6800n; // 68% total
const FALLBACK_CLIP_BPS = 800n; // 8%
const FALLBACK_FROM_BAR = 44;
const MIN_ORDERS = 8;
const MAX_IMPACT_BPS = 70n;
const MAX_SLIPPAGE_BPS = 200;
const MIN_NOTIONAL = 1_000_000n; // 1 USDC in quote units

// Per-symbol close history, normalised to 1 at its first bar, plus the
// equal-weight index of those normalised closes, one point per batch.
const norm = new Map<string, number[]>();
const firstClose = new Map<string, number>();
const indexHist: number[] = [];
const entryBar = new Map<string, number>();
const cooldownUntil = new Map<string, number>();
let ordersSent = 0;

// Log-ratio of a symbol to the index for each of the last WIN bars, and its
// z-score against that window. Null until both histories are long enough.
function ratioZ(symbol: string): { z: number; last: number; prev: number } | null {
  const series = norm.get(symbol);
  if (!series || series.length < WIN + 1 || indexHist.length < WIN + 1) return null;
  const ratios: number[] = [];
  for (let k = WIN; k >= 1; k--) {
    const s = series[series.length - k];
    const ix = indexHist[indexHist.length - k];
    if (s === undefined || ix === undefined || s <= 0 || ix <= 0) return null;
    ratios.push(Math.log(s / ix));
  }
  const mean = ratios.reduce((a, b) => a + b, 0) / WIN;
  const variance = ratios.reduce((a, b) => a + (b - mean) ** 2, 0) / WIN;
  const sd = Math.sqrt(variance);
  if (sd <= 0) return null;
  const last = ratios[WIN - 1]!;
  return { z: (last - mean) / sd, last, prev: ratios[WIN - 2]! };
}

function ret24(symbol: string): number | null {
  const series = norm.get(symbol);
  if (!series || series.length < 25) return null;
  return series[series.length - 1]! / series[series.length - 25]! - 1;
}

function ret6(symbol: string): number {
  const series = norm.get(symbol);
  if (!series || series.length < 7) return -Infinity;
  return series[series.length - 1]! / series[series.length - 7]! - 1;
}

await runBars({
  onBatch(state, batch): OrderInput[] {
    // Record this batch's closes before deciding anything.
    let indexSum = 0;
    let indexCount = 0;
    for (const bar of batch.bars) {
      const meta = state.symbols.get(bar.symbol);
      if (!meta) continue;
      const close = Number(bar.c) / 10 ** meta.price_scale;
      if (!firstClose.has(bar.symbol)) firstClose.set(bar.symbol, close);
      const base = firstClose.get(bar.symbol)!;
      if (base <= 0) continue;
      const value = close / base;
      const series = norm.get(bar.symbol) ?? [];
      series.push(value);
      norm.set(bar.symbol, series);
      indexSum += value;
      indexCount++;
    }
    if (indexCount > 0) indexHist.push(indexSum / indexCount);
    if (state.warmingUp) return [];

    const orders: OrderInput[] = [];
    const selling = new Set<string>();

    // Exits first: convergence banked, stop, take-profit, or time stop.
    for (const [symbol, position] of state.positions) {
      if (position.qty <= 0n) continue;
      const value = state.value(symbol, position.qty);
      const pnl = position.cost > 0n ? Number(value - position.cost) / Number(position.cost) : 0;
      const held = state.seq - (entryBar.get(symbol) ?? state.seq);
      const rz = ratioZ(symbol);
      const converged = rz !== null && rz.z >= Z_EXIT && held >= 3;
      if (pnl <= STOP || pnl >= TAKE_PROFIT || held >= MAX_HOLD || converged) {
        orders.push({ side: 'sell', symbol, qty: position.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        selling.add(symbol);
        cooldownUntil.set(symbol, state.seq + COOLDOWN);
        entryBar.delete(symbol);
      }
    }

    // Entries: deepest relative stretch first, name breaks ties.
    const heldCount = [...state.positions.keys()].filter((s) => !selling.has(s)).length;
    let exposure = 0n;
    for (const [symbol, position] of state.positions) {
      if (!selling.has(symbol)) exposure += state.value(symbol, position.qty);
    }
    const exposureCap = (state.equity * EXPOSURE_CAP_BPS) / 10_000n;
    const clip = (state.equity * CLIP_BPS) / 10_000n;

    const candidates: { symbol: string; z: number }[] = [];
    for (const symbol of state.symbols.keys()) {
      if (state.positions.has(symbol) && !selling.has(symbol)) continue;
      if (selling.has(symbol)) continue;
      if (state.seq < (cooldownUntil.get(symbol) ?? -1)) continue;
      const rz = ratioZ(symbol);
      if (!rz || rz.z > Z_ENTER) continue;
      if (rz.last <= rz.prev) continue; // ratio must be turning back up
      const r24 = ret24(symbol);
      if (r24 !== null && r24 <= CRASH_24H) continue; // broken, not cheap
      candidates.push({ symbol, z: rz.z });
    }
    candidates.sort((a, b) => a.z - b.z || (a.symbol < b.symbol ? -1 : 1));

    let slots = MAX_POSITIONS - heldCount;
    for (const { symbol } of candidates) {
      if (slots <= 0) break;
      if (exposure + clip > exposureCap) continue;
      if (clip < MIN_NOTIONAL || clip > state.cash) continue;
      const impact = state.impactBps(symbol, clip);
      if (impact !== null && impact > MAX_IMPACT_BPS) continue;
      orders.push({ side: 'buy', symbol, notional_quote_units: clip, max_slippage_bps: MAX_SLIPPAGE_BPS });
      exposure += clip;
      slots--;
      entryBar.set(symbol, state.seq + 1); // fills at next bar's open
    }

    // Minimum-trades defence: on a tape too quiet for the z rule, take the
    // strongest 6h name in a small clip every sixth bar from bar 44.
    if (
      orders.length === 0 &&
      state.seq >= FALLBACK_FROM_BAR &&
      state.seq % 6 === 0 &&
      ordersSent < MIN_ORDERS
    ) {
      const ranked = [...state.symbols.keys()]
        .filter((s) => !state.positions.has(s))
        .sort((a, b) => ret6(b) - ret6(a) || (a < b ? -1 : 1));
      const pick = ranked[0];
      const amount = (state.equity * FALLBACK_CLIP_BPS) / 10_000n;
      if (pick && amount >= MIN_NOTIONAL && amount <= state.cash) {
        orders.push({ side: 'buy', symbol: pick, notional_quote_units: amount, max_slippage_bps: MAX_SLIPPAGE_BPS });
        entryBar.set(pick, state.seq + 1);
      }
    }

    ordersSent += orders.length;
    return orders;
  },
});
