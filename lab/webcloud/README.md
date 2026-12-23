# Web and cloud security lab (S09)

Two halves that tell one story: a web front end attacked from the internet, and a cloud account where a misconfigured web server's credentials were stolen.

**Web**: `client -> waf -> app` on `10.78.0.0/24`.

- `app`: a tiny shop (home page, login form, orders API) written to be plain: no security headers, a cookie without flags, and no check that an order belongs to the logged-in user.
- `waf`: nginx 1.30 with ModSecurity 3 and the OWASP Core Rule Set 4.32 (the official `owasp/modsecurity-crs` image, pinned by digest). It trusts `X-Forwarded-For` from the lab network, as it would from a cloud load balancer.
- `replay`: sends an hour of traffic in seconds (`replay.py`): normal visitors and searches, a scanner, a probe for the cloud metadata service, credential stuffing that succeeds once, and the stolen session walking through order IDs. Client addresses are documentation ranges; the attack strings are textbook probes.

**Cloud**: no AWS account needed.

- `iac/before` and `iac/after`: Terraform for the shop's AWS setup, before and after review, scanned offline with Trivy (`posture.sh`).
- `cloudtrail/`: a real CloudTrail recording from OTRF Security Datasets (`get-data.sh`), in which an EC2 instance role's credentials, read through a misconfigured nginx proxy, are used from a laptop to copy an S3 bucket.

Needs Docker with Compose, Python 3, `jq`, and Trivy (the one from `../vuln/get-tools.sh`, or any on your PATH).

## Run it

```bash
./up.sh                                    # app, WAF (paranoia level 1, blocking), replay
docker compose exec replay python /srv/replay.py
python3 weblog.py clients                  # also: waf [--all], logins, enum
python3 headers.py                         # security headers and cookie flags
PARANOIA=2 ./reset.sh && docker compose exec replay python /srv/replay.py && python3 weblog.py waf --all
PARANOIA=2 TUNING=tuning HEADERS=headers ./reset.sh   # exclusions and headers switched on
./posture.sh iac/before && ./posture.sh iac/after
./get-data.sh && python3 ct.py who && python3 ct.py hunt && python3 ct.py timeline BankingWAF
```

## Settings

| Variable | Default | Effect |
| :--- | :--- | :--- |
| `PARANOIA` | 1 | CRS blocking paranoia level, 1 (few false positives) to 4 (many) |
| `RULE_ENGINE` | On | `DetectionOnly` logs what would be blocked without blocking |
| `TUNING` | tuning-off | `tuning` loads `waf/tuning.conf`, the two narrow rule exclusions |
| `HEADERS` | headers-off | `headers` loads `waf/headers.conf.template`: security headers and cookie flags |

## Notes

- Logs: `logs/access.log` (nginx), `logs/audit.json` (ModSecurity, one JSON object per request it cares about), `logs/auth.jsonl` (the app's own login log). Form bodies are not in the audit log, because they contain passwords.
- nginx rejects some malformed requests with 400 before reading headers; those lines show the load balancer's address, not the client's.
- The CloudTrail recording's source addresses are anonymised (all 1.2.3.4), which is why the hunt relies on the user agent, the session name and `ec2RoleDelivery`.
- Stop with `docker compose down`.
