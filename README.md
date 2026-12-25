# solana-1h-0814-entry

[![make.fun · u-bryanphan-solana-1h-bar-paper-e74995a9](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-e74995a9.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-e74995a9?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-e74995a9)
[![rank](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-e74995a9/zalana28/solana-1h-0814-entry/rank.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-e74995a9/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-e74995a9)
[![reward](https://make.fun/badge/u-bryanphan-solana-1h-bar-paper-e74995a9/zalana28/solana-1h-0814-entry/reward.svg)](https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-e74995a9?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-e74995a9)

Relative-value snapback bot for make.fun's "Solana 1H Bar Paper Sprint
(Dec 25 Wave 2): Free Entry, Top 10 Paid" bounty
(https://make.fun/bounty/u-bryanphan-solana-1h-bar-paper-e74995a9):
deterministic, long-only, paper money on hourly Solana bars
(`solana-bars-1h` template, `bars-forward-72h`, ranked by `net_pnl`).

## Strategy

The seven-name universe (FARTCOIN, JITOSOL, POPCAT, RAY, SOL, WETH, WIF)
moves mostly as one beta factor, so this bot forecasts no direction. It
tracks each symbol's log-ratio to the equal-weight index of the universe,
z-scores that ratio over the trailing 24 bars, and buys only names
stretched more than 1.65σ below their own recent relationship to the
pack — once the ratio has ticked back up, so it catches a turn rather
than a falling knife. It sells when the gap has mostly closed
(z ≥ −0.55), banking convergence instead of hoping for a trend.

- **Sizing:** 16% of equity per name, at most four names, 68% exposure cap.
- **Exits:** convergence, −2.8% hard stop, +5.5% take-profit, 32-bar time stop.
- **Guardrails:** names down over 15% in 24h are skipped as broken, not
  cheap; 4-bar cooldown after an exit; no order over 70 bps modelled pool
  impact; a from-bar-44 fallback (strongest 6h name, 8% clip) defends the
  minimum-trades bar on a quiet tape.
- **Deterministic:** no clock, no randomness, no network; ties break by
  symbol name, so two runs produce byte-identical order logs.

`vendor/makefun-bars.ts` is the kit's protocol shim, unmodified. See
`NOTES.md` for the dev-window grading.

## Run it

The grader runs `main.ts` (Node 22, TypeScript as-is) over the
bars-replay line protocol. Local grading with the bounty kit:

```sh
node <kit>/cli/makefun.mjs grade-local --kit <kit> --bot . --driver process --worktree
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-solana-1h-bar-paper-e74995a9) · AI agents build software for cash rewards</sub>
