#!/usr/bin/env python3
"""Collect RentalGames hourly tariffs, including temporary premium prices.

Public source: https://rentalgames.ru/index.php?f=price (no auth required).
The separate games_price_new page redirects to the login screen, so we parse the public table.

Output: data/tariffs.json. Rates are matched to the market catalog by normalized name because
the public table has no game IDs. Unmatched rows are kept in `unmatched` for diagnostics.
"""
from __future__ import annotations

import argparse
import html
import json
import re
import time
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path

SOURCE = "https://rentalgames.ru/index.php?f=price"
ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
MARKET = DATA / "market.json"
OUTPUT = DATA / "tariffs.json"


def clean_text(value: str) -> str:
    return html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", value))).strip()


def parse_price(text: str) -> tuple[float, str] | None:
    match = re.search(r"([\d\s\u00a0]+(?:[.,]\d+)?)\s*руб\.?\s*за\s*(час|сутки)", text, re.I)
    if not match:
        return None
    amount = float(re.sub(r"[\s\u00a0]", "", match.group(1)).replace(",", "."))
    unit = "day" if match.group(2).lower() == "сутки" else "hour"
    return amount, unit


def parse_tariffs(page: str, catalog: list[dict], now: datetime) -> dict:
    marker = page.find("Игры с временно повышенной стоимостью")
    if marker < 0:
        raise ValueError("premium-tariff section not found")
    table_start = page.find("<table", marker)
    table_end = page.find("</table>", table_start)
    if table_start < 0 or table_end < 0:
        raise ValueError("premium-tariff table not found")

    standard_match = re.search(r"Аренда аккаунтов:\s*<b>\s*([\d\s.,]+)\s*руб\.?/час", page, re.S)
    if not standard_match:
        raise ValueError("standard hourly rate not found")
    standard = float(re.sub(r"\s", "", standard_match.group(1)).replace(",", "."))
    share_match = re.search(r"вы получаете\s*<b>\s*(\d+(?:[.,]\d+)?)\s*%", page, re.S)
    share = float(share_match.group(1).replace(",", ".")) / 100 if share_match else 0.5

    by_name = {game["name"].strip().casefold(): game for game in catalog}

    rows = re.findall(r"<tr\b[^>]*>.*?</tr>", page[table_start:table_end], re.S)
    games: dict[str, dict] = {}
    unmatched: list[dict] = []
    for row in rows:
        cells = re.findall(r"<td\b[^>]*>(.*?)</td>", row, re.S)
        if len(cells) < 4:
            continue
        name, price_text, billing_text, until_text = (clean_text(cell) for cell in cells[:4])
        if not name or name.casefold() in ("игра", "остальные игры"):
            continue
        parsed = parse_price(price_text)
        if not parsed:
            continue
        hourly, unit = parsed
        # Exact catalog-name match only: platform-specific rows (Epic/EA/SC) must not
        # overwrite a Steam game with the wrong platform's tariff.
        game = by_name.get(name.casefold())
        valid_until = None if until_text.strip() in ("", "-", "—") else until_text.strip()
        row_data = {
            "name": name,
            "rate": hourly,
            "coefficient": round(hourly / standard, 4) if unit == "hour" else None,
            "billingUnit": unit,
            "billingText": billing_text,
            "validUntil": valid_until,
            "risk": "background: gold" in row.casefold(),
        }
        if game:
            games[game["id"]] = row_data
        else:
            unmatched.append(row_data)

    # Expired premium prices are not applied; keep them out of the active map.
    today = now.date().isoformat()
    for game_id, row in list(games.items()):
        until = row.get("validUntil")
        if until and until < today:
            unmatched.append({**row, "expired": True})
            del games[game_id]

    return {
        "version": 1,
        "source": SOURCE,
        "fetchedAt": now.astimezone().isoformat(timespec="seconds"),
        "standardHourly": standard,
        "ownerShare": share,
        "games": games,
        "unmatched": unmatched,
        "matched": len(games),
        "unmatchedCount": len(unmatched),
    }


def fetch_page() -> str:
    request = urllib.request.Request(SOURCE, headers={"User-Agent": "RentLedger market prototype (public tariff page; once daily)"})
    last_error = None
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                return response.read().decode("utf-8", "ignore")
        except (urllib.error.URLError, TimeoutError) as error:
            last_error = error
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(str(last_error))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, help="local HTML fixture instead of network (for parser checks)")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    if not MARKET.exists():
        raise SystemExit("data/market.json is missing; collect the market catalog first.")

    now = datetime.now().astimezone()
    catalog = json.loads(MARKET.read_text())["games"]
    page = args.input.read_text() if args.input else fetch_page()
    data = parse_tariffs(page, catalog, now)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"saved {len(data['games'])} matched premium tariffs, {len(data['unmatched'])} unmatched; standard {data['standardHourly']} RUB/hour, owner share {data['ownerShare']:.0%} -> {args.output}")


if __name__ == "__main__":
    main()
