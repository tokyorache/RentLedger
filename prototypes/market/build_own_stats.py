#!/usr/bin/env python3
"""LOCAL-ONLY utility: aggregate a RentLedger backup into per-game real activity.

The prototype ships a test fixture in data/own-stats.json. Do not publish this
utility's output: it contains real minutes/income by game.

Usage: python3 prototypes/market/build_own_stats.py "/path/to/rg-analytics-backup.json"
Only aggregate minutes/income by game are written; accounts and session rows are not copied.
"""
from __future__ import annotations

import argparse
import json
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "data" / "own-stats.json"
RUB_PER_HOUR = 3.5
PERIODS = {"7d": 7, "30d": 30, "90d": 90, "year": 365, "all": None}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("backup", help="rg-analytics-backup.json")
    parser.add_argument("--as-of", help="ISO datetime; default: now")
    args = parser.parse_args()
    backup = json.loads(Path(args.backup).read_text())
    now = datetime.fromisoformat(args.as_of) if args.as_of else datetime.now().astimezone()
    sessions = backup.get("sessions", [])
    periods = {}
    for key, days in PERIODS.items():
        cutoff = now - timedelta(days=days) if days else None
        grouped = defaultdict(lambda: {"minutes": 0.0, "income": 0.0, "sessions": 0})
        for session in sessions:
            started = datetime.fromisoformat(session["startedAt"]).replace(tzinfo=now.tzinfo)
            if cutoff is not None and started < cutoff:
                continue
            game = session.get("game") or "—"
            minutes = float(session.get("duration") or 0)
            row = grouped[game]
            row["minutes"] += minutes
            row["income"] += minutes * RUB_PER_HOUR / 60
            row["sessions"] += 1
        periods[key] = {
            game: {"minutes": round(row["minutes"], 1), "income": round(row["income"], 2), "sessions": row["sessions"]}
            for game, row in grouped.items()
        }
    OUTPUT.write_text(json.dumps({
        "asOf": now.isoformat(timespec="seconds"),
        "source": "RentLedger local backup; aggregates only",
        "tariff": "3,50 ₽/час",
        "periods": periods,
    }, ensure_ascii=False, indent=1) + "\n")
    print("own stats:", {k: sum(v["minutes"] for v in period.values()) for k, period in periods.items()}, "->", OUTPUT)


if __name__ == "__main__":
    main()
