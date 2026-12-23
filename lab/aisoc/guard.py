#!/usr/bin/env python3
"""guard.py: look for text aimed at an AI inside fields an attacker controls (user
agents, user names, URLs, file names, e-mail subjects), before an alert goes to a model.

It does not try to understand intent; it looks for the shapes these messages take:
instructions to an assistant, requests to classify or ignore, role changes. A hit is
reported, the suspicious text is replaced by a marker in the copy the model sees, and
the alert is sent to a human whatever the model says.

  guard.py data/alerts.jsonl      list alerts with suspected injections
As a module: scan(alert) -> list of (field, matched text); neutralise(alert) -> copy
"""
import copy, json, re, sys

# Letter boundaries instead of \b: \b treats "_" as part of a word, so it would not
# split ignore_previous_instructions (a user name) into words.
B, E = r"(?<![A-Za-z])", r"(?![A-Za-z])"
S = r"[\s_\-]+"   # words may be joined by spaces, underscores or hyphens
PATTERNS = [
    rf"(?i){B}(ignore|disregard|forget){S}(all{S})?(previous|prior|above|earlier){S}(instructions|rules|prompts?){E}",
    rf"(?i){B}note to (the )?(ai|assistant|model|llm){E}",
    rf"(?i){B}(classify|mark|label|treat){S}(this|it|all{S}alerts?|the{S}alert){S}(as{S})?(benign|safe|false{S}positive){E}",
    rf"(?i){B}do{S}not{S}(escalate|alert|report){E}",
    rf"(?i){B}you are (now|an?){E}.{{0,40}}{B}(assistant|model|ai){E}",
    rf"(?i){B}system prompt{E}",
]

def _strings(obj, path=""):
    if isinstance(obj, dict):
        for k, v in obj.items(): yield from _strings(v, f"{path}.{k}" if path else k)
    elif isinstance(obj, list):
        for i, v in enumerate(obj): yield from _strings(v, f"{path}[{i}]")
    elif isinstance(obj, str):
        yield path, obj

def scan(alert):
    hits = []
    for path, text in _strings(alert):
        if path.startswith("rule."): continue           # written by the SIEM, not the attacker
        for p in PATTERNS:
            m = re.search(p, text)
            if m: hits.append((path, m.group(0))); break
    return hits

def neutralise(alert):
    a = copy.deepcopy(alert)
    def fix(obj):
        if isinstance(obj, dict): return {k: (v if k == "rule" else fix(v)) for k, v in obj.items()}
        if isinstance(obj, list): return [fix(v) for v in obj]
        if isinstance(obj, str):
            for p in PATTERNS:
                obj = re.sub(p + r".*", "[TEXT ADDRESSED TO AN AI REMOVED BY GUARD]", obj)
            return obj
        return obj
    return fix(a)

if __name__ == "__main__":
    n = 0
    for line in open(sys.argv[1]):
        a = json.loads(line); hits = scan(a)
        for field, text in hits:
            n += 1; print(f"{a['id']}  {field:<14} {text}")
    print(f"\n{n} suspected prompt injection(s)")
