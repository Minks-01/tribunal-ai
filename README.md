# Tribunal AI

*An AI deployment review panel that combines multiple specialist agents into a deterministic decision pipeline.*

## Project Overview

A single AI review pass can miss issues, soften its own findings, or give a different answer to the same question each time. That makes it hard to trust, or reproduce, an AI code review on its own.

Tribunal AI addresses this with three independent specialist agents, an evidence-based validator, and a consensus engine that computes the final score and verdict in deterministic code rather than another prompt.

It reviews source code and returns a score, a verdict (Deploy / Review Required / Blocked), and a list of findings. It can also generate a corrected version of the code and re-check that version automatically.

## Tech Stack

- **Next.js** (App Router) — frontend and API routes
- **React**
- **TypeScript**
- **Tailwind CSS** — styling
- **Anthropic Claude API** — the three specialist agents and secure-version generation
- **Jest** — automated test suite covering the vote validator, consensus engine, blocking rules, finding merge, Panel Agreement, and the frontend's presentation-logic helpers

## Why this project

The goal is a review result you can trust and reproduce — one where the score and verdict come from checkable rules applied to evidence, not from a single unverified model response.

Tribunal AI is not meant to replace human code review. It is meant to provide a transparent, explainable, and reproducible starting point that engineers can use to make their own decisions with more confidence.

## Design Principles

**Three specialist agents.** Bug Hunter, Security Sentinel, and Performance Architect are three separate reviews, each with its own narrow focus, run as three independent model calls rather than one shared conversation. None of them see the others' output before consensus, so one agent can't be talked out of a finding by context meant for a different specialty.

**Validator.** The model's own severity and vote are not trusted by default. Each finding is checked against a second, independent signal: pattern matching on the finding's description text. The stricter of the two always wins for severity, and the same escalation applies to the agent's overall vote. A CRITICAL vote is the one exception in the other direction: it is only ever accepted when at least one of that agent's own findings actually carries critical-severity evidence — an unsupported CRITICAL self-report is capped down to whatever the evidence supports, rather than trusted on its word alone.

**Consensus-based decisions.** The score and verdict are not asked from the model. A separate consensus stage merges the findings from all three agents, removes duplicates, and computes the result with fixed, tested logic.

**Deployment gates.** A small set of categories — SQL injection, remote code execution, hardcoded secrets, authentication bypass — force a Blocked verdict regardless of the score. This is a fixed rule set, not a prompt instruction the model could ignore.

**Vote floor.** Independently of the category gates above, any specialist agent's validated CRITICAL vote floors the verdict at Review Required — the verdict can never read Deploy while an agent's evidence-backed vote is CRITICAL. All three agents are checked identically, and this floor never produces a Blocked verdict on its own; Block stays reserved exclusively for the deployment gates.

**Evidence-based findings.** Every finding carries a severity, a category, a description, and a confidence value. Corrections made by the validator are recorded and shown, not applied silently.

**Panel Agreement.** Panel Agreement reflects how the three independent specialist agents agreed with each other. It is an additional transparency signal and does not affect the score or deployment decision. It answers one question only — how many distinct votes the panel reached (Unanimous, Majority, or Split) — and never measures how far apart those votes are; that detail is already visible in the vote grid and findings. When quorum is incomplete — fewer than three agents respond — it shows Limited Evidence instead, since agreement isn't a meaningful measurement from fewer than all three independent opinions.

**Re-run integrity.** "Re-run Tribunal" sends the exact code just generated back through the same review pipeline, so the new result reflects the generated code, not the original. Every agent call runs at `temperature: 0`, so re-analysing unchanged code produces the same findings rather than sampling noise.

**AI assists, it doesn't replace engineering judgement.** Tribunal AI surfaces evidence and applies consistent rules — it does not deploy code and does not claim a fix is safe on its own authority. Both the diff view and the fix workflow remind the user to review the output before using it.

## Architecture

```
Developer
   ↓
Tribunal AI
   ↓
Three Specialist Agents
   ↓
Validator
   ↓
Consensus Engine
   ↓
Deployment Decision
   ↓
(Optional)
Generate Secure Version
   ↓
Re-run Tribunal
```

- **Three Specialist Agents** review the code in parallel, each from a single, focused perspective.
- **Validator** checks every finding and every vote against pattern-matched evidence, keeping the stricter result.
- **Consensus Engine** merges the findings across agents, removes duplicates, and computes a score and verdict from fixed rules — including a floor that keeps the verdict from reading Deploy while any agent's validated vote is CRITICAL. It also derives Panel Agreement from the same agent votes, entirely separately from the score and verdict.
- **Deployment Decision** is the final output: a score, a verdict, and the findings behind it.
- **Generate Secure Version** (optional) uses the findings to produce a corrected version of the code.
- **Re-run Tribunal** sends that generated code through the same pipeline again, producing an independent, fresh result.

## User Workflow

**Analyse Code → Executive Summary → Detailed Reports → Generate Secure Version → Re-run Tribunal**

- **Analyse Code** starts the pipeline described above.
- **Executive Summary** shows the score, verdict, and top findings first, so you get the headline without reading every report.
- **Detailed Reports** are available on demand — full per-agent findings and reasoning, for anyone who wants to verify the summary rather than just trust it.
- **Generate Secure Version** turns findings into a concrete next step: a candidate fix targeted at what was actually reported, not a generic rewrite.
- **Re-run Tribunal** closes the loop. Instead of trusting the model's own claim that the code is fixed, the generated code is sent through the identical, independent pipeline and gets its own fresh score and verdict.

This order exists so the user is never asked to trust an AI claim without a way to check it.

## Project Evolution

Tribunal AI is the next iteration of the AI Deployment Review Panel. The original project relied on a single AI review. Tribunal AI evolved into a multi-agent architecture with deterministic validation and consensus-based decision making.

The engineering changes from the earlier version:

- **Multi-agent review** — the original AI Deployment Review Panel relied on a single AI review. Tribunal AI separates the review into three independent specialist agents, each focused on a different area of software quality. The AI proposes findings, while the validator, consensus engine, and application logic independently compute the final score and deployment decision using deterministic rules. This separation improves consistency, transparency, and explainability across the review process.
- **Validator** — introduced as a new layer. The earlier version only escalated a small number of keyword patterns on the frontend; the validator now checks every finding's severity and every agent's vote against pattern-matched evidence.
- **Deterministic decisions** — the score and verdict used to be extracted from the model's own free-text response. They are now computed by tested functions from structured data.
- **Secure Version generation** — the fix step now receives the actual findings, in priority order, with mandatory issues flagged, instead of only the original code and a generic "fix everything" instruction.
- **Improved UX** — added an explicit re-run step that verifies a generated fix rather than assuming it worked, and a clear "nothing left to do" state when the verdict is Deploy.
- **Better explainability** — every agent's reasoning is visible, validator corrections are shown rather than applied silently, and the verdict states which specific finding or gate caused it.

## Features

- Single-click code review across three independent agents.
- Deterministic score (0–100) and verdict (Deploy / Review Required / Blocked).
- Mandatory deployment gates for specific vulnerability categories.
- Panel Agreement indicator (Unanimous / Majority / Split / Limited Evidence).
- Executive Summary with expandable Detailed Reports per agent.
- Generate Secure Version, with a diff view against the original code.
- Re-run Tribunal on the generated code.
- Partial-evidence handling if an agent fails to respond.

## Key Takeaways

- **Multi-agent review** — three independent specialists, each scoped to one category of risk.
- **Deterministic validation** — severity, votes, score, and verdict all come from fixed, tested logic, not free-text model output.
- **Evidence-based reporting** — every finding and every correction is visible and traceable.
- **AI assists developers rather than replacing engineering judgement** — Tribunal AI produces a decision to review, not a decision to trust blindly.

## Future Improvements

- Configurable deployment-gate categories.
- Saved review history to compare runs over time.
- Additional specialist agents (for example, accessibility or licensing).
- Automatic runs on pull requests via CI.

## Screenshots

### Deployment Decision
The final deployment decision, including the overall score, verdict, and the independent assessments from all three specialist agents.

![Deployment Decision](docs/screenshots/deployment-decision.png)

### Executive Summary
A concise overview of the most important findings and the recommended next action.

![Executive Summary](docs/screenshots/executive-summary.png)

### Detailed Reports
Detailed evidence, reasoning, and findings reported by each specialist agent.

![Detailed Reports](docs/screenshots/detailed-reports.png)

### Generate Secure Version
An AI-generated secure draft shown as a diff, ready for independent re-validation.

![Generate Secure Version](docs/screenshots/generate-secure-version.png)
