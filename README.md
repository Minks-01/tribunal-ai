# Tribunal AI — Multi-Agent Code Review

Week 012 rebuild of the AI Deployment Review Panel. A deterministic, explainable code review system where **3 independent specialist agents vote** and a **consensus engine** decides whether to **DEPLOY**, **REVIEW**, or **BLOCK**.

## Architecture

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│  Bug Hunter │     │   Security  │     │ Performance │
│  (Agent 1)  │     │  Sentinel   │     │  Architect  │
│  🐛         │     │  🔒         │     │  ⚡         │
└──────┬──────┘     └──────┬──────┘     └──────┬──────┘
       │                   │                   │
       └───────────────────┼───────────────────┘
                           ▼
                  ┌─────────────────┐
                  │ Vote Validator  │
                  │ (evidence-based │
                  │  vote derivation)│
                  └────────┬────────┘
                           ▼
                  ┌─────────────────┐
                  │ Consensus Engine│
                  │ (quorum-aware)  │
                  └────────┬────────┘
                           ▼
                  ┌─────────────────┐
                  │  DEPLOY/REVIEW/ │
                  │     BLOCK       │
                  └─────────────────┘
```

## The Three Agents

Each agent is a **separate API call** with its own system prompt and domain expertise. They run **in parallel** with **graceful degradation**.

### 1. Bug Hunter 🐛
**Focus:** Logic errors, runtime failures, edge cases
- Null/undefined dereferences and missing guards
- Type mismatches and unsafe casts
- Race conditions in async code
- Off-by-one errors and boundary issues
- Missing error handling (`try/catch`, promise rejections)

### 2. Security Sentinel 🔒
**Focus:** Vulnerabilities and security gaps
- Hardcoded secrets, API keys, tokens, passwords
- SQL injection, NoSQL injection, command injection
- XSS, CSRF, clickjacking
- Missing authentication/authorization
- Insecure deserialization, path traversal, SSRF
- Weak cryptography (MD5, SHA1, no salt)
- Overly permissive CORS
- Sensitive data exposure (PII in logs)

### 3. Performance Architect ⚡
**Focus:** Scalability and resource efficiency
- Time complexity problems (O(n²) loops, nested iterations)
- Memory leaks (unclosed connections, event listeners)
- N+1 query problems
- Blocking sync operations in async contexts
- Missing caching or redundant computations
- Inefficient data structures
- Unbounded recursion risks

Each agent returns:
- `findings[]` — array of issues with severity, category, description, line number, confidence
- `vote` — `SAFE` | `CAUTION` | `CRITICAL`
- `reasoning` — 2-3 sentences explaining the vote

## Vote Validator

The validator is the **gatekeeper**. It does not trust the AI's self-reported severity or vote. Instead, it derives severity from **two independent signals**:

1. **Signal A:** AI-reported `severity` (validated for enum membership)
2. **Signal B:** Deterministic pattern matching on `finding.description`

The validator always takes the **more conservative** of the two. If they disagree, the finding is escalated and an audit event is generated.

### Pattern Rules
- **Universal Critical:** hardcoded secrets, SQL injection, command injection, `eval()`, unsafe `document.write`, unsafe `innerHTML`, missing auth, unauthenticated access
- **Role-scoped:** XSS/CSRF (Security only), memory leaks (Performance only), race conditions (Bug Hunter only)

Patterns use **contextual co-occurrence** — not loose keywords. For example:
- ✅ `hardcoded API key` → CRITICAL
- ✅ `API key is hardcoded` → CRITICAL
- ❌ `password` alone → no match
- ❌ `prevent SQL injection` → no match (prevention context)
- ✅ `detected SQL injection` → CRITICAL (vulnerability context)

### Audit Events
| Event | Trigger |
|-------|---------|
| `MALFORMED_VOTE` | AI returns invalid vote string |
| `MALFORMED_SEVERITY` | AI returns invalid severity string |
| `NO_SEVERITY_DERIVED` | Both signals fail for a finding |
| `SEVERITY_ESCALATED` | Pattern matcher finds higher severity than AI reported |
| `VOTE_ESCALATED` | Evidence demands more conservative vote than AI reported |
| `AGENT_UNAVAILABLE` | Agent call failed (timeout, API error, malformed JSON) |

## Consensus Engine

The consensus engine is **deterministic code** — not a language model. It aggregates the three votes into a final decision.

### Quorum-Aware Decision Rules

#### Full Quorum (3 agents available)
| Condition | Decision |
|-----------|----------|
| Security CRITICAL | **BLOCK** (non-negotiable) |
| 2+ CRITICAL (any) | **BLOCK** |
| 1 CRITICAL | **REVIEW** |
| 2+ CAUTION | **REVIEW** |
| Otherwise | **DEPLOY** |

#### Partial Quorum (2 agents available)
| Condition | Decision |
|-----------|----------|
| Security CRITICAL | **BLOCK** (security is non-negotiable even with missing evidence) |
| Any 1 CRITICAL | **REVIEW** (not BLOCK — missing agent might have context) |
| 2 CAUTION | **REVIEW** |
| 1 CAUTION + 1 SAFE | **REVIEW** |
| 2 SAFE | **REVIEW** (never DEPLOY with incomplete evidence) |

#### No Quorum (<2 agents available)
Returns **HTTP 503**:
> "Only X of 3 agents responded. Tribunal cannot reach quorum."

### Score
| Total Weight | Score | Meaning |
|--------------|-------|---------|
| 0 | 95 | All SAFE |
| 1–2 | 75 | One CAUTION |
| 3–4 | 50 | Mixed signals |
| 5–6 | 25 | Danger zone |
| 7+ | 10 | Multiple CRITICAL |

**Partial quorum cap:** With 2 agents, the score is capped at **70** regardless of raw calculation.

### Unavailable Agents
When an agent fails (timeout, API error, malformed JSON):
- It is marked `available: false`
- The UI shows **"UNAVAILABLE"** — never a fake vote
- The consensus engine runs with the remaining agents
- The user sees a **"Partial Evidence"** warning

## Graceful Degradation

Agents run with `Promise.allSettled()` and isolated try/catch wrappers. If one agent fails, the other two continue. The system never crashes because of a single agent failure.

```
Agent 1 ──► try/catch ──┐
Agent 2 ──► try/catch ──┼──► Assemble 3 results (real or synthetic)
Agent 3 ──► try/catch ──┘
```

## What Changed from wk009 (v1)

| | **wk009 (v1)** | **wk012 Tribunal AI (v2)** |
|---|---|---|
| **Architecture** | 1 call to Claude, 4 sections in one prompt | **3 parallel calls**, one agent per call |
| **Agents** | "Personas" inside a single system prompt | **Independent system prompts** with their own specialization |
| **Decision** | Judge embedded inside model output | **Deterministic Consensus Engine** in code |
| **Visibility** | Can't see who voted what | **Full vote breakdown** + reasoning per agent |
| **Score** | Extracted from model wording | **Computed from vote math** |
| **Safety** | Model could ignore critical issues | **Security CRITICAL = auto BLOCK** |
| **Evidence** | Trusted AI severity labels | **Dual-signal validation** (AI + pattern matcher) |
| **Resilience** | 1 failure = entire request fails | **Graceful degradation** with quorum rules |

## How to Run

```bash
# 1. Unzip the project
unzip tribunal-ai-wk012.zip
cd wk012-tribunal-ai

# 2. Install dependencies
npm install

# 3. Set up your API key
cp .env.local.example .env.local
# Edit .env.local and add:
# ANTHROPIC_API_KEY=your-key-here

# 4. Start dev server
npm run dev

# 5. Open http://localhost:3000
```

## Run Tests

```bash
npm test
```

## Cost Estimate

- 3 parallel calls to **Claude Sonnet 5** per review
- ~12K total tokens (input + output)
- Roughly **3× the cost** of v1, but with independent specialist reasoning and explainable voting

## Future Ideas

- **4th Agent: Compliance/Accessibility** — checks WCAG, GDPR, a11y
- **5th Agent: Cost Optimizer** — estimates API/cloud cost of the code
- **Custom rules** — let users configure their own consensus thresholds
- **History** — save past reviews, compare scores over time
- **GitHub Action** — run Tribunal on every PR automatically

---

*Tribunal — Multi-Agent Code Review*
