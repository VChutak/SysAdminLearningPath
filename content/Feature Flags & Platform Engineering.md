---
title: "Feature Flags & Platform Engineering"
parent: "[[D10 - GitOps and Deployment Strategies]]"
order: 5
status: sub-node
difficulty: medium
aliases:
  - "Feature flags"
  - "OpenFeature"
  - "Platform engineering"
  - "Internal developer platform"
  - "Golden paths"
  - "Backstage"
tags: [devops, feature-flags, openfeature, platform-engineering]
category: DevOps Roadmap
verified: 2026-12-16
---

# Feature Flags & Platform Engineering

**Parent:** [[D10 - GitOps and Deployment Strategies]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Deploying code and releasing a feature do not have to be the same moment. Feature flags let a deployed feature stay off, turn on for staff first, then for a share of users, and turn off again in seconds without a deployment. Platform engineering takes everything in this spine (repositories, pipelines, GitOps, safe rollouts) and packages it so other teams get it by default. This note evaluates flags with the OpenFeature SDK, including a bug that silently turned a feature off, and describes what a platform team builds.

> [!abstract] What you will be able to do after this note
> - Separate deployment from release with feature flags, and pick the right kind of flag
> - Evaluate flags with the OpenFeature API and an evaluation context, and read the reason
> - Explain why flag errors return the default value, and what that means for safe defaults
> - Keep flag debt under control
> - Explain internal developer platforms, golden paths and Backstage, and what a platform team owns

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CNPA** (Cloud Native Platform Engineering Associate) | Platform engineering, developer portals, golden paths, self-service |
> | **CAPA** | Release practices around Argo (flags are not on the exam) |

---

## 0. Set Up a Practice Area

Python 3 with the OpenFeature SDK 0.11 in a virtual environment. The in-memory provider keeps the example self-contained; in production you plug in a provider for your flag service instead.

```bash
python3 -m venv ~/of && ~/of/bin/pip install openfeature-sdk
```

> [!warning] Not run in the lab
> flagd (OpenFeature's reference flag service) and its Kubernetes operator were not run: the images are on a registry the lab could not reach. Backstage was not installed either.

---

## 1. Deploy Is Not Release

> [!model] Mental model: deploying puts code on servers, a flag decides who runs it
> A feature flag separates two moments that used to be one: **deploy** (the code is on the servers, switched off) and **release** (the flag turns it on, for some users or all). Turning a feature off becomes a configuration change instead of a rollback. Because a flag lookup that fails returns the **default** value, the default must always be the safe choice, usually "off".

| | Deployment | Release |
| :--- | :--- | :--- |
| What | New code runs in production | Users see the new behaviour |
| Controlled by | Git, CI, GitOps, Rollouts | A flag, changed at run time |
| Undo | Revert and redeploy (minutes) | Turn the flag off (seconds) |

With flags, unfinished work can be merged to `main` behind a flag that is off, so trunk-based development works without long feature branches (see [[Branching Workflows & Pull Requests]]). Canary deployments test a version on a share of traffic; flags test a feature on a chosen set of users. They complement each other.

Kinds of flags, by how long they live:

| Kind | Example | Lifetime |
| :--- | :--- | :--- |
| Release | `new-checkout` hidden until finished | Days to weeks, then removed |
| Experiment | Two layouts compared | Until the result is known |
| Operational (kill switch) | Turn off recommendations under load | Long, on purpose |
| Permission | Feature for paying customers | Long; often better as real authorisation |

---

## 2. OpenFeature

OpenFeature (a CNCF project) is a vendor-neutral API for evaluating flags. The code calls the API; a **provider** connects it to a flag service (flagd, LaunchDarkly, Unleash, ConfigCat, a cloud service) or to memory for tests. Switching services means switching the provider, not rewriting every `if`.

```python
from openfeature import api
from openfeature.evaluation_context import EvaluationContext
from openfeature.provider.in_memory_provider import InMemoryProvider, InMemoryFlag
from openfeature.flag_evaluation import FlagResolutionDetails, Reason

def new_checkout(flag, ctx):
    # on for the internal team and for customers in the beta list
    if ctx and ctx.attributes.get("group") in ("staff", "beta"):
        return FlagResolutionDetails(value=True, variant="on", reason=Reason.TARGETING_MATCH)
    return FlagResolutionDetails(value=False, variant="off", reason=Reason.DEFAULT)

api.set_provider(InMemoryProvider({
    "new-checkout": InMemoryFlag("off", {"on": True, "off": False}, context_evaluator=new_checkout),
}))
client = api.get_client("shop")
for user, group in [("ana", "staff"), ("ben", "customer"), ("cy", "beta")]:
    d = client.get_boolean_details("new-checkout", False, EvaluationContext(user, {"group": group}))
    print(f"{user:4} {group:9} new-checkout={d.value!s:5} reason={d.reason} variant={d.variant}")
d = client.get_boolean_details("dark-mode", False)
print(f"unknown flag: value={d.value} reason={d.reason} error={d.error_code}")
```

```text
ana  staff     new-checkout=True  reason=TARGETING_MATCH variant=on
ben  customer  new-checkout=False reason=DEFAULT variant=off
cy   beta      new-checkout=True  reason=TARGETING_MATCH variant=on
unknown flag: value=False reason=ERROR error=FLAG_NOT_FOUND
```

- The **evaluation context** (user id and attributes) is what targeting rules use. The application supplies it on every call, or once per request.
- The **default value** (`False` here) is returned whenever evaluation fails, as for the unknown flag `dark-mode`.
- The **reason** tells you why a value was chosen. Log it; it is how you debug "why does this user see the old page?".

**Practice:**

- [ ] Write a flag with a targeting rule and evaluate it for three users; print value and reason

---

## 3. When a Flag Rule Breaks

The first version of `new_checkout` returned a plain tuple instead of a `FlagResolutionDetails`. Nothing crashed:

```text
Unable to correctly evaluate flag with key: 'new-checkout'
AttributeError: 'tuple' object has no attribute 'error_code'
ana  staff     new-checkout=False reason=ERROR variant=None
ben  customer  new-checkout=False reason=ERROR variant=None
cy   beta      new-checkout=False reason=ERROR variant=None
```

Every user got the default, `False`, with reason `ERROR`. This is by design: a flag system must never take the application down. It has two consequences:

- **Choose defaults that are safe if the flag service is unreachable.** For a release flag that is the old behaviour (`False`). For a kill switch, think about which state is safe under failure.
- **Monitor the reason.** A rise in `ERROR` evaluations is an incident, even though no request failed. OpenFeature hooks can log or count every evaluation.

**Practice:**

- [ ] Break the rule on purpose and confirm that users get the default with reason `ERROR`
- [ ] For three flags you might use, decide the safe default and write it down

---

## 4. Rolling Out with Flags

A typical release of a flagged feature:

1. Deploy with the flag off everywhere (normal GitOps release).
2. Turn it on for staff; then for a beta group.
3. Turn it on for a percentage of users (fractional rollout, stable per user id), watching error rates and business metrics.
4. 100%. Then remove the flag and the old code path in a normal change.

Flag changes are production changes. Record who changed what and when; many teams keep flag definitions in Git (flagd reads a file or a Kubernetes custom resource), so the same review and GitOps flow applies.

**Flag debt.** Every flag doubles the paths through the code. Old release flags that are "on for everyone" for months are dead code with a risk attached: someone turns one off by mistake. Give every release flag an owner and an expiry date, and make removing it part of finishing the feature.

**Practice:**

- [ ] Plan the removal of a release flag: owner, expiry date, the code paths to delete

---

## 5. Platform Engineering

By this point, shipping one service safely needs: a repository layout, a Dockerfile, a CI pipeline with tests and scanning, an image registry, Kubernetes manifests with probes and limits, a GitOps entry, a Rollout with analysis, dashboards and alerts, secrets, and flags. Asking every team to assemble that by hand gives fifty slightly different versions. **Platform engineering** builds it once as a product for internal developers.

| Term | Meaning |
| :--- | :--- |
| **Internal developer platform (IDP)** | The set of tools, templates and APIs a platform team offers so teams can build and run services themselves |
| **Golden path** (paved road) | The supported, well-documented way to do a common task, such as "create a new HTTP service". Optional, but the easiest route |
| **Self-service** | Teams get a repository, pipeline, namespace or database through a form or a pull request, not a ticket |
| **Developer portal** | The front door: catalogue of services and owners, templates, docs, status |
| **Thinnest viable platform** | Start with the smallest thing that removes real pain (often a template and docs), not a big portal |

**Backstage** (CNCF, created at Spotify) is the most common open-source developer portal. Its parts: a **software catalogue** (every service, its owner, its dependencies, described in a `catalog-info.yaml` in each repository), **software templates** (a form that creates a repository from a golden-path template, with CI and GitOps entries already wired), **TechDocs** (docs from Markdown in the repository), and plugins that show Argo CD status, CI runs or alerts next to each service. Commercial portals offer the same ideas.

A golden path for "new service" in the terms of this roadmap might generate:

```text
new service "payments" ->
  repository from template (Dockerfile, tests, CI workflow, catalog-info.yaml)
  GitOps entry: apps/payments/{base,staging,production} + ApplicationSet picks it up
  Rollout with the standard analysis template
  dashboards and alerts from the observability templates
  namespace, quotas, and a secret path in the secret manager
```

What a platform team needs to do well:

- **Treat developers as customers.** Talk to them, measure adoption and time to first deploy, and drop features nobody uses.
- **Keep the escape hatch.** Teams with special needs can leave the golden path, and own the result.
- **Do not hide the platform's failure modes.** When a deploy fails, the developer must see why (the events and messages from this spine), not "contact the platform team".

AI assistants fit naturally into a platform: they can draft a service from the template or open a pull request against the GitOps repository, and the existing review and reconciliation keep them safe.

**Practice:**

- [ ] Sketch the golden path for "new service" in your environment: what gets generated, and where

---

## 6. What You Will Stumble Upon at Work

- **A feature that is "off" for everyone after a flag service outage.** Default values did their job; check that they were the right ones.
- **Flags evaluated in a loop** for every item in a list, each a network call. Evaluate once per request.
- **Hundreds of stale flags** in a mature codebase, and nobody knows which are safe to delete.
- **A portal that nobody opens** because it was built before anyone asked what developers needed.
- **Golden paths that rot**: the template still creates a pipeline with last year's actions and deprecated APIs. Templates need owners and updates like code.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Why does staff user ana not get the new checkout?
> ```text
> Unable to correctly evaluate flag with key: 'new-checkout'
> AttributeError: 'tuple' object has no attribute 'error_code'
> ana  staff     new-checkout=False reason=ERROR variant=None
> ```
> The targeting rule itself failed (it returned the wrong type), so OpenFeature returned the caller's default, `False`, with reason `ERROR`. The application kept working; the feature was silently off for everyone. Fix the rule and alert on `ERROR` reasons.

> [!output] Two users, two different reasons. What does each mean?
> ```text
> ana  staff     new-checkout=True  reason=TARGETING_MATCH variant=on
> ben  customer  new-checkout=False reason=DEFAULT variant=off
> unknown flag: value=False reason=ERROR error=FLAG_NOT_FOUND
> ```
> ana matched a targeting rule (group `staff`). ben matched no rule and got the flag's default variant `off`. `dark-mode` does not exist in the provider, so the caller's default came back with `FLAG_NOT_FOUND`: often a typo in the key.

---

## Self-Check Questions

> [!question]- 1. What can a feature flag do that a canary deployment cannot?
> Choose exactly which users see a feature (staff, a beta list, one customer), and turn it off in seconds without deploying.

> [!question]- 2. Why does a flag evaluation error return the default value instead of raising an error?
> So a broken rule or an unreachable flag service never takes the application down. The price is that failures are silent unless you monitor evaluation reasons.

> [!question]- 3. What makes an old release flag dangerous?
> It keeps a second, untested code path alive. Someone can switch it off by mistake months later, bringing back old behaviour nobody has tested.

> [!question]- 4. What is a golden path, and why is it optional?
> The supported, easiest way to do a common task, with good defaults already wired in. It is optional so teams with real special needs are not blocked; they take responsibility for what they build instead.

---

## Quick Cheat Sheet

| Task | How |
| :--- | :--- |
| Install the Python SDK | `pip install openfeature-sdk` |
| Set a provider | `api.set_provider(provider)` |
| Evaluate with details | `client.get_boolean_details(key, default, EvaluationContext(user_id, attrs))` |
| Debug a value | Print `value`, `variant`, `reason`, `error_code` |
| Service catalogue entry | `catalog-info.yaml` in the repository (Backstage) |

---

## Connections

- **Parent:** [[D10 - GitOps and Deployment Strategies]]
- **Before this:** [[Deployment Strategies & Progressive Delivery]]
- **Related:** [[Branching Workflows & Pull Requests]], [[CI-CD Pipeline Fundamentals]], [[GitOps Principles & Repository Layout]]
- **Where this leads:** [[D12 - Observability]], [[D14 - Reliability and Incident Response]]
