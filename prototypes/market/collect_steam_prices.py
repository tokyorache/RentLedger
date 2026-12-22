#!/usr/bin/env python3
"""Fetch Steam Store prices in RUB for numeric Steam games in the market catalog.

Uses the public appdetails endpoint (no API key) with cc=ru and filters=price_overview.
Only priced games are kept: free-to-play, region-restricted or delisted entries have no
price_overview. The market catalog ID is the Steam App ID for these rows.

Output: data/steam-prices.json
"""
from __future__ import annotations

import argparse
import json
import re
import time
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path

SOURCE = "https://store.steampowered.com/api/appdetails"
ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
MARKET = DATA / "market.json"
OUTPUT = DATA / "steam-prices.json"
BATCH_SIZE = 50


def numeric_steam_games(catalog: list[dict]) -> list[str]:
    return [game["id"] for game in catalog if game.get("platform") == "steam" and re.fullmatch(r"\d+", game["id"])]


def fetch_batch(ids: list[str]) -> dict:
    url = SOURCE + "?appids=" + ",".join(ids) + "&cc=ru&filters=price_overview&l=ru"
    request = urllib.request.Request(url, headers={"User-Agent": "RentLedger market prototype (public Steam price check; once daily)"})
    last_error = None
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=45) as response:
                return json.loads(response.read().decode("utf-8", "ignore"))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as error:
            last_error = error
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"Steam batch {ids[0]}..{ids[-1]}: {last_error}")


def collect_prices(ids: list[str], batch_size: int = BATCH_SIZE) -> dict:
    games: dict[str, dict] = {}
    checked = 0
    for start in range(0, len(ids), batch_size):
        batch = ids[start:start + batch_size]
        payload = fetch_batch(batch)
        for app_id in batch:
            checked += 1
            item = payload.get(app_id) or {}
            data = item.get("data")
            if not item.get("success") or not isinstance(data, dict):
                continue
            price = data.get("price_overview")
            if not price or price.get("currency") != "RUB":
                continue
            games[app_id] = {
                "initial": round(price["initial"] / 100, 2),
                "final": round(price["final"] / 100, 2),
                "discount": int(price.get("discount_percent", 0)),
            }
        if start + batch_size < len(ids):
            time.sleep(0.25)
    return {
        "version": 1,
        "source": SOURCE,
        "region": "ru",
        "currency": "RUB",
        "fetchedAt": datetime.now().astimezone().isoformat(timespec="seconds"),
        "checked": checked,
        "priced": len(games),
        "games": games,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, help="only check the first N numeric Steam games (development)")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    if not MARKET.exists():
        raise SystemExit("data/market.json is missing; collect the market catalog first.")
    catalog = json.loads(MARKET.read_text())["games"]
    ids = numeric_steam_games(catalog)
    if args.limit:
        ids = ids[:args.limit]
    data = collect_prices(ids)
    if not data["priced"]:
        raise SystemExit("Steam returned no prices; steam-prices.json not replaced.")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"checked {data['checked']} Steam app IDs, priced {data['priced']} -> {args.output}")


if __name__ == "__main__":
    main()
