# Notes — solana-1h-0814

Bounty: `u-bryanphan-solana-1h-bar-paper-e74995a9` (Solana 1H Bar Paper
Sprint, Dec 25 Wave 2), deadline 2026-12-27T00:00Z, pot $2.01, top 10
paid, free entry. Template `solana-bars-1h`, harness `bars-replay/v1`,
final window 72 hourly bars, ranked by net PnL; guardrails are at least
8 trades and max drawdown at most 25%, and a prize needs net PnL above
the buy-and-hold baseline on the final window.

## Design choices

- Relative value, not direction and not plain oversold: each symbol's
  log-ratio to the equal-weight index is z-scored over 24 bars. Entry
  needs z < −1.65 AND the ratio ticking back up; exit at z ≥ −0.55. A
  name can be falling with the whole tape and still be a buy if it has
  fallen too far behind the pack; a name at an absolute low that is in
  line with the pack is not.
- The 24-bar window is a deliberate fit to the 72-bar final: signals can
  start on bar 24, leaving two days to trade. Longer windows tested
  worse on dev and would leave less of the final usable.
- Broken-name guard: down more than 15% in 24h is skipped even if the
  ratio is stretched — that is idiosyncratic damage, not beta lag.
- Flat 16% clips, max four names, 68% cap: the edge, if any, is in
  breadth of small convergences, and pool impact on the thinner names
  punishes bigger clips (orders over 70 bps modelled impact are refused
  by the bot itself).
- Exits bank convergence early (−0.55σ) rather than waiting for z = 0;
  on dev that choice was worth more than a wider take-profit. −2.8%
  stop, +5.5% take-profit, 32-bar time stop, 4-bar cooldown.
- Minimum-trades defence from bar 44 (strongest 6h name, 8% clip, every
  sixth bar) if fewer than 8 orders have been sent; it did not trigger
  on dev. Deterministic, ties by symbol name; `vendor/makefun-bars.ts`
  is the kit SDK, unmodified.

## Dev-window result (kit grade-local, process driver, 2026-12-25)

Dev window is a broad selloff (136 bars; every symbol down 3–14%).

| Bot | Net PnL (USDC) | Max DD | Trades |
| --- | ---: | ---: | ---: |
| This entry | +154.94 | 1.29% | 26 |
| Buy-and-hold baseline | −869.34 | 10.92% | 7 |

Guardrails compliant (26 ≥ 8 trades, 1.29% ≤ 25% drawdown), 0 rejected
orders, win rate 0.54, fees $42.35, all 7 symbols traded. Margin over
buy-and-hold on dev: +1,024.28 USDC. Two consecutive grade-local runs
produced the identical action-log sha256
(`88cfd81ad02eb1c45b1beb4126064f8418823616220b107e27a1af48df2f031e`),
and the grader's own L1 regrade reproduced. Caveat: dev is a falling,
dispersed tape — exactly what relative-value snapback is built for. In a
clean one-way rally the bot holds less beta than buy-and-hold and can
lag it; the 68% cap and convergence exits accept that asymmetry in
exchange for not bleeding with the baseline when the tape falls.
