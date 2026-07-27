// lib/__tests__/findings.test.ts
import { normalizeCategory, mergeFindings, dedupeFindings } from "../findings";
import { AgentResult, Finding } from "../agents";

function makeFinding(severity: Finding["severity"], category: string, line?: number, confidence = 0.9): Finding {
  return { severity, category, description: `${category} description`, line, confidence };
}

function makeAgent(
  role: AgentResult["role"],
  findings: Finding[],
  available = true
): Pick<AgentResult, "role" | "available" | "findings"> {
  return { role, available, findings };
}

describe("normalizeCategory", () => {
  test("collapses casing, hyphens, underscores, and punctuation to the same key", () => {
    expect(normalizeCategory("SQL Injection")).toBe(normalizeCategory("sql-injection"));
    expect(normalizeCategory("SQL Injection")).toBe(normalizeCategory("sql_injection"));
    expect(normalizeCategory("SQL Injection")).toBe(normalizeCategory("SQL-Injection!"));
  });

  test("does not collapse genuinely different categories", () => {
    expect(normalizeCategory("sql-injection")).not.toBe(normalizeCategory("xss"));
  });
});

describe("mergeFindings — cross-agent deduplication", () => {
  test("'SQL Injection' and 'sql-injection' on the same line from different agents merge into one", () => {
    const agents = [
      makeAgent("bug-hunter", [makeFinding("critical", "SQL Injection", 2)]),
      makeAgent("security-sentinel", [makeFinding("critical", "sql-injection", 2)]),
    ];
    const merged = mergeFindings(agents);
    expect(merged).toHaveLength(1);
    expect(merged[0].sourceAgents).toEqual(["bug-hunter", "security-sentinel"]);
  });

  test("Merging keeps the highest severity reported across the corroborating agents", () => {
    const agents = [
      makeAgent("bug-hunter", [makeFinding("medium", "sql-injection", 2)]),
      makeAgent("security-sentinel", [makeFinding("critical", "SQL Injection", 2)]),
    ];
    const merged = mergeFindings(agents);
    expect(merged).toHaveLength(1);
    expect(merged[0].severity).toBe("critical");
  });

  test("Merging keeps the highest confidence reported", () => {
    const agents = [
      makeAgent("bug-hunter", [makeFinding("critical", "sql-injection", 2, 0.6)]),
      makeAgent("security-sentinel", [makeFinding("critical", "sql-injection", 2, 0.95)]),
    ];
    const merged = mergeFindings(agents);
    expect(merged[0].confidence).toBe(0.95);
  });

  test("Same category on different lines are treated as distinct issues", () => {
    const agents = [
      makeAgent("bug-hunter", [makeFinding("critical", "sql-injection", 2)]),
      makeAgent("security-sentinel", [makeFinding("critical", "sql-injection", 40)]),
    ];
    const merged = mergeFindings(agents);
    expect(merged).toHaveLength(2);
  });

  test("Same category reported on nearby lines (within tolerance) merges into one issue", () => {
    // Different agents (or the same agent, across two mentions) don't always
    // cite the exact same line for what is clearly the same defect.
    const agents = [
      makeAgent("bug-hunter", [makeFinding("medium", "Memory Leak", 5)]),
      makeAgent("performance-architect", [makeFinding("medium", "memory-leak", 6)]),
    ];
    const merged = mergeFindings(agents);
    expect(merged).toHaveLength(1);
    expect(merged[0].sourceAgents).toEqual(["bug-hunter", "performance-architect"]);
  });

  test("Same category just beyond the tolerance stays distinct", () => {
    const agents = [
      makeAgent("bug-hunter", [makeFinding("medium", "memory-leak", 5)]),
      makeAgent("performance-architect", [makeFinding("medium", "memory-leak", 8)]),
    ];
    const merged = mergeFindings(agents);
    expect(merged).toHaveLength(2);
  });

  test("Findings from an unavailable agent are excluded", () => {
    const agents = [
      makeAgent("bug-hunter", [makeFinding("critical", "sql-injection", 2)], false),
      makeAgent("security-sentinel", [makeFinding("high", "xss", 5)]),
    ];
    const merged = mergeFindings(agents);
    expect(merged).toHaveLength(1);
    expect(merged[0].category).toBe("xss");
  });

  test("Results are sorted by severity (highest first), then confidence", () => {
    const agents = [
      makeAgent("bug-hunter", [
        makeFinding("low", "minor-issue", 1),
        makeFinding("critical", "sql-injection", 2),
      ]),
      makeAgent("performance-architect", [makeFinding("medium", "n-plus-one", 3)]),
    ];
    const merged = mergeFindings(agents);
    expect(merged.map((f) => f.severity)).toEqual(["critical", "medium", "low"]);
  });

  test("No findings across all agents → empty list", () => {
    const agents = [makeAgent("bug-hunter", []), makeAgent("security-sentinel", [])];
    expect(mergeFindings(agents)).toEqual([]);
  });
});

describe("dedupeFindings — per-agent exact/near-duplicate removal", () => {
  test("Removes an exact repeat within one agent's own findings", () => {
    const findings = [
      makeFinding("medium", "missing-null-check", 1),
      makeFinding("medium", "missing-null-check", 1),
    ];
    const { findings: result, removedCount } = dedupeFindings(findings);
    expect(result).toHaveLength(1);
    expect(removedCount).toBe(1);
  });

  test("Keeps genuinely different findings that share a category and line", () => {
    const findings: Finding[] = [
      { severity: "medium", category: "query-inefficiency", description: "SELECT * retrieves unnecessary columns", line: 2, confidence: 0.8 },
      { severity: "high", category: "query-inefficiency", description: "String concatenation prevents query plan caching", line: 2, confidence: 0.9 },
    ];
    const { findings: result } = dedupeFindings(findings);
    expect(result).toHaveLength(2);
  });
});
