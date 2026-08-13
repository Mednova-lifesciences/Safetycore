/**
 * Signal Detection Engine
 * Implements PRR (Proportional Reporting Ratio) and ROR (Reporting Odds Ratio)
 * statistical methods for pharmacovigilance signal detection.
 * 
 * References:
 * - ICH Practical Considerations on Statistical Signal Detection and Evaluation
 * - FDA Guidance on Signal Detection
 */

/**
 * Contingency table for disproportionality analysis
 * 
 * A = cases with drug D and reaction R
 * B = cases with drug D but NOT reaction R  
 * C = cases WITHOUT drug D but WITH reaction R
 * D = cases WITHOUT drug D and WITHOUT reaction R
 */
interface ContingencyTable {
  A: number;  // drug + reaction
  B: number;  // drug only
  C: number;  // reaction only
  D: number;  // neither
}

/**
 * Result of statistical signal detection
 */
interface DetectionResult {
  observed: number;
  expected: number;
  prr?: {
    value: number;
    ci_lower: number;
    ci_upper: number;
  };
  ror?: {
    value: number;
    ci_lower: number;
    ci_upper: number;
  };
  chi_squared?: number;
  p_value?: number;
  meets_threshold: boolean;
  threshold_reason: string;
}

/**
 * Calculate Proportional Reporting Ratio (PRR)
 * 
 * PRR = (A / (A + B)) / (C / (C + D))
 * 
 * where:
 * - A/( A+B) = proportion of reports for drug D that mention reaction R
 * - C/(C+D) = proportion of reports for OTHER drugs that mention reaction R
 * 
 * Interpretation:
 * - PRR > 1.0: Reaction more common for this drug
 * - PRR > 2.0: Reaction ~2× more common (potential signal)
 * - PRR > 3.0: Reaction ~3× more common (notable signal)
 */
export function calculatePRR(
  table: ContingencyTable,
  minCasesA: number = 3,
  minTotalA: number = 30
): {
  value: number | null;
  ci_lower: number | null;
  ci_upper: number | null;
  error: string | null;
} {
  const { A, B, C, D } = table;

  // Minimum count checks
  if (A < minCasesA) {
    return { value: null, ci_lower: null, ci_upper: null, error: `A=${A} < minimum ${minCasesA}` };
  }
  if (A + B < minTotalA) {
    return {
      value: null,
      ci_lower: null,
      ci_upper: null,
      error: `A+B=${A + B} < minimum ${minTotalA}`,
    };
  }
  if (C + D < 1) {
    return { value: null, ci_lower: null, ci_upper: null, error: "No control group cases" };
  }

  // Calculate PRR
  const propDrug = A / (A + B);  // Proportion in drug group
  const propControl = C === 0 && D === 0 ? 0 : C / (C + D);  // Proportion in control group

  if (propControl === 0) {
    // Avoid division by zero
    return { value: null, ci_lower: null, ci_upper: null, error: "Control group has no reactions" };
  }

  const prr = propDrug / propControl;

  // Calculate 95% CI using Poisson method
  // SE(ln(PRR)) = sqrt(1/A + 1/B + 1/C + 1/D)
  // 95% CI on ln(PRR) = ln(PRR) ± 1.96 * SE
  const seLogPrr = Math.sqrt(1 / A + 1 / (A + B) + 1 / (C + D));
  const logPrr = Math.log(prr);
  const ciLower = Math.exp(logPrr - 1.96 * seLogPrr);
  const ciUpper = Math.exp(logPrr + 1.96 * seLogPrr);

  return {
    value: prr,
    ci_lower: ciLower,
    ci_upper: ciUpper,
    error: null,
  };
}

/**
 * Calculate Reporting Odds Ratio (ROR)
 * 
 * ROR = (A/B) / (C/D) = (A*D) / (B*C)
 * 
 * Similar to PRR but uses odds instead of proportions.
 * More intuitive when presented as odds ratio from case-control study.
 */
export function calculateROR(
  table: ContingencyTable,
  minCasesA: number = 3,
  minTotalA: number = 30
): {
  value: number | null;
  ci_lower: number | null;
  ci_upper: number | null;
  error: string | null;
} {
  const { A, B, C, D } = table;

  // Minimum count checks
  if (A < minCasesA) {
    return { value: null, ci_lower: null, ci_upper: null, error: `A=${A} < minimum ${minCasesA}` };
  }
  if (A + B < minTotalA) {
    return {
      value: null,
      ci_lower: null,
      ci_upper: null,
      error: `A+B=${A + B} < minimum ${minTotalA}`,
    };
  }

  // Handle zero cells (add 0.5 continuity correction if needed)
  // For ROR with zero cell, use standard approach
  if (B === 0 || C === 0 || D === 0) {
    // Cannot calculate meaningful ROR with zero cells
    return { value: null, ci_lower: null, ci_upper: null, error: "Zero cells in contingency table" };
  }

  const ror = (A * D) / (B * C);

  // Calculate 95% CI using Poisson method
  // SE(ln(ROR)) = sqrt(1/A + 1/B + 1/C + 1/D)
  const seLogRor = Math.sqrt(1 / A + 1 / B + 1 / C + 1 / D);
  const logRor = Math.log(ror);
  const ciLower = Math.exp(logRor - 1.96 * seLogRor);
  const ciUpper = Math.exp(logRor + 1.96 * seLogRor);

  return {
    value: ror,
    ci_lower: ciLower,
    ci_upper: ciUpper,
    error: null,
  };
}

/**
 * Evaluate PRR result against thresholds
 * 
 * Standard thresholds for signal detection:
 * - WEAK: PRR ≥ 1.0 AND LL > 1.0
 * - POTENTIAL: PRR ≥ 2.0 AND LL > 1.0
 * - NOTABLE: PRR ≥ 3.0 AND LL > 1.0 AND A ≥ 5
 */
export function evaluatePRRThreshold(
  prr: number,
  ciLower: number,
  caseCount: number,
  threshold: "weak" | "potential" | "notable" = "potential"
): {
  meetsThreshold: boolean;
  reason: string;
} {
  if (threshold === "weak") {
    if (prr >= 1.0 && ciLower > 1.0) {
      return {
        meetsThreshold: true,
        reason: `PRR=${prr.toFixed(2)} (95% CI: ${ciLower.toFixed(2)}-*) meets WEAK threshold (≥1.0, LL>1.0)`,
      };
    }
    return {
      meetsThreshold: false,
      reason: `PRR=${prr.toFixed(2)} does not meet WEAK threshold (≥1.0, LL>1.0)`,
    };
  }

  if (threshold === "potential") {
    if (prr >= 2.0 && ciLower > 1.0) {
      return {
        meetsThreshold: true,
        reason: `PRR=${prr.toFixed(2)} (95% CI: ${ciLower.toFixed(2)}-*) meets POTENTIAL threshold (≥2.0, LL>1.0)`,
      };
    }
    return {
      meetsThreshold: false,
      reason: `PRR=${prr.toFixed(2)} does not meet POTENTIAL threshold (≥2.0, LL>1.0)`,
    };
  }

  if (threshold === "notable") {
    if (prr >= 3.0 && ciLower > 1.0 && caseCount >= 5) {
      return {
        meetsThreshold: true,
        reason: `PRR=${prr.toFixed(2)} (95% CI: ${ciLower.toFixed(2)}-*) with n=${caseCount} meets NOTABLE threshold (≥3.0, LL>1.0, n≥5)`,
      };
    }
    return {
      meetsThreshold: false,
      reason: `PRR=${prr.toFixed(2)} with n=${caseCount} does not meet NOTABLE threshold (≥3.0, LL>1.0, n≥5)`,
    };
  }

  return { meetsThreshold: false, reason: "Unknown threshold type" };
}

/**
 * Evaluate ROR result against thresholds
 */
export function evaluateRORThreshold(
  ror: number,
  ciLower: number,
  caseCount: number,
  threshold: "weak" | "potential" | "notable" = "potential"
): {
  meetsThreshold: boolean;
  reason: string;
} {
  if (threshold === "weak") {
    if (ror >= 1.0 && ciLower > 1.0) {
      return {
        meetsThreshold: true,
        reason: `ROR=${ror.toFixed(2)} (95% CI: ${ciLower.toFixed(2)}-*) meets WEAK threshold (≥1.0, LL>1.0)`,
      };
    }
    return {
      meetsThreshold: false,
      reason: `ROR=${ror.toFixed(2)} does not meet WEAK threshold (≥1.0, LL>1.0)`,
    };
  }

  if (threshold === "potential") {
    if (ror >= 2.0 && ciLower > 1.0) {
      return {
        meetsThreshold: true,
        reason: `ROR=${ror.toFixed(2)} (95% CI: ${ciLower.toFixed(2)}-*) meets POTENTIAL threshold (≥2.0, LL>1.0)`,
      };
    }
    return {
      meetsThreshold: false,
      reason: `ROR=${ror.toFixed(2)} does not meet POTENTIAL threshold (≥2.0, LL>1.0)`,
    };
  }

  if (threshold === "notable") {
    if (ror >= 3.0 && ciLower > 1.0 && caseCount >= 5) {
      return {
        meetsThreshold: true,
        reason: `ROR=${ror.toFixed(2)} (95% CI: ${ciLower.toFixed(2)}-*) with n=${caseCount} meets NOTABLE threshold (≥3.0, LL>1.0, n≥5)`,
      };
    }
    return {
      meetsThreshold: false,
      reason: `ROR=${ror.toFixed(2)} with n=${caseCount} does not meet NOTABLE threshold (≥3.0, LL>1.0, n≥5)`,
    };
  }

  return { meetsThreshold: false, reason: "Unknown threshold type" };
}

/**
 * Calculate expected count under null hypothesis
 * E[A] = (A+B)(A+C) / (A+B+C+D)
 */
export function calculateExpectedCount(table: ContingencyTable): number {
  const { A, B, C, D } = table;
  const total = A + B + C + D;
  if (total === 0) return 0;
  return ((A + B) * (A + C)) / total;
}

/**
 * Format confidence interval for display
 */
export function formatCI(lower: number | null, upper: number | null): string {
  if (lower === null || upper === null) return "N/A";
  return `${lower.toFixed(2)} - ${upper.toFixed(2)}`;
}

/**
 * Format ratio value for display
 */
export function formatRatio(value: number | null): string {
  if (value === null) return "N/A";
  return value.toFixed(2);
}

export type { ContingencyTable, DetectionResult };
