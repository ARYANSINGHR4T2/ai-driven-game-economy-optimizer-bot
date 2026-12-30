"""Generate a single-entry payment ledger for the local demonstration database."""
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone, timedelta
import random
from statistics import median

from sqlalchemy import delete, insert, select
from sqlalchemy.orm import Session

from app.db.models import MarketSnapshot, Player, Transaction


@dataclass
class SeedStats:
    players: int
    transactions: int
    market_snapshots: int


def reset_database(db: Session) -> None:
    for table in (Transaction, MarketSnapshot, Player):
        db.execute(delete(table))


def seed_economy(db: Session, players: int = 500, days: int = 21, reset: bool = True,
                 bot_share: float = .05, reward: float = 1.0) -> SeedStats:
    if not 5 <= players <= 2000 or not 1 <= days <= 90 or players * days > 50000:
        raise ValueError("Use 5–2000 players, 1–90 days and up to 50,000 player-days")
    if not 0 <= bot_share <= .2 or not .5 <= reward <= 1.8:
        raise ValueError("Check bot share and reward multiplier")
    if reset:
        reset_database(db)
    offset = db.scalar(select(Player.id).order_by(Player.id.desc()).limit(1)) or 0
    rng = random.Random(42)
    count = round(players * bot_share)
    ids = list(range(offset+1, offset+players+1))
    rng.shuffle(ids)
    for i, key in enumerate(ids):
        segment = "bot_farm" if i < count else rng.choice(["core", "casual", "trader", "whale"])
        db.add(Player(id=key, username=f"P{key:05d}", segment=segment, level=rng.randint(3, 80)))
    db.flush()
    balances = dict.fromkeys(ids, 0)
    start = datetime.now(timezone.utc).replace(tzinfo=None).replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=days)
    supply = total = snapshots = 0
    items = [("iron", 12), ("crystal", 55), ("herbs", 8), ("rune", 120)]
    for d in range(days):
        day = start + timedelta(days=d)
        multiplier = 1 + supply / (players * 18000)
        rows = []
        fills = defaultdict(list)
        volume = defaultdict(int)

        def post(actor, minute, kind, amount, to=None, item="gold", qty=None):
            nonlocal supply
            if amount == 0 or balances[actor] + amount < 0:
                return
            balances[actor] += amount
            price = None
            if to is None:
                supply += amount
            else:
                balances[to] -= amount
                if qty:
                    price = -amount/qty
                    fills[item].append(price)
                    volume[item] += qty
            rows.append(dict(player_id=actor, counterparty_id=to, event_type=kind,
                             amount=amount, resource=item, price=price, quantity=qty,
                             created_at=day+timedelta(minutes=minute)))

        orders = []
        for i, key in enumerate(ids):
            bot = i < count
            busy = bot and i % 9 != 8
            n = rng.randint(23, 28) if busy else 9 if bot else rng.randint(2, 7)
            begin = rng.randrange(850)
            earnings = 0
            for j in range(n):
                value = round((rng.uniform(48, 102) if bot else rng.uniform(10, 64))*reward)
                earnings += value
                minute = 1400*j//n if busy else begin+rng.randrange(345)
                post(key, minute, "bot_farm" if bot else "quest_reward", value)
            if bot:
                post(key, 1435, "gift", -int(earnings*.8), ids[-1-i//5])
            else:
                post(key, 1210, "crafting_fee", -int(earnings*rng.uniform(.37, .68)))
                name, base = rng.choice(items)
                qty = rng.randint(1, 3)
                pressure = 1 + max(0, d - days*.6)*.045 if name == "crystal" else 1
                amount = round(base*multiplier*pressure*rng.uniform(.9, 1.1)*qty, 2)
                seller = ids[count+(i-count+rng.randrange(1, players-count)) % (players-count)]
                orders.append((rng.randrange(1250, 1420), key, amount, seller, name, qty))
        for minute, key, price, seller, name, qty in sorted(orders):
            post(key, minute, "market_buy", -price, seller, name, qty)
        db.execute(insert(Transaction), rows)
        total += len(rows)
        for name, prices in fills.items():
            db.add(MarketSnapshot(resource=name, median_price=median(prices), volume=volume[name],
                                  listed_supply=0, created_at=day+timedelta(hours=23, minutes=59)))
            snapshots += 1
    db.commit()
    return SeedStats(players, total, snapshots)

