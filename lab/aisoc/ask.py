#!/usr/bin/env python3
"""ask.py: ask the local model a free-text question and print the answer, e.g. for
drafting a query or explaining a log line. Check what comes back: pipe it to
attack.py for technique IDs, and run any query on real data before trusting it.

  ask.py "Which MITRE ATT&CK techniques cover MFA fatigue and DNS tunnelling? IDs only."
"""
import json, sys, urllib.request
body = {"model": "soc-triage", "stream": False, "options": {"temperature": 0, "seed": 7},
        "messages": [{"role": "user", "content": " ".join(sys.argv[1:])}]}
req = urllib.request.Request("http://127.0.0.1:11434/api/chat", data=json.dumps(body).encode(),
                             headers={"Content-Type": "application/json"})
with urllib.request.urlopen(req, timeout=600) as r:
    print(json.load(r)["message"]["content"].strip())
