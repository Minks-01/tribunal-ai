// lib/__tests__/blocking-rules.test.ts
import { isBlockingFinding, findBlockingFindings, matchBlockingRule, BLOCKING_RULES } from "../blocking-rules";
import { NormalizedFinding } from "../findings";

function makeFinding(category: string, severity: NormalizedFinding["severity"] = "critical"): NormalizedFinding {
  return {
    severity,
    category,
    description: `${category} description`,
    confidence: 0.9,
    sourceAgents: ["security-sentinel"],
  };
}

describe("Initial blocking categories", () => {
  test.each([
    ["SQL Injection"],
    ["sql-injection"],
    ["SQL Injection / Unparameterized Query"],
    ["Remote Code Execution"],
    ["remote-code-execution"],
    ["RCE via eval()"],
    ["Command Injection"],
    ["Hardcoded Secret"],
    ["hardcoded-secret"],
    ["Hardcoded API Key"],
    ["Hardcoded Password in Config"],
    ["Authentication Bypass"],
    ["auth-bypass"],
    ["Missing Authentication on Admin Endpoint"],
  ])("%s is a blocking finding", (category) => {
    expect(isBlockingFinding(makeFinding(category))).toBe(true);
  });

  test.each([
    ["Cross-Site Scripting (XSS)"],
    ["Missing Error Handling"],
    ["Database Query Inefficiency"],
    ["Memory Leak"],
    ["Type Mismatch"],
    ["Weak Crypto"],
  ])("%s is NOT a blocking finding", (category) => {
    expect(isBlockingFinding(makeFinding(category))).toBe(false);
  });
});

describe("matchBlockingRule", () => {
  test("returns the matching rule's id and label", () => {
    const rule = matchBlockingRule(makeFinding("sql-injection"));
    expect(rule?.id).toBe("sql-injection");
    expect(rule?.label).toBe("SQL Injection");
  });

  test("returns null for a non-blocking category", () => {
    expect(matchBlockingRule(makeFinding("memory-leak"))).toBeNull();
  });
});

describe("findBlockingFindings", () => {
  test("filters a mixed list down to only the blocking findings", () => {
    const findings = [
      makeFinding("sql-injection"),
      makeFinding("memory-leak"),
      makeFinding("hardcoded-secret"),
      makeFinding("type-mismatch"),
    ];
    const blocking = findBlockingFindings(findings);
    expect(blocking.map((f) => f.category)).toEqual(["sql-injection", "hardcoded-secret"]);
  });

  test("empty list in, empty list out", () => {
    expect(findBlockingFindings([])).toEqual([]);
  });

  test("two findings matching the same rule (e.g. reported by two agents at different lines) collapse to one gate", () => {
    // mergeFindings() can legitimately leave these as separate entries
    // (line-distance beyond its merge tolerance) — that's correct for
    // scoring, but they're still the same *gate*.
    const findings = [
      { ...makeFinding("SQL Injection"), line: 3 },
      { ...makeFinding("sql-injection"), line: 40 },
    ];
    const blocking = findBlockingFindings(findings);
    expect(blocking).toHaveLength(1);
  });

  test("the kept representative is the first (most severe/confident) match for that rule", () => {
    const findings = [
      makeFinding("SQL Injection", "critical"),
      makeFinding("sql-injection", "critical"),
    ];
    const blocking = findBlockingFindings(findings);
    expect(blocking).toHaveLength(1);
    expect(blocking[0].category).toBe("SQL Injection");
  });

  test("distinct rules are never collapsed into each other", () => {
    const findings = [
      makeFinding("sql-injection"),
      makeFinding("sql-injection"),
      makeFinding("hardcoded-secret"),
      makeFinding("hardcoded-secret"),
      makeFinding("hardcoded-secret"),
    ];
    const blocking = findBlockingFindings(findings);
    expect(blocking.map((f) => f.category)).toEqual(["sql-injection", "hardcoded-secret"]);
  });
});

describe("Extensibility — the rule set is data, not branching logic", () => {
  test("BLOCKING_RULES is a plain array that can be extended without touching matching logic", () => {
    expect(Array.isArray(BLOCKING_RULES)).toBe(true);
    expect(BLOCKING_RULES.length).toBeGreaterThanOrEqual(4);
    for (const rule of BLOCKING_RULES) {
      expect(typeof rule.id).toBe("string");
      expect(typeof rule.label).toBe("string");
      expect(Array.isArray(rule.triggers)).toBe(true);
      expect(rule.triggers.length).toBeGreaterThan(0);
    }
  });

  test("A custom rule set can be checked independently of the built-in one", () => {
    const customRules = [{ id: "insecure-deserialization", label: "Insecure Deserialization", triggers: ["insecure deserialization"] }];
    const compiled = customRules.flatMap((rule) =>
      rule.triggers.map((t) => ({ rule, regex: new RegExp(`\\b${t}\\b`) }))
    );
    expect(matchBlockingRule(makeFinding("Insecure Deserialization"), compiled)?.id).toBe("insecure-deserialization");
    expect(matchBlockingRule(makeFinding("sql-injection"), compiled)).toBeNull();
  });
});

describe("Severity-independence", () => {
  test("A blocking category gates regardless of its assigned severity", () => {
    expect(isBlockingFinding(makeFinding("sql-injection", "low"))).toBe(true);
  });
});

describe("False-positive precision — a blocking term mentioned in an aside doesn't gate", () => {
  test('"Type mismatch / SQL injection risk via type coercion" is NOT a blocking finding', () => {
    // The primary classification here is "Type mismatch" — a type-safety
    // nitpick that happens to mention SQL injection as a caveat about
    // *why* it matters, not a claim that this is an injection vulnerability.
    expect(isBlockingFinding(makeFinding("Type mismatch / SQL injection risk via type coercion", "low"))).toBe(false);
  });

  test("A real combined label still gates: 'SQL Injection / Unparameterized Query'", () => {
    expect(isBlockingFinding(makeFinding("SQL Injection / Unparameterized Query"))).toBe(true);
  });

  test("A real combined label still gates: 'Hardcoded Secret / Credential Exposure'", () => {
    expect(isBlockingFinding(makeFinding("Hardcoded Secret / Credential Exposure"))).toBe(true);
  });

  test("Precision holds regardless of severity — the false positive isn't just a severity filter in disguise", () => {
    expect(isBlockingFinding(makeFinding("Type mismatch / SQL injection risk via type coercion", "critical"))).toBe(false);
  });
});
