#!/usr/bin/env python3
"""redact.py: replace personal and identifying data with consistent pseudonyms before
text leaves your control, and put the real values back in the answer afterwards.

Consistent means the same value always gets the same pseudonym (alice -> USER-1 in
every alert and in the context), so the model can still reason about relationships
("USER-3 is in HR and read finance data") without seeing who USER-3 is. The mapping
stays on your machine.

  redact.py FILE              print FILE redacted, and the mapping on stderr
As a module: Redactor().redact(text), .restore(text), .mapping
"""
import re, sys

KNOWN_USERS = ["alice", "bob", "carol", "dave", "svc-backup", "shop_app", "backup2"]
KNOWN_HOSTS = ["ws-alice", "ws-bob", "web01", "files01", "db01"]

class Redactor:
    def __init__(self):
        self.mapping, self.counters = {}, {}
    def _pseudo(self, kind, value):
        key = (kind, value)
        if key not in self.mapping:
            self.counters[kind] = self.counters.get(kind, 0) + 1
            self.mapping[key] = f"{kind}-{self.counters[kind]}"
        return self.mapping[key]
    def redact(self, text):
        # secrets first: tokens, keys and passwords never leave, not even as pseudonyms
        text = re.sub(r"(?i)(password|passwd|secret|token|api[_-]?key)(\s*[=:]\s*)[^\s)\],;]+", r"\1\2[REMOVED]", text)
        text = re.sub(r"\bAKIA[0-9A-Z]{16}\b", "[REMOVED-AWS-KEY]", text)
        # e-mail addresses, then host names (before user names: ws-alice contains alice)
        text = re.sub(r"\b([A-Za-z0-9._%+-]+)@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b", lambda m: self._pseudo("EMAIL", m.group(0)), text)
        for h in KNOWN_HOSTS:
            text = re.sub(rf"(?<![\w-]){re.escape(h)}(?![\w-])", lambda m: self._pseudo("HOST", m.group(0)), text)
        for u in KNOWN_USERS:
            text = re.sub(rf"(?<![\w@-]){re.escape(u)}(?![\w-])", lambda m: self._pseudo("USER", m.group(0)), text)
        # IPv4 addresses: keep private/VPN ranges recognisable as internal, pseudonymise the rest
        def ip(m):
            v = m.group(0)
            kind = "INTERNAL-IP" if v.startswith(("10.", "192.168.", "172.16.")) else "IP"
            return self._pseudo(kind, v)
        text = re.sub(r"\b(?:\d{1,3}\.){3}\d{1,3}\b", ip, text)
        return text
    def restore(self, text):
        for (kind, value), p in sorted(self.mapping.items(), key=lambda kv: -len(kv[1])):
            text = re.sub(rf"\b{re.escape(p)}\b", value, text)
        return text

if __name__ == "__main__":
    r = Redactor()
    print(r.redact(open(sys.argv[1]).read()), end="")
    for (kind, value), p in r.mapping.items():
        print(f"{p:<16} {value}", file=sys.stderr)
