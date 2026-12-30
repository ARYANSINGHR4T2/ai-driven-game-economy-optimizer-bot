"""Portable event format shared by the browser, FastAPI and Zeronom."""
import csv
import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal
from io import StringIO
from statistics import fmean, median, pstdev

import pandas as pd

COLUMNS = "timestamp,player,type,amount,counterparty,item,quantity,label".split(",")
NAME = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_ .:@-]{0,47}")
STAMP = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,3})?Z")
LIMIT = 12 * 1024**2


@dataclass(frozen=True, slots=True)
class Event:
    at: datetime
    player: str
    kind: str
    cents: int
    recipient: str = ""
    item: str = ""
    quantity: int = 0
    label: str = ""


def read_csv(data: bytes) -> list[Event]:
    if len(data) > LIMIT:
        raise ValueError("File is larger than 12 MB")
    reader = csv.reader(StringIO(data.decode("utf-8-sig")), strict=True)
    header = [x.strip().lower() for x in next(reader, [])]
    if len(header) != len(set(header)) or not set(COLUMNS[:4]) <= set(header) <= set(COLUMNS):
        raise ValueError("Check the ledger column names")
    events, labels, accounts, items = [], {}, set(), set()
    for row in reader:
        if not row:
            continue
        error = f"Check the event on CSV line {reader.line_num}"
        if len(row) != len(header) or len(events) >= 125000:
            raise ValueError(error)
        fields = dict(zip(header, (x.strip() for x in row)))
        stamp, player, kind, amount, to, item, qty, label = (fields.get(k, "") for k in COLUMNS)
        if not STAMP.fullmatch(stamp) or not NAME.fullmatch(player) or (item and not NAME.fullmatch(item)):
            raise ValueError(error)
        if not re.fullmatch(r"[0-9]{1,7}(\.[0-9]{1,2})?", amount) or Decimal(amount) <= 0:
            raise ValueError(error)
        if kind in ("transfer", "trade"):
            if not NAME.fullmatch(to) or to == player:
                raise ValueError(error)
            accounts.add(to)
        elif kind not in ("earn", "spend") or to:
            raise ValueError(error)
        if kind == "trade":
            if not item or not re.fullmatch("[1-9][0-9]{0,5}", qty):
                raise ValueError(error)
            items.add(item)
        elif qty:
            raise ValueError(error)
        accounts.add(player)
        if len(accounts) > 5000 or len(items) > 100:
            raise ValueError("Limit of 5,000 accounts and 100 traded items")
        if label and (label not in ("1", "0") or labels.setdefault(player, label) != label):
            raise ValueError(error)
        at = datetime.fromisoformat(stamp[:-1])
        events.append(Event(at, player, kind, int(Decimal(amount)*100), to, item, int(qty or 0), label))
    if not events:
        raise ValueError("Empty ledger")
    return sorted(events, key=lambda event: event.at)


def player_frame(events: list[Event], days: int = 14) -> pd.DataFrame:
    """Use observed UTC days, including the final date. Labels are never features."""
    if not events:
        return pd.DataFrame()
    last = max(e.at.date() for e in events)
    by_player = defaultdict(list)
    credits, feeders, labels = Counter(), defaultdict(list), {}
    for event in events:
        if event.label:
            labels[event.player] = event.label
        if (last - event.at.date()).days >= days:
            continue
        by_player[event.player].append(event)
        if event.recipient:
            credits[event.recipient] += event.cents
            by_player[event.recipient]
    records = []
    for player, rows in by_player.items():
        hours, gifts, counts = defaultdict(set), Counter(), Counter()
        rewards, partners = [], set()
        earned = spent = trades = 0
        for row in rows:
            hours[row.at.date()].add(row.at.hour)
            if row.kind == "earn":
                rewards.append(row.at)
                earned += row.cents
            else:
                spent += row.cents
            if row.recipient:
                trades += 1
                partners.add(row.recipient)
            if row.kind == "transfer":
                gifts[row.recipient] += row.cents
                counts[row.recipient] += 1
        rewards.sort()
        gaps = [(b-a).total_seconds() for a, b in zip(rewards, rewards[1:])]
        mean = fmean(gaps) if gaps else 0
        variation = pstdev(gaps)/mean if mean else 1.0
        long_days = sum(len(v) >= 19 for v in hours.values())
        top = max(gifts, key=gifts.get, default="")
        sent = sum(gifts.values())
        share = gifts[top]/sent if sent else 0.0
        signals = []
        if long_days >= 2:
            signals.append(f"Activity across 19+ UTC hours on {long_days} days")
        if len(rewards) >= 24 and mean <= 3600 and variation < .12:
            signals.append(f"{len(rewards)} regularly timed rewards")
        if counts[top] >= 4 and share >= .8 and earned and gifts[top] * 2 >= earned:
            signals.append(f"{share:.0%} of gifts to {top} in {counts[top]} payments")
            feeders[top].append(player)
        records.append(dict(
            player_id=player, username=player, label=labels.get(player, ""),
            total_events=len(rows), gold_generated=earned/100, net_gold=(earned+credits[player]-spent)/100,
            trades=trades, unique_counterparties=len(partners), reward_count=len(rewards),
            active_days=len(hours), active_hours=max(map(len, hours.values()), default=0),
            long_days=long_days, gold_sent=sent/100, recipients=len(gifts), top_share=share,
            interval_cv=variation, flags=signals, top_recipient=top, top_gold=gifts[top]/100,
        ))
    for record in records:
        sources = feeders[record["player_id"]]
        record["sources"] = sources
        record["feeders"] = len(sources)
        if len(sources) >= 3:
            record["flags"].append(f"Concentrated transfers from {len(sources)} accounts")
        record["review"] = len(sources) >= 3 or len(record["flags"]) >= 2
    return pd.DataFrame.from_records(records)


def evaluate(frame: pd.DataFrame) -> dict:
    counts = Counter((label, bool(review)) for label, review in zip(frame.label, frame.review) if label)
    tp, fp, fn, tn = (counts[k] for k in [("1", True), ("0", True), ("1", False), ("0", False)])
    n = tp + fp + fn + tn
    return dict(labeled=n, true_positives=tp, false_positives=fp, missed=fn, true_negatives=tn,
                precision=tp/(tp+fp) if tp+fp else None, recall=tp/(tp+fn) if tp+fn else None,
                accuracy=(tp+tn)/n if n else None)


def report(events: list[Event]) -> dict:
    from app.analytics.anomaly import score_players

    issued = removed = volume = 0
    prices = defaultdict(lambda: defaultdict(list))
    last = max(e.at.date() for e in events)
    start = last - timedelta(days=7)
    for event in events:
        if event.kind == "earn":
            issued += event.cents
        elif event.kind == "spend":
            removed += event.cents
        elif event.kind == "trade":
            volume += event.cents
            prices[event.item][event.at.date()].append(event.cents/100/event.quantity)
    changes = {name: median(series[last])/median(series[start])-1 for name, series in prices.items()
               if last in series and start in series}
    scored = score_players(player_frame(events))
    fields = ["username", "flags", "review", "sources", "top_recipient", "top_gold",
              "gold_generated", "net_gold", "anomaly_score"]
    return dict(events=len(events), issued=issued/100, removed=removed/100, net=(issued-removed)/100,
                trade_volume=volume/100, price_changes=changes,
                inflation_7d=fmean(changes.values()) if changes else None,
                evaluation=evaluate(scored), accounts=scored[fields].to_dict("records"))

