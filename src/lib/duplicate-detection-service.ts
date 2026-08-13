/**
 * Duplicate Detection Service
 * Identifies potential duplicate cases using deterministic matching rules
 * 
 * Duplicate candidates identified by:
 * 1. Same product + same MedDRA term + same patient initials + within 7 days
 * 2. Same case number (should not exist in normal flow)
 * 3. Same product + similar narrative (cosine similarity > 0.8)
 * 
 * MVP Phase: Use rules 1-2 only
 * Phase 2: Add narrative-based matching
 */

import { supabase } from "@/integrations/supabase/client";

export interface DuplicateCandidate {
  masterCaseId: string;
  masterCaseNumber: string;
  potentialDupCaseId: string;
  potentialDupCaseNumber: string;
  matchingReason: string;
  matchingScore: number;  // 0-100
  productName: string;
  meddraTermText: string;
  receivedDateDaysDiff: number;
}

export interface DuplicateDecision {
  masterCaseId: string;
  duplicateCaseId: string;
  decisionBy: string;
  decisionAt: Date;
  isDuplicate: boolean;
  notes: string;
}

/**
 * Scan for potential duplicate cases within an organization
 * Returns candidates that should be reviewed by a human
 */
export async function findDuplicateCandidates(
  orgId: string,
  lookbackDays: number = 30
): Promise<DuplicateCandidate[]> {
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - lookbackDays);

  // Fetch cases without the new columns (they may not exist in DB yet)
  const { data: cases, error } = await supabase
    .from("cases")
    .select(
      `
      id,
      case_number,
      product_name,
      meddra_term,
      patient_initials,
      received_date
    `
    )
    .eq("org_id", orgId)
    .gte("received_date", cutoffDate.toISOString().split("T")[0]);

  if (error) {
    console.error("Error fetching cases for duplicate detection:", error);
    return [];
  }

  if (!cases || cases.length === 0) {
    return [];
  }

  const candidates: DuplicateCandidate[] = [];
  const processed = new Set<string>();

  // Rule 1: Same product + same reaction + same patient initials + within 7 days
  for (let i = 0; i < cases.length; i++) {
    for (let j = i + 1; j < cases.length; j++) {
      const caseA = cases[i];
      const caseB = cases[j];
      
      if (!caseA || !caseB || !caseA.meddra_term || !caseB.meddra_term) continue;

      const key = `${caseA.id}-${caseB.id}`;
      if (processed.has(key)) continue;
      processed.add(key);

      // Check if matches
      const sameProduct = caseA.product_name === caseB.product_name;
      const sameReaction = caseA.meddra_term === caseB.meddra_term;
      const sameInitials =
        caseA.patient_initials &&
        caseB.patient_initials &&
        caseA.patient_initials === caseB.patient_initials;

      if (!sameProduct || !sameReaction) continue;

      const dateA = new Date(caseA.received_date);
      const dateB = new Date(caseB.received_date);
      const daysDiff = Math.abs(
        (dateA.getTime() - dateB.getTime()) / (1000 * 60 * 60 * 24)
      );

      if (daysDiff <= 7 && sameInitials) {
        // Strong candidate
        candidates.push({
          masterCaseId: dateA < dateB ? caseA.id : caseB.id,
          masterCaseNumber: dateA < dateB ? caseA.case_number : caseB.case_number,
          potentialDupCaseId: dateA < dateB ? caseB.id : caseA.id,
          potentialDupCaseNumber: dateA < dateB ? caseB.case_number : caseA.case_number,
          matchingReason: `Same product, same reaction, same patient initials, ${Math.round(daysDiff)}d apart`,
          matchingScore: 95,
          productName: caseA.product_name,
          meddraTermText: caseA.meddra_term,
          receivedDateDaysDiff: daysDiff,
        });
      } else if (daysDiff <= 7 && sameProduct && sameReaction) {
        // Weaker candidate (missing patient initials)
        candidates.push({
          masterCaseId: dateA < dateB ? caseA.id : caseB.id,
          masterCaseNumber: dateA < dateB ? caseA.case_number : caseB.case_number,
          potentialDupCaseId: dateA < dateB ? caseB.id : caseA.id,
          potentialDupCaseNumber: dateA < dateB ? caseB.case_number : caseA.case_number,
          matchingReason: `Same product, same reaction, ${Math.round(daysDiff)}d apart (patient initials missing)`,
          matchingScore: 70,
          productName: caseA.product_name,
          meddraTermText: caseA.meddra_term,
          receivedDateDaysDiff: daysDiff,
        });
      }
    }
  }

  // Rule 2: Same case number (should never happen but check anyway)
  const caseNumberMap = new Map<string, typeof cases>();
  for (const c of cases) {
    if (!caseNumberMap.has(c.case_number)) {
      caseNumberMap.set(c.case_number, []);
    }
    caseNumberMap.get(c.case_number)!.push(c);
  }

  for (const [caseNumber, duplicates] of caseNumberMap) {
    if (duplicates.length > 1) {
      for (let i = 0; i < duplicates.length; i++) {
        for (let j = i + 1; j < duplicates.length; j++) {
          const caseA = duplicates[i];
          const caseB = duplicates[j];
          
          if (!caseA || !caseB) continue;
          
          candidates.push({
            masterCaseId: caseA.id < caseB.id ? caseA.id : caseB.id,
            masterCaseNumber: caseA.id < caseB.id ? caseA.case_number : caseB.case_number,
            potentialDupCaseId: caseA.id < caseB.id ? caseB.id : caseA.id,
            potentialDupCaseNumber: caseA.id < caseB.id ? caseB.case_number : caseA.case_number,
            matchingReason: "CRITICAL: Same case number!",
            matchingScore: 100,
            productName: caseA.product_name,
            meddraTermText: caseA.meddra_term || "N/A",
            receivedDateDaysDiff: 0,
          });
        }
      }
    }
  }

  return candidates;
}

/**
 * Confirm that a case is a duplicate of a master case
 */
export async function confirmDuplicate(
  duplicateDecision: DuplicateDecision
): Promise<{ success: boolean; error?: string }> {
  try {
    // Update the duplicate case
    const { error: updateError } = await supabase
      .from("cases")
      .update({
        duplicate_of_case_id: duplicateDecision.masterCaseId,
        duplicate_decision_by: duplicateDecision.decisionBy,
        duplicate_decision_at: duplicateDecision.decisionAt.toISOString(),
        duplicate_decision_notes: duplicateDecision.notes,
      } as any)
      .eq("id", duplicateDecision.duplicateCaseId);

    if (updateError) {
      return { success: false, error: updateError.message };
    }

    // Log the decision
    await supabase.from("case_audit_events").insert({
      org_id: (await supabase.auth.getUser()).data.user?.user_metadata?.["org_id"],
      case_id: duplicateDecision.duplicateCaseId,
      entity: "duplicate_decision",
      entity_id: duplicateDecision.duplicateCaseId,
      action: "mark_as_duplicate",
      actor_id: duplicateDecision.decisionBy,
      actor_name: "System",
      before_state: { duplicate_of_case_id: null },
      after_state: {
        duplicate_of_case_id: duplicateDecision.masterCaseId,
        notes: duplicateDecision.notes,
      },
      metadata: { master_case_id: duplicateDecision.masterCaseId },
    });

    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
}

/**
 * Exclude a case from signal detection
 */
export async function excludeCase(
  caseId: string,
  excludedBy: string,
  reason: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { error: updateError } = await supabase
        .from("cases")
        .update({
          is_excluded: true,
          exclusion_reason: reason,
          excluded_by: excludedBy,
          excluded_at: new Date().toISOString(),
        } as any)
        .eq("id", caseId);

    if (updateError) {
      return { success: false, error: updateError.message };
    }

    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
}

/**
 * Undo case exclusion
 */
export async function includeCase(
  caseId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { error: updateError } = await supabase
        .from("cases")
        .update({
          is_excluded: false,
          exclusion_reason: null,
          excluded_by: null,
          excluded_at: null,
        } as any)
        .eq("id", caseId);

    if (updateError) {
      return { success: false, error: updateError.message };
    }

    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
}

/**
 * Get summary of duplicate status for organization
 */
export async function getDuplicateSummary(
  orgId: string
): Promise<{
  totalCases: number;
  markedDuplicates: number;
  candidatePairs: number;
}> {
  const { count: totalCount } = await supabase
    .from("cases")
    .select("id", { count: "exact" })
    .eq("org_id", orgId);

  const { count: duplicateCount } = await supabase
    .from("cases")
    .select("id", { count: "exact" })
    .eq("org_id", orgId)
    .not("duplicate_of_case_id", "is", null);

  const candidates = await findDuplicateCandidates(orgId);

  return {
    totalCases: totalCount || 0,
    markedDuplicates: duplicateCount || 0,
    candidatePairs: candidates.length,
  };
}
