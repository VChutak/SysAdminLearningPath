#!/usr/bin/env python3
"""attack.py: check MITRE ATT&CK technique IDs found in any text against the real
catalog (data/attack.tsv, made by get-attack.sh). Paste an AI answer, a report draft or
a detection rule; every ID is reported as active, deprecated, revoked or not existing.

  attack.py "T1110.001 and T1059.009 ..."      or      some-command | attack.py
As a module: check(tid) -> (state, name)
"""
import re, sys
from pathlib import Path
TSV = Path(__file__).resolve().parent / "data/attack.tsv"
_cat = None
def catalog():
    global _cat
    if _cat is None:
        if not TSV.exists(): sys.exit("data/attack.tsv is missing: run ./get-attack.sh first")
        _cat = {}
        for line in TSV.read_text().splitlines()[1:]:
            tid, name, state = line.split("\t"); _cat[tid] = (state, name)
    return _cat
def check(tid):
    tid = tid.strip().upper()
    if not re.fullmatch(r"T\d{4}(\.\d{3})?", tid):
        return ("malformed", "IDs look like T1234 or T1234.001")
    return catalog().get(tid, ("not in ATT&CK", ""))
def ids_in(text):
    # take the whole token, so a made-up T1210.0010 is not read as the real T1210
    return list(dict.fromkeys(re.findall(r"\bT\d{3,5}(?:\.\d+)?\b", text)))
if __name__ == "__main__":
    text = " ".join(sys.argv[1:]) if len(sys.argv) > 1 else sys.stdin.read()
    for tid in ids_in(text):
        state, name = check(tid)
        print(f"{tid:<10} {state:<14} {name}")
