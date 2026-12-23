"""Create the file share's documents: invoices, payroll summaries, HR letters and
project notes. All content is invented for the lab."""
import random, sys
from pathlib import Path
root = Path(sys.argv[1]); random.seed(10)
for d in ("finance", "hr", "projects", "public"):
    (root / d).mkdir(parents=True, exist_ok=True)
for i in range(1, 25):
    lines = ["item,quantity,unit_price"] + [f"part-{random.randint(100,999)},{random.randint(1,40)},{random.randint(5,400)}.00" for _ in range(random.randint(3, 12))]
    (root / "finance" / f"invoice-2026-{i:04d}.csv").write_text("\n".join(lines) + "\n")
for m in ("09", "10", "11"):
    (root / "finance" / f"payroll-summary-2026-{m}.csv").write_text("department,staff,gross_eur\n" + "".join(f"{d},{random.randint(3,20)},{random.randint(20000,90000)}\n" for d in ("sales", "support", "it", "warehouse")))
for who in ("alice", "bob", "carol", "dave", "erin", "frank"):
    (root / "hr" / f"contract-{who}.txt").write_text(f"Employment contract for {who}\nStart date: 2025-0{random.randint(1,9)}-01\nSalary band: {random.choice('ABCD')}\n")
for p in ("warehouse-move", "new-website", "erp-upgrade"):
    (root / "projects" / f"{p}.md").write_text(f"# {p}\n\nStatus: {random.choice(['planning', 'in progress', 'on hold'])}\n\n" + "Notes from the weekly meeting.\n" * random.randint(3, 15))
(root / "public" / "office-hours.txt").write_text("Office open Monday to Friday, 08:00 to 17:00.\n")
