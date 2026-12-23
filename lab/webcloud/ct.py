#!/usr/bin/env python3
"""ct.py: read a CloudTrail recording (cloudtrail/events.jsonl, from get-data.sh).

  who                    one line per identity: type, events, services, user agents
  timeline [TEXT]        events in time order; only identities whose ARN contains TEXT
  hunt                   checks for stolen instance credentials and data theft:
                           H1 instance role used by a client that is not the instance
                           H2 credentials delivered by IMDSv1 (ec2RoleDelivery 1.0)
                           H3 a machine identity running discovery (ListBuckets and similar)
                           H4 object reads (GetObject) by a role, per bucket and key"""
import json, sys
from collections import Counter, defaultdict
from pathlib import Path

here = Path(__file__).resolve().parent
ev = [json.loads(l) for l in open(here / "cloudtrail/events.jsonl") if l.strip()]
ev.sort(key=lambda e: e.get("eventTime") or e["@timestamp"])
t = lambda e: (e.get("eventTime") or e["@timestamp"])[:19].replace("T", " ")

def who(e):
    u = e["userIdentity"]
    if u.get("type") == "AssumedRole":
        arn = u["arn"].split(":assumed-role/")[1]          # ROLE/SESSION
        role, sess = arn.split("/", 1)
        return f"role {role}/{sess}"
    if u.get("type") == "IAMUser":
        return f"user {u['userName']}"
    return f"{u.get('type')} {u.get('invokedBy', '')}"

def agent(e):
    ua = e.get("userAgent", "").strip("[]").replace(",", "")
    for k in ("console.", "aws-cli/", "Boto3/", "aws-sdk-", "terraform"):
        if k in ua:
            return ua.split(" ")[0][:40] + (" (" + ua.split(" ")[2] + ")" if k == "aws-cli/" and len(ua.split()) > 2 else "")
    return ua[:40]

def cmd_who():
    g = defaultdict(list)
    for e in ev:
        g[who(e)].append(e)
    for k, es in sorted(g.items(), key=lambda kv: -len(kv[1])):
        svc = Counter(e["eventSource"].split(".")[0] for e in es)
        print(f"{k:<52} {len(es):>3} events  {t(es[0])[11:]}-{t(es[-1])[11:]}")
        print(f"{'':<4}services: {', '.join(f'{s} {n}' for s, n in svc.most_common())}")
        print(f"{'':<4}agents:   {', '.join(sorted({agent(e) for e in es}))}")

def cmd_timeline(text=""):
    for e in ev:
        if text in e["userIdentity"].get("arn", "") + e["userIdentity"].get("invokedBy", ""):
            rp = e.get("requestParameters") or {}
            detail = rp.get("bucketName") or rp.get("Host", "")
            if rp.get("roleArn"):
                detail = rp["roleArn"].rsplit("/", 1)[1][:30] + " -> " + rp.get("roleSessionName", "")
            if rp.get("key"):
                detail += "/" + rp["key"]
            w = who(e).rsplit("/", 1)[-1] if e["userIdentity"].get("type") == "AssumedRole" else who(e)
            print(f"{t(e)}  {w[:20]:<20} {e['eventSource'].split('.')[0]:<4} {e['eventName']:<14} {detail[:56]}")

def cmd_hunt():
    roles = [e for e in ev if e["userIdentity"].get("type") == "AssumedRole"]
    hits = 0
    print("H1 instance role sessions (named after an instance ID) used from a non-EC2 client")
    h1 = defaultdict(list)
    for e in roles:
        sess = e["userIdentity"]["arn"].rsplit("/", 1)[1]
        if sess.startswith("i-") and any(os_ in e.get("userAgent", "") for os_ in ("Darwin/", "Windows", "Macintosh")):
            h1[(sess, agent(e), e["sourceIPAddress"])].append(e)
    for (sess, ua, ip), es in h1.items():
        hits += 1
        print(f"   {sess}  {len(es)} calls {t(es[0])[11:]}-{t(es[-1])[11:]}  from {ip}  {ua}")
        print(f"   {'':<19}  {', '.join(f'{k} {n}' for k, n in Counter(e['eventName'] for e in es).most_common())}")
    print("\nH2 sessions whose credentials came from IMDSv1")
    v1 = Counter(e["userIdentity"]["arn"].split(":assumed-role/")[1] for e in roles
                 if e["userIdentity"].get("sessionContext", {}).get("ec2RoleDelivery") == "1.0")
    for s, n in v1.items():
        hits += 1
        print(f"   {s}  ({n} calls, ec2RoleDelivery 1.0)")
    print("\nH3 discovery calls by machine identities")
    disc = ("ListBuckets", "GetCallerIdentity", "ListUsers", "ListRoles", "GetAccountAuthorizationDetails", "ListAttachedRolePolicies")
    for e in roles:
        if e["eventName"] in disc:
            hits += 1
            print(f"   {t(e)}  {who(e)}  {e['eventName']}")
    print("\nH4 objects read by roles")
    reads = Counter((who(e), (e.get("requestParameters") or {}).get("bucketName"), (e.get("requestParameters") or {}).get("key"))
                    for e in roles if e["eventName"] == "GetObject")
    for (w, b, k), n in reads.items():
        hits += 1
        print(f"   {w}  s3://{b}/{k}  x{n}")
    print(f"\n{hits} finding(s)")

cmd = sys.argv[1] if len(sys.argv) > 1 else "who"
if cmd == "timeline":
    cmd_timeline(sys.argv[2] if len(sys.argv) > 2 else "")
else:
    {"who": cmd_who, "hunt": cmd_hunt}[cmd]()
