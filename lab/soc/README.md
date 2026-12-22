# SOC operations lab

Tools for the Security track's S06 spine: work alerts the way an L1/L2 SOC analyst
does. Most of them run against the S05 SIEM lab, so start that first:

    cd ../siem && docker compose up -d && ./load.sh && cd ../soc

| Tool | What it does | Needs |
| --- | --- | --- |
| `pivot.sh HOST FROM TO` | The first triage questions for a host and time window: logons, processes, network, services | SIEM |
| `decode_ps.py` | Decode `-enc` PowerShell (every layer), list URLs, IPs, user agent and evasion tricks | SIEM for `--siem`, else nothing |
| `enrich.py ENTITY...` | Asset, user, threat-intel, ATT&CK and SIEM sighting context for `host:`, `user:`, `ip:`, `technique:` or a bare indicator | SIEM for sightings |
| `mailcheck.py MESSAGE.eml` | Phishing first look: identities, SPF, DKIM, DMARC alignment, links, attachments | `dkimpy pyspf dnspython` |
| `playbook.py alerts.json` | A small SOAR playbook: enrich, score, decide, write `cases/CASE-*.md` | SIEM |
| `metrics.py CASES.csv` | MTTD, MTTA, MTTC, MTTR, verdicts, false positives by rule | nothing |

    python3 -m venv ~/venvs/soc && . ~/venvs/soc/bin/activate && pip install dkimpy pyspf dnspython
    ./pivot.sh WORKSTATION6 '2020-09-20 16:10:00' '2020-09-20 16:25:00'
    python3 decode_ps.py --siem WORKSTATION6 '2020-09-20 16:10:00' '2020-09-20 16:25:00'
    python3 enrich.py --today 2020-09-20 host:WORKSTATION6 user:pgustavo ip:10.10.10.5
    python3 mail/mkmail.py && python3 mailcheck.py mail/phish.eml
    python3 ../siem/risk.py --json > alerts.json && python3 playbook.py alerts.json
    python3 metrics.py context/cases-month.csv

`context/` holds lab data written for these exercises: an asset inventory, a user
directory, an internal threat-intelligence list, a DNS zone for the sample emails
and a made-up month of cases. The sample emails use `.example` domains and
documentation IP ranges; the HTML attachment's "payload" is harmless text.
`mail/mkmail.py` makes new DKIM keys on every run, so run it before `mailcheck.py`.

Nothing here contacts the internet. To look indicators up in VirusTotal, AbuseIPDB
or your company's MISP or OpenCTI, use their web pages or APIs with your own key,
and never submit files or URLs that could hold company data without permission.
