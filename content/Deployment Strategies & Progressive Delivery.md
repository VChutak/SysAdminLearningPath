---
title: "Deployment Strategies & Progressive Delivery"
parent: "[[D10 - GitOps and Deployment Strategies]]"
order: 4
status: sub-node
difficulty: medium
aliases:
  - "Blue/green deployment"
  - "Canary deployment"
  - "Argo Rollouts"
  - "Progressive delivery"
  - "Flagger"
tags: [devops, kubernetes, deployment, argo-rollouts]
category: DevOps Roadmap
verified: 2026-12-16
---

# Deployment Strategies & Progressive Delivery

**Parent:** [[D10 - GitOps and Deployment Strategies]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> A rolling update checks only that new pods pass their readiness probe. A release can pass that check and still return errors to a third of its users. Blue/green and canary deployments limit who sees a new version until it has proven itself, and progressive delivery automates the decision: measure the new version, promote it if it is good, abort it if not. This note compares the strategies and runs them with Argo Rollouts, including an analysis that let a broken release through until the steps were fixed.

> [!abstract] What you will be able to do after this note
> - Choose between recreate, rolling, blue/green and canary for a service
> - Run a blue/green release with a preview Service and manual promotion
> - Run a canary with steps, pauses and an automated analysis that aborts a bad release
> - Explain how canary weights work with and without a traffic router
> - Know where Flagger fits, and what metric-based analysis needs from monitoring

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CAPA** | Argo Rollouts: strategies, analysis, promotion and abort |
> | **CKAD** | Application deployment: blue/green and canary with Deployments and Services |
> | **CNPA** | Safe, self-service delivery on a platform |

---

## 0. Set Up a Practice Area

The kind cluster from [[GitOps with Flux]], and Argo Rollouts 1.11 (controller and the `kubectl argo rollouts` plugin):

```bash
kubectl create namespace argo-rollouts
kubectl apply -n argo-rollouts --server-side \
  -f https://github.com/argoproj/argo-rollouts/releases/download/v1.11.0/install.yaml
```

The test app has a new setting: `ERROR_RATE`. Version `1.3.0` sets it to `0.4`, so about 40% of its requests return HTTP 500 while its health and readiness endpoints stay fine. It looks healthy to Kubernetes and is broken for users.

> [!note] Lab detail
> The controller and plugin were built from source because `quay.io` was not reachable. The first plain `kubectl apply` failed on the CRDs:
> ```text
> CustomResourceDefinition.apiextensions.k8s.io "rollouts.argoproj.io" is invalid: metadata.annotations: Too long: may not be more than 262144 bytes
> ```
> Client-side apply stores the whole object in the `last-applied-configuration` annotation, and these CRDs are larger than the 256 KiB limit. `kubectl apply --server-side` does not use that annotation. You will meet this with many large CRDs.

---

## 1. The Strategies

> [!model] Mental model: expose a little, measure, then expose more
> Every strategy answers one question: how many users see the new version before you know it works? Recreate shows it to everyone at once, with downtime; rolling replaces pods gradually; blue/green keeps the old version ready to switch back to instantly; canary sends a small share of traffic, **measures** it, and only then increases the share, aborting automatically when the metrics say the release is bad.

```flow
title: A canary with analysis
deploy canary | 10% of traffic; any failed analysis aborts to stable
-> analysis passes
increase | 30%, then 60%
-> analysis passes
promote | 100% on the new version
```

| Strategy | How | Two versions at once? | Extra capacity | Rollback |
| :--- | :--- | :--- | :--- | :--- |
| **Recreate** | Stop all old pods, then start new ones | No | None | Redeploy old version; downtime both ways |
| **Rolling** | Replace pods a few at a time (Deployment default) | Yes, briefly | `maxSurge` pods | Roll forward or `rollout undo`; takes as long as the rollout |
| **Blue/green** | Start the full new version beside the old; switch traffic at once | Yes, but only one gets traffic | Double | Switch back instantly while old pods still run |
| **Canary** | Send a small share of traffic to the new version, then increase | Yes, both serve users | Small | Set the canary weight to 0 |

**Recreate** is for apps that cannot run two versions together (a singleton that holds a lock, an incompatible schema change). **Rolling** is the default and fine for most internal services. **Blue/green** suits releases you want to test in production before anyone sees them. **Canary** limits the blast radius of a bad release to a few percent of users and pairs well with automated analysis.

Blue/green and canary need two versions to coexist: the database schema and the APIs must work with both (expand first, contract later).

**Practice:**

- [ ] Explain when you would use recreate instead of rolling

---

## 2. Argo Rollouts

A `Rollout` replaces a Deployment. The pod template is the same; the `strategy` section is richer. The controller manages the ReplicaSets and edits the selectors of your Services to point at the right one.

```text
Deployment  -> rolling update only, checks readiness only
Rollout     -> steps (setWeight, pause, analysis), preview/active Services,
               AnalysisRuns, promote / abort / retry
```

Existing Deployments can be migrated by `workloadRef` (the Rollout references the Deployment's template), so the Deployment can be scaled to zero instead of deleted.

---

## 3. Blue/Green

```yaml
apiVersion: argoproj.io/v1alpha1
kind: Rollout
metadata: {name: web, namespace: canary}
spec:
  replicas: 2
  selector: {matchLabels: {app: web}}
  template:
    metadata: {labels: {app: web}}
    spec:
      containers:
        - name: web
          image: shop/api:1.1.0
          readinessProbe: {httpGet: {path: /ready, port: 8080}, periodSeconds: 2}
  strategy:
    blueGreen:
      activeService: web-active      # users
      previewService: web-preview    # testers, smoke tests
      autoPromotionEnabled: false    # a person or a test promotes
      scaleDownDelaySeconds: 30      # old pods stay 30s after the switch
```

After `kubectl argo rollouts set image web web=shop/api:1.2.0 -n canary`:

```text
$ kubectl argo rollouts get rollout web -n canary
Status:          ॥ Paused
Message:         BlueGreenPause
Strategy:        BlueGreen
Images:          shop/api:1.1.0 (stable, active)
                 shop/api:1.2.0 (preview)
Replicas:
  Desired:       2
  Current:       4
```

Four pods: the full old set and the full new set. Requests from a pod in the namespace:

```text
web-active   -> hello from web-58b94d796d-st9jm version 1.1.0
web-preview  -> hello from web-7d7b945dbf-2zzs7 version 1.2.0
```

Promotion switches the active Service's selector to the new ReplicaSet:

```text
$ kubectl argo rollouts promote web -n canary
rollout 'web' promoted
web-active   -> hello from web-7d7b945dbf-2zzs7 version 1.2.0
```

Until `scaleDownDelaySeconds` passes, the old pods still run, so switching back is instant. Add `prePromotionAnalysis` to run tests against the preview Service before promotion and `postPromotionAnalysis` to watch the active one after.

**Practice:**

- [ ] Run a blue/green Rollout, test the preview Service, promote, and switch back during the delay

---

## 4. Canary with Analysis

The canary Rollout has two Services. The controller points `api-stable` at the stable ReplicaSet and `api-canary` at the new one, so tests can target only the canary:

```yaml
  strategy:
    canary:
      stableService: api-stable
      canaryService: api-canary
      steps:
        - setWeight: 25
        - analysis:
            templates: [{templateName: error-rate}]
            args: [{name: service, value: api-canary.canary.svc.cluster.local}]
        - setWeight: 50
        - pause: {duration: 20s}
        - setWeight: 100
```

The analysis is a Job that sends 40 requests to the canary and fails above 5% errors:

```yaml
apiVersion: argoproj.io/v1alpha1
kind: AnalysisTemplate
metadata: {name: error-rate, namespace: canary}
spec:
  args: [{name: service}]
  metrics:
    - name: http-errors
      count: 1
      failureLimit: 0
      provider:
        job:
          spec:
            backoffLimit: 0
            template:
              spec:
                restartPolicy: Never
                containers:
                  - name: check
                    image: shop/api:1.1.0
                    command:
                      - python
                      - -c
                      - |
                        import urllib.request, sys
                        url = "http://{{args.service}}/"
                        bad = 0
                        for i in range(40):
                            try: urllib.request.urlopen(url, timeout=2)
                            except Exception: bad += 1
                        rate = bad / 40
                        print(f"{bad}/40 requests failed ({rate:.0%})")
                        sys.exit(1 if rate > 0.05 else 0)
```

A good release, `1.2.0`, paused at 50% and then completed:

```text
Status:          ॥ Paused
Message:         CanaryPauseStep
  Step:          3/5
  SetWeight:     50
  ActualWeight:  50
Images:          shop/api:1.1.0 (stable)
                 shop/api:1.2.0 (canary)
│  └──α api-85796864d-2-1    AnalysisRun  ✓ Successful
$ kubectl -n canary logs job/...http-errors.1
0/40 requests failed (0%)
```

### The analysis that passed a broken release

Then the broken `1.3.0`. It went to 100%:

```text
Status:          ✓ Healthy
  Step:          5/5
Images:          shop/api:1.3.0 (stable)
│  └──α api-5f9cb8756c-3-1   AnalysisRun  ✓ Successful
$ kubectl -n canary logs job.batch/bdc4eb96-...http-errors.1
0/40 requests failed (0%)
```

The same pods returned 500 for 9 of 20 requests when tested by hand afterwards. The controller's log and the Job's timestamps explain it:

```text
08:25:04 delaying service switch from 85796864d to 5f9cb8756c: ReplicaSet has zero availability  service=api-canary
JOB                                                 START                 DONE
bdc4eb96-4d92-4e62-a146-9de9a3bd2716.http-errors.1  2026-12-16T08:25:05Z  2026-12-16T08:25:08Z
```

At step 1 the canary pod was not ready yet, so the controller left `api-canary` pointing at the previous canary, which was the good `1.2.0`. The analysis started one second later and tested the old version. It passed, and the controller promoted the bad one.

The fix: give the canary time to become ready and receive traffic before measuring. A pause after `setWeight` does that:

```yaml
      steps:
        - setWeight: 25
        - pause: {duration: 20s}
        - analysis: ...
```

With the pause, the same release was stopped:

```text
Status:          ✗ Degraded
Message:         RolloutAborted: Rollout aborted update to revision 5: Step-based analysis phase error/failed: Metric "http-errors" assessed Failed due to failed (1) > failureLimit (0)
  Step:          0/6
  SetWeight:     0
Images:          shop/api:1.2.0 (stable)
$ kubectl -n canary logs job.batch/6c3f9410-...http-errors.1
15/40 requests failed (38%)
```

The canary was scaled down, `api-stable` kept pointing at `1.2.0`, and the Rollout is Degraded until Git (or `kubectl argo rollouts retry` / a new image) says otherwise. Other ways to avoid the race: run the analysis in the background for the whole rollout (`strategy.canary.analysis` with `startingStep`), or use `initialDelay` on the metric.

The lesson goes beyond this tool: **check that your check can fail.** Run every new analysis once against a version you know is broken.

**Practice:**

- [ ] Write a canary with an analysis step, and test it against a version you know is broken
- [ ] Reproduce the race: analysis directly after `setWeight`, then fix it with a pause or background analysis

---

## 5. Weights and Traffic Routing

In the lab there was no traffic router. `setWeight: 25` with 4 replicas meant 1 canary pod and 3 stable pods behind a Service that selected both, so about a quarter of requests reached the canary. That is approximate (it depends on connections, not requests) and cannot go below one pod.

With a traffic router, Argo Rollouts sets exact weights in the routing layer while scaling pods separately: Gateway API (through a plugin), Istio, Linkerd (SMI), NGINX, AWS ALB, Traefik. The router can also send selected users (a header, a cookie) to the canary. The Gateway API weights from [[Services, DNS & Gateway API]] are exactly what the plugin edits.

> [!warning] Not run in the lab
> Traffic routing through the Gateway API plugin or a service mesh was not tested; all weights here were replica-based.

**Practice:**

- [ ] Write down how the canary weight is applied in your setup (replicas or a traffic router)

---

## 6. Metric-Based Analysis and Flagger

The Job-based check sent its own traffic. In production you analyse real traffic, from monitoring:

```yaml
  metrics:
    - name: success-rate
      interval: 1m
      count: 5
      successCondition: result[0] >= 0.99
      failureLimit: 1
      provider:
        prometheus:
          address: http://prometheus.monitoring:9090
          query: |
            sum(rate(http_requests_total{service="api-canary",code!~"5.."}[2m]))
            /
            sum(rate(http_requests_total{service="api-canary"}[2m]))
```

That needs metrics labelled by version (see [[D12 - Observability]]) and enough traffic for the numbers to mean something: a canary that saw 20 requests in five minutes proves little.

**Flagger** is the Flux family's progressive delivery tool. Instead of replacing the Deployment, it watches it and creates the primary and canary copies itself; it always needs a traffic router or a mesh and analyses Prometheus metrics. Teams using Flux often choose Flagger; teams using Argo CD, Argo Rollouts. Both work with either GitOps tool.

> [!warning] Not run in the lab
> Prometheus-based analysis and Flagger were not tested: there was no monitoring stack in the cluster, and Flagger's images are on a registry the lab could not reach.

---

## 7. GitOps and Rollouts Together

With Argo CD or Flux, the image change still comes from Git. The Rollout then decides how fast it reaches users. If analysis aborts, the cluster runs the old version while Git asks for the new one: Argo CD shows the app as Degraded, Flux shows the Kustomization's health check failing. Revert the commit so Git and the cluster agree again; do not leave an aborted Rollout as the "rollback".

---

## 8. What You Will Stumble Upon at Work

- **A canary that never sees traffic** (low-traffic service at night). The analysis passes on no data; require a minimum request count.
- **Sticky sessions or long-lived connections** (WebSockets, gRPC) that keep users on one version regardless of weights.
- **Blue/green and the database.** Both colours share one database; the new schema must work with the old code until promotion is final.
- **Costs.** Blue/green doubles capacity during the release; plan quotas and cluster autoscaling for it.
- **Analysis owned by nobody.** Thresholds copied from a blog post, never tested against a bad release.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] What does each Service serve right now, and what happens on promote?
> ```text
> Status:          ॥ Paused
> Message:         BlueGreenPause
> Images:          shop/api:1.1.0 (stable, active)
>                  shop/api:1.2.0 (preview)
>   Desired:       2
>   Current:       4
> ```
> `web-active` (users) serves 1.1.0, `web-preview` serves 1.2.0, and both full sets of pods run. Promote switches the active Service to 1.2.0 at once; the old pods stay for `scaleDownDelaySeconds` so you can switch back.

> [!output] Why was the release stopped, and what do users get now?
> ```text
> Status:          ✗ Degraded
> Message:         RolloutAborted: Rollout aborted update to revision 5: Step-based analysis phase error/failed: Metric "http-errors" assessed Failed due to failed (1) > failureLimit (0)
>   SetWeight:     0
> Images:          shop/api:1.2.0 (stable)
> 15/40 requests failed (38%)
> ```
> The analysis Job measured 38% errors on the canary, above the 5% limit, and `failureLimit: 0` allows no failed measurement. The controller aborted, set the canary weight to 0 and scaled it down. Users get 1.2.0. Git still asks for the bad version, so revert it.

> [!output] The analysis passed, but the new version fails 40% of requests. How?
> ```text
> 08:25:04 delaying service switch from 85796864d to 5f9cb8756c: ReplicaSet has zero availability  service=api-canary
> JOB                                   START                 DONE
> bdc4eb96-...http-errors.1             2026-12-16T08:25:05Z  2026-12-16T08:25:08Z
> 0/40 requests failed (0%)
> ```
> The canary Service still pointed at the previous ReplicaSet because the new pod was not ready, and the analysis started one second later, so it tested the old version. Pause after `setWeight` (or run background analysis with a delay) so the canary is serving before you measure.

---

## Self-Check Questions

> [!question]- 1. Why can a rolling update ship a release that is broken for users?
> It only checks readiness probes. A version that starts and answers `/ready` but returns errors on real requests passes, and the rollout completes.

> [!question]- 2. What is the main cost of blue/green, and what is its main benefit?
> Double capacity during the release. In return, the switch and the switch back are instant, and the new version can be tested before users see it.

> [!question]- 3. With 4 replicas and no traffic router, what does `setWeight: 10` do?
> It still runs at least one canary pod, which gets about a quarter of the traffic, not 10%. Exact small weights need a traffic router.

> [!question]- 4. How do you know your analysis can catch a bad release?
> Run it against a version that is known to be broken (an error rate setting, a fault-injection flag) and check that it aborts.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Watch a rollout | `kubectl argo rollouts get rollout NAME -n NS --watch` |
| New image | `kubectl argo rollouts set image NAME CONTAINER=IMAGE -n NS` |
| Continue a pause, promote | `kubectl argo rollouts promote NAME -n NS` (`--full` skips all steps) |
| Stop and go back | `kubectl argo rollouts abort NAME -n NS` |
| Try again after abort | `kubectl argo rollouts retry rollout NAME -n NS` |
| Analysis results | `kubectl get analysisrun -n NS`, `kubectl describe analysisrun NAME` |
| Large CRDs | `kubectl apply --server-side -f FILE` |

---

## Connections

- **Parent:** [[D10 - GitOps and Deployment Strategies]]
- **Before this:** [[GitOps with Argo CD]]
- **Next:** [[Feature Flags & Platform Engineering]]
- **Related:** [[Kubernetes Architecture & Workloads]] (rolling updates), [[Services, DNS & Gateway API]] (weighted routes), [[Resources, Probes & Autoscaling]] (probes)
- **Where this leads:** [[D12 - Observability]], [[D14 - Reliability and Incident Response]]
