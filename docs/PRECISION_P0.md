# MAESTRO / KalMargin P0 — precision import candidate
Base: 04b4741151d1801301ef7b436a27f4110bfc37ba
Version: 0.3.18 candidate.
Evidence: v0.3.17 rejects numeric floating tails in price, quantity, source margin (synthetic reproduction). Original incident workbook not available; exact root cause not verified.
Policy: strict BigInt core and 15/20/5% floors, RUB, whole-ruble +1 unchanged. Numeric cell tails bounded to 1e-8 absolute, true excess financial precision and text remain blocking. Source margin is a reference percentage and may be rounded to six decimals; existing 0.01 pp validation remains. Diagnostics show field/row, outer error stage. No production release before CI and owner UAT.
Four targeted regression cases passed in isolated JS harness; Node test, browser, real incident and production acceptance still pending.

CI first pass: lint PASS, 45/46 unit tests; compatibility regression (valid qty/percent type changed) fixed in follow-up commit. Added browser regression for normal and standalone entries, auto download and clipboard. CI rerun required.

RC2 full CI: lint, 46/46 unit, reproducible build PASS; browser 35 passed, 3 failed only on old version assertions (0.3.17), 3 private workbook scenarios skipped. Both new P0 browser tests passed. RC3 updates only stale version assertions and reruns full CI. Owner explicitly authorized production release after tests on 2026-12-11.
