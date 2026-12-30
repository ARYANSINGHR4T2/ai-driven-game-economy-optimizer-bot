import pandas as pd
from sklearn.ensemble import IsolationForest

MODEL_COLUMNS = [
    "total_events", "gold_generated", "net_gold", "reward_count",
    "active_days", "active_hours", "long_days", "gold_sent", "recipients",
    "top_share", "interval_cv", "feeders",
]


def score_players(features: pd.DataFrame) -> pd.DataFrame:
    """Evidence determines review. Isolation depth orders similar cases."""
    if features.empty:
        return features
    scored = features.copy()
    scored["anomaly_score"] = None
    scored["bot_risk_score"] = 0.0  # Keep the original numeric API field for older clients.
    if len(scored) >= 10:
        model = IsolationForest(n_estimators=160, random_state=42)
        data = scored[MODEL_COLUMNS].astype(float)
        model.fit(data)
        raw = -model.score_samples(data)
        scored["anomaly_score"] = raw.round(5)
        scored["bot_risk_score"] = (100 * raw).round(2)
    scored["signal_count"] = scored["flags"].map(len)
    return scored.sort_values(["review", "signal_count", "bot_risk_score"], ascending=False)

