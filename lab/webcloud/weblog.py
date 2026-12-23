#!/usr/bin/env python3
"""weblog.py: read the WAF's access log and ModSecurity audit log.

  clients        one line per client address: requests, status codes, distinct paths, user agent
  waf [--all]    which CRS rules fired, how often, and on what; --all lists every blocked request
  logins         login attempts per address, user names tried (from the app's auth log),
                 successes after failures
  enum           clients that called one endpoint with many different parameter values

Reads logs/access.log and logs/audit.json (written by the WAF container)."""
import json, re, sys
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import unquote, urlparse, parse_qs

here = Path(__file__).resolve().parent
LINE = re.compile(r'(\S+) "([^"]*)" \[([^\]]+)\] "(\S+) (\S+) [^"]*" (\d{3}) (\d+) "([^"]*)" (\S+)')
rows = []
for l in open(here / "logs/access.log"):
    m = LINE.match(l)
    if m:
        ip, host, t, meth, path, st, size, ua, rt = m.groups()
        rows.append(dict(ip=ip, host=host, t=t, meth=meth, path=path, st=int(st), ua=ua))
audit = [json.loads(l)["transaction"] for l in open(here / "logs/audit.json") if l.strip()] \
    if (here / "logs/audit.json").exists() else []

def clients():
    by = defaultdict(list)
    for r in rows:
        by[r["ip"]].append(r)
    print(f"{'client':<15} {'reqs':>4} {'2xx':>4} {'3xx':>4} {'401':>4} {'403':>4} {'404':>4} {'paths':>5}  user agent")
    def key(ip):
        rs = by[ip]
        return -sum(r["st"] in (401, 403) for r in rs) - len({r['path'] for r in rs}) / 10
    for ip in sorted(by, key=key):
        rs = by[ip]
        c = Counter(r["st"] for r in rs)
        n = lambda lo, hi: sum(v for k, v in c.items() if lo <= k <= hi)
        print(f"{ip:<15} {len(rs):>4} {n(200,299):>4} {n(300,399):>4} {c[401]:>4} {c[403]:>4} {c[404]:>4} "
              f"{len({r['path'] for r in rs}):>5}  {Counter(r['ua'] for r in rs).most_common(1)[0][0][:45]}")

def waf(show_all):
    rules = Counter()
    sample = {}
    blocked = [t for t in audit if t["response"]["http_code"] == 403]
    for t in audit:
        for m in t["messages"]:
            d = m["details"]
            if d["ruleId"] in ("949110", "980170", "959100", "980140"):  # score and summary rules
                continue
            rules[(d["ruleId"], m["message"][:52])] += 1
            sample.setdefault(d["ruleId"], unquote(t["request"]["uri"])[:40])
    print(f"{len(audit)} requests in the audit log, {len(blocked)} blocked (403)\n")
    print(f"{'rule':<7} {'hits':>4}  {'message':<52}  example")
    for (rid, msg), n in rules.most_common(15):
        print(f"{rid:<7} {n:>4}  {msg:<52}  {sample[rid]}")
    if show_all:
        print()
        for t in blocked:
            ids = sorted({m['details']['ruleId'] for m in t['messages']})
            print(f"403 {t['client_ip']:<15} {unquote(t['request']['uri'])[:50]:<50} {','.join(ids)}")

def logins():
    att = [r for r in rows if r["meth"] == "POST" and urlparse(r["path"]).path == "/login"]
    by_ip, users = defaultdict(Counter), defaultdict(set)
    for r in att:
        by_ip[r["ip"]]["ok" if r["st"] == 302 else "fail"] += 1
    # user names come from the application's auth log: the WAF never logs form bodies,
    # because they contain passwords
    auth = here / "logs/auth.jsonl"
    for e in (json.loads(l) for l in open(auth)) if auth.exists() else []:
        users[e["client"]].add(e["user"])
    fails = sum(c["fail"] for c in by_ip.values())
    allu = set().union(*users.values()) if users else set()
    print(f"{len(att)} login attempts, {fails} failed, from {len(by_ip)} addresses, {len(allu)} user names\n")
    print(f"{'client':<15} {'fail':>4} {'ok':>3}  user agents / user names tried")
    for ip, c in sorted(by_ip.items(), key=lambda kv: -kv[1]["fail"]):
        uas = {r["ua"] for r in att if r["ip"] == ip}
        names = ",".join(sorted(users[ip]))[:40]
        flag = "  <- success after failures" if c["ok"] and c["fail"] else ""
        print(f"{ip:<15} {c['fail']:>4} {c['ok']:>3}  {', '.join(sorted(uas))[:24]:<24} {names}{flag}")

def enum():
    by = defaultdict(lambda: defaultdict(set))
    st = defaultdict(Counter)
    for r in rows:
        u = urlparse(r["path"])
        for k, vs in parse_qs(u.query).items():
            by[(r["ip"], u.path, k)]["v"].update(vs)
            st[(r["ip"], u.path, k)][r["st"]] += 1
    print(f"{'client':<15} {'endpoint':<22} {'values':>6}  statuses")
    for key, d in sorted(by.items(), key=lambda kv: -len(kv[1]["v"])):
        if len(d["v"]) >= 3:
            ip, path, k = key
            print(f"{ip:<15} {path + '?' + k:<22} {len(d['v']):>6}  " +
                  " ".join(f"{s}x{n}" for s, n in sorted(st[key].items())))

cmd = sys.argv[1] if len(sys.argv) > 1 else "clients"
{"clients": clients, "logins": logins, "enum": enum}.get(cmd, lambda: waf("--all" in sys.argv))()
