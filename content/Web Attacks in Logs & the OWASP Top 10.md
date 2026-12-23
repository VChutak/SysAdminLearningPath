---
title: "Web Attacks in Logs & the OWASP Top 10"
parent: "[[S09 - Web & Cloud Security]]"
order: 1
status: sub-node
difficulty: medium
aliases:
  - "OWASP Top 10"
  - "web log analysis"
  - "credential stuffing"
  - "broken access control"
tags: [security, web, owasp, logs, credential-stuffing, access-control]
category: Security Roadmap
verified: 2026-12-23
---

# Web Attacks in Logs & the OWASP Top 10

**Parent:** [[S09 - Web & Cloud Security]] | **Track:** [[Security Roadmap]]

> [!info] Sub-Node
> Every public website is attacked all day, mostly by automated scanners and bots. Most of it bounces off. The skill is telling the noise apart from the few requests that worked, and those are often the ones that look the most ordinary. This note reads a shop's web logs after an hour of mixed traffic and finds a scanner, a credential stuffing attack that succeeded, and a stolen session reading other customers' orders.

> [!abstract] What you will be able to do after this note
> - Explain the OWASP Top 10 categories in plain words, and what each looks like (or does not look like) in logs
> - Read access logs per client: status codes, paths and user agents tell most of the story
> - Recognise scanners, credential stuffing and enumeration, and say which of them succeeded
> - Know why the client address in a log can be wrong, and what to log at the application level
> - Explain why the most damaging attacks often produce perfectly normal-looking requests

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Security+ (SY0-701)** | 2.3 application vulnerabilities (injection, XSS, broken access control), 2.4 indicators of malicious activity |
> | **CompTIA CySA+ (CS0-003)** | 1.2 analysing web logs, 2.4 web application attacks |

---

## 1. The OWASP Top 10, From the Defender's Side

> [!model] Mental model: a list of the most common ways shops get robbed
> The OWASP Top 10 is not a list of ten attacks. It is a list of the ten most common kinds of weakness in web applications, ranked from real data. Some leave loud traces in the logs, like a smashed window. Others, like a back door left unlocked, leave none at all.

The OWASP Top 10 is published by the Open Worldwide Application Security Project and updated every few years from data contributed by testing companies (the 2025 edition kept broken access control at number one). The categories, with what a defender can see:

| Category | In plain words | In the logs |
| :--- | :--- | :--- |
| Broken access control | A user can see or change things that are not theirs | Usually nothing unusual: valid requests with different IDs |
| Security misconfiguration | Defaults, debug pages, open admin panels, verbose errors | Scanners probing for them; responses that should be 404 |
| Software supply chain failures | Vulnerable or malicious components | Nothing in web logs; SBOMs and scanners (S08) |
| Cryptographic failures | Data sent or stored without proper protection | HTTP instead of HTTPS, weak TLS: config scans, not logs |
| Injection (SQL, OS command, XSS) | Input treated as code | Odd characters in parameters: quotes, `UNION SELECT`, `<script>`, `;cat` |
| Insecure design | The feature itself is unsafe (no rate limit on password reset) | Volumes: many requests to one endpoint |
| Authentication failures | Weak login, no MFA, no lockout | Many failed logins, many user names, one success |
| Software or data integrity failures | Unsigned updates, unsafe deserialisation | Rarely visible in access logs |
| Logging and alerting failures | Nobody notices | The absence of logs is the finding |
| Mishandling of exceptional conditions | Errors that fail open or leak details | 500 errors after strange input |

Two lessons hide in that table. The loudest attacks (injection probes) are the easiest to block and the least often successful against modern frameworks. The most common real breaches (broken access control, stolen credentials) look like normal traffic, so they are caught by application logic and application logs, not by pattern matching.

**Practice:**
- [ ] For each category, write one example from a system you know (or the lab shop)
- [ ] Read the OWASP Top 10 page for broken access control and list three ways it happens

---

## 2. Reading Access Logs Per Client

> [!model] Mental model: a shop's CCTV, sorted by customer
> Watching an hour of CCTV in order is hopeless. Sorting it by customer is not: most people walk in, browse and leave; one person tries every door handle; another tries forty keys on the back door. Group the log by client first.

The lab's log format (in `waf/logging.conf.template`):

```text
198.51.100.23 "shop.example" [2026-12-23T00:44:12+00:00] "GET /api/orders?id=1002 HTTP/1.1" 200 63 "python-requests/2.32.3" 0.004
client        Host header     time                       request                            status size user agent              seconds
```

Questions to ask per client, which `weblog.py clients` answers:

- **How many requests, and what status codes?** Normal visitors get 200s. Scanners get 404s and 403s. Credential stuffing gets 401s. A client with many 404s and a few 200s found something.
- **How many distinct paths?** A visitor uses a handful; a scanner tries hundreds; an enumerator calls one path with many parameters.
- **Which user agent?** Browsers, `curl`, `python-requests`, named scanners. The user agent is set by the client and trivially faked, so it proves nothing, but a mismatch is a clue (a "browser" that never loads images or CSS).

For real volumes the same questions are SIEM queries ([[S05 - SIEM & Detection Engineering]]), or a quick `awk '{print $1}' access.log | sort | uniq -c | sort -rn | head` on one server.

**Practice:**
- [ ] Run the lab (`./up.sh`, then the replay) and `python3 weblog.py clients`; sort the clients into visitors, scanner, stuffing and "something else"
- [ ] Write the `awk` one-liner that counts status codes per client from `logs/access.log`

---

## 3. Who Is the Client, Really?

> [!model] Mental model: a letter forwarded by the post room
> When the post room forwards a letter, the envelope shows the post room's address. Unless someone writes the original sender on it, the original sender is lost, and anyone can write any name on an envelope.

Behind a load balancer or CDN, the connection to the web server comes from the load balancer. The original client address travels in a header, usually `X-Forwarded-For` (or `X-Real-IP`, or a CDN-specific one). Three rules:

- **Trust the header only from your own proxies.** The lab's WAF trusts `X-Forwarded-For` only from `10.78.0.0/24` (`set_real_ip_from` in nginx). Anyone else can send the header with any value.
- **Log both** the connection address and the forwarded one if you can, so a misconfiguration is visible.
- **Know the exceptions.** In the lab, nginx rejected a malformed request (`..%2f` in the path) with a 400 before it processed headers, so that line shows the load balancer's address. Attackers' most unusual requests are exactly the ones most likely to be logged wrongly.

Also log at the **application** level. The web server sees a POST to `/login` and a 401; only the application knows which user name was tried. The lab's app writes `logs/auth.jsonl`: time, user, result, client, user agent, and never the password. The WAF deliberately does not log form bodies for the same reason.

**Practice:**
- [ ] Find the line with status 400 in `logs/access.log` and explain why its client address is 10.78.0.5
- [ ] Read `logs/auth.jsonl` and list what an authentication log should contain and must never contain

---

## 4. Scanners, Credential Stuffing and Enumeration

> [!model] Mental model: three burglars
> One rattles every door on the street (scanner). One has a bag of keys copied from other houses and tries them all on yours (credential stuffing). One is already inside with a valid key and opens every drawer (enumeration). Only the first is noisy, and the last is the one that takes things.

**Scanners** request known paths (`/.env`, `/.git/config`, `/wp-login.php`, `/phpmyadmin/`, backup files) and send textbook injection strings. Every internet-facing server sees this within minutes of going online. Signs: many distinct paths, mostly 404 and 403, a tool's user agent or a generic one. Response: block obvious scanners at the edge, but spend little time on them unless one gets a 200 for something sensitive. A 200 for `/.env` or `/.git/config` is an incident.

**Credential stuffing** uses user name and password pairs leaked from other sites, betting that people reuse passwords. Signs: many failed logins, many different user names, often spread over many addresses (residential proxy networks make this cheap), a scripting user agent, and the occasional success. A success after failures from a stuffing address means an account is taken over. Defences: multi-factor authentication, checking new passwords against breach lists, rate limits per account and per address, bot detection, and alerting on logins from new devices.

**Enumeration** (insecure direct object references): a logged-in client calls `/api/orders?id=990`, `991`, `992` and so on. Each request is valid. If the application does not check that the order belongs to the user, the 200s are other customers' data. This is broken access control, number one in the OWASP Top 10, and a WAF cannot see it because nothing in the request is malformed. Signs: one client, one endpoint, many parameter values, many 404s and some 200s.

**Practice:**
- [ ] Run `python3 weblog.py logins` and explain why 198.51.100.23 is the most important line
- [ ] Run `python3 weblog.py enum` and work out which orders the attacker read, and which of them were not alice's

---

## 5. Injection and Path Traversal Strings

> [!model] Mental model: a form that someone fills in with instructions
> A delivery form asks for a name. Someone writes "Bob; also give me the keys to the safe". A careful clerk reads it as a strange name. A careless one follows the instruction. Injection is input that a careless program treats as an instruction.

What the textbook probes in the lab look like, and what they target:

- `id=1' OR '1'='1` and `id=1 UNION SELECT ...`: SQL injection, input pasted into a database query.
- `q=<script>alert(1)</script>`: cross-site scripting (XSS), input echoed into a page that other users' browsers run.
- `file=../../../../etc/passwd`: path traversal, input used as a file path.
- `cmd=;cat /etc/passwd`: OS command injection, input passed to a shell.

In logs these are usually URL-encoded (`%27` for `'`, `%3C` for `<`), so decode before reading (`python3 -c 'import sys,urllib.parse; print(urllib.parse.unquote(sys.argv[1]))' '...'`). Seeing them proves someone tried, not that it worked. What suggests success: a 200 with an unusually large response, a 500 (the input broke something), or a follow-up request that uses what the first one returned. The real fix is in the code: parameterised queries, output encoding, never building shell commands from input. A WAF (next note) buys time.

**Practice:**
- [ ] Decode every scanner request in `logs/access.log` and name the category of each
- [ ] Explain why a 403 for an injection probe is good news and a 500 is bad news

---

## 6. What You Will Stumble Upon at Work

- **Logs with no client address** because the load balancer header was never configured. Fix it before the incident, not during.
- **"We're being hacked!"** after someone first looks at a public web server's logs. Constant scanning is normal; the question is always whether anything succeeded.
- **Account takeover tickets**: customers reporting orders they did not place. Credential stuffing is the usual cause, and the evidence is in the authentication log.
- **Bug bounty reports** of broken access control ("I changed the ID and saw someone else's invoice"). Check the logs for whether anyone else did the same before the researcher.
- **Personal data in logs**: query strings with email addresses, tokens in URLs, request bodies in debug logs. Logs are data too, under GDPR.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] `python3 weblog.py clients` (first lines)
> ```text
> client          reqs  2xx  3xx  401  403  404 paths  user agent
> 198.51.100.23     47    2    1    6    0   38    41  python-requests/2.32.3
> 203.0.113.7       13    0    0    0    8    5    13  Mozilla/5.0 (compatible; scanner/2.1)
> 198.51.100.58      7    0    0    7    0    0     1  python-requests/2.32.3
> 198.51.100.93      6    0    0    6    0    0     1  python-requests/2.32.3
> 198.51.100.42      6    0    0    6    0    0     1  python-requests/2.32.3
> ```
> > [!note]- What it means
> > The scanner (203.0.113.7) tried 13 paths and the WAF blocked 8; the rest were 404. It found nothing. The 198.51.100.x addresses share one scripting user agent and only ever get 401 on one path: credential stuffing spread over many addresses. 198.51.100.23 is different: six failures, then one redirect (a successful login, 302), then 41 different paths with 38 not found and 2 found. That client got in and went looking. The quiet line matters more than the loud one.

> [!output] `python3 weblog.py logins`
> ```text
> 59 login attempts, 57 failed, from 13 addresses, 17 user names
>
> client          fail  ok  user agents / user names tried
> 198.51.100.58      7   0  python-requests/2.32.3   bob,erin,grace,niaj,walter
> 198.51.100.23      6   1  python-requests/2.32.3   alice,bob,dave,heidi,olivia,rupert  <- success after failures
> 198.51.100.93      6   0  python-requests/2.32.3   alice,carol,dave,heidi,ivan
> ```
> > [!note]- What it means
> > 57 failures against 17 different accounts from 13 addresses: not one person forgetting a password, but a list of leaked pairs being tried. No single address made more than seven attempts, so a per-address limit of ten would never trigger; a limit per account, or across all addresses for one user agent, would. One address logged in as alice. Her password was reused from another site's breach. Next: lock or reset alice's account, end her sessions, check what the session did, and offer her MFA.

> [!output] `python3 weblog.py enum`
> ```text
> client          endpoint               values  statuses
> 198.51.100.23   /api/orders?id             40  200x2 404x38
> ```
> > [!note]- What it means
> > With alice's stolen session, the attacker asked for orders 990 to 1029. Two existed: 1001 (alice's) and 1002 (bob's). The API returned bob's order to alice's session, because it never checks who owns an order: broken access control. Every one of these requests was well formed, so the WAF let all 40 through. Only the application can fix this, by checking ownership on every request; until then, an alert on "one session, many IDs, mostly 404" catches the pattern.

> [!output] `grep -E '169.254|etc%2fpasswd' logs/access.log`
> ```text
> 10.78.0.5 "localhost" [2026-12-23T00:44:12+00:00] "GET /static/..%2f..%2f..%2fetc%2fpasswd HTTP/1.1" 400 150 "-" 0.000
> 203.0.113.66 "169.254.169.254" [2026-12-23T00:44:12+00:00] "GET /latest/meta-data/ HTTP/1.1" 404 9 "curl/8.5.0" 0.003
> 203.0.113.66 "169.254.169.254" [2026-12-23T00:44:12+00:00] "GET /latest/meta-data/iam/security-credentials/ HTTP/1.1" 404 9 "curl/8.5.0" 0.004
> ```
> > [!note]- What it means
> > First line: nginx rejected an encoded path traversal as a bad request before reading headers, so the log shows the load balancer (10.78.0.5) instead of the attacker, and no user agent. Lines two and three: someone sent the Host header `169.254.169.254`, the address of the cloud metadata service, hoping the proxy forwards requests to whatever host they name. Here the app answered 404, so the probe failed. On a proxy configured with `proxy_pass http://$host`, the same request returns the server's cloud credentials: that is how the CloudTrail recording in this spine begins.

---

## Self-Check Questions

> [!question]- 1. What is the OWASP Top 10?
> A ranked list of the ten most common categories of web application weakness, built from real testing data.

> [!question]- 2. Which category is number one, and why is it hard to see in logs?
> Broken access control; the requests are valid, only the application knows the user should not see the data.

> [!question]- 3. What is the first thing to do with a large access log?
> Group it by client and look at request counts, status codes, distinct paths and user agents.

> [!question]- 4. Why can't you trust `X-Forwarded-For` from anyone?
> Any client can send it with any value; trust it only from your own proxies.

> [!question]- 5. What are the signs of credential stuffing?
> Many failed logins across many user names and addresses, a scripting user agent, and occasional successes.

> [!question]- 6. Why does a per-address rate limit often fail against credential stuffing?
> Attackers spread attempts over many addresses, so each stays below the limit.

> [!question]- 7. What is enumeration, and which OWASP category does it exploit?
> Requesting many IDs in turn to find other users' objects; broken access control.

> [!question]- 8. Does an injection string in a log mean the site was compromised?
> No, only that someone tried; look for 200s with unusual sizes, 500s and follow-up requests.

> [!question]- 9. What should an authentication log contain?
> Time, user name, result, client address and user agent, and never the password.

> [!question]- 10. What does a request with `Host: 169.254.169.254` try to do?
> Make a misconfigured proxy forward the request to the cloud metadata service and return instance credentials.

---

## Quick Cheat Sheet

| Goal | Command |
| :--- | :--- |
| Clients, statuses, paths | `python3 weblog.py clients` |
| Login attempts and successes | `python3 weblog.py logins` |
| ID enumeration | `python3 weblog.py enum` |
| Top clients by requests | `awk '{print $1}' access.log \| sort \| uniq -c \| sort -rn \| head` |
| Only errors | `awk '$7 >= 400' logs/access.log` (lab format) |
| Decode a URL | `python3 -c 'import sys,urllib.parse; print(urllib.parse.unquote(sys.argv[1]))' 'STRING'` |

---

## Connections

- **Parent:** [[S09 - Web & Cloud Security]]
- **Next:** [[WAF Tuning, Headers & API Security]]
- **Related:** [[HTTP in Depth for Operators]], [[Web Servers & Reverse Proxy]], [[S05 - SIEM & Detection Engineering]], [[AI-Accelerated Reconnaissance & Exploitation]]
