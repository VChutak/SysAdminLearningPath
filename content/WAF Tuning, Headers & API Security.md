---
title: "WAF Tuning, Headers & API Security"
parent: "[[S09 - Web & Cloud Security]]"
order: 2
status: sub-node
difficulty: hard
aliases:
  - "WAF"
  - "ModSecurity"
  - "OWASP Core Rule Set"
  - "CRS paranoia level"
  - "OWASP API Top 10"
tags: [security, web, waf, modsecurity, crs, headers, api-security]
category: Security Roadmap
verified: 2026-12-23
---

# WAF Tuning, Headers & API Security

**Parent:** [[S09 - Web & Cloud Security]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> A web application firewall sits in front of an application and blocks requests that look like attacks. Switched on with defaults, it either blocks too little or blocks real customers; the work is tuning it, one rule and one parameter at a time, with evidence. This note runs the OWASP Core Rule Set in front of the lab shop at four strictness levels, writes two narrow exclusions, then adds the security headers and cookie flags the shop forgot, and ends with what APIs need that a WAF cannot give.

> [!abstract] What you will be able to do after this note
> - Explain how ModSecurity and the OWASP Core Rule Set decide to block (anomaly scoring, paranoia levels)
> - Roll out a WAF safely: detection only first, then blocking, then stricter levels
> - Find a false positive in the audit log and write a narrow exclusion for it
> - Add security headers and cookie flags at the proxy, and check them
> - Name the main API risks (OWASP API Security Top 10) and the controls that address them

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 3.2 WAF and secure infrastructure, 4.5 web filtering and application security |
> | **CompTIA CySA+ (CS0-003)** | 1.1 WAF logs and configuration, 2.5 mitigating web attacks |

---

## 1. How the Core Rule Set Decides

> [!model] Mental model: points on a driving licence
> One small offence does not cost you your licence; enough points do. The Core Rule Set gives each suspicious feature of a request points, and blocks only when the total passes a threshold. One odd character is fine; an apostrophe, `UNION`, `SELECT` and a comment marker together are not.

- **ModSecurity** is the engine (version 3, libmodsecurity, runs in nginx; **Coraza** is a newer compatible engine written in Go, used in Caddy, Envoy and others). The engine runs rules; it knows nothing about attacks by itself.
- **The OWASP Core Rule Set (CRS)** is the rule set: about 870 rules in families by ID: 913 scanners, 920 protocol problems, 930 path traversal and file access, 932 command injection, 941 XSS, 942 SQL injection, 949 the inbound score check.
- **Anomaly scoring**: each matching rule adds to the request's score (critical 5, error 4, warning 3, notice 2). Rule 949110 blocks when the inbound score reaches the threshold, 5 by default. So one critical match blocks; two warnings do not.
- **Paranoia levels 1 to 4**: higher levels switch on more, stricter rules. Level 1 is designed for almost no false positives; level 2 suits sites handling personal or financial data; 3 and 4 are for high-security applications with a team to tune them.

In the lab at level 1, the scanner's probes were blocked: rule 942100 (SQL injection detected by libinjection) alone scores 5, and the request is blocked. The metadata-service probe only scored 3 (920350, numeric Host header, a warning) and passed.

**Practice:**
- [ ] Run `python3 weblog.py waf --all` and, for one blocked request, look up each rule ID in the CRS documentation
- [ ] Find rule 949110 in `logs/audit.json` for a blocked request and read its total score

---

## 2. Rolling Out a WAF Without Breaking the Site

> [!model] Mental model: a new security guard's first week
> A new guard spends the first week watching and noting who they would have stopped, and the manager reviews the list. Only then do they start stopping people, and they get stricter only once the regulars are known.

The order that works:

1. **Detection only** (`MODSEC_RULE_ENGINE=DetectionOnly`, `SecRuleEngine DetectionOnly`): log what would be blocked, block nothing. Run for days to weeks on real traffic.
2. **Review the would-be blocks.** Each one is an attack (good), or a false positive to fix with an exclusion, or a bug in the application (fix the app).
3. **Blocking at paranoia level 1.**
4. **Raise the level** if the data warrants it, repeating the review. CRS can also run at a higher detection level than its blocking level (`DETECTION_PARANOIA` above `BLOCKING_PARANOIA`) to see what the next level would catch.

The lab's measurements, same traffic each time:

| Level | Blocked | Of which real customers |
| :--- | :--- | :--- |
| 1 | 8 | 0 |
| 2 | 10 | 2 (searches with `--`, a quote and angle brackets) |
| 3 | 52 | 3: the same two searches, and alice opening her own order (the rest are the attacker's 40 enumeration requests and the scanner) |
| 4 | 113 of 115 audited requests | every search, alice's login, and every other login attempt: rule 920273 rejects almost any punctuation |

**Practice:**
- [ ] Run the replay at `PARANOIA=2` with `RULE_ENGINE=DetectionOnly` and check that nothing is blocked but the audit log still lists the matches
- [ ] Explain why level 3 blocking the attacker's 40 enumeration requests is not a reason to run level 3

---

## 3. False Positives and Exclusions

> [!model] Mental model: a smoke detector over the toaster
> A smoke detector over the toaster goes off every morning. Removing its battery fixes the noise and the fire protection at once. Moving it a metre, or covering it only while toasting, fixes the noise and keeps the protection everywhere else.

When a rule blocks real traffic, the audit log says exactly which rule matched what. At level 3, alice's own order was blocked because:

```text
932350 Remote Command Execution: Direct Unix Command Execution | Matched Data: id found within ARGS_NAMES:id: id
```

The parameter **name** `id` is also a Unix command. The narrow fix removes that one rule from that one parameter name on that one path, and leaves every other check in place:

```text
SecRule REQUEST_FILENAME "@streq /api/orders" \
    "id:1002,phase:1,pass,nolog,ctl:ruleRemoveTargetById=932350;ARGS_NAMES:id"
```

`waf/tuning.conf` has two such exclusions, each with the reason and the evidence. Rules for exclusions:

- **As narrow as possible**: one rule or tag, one parameter, one path. Never "turn off rule 942100 everywhere", never "lower the paranoia level because of one form".
- **Explain each one** in a comment, with the date and who decided.
- **Keep protection where it matters**: the search exclusion removes only the SQL injection rules from `q` (the search does not touch a database), and keeps the XSS rules, because a search page echoes what you typed.
- **Prefer fixing the application** when the false positive points at a real design problem.

With both exclusions, levels 2 and 3 blocked no customers and still blocked every scanner probe.

**Practice:**
- [ ] Run `PARANOIA=2 TUNING=tuning ./reset.sh`, replay, and compare `weblog.py waf --all` with the untuned run
- [ ] Write an exclusion for a contact form field `message` that people fill with code snippets, and decide which rule families you would keep

---

## 4. Security Headers and Cookies at the Proxy

> [!model] Mental model: instructions on the parcel
> "Fragile", "this way up", "do not open in transit": the sender cannot be in the lorry, so they write instructions on the box. Security headers are instructions from the site to the browser: only use HTTPS, do not let other sites frame this page, do not guess file types, keep this cookie away from scripts.

The headers themselves (HSTS, CSP, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`) are explained in [[TLS Termination & Security Headers]], including the nginx `add_header` inheritance trap. Here the point is where they come from: when the application sends none, the reverse proxy or WAF can add them for every response.

The lab shop sends no security headers and a session cookie with no flags. `waf/headers.conf.template` adds them with `more_set_headers` (which, unlike `add_header`, applies everywhere) and rewrites cookies with `proxy_cookie_flags ~ secure httponly samesite=lax`.

The three cookie flags matter as much as the headers:

| Flag | Without it |
| :--- | :--- |
| `Secure` | The cookie is also sent over plain HTTP, where anyone on the network can read it |
| `HttpOnly` | JavaScript on the page can read it, so any XSS steals the session |
| `SameSite=Lax` or `Strict` | Other sites can make the browser send it with their requests (cross-site request forgery) |

A strict Content Security Policy is the strongest defence against XSS, and also the header most likely to break a site; roll it out with `Content-Security-Policy-Report-Only` first, the same way as a WAF in detection mode.

**Practice:**
- [ ] Run `python3 headers.py`, then `HEADERS=headers ./reset.sh` and run it again
- [ ] Check a site you use with your browser's developer tools (Network tab, response headers) and list which of these headers it sends

---

## 5. APIs: What a WAF Cannot Do

> [!model] Mental model: a bank teller
> A WAF is the guard at the bank door checking for weapons. It cannot tell whether the customer at the counter is allowed to withdraw from that particular account. Only the teller, who checks the account against the ID, can.

Most modern traffic is API traffic: JSON between a single-page app or a mobile app and a back end, and between services. The **OWASP API Security Top 10** (2023) is led by authorisation problems that no rule set can see:

1. **Broken object level authorisation** (BOLA): `GET /api/orders?id=1002` returns someone else's order. The lab's enumeration.
2. **Broken authentication**: weak tokens, no expiry, API keys in URLs.
3. **Broken object property level authorisation**: the API returns or accepts fields the user should not see or set (`"role": "admin"` in a profile update).
4. **Unrestricted resource consumption**: no rate limits or size limits.
5. **Broken function level authorisation**: a normal user can call admin endpoints.

The rest of the list covers unrestricted access to sensitive business flows (buying out stock with bots), server-side request forgery (making the server fetch a URL, the metadata-service attack in this spine), security misconfiguration, poor inventory of API versions, and unsafe use of third-party APIs.

Controls: authorisation checks in the code for every object and function, authentication with short-lived tokens (OAuth 2.0 and OpenID Connect), rate limits per user and per client at an API gateway, schema validation (reject unknown fields), an inventory of every API and version (old `/v1` endpoints are a favourite target), and logging of who accessed which object. Gateways (Kong, AWS API Gateway, Azure API Management, nginx itself) enforce rate limits and authentication; the object-level check stays in the application.

**Practice:**
- [ ] For the lab's `/api/orders`, write the one-line authorisation check the code is missing, in any language
- [ ] Write the nginx `limit_req_zone` and `limit_req` lines that would limit `/login` to 10 requests per minute per address, and explain why that alone does not stop the lab's credential stuffing

---

## 6. What You Will Stumble Upon at Work

- **Cloud WAFs** (AWS WAF, Azure Front Door WAF, Cloudflare): the same ideas with managed rule groups, often including the CRS or a vendor version of it, and the same false positives.
- **"The WAF broke checkout"**: the first escalation after a WAF goes live. The audit log has the rule ID; the fix is an exclusion, not switching the WAF off.
- **WAF bypass reports**: attackers vary encoding and syntax until a payload passes. A WAF is a speed bump that buys time to fix the code, not the fix.
- **Bot management** for credential stuffing and scraping: device fingerprinting, challenges, reputation feeds. Expensive and imperfect; MFA does more.
- **Virtual patching**: a temporary WAF rule for one specific vulnerability (one parameter on one path) while the vendor's fix is tested. Remove it when the real fix is in.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `python3 weblog.py waf` (paranoia level 1)
> ```text
> 67 requests in the audit log, 8 blocked (403)
>
> rule    hits  message                                               example
> 930130     3  Restricted File Access Attempt                        /.env
> 942100     2  SQL Injection Attack Detected via libinjection        /api/orders?id=1' OR '1'='1
> 930110     2  Path Traversal Attack (/../) or (/.../)               /?file=../../../../etc/passwd
> 930120     2  OS File Access Attempt                                /?file=../../../../etc/passwd
> 932160     2  Remote Command Execution: Unix Shell Code Found       /?file=../../../../etc/passwd
> 920350     2  Host header is a numeric IP address                   /latest/meta-data/
> ```
> > [!note]- What it means
> > Eight requests blocked, all from the scanner: dotfiles (930130), SQL injection (942100), path traversal (930110, 930120) and shell code (932160). The other 59 audit entries are failed logins and harmless warnings logged but not blocked. Note 920350 on `/latest/meta-data/`: the metadata-service probe was noticed (a numeric Host header) but scored only a warning and passed. The WAF is not the defence against that attack; the proxy and cloud configuration are.

> [!output] `PARANOIA=2 ./reset.sh`, replay, `python3 weblog.py waf --all` (blocked list)
> ```text
> 403 192.0.2.22      /?q=monitor arm -- 27" or larger                   942440,942521,949110
> 403 192.0.2.12      /?q=drop-down shelf <for kitchen>                  942131,942134,949110
> 403 203.0.113.7     /.env                                              930130,949110
> 403 203.0.113.7     /.git/config                                       930130,949110
> 403 203.0.113.7     /config.php.bak                                    920440,930130,949110
> 403 203.0.113.7     /api/orders?id=1' OR '1'='1                        932240,942100,942133,942180,942330,942370,942390,942520,942521,949110
> 403 203.0.113.7     /api/orders?id=1 UNION SELECT username,password FR 942100,942190,942200,942260,942270,942360,942361,942362,942480,949110
> 403 203.0.113.7     /?q=<script>alert(1)</script>                      941100,941110,941160,941320,941390,942131,942134,949110
> 403 203.0.113.7     /?file=../../../../etc/passwd                      930100,930110,930120,932160,932236,949110
> 403 203.0.113.7     /?cmd=;cat /etc/passwd                             930120,932160,932236,949110
> ```
> > [!note]- What it means
> > Level 2 blocks the same eight scanner requests (each now matching more rules than at level 1), plus two real customers searching the shop, listed first because they searched before the scanner arrived: one typed `--` and a quote mark (SQL comment and string syntax, 942440 and 942521), the other used angle brackets (942131, 942134). Both are false positives from SQL injection rules on a search box that never touches a database. The fix is a narrow exclusion of SQL injection rules for `q` on `/`, not going back to level 1. With that exclusion, level 2 blocks the eight scanner requests and nobody else.

> [!output] Rule matches for alice's own order at paranoia level 3
> ```text
> 192.0.2.10 /api/orders?id=1001 403
>   932350 Remote Command Execution: Direct Unix Command Execution (No Ar | Matched Data: id found within ARGS_NAMES:id: id
>   949110 Inbound Anomaly Score Exceeded (Total Score: 5) | 
> ```
> > [!note]- What it means
> > A logged-in customer opening her own order was blocked. Rule 932350 looks for Unix command names, and `id` (the command that prints your user ID) matched the parameter name `id`. One critical match is 5 points, which reaches the threshold. Every API with an `id` parameter would hit this at level 3. The exclusion removes 932350 for the parameter name `id` on `/api/orders` only; the parameter's value is still checked by every rule.

> [!output] `python3 headers.py` (before `HEADERS=headers`)
> ```text
> MISSING  Strict-Transport-Security  browsers use HTTPS only (send it over HTTPS)
> MISSING  Content-Security-Policy    limits where scripts, frames and forms may come from
> MISSING  X-Content-Type-Options     stops browsers guessing content types (nosniff)
> MISSING  Referrer-Policy            limits what URLs leak to other sites
> MISSING  Permissions-Policy         turns off camera, microphone and similar APIs
> MISSING  CSP frame-ancestors        page can be framed by other sites (clickjacking)
> ok       Server                     (not sent)
>
> Set-Cookie: session=31dc56178dfe825010bf3639ce46a54e; Path=/
> MISSING  secure                     sent over HTTPS only
> MISSING  httponly                   JavaScript cannot read it
> MISSING  samesite                   not sent on cross-site requests
>
> 9 problem(s)
> ```
> > [!note]- What it means
> > The application sends no security headers and a bare session cookie. The worst item is the cookie: without HttpOnly any XSS on the site can read the session and hand it to an attacker; without Secure it travels in clear text over HTTP; without SameSite other sites can ride on it. The Server header is already hidden (the WAF image removes it). After `HEADERS=headers`, the proxy adds all five headers and rewrites the cookie to `Secure; HttpOnly; SameSite=Lax`, and the check reports 0 problems, without a single change to the application.

---

## Self-Check Questions

> [!question]- 1. What is the difference between ModSecurity and the OWASP Core Rule Set?
> ModSecurity is the engine that runs rules; the CRS is the set of rules that describes attacks.

> [!question]- 2. How does CRS anomaly scoring decide to block?
> Each matching rule adds points; rule 949110 blocks when the total reaches the threshold (5 by default).

> [!question]- 3. What do paranoia levels change?
> Higher levels enable more and stricter rules: more attacks caught, more false positives.

> [!question]- 4. Why start a WAF in detection-only mode?
> To see what it would block on real traffic and fix false positives before customers are affected.

> [!question]- 5. What makes a good rule exclusion?
> As narrow as possible (one rule, one parameter, one path), documented with reason, date and owner.

> [!question]- 6. Why did rule 932350 block alice's order?
> It matched the parameter name `id` as the Unix command `id`.

> [!question]- 7. What do the Secure, HttpOnly and SameSite cookie flags do?
> HTTPS only; not readable by JavaScript; not sent with cross-site requests.

> [!question]- 8. How do you roll out a Content Security Policy safely?
> With `Content-Security-Policy-Report-Only` first, then enforce once reports are clean.

> [!question]- 9. What is the number one risk in the OWASP API Security Top 10?
> Broken object level authorisation: an API returns objects the user does not own.

> [!question]- 10. What is virtual patching?
> A temporary, narrow WAF rule that blocks exploitation of one known vulnerability until the real fix is deployed.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Restart WAF with settings | `PARANOIA=2 RULE_ENGINE=DetectionOnly TUNING=tuning HEADERS=headers ./reset.sh` |
| Replay traffic | `docker compose exec replay python /srv/replay.py` |
| Rules that fired | `python3 weblog.py waf`, every block: `waf --all` |
| Exclude one rule from one parameter | `ctl:ruleRemoveTargetById=ID;ARGS:NAME` in a `SecRule` on the path |
| Exclude a rule family | `ctl:ruleRemoveTargetByTag=attack-sqli;ARGS:NAME` |
| Check headers and cookies | `python3 headers.py` |
| Cookie flags in nginx | `proxy_cookie_flags ~ secure httponly samesite=lax;` |

---

## Connections

- **Parent:** [[S09 - Web & Cloud Security]]
- **Previous:** [[Web Attacks in Logs & the OWASP Top 10]]
- **Next:** [[Cloud Identity & Posture]]
- **Related:** [[TLS Termination & Security Headers]], [[nginx Configuration in Depth]], [[Web Servers & Reverse Proxy]], [[HTTP in Depth for Operators]]
