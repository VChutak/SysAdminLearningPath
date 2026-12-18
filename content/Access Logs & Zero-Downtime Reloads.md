---
title: "Access Logs & Zero-Downtime Reloads"
parent: "[[D04 - Web Servers and Reverse Proxies]]"
order: 5
status: sub-node
difficulty: medium
aliases:
  - "JSON access logs"
  - "nginx log_format"
  - "nginx reload"
  - "Graceful reload"
tags: [devops, nginx, logging, jq, reload, logrotate]
category: DevOps Roadmap
verified: 2026-12-15
---

# Access Logs & Zero-Downtime Reloads

**Parent:** [[D04 - Web Servers and Reverse Proxies]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> The proxy's access log is the best record of what users experienced: every request, its status, how long it took and which backend answered. Written as JSON, it can be queried with `jq` during an incident and shipped to a log system without parsing rules. The second half of the note is about changing a running proxy safely: how a reload keeps connections alive, what happens when the new configuration is broken, and how log rotation fits in.

> [!abstract] What you will be able to do after this note
> - Define a JSON `log_format` with the upstream timing fields
> - Answer incident questions with `jq`: error rates, slowest requests, the failing backend
> - Tell request time from upstream time, and read retries in `upstream_addr`
> - Explain what happens to open connections during `nginx -s reload`
> - Reload safely, rotate logs, and know when a restart is needed instead

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CompTIA Linux+ (XK0-006)** | **1.4** Network services; **4.2** Shell scripting (log processing); **5.3** troubleshooting |
> | **LFCS** | Networking: Implement reverse proxies and load balancers; Operations: logs and services |
> | **DevOps and platform roles** | Incident triage from proxy logs; safe configuration changes |

---

## 0. Set Up a Practice Area

nginx and the two backends from [[nginx Configuration in Depth]], plus `jq`:

```bash
sudo apt install jq
```

---

## 1. A JSON Log Format

> [!model] Mental model: a reload swaps the workers, not the front door
> On `nginx -s reload`, the master process checks the new configuration, starts **new workers** with it, and tells the old workers to stop accepting connections and exit when their current requests finish. The listening sockets never close, so clients see no gap. If the new configuration is invalid, the master keeps the old workers and logs an error, which is why `nginx -t` comes first.

```flow
title: What nginx -s reload does
master reads the new config | invalid: keeps running the old one
-> valid
new workers start | with the new config
->
old workers stop accepting | finish their in-flight requests
->
old workers exit | sockets never closed
```

`/etc/nginx/conf.d/00-logjson.conf` (the `00-` prefix makes it load before the server blocks that use it):

```nginx
log_format json escape=json '{'
  '"time":"$time_iso8601",'
  '"remote_addr":"$remote_addr",'
  '"xff":"$http_x_forwarded_for",'
  '"host":"$host",'
  '"method":"$request_method",'
  '"uri":"$request_uri",'
  '"status":$status,'
  '"bytes":$body_bytes_sent,'
  '"request_time":$request_time,'
  '"upstream_addr":"$upstream_addr",'
  '"upstream_status":"$upstream_status",'
  '"upstream_response_time":"$upstream_response_time",'
  '"request_id":"$request_id",'
  '"ua":"$http_user_agent"'
'}';
```

Then, in a server block: `access_log /var/log/nginx/lab.json json;`

| Field | What it tells you |
| :--- | :--- |
| `request_time` | Seconds from the first byte read from the client to the last byte sent: what the user waited |
| `upstream_response_time` | Seconds the backend took; a list if several were tried |
| `upstream_addr` / `upstream_status` | Which backend(s) answered and with what; comma-separated on retries |
| `request_id` | A random ID per request; pass it on with `proxy_set_header X-Request-ID $request_id;` to find the same request in application logs |
| `escape=json` | Escapes quotes and control characters so every line is valid JSON |

`status` and `bytes` are numbers, so they are written without quotes. The `upstream_*` values can be lists or `-`, so they stay strings.

A request that timed out and was retried looks like this:

```json
{"time":"2026-12-15T10:42:07+00:00","remote_addr":"127.0.0.1","xff":"","host":"lab.test","method":"GET","uri":"/api/slow","status":504,"bytes":160,"request_time":6.006,"upstream_addr":"127.0.0.1:9002, 127.0.0.1:9001","upstream_status":"504, 504","upstream_response_time":"3.003, 3.003","request_id":"9c1e...","ua":"curl/8.5.0"}
```

The user waited 6 seconds because nginx tried both backends for 3 seconds each (`proxy_next_upstream`, see [[nginx Configuration in Depth]]). Without the upstream fields you would only see a 504.

| Pattern | Meaning |
| :--- | :--- |
| `request_time` high, `upstream_response_time` low | Slow client or large response on a slow network |
| Both high and equal | The backend is slow |
| `upstream_status` with several values | Retries happened |
| `status` 502 or 504 with `upstream_addr` empty or `-` | No backend was tried: "no live upstreams" or a config issue |
| `status` 499 | The client closed the connection before nginx answered (nginx-specific code) |

**Practice:**

- [ ] Find a retried request and read its `upstream_addr`, `upstream_status` and `upstream_response_time`

---

## 2. Questions `jq` Answers During an Incident

```bash
LOG=/var/log/nginx/lab.json

# status code counts
jq -r .status "$LOG" | sort | uniq -c | sort -rn

# error rate in the last 1000 requests
tail -n 1000 "$LOG" | jq -s '[.[] | select(.status >= 500)] | length'

# 10 slowest requests
jq -r '[.request_time, .status, .uri] | @tsv' "$LOG" | sort -rn | head

# errors per backend
jq -r 'select(.status >= 500) | .upstream_addr' "$LOG" | sort | uniq -c

# requests per minute (time is ISO 8601: cut to the minute)
jq -r '.time[0:16]' "$LOG" | uniq -c | tail

# everything for one request ID
grep '"request_id":"9c1e' "$LOG" | jq .

# follow live, errors only
tail -F "$LOG" | jq -c 'select(.status >= 500) | {time, status, uri, upstream_addr}'
```

`jq -s` loads the whole input into memory; use it with `tail -n` on large files. For days of logs, a log system ([[D12 - Observability]]) is the right tool; JSON makes shipping there trivial because no parsing rules are needed.

Asking an AI assistant to write a `jq` filter works well; give it one real line of your log (with personal data removed) and check the result on a small sample before trusting the numbers.

**Practice:**

- [ ] Add the JSON `log_format` and check that every line parses: `jq -c . lab.json > /dev/null`
- [ ] Generate a mix of 200, 404 and 504 responses and count them with `jq`
- [ ] Run the 400-requests-during-reloads test and confirm zero errors

---

## 3. What a Reload Does

nginx runs one **master** process (root) and several **workers** (unprivileged) that handle connections. On `nginx -s reload` or `systemctl reload nginx` (which sends `SIGHUP` to the master):

1. The master reads and checks the new configuration.
2. If it is valid, the master opens any new listening sockets and starts new workers with the new configuration.
3. The old workers stop accepting new connections, finish the requests they are serving, then exit.
4. If it is invalid, the master logs the error and **keeps the old workers running**.

In the lab:

```bash
# 400 requests while reloading 5 times
( for i in $(seq 400); do curl -s -o /dev/null -w '%{http_code}\n' -H Host:lab.test 127.0.0.1:8080/api/x; done > codes.txt ) &
for i in 1 2 3 4 5; do sudo nginx -s reload; sleep 0.3; done; wait
sort codes.txt | uniq -c
#     400 200

# a 5-second request across a reload
curl -s -o /dev/null -w '%{http_code} %{time_total}\n' -H Host:lab.test 127.0.0.1:8080/api/slow &
sleep 1; sudo nginx -s reload; wait
# 200 5.0...
ps -o pid,args -C nginx
#  ... nginx: worker process is shutting down     (old worker, finishing the slow request)
#  ... nginx: worker process                       (new workers)
```

A broken configuration does no harm as long as you check it:

```bash
echo 'server { listen 127.0.0.1:8090; bogus_directive on; }' | sudo tee /etc/nginx/conf.d/broken.conf
sudo nginx -t
# nginx: [emerg] unknown directive "bogus_directive" in /etc/nginx/conf.d/broken.conf:1
# nginx: configuration file /etc/nginx/nginx.conf test failed
curl -s -o /dev/null -w '%{http_code}\n' -H Host:lab.test 127.0.0.1:8080/api/x    # 200: old config still serving
sudo rm /etc/nginx/conf.d/broken.conf
```

> [!warning] Reload versus restart
> `systemctl restart nginx` stops the master and every worker: open connections are cut and, if the new configuration is broken, nginx **does not come back**. Always use `nginx -t && systemctl reload nginx`. Restart only for the few changes a reload cannot apply, such as a new nginx binary (use the binary upgrade with `USR2` instead where possible) or some changes to shared memory zone sizes.

Long-lived connections (WebSockets, streaming) keep old workers alive after a reload. `worker_shutdown_timeout 30s;` limits how long they may linger, so frequent reloads do not pile up old workers and memory.

The other proxies follow the same idea: HAProxy's master starts new workers on `USR2` ([[Caddy, HAProxy & Envoy]]), Caddy swaps configuration in-process on `caddy reload`, and Envoy receives updates over its API without any reload.

**Practice:**

- [ ] Watch `ps` during a reload while a slow request is running
- [ ] Break the configuration, run `nginx -t`, and confirm the old configuration still serves

---

## 4. Log Rotation

The Debian/Ubuntu package ships `/etc/logrotate.d/nginx`:

```text
/var/log/nginx/*.log {
        daily
        missingok
        rotate 14
        compress
        delaycompress
        notifempty
        create 0640 www-data adm
        sharedscripts
        prerotate
                if [ -d /etc/logrotate.d/httpd-prerotate ]; then \
                        run-parts /etc/logrotate.d/httpd-prerotate; \
                fi \
        endscript
        postrotate
                invoke-rc.d nginx rotate >/dev/null 2>&1
        endscript
}
```

Two things to notice:

- The pattern is `*.log`. A log named `lab.json` is **not rotated** and grows until the disk fills. Name logs `*.log` (for example `access.json.log`) or add the path.
- `postrotate` sends `USR1` to the master (through `invoke-rc.d nginx rotate`), which makes nginx **reopen** its log files. Without it, nginx keeps writing to the renamed file. `delaycompress` leaves yesterday's file uncompressed for one more day in case something still writes to it.

Test a rotation without waiting a day: `sudo logrotate -f /etc/logrotate.d/nginx`, then check that new lines go to the new file. See [[Log Rotation]] for the general mechanics.

**Practice:**

- [ ] Make your JSON log match the logrotate pattern, force a rotation, and confirm nginx writes to the new file

---

## 5. What You Will Stumble Upon at Work

- **"The site was slow at 14:05"**: filter the minute, sort by `request_time`, then group the slow ones by `upstream_addr` to see whether one backend is the cause.
- **Spikes of 499**: clients giving up, often because a backend is slow and the client (or a load balancer in front) has a shorter timeout.
- **A disk full of logs**: a custom log name outside the logrotate pattern, or a debug-level error log left on.
- **A "harmless" restart** that cut every WebSocket connection, or that left nginx down because of a typo.
- **Personal data in logs**: full query strings with tokens or e-mail addresses. Log `$uri` instead of `$request_uri` where query strings carry secrets, and set a retention period.
- **Logs that cannot be correlated** across proxy and application: pass `X-Request-ID` along and log it in both places.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Read this process list, taken a second after `nginx -s reload` while a long request was running.
> ```text
> nginx: master process /usr/sbin/nginx
> nginx: worker process is shutting down
> nginx: worker process
> nginx: worker process
> ```
> The master started new workers with the new configuration; the old worker stopped accepting connections and is finishing the request it is serving, then exits. That is why a reload drops nothing. If old workers pile up, long-lived connections are keeping them alive: see `worker_shutdown_timeout`.

> [!output] `nginx -t` printed this. What is the state of the running site?
> ```text
> nginx: [emerg] unknown directive "bogus_directive" in /etc/nginx/conf.d/broken.conf:1
> nginx: configuration file /etc/nginx/nginx.conf test failed
> ```
> Unchanged: `nginx -t` only checks. The running master and workers keep the old configuration. Even a `reload` with this file would be refused and leave the old configuration running; a `restart` would stop nginx and fail to start it.

---

## Self-Check Questions

> [!question]- 1. `request_time` is 6.0 and `upstream_response_time` is `3.003, 3.003`. What happened?
> nginx tried two backends, each timing out after 3 seconds (the `proxy_read_timeout`), then returned an error. The user waited for both attempts.

> [!question]- 2. Why use `escape=json` in the `log_format`?
> Values such as the URI or user agent can contain quotes or control characters. `escape=json` escapes them so every line stays valid JSON that `jq` and log systems can parse.

> [!question]- 3. What happens to a request that is in progress when nginx reloads?
> The old worker serving it stops accepting new connections but completes the request, then exits. New connections go to the new workers.

> [!question]- 4. You reload nginx with a configuration containing a typo. What happens?
> The master rejects the new configuration, logs the error and keeps the old workers running with the old configuration. With `restart` instead, nginx would stop and fail to start.

> [!question]- 5. Why does nginx need `USR1` after logrotate renames its logs?
> nginx holds the log files open and keeps writing to them by file descriptor, even after renaming. `USR1` makes it reopen the files by name, so it writes to the new ones.

> [!question]- 6. What does status 499 mean in an nginx log?
> The client closed the connection before nginx sent a response. It is nginx's own code; it often points to a slow backend combined with impatient clients or a shorter timeout in front.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Check, then reload | `sudo nginx -t && sudo systemctl reload nginx` |
| Show full effective config | `sudo nginx -T` |
| Reopen logs | `sudo nginx -s reopen` (sends `USR1`) |
| Status counts | `jq -r .status access.json.log \| sort \| uniq -c` |
| Slowest requests | `jq -r '[.request_time,.uri]\|@tsv' access.json.log \| sort -rn \| head` |
| Errors by backend | `jq -r 'select(.status>=500)\|.upstream_addr' access.json.log \| sort \| uniq -c` |
| Live errors | `tail -F access.json.log \| jq -c 'select(.status>=500)'` |
| Force rotation | `sudo logrotate -f /etc/logrotate.d/nginx` |
| Workers during reload | `ps -o pid,args -C nginx` |

---

## Connections

- **Parent:** [[D04 - Web Servers and Reverse Proxies]]
- **Before this:** [[nginx Configuration in Depth]], [[Reading & Filtering Logs]], [[Log Rotation]]
- **Related:** [[Debugging a Request Hop by Hop]] (logs at each hop), [[Process Signals & Killing Processes]] (`HUP`, `USR1`, `USR2`), [[Caddy, HAProxy & Envoy]]
- **Where this leads:** [[D12 - Observability]] (shipping logs, dashboards and alerts), [[D14 - Reliability and Incident Response]]
