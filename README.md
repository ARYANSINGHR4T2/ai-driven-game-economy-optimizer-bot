# Game Economy Monitor

Inspect how gold enters and leaves a game, trace transfers between accounts and investigate unusual activity. You can explore a simulated multiplayer market, import your own transaction log or analyze a [Zeronom Battle](https://github.com/ARYANSINGHR4T2/zeronom-battle) wallet.

[Download the dashboard](https://github.com/ARYANSINGHR4T2/ai-driven-game-economy-optimizer-bot/archive/refs/heads/main.zip) · [Analysis code](app/analytics) · [Tests](tests)

![In this simulation, seven-day inflation rises from 10.3% to 21.8% as bot share increases from 0% to 20%.](scripts/simulation.svg)

The default 5% scenario produces 13.6% inflation. These are simulated prices. Reproduce the figure with `node scripts/chart.cjs` or change the assumptions in the dashboard.

## Try the dashboard

Download this repository, extract it and open [web/index.html](web/index.html) in a browser. Keep the files in `web/` together. The dashboard runs without a build step. Files selected with **Import CSV** are processed in the current browser tab. Use anonymized IDs.

- **Simulation** generates 21 days of activity for 500 accounts. Change the reward multiplier, bot share or crystal scarcity and run it again. Export the events for independent analysis.
- **Import CSV** includes an example file. Click an account to see its review signals, the amounts it sends and any concentrated recipients. Select a linked account to investigate the other side.
- **Zeronom** accepts a CSV from the in-game gold balance. The portfolio version can read the current game save on the same origin. This is a single-player wallet without a player market or verified bot labels.

## Reading the numbers

Each earn event creates gold and each spend event removes it. Player gifts and purchases move currency between wallets without changing the total. The graph shows net issuance over the supplied history. When the file only covers one day, it plots successive events.

The simulation raises bids as circulating gold per player increases. Crystal scarcity adds a separate price shock. Trades are filled only when the buyer can pay. For each item that traded on the final UTC date and exactly seven days earlier, the monitor compares the median unit prices. Seven-day inflation is the equal-weight average of those changes. Insufficient trade history produces a missing value.

Account review covers the last 14 calendar days. The rules look for these signals.

- Activity across at least 19 distinct hours on two or more UTC days.
- At least 24 rewards at regular intervals, with average spacing at most an hour and a coefficient of variation below 0.12.
- At least four transfers to the same account, representing 80% or more of outgoing gift value and at least half of earned gold.
- Three or more accounts sending concentrated transfers to the same recipient.

Two signals, or a recipient matching the last rule, put an account in the review queue. A 160-tree Isolation Forest helps order cases within each evidence level when there are at least ten accounts. Anomaly scores measure unusual activity. They are not probabilities of cheating. Review the actual gameplay context before taking action.

Reference labels are excluded from scoring. In the default browser simulation, 23 of 25 planted bots enter the queue, 2 are missed and 5 human accounts are also flagged. Precision is 82.1% and recall is 92%. This measures the rules on a deterministic synthetic scenario. It does **not** establish real-world accuracy. The two simulators use different random generators. To compare the browser with Python, analyze the same exported file in both.

## Transaction format

Use one event per row in a UTF-8 CSV file. Required columns are `timestamp`, `player`, `type` and `amount`.

```csv
timestamp,player,type,amount,counterparty,item,quantity,label
2026-01-01T08:00:00Z,P01,earn,200,,Quest,,
2026-01-01T09:00:00Z,P01,trade,10,P02,Iron,2,
2026-01-02T15:00:00Z,P01,transfer,40,P03,,,
2026-01-03T06:00:00Z,P02,spend,5,,Repair,,
2026-01-08T09:00:00Z,P01,trade,12,P02,Iron,2,
```

- Use UTC timestamps ending in `Z` with up to three fractional digits. Amounts must be positive with at most seven integer digits and two decimal places.
- For `trade`, the buyer pays `amount` for the entire quantity. Include a seller in `counterparty`, an item name and a positive whole quantity up to 999999. For `transfer`, enter the sender and recipient. Record each exchange only once.
- The optional `label` refers to the initiating player. Use 1 for a verified bot, 0 for a verified human or blank for unknown. Missing labels are excluded from evaluation.
- Use up to 48 ASCII characters per ID or item, beginning with a letter, digit or underscore. Spaces, periods, @, hyphens and colons are allowed after the initial character. Limits are 12 MB, 125,000 rows, 5,000 accounts and 100 traded items.

## Local Python API

Tested with Python 3.12. In a virtual environment, run the following from the repository root.

```sh
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Visit [the interactive monitor](http://127.0.0.1:8000/monitor/) or [the API docs](http://127.0.0.1:8000/docs). To submit a ledger directly to Python, use a raw CSV request. The API analyzes it in memory independently of the demo database.

```sh
curl --fail --header 'Content-Type: text/csv' --data-binary @zeronom-ledger.csv http://127.0.0.1:8000/analyze
```

For the separate database-backed simulation, run `python -m streamlit run dashboard/streamlit_app.py` in another terminal. Choose **Seed demo economy** to populate the demo. SQLite is the default. Set `DATABASE_URL` for a dedicated PostgreSQL demo database. **Seeding with reset enabled replaces existing demo rows.** Keep this unauthenticated API on localhost.

| Route | Purpose |
| --- | --- |
| GET /health | Test database connectivity |
| POST /analyze | Analyze an independent CSV file |
| POST /seed | Generate synthetic data with optional bot_share (0–0.2) and reward (0.5–1.8) |
| GET /metrics/economy | Currency, volume, inequality and seven-day inflation |
| GET /metrics/resources | Gold issued and removed by the game |
| GET /market/alerts | Price and quantity spikes |
| GET /players/suspicious | Accounts requiring review, possibly none |
| GET /players/{player_id} | Activity and evidence for one player |

The older `bot_risk_score` field is retained for API compatibility and contains anomaly score × 100. The CSV endpoint uses the raw score or null for small groups. Browser and scikit-learn implementations can produce different orderings.

## Checks

Run `python -m pytest -q` and `node --test tests/ledger.cjs`. Tests cover money conservation, matched prices, invalid uploads, date boundaries, concentrated transfers, zero bots, withheld labels and isolation of uploaded logs from the seeded database.

