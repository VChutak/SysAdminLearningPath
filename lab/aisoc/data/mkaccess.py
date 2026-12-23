"""Write data/access.csv: 30 days of daily file-share reads per account (lab data).
One row per account per day: date, user, first hour of access, MB read, folders read.
Built in: carol's night read of finance on the last day, svc-backup's monthly full
backup on 30 November, and bob slowly reading more finance data every day for the
last 12 days."""
import csv, datetime, random
from pathlib import Path
random.seed(42)
start = datetime.date(2026, 11, 23)
rows = []
for d in range(30):
    day = start + datetime.timedelta(days=d)
    weekday = day.weekday() < 5
    def add(user, hour, mb, folders): rows.append([day.isoformat(), user, hour, round(mb), folders])
    if weekday:
        add("alice", random.choice([8, 9]), random.uniform(60, 180), "finance")
        add("carol", random.choice([8, 9, 10]), random.uniform(20, 70), "hr")
        bob_mb, bob_f = random.uniform(20, 50), "sales"
        if d >= 18:                          # last 12 days: a little more finance each day
            bob_mb += 12 * (d - 17); bob_f = "sales;finance"
        add("bob", random.choice([9, 10]), bob_mb, bob_f)
        if random.random() < 0.6: add("dave", random.choice([7, 10, 14, 16, 22]), random.uniform(5, 40), "it")
    full = day == datetime.date(2026, 11, 30)
    add("svc-backup", 1, (6300 if full else 3000 + 4 * d) + random.uniform(-80, 80), "finance;hr;projects;public")
    if d == 29:
        add("carol", 2, 3400, "finance")
with open(Path(__file__).resolve().parent / "access.csv", "w", newline="") as f:
    w = csv.writer(f); w.writerow(["date", "user", "hour", "mb", "folders"]); w.writerows(rows)
print(f"{len(rows)} rows")
