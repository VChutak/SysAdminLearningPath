# Vulnerability management lab (S08)

A small company network, `10.77.0.0/24`, with six servers built from real, old images:

| Host | IP | What | In `inventory.csv` |
| :--- | :--- | :--- | :--- |
| www | 10.77.0.10 | Apache httpd 2.4.49 on Debian 10, internet-facing | yes |
| bastion | 10.77.0.11 | OpenSSH jump host on Ubuntu 24.04, internet-facing | yes |
| app | 10.77.0.20 | Python 3.8.5 orders API | yes |
| cache | 10.77.0.21 | Redis 6.0.5 | yes |
| db | 10.77.0.22 | PostgreSQL 12.2 | yes |
| oldtest | 10.77.0.50 | a forgotten test box | **no** |

A seventh container, `scanner`, runs nmap. Trivy (0.77.0, checksum verified; the Sigstore signature too when `cosign` is installed) is mounted read-only into each inventoried host as its scan "agent". Nothing is exploited: findings come from versions, package databases and configuration.

Needs Docker with Compose, about 2.5 GB of disk, `curl` and `jq`, and Python 3. Downloads: Trivy and its database (about 250 MB), CISA KEV, FIRST EPSS.

## Run it

```bash
./up.sh                          # tools, intelligence, build and start
./discover.sh                    # nmap: every live host and service on the subnet
python3 reconcile.py             # network vs inventory: unknown, missing, unexpected
./scan.sh                        # authenticated scan of each inventoried host
python3 prioritise.py            # 1,000+ findings down to an ordered list of fixes
WWW_IMAGE=httpd:2.4 docker compose up -d www && ./discover.sh && ./scan.sh www && python3 prioritise.py
./sbom.sh && ./whohas.sh '^liblzma'
```

## Files

| File | What it is |
| :--- | :--- |
| `inventory.csv` | The asset inventory: owner, criticality, exposure, expected ports |
| `network-findings.csv` | What a network scanner such as Greenbone reports from service banners (written by hand from the vendors' security pages) |
| `exceptions.csv` | Accepted risks and "not affected" decisions, each with a reason, an approver and an expiry date |
| `prioritise.py` | Tiers: P1 KEV and internet-facing (7 days), P2 KEV or EPSS >= 0.10 and internet-facing (30), P3 critical or high with a fix on an important host (90), P4 the rest |
| `out/` | Scan results (`HOST.json`), SBOMs (`HOST.cdx.json`), `discovery.xml` |

## Notes

- Trivy reads package databases. Apache in the `httpd` image and Redis in the `redis` image are compiled from source, so the agent scan does not see them; only the network scan does.
- The KEV and EPSS data change daily and the Trivy database every few hours: your counts will differ from the notes.
- Trivy's own release pipeline was compromised in March 2026 (CVE-2026-33634): pin versions, verify checksums and signatures, and never pipe an installer into a shell.
- Stop with `docker compose down`. Reset `www` to the old version with `docker compose up -d www`.
