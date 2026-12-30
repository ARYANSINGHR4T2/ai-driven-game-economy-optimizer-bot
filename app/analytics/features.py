from datetime import datetime, timezone, timedelta

import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.analytics.ledger import Event, player_frame
from app.db.models import Player, Transaction


def transactions_frame(db: Session, days: int | None = None) -> pd.DataFrame:
    stmt = select(Transaction, Player.username, Player.segment, Player.level).join(Player)
    if days is not None:
        stmt = stmt.where(Transaction.created_at >= datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=days))
    rows = db.execute(stmt).all()
    records = []
    for tx, username, segment, level in rows:
        records.append(
            {
                "id": tx.id,
                "player_id": tx.player_id,
                "username": username,
                "segment": segment,
                "level": level,
                "event_type": tx.event_type,
                "resource": tx.resource,
                "amount": tx.amount,
                "counterparty_id": tx.counterparty_id,
                "price": tx.price,
                "quantity": tx.quantity,
                "created_at": tx.created_at,
            }
        )
    return pd.DataFrame.from_records(records)


def player_feature_frame(db: Session, days: int = 14) -> pd.DataFrame:
    df = transactions_frame(db, days=days+1)
    if df.empty:
        return pd.DataFrame()
    players = {str(p.id): p for p in db.scalars(select(Player))}
    events = []
    for tx in df.itertuples(index=False):
        who = str(tx.player_id)
        to = str(int(tx.counterparty_id)) if pd.notna(tx.counterparty_id) else ""
        if tx.event_type in ("quest_reward", "loot_drop", "bot_farm"):
            kind = "earn"
        elif tx.event_type in ("repair", "crafting_fee", "auction_tax"):
            kind = "spend"
        elif to in players and who != to:
            kind = "transfer" if tx.event_type == "gift" else "trade"
            if tx.amount > 0:
                who, to = to, who
        else:
            continue
        events.append(Event(tx.created_at, who, kind, round(abs(tx.amount)*100), to))
    frame = player_frame(events, days)
    if frame.empty:
        return frame
    for field in ("username", "segment", "level"):
        frame[field] = frame.player_id.map(lambda key: getattr(players[key], field))
    frame["player_id"] = frame.player_id.astype(int)
    return frame
