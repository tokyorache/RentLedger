#!/usr/bin/env python3
"""Fetch Steam Store prices for numeric Steam games in the market catalog.

First asks the RU store (cc=ru). For games without a RU price it falls back to the KZ store
(cc=kz) and converts KZT to RUB at the official CBR daily rate. Only explicitly returned
price_overview values are kept. Games still without a price get an ``unpriced`` reason code:
unavailable (Steam does not return the app in RU/KZ) or no_price (the app exists but has no
price_overview). The market catalog ID is the Steam App ID for these rows.

Output: data/steam-prices.json
"""
from __future__ import annotations

import argparse
import json
import re
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime
from pathlib import Path

SOURCE = "https://store.steampowered.com/api/appdetails"
CBR_SOURCE = "https://www.cbr.ru/scripts/XML_daily.asp"
ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
MARKET = DATA / "market.json"
OUTPUT = DATA / "steam-prices.json"
BATCH_SIZE = 50


def numeric_steam_games(catalog: list[dict]) -> list[str]:
    return [game["id"] for game in catalog if game.get("platform") == "steam" and re.fullmatch(r"\d+", game["id"])]


def fetch_batch(ids: list[str], cc: str, filters: str = "price_overview") -> dict:
    url = SOURCE + "?appids=" + ",".join(ids) + f"&cc={cc}&filters={filters}&l=ru"
    request = urllib.request.Request(url, headers={"User-Agent": "RentLedger market prototype (public Steam price check; once daily)"})
    last_error = None
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=45) as response:
                return json.loads(response.read().decode("utf-8", "ignore"))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as error:
            last_error = error
            if isinstance(error, urllib.error.HTTPError) and error.code == 429:
                time.sleep((5, 15, 30)[min(attempt, 2)])
            else:
                time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"Steam batch {ids[0]}..{ids[-1]} ({cc}): {last_error}")


def collect_region(ids: list[str], cc: str, currency: str, batch_size: int = BATCH_SIZE) -> tuple[dict[str, dict], dict[str, str]]:
    games: dict[str, dict] = {}
    statuses: dict[str, str] = {}
    for start in range(0, len(ids), batch_size):
        batch = ids[start:start + batch_size]
        payload = fetch_batch(batch, cc)
        for app_id in batch:
            item = payload.get(app_id) or {}
            data = item.get("data")
            if not item.get("success"):
                statuses[app_id] = "unavailable"
                continue
            if not isinstance(data, dict):
                # Steam answers success=true with an empty list for free-to-play apps.
                statuses[app_id] = "available"
                continue
            price = data.get("price_overview")
            if not price or price.get("currency") != currency:
                statuses[app_id] = "available"
                continue
            games[app_id] = {
                "initial": round(price["initial"] / 100, 2),
                "final": round(price["final"] / 100, 2),
                "discount": int(price.get("discount_percent", 0)),
                "currency": currency,
                "region": cc,
            }
            statuses[app_id] = "price"
        if start + batch_size < len(ids):
            time.sleep(0.25)
    return games, statuses


def classify_unpriced(ids: list[str], ru_status: dict[str, str], kz_status: dict[str, str]) -> dict[str, str]:
    reasons: dict[str, str] = {}
    for app_id in ids:
        if ru_status.get(app_id) == 'available' or kz_status.get(app_id) == 'available':
            reasons[app_id] = 'no_price'
        else:
            reasons[app_id] = 'unavailable'
    return reasons


def fetch_kzt_rate() -> dict:
    request = urllib.request.Request(CBR_SOURCE, headers={"User-Agent": "RentLedger market prototype (CBR daily rate)"})
    last_error = None
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                root = ET.fromstring(response.read().decode("windows-1251", "ignore"))
            valute = next(item for item in root.findall("Valute") if (item.findtext("CharCode") or "").strip() == "KZT")
            nominal = float((valute.findtext("Nominal") or "1").replace(",", "."))
            value = float((valute.findtext("Value") or "0").replace(",", "."))
            if nominal <= 0 or value <= 0:
                raise ValueError("invalid KZT rate")
            return {
                "from": "KZT",
                "to": "RUB",
                "nominal": nominal,
                "value": value,
                "rate": round(value / nominal, 8),
                "date": root.attrib.get("Date", ""),
                "source": CBR_SOURCE,
            }
        except (urllib.error.URLError, TimeoutError, ValueError, ET.ParseError) as error:
            last_error = error
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"CBR KZT rate: {last_error}")


def convert_kz_prices(games: dict[str, dict], exchange: dict) -> None:
    rate = float(exchange["rate"])
    for row in games.values():
        row["initialRub"] = round(row["initial"] * rate, 2)
        row["finalRub"] = round(row["final"] * rate, 2)


def collect_prices(ids: list[str], batch_size: int = BATCH_SIZE) -> dict:
    ru_games, ru_status = collect_region(ids, "ru", "RUB", batch_size)
    missing = [app_id for app_id in ids if app_id not in ru_games]
    kz_games, kz_status = collect_region(missing, "kz", "KZT", batch_size) if missing else ({}, {})
    exchange = fetch_kzt_rate() if kz_games else None
    if exchange:
        convert_kz_prices(kz_games, exchange)
    games = {**ru_games, **kz_games}
    still_missing = [app_id for app_id in ids if app_id not in games]
    unpriced = classify_unpriced(still_missing, ru_status, kz_status)
    return {
        "version": 3,
        "source": SOURCE,
        "displayCurrency": "RUB",
        "fetchedAt": datetime.now().astimezone().isoformat(timespec="seconds"),
        "checked": len(ids),
        "priced": len(games),
        "regions": {"ru": len(ru_games), "kz": len(kz_games)},
        "exchange": exchange,
        "games": games,
        "unpriced": unpriced,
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
    print(f"checked {data['checked']} Steam app IDs, priced {data['priced']} (RU {data['regions']['ru']}, KZ {data['regions']['kz']}, KZT->RUB {data['exchange']['rate'] if data['exchange'] else 'n/a'}) -> {args.output}")


if __name__ == "__main__":
    main()
