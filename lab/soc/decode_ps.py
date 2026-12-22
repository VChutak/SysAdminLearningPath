"""decode_ps.py: decode PowerShell -EncodedCommand payloads and pull out indicators.

    python3 decode_ps.py 'powershell -noP -enc SQBmACgA...'   # a command line
    python3 decode_ps.py --siem WORKSTATION6 '2020-09-20 16:10:00' '2020-09-20 16:25:00'

-enc takes Base64 of UTF-16LE text. Attack frameworks nest more Base64 inside and
randomise letter case to dodge simple string matches, so this decodes every layer
it finds, then lists URLs, IPs, user agents and defence-evasion tricks. It only
reads text: nothing is executed. Indicators are printed defanged (hxxp, [.])."""
import base64, json, re, sys, urllib.request

def b64(s, utf16=True):
    s = s[: len(s) // 4 * 4]          # logs often cut the last characters
    raw = base64.b64decode(s)
    return raw.decode("utf-16le" if utf16 else "utf-8", "replace")

def layers(text):
    out = [text]
    m = re.search(r"-e(?:nc|ncodedcommand)?\s+([A-Za-z0-9+/=]{20,})", text, re.I)
    if m:
        out += layers(b64(m.group(1)))
    for inner in re.findall(r"FromBase64String\(\s*'([A-Za-z0-9+/=]{8,})'\s*\)", text, re.I):
        try:
            out += layers(b64(inner))
        except Exception:
            pass
    return out

def defang(s):
    return s.replace("http", "hxxp").replace(".", "[.]")

TRICKS = {
    "AMSI bypass (amsiInitFailed)": r"amsi'?\s*\+?\s*'?InitF'?\s*\+?\s*'?ailed|amsiInitFailed",
    "Script block logging turned off": r"ScriptB'?\s*\+?\s*'?lockLogging",
    "Download and run in memory (IEX / DownloadData)": r"\bIEX\b|Invoke-Expression|DownloadData|DownloadString",
    "Proxy credentials reused": r"DefaultNetworkCredentials",
    "Certificate checks disabled": r"ServerCertificateValidationCallback",
}

def report(cmd):
    all_text = "\n".join(layers(cmd))
    flat = all_text.replace("'+'", "")
    print(f"layers decoded: {len(layers(cmd)) - 1}, decoded length: {len(all_text)} characters")
    base = re.findall(r"https?://[\w.\-:]+", flat)
    paths = re.findall(r"\$t\s*=\s*'([^']+)'", flat)
    print("URLs:       ", ", ".join(sorted({defang(b + p) for b in base for p in (paths or [""])})) or "-")
    print("IPs:        ", ", ".join(sorted({defang(i) for i in re.findall(r"\b(?:\d{1,3}\.){3}\d{1,3}\b", flat)})) or "-")
    ua = re.findall(r"Mozilla/[^'\"]+", flat)
    print("User agent: ", ua[0] if ua else "-")
    for name, rx in TRICKS.items():
        if re.search(rx, flat, re.I):
            print("Technique:  ", name)

if __name__ == "__main__":
    if sys.argv[1:2] == ["--siem"]:
        host, start, end = sys.argv[2:5]
        q = {"size": 50, "_source": ["@timestamp", "Message", "process.command_line"],
             "query": {"bool": {"filter": [
                 {"term": {"host.name": host}},
                 {"range": {"@timestamp": {"gte": start.replace(" ", "T"), "lte": end.replace(" ", "T")}}},
                 {"query_string": {"query": "Message:*enc* OR process.command_line:*enc*"}}]}}}
        req = urllib.request.Request("http://localhost:9200/logs-windows/_search", json.dumps(q).encode(),
                                     {"Content-Type": "application/json"})
        hits = json.load(urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req))["hits"]["hits"]
        seen = set()
        for h in hits:
            s = h["_source"]
            text = s.get("process.command_line") or s.get("Message", "")
            m = re.search(r"-enc\s+([A-Za-z0-9+/=]{20,})", text, re.I)
            if m and m.group(1)[:40] not in seen:
                seen.add(m.group(1)[:40])
                print(f"\n-- {s['@timestamp']}")
                report(text)
    else:
        report(" ".join(sys.argv[1:]))
