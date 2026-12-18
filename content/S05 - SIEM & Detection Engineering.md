---
title: "S05 - SIEM & Detection Engineering"
parent: "[[Security Roadmap]]"
order: 205
status: core-concept
track: security
planned: true
requires:
  - "[[S04 - Network Security Monitoring]]"
  - "[[14 - Logs Management]]"
tags: [security, roadmap, planned]
category: Security Roadmap
verified: 2026-12-18
---

# S05 - SIEM & Detection Engineering

**Parent:** [[Security Roadmap]] | **Previous:** [[S04 - Network Security Monitoring]] | **Next:** [[S06 - SOC Operations]]

> [!info] Planned spine
> Turn logs into alerts that fire on real attacks and stay quiet otherwise.
>
> No notes yet. This page is the outline to fill in.

## Before you start

Builds on (learn these first):

- [[S04 - Network Security Monitoring]]
- [[14 - Logs Management]]

Already in your notes:

- [[Centralized Logging]]
- [[Auditd]]
- [[Monitoring]]

## What this spine will cover

- A SIEM in a lab: Wazuh, or the Elastic stack with Elastic Security
- Onboarding sources and normalising fields (Elastic Common Schema, OCSF)
- Writing detections in Sigma and converting them for your SIEM
- Detection-as-code: rules in Git, tests with sample events, review and CI
- Tuning: baselines, allow-lists with expiry, measuring false positives
- Mapping coverage to ATT&CK and finding the gaps
- Correlation and risk-based alerting instead of one alert per event

## Certifications

- Blue Team Level 1 (SIEM domain)
- Microsoft SC-200 (Sentinel and KQL)
- CompTIA CySA+

## Topics

Add the topic notes of this spine here as you write them (they become its sub-pages).
