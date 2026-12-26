"""Fetch REAL price observations from Open Prices (Open Food Facts).

Source: https://prices.openfoodfacts.org/api/v1/prices
Licence: Open Database License (ODbL) — attribution to Open Food Facts /
Open Prices contributors required; share-alike for derivative databases.
No API key for reads. We send a descriptive User-Agent and page politely.

Transform to a Priceboard import CSV. Honesty note: Open Prices has store
observations, not "our" prices, so `your_price` is the product's median
observed market price across stores — a benchmark, labelled as such in the
manifest. Guardrails decisions are therefore "vs market median", which is
exactly how a category team without its own feed would start.
"""
from __future__ import annotations

import csv
import hashlib
import json
import statistics
import time
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).parent
API = "https://prices.openfoodfacts.org/api/v1/prices"
UA = "PriceGuard-Portfolio/0.1 (educational project; Open Prices ODbL attribution)"


def fetch(currency: str = "INR", page_size: int = 100) -> list[dict]:
    items, page = [], 1
    while True:
        url = f"{API}?size={page_size}&page={page}&currency={currency}&order_by=-date"
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=30) as r:
            data = json.load(r)
        items.extend(data["items"])
        print(f"page {page}/{data['pages']}  total so far {len(items)}/{data['total']}")
        if page >= data["pages"]:
            return items
        page += 1
        time.sleep(0.5)  # polite paging


def clean_category(tags: list[str]) -> str:
    en = [t[3:].replace("-", " ").title() for t in tags if t.startswith("en:")]
    return en[-1] if en else "Grocery"


def transform(items: list[dict]) -> tuple[list[dict], dict]:
    by_code: dict[str, list[dict]] = defaultdict(list)
    for it in items:
        code = (it.get("product") or {}).get("code")
        if code and it.get("price"):
            by_code[code].append(it)
    medians = {code: statistics.median(i["price"] for i in rows)
               for code, rows in by_code.items()}

    rows, skipped = [], 0
    for it in items:
        p, loc = it.get("product") or {}, it.get("location") or {}
        name = (p.get("product_name") or "").strip()
        if not name or not it.get("price") or not p.get("code"):
            skipped += 1
            continue
        qty = (p.get("quantity") or "").strip()
        item_name = f"{name} {qty}".strip()
        store = loc.get("osm_brand") or loc.get("osm_name") or "Unknown store"
        rows.append({
            "your_item": item_name,
            "your_price": medians[p["code"]],          # market median benchmark
            "competitor": store,
            "competitor_price": it["price"],
            "location": loc.get("osm_address_city") or loc.get("osm_address_country") or "India",
            "competitor_item": item_name,
            "observed_at": (it.get("date") or "") + "T12:00",
            "category": clean_category(p.get("categories_tags") or []),
            "competitor_store": store,
            "channel": "Offline",
            "competitor_mrp": it.get("price_without_discount") or "",
            "availability": "in_stock",
            "units_sold": "",
            "_barcode": p["code"],
            "_proof_type": (it.get("proof") or {}).get("type") or "",
        })
    stats = {"fetched": len(items), "usable_rows": len(rows), "skipped_no_name_or_price": skipped,
             "distinct_products": len(by_code),
             "products_with_2plus_observations": sum(1 for v in by_code.values() if len(v) >= 2),
             "date_range": [min(r["observed_at"][:10] for r in rows),
                            max(r["observed_at"][:10] for r in rows)]}
    return rows, stats


def main() -> None:
    items = fetch("INR")
    raw = json.dumps(items).encode()
    (HERE / "open_prices_inr_raw.json").write_bytes(raw)
    rows, stats = transform(items)
    fields = [k for k in rows[0] if not k.startswith("_")]
    with (HERE / "priceboard_real_inr_import.csv").open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
        w.writeheader(); w.writerows(rows)
    manifest = {
        "source": "Open Prices by Open Food Facts",
        "api": API + "?currency=INR",
        "licence": "Open Database License (ODbL); attribution: Open Food Facts / Open Prices contributors",
        "fetched_at_utc": datetime.now(timezone.utc).isoformat(),
        "raw_sha256": hashlib.sha256(raw).hexdigest(),
        "benchmark_note": "your_price = median observed market price per barcode (benchmark, not an own-store price)",
        **stats,
    }
    (HERE / "manifest.json").write_text(json.dumps(manifest, indent=2))
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
