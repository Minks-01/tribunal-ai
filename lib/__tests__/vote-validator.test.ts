// lib/__tests__/vote-validator.test.ts
import { validateVote } from "../vote-validator";
import { AgentResult, AgentVote, Finding } from "../agents";

function makeAgent(
  role: AgentResult["role"],
  vote: AgentVote,
  findings: Finding[] = [],
  reasoning: string = "test reasoning"
): AgentResult {
  const names = {
    "bug-hunter": "Bug Hunter",
    "security-sentinel": "Security Sentinel",
    "performance-architect": "Performance Architect",
  };
  const icons = {
    "bug-hunter": "🐛",
    "security-sentinel": "🔒",
    "performance-architect": "⚡",
  };
  const colors = {
    "bug-hunter": "#ef4444",
    "security-sentinel": "#f59e0b",
    "performance-architect": "#3b82f6",
  };

  return {
    role,
    name: names[role],
    icon: icons[role],
    color: colors[role],
    available: true,
    vote,
    findings,
    reasoning,
    timeMs: 1000,
  };
}

function makeFinding(severity: Finding["severity"], description: string, category: string = "test"): Finding {
  return {
    severity,
    category,
    description,
    line: 1,
    confidence: 0.9,
  };
}

// ─── Normal validation ──────────────────────────────────────────────────────

describe("Normal validation (no corrections)", () => {
  test("SAFE agent with no findings stays SAFE", () => {
    const agent = makeAgent("bug-hunter", "SAFE", []);
    const result = validateVote(agent);
    expect(result.vote).toBe("SAFE");
    expect(result.originalVote).toBe("SAFE");
    expect(result.auditEvents).toHaveLength(0);
  });

  test("CAUTION agent with medium findings stays CAUTION", () => {
    const findings = [
      makeFinding("medium", "Type mismatch in function signature"),
      makeFinding("medium", "Missing null check"),
    ];
    const agent = makeAgent("bug-hunter", "CAUTION", findings);
    const result = validateVote(agent);
    expect(result.vote).toBe("CAUTION");
    expect(result.originalVote).toBe("CAUTION");
    expect(result.auditEvents).toHaveLength(0);
  });

  test("CRITICAL agent with critical finding stays CRITICAL", () => {
    const findings = [
      makeFinding("critical", "Hardcoded API key in config file"),
    ];
    const agent = makeAgent("security-sentinel", "CRITICAL", findings);
    const result = validateVote(agent);
    expect(result.vote).toBe("CRITICAL");
    expect(result.originalVote).toBe("CRITICAL");
    expect(result.auditEvents).toHaveLength(0);
  });
});

// ─── Severity escalation ────────────────────────────────────────────────────

describe("Severity escalation (pattern matcher > AI)", () => {
  test("AI reports low for hardcoded secret → escalated to critical", () => {
    const findings = [
      makeFinding("low", "Hardcoded AWS secret key in environment.ts"),
    ];
    const agent = makeAgent("security-sentinel", "SAFE", findings);
    const result = validateVote(agent);
    expect(result.findings[0].severity).toBe("critical");
    expect(result.vote).toBe("CRITICAL");
    expect(result.originalVote).toBe("SAFE");
    expect(result.auditEvents).toContainEqual(
      expect.objectContaining({
        type: "SEVERITY_ESCALATED",
      })
    );
    expect(result.auditEvents).toContainEqual(
      expect.objectContaining({
        type: "VOTE_ESCALATED",
      })
    );
  });

  test("AI reports medium for SQL injection → escalated to critical", () => {
    const findings = [
      makeFinding("medium", "Detected SQL injection vulnerability in login handler"),
    ];
    const agent = makeAgent("security-sentinel", "CAUTION", findings);
    const result = validateVote(agent);
    expect(result.findings[0].severity).toBe("critical");
    expect(result.vote).toBe("CRITICAL");
    expect(result.auditEvents).toContainEqual(
      expect.objectContaining({ type: "SEVERITY_ESCALATED" })
    );
  });

  test("Bidirectional hardcoded detection: 'API key is hardcoded' → critical", () => {
    const findings = [
      makeFinding("low", "The API key is hardcoded in the source"),
    ];
    const agent = makeAgent("security-sentinel", "SAFE", findings);
    const result = validateVote(agent);
    expect(result.findings[0].severity).toBe("critical");
    expect(result.vote).toBe("CRITICAL");
  });

  test("Role-scoped pattern: XSS only matches Security Sentinel", () => {
    const findings = [
      makeFinding("low", "XSS vulnerability in comment field"),
    ];
    const security = makeAgent("security-sentinel", "SAFE", findings);
    const bug = makeAgent("bug-hunter", "SAFE", findings);

    const securityResult = validateVote(security);
    const bugResult = validateVote(bug);

    expect(securityResult.findings[0].severity).toBe("high");
    expect(bugResult.findings[0].severity).toBe("low"); // no pattern match for this role — AI's valid "low" signal stands, unescalated
  });

  test("Role-scoped pattern: memory leak only matches Performance Architect", () => {
    const findings = [
      makeFinding("low", "Memory leak in event listener"),
    ];
    const perf = makeAgent("performance-architect", "SAFE", findings);
    const bug = makeAgent("bug-hunter", "SAFE", findings);

    const perfResult = validateVote(perf);
    const bugResult = validateVote(bug);

    expect(perfResult.findings[0].severity).toBe("high");
    expect(bugResult.findings[0].severity).toBe("low"); // no pattern match for this role — AI's valid "low" signal stands, unescalated
  });
});

// ─── Malformed severity ─────────────────────────────────────────────────────

describe("Malformed severity", () => {
  test("Invalid severity string → MALFORMED_SEVERITY event, falls back to pattern matcher", () => {
    const agent = makeAgent("security-sentinel", "SAFE", [
      { severity: "invalid" as any, category: "test", description: "Hardcoded password", line: 1, confidence: 0.9 },
    ]);
    const result = validateVote(agent);
    expect(result.findings[0].severity).toBe("critical"); // pattern matcher catches it
    expect(result.auditEvents).toContainEqual(
      expect.objectContaining({
        type: "MALFORMED_SEVERITY",
        message: expect.stringContaining("invalid"),
      })
    );
  });

  test("Missing severity → MALFORMED_SEVERITY + NO_SEVERITY_DERIVED if no pattern match", () => {
    const agent = makeAgent("bug-hunter", "SAFE", [
      { severity: "" as any, category: "test", description: "Some generic issue", line: 1, confidence: 0.9 },
    ]);
    const result = validateVote(agent);
    expect(result.findings[0].severity).toBe("medium"); // default
    expect(result.auditEvents).toContainEqual(
      expect.objectContaining({ type: "MALFORMED_SEVERITY" })
    );
    expect(result.auditEvents).toContainEqual(
      expect.objectContaining({ type: "NO_SEVERITY_DERIVED" })
    );
  });
});

// ─── Malformed vote ───────────────────────────────────────────────────────

describe("Malformed vote", () => {
  test("Invalid vote string → MALFORMED_VOTE event, derived from evidence", () => {
    const agent = makeAgent("security-sentinel", "INVALID" as any, [
      makeFinding("high", "Race condition in concurrent handler"),
    ]);
    const result = validateVote(agent);
    expect(result.vote).toBe("CAUTION"); // derived from high finding
    expect(result.originalVote).toBeUndefined(); // invalid, so no original
    expect(result.auditEvents).toContainEqual(
      expect.objectContaining({
        type: "MALFORMED_VOTE",
        message: expect.stringContaining("INVALID"),
      })
    );
  });

  test("Missing vote → MALFORMED_VOTE, derived from evidence", () => {
    const agent = {
      ...makeAgent("bug-hunter", "" as any, [
        makeFinding("critical", "Hardcoded secret"),
      ]),
    };
    const result = validateVote(agent);
    expect(result.vote).toBe("CRITICAL");
    expect(result.auditEvents).toContainEqual(
      expect.objectContaining({ type: "MALFORMED_VOTE" })
    );
  });
});

// ─── Vote escalation ──────────────────────────────────────────────────────

describe("Vote escalation", () => {
  test("AI reports SAFE but evidence demands CRITICAL → VOTE_ESCALATED", () => {
    const agent = makeAgent("security-sentinel", "SAFE", [
      makeFinding("critical", "Command injection detected in shell exec"),
    ]);
    const result = validateVote(agent);
    expect(result.vote).toBe("CRITICAL");
    expect(result.originalVote).toBe("SAFE");
    expect(result.auditEvents).toContainEqual(
      expect.objectContaining({
        type: "VOTE_ESCALATED",
        message: expect.stringContaining("CRITICAL"),
      })
    );
  });

  test("AI reports SAFE but evidence demands CAUTION → VOTE_ESCALATED", () => {
    const agent = makeAgent("bug-hunter", "SAFE", [
      makeFinding("high", "Null dereference in auth handler"),
    ]);
    const result = validateVote(agent);
    expect(result.vote).toBe("CAUTION");
    expect(result.originalVote).toBe("SAFE");
    expect(result.auditEvents).toContainEqual(
      expect.objectContaining({ type: "VOTE_ESCALATED" })
    );
  });

  test("AI reports CAUTION but evidence demands CRITICAL → VOTE_ESCALATED", () => {
    const agent = makeAgent("performance-architect", "CAUTION", [
      makeFinding("critical", "Unbounded recursion in tree traversal"),
    ]);
    const result = validateVote(agent);
    expect(result.vote).toBe("CRITICAL");
    expect(result.originalVote).toBe("CAUTION");
    expect(result.auditEvents).toContainEqual(
      expect.objectContaining({ type: "VOTE_ESCALATED" })
    );
  });
});

// ─── Vote capping (AI over-claims CRITICAL beyond its own evidence) ────────
// The inverse of escalation: a CRITICAL vote is a trigger for a hard
// downstream consequence (it floors the deployment verdict, see
// lib/consensus.ts), so it must be evidence-backed. If the AI reports
// CRITICAL but none of its own findings carry critical-severity evidence
// (AI-reported or pattern-derived), the claim is capped to what the
// evidence actually supports. Every other vote level is unaffected.

describe("Vote capping (AI reports CRITICAL, evidence does not support it)", () => {
  test("AI reports CRITICAL with zero findings → capped to SAFE", () => {
    const agent = makeAgent("security-sentinel", "CRITICAL", []);
    const result = validateVote(agent);
    expect(result.vote).toBe("SAFE");
    expect(result.originalVote).toBe("CRITICAL");
    expect(result.auditEvents).toContainEqual(
      expect.objectContaining({ type: "VOTE_CAPPED" })
    );
  });

  test("AI reports CRITICAL but only a medium finding exists → capped to SAFE (one medium alone doesn't reach CAUTION)", () => {
    const agent = makeAgent("bug-hunter", "CRITICAL", [
      makeFinding("medium", "Off-by-one error in pagination loop"),
    ]);
    const result = validateVote(agent);
    expect(result.vote).toBe("SAFE");
    expect(result.originalVote).toBe("CRITICAL");
    expect(result.auditEvents).toContainEqual(
      expect.objectContaining({ type: "VOTE_CAPPED" })
    );
  });

  test("AI reports CRITICAL but only a high-severity finding exists → capped to CAUTION, not left at CRITICAL", () => {
    const agent = makeAgent("bug-hunter", "CRITICAL", [
      makeFinding("high", "Race condition in async handler"),
    ]);
    const result = validateVote(agent);
    expect(result.vote).toBe("CAUTION");
    expect(result.originalVote).toBe("CRITICAL");
    expect(result.auditEvents).toContainEqual(
      expect.objectContaining({ type: "VOTE_CAPPED", message: expect.stringContaining("CAUTION") })
    );
  });

  test("AI reports CRITICAL and a finding's own severity field says critical → stands, not capped", () => {
    const agent = makeAgent("security-sentinel", "CRITICAL", [
      makeFinding("critical", "Hardcoded database password in config"),
    ]);
    const result = validateVote(agent);
    expect(result.vote).toBe("CRITICAL");
    expect(result.auditEvents).not.toContainEqual(
      expect.objectContaining({ type: "VOTE_CAPPED" })
    );
  });

  test("AI reports CRITICAL and the pattern matcher alone escalates a finding to critical → stands, not capped", () => {
    // AI under-reports this specific finding as "low", but the deterministic
    // pattern matcher recognizes eval() and escalates it to critical —
    // real evidence, just arrived at via signal B instead of signal A. The
    // agent's CRITICAL vote is backed either way, so it must not be capped.
    const agent = makeAgent("security-sentinel", "CRITICAL", [
      makeFinding("low", "eval() call on user-supplied template string"),
    ]);
    const result = validateVote(agent);
    expect(result.vote).toBe("CRITICAL");
    expect(result.auditEvents).not.toContainEqual(
      expect.objectContaining({ type: "VOTE_CAPPED" })
    );
  });
});

// ─── Contextual pattern matching ────────────────────────────────────────────

describe("Contextual pattern matching (not bare keywords)", () => {
  test("'Prevent SQL injection' does NOT match (prevention context)", () => {
    const agent = makeAgent("security-sentinel", "SAFE", [
      makeFinding("low", "This function prevents SQL injection attacks"),
    ]);
    const result = validateVote(agent);
    // Should NOT escalate because pattern requires vulnerability context
    expect(result.findings[0].severity).toBe("low"); // AI reported low, no pattern override
    expect(result.vote).toBe("SAFE");
  });

  test("'Detected SQL injection' DOES match (vulnerability context)", () => {
    const agent = makeAgent("security-sentinel", "SAFE", [
      makeFinding("low", "Detected SQL injection in user input handler"),
    ]);
    const result = validateVote(agent);
    expect(result.findings[0].severity).toBe("critical");
    expect(result.vote).toBe("CRITICAL");
  });

  test("'Missing authentication on endpoint' matches missing auth pattern", () => {
    const agent = makeAgent("security-sentinel", "SAFE", [
      makeFinding("low", "Missing authentication on the admin endpoint"),
    ]);
    const result = validateVote(agent);
    expect(result.findings[0].severity).toBe("critical");
  });

  test("'Endpoint allows unauthenticated access' matches unauthenticated pattern", () => {
    const agent = makeAgent("security-sentinel", "SAFE", [
      makeFinding("low", "The endpoint allows unauthenticated access to sensitive data"),
    ]);
    const result = validateVote(agent);
    expect(result.findings[0].severity).toBe("critical");
  });

  test("Bare 'password' without hardcoded context does NOT match", () => {
    const agent = makeAgent("security-sentinel", "SAFE", [
      makeFinding("low", "Password validation is weak"),
    ]);
    const result = validateVote(agent);
    expect(result.findings[0].severity).toBe("low"); // no hardcoded context
  });
});

// ─── Conservative merge ─────────────────────────────────────────────────────

describe("Conservative merge behavior", () => {
  test("When both signals agree, no audit events generated", () => {
    const agent = makeAgent("security-sentinel", "CRITICAL", [
      makeFinding("critical", "Hardcoded secret key exposed in repo"),
    ]);
    const result = validateVote(agent);
    expect(result.vote).toBe("CRITICAL");
    expect(result.auditEvents).toHaveLength(0);
  });

  test("When pattern matcher finds lower severity than AI, AI severity wins (not downgraded)", () => {
    const agent = makeAgent("bug-hunter", "CRITICAL", [
      makeFinding("critical", "Generic issue description with no pattern match"),
    ]);
    const result = validateVote(agent);
    expect(result.findings[0].severity).toBe("critical"); // AI reported critical, no downgrade
    expect(result.vote).toBe("CRITICAL");
    expect(result.auditEvents).toHaveLength(0);
  });
});

// ─── Deduplication ──────────────────────────────────────────────────────────

describe("Duplicate finding removal", () => {
  test("Exact duplicate finding (same category, description, line) is removed", () => {
    const agent = makeAgent("bug-hunter", "CAUTION", [
      makeFinding("medium", "Missing null check on user input", "null-check"),
      makeFinding("medium", "Missing null check on user input", "null-check"),
    ]);
    const result = validateVote(agent);
    expect(result.findings).toHaveLength(1);
    expect(result.auditEvents).toContainEqual(
      expect.objectContaining({ type: "DUPLICATE_FINDING_REMOVED" })
    );
  });

  test("Duplicate detection is case/whitespace-insensitive", () => {
    const agent = makeAgent("bug-hunter", "CAUTION", [
      makeFinding("medium", "Missing null check on user input", "null-check"),
      { severity: "medium", category: "Null-Check", description: "  missing NULL check on   user input  ", line: 1, confidence: 0.9 },
    ]);
    const result = validateVote(agent);
    expect(result.findings).toHaveLength(1);
  });

  test("Findings with different descriptions are NOT merged, even if same category", () => {
    const agent = makeAgent("performance-architect", "CAUTION", [
      makeFinding("medium", "SELECT * retrieves unnecessary columns", "query-inefficiency"),
      makeFinding("high", "String concatenation prevents query plan caching", "query-inefficiency"),
    ]);
    const result = validateVote(agent);
    expect(result.findings).toHaveLength(2);
    expect(result.auditEvents ?? []).not.toContainEqual(
      expect.objectContaining({ type: "DUPLICATE_FINDING_REMOVED" })
    );
  });

  test("Findings on different lines are NOT merged, even with identical text", () => {
    const agent = makeAgent("bug-hunter", "CAUTION", [
      { severity: "low", category: "test", description: "Same issue", line: 5, confidence: 0.8 },
      { severity: "low", category: "test", description: "Same issue", line: 42, confidence: 0.8 },
    ]);
    const result = validateVote(agent);
    expect(result.findings).toHaveLength(2);
  });

  test("Removing duplicates changes the derived vote when only one real finding remains", () => {
    // Two identical "medium" findings would normally trigger CAUTION
    // (mediumCount >= 2), but once deduplicated there is only one.
    const agent = makeAgent("bug-hunter", "SAFE", [
      makeFinding("medium", "Type mismatch in return value", "type-mismatch"),
      makeFinding("medium", "Type mismatch in return value", "type-mismatch"),
    ]);
    const result = validateVote(agent);
    expect(result.findings).toHaveLength(1);
    expect(result.vote).toBe("SAFE");
  });
});
