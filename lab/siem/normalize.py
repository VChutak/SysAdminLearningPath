"""normalize.py RAW_DIR OUT.ndjson: the parsing and normalising step of a SIEM pipeline.

Reads every recording under RAW_DIR and writes one clean JSON event per line:
  - keeps the Windows field names Sigma rules use (EventID, Channel, Image, CommandLine,
    TargetUserName, ...), as top-level keyword fields
  - adds a few Elastic Common Schema (ECS) fields, so the same question works across
    log sources: event.code, host.name, user.name, process.executable,
    process.command_line, process.parent.executable, source.ip
  - sets one @timestamp in ISO 8601. The recordings came through different collectors:
    older ones carry EventTime (local time of the host), @timestamp (UTC, when the
    collector received it) and, on Sysmon events only, UtcTime (when it happened);
    newer ones carry TimeCreated on every event and UtcTime on Sysmon events, and in
    those two disagree by 16 hours. Rule: take the field every event of a recording
    has, so one host's events line up with each other, even if the clock is off.
  - writes Channel with one spelling (one collector wrote "security", another "Security")
  - tags each event with the recording it came from (dataset)
  - drops collector fields nobody searches on (tags, @version, Keywords, ...)"""
import json, os, sys
from pathlib import Path

DROP = {"tags", "@version", "Keywords", "EventType", "Opcode", "OpcodeValue", "RecordNumber",
        "SeverityValue", "Severity", "ThreadID", "ProcessID", "Version", "port", "host"}

CHANNELS = {"security": "Security", "system": "System", "application": "Application"}

def event_time(ev):
    if ev.get("TimeCreated"):              # newer exports: on every event
        return ev["TimeCreated"].replace(" ", "T").rstrip("Z") + "Z"
    if ev.get("UtcTime"):                  # older exports, Sysmon: when it happened
        return ev["UtcTime"].replace(" ", "T").rstrip("Z") + "Z"
    return ev.get("@timestamp")            # older exports, others: when the collector got it

def ecs(ev):
    out = {}
    out["event.code"] = str(ev.get("EventID", ""))
    if ev.get("Hostname"):
        out["host.name"] = ev["Hostname"].split(".")[0].upper()
    user = ev.get("TargetUserName") or ev.get("User") or ev.get("SubjectUserName")
    if user:
        out["user.name"] = user.split("\\")[-1].lower()
    if ev.get("Image") or ev.get("NewProcessName"):
        out["process.executable"] = ev.get("Image") or ev.get("NewProcessName")
    if ev.get("CommandLine"):
        out["process.command_line"] = ev["CommandLine"]
    if ev.get("ParentImage") or ev.get("ParentProcessName"):
        out["process.parent.executable"] = ev.get("ParentImage") or ev.get("ParentProcessName")
    ip = ev.get("IpAddress") or ev.get("SourceIp") or ev.get("SourceAddress")
    if ip and ip not in ("-", "::1", "127.0.0.1"):
        out["source.ip"] = ip.replace("::ffff:", "")
    return out

raw, dest = Path(sys.argv[1]), sys.argv[2]
n = 0
with open(dest, "w") as out:
    for f in sorted(raw.rglob("*.json")):
        dataset = f.parent.name
        for line in f.open(encoding="utf-8"):
            line = line.strip()
            if not line:
                continue
            ev = json.loads(line)
            doc = {k: (v if isinstance(v, (str, int, float, bool)) else json.dumps(v))
                   for k, v in ev.items() if k not in DROP and v not in (None, "")}
            doc.update(ecs(ev))
            doc["@timestamp"] = event_time(ev)
            if doc.get("Channel", "").lower() in CHANNELS:
                doc["Channel"] = CHANNELS[doc["Channel"].lower()]
            doc["dataset"] = dataset
            out.write(json.dumps(doc) + "\n")
            n += 1
print(f"{n} events from {len(list(raw.rglob('*.json')))} recordings -> {dest}")
