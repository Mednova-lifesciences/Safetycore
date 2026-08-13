/**
 * Signal Detection Service
 * Orchestrates detection runs, candidate generation, and result persistence.
 * 
 * This service:
 * 1. Fetches eligible cases (non-duplicate, non-excluded, in analysis period)
 * 2. Groups by product-reaction pair
 * 3. Calculates statistics (PRR/ROR)
 * 4. Generates signal candidates
 * 5. Persists results with full reproducibility metadata
 */

import { supabase } from "@/integrations/supabase/client";
import {
  calculatePRR,
  calculateROR,
  calculateExpectedCount,
  evaluatePRRThreshold,
  evaluateRORThreshold,
  type ContingencyTable,
} from "./signal-detection-engine";

/**
 * Configuration for a detection run
 */
export interface DetectionRunConfig {
  orgId: string;
  initiatedById: string;
  methodology: "PRR" | "ROR" | "CLUSTERING";
  methodologyVersion: string;
  meddraDictionaryVersion: string;
  minimumCaseCountA: number;  // Minimum A (drug + reaction)
  minimumCellCount: number;   // Minimum total in analysis group
  prThreshold: "weak" | "potential" | "notable";  // Signal detection threshold
  analysisPeriodStart: Date;
  analysisPeriodEnd: Date;
  caseStatusFilter?: string[];  // ['Submitted', 'Closed'] or null for all
}

interface CaseEligibility {
  caseId: string;
  caseNumber: string;
  productName: string;
  meddraTermId?: string;
  meddraTermText: string;
  meddraSoc: string;
  isEligible: boolean;
  excludedReason?: string | undefined;
  isDuplicate: boolean;
  duplicateOfCaseId?: string;
  isManuallyExcluded: boolean;
}

/**
 * Candidate result before persistence
 */
interface SignalCandidateResult {
  productName: string;
  meddraTermText: string;
  meddraSoc: string;
  observedCount: number;
  expectedCount: number;
  supportingCaseIds: string[];
  prrValue: number | null;
  prrCiLower: number | null;
  prrCiUpper: number | null;
  rorValue: number | null;
  rorCiLower: number | null;
  rorCiUpper: number | null;
  meetsThreshold: boolean;
  thresholdReason: string;
}

/**
 * Detection run execution result
 */
export interface ExecutionResult {
  runId: string;
  statusSuccess: boolean;
  totalCasesAvailable: number;
  includedCaseCount: number;
  excludedCaseCount: number;
  excludedDuplicateCount: number;
  excludedManualCount: number;
  candidatesGenerated: number;
  candidatesMeetingThreshold: number;
  calculationTimeMs: number;
  candidates: SignalCandidateResult[];
  errorMessage?: string;
}

/**
 * Fetch and validate case eligibility
 */
async function fetchEligibleCases(
  config: DetectionRunConfig
): Promise<CaseEligibility[]> {
  const { data: cases, error } = await supabase
    .from("cases")
    .select(
      `
      id,
      case_number,
      product_name,
      meddra_term,
      meddra_soc,
      received_date,
      status,
      duplicate_of_case_id,
      is_excluded
    `
    )
    .eq("org_id", config.orgId)
    .gte("received_date", config.analysisPeriodStart.toISOString().split("T")[0])
    .lte("received_date", config.analysisPeriodEnd.toISOString().split("T")[0]);

  if (error) {
    throw new Error(`Failed to fetch cases: ${error.message}`);
  }

  const eligibility: CaseEligibility[] = [];

  const rows = (cases as unknown) as any[];
  for (const c of rows || []) {
    const isDuplicate = !!c.duplicate_of_case_id;
    const isManuallyExcluded = !!c.is_excluded;
    const statusInFilter =
      !config.caseStatusFilter || config.caseStatusFilter.includes(c.status);

    const isEligible = !isDuplicate && !isManuallyExcluded && statusInFilter && c.meddra_term;

    let excludedReason: string | undefined;
    if (isDuplicate) excludedReason = "duplicate";
    else if (isManuallyExcluded) excludedReason = "manual_exclusion";
    else if (!statusInFilter) excludedReason = "status_filter";
    else if (!c.meddra_term) excludedReason = "no_coding";

    eligibility.push({
      caseId: c.id,
      caseNumber: c.case_number,
      productName: c.product_name,
      meddraTermText: c.meddra_term || "",
      meddraSoc: c.meddra_soc || "",
      isEligible,
      excludedReason,
      isDuplicate,
      duplicateOfCaseId: c.duplicate_of_case_id,
      isManuallyExcluded,
    });
  }

  return eligibility;
}

/**
 * Build contingency tables for each product-reaction pair
 */
function buildContingencyTables(
  eligibleCases: CaseEligibility[],
  caseStatusFilter?: string[]
): Map<string, { cases: CaseEligibility[]; table: ContingencyTable }> {
  const pairs = new Map<string, { cases: CaseEligibility[]; table: ContingencyTable }>();

  const includedCases = eligibleCases.filter((c) => c.isEligible);

  // Group by product-reaction
  const grouped = new Map<string, CaseEligibility[]>();
  for (const c of includedCases) {
    const key = `${c.productName}||${c.meddraTermText}`;
    if (!grouped.has(key)) {
      grouped.set(key, []);
    }
    grouped.get(key)!.push(c);
  }

  // Build contingency table for each pair
  for (const [key, cases] of grouped) {
    const [product, reaction] = key.split("||");

    // A = drug + reaction (these cases)
    const A = cases.length;

    // B = drug + no reaction (other cases with same product, different reaction)
    const B = includedCases.filter(
      (c) => c.productName === product && c.meddraTermText !== reaction
    ).length;

    // C = no drug + reaction (same reaction, different product)
    const C = includedCases.filter(
      (c) => c.productName !== product && c.meddraTermText === reaction
    ).length;

    // D = no drug + no reaction (all other cases)
    const D = includedCases.filter(
      (c) => c.productName !== product && c.meddraTermText !== reaction
    ).length;

    const table: ContingencyTable = { A, B, C, D };
    pairs.set(key, { cases, table });
  }

  return pairs;
}

/**
 * Execute a complete signal detection run
 */
export async function executeSignalDetectionRun(
  config: DetectionRunConfig
): Promise<ExecutionResult> {
  const startTime = performance.now();

  try {
    // Step 1: Fetch eligible cases
    const allCases = await fetchEligibleCases(config);
    const totalCasesAvailable = allCases.length;
    const includedCases = allCases.filter((c) => c.isEligible);
    const includedCaseCount = includedCases.length;
    const excludedCaseCount = totalCasesAvailable - includedCaseCount;
    const excludedDuplicateCount = allCases.filter((c) => c.isDuplicate).length;
    const excludedManualCount = allCases.filter((c) => c.isManuallyExcluded).length;

    // Step 2: Create detection run record
    const runId = generateRunId(config.orgId);

    // Insert run record in database
    const { data: runRecord, error: runError } = await supabase
      .from("signal_detection_runs")
      .insert({
        org_id: config.orgId,
        run_id: runId,
        initiated_by: config.initiatedById,
        methodology: config.methodology,
        methodology_version: config.methodologyVersion,
        meddra_version: config.meddraDictionaryVersion,
        minimum_case_count: config.minimumCaseCountA,
        minimum_cell_count: config.minimumCellCount,
        statistical_threshold: `${config.methodology} >= 2.0 AND ci_lower > 1.0 AND n >= ${config.minimumCaseCountA}`,
        parameters: JSON.stringify({
          minimumCaseCountA: config.minimumCaseCountA,
          minimumCellCount: config.minimumCellCount,
          prThreshold: config.prThreshold,
          caseStatusFilter: config.caseStatusFilter || null,
        }),
        calculation_version: '1.0',
        analysis_period_start: config.analysisPeriodStart.toISOString().split("T")[0],
        analysis_period_end: config.analysisPeriodEnd.toISOString().split("T")[0],
        case_status_filter: config.caseStatusFilter?.join(",") || null,
        total_cases_available: totalCasesAvailable,
        included_case_count: includedCaseCount,
        excluded_case_count: excludedCaseCount,
        excluded_duplicate_count: excludedDuplicateCount,
        excluded_manual_count: excludedManualCount,
        status: "In Progress",
      } as any)
      .select()
      .single();

    if (runError) {
      throw new Error(`Failed to create run record: ${runError.message}`);
    }

    const runUuid = runRecord.id;

    // Step 3: Build contingency tables
    const contingencyTables = buildContingencyTables(allCases, config.caseStatusFilter);

    // Step 4: Calculate statistics and generate candidates
    const candidates: SignalCandidateResult[] = [];

    for (const [pairKey, { cases, table }] of contingencyTables) {
      const parts = pairKey.split("||");
      const productName = parts[0] || "";
      const meddraTermText = parts[1] || "";

      // Only process if minimum case count met
      if (table.A < config.minimumCaseCountA) {
        continue;
      }

      const expectedCount = calculateExpectedCount(table);

      let prrValue: number | null = null;
      let prrCiLower: number | null = null;
      let prrCiUpper: number | null = null;
      let rorValue: number | null = null;
      let rorCiLower: number | null = null;
      let rorCiUpper: number | null = null;
      let meetsThreshold = false;
      let thresholdReason = "";

      if (config.methodology === "PRR" || config.methodology === "CLUSTERING") {
        const prrResult = calculatePRR(table, config.minimumCaseCountA, config.minimumCellCount);
        if (prrResult.value !== null) {
          prrValue = prrResult.value;
          prrCiLower = prrResult.ci_lower;
          prrCiUpper = prrResult.ci_upper;

          const thresholdEval = evaluatePRRThreshold(
            prrValue,
            prrCiLower || 0,
            table.A,
            config.prThreshold
          );
          meetsThreshold = thresholdEval.meetsThreshold;
          thresholdReason = thresholdEval.reason;
        } else {
          thresholdReason = prrResult.error || "PRR calculation failed";
        }
      }

      if (config.methodology === "ROR") {
        const rorResult = calculateROR(table, config.minimumCaseCountA, config.minimumCellCount);
        if (rorResult.value !== null) {
          rorValue = rorResult.value;
          rorCiLower = rorResult.ci_lower;
          rorCiUpper = rorResult.ci_upper;

          const thresholdEval = evaluateRORThreshold(
            rorValue,
            rorCiLower || 0,
            table.A,
            config.prThreshold
          );
          meetsThreshold = thresholdEval.meetsThreshold;
          thresholdReason = thresholdEval.reason;
        } else {
          thresholdReason = rorResult.error || "ROR calculation failed";
        }
      }

      candidates.push({
        productName,
        meddraTermText,
        meddraSoc: cases[0]?.meddraSoc || "",
        observedCount: table.A,
        expectedCount,
        supportingCaseIds: cases.map((c) => c.caseId),
        prrValue,
        prrCiLower,
        prrCiUpper,
        rorValue,
        rorCiLower,
        rorCiUpper,
        meetsThreshold,
        thresholdReason,
      });
    }

    // Step 5: Persist candidates
    if (candidates.length > 0) {
      const { error: candidateError } = await supabase.from("signal_candidates").insert(
        candidates.map((c) => ({
          run_id: runUuid,
          org_id: config.orgId,
          product_name: c.productName,
          meddra_term: c.meddraTermText,
          meddra_soc: c.meddraSoc,
          observed_count: c.observedCount,
          expected_count: c.expectedCount,
          calculation_method: config.methodology,
          prr_value: c.prrValue,
          prr_ci_lower: c.prrCiLower,
          prr_ci_upper: c.prrCiUpper,
          ror_value: c.rorValue,
          ror_ci_lower: c.rorCiLower,
          ror_ci_upper: c.rorCiUpper,
          meets_threshold: c.meetsThreshold,
          threshold_metric: c.thresholdReason,
          supporting_case_ids: c.supportingCaseIds,
          analysis_period_start: config.analysisPeriodStart
            ? config.analysisPeriodStart.toISOString().split("T")[0]
            : null,
          analysis_period_end: config.analysisPeriodEnd
            ? config.analysisPeriodEnd.toISOString().split("T")[0]
            : null,
        } as any))
      );

      if (candidateError) {
        throw new Error(`Failed to persist candidates: ${candidateError.message}`);
      }
    }

    // Step 6: Update run record as complete
    const calculationTimeMs = Math.round(performance.now() - startTime);
    const candidatesMeetingThreshold = candidates.filter((c) => c.meetsThreshold).length;

    const { error: updateError } = await supabase
      .from("signal_detection_runs")
      .update({
        status: "Complete",
        signals_detected: candidatesMeetingThreshold,
        calculation_time_ms: calculationTimeMs,
      })
      .eq("id", runUuid);

    if (updateError) {
      throw new Error(`Failed to update run record: ${updateError.message}`);
    }

    return {
      runId,
      statusSuccess: true,
      totalCasesAvailable,
      includedCaseCount,
      excludedCaseCount,
      excludedDuplicateCount,
      excludedManualCount,
      candidatesGenerated: candidates.length,
      candidatesMeetingThreshold,
      calculationTimeMs,
      candidates,
    };
  } catch (error) {
    const calculationTimeMs = Math.round(performance.now() - startTime);
    const errorMessage = error instanceof Error ? error.message : "Unknown error";

    return {
      runId: "",
      statusSuccess: false,
      totalCasesAvailable: 0,
      includedCaseCount: 0,
      excludedCaseCount: 0,
      excludedDuplicateCount: 0,
      excludedManualCount: 0,
      candidatesGenerated: 0,
      candidatesMeetingThreshold: 0,
      calculationTimeMs,
      candidates: [],
      errorMessage,
    };
  }
}

/**
 * Generate a unique run ID for an organization
 * Format: SDR-YYYY-MM-DD-NNN (Signal Detection Run)
 */
function generateRunId(orgId: string): string {
  const now = new Date();
  const date = now.toISOString().split("T")[0];  // YYYY-MM-DD
  const random = String(Math.floor(Math.random() * 1000)).padStart(3, "0");
  return `SDR-${date}-${random}`;
}

/**
 * Fetch and display previous detection run for comparison
 */
export async function getPreviousDetectionRun(
  orgId: string,
  productName: string,
  meddraTermText: string,
  beforeDate: Date
) {
  const { data, error } = await supabase
    .from("signal_detection_runs")
    .select(
      `
      id,
      run_id,
      created_at,
      methodology,
      prr_value,
      prr_ci_lower,
      prr_ci_upper,
      signal_candidates (
        observed_count,
        expected_count,
        prr_value,
        prr_ci_lower
      )
    `
    )
    .eq("org_id", orgId)
    .lt("created_at", beforeDate.toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .single();

  if (error) {
    console.warn("No previous detection run found:", error);
    return null;
  }

  return data;
}
