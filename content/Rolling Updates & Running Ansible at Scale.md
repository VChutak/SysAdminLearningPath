---
title: "Rolling Updates & Running Ansible at Scale"
parent: "[[D08 - Config Management at Scale]]"
order: 4
status: sub-node
difficulty: medium
aliases:
  - "Ansible serial"
  - "Rolling updates with Ansible"
  - "AWX"
  - "Execution environments"
tags: [devops, ansible, config-management, deployment, performance]
category: DevOps Roadmap
verified: 2026-12-15
---

# Rolling Updates & Running Ansible at Scale

**Parent:** [[D08 - Config Management at Scale]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Running a playbook against every server at once is fine until one change breaks all of them at once. This note changes servers in batches and stops the rollout at the first failure, using a real failed production run. It then covers what makes runs fast and safe with hundreds of hosts (`forks`, pipelining, fact caching, `--limit`, tags), and where Ansible runs in a team: CI, AWX or Automation Platform, execution environments and Event-Driven Ansible.

> [!abstract] What you will be able to do after this note
> - Roll out changes in batches with `serial` and stop on failure with `max_fail_percentage`
> - Take hosts out of the load balancer during their batch with `delegate_to`
> - Target safely with `--limit`, tags, `--list-hosts` and `--start-at-task`
> - Make large runs faster with `forks`, pipelining, fact caching and strategies
> - Explain AWX, execution environments, `ansible-navigator` and Event-Driven Ansible

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **RHCE (EX294)** | Parallelism (`forks`, `serial`); tags; delegation; error handling with blocks |

---

## 0. Set Up a Practice Area

The project from the earlier notes with three production hosts. The web play takes its batch size from a variable so it can be changed per run:

```yaml
- name: Web servers
  hosts: web
  serial: "{{ web_serial | default('100%') }}"
  max_fail_percentage: 0
  roles:
    - web
  post_tasks:
    - name: Check the health endpoint
      ansible.builtin.uri:
        url: "http://127.0.0.1:{{ web_port }}/healthz"
        return_content: true
      register: health
      failed_when: health.content != "ok\n"
```

---

## 1. Batches and Stopping on Failure

> [!model] Mental model: change a few, check, then the next few
> With `serial`, a play runs on one batch of hosts at a time instead of all at once. Each batch is taken out of the load balancer, updated, checked, and put back before the next batch starts; if too many hosts fail (`max_fail_percentage`), the play stops and most of the fleet is untouched. Users never lose more capacity than one batch.

```flow
title: serial: 2 on a fleet of six web servers
batch 1: web1, web2 | out of the LB, update, test, back in
-> healthy
batch 2: web3, web4 | the same steps
-> healthy
batch 3: web5, web6 | done
```

If any batch fails more than `max_fail_percentage` allows, the play stops there and the remaining hosts are never touched.

| Setting | Effect |
| :--- | :--- |
| `serial: 1` | One host at a time: the whole play runs on it, then the next |
| `serial: "25%"` | A quarter of the hosts per batch |
| `serial: [1, 5, "50%"]` | A canary host, then 5, then half of the rest per batch |
| `max_fail_percentage: 0` | Any failure in a batch stops the rollout |
| `any_errors_fatal: true` | Any failure stops all hosts immediately, even mid-batch |

To test it, `web-prd-2` was broken on purpose: a file where nginx wants its web root directory. Then:

```bash
ansible-playbook -i inventories/production playbooks/site.yml -e web_serial=1
```

```text
PLAY [Web servers] *************************************************************
TASK [web : Install nginx] *****************************************************
changed: [web-prd-1]
...
PLAY [Web servers] *************************************************************
TASK [web : Install nginx] *****************************************************
fatal: [web-prd-2]: FAILED! => {"changed": false, ... "rc": 100, "stderr": "debconf: delaying package configuration,
since apt-utils is not installed\nE: Sub-process /usr/bin/dpkg returned an error code (1)\n", ...
"mkdir: cannot create directory '/var/www/html': File exists" ...}

NO MORE HOSTS LEFT *************************************************************

PLAY RECAP *********************************************************************
web-prd-1                  : ok=12   changed=9    unreachable=0    failed=0    skipped=0    rescued=0    ignored=0
web-prd-2                  : ok=5    changed=3    unreachable=0    failed=1    skipped=0    rescued=0    ignored=0
web-prd-3                  : ok=4    changed=3    unreachable=0    failed=0    skipped=0    rescued=0    ignored=0
```

Read the recap: `web-prd-1` was fully done (`ok=12`), `web-prd-2` failed, and `web-prd-3` only ran the baseline play (`ok=4`); the web play never touched it. One broken host, two serving the old version, nobody serving a half-configured one. The cause sat deep in the apt output: nginx's package script could not create `/var/www/html`. After fixing the host, the same command finished the rollout:

```text
web-prd-1                  : ok=11   changed=0    unreachable=0    failed=0    skipped=0    rescued=0    ignored=0
web-prd-2                  : ok=12   changed=5    unreachable=0    failed=0    skipped=0    rescued=0    ignored=0
web-prd-3                  : ok=12   changed=6    unreachable=0    failed=0    skipped=0    rescued=0    ignored=0
```

Without `serial`, all three hosts would have run in parallel, and with a bad change all three would have failed together.

**Practice:**

- [ ] Roll out to three hosts with `serial: 1` and a health check
- [ ] Break one host and confirm the rollout stops before the next host

---

## 2. Out of the Load Balancer and Back

With a load balancer in front, drain each host before changing it and add it back only once its health check passes:

```yaml
  pre_tasks:
    - name: Drain from the load balancer
      community.general.haproxy:
        state: disabled
        host: "{{ inventory_hostname }}"
        backend: web
      delegate_to: "{{ item }}"
      loop: "{{ groups['lb'] }}"

  post_tasks:
    - name: Health check   # as above
      ...
    - name: Back into the load balancer
      community.general.haproxy:
        state: enabled
        host: "{{ inventory_hostname }}"
        backend: web
      delegate_to: "{{ item }}"
      loop: "{{ groups['lb'] }}"
```

`delegate_to` runs a task on another host (the load balancer) on behalf of the current one. For cloud load balancers, delegate to `localhost` and call the cloud module.

> [!warning] Not run in the lab
> The HAProxy drain was not run; the lab had no load balancer in front of the containers.

Use `block` / `rescue` / `always` when a failure needs clean-up, for example putting the host back even if the change failed.

---

## 3. Targeting Safely

```bash
ansible-playbook -i inventories/production playbooks/site.yml --list-hosts       # who would be touched
ansible-playbook -i inventories/production playbooks/site.yml --list-tasks       # what would run
ansible-playbook ... --limit web-prd-1                                           # one host
ansible-playbook ... --limit 'web:!web-prd-3'                                    # a group minus one host
ansible-playbook ... --tags nginx                                                # only tasks tagged nginx
ansible-playbook ... --start-at-task 'web : Configure nginx'                     # resume after a fix
```

The lab's `--list-tasks`:

```text
  play #1 (all): Baseline for every host	TAGS: []
    tasks:
      baseline : Create admin users	TAGS: []
      baseline : Allow admins to use sudo without a password	TAGS: []
      baseline : Write the message of the day	TAGS: []

  play #2 (web): Web servers	TAGS: []
    tasks:
      web : Install nginx	TAGS: []
      web : Deploy the site	TAGS: []
      web : Configure nginx	TAGS: []
      web : Write the index page	TAGS: []
      web : Start nginx and enable it at boot	TAGS: []
      Check the health endpoint	TAGS: []
```

No tags yet, so `--tags` would select nothing. Tag roles where they are applied (`roles: [{ role: web, tags: [web] }]`) so a whole role can be selected. A failed run leaves a retry list only if `retry_files_enabled = True`; `--limit @site.retry` reruns the failed hosts.

**Practice:**

- [ ] Use `--list-hosts`, `--limit` and `--start-at-task`
- [ ] Tag a role and run only that role

---

## 4. Making Large Runs Fast

| Lever | Setting | Effect |
| :--- | :--- | :--- |
| Parallel hosts | `forks = 50` in `ansible.cfg` | Default is 5: a 500-host run does 5 at a time |
| Fewer SSH round trips | `pipelining = True` | Sends modules over the existing connection; needs `requiretty` off in sudoers |
| Reuse connections | SSH `ControlPersist` (on by default) | No new handshake per task |
| Facts | `gather_facts: false`, or `gathering = smart` with `fact_caching = jsonfile` | Skip or cache the slowest step |
| Do not wait for the slowest host | `strategy: free` | Each host runs ahead on its own (not with rolling updates) |
| Long tasks | `async` + `poll: 0` | Start a task on all hosts, check back later |
| Find the slow part | `callbacks_enabled = ansible.posix.profile_tasks` | Prints the time of each task |

The control node needs memory for `forks`: each fork is a Python process.

> [!warning] Not run in the lab
> Timings at scale were not measured; the lab had five containers.

**Practice:**

- [ ] Turn on `profile_tasks` and find your slowest task

---

## 5. Where Ansible Runs in a Team

**From CI.** A pipeline runs lint and Molecule on pull requests and the playbook after merge, with SSH keys and the vault password from the CI secret store. Same idea as Terraform in [[Testing & Scanning Infrastructure Code]].

**AWX / Red Hat Ansible Automation Platform.** A web service that runs playbooks: role-based access ("the support team may run the restart job on staging"), credentials stored centrally and never shown to users, schedules, an audit log of who ran what, and an API for other tools. AWX is the open-source upstream.

**Execution environments.** A container image with a specific ansible-core, collections and Python libraries. Everyone, CI and AWX run the same image, which ends "works on my laptop". Build with `ansible-builder`, run locally with `ansible-navigator run site.yml --eei <image>`.

**Event-Driven Ansible.** Rulebooks listen to events (an alert from monitoring, a webhook) and run a job when a condition matches, for example restart a service when its health check fails twice, and open a ticket if that does not help.

```yaml
# rulebook.yml (shape)
- name: Restart on failed health checks
  hosts: all
  sources:
    - ansible.eda.alertmanager:
        host: 0.0.0.0
        port: 5000
  rules:
    - name: Web down
      condition: event.alert.labels.alertname == "WebDown"
      action:
        run_job_template:
          name: restart-web
          organization: ops
```

> [!warning] Not run in the lab
> AWX, execution environments, `ansible-navigator` and Event-Driven Ansible were not run: their images come from registries the lab could not reach.

---

## 6. What You Will Stumble Upon at Work

- **A run against all production hosts at once** because nobody set `serial`. Make batches the default for any play that restarts services.
- **`forks = 5`** on a 1,000-host fleet, and an hour-long run. Raise it and enable pipelining.
- **Changes started from laptops** with personal keys and no record. Move them into CI or AWX.
- **`--limit` typos** that match nothing, or everything. Check with `--list-hosts` first.
- **Automatic remediation loops**: an event-driven restart that keeps firing. Add rate limits and escalate to a person after a few tries.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] The rollout stopped. Which hosts got the new web configuration?
> ```text
> NO MORE HOSTS LEFT *************************************************************
> PLAY RECAP *********************************************************************
> web-prd-1                  : ok=12   changed=9    unreachable=0    failed=0
> web-prd-2                  : ok=5    changed=3    unreachable=0    failed=1
> web-prd-3                  : ok=4    changed=3    unreachable=0    failed=0
> ```
> Only `web-prd-1`. With `serial: 1` and `max_fail_percentage: 0`, the failure on `web-prd-2` stopped the play, so `web-prd-3` ran just the baseline play (4 tasks) and never started the web play. Fix `web-prd-2` and rerun the same command.

> [!output] The task is "Install nginx" and dpkg failed. What is the actual cause?
> ```text
> "stderr": "debconf: delaying package configuration, since apt-utils is not installed\nE: Sub-process /usr/bin/dpkg returned an error code (1)\n"
> ...
> Setting up nginx-common (1.24.0-2ubuntu7.23) ...
> mkdir: cannot create directory '/var/www/html': File exists
> dpkg: error processing package nginx-common (--configure):
> ```
> The debconf line is a harmless warning. The real error is further down: the package script could not create `/var/www/html` because a file with that name already exists. Read past the first line of `stderr`; the full `stdout` usually holds the cause.

---

## Self-Check Questions

> [!question]- 1. What is the difference between `serial` and `forks`?
> `forks` is how many hosts Ansible talks to at once. `serial` is how many hosts go through the whole play before the next batch starts. `serial` is about safety, `forks` about speed.

> [!question]- 2. What does `serial: [1, 5, "50%"]` do?
> The first batch is one host (a canary), the second five hosts, then batches of half of the hosts until all are done.

> [!question]- 3. Why delegate the load balancer task?
> The change concerns the web host, but the command must run on the load balancer. `delegate_to` runs it there while keeping the web host's variables.

> [!question]- 4. What problem do execution environments solve?
> Different ansible-core, collection and Python versions on different machines. An execution environment is one image that everyone uses.

---

## Quick Cheat Sheet

| Task | Command or setting |
| :--- | :--- |
| Batches | `serial: 1`, `serial: "25%"`, `serial: [1, 5, "50%"]` |
| Stop on failure | `max_fail_percentage: 0`, `any_errors_fatal: true` |
| Who and what | `--list-hosts`, `--list-tasks`, `--list-tags` |
| Narrow down | `--limit`, `--tags`, `--skip-tags`, `--start-at-task` |
| Speed | `forks`, `pipelining = True`, `fact_caching`, `strategy: free` |
| Timing | `callbacks_enabled = ansible.posix.profile_tasks` |
| Run on another host | `delegate_to:`, `run_once: true` |

---

## Connections

- **Parent:** [[D08 - Config Management at Scale]]
- **Before this:** [[Testing Ansible with Lint & Molecule]]
- **Next:** [[Where Config Management Fits]]
- **Related:** [[Load Balancing, Health Checks & CDNs]], [[Patch Management]], [[Building & Releasing from CI]]
- **Where this leads:** [[D10 - GitOps and Deployment Strategies]], [[D12 - Observability]]
