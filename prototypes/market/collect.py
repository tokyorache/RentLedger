#!/usr/bin/env python3
"""Collect a public RentalGames game-supply snapshot into the compact data/market.json.

The file stores the game catalog once and each day as one aligned integer array:
  games:       [{id, name, platform}, ...]
  days:        [{date, counts:[int|null, ...]}, ...]
  avgDurations:[int|null, ...]           # latest snapshot, aligned with games

Same-day runs replace that day's counts. Missing historical values are null.
Prototype only: public page, no tokens, cookies or private account data.
"""
from __future__ import annotations

import argparse
import html
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
from pathlib import Path

SOURCE = "https://rentalgames.ru/index.php?f=rentalgames"
USER_AGENT = "RentLedger market prototype (public catalog; once daily)"
ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
MARKET = DATA / "market.json"


def fetch_page(page: int) -> str:
    url = SOURCE if page == 1 else f"{SOURCE}&page={page}"
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    last_error = None
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=25) as response:
                return response.read().decode("utf-8", "ignore")
        except (urllib.error.URLError, TimeoutError) as error:
            last_error = error
            time.sleep(0.7 * (attempt + 1))
    raise RuntimeError(f"page {page}: {last_error}")


def parse_page(text: str) -> list[dict]:
    rows = text.split('<div class="rg_line">')[1:]
    games = []
    for row in rows:
        title = re.search(r'<span class="game_title">(.*?)</span>', row, re.S)
        if not title:
            continue
        icon = re.search(r'<img[^>]*class="game_icon"[^>]*>', row)
        img_src = re.search(r'src="([^"]+)"', icon.group(0)) if icon else None
        ident = re.search(r'/games/([^/]+)/header\.', img_src.group(1)) if img_src else None
        numbers = re.findall(r'<div class="rg_line_data"[^>]*>\s*(\d+)\s*</div>', row)
        if len(numbers) < 2:
            continue
        name = html.unescape(re.sub(r"\s+", " ", title.group(1)).strip())
        platform = re.search(r'data-platform="([^"]+)"', row)
        games.append({
            "id": ident.group(1) if ident else re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-"),
            "name": name,
            "platform": platform.group(1) if platform else "",
            "accounts": int(numbers[0]),
            "avgDuration": int(numbers[1]),
        })
    return games


def fetch_catalog(max_pages: int, workers: int) -> tuple[list[dict], int]:
    pages: dict[int, list[dict]] = {}
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = {pool.submit(fetch_page, page): page for page in range(1, max_pages + 1)}
        for done, future in enumerate(as_completed(futures), 1):
            page = futures[future]
            try:
                pages[page] = parse_page(future.result())
            except Exception as error:  # keep going: a transient page error should not erase the snapshot
                print(f"page {page}: {error}", file=sys.stderr)
            if done % 20 == 0:
                print(f"fetched {done}/{max_pages} pages", flush=True)

    # Pages after the end of the listing are empty; probe up to --pages and keep the last non-empty page.
    last = max((page for page, games in pages.items() if games), default=0)
    ordered, seen = [], set()
    for page in range(1, last + 1):
        for game in pages.get(page, []):
            if game["id"] not in seen:
                seen.add(game["id"])
                ordered.append(game)
    print(f"catalog: {len(ordered)} games across {last} pages", flush=True)
    return ordered, last


def fill_missing_by_search(games: list[dict], catalog: list[dict], limit: int = 25) -> list[dict]:
    """Recover games missed at a page boundary by asking the site's public keyword search."""
    have = {game["id"] for game in games}
    missing = [game for game in catalog if game["id"] not in have]
    for game in missing[:limit]:
        url = SOURCE + "&keyword=" + urllib.parse.quote_plus(game["name"])
        try:
            request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(request, timeout=25) as response:
                found = parse_page(response.read().decode("utf-8", "ignore"))
            hit = next((item for item in found if item["id"] == game["id"]), None)
            if hit:
                games.append(hit)
                print(f"recovered via search: {hit['name']}", flush=True)
        except Exception as error:
            print(f"search fallback failed for {game['name']}: {error}", file=sys.stderr)
    return games


def update_market(games: list[dict], now: datetime, last_page: int) -> tuple[Path, int, int]:
    if MARKET.exists():
        market = json.loads(MARKET.read_text())
    else:
        market = {"version": 1, "source": SOURCE, "games": [], "days": [], "avgDurations": []}
    previous_catalog = market.get("games", [])
    if previous_catalog and len(games) < max(100, len(previous_catalog) * 0.5):
        raise SystemExit(f"Refusing suspicious catalog shrink: {len(games)} games vs {len(previous_catalog)} previously")
    catalog = market.setdefault("games", [])
    index = {game["id"]: i for i, game in enumerate(catalog)}
    for game in games:
        i = index.get(game["id"])
        if i is None:
            index[game["id"]] = len(catalog)
            catalog.append({"id": game["id"], "name": game["name"], "platform": game.get("platform", "")})
        else:
            catalog[i]["name"] = game["name"]
            catalog[i]["platform"] = game.get("platform", "")

    for day in market.get("days", []):
        counts = day.setdefault("counts", [])
        if len(counts) < len(catalog):
            counts.extend([None] * (len(catalog) - len(counts)))
        elif len(counts) > len(catalog):
            del counts[len(catalog):]

    counts = [None] * len(catalog)
    avg = [None] * len(catalog)
    for game in games:
        i = index[game["id"]]
        counts[i] = game["accounts"]
        avg[i] = game["avgDuration"]

    today = now.date().isoformat()
    day = next((d for d in market.get("days", []) if d["date"] == today), None)
    if day is None:
        market.setdefault("days", []).append({"date": today, "counts": counts})
    else:
        day["counts"] = counts
    market["days"].sort(key=lambda d: d["date"])
    market["avgDurations"] = avg
    market["updatedAt"] = now.isoformat(timespec="seconds")
    market["lastPage"] = last_page
    market["source"] = SOURCE
    market["version"] = 1
    DATA.mkdir(parents=True, exist_ok=True)
    MARKET.write_text(json.dumps(market, ensure_ascii=False, separators=(",", ":")) + "\n")
    return MARKET, len(market["days"]), len(catalog)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--pages", type=int, default=160, help="maximum number of catalog pages to probe")
    parser.add_argument("--workers", type=int, default=4, help="parallel page requests")
    args = parser.parse_args()

    started = time.time()
    games, last_page = fetch_catalog(args.pages, args.workers)
    if not games:
        raise SystemExit("No games parsed; snapshot not written.")
    if MARKET.exists():
        catalog = json.loads(MARKET.read_text()).get("games", [])
        games = fill_missing_by_search(games, catalog)
    now = datetime.now().astimezone()
    path, days, total_games = update_market(games, now, last_page)
    print(f"saved {now.date().isoformat()}: {len(games)} current observations / {total_games} catalog games / {days} days in {time.time() - started:.1f}s -> {path}")


if __name__ == "__main__":
    main()
