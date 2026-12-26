# Priceboard + PriceGuard

PriceGuard built **into** Abhishek Verma's existing Priceboard app — not a
separate demo. Priceboard spots price gaps; PriceGuard decides what
automation may do about them.

## What was added

A new **Guardrails** workspace in the sidebar (with a live badge counting
proposed price matches), computed from the currently open Priceboard snapshot
and filters:

- **MATCH PRICE** — comparable offer, within discount cap, margin floor and
  daily budget. Still needs a human **Approve** click; approvals are recorded
  in an audit log (`localStorage: priceguard.approvals.v1`).
- **BLOCKED BY GUARDRAIL** — automation wanted to act; a guardrail stopped it
  (discount cap, margin floor, or budget exhausted). Reported with reasons,
  never silently dropped. Budget is allocated to the largest gaps first.
- **REVIEW MATCH** — questionable observations (size mismatch, stale capture,
  possible bundle…) go to a human. They never drive a price change.
- **FIX OWN DATA** — conflicting own prices suppress the gap until corrected.
- **HOLD / NO DATA** — already cheaper, or no comparable price (left blank,
  never treated as zero).
- **Neighbourhood parity** — same item drifting across locations is flagged.
- **Tunable rules** — max discount, margin floor, daily budget cap, assumed
  cost %, parity tolerance; persisted per browser. Decisions export to CSV.

Margin uses an *assumed cost* setting until real cost data is imported —
stated openly in the UI rather than hidden.

## Build

```bash
python3 build.py   # Priceboard-original.html + guardrails.js/.css -> Priceboard-PriceGuard.html
```

`build.py` patches are anchored on exact strings and fail loudly if the
original changes, so the integration can never half-apply. The result is
still a single self-contained HTML file, like the original.

## Files

| File | Purpose |
|---|---|
| `Priceboard-original.html` | The existing app, untouched |
| `guardrails.js` / `guardrails.css` | The PriceGuard layer |
| `build.py` | Anchored patch build |
| `Priceboard-PriceGuard.html` | Built app — open in a browser, click **Guardrails** |

## Real data

`real_data/fetch_open_prices.py` fetches real INR price observations from
Open Prices (Open Food Facts, ODbL licence with attribution) and transforms
them into a Priceboard import CSV. `your_price` is the per-barcode median
observed market price — a benchmark, labelled as such in
`real_data/manifest.json`. Synthetic data remains only as test cases.

### One-click import (in-app)

**Load real INR prices** in the sidebar (or Guardrails header) fetches the
Open Prices INR feed live from the browser (CORS-open API, no key), transforms
it with the median-benchmark rule, dedupes through Priceboard's own import
logic, and lands you in Guardrails. Observations up to a year old import
cleanly; PriceGuard still refuses to propose a match from data over 90 days
old. Attribution: Open Food Facts / Open Prices contributors (ODbL).
