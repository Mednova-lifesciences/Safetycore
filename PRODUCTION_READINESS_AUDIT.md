# SafetyCore Production Readiness Audit

**Audit Date:** 2026-08-12  
**Scope:** Complete codebase, database schema, business logic, and regulatory readiness assessment  
**Classification:** READ-ONLY AUDIT - NO CODE CHANGES MADE  
**Target Audience:** NAFDAC-readiness evaluation, organizational PV deployment, regulatory compliance

---

## EXECUTIVE SUMMARY

SafetyCore is a **partially functional prototype** positioned as a pharmacovigilance platform. While it demonstrates solid foundational architecture for case management, authorization, and audit logging, it contains **critical gaps that would prevent credible regulatory deployment** without substantial remediation.

### Current State

- ✅ **Foundation-grade:** Case intake, status workflow, basic audit trails, role-based access, Supabase integration
- ⚠️ **Prototype-grade:** Signal detection (simple case clustering only), E2B submission (attestation only, no transmission), MedDRA (hardcoded list, not real dictionary)
- ❌ **Missing entirely:** Duplicate detection, proper coding history, E2B/HL7 validation, signal statistics, PSUR generation logic, segregation-of-duties enforcement, exposure data support

### Key Regulatory Risks

1. **Signal detection claims reliability:** Threshold-based clustering is not validated statistical analysis
2. **E2B submissions marked "Transmitted" without actual transmission:** Data integrity risk
3. **MedDRA is a placeholder:** Cannot support real coding or hierarchical analysis
4. **No duplicate detection:** Case counts unreliable, signal detection invalid
5. **Minimal audit trail:** Cannot prove decisions were made consistently or by authorized actors
6. **No versioning of case data or coding decisions:** Cannot trace investigational decisions over time
7. **WhatsApp consent handling rudimentary:** Does not meet NDPR/data privacy regulatory expectations
8. **QMS is logging only, not process control:** No workflow enforcement, no SOP linkage

---

## SECTION A: CURRENT ARCHITECTURE

### Technology Stack

[CODE] Node.js/React/TypeScript on TanStack Start framework  
[CODE] Supabase PostgreSQL backend with Row-Level Security (RLS)  
[CODE] Vite for build/dev tooling  
[CODE] React Query for client-side data fetching  
[CODE] Basic form UI with custom CSS (no form validation framework)

### Database Schema

[SCHEMA] 13 main tables: organizations, profiles, user_roles, products, sites, cases, case_follow_ups, case_codings, case_audit_events, case_submissions, whatsapp_threads/messages/extracts, signals, signal_reviews, aggregate_reports, qms_entries, notifications, attachments

### Authorization Model

[CODE] Supabase Auth (JWT-based)  
[CODE] RLS policies enforced at database level  
[CODE] Four roles: FIELD_ASSOCIATE, PV_COORDINATOR, PV_MANAGER, ADMIN  
[CODE] org_id-based multi-tenancy (single org hardcoded in seed data)  
[CODE] Security Definer functions in app_private schema (migration 20260811083635)

### Access Control Specifics

[CODE] Field Associates: Create cases, see own cases only  
[CODE] Coordinators: View/update assigned cases, see basic workflow  
[CODE] Managers: Full case visibility, signal review, submissions, report generation  
[CODE] Admin: User management, product/site config

---

## SECTION B: WHAT IS GENUINELY PRODUCTION-READY

### 1. Case Data Capture (Triage)

[CODE] ✅ Intake form captures reporter type, patient demographics, product, batch, narrative, onset date, seriousness criteria  
[CODE] ✅ Case number auto-generation (NG-ICSR-YYYY-#### format)  
[CODE] ✅ Regulatory clock calculation (15d serious, 90d non-serious)  
[CODE] ✅ Due date enforcement at UI level  
[SCHEMA] ✅ Database schema supports multi-product, multi-reaction cases (but flattened into single meddra_term)

**Confidence:** Foundation ready, but data model lacks depth for real world complexity

### 2. Role-Based Access Control

[CODE] ✅ RLS enforces org_id isolation  
[CODE] ✅ RLS enforces role-based visibility  
[CODE] ✅ Service role key not exposed in client environment  
[CODE] ✅ Function-level security via SECURITY DEFINER in app_private schema (migration 20260811083635)

**Confidence:** RLS implementation is correct; however, UI-level permission checks exist but could be bypassed if client-side authorization is not trusted

### 3. Case Status Workflow

[CODE] ✅ Six statuses: Triage → Coding → Medical Review → QC → Submitted → Closed  
[CODE] ✅ Status transitions logged in audit trail  
[CODE] ✅ Due dates tracked per status  
[CODE] ✅ Submission readiness gate (all three reviews must be complete)

**Confidence:** Workflow enforcement exists at application level; not enforced at database level

### 4. Append-Only Audit Trail

[SCHEMA] ✅ case_audit_events table (INSERT-only via RLS)  
[CODE] ✅ logAudit() captures: actor, action, timestamp, metadata, entity type  
[CODE] ✅ QMS entry logging for signal decisions and submissions  
[CODE] ✅ Notification logging  
[SCHEMA] ⚠️ No deletion protection; admin could truncate via service role

**Confidence:** Audit trail structure is compliant; but lacks immutability guarantees

### 5. WhatsApp Intake (Prototype)

[CODE] ✅ UI captures WhatsApp thread simulation  
[CODE] ✅ Message flow visualization  
[CODE] ✅ Consent checkbox (criteria flags)  
[CODE] ✅ ICSR minimum criteria validation  
[CODE] ⚠️ No actual WhatsApp API integration (demo-only)  
[CODE] ⚠️ Consent handling: checkbox only, no timestamp or legal basis recording

**Confidence:** UI exists, backend structure exists, but not production-ready

### 6. Case Coding History

[SCHEMA] ✅ case_codings table (immutable history)  
[CODE] ✅ MedDRA term + SOC captured  
[CODE] ✅ Coded by + timestamp recorded  
[CODE] ⚠️ Dictionary version hardcoded to "INTERNAL-DEMO"

**Confidence:** Structure ready, data integrity ready; data quality unproven

### 7. Dashboard & Metrics

[CODE] ✅ Case load by status  
[CODE] ✅ Overdue/due-soon alerts  
[CODE] ✅ Individual workload visibility  
[CODE] ✅ Recent cases table  
[CODE] ✅ Signal count  
[CODE] ✅ WhatsApp queue depth

**Confidence:** UI-ready; metrics are read-only aggregations from case table

---

## SECTION C: WHAT IS PROTOTYPE/DEMO ONLY

### 1. MedDRA / WHO-DD Coding

[CODE] ❌ **Hardcoded list of 15 terms:** Nausea, Vomiting, Diarrhoea, Headache, Dizziness, Rash, Pruritus, Angioedema, Anaphylactic reaction, Hepatic enzyme increased, Thrombocytopenia, Hypoglycaemia, Fatigue, Pyrexia, Cough  
[CODE] ❌ SOC mapping hardcoded in SOC_MAP object  
[CODE] ❌ No MedDRA hierarchy (LLT/PT/HLT/SOC relationships)  
[CODE] ❌ No MedDRA versioning  
[CODE] ❌ No MedDRA search/browser UI  
[CODE] ❌ dictionary_version hardcoded to "INTERNAL-DEMO"

**Regulatory Impact:** Cannot generate valid E2B or PSUR without real MedDRA. Signal detection thresholds based on crude term matching, not validated medical concepts. Any organization relying on this for NAFDAC submission would face immediate rejection.

**Why it matters:** MedDRA is a licensed, controlled vocabulary maintained by ICH. Every adverse event term must be coded to a valid PT and SOC. Inconsistent coding compromises signal detection validity and regulatory credibility.

### 2. Signal Detection Algorithm

[CODE] ❌ **Simple case clustering only:**

```typescript
// From signals.tsx, lines 61-70
const clusters = Object.values(
  (cases ?? []).reduce<Record<string, { product: string; term: string; n: number }>>((acc, c) => {
    if (!c.meddra_term) return acc;
    const key = `${c.product_name}||${c.meddra_term}`;
    acc[key] ??= { product: c.product_name, term: c.meddra_term, n: 0 };
    acc[key]!.n += 1;
    return acc;
  }, {}),
).filter((x) => x.n >= SIGNAL_THRESHOLD);
```

[CODE] ⚠️ SIGNAL_THRESHOLD hardcoded to 2 (pv.ts, line 96)  
[CODE] ❌ No calculation of actual statistical measures (PRR, ROR, IC, EBGM)  
[CODE] ❌ No observed vs. expected analysis  
[CODE] ❌ No temporal trend analysis  
[CODE] ❌ No exposure denominator  
[CODE] ❌ No duplicate exclusion (duplicates counted multiple times)  
[CODE] ❌ No case-series review capability  
[CODE] ❌ No SMQ-based detection

**Regulatory Impact:** Crossing a case-count threshold is NOT signal detection by pharmacovigilance standards. This is case clustering. A regulator would reject any safety signal labeled "Confirmed" based solely on reaching n=2.

### 3. E2B(R3) Submission

[CODE] ❌ **Attestation-only, no transmission:**

```typescript
// From cases.$caseId.tsx, lines 131-142
const { error } = await supabase.from("case_submissions").insert({
  org_id: session.orgId,
  case_id: c.id,
  destination: "NAFDAC E2B(R3) Gateway",
  message_type: "ichicsr",
  state: "Transmitted", // ← LABELED "Transmitted" WITHOUT TRANSMISSION
  attested_by: session.userId,
  attestation_text: `I, ${session.fullName}, attest that this ICSR is complete and accurate for regulatory submission.`,
  payload_preview: preview,
});
```

[CODE] ❌ Payload marked "Transmitted" without actual API call  
[CODE] ❌ No message ID generation for regulatory tracking  
[CODE] ❌ No HL7 RM schema validation  
[CODE] ❌ No nullFlavor handling for missing fields  
[CODE] ❌ No acknowledgment handling  
[CODE] ❌ No retry logic  
[CODE] ❌ No delivery confirmation  
[CODE] ❌ No gateway integration code visible

[CODE] 🟡 buildE2BPreview() generates JSON representation (pv.ts lines 155-180), but this is not valid E2B(R3) XML

**Regulatory Impact (CRITICAL):** If a case is marked "Transmitted" when nothing was transmitted, this is a **data integrity violation**. An organization could believe they have met a regulatory deadline when they have not. An auditor reviewing system logs would see false submission records.

### 4. PSUR / PBRER Generation

[CODE] ⚠️ Draft reports UI exists (reports.tsx)  
[CODE] ✅ Captures reporting period, product name, case count, serious count  
[CODE] ❌ No actual document generation  
[CODE] ❌ No exposure data integration  
[CODE] ❌ No benefit-risk assessment template  
[CODE] ❌ No signal summary automation  
[CODE] ❌ Content stored as flat JSON (summary text only)  
[CODE] ❌ No document versioning or workflow  
[CODE] ❌ No export to Word/PDF

**Regulatory Impact:** Organizations may believe they can generate regulatory-ready PSURs; in reality, they have draft aggregation templates. Cannot meet NAFDAC reporting deadlines without external report authoring.

### 5. Duplicate Detection

[CODE] ❌ **No duplicate detection whatsoever**  
[CODE] ❌ No deterministic matching on reporter/patient/product/date  
[CODE] ❌ No similarity scoring  
[CODE] ❌ No candidate duplicate workflow  
[CODE] ❌ No master-case management  
[CODE] ❌ No merge/link/dismiss decision history

**Regulatory Impact:** Every case is counted as distinct. Duplicate cases inflate signal counts and make thresholds unreliable. A reporter could submit the same case 3 times and it would trigger a signal at n=2.

### 6. WhatsApp Integration

[CODE] ❌ Demo-only with hardcoded reporter simulations  
[CODE] ❌ No real WhatsApp API integration  
[CODE] ❌ No message polling/webhooks  
[CODE] ❌ No external message ID tracking  
[CODE] ❌ NDPR consent handling rudimentary (checkbox only)

**Regulatory Impact:** Cannot receive real unsolicited adverse events. Prototype for demonstrating workflow, not production ready.

### 7. QMS / SOP Management

[CODE] ✅ Logging table exists  
[CODE] ✅ Manual entry UI exists  
[CODE] ⚠️ SOP documents referenced but not stored  
[CODE] ❌ No SOP versioning  
[CODE] ❌ No training records linked  
[CODE] ❌ No effective date enforcement  
[CODE] ❌ No deviation workflow  
[CODE] ❌ No CAPA workflow  
[CODE] ❌ No change control  
[CODE] ❌ No closure/evidence tracking

**Regulatory Impact:** QMS is a logging system, not a process-control system. Cannot demonstrate that operations actually follow documented SOPs.

---

## SECTION D: CRITICAL BLOCKERS FOR PRODUCTION

### **P0-1: Signal Detection is Not Validated Pharmacovigilance**

**Problem:** The system claims "Signal Detection" but implements only case clustering. No statistical validation, no disproportionality analysis, no reproducibility, no thresholds based on evidence.

**Evidence:**

- [CODE] signals.tsx line 61-70: Simple object key grouping by product||term
- [CODE] pv.ts line 96: SIGNAL_THRESHOLD = 2
- [CODE] No PRR, ROR, IC, EBGM, MGPS calculations anywhere in codebase

**Why it matters:**

- A safety signal must be _validated_ before being marked "Confirmed"
- A case count of n≥2 is not validation—it's clustering
- Regulators expect documented statistical methodology
- Organizations will face rejection if they submit based on this

**Regulatory/Operational Impact:**

- Cannot submit signals to NAFDAC with confidence
- False positives will damage credibility
- Cannot defend signal closure decisions

**Recommended Solution:**

- Implement proper signal statistics (PRR/ROR minimum for small datasets)
- Store calculation parameters, inputs, and results with each signal run
- Separate "detected pattern" from "validated signal" in workflow
- Require second review before "Confirmed"

**Dependencies:** SME/regulatory confirmation on which statistical methods are appropriate for Nigerian PV context

**Estimated Complexity:** HIGH (1-2 weeks for basic PRR/ROR, MORE for full suite)

**Database Changes Required:** YES (signals table needs method, inputs_json, results_json, run_parameters)

**External Integration Required:** NO (but may need MedDRA hierarchy)

---

### **P0-2: E2B Submissions Falsely Marked "Transmitted" (Data Integrity Violation)**

**Problem:** Cases are submitted to regulatory gateway and marked status="Transmitted" but no actual API call occurs.

**Evidence:**

- [CODE] cases.$caseId.tsx lines 131-142: INSERT into case_submissions with state: "Transmitted" but no HTTP request to gateway
- [CODE] No integration code found anywhere in codebase for actual E2B gateway

**Why it matters:**

- Organizations believe they have met regulatory deadlines when they haven't
- Audit trails show false submission records
- **Regulatory risk:** Regulatory inspectors can trace that submission was never received
- Violates data integrity expectations (21 CFR Part 11, ALCOA+)

**Regulatory/Operational Impact:**

- CRITICAL: Organizations will miss actual submission deadlines
- Audit fails when regulator checks receipt records
- Undermines credibility of entire system

**Recommended Solution:**

- Either: (a) Implement actual E2B gateway API with delivery confirmation, OR
- (b) Change status to "Exported" (current terminology) and document that export ≠ transmission
- Add message_id, ack_status, ack_timestamp to case_submissions table
- Add retry logic for failed transmissions
- Generate audit events for transmission failures

**Dependencies:** E2B gateway API documentation and credentials

**Estimated Complexity:** HIGH (2-4 weeks depending on gateway maturity)

**Database Changes Required:** YES (case_submissions needs delivery tracking fields)

**External Integration Required:** YES (gateway endpoint)

---

### **P0-3: MedDRA is a Hardcoded Placeholder, Not Licensed Dictionary**

**Problem:** 15-term hardcoded list labeled "INTERNAL-DEMO"; cannot perform real MedDRA-based analysis, signal detection, or E2B submissions.

**Evidence:**

- [CODE] pv.ts lines 59-73: MEDDRA_TERMS hardcoded list
- [CODE] pv.ts lines 75-89: SOC_MAP hardcoded object
- [CODE] Migrations: dictionary_version = "INTERNAL-DEMO"
- [CODE] No MedDRA hierarchy, versioning, or licensing code

**Why it matters:**

- Every ICSR must be coded to valid MedDRA PT and SOC
- Cannot generate valid E2B or PSUR without real MedDRA
- Cannot support SMQ-based detection
- Cannot prove consistency of coding over time

**Regulatory/Operational Impact:**

- Cannot submit to NAFDAC (will be rejected for invalid coding)
- Cannot generate aggregate reports credibly
- Cannot defend signal decisions based on MedDRA hierarchies

**Recommended Solution:**

- Procure MedDRA license (from Northsalem Medical Ltd in Africa region)
- Implement MedDRA browser/picker UI
- Store MedDRA version with every case and coding decision
- Support version upgrades with re-coding workflow
- Store LLT→PT→HLT→SOC hierarchy in database

**Dependencies:** MedDRA licensing agreement; SME confirmation on version requirements

**Estimated Complexity:** HIGH (3-6 weeks plus licensing procurement)

**Database Changes Required:** YES (new tables for MedDRA hierarchy; cases table needs meddra_version)

**External Integration Required:** YES (MedDRA licensing/data)

---

### **P0-4: No Duplicate Detection (Signal Counts Unreliable)**

**Problem:** Every submitted case is counted distinctly. No duplicate detection, no master-case relationship, no merge workflow.

**Evidence:**

- [CODE] cases table: No master_case_id field, no duplicate_of field
- [CODE] No similarity detection code anywhere
- [CODE] No duplicate decision workflow
- [SCHEMA] No signal_cases junction table to track which cases contributed to which signal

**Why it matters:**

- A reporter can submit the same event 3 times; counted as n=3 cases
- Signal thresholds become unreliable
- Aggregate reports overcount exposures
- Cannot justify "Confirmed" signals if some supporting cases are duplicates

**Regulatory/Operational Impact:**

- Signal detection credibility undermined
- Cannot defend case counts to regulators
- Organizations cannot confidently manage case inventory

**Recommended Solution:**

- Implement deterministic matching on (reporter, patient, product, date, narrative_hash)
- Implement probabilistic duplicate scoring (reporter name, patient age/initials, date proximity)
- Create duplicate_decision table (link/merge/dismiss with justification)
- Create master-case relationships
- Update signal calculations to exclude linked duplicates

**Dependencies:** Data quality assessment of test data

**Estimated Complexity:** MEDIUM-HIGH (2-3 weeks)

**Database Changes Required:** YES (significant schema changes to case linking)

**External Integration Required:** NO (but may benefit from NLP for narrative similarity)

---

### **P0-5: Signal-to-Case Traceability Missing**

**Problem:** Signals table stores product + term + count, but does NOT store which specific cases contributed. If a signal is "Confirmed," there is no permanent record of supporting cases at confirmation time.

**Evidence:**

- [SCHEMA] signals table: id, signal_ref, product_name, meddra_term, case_count, status, reviewed_by, reviewed_at, review_decision
- [CODE] No signal_cases junction table
- [CODE] signals.tsx recalculates case count dynamically from cases table (case_count becomes stale)

**Why it matters:**

- Cannot reproduce signal detection decision months later
- Cannot audit which cases were included in confirmation
- If case status is later changed/deleted, signal history is lost
- Violates ALCOA+ reproducibility requirement

**Regulatory/Operational Impact:**

- Cannot defend "Confirmed" signal decision if asked
- Audit trail incomplete
- Cannot satisfy regulatory investigation of signal lifecycle

**Recommended Solution:**

- Create signal_cases junction table (signal_id, case_id, included_at, included_by)
- Record which cases were included at time of signal confirmation
- Make signal case-list immutable (INSERT-only)
- Add signal snapshot (frozen case count, supporting case IDs, calculation parameters)

**Dependencies:** None

**Estimated Complexity:** MEDIUM (1-2 weeks)

**Database Changes Required:** YES (new junction table)

**External Integration Required:** NO

---

### **P0-6: Case Versioning / Follow-up Handling Incomplete**

**Problem:** follow_up_count is tracked but follow-up cases are not linked to original case. Cannot reconstruct case evolution or identify which version was submitted.

**Evidence:**

- [SCHEMA] cases table: follow_up_count (int), but no follow_up_of_case_id field
- [SCHEMA] case_follow_ups table: request/response pairs, but not "follow-up versions" (revised cases)
- [CODE] No version history UI

**Why it matters:**

- Cannot trace safety data evolution (e.g., "initial report said rash, follow-up clarified anaphylaxis")
- Cannot track which version was submitted to regulator
- Cannot justify case status changes if follow-up requires re-coding

**Regulatory/Operational Impact:**

- Cannot defend case decisions if follow-up data exists
- Audit trail incomplete for case progression
- Cannot manage case versions properly

**Recommended Solution:**

- Add follow_up_of_case_id (uuid) to cases table to link follow-up cases to original
- Implement version tracking in cases table (version_number, parent_case_id)
- Store submission snapshot (which case version was submitted)
- Implement follow-up case workflow (create new case version vs. amend existing)

**Dependencies:** PV SME decision on follow-up case model

**Estimated Complexity:** MEDIUM (1-2 weeks)

**Database Changes Required:** YES

**External Integration Required:** NO

---

### **P0-7: Audit Trail Can Be Truncated (No Immutability)**

**Problem:** case_audit_events is INSERT-only via RLS, but admin/service role could truncate table or delete records.

**Evidence:**

- [SCHEMA] case_audit_events: No DELETE policy, but tables can be dropped by schema owner
- [CODE] No application-level audit trail export/verification

**Why it matters:**

- GxP and 21 CFR Part 11 require immutable audit trails
- Malicious admin could destroy evidence of unauthorized changes
- No tamper-evident mechanism

**Regulatory/Operational Impact:**

- Fails regulatory audit for data integrity
- Cannot prove no deletions occurred
- Organizations cannot defend case decisions

**Recommended Solution:**

- Implement append-only write-ahead log (separate immutable table)
- Add cryptographic hash chains or timestamps to audit events
- Implement audit export function with integrity verification
- Disable schema-level DROP on audit tables via PostgreSQL role restrictions

**Dependencies:** None

**Estimated Complexity:** MEDIUM (1-2 weeks)

**Database Changes Required:** YES (audit validation infrastructure)

**External Integration Required:** NO

---

---

## SECTION E: SIGNAL DETECTION DEEP DIVE

### Current Implementation Assessment

**Algorithm:** Simple case clustering by product + MedDRA term  
**Threshold:** Hardcoded n≥2  
**Reproducibility:** Case count recalculated dynamically (not frozen at detection time)  
**Statistical Method:** None  
**Disproportionality Support:** None  
**Temporal Analysis:** None  
**Exposure Denominator:** None  
**Case Weighting:** None

### Detection Method Accuracy

| Method                             | Supported? | Appropriate for Current Data | Comments                                     |
| ---------------------------------- | :--------: | :--------------------------: | -------------------------------------------- |
| Case clustering                    |   ✅ YES   | ⚠️ ONLY as exploratory step  | Current implementation is exploratory only   |
| PRR (Proportional Reporting Ratio) |   ❌ NO    |            ✅ YES            | Small dataset appropriate; no implementation |
| ROR (Reporting Odds Ratio)         |   ❌ NO    |            ✅ YES            | Small dataset appropriate; no implementation |
| IC / BCPNN                         |   ❌ NO    |       ❌ NEEDS PRIORS        | Requires Bayesian prior; data too small      |
| EBGM / MGPS                        |   ❌ NO    |    ❌ NEEDS LARGE DATASET    | Requires >500 cases typically                |
| Temporal trend                     |   ❌ NO    |         ⚠️ POSSIBLE          | Data volume may be too small                 |
| SMQ-based detection                |   ❌ NO    |         ✅ POSSIBLE          | Requires MedDRA SMQs (not available)         |
| Case-series review                 |   ❌ NO    |          ✅ MANUAL           | Could be supported with UI                   |
| Observed vs. Expected              |   ❌ NO    |    ❌ NEEDS EXPOSURE DATA    | No exposure data captured                    |

### Signal Lifecycle Comparison: Current vs. Expected

| Stage                        |                       Current                        |                                       Expected                                        | Gap                            |
| ---------------------------- | :--------------------------------------------------: | :-----------------------------------------------------------------------------------: | ------------------------------ |
| **1. Detection**             |                  ✅ Case clustering                  |                       Case clustering + statistical validation                        | Statistical methods missing    |
| **2. Validation**            |             ✅ Manager "Validate" button             | Structured validation plan (data quality checks, narrative review, literature search) | Validation is manual only      |
| **3. Confirmation**          |            ✅ Manager "Confirmed" button             |                     Medical expert assessment + causality review                      | No causality/expert review     |
| **4. Prioritization**        |                      ❌ Missing                      |                            Risk ranking, exposure estimate                            | No prioritization framework    |
| **5. Assessment**            |                      ❌ Missing                      |                       Benefit-risk analysis, regulatory history                       | No assessment workflow         |
| **6. Recommendation/Action** |                      ❌ Missing                      |                               Risk mitigation decision                                | No action tracking             |
| **7. Follow-up**             | ⚠️ Follow-up requests exist on cases, not on signals |                      Ongoing monitoring, periodic re-evaluation                       | Not linked to signal lifecycle |
| **8. Closure/Monitoring**    |    ⚠️ Status can be "Refuted" but no closure date    |                              Documented closure criteria                              | No closure workflow            |

### Key Gap: Distinction Between "Detected Pattern" and "Confirmed Safety Signal"

[CODE] Current workflow blurs this distinction:

1. Cases cluster at n≥2 → raised as "New" signal
2. Manager clicks "Validate" → changes to "Under Validation" (but no validation process occurs)
3. Manager clicks "Confirmed" → immediately labeled "Confirmed"

[IND] Pharmacovigilance industry standard: A "confirmed safety signal" requires:

- Medical review (not just case count)
- Causality assessment
- Literature review
- Risk evaluation
- **Not just crossing a statistical threshold**

**Regulatory Issue:** If a signal is labeled "Confirmed" based solely on n≥2, regulators will reject this as inadequate evidence.

---

## SECTION F: DATA FOUNDATION ASSESSMENT

### Case Model Completeness

| Aspect                          | Field Name                                     |   Status   | Comments                                            |
| ------------------------------- | ---------------------------------------------- | :--------: | --------------------------------------------------- |
| **Multiple products per case**  | product_id (single)                            | ⚠️ PARTIAL | Only one product_id; product_name is text duplicate |
| **Multiple reactions per case** | meddra_term (single)                           |   ❌ NO    | Only one reaction; should be junction table         |
| **Patient demographics**        | patient_initials, age, sex                     |   ✅ YES   | Basic demographics captured                         |
| **Country**                     | ❌ MISSING                                     |   ❌ NO    | No country field; regulatory requirement for NAFDAC |
| **Indication**                  | ❌ MISSING                                     |   ❌ NO    | No clinical indication for drug use                 |
| **Dose**                        | ❌ MISSING                                     |   ❌ NO    | No dose/route/frequency data                        |
| **Formulation**                 | ❌ MISSING                                     |   ❌ NO    | No formulation details                              |
| **Batch/lot**                   | batch_number                                   |   ✅ YES   | Captured as text                                    |
| **Therapy dates**               | onset_date only                                | ⚠️ PARTIAL | No start date, end date, or duration                |
| **Event onset**                 | onset_date                                     |   ✅ YES   | Single date captured                                |
| **Seriousness criteria**        | criteria_death, criteria_hospitalization, etc. |   ✅ YES   | 5 criteria as booleans                              |
| **Outcome**                     | outcome                                        |   ✅ YES   | Captured from OUTCOMES list                         |
| **Reporter information**        | reporter_type, reporter_name, reporter_contact |   ✅ YES   | Basic reporter data                                 |
| **Dechallenge/Rechallenge**     | ❌ MISSING                                     |   ❌ NO    | Not captured                                        |
| **Causality assessment**        | ❌ MISSING                                     |   ❌ NO    | No causality score/justification                    |
| **Concomitant medicines**       | ❌ MISSING                                     |   ❌ NO    | No concomitant drugs recorded                       |
| **Medical history**             | ❌ MISSING                                     |   ❌ NO    | No relevant history                                 |
| **Case versioning**             | follow_up_count                                | ⚠️ PARTIAL | Counter exists, but versions not linked             |
| **Source/report type**          | report_type (Initial/Follow-up text)           |   ✅ YES   | Captured                                            |
| **Literature cases**            | channel                                        | ⚠️ PARTIAL | "Direct Entry" or "WhatsApp" only                   |
| **Study cases**                 | ❌ MISSING                                     |   ❌ NO    | No study-source cases                               |
| **Spontaneous cases**           | ✅ YES                                         | All cases  | All captured as spontaneous                         |
| **AEFI cases**                  | ❌ MISSING                                     |   ❌ NO    | No vaccine/AEFI-specific fields                     |
| **Duplicate relationships**     | ❌ MISSING                                     |   ❌ NO    | No master-case linking                              |

### Critical Data Model Flaws

**Flattened Data:**

- Single `meddra_term` should be junction table (cases_adverse_events)
- Single `product_id` should be junction table (cases_products)
- No concomitant_medications table
- No medical_history table

**Missing Regulatory Fields:**

- Country of occurrence (required for NAFDAC)
- Indication for drug use
- Dose/route/frequency
- Therapy dates (start/end/duration)
- Causality assessment
- Dechallenge outcome

**Versioning Issues:**

- Follow-up cases not linked to originals
- No version snapshot mechanism
- No immutable follow-up history

---

## SECTION G: MEDDRA / WHODRUG AUDIT

### Current State (All Demo/Placeholder)

[CODE] ✅ Placeholder list exists: 15 hardcoded PT terms  
[CODE] ✅ SOC mapping hardcoded  
[CODE] ✅ dictionary_version recorded ("INTERNAL-DEMO")  
[SCHEMA] ❌ No MedDRA hierarchy tables  
[SCHEMA] ❌ No MedDRA versioning  
[SCHEMA] ❌ No WHO-Drug integration

### MedDRA Licensing & Hierarchy Requirements

**Procurement/Licensing:** [REG] MedDRA is maintained by ICH and licensed by Northsalem Medical Ltd (Africa office). Annual cost ~€2000-5000 depending on usage tier.

**Functional Requirements:**

- LLT (Lowest Level Term) → PT (Preferred Term) mapping
- HLT (High Level Term) groupings
- SOC (System Organ Class) assignment
- Version management (22.1, 23.0, etc.)
- Coding stability over versions

**Engineering Requirements:**

- Create meddra_terms table (llt_id, llt_name, pt_id, pt_name, hlt_id, hlt_name, soc_name, version)
- Add meddra_version to cases + case_codings tables
- Implement MedDRA browser UI (search, hierarchy visualization)
- Support version upgrades with re-coding workflow

### WHO-Drug Status

[CODE] ❌ No WHO-Drug implementation  
[IND] WHO-Drug is licensed separately; covers drug name, strength, form, route, manufacturer

**Should SafetyCore support WHO-Drug?**

- [IND] Yes, for proper product coding in E2B submissions
- But can start with product name + batch + formulation text fields
- WHO-Drug implementation is lower priority than MedDRA

### Implications for Regulatory Use

**Without real MedDRA:**

- ❌ Cannot generate valid E2B(R3) messages
- ❌ Cannot perform SMQ-based signal detection
- ❌ Cannot support MedDRA hierarchy queries
- ❌ Cannot upgrade MedDRA versions (case recoding)
- ❌ Cannot participate in standard PV workflows (PSUR, aggregate reporting)

**Why this is unacceptable for NAFDAC:**

- [REG] E2B(R3) mandates valid MedDRA coding
- [REG] PSUR / PBRER require MedDRA hierarchies
- [IND] Organizations cannot defend coding decisions without version tracking

---

## SECTION H: DUPLICATE DETECTION AUDIT

**Current State:** ❌ No duplicate detection whatsoever

**What Exists:**

- [CODE] case_follow_ups table (follow-up requests, not duplicate management)
- [CODE] No similarity functions
- [CODE] No deduplication workflow
- [CODE] No master-case relationships

**What's Missing:**

- Deterministic matching (reporter + patient initials + product + event + date)
- Probabilistic scoring (Jaccard similarity on narratives, etc.)
- Candidate duplicate UI
- Merge/link/dismiss workflow
- Master-case master data
- Duplicate decision audit trail

**Why Duplicates Break Signal Detection:**

Example:

```
Case 1: Reporter "Mercy Clinic" → Product "Amoxiclav" → Event "Rash" → Date 2026-08-01
Case 2: Reporter "Mercy Clinic" → Product "Amoxiclav" → Event "Rash" → Date 2026-08-02 (same patient, same reporter, same product, off by 1 day)
Case 3: Same as Case 1 (exact duplicate)

Signal Detection:
Without dedup: n=3 → Raises signal (threshold=2) ✅
With dedup: n=1 → No signal ❌

Result: False positive signal that would be rejected by NAFDAC
```

**Regulatory Impact:** Cannot defend any signal if duplicates are not managed.

---

## SECTION I: E2B(R3) AUDIT

### Current Implementation Status

[CODE] Exists: buildE2BPreview() function (pv.ts lines 155-180)  
[CODE] Output: JSON object, not XML  
[SCHEMA] Exists: case_submissions table (state, attested_by, attestation_text, payload_preview)  
[CODE] ❌ No E2B schema validation  
[CODE] ❌ No HL7 v3 RM compliance check  
[CODE] ❌ No gateway integration  
[CODE] ❌ No message ID generation (ICH requirement)  
[CODE] ❌ No nullFlavor handling  
[CODE] ❌ No transmission/acknowledgment

### E2B(R3) Structure Gaps

[REG] ICH E2B(R3) requires:

- Message wrapper with messageType="ichicsr"
- safetyReportId (case number) ✅
- receiveDate ✅
- primarySource qualification (reporter type) ✅
- patient demographics ⚠️ PARTIAL
- reaction with proper MedDRA PT coding ❌ (using placeholder list)
- seriousness assessment ✅
- outcome ✅
- narrative ✅
- drug section with proper WHO-Drug coding ❌
- concomitant medications ❌
- medical history ❌

### What's Needed for Production

1. **Schema Validation:**
   - Use HL7 FHIR Shorthand or XSD validator
   - Validate against official ICH E2B(R3) schema
   - Reject incomplete messages

2. **Message Generation:**
   - Convert cases to proper HL7 v3 RIM XML
   - Generate messageId (UUID or regulatory-assigned)
   - Implement nullFlavor for missing data
   - Support E2B(R2) and E2B(R3) variants

3. **Gateway Integration:**
   - Implement actual API call (REST or HL7 v3 MLLP)
   - Handle delivery confirmation
   - Implement retry logic
   - Track acknowledgment status

4. **Data Completeness:**
   - Enforce required fields before submission
   - Flag missing data that requires follow-up

### Regulatory Requirement (NAFDAC)

[REG] NAFDAC expects E2B(R3) format for ICSR submissions. Organization must:

- Demonstrate valid E2B schema compliance
- Provide transmission logs
- Maintain submission audit trail
- Handle resubmissions with updated sequencing

---

## SECTION J: AUDIT TRAIL / DATA INTEGRITY AUDIT

### Audit Trail Implementation

[SCHEMA] ✅ case_audit_events table exists (append-only via RLS)  
[CODE] ✅ logAudit() captures: actor, action, timestamp, metadata  
[CODE] ✅ case_audit_events indexed on (org_id, created_at)  
[CODE] ✅ Displayed in case detail UI

### ALCOA+ Assessment

| Principle                     |   Status   | Details                                                            |
| ----------------------------- | :--------: | ------------------------------------------------------------------ |
| **A - Attributable**          |   ✅ YES   | actor_id, actor_name recorded                                      |
| **L - Legible**               |   ✅ YES   | Action text is human-readable                                      |
| **C - Contemporaneous**       |   ✅ YES   | created_at timestamped at event insertion                          |
| **O - Original**              | ⚠️ PARTIAL | Insert-only, but service role can truncate                         |
| **A - Accurate**              | ✅ DEPENDS | Depends on application logging consistency (manual in some places) |
| **+ Access Controlled**       |   ✅ YES   | RLS restricts audit read access per org                            |
| **+ Associated metadata**     |   ✅ YES   | metadata JSON field captures patch details                         |
| **+ Sequentially maintained** |   ❌ NO    | No sequence numbers; relies on created_at                          |

### Critical Gaps

**Gap 1: Incomplete Case Update Logging**
[CODE] Not all case changes are logged. Example:

- Case created: ✅ Logged
- Case status changed: ✅ Logged (via mutate in cases.$caseId.tsx)
- Case coding changed: ✅ Logged
- Case submitted: ✅ Logged
- BUT: `assigned_to` changes not logged (should be), `due_date` manual changes not logged

**Gap 2: No Before/After State Comparison**
[SCHEMA] case_audit_events has before_state, after_state fields, but not consistently populated

**Gap 3: No Immutability Guarantee**
[CODE] INSERT-only RLS on case_audit_events, but:

- service_role can truncate
- No cryptographic chaining
- No write-ahead log to permanent storage
- No export/verification mechanism

**Gap 4: Manual Audit Entries May Not Reflect Reality**
[CODE] logAudit() relies on application code calling it; if developer forgets to call logAudit() for a change, it's not recorded

### Required Improvements

1. **Automatic audit triggers:** Use PostgreSQL triggers (BEFORE/AFTER) to log all table updates
2. **Immutable write-ahead log:** Export audit events to separate ledger (S3, or separate immutable table)
3. **Cryptographic chaining:** Add hash of previous event to each new event
4. **Audit verification:** Implement function to verify audit trail integrity on export
5. **Explicit sequence numbers:** Add sequence column to enforce total ordering

---

## SECTION K: AUTHORIZATION / SECURITY AUDIT

### RLS Policies Assessment

[CODE] ✅ RLS enabled on all tables  
[CODE] ✅ current_org() function enforces org isolation  
[CODE] ✅ can_see_case() function enforces role-based visibility  
[CODE] ✅ Service role key not exposed in .env.example

### Authorization Flow

**Authentication:** Supabase JWT-based  
**Session Loading:** useSession() hook queries profiles + user_roles tables  
**Role Hierarchy:** ADMIN > PV_MANAGER > PV_COORDINATOR > FIELD_ASSOCIATE

### Security Issues Found

**Issue 1: UI-Level Permission Checks Exist**
[CODE] Example from useSession.ts:

```typescript
export function canSubmit(role?: AppRole) {
  return role === "PV_MANAGER" || role === "ADMIN";
}
export function canReview(role?: AppRole) {
  return role === "PV_MANAGER" || role === "ADMIN";
}
```

**Risk:** These checks are in client code. A malicious user could:

1. Open DevTools console
2. Call supabase.from("case_submissions").insert() directly
3. Bypass UI-level permission check

**Mitigation:** RLS policies should enforce these rules, not client code. ✅ **RLS DOES enforce** (via INSERT policy check on case_submissions), but client code shouldn't duplicate this logic as false security.

**Issue 2: Field Associa tes Excluded from WhatsApp**
[CODE] WhatsApp policies use `NOT public.has_role(auth.uid(),'FIELD_ASSOCIATE')` to exclude field associates. This is overly broad. A field associate might legitimately submit a WhatsApp case via another team member's intake.

**Risk:** Minor; field associates can still create cases via direct intake.

**Issue 3: Test Accounts Hardcoded**
[CODE] auth.tsx lines 107-119 display test account credentials:

```
field.rep@fidson.com / password123
pv.coordinator@fidson.com / password123
pv.manager@fidson.com / password123
```

**Risk:** MEDIUM. In production, test accounts must be removed or disabled. Credentials should not be in source code.

**Issue 4: Service Role Key Exposure Possible**
[CODE] .env file contains SUPABASE_SERVICE_ROLE_KEY. This is intentionally excluded from client code (correct), but:

- If .env is ever committed to git, key is exposed
- If server.ts or backend function ever uses service role, it could escalate privileges

**Risk:** LOW if .env is in .gitignore (✅ verified). But dangerous if not managed carefully.

### Segregation of Duties Assessment

[CODE] Roles exist, but segregation is minimal:

- No "medical reviewer" role (PV_COORDINATOR can code AND review)
- No "QC reviewer" role (PV_COORDINATOR or PV_MANAGER can code/review/QC)
- No "QPPV/responsible person" role (treated as PV_MANAGER)
- No explicit "submitter" role (PV_MANAGER can also code and review)

**Regulatory Risk:** Pharma companies typically enforce segregation:

- Coder (cannot review own coding)
- Reviewer (cannot code)
- QC (independent)
- Submitter (independent)

Current system allows one person to code, review, QC, and submit a single case.

---

## SECTION L: ROLE / SEGREGATION OF DUTIES AUDIT

### Current Roles & Permissions

| Role                | Create Cases | Code | Medical Review | QC  | Submit | Manage Signals | Create Reports | View WhatsApp |
| ------------------- | :----------: | :--: | :------------: | :-: | :----: | :------------: | :------------: | :-----------: |
| **Field Associate** |      ✅      |  ❌  |       ❌       | ❌  |   ❌   |       ❌       |       ❌       |      ❌       |
| **PV Coordinator**  |      ✅      |  ✅  |       ✅       | ✅  |   ❌   |       ❌       |       ❌       |      ✅       |
| **PV Manager**      |      ✅      |  ✅  |       ✅       | ✅  |   ✅   |       ✅       |       ✅       |      ✅       |
| **Admin**           |      ✅      |  ✅  |       ✅       | ✅  |   ✅   |       ✅       |       ✅       |      ✅       |

### Segregation of Duties Issues

**Issue 1: No Separation of Coding & Review**

- PV Coordinator can code a case, then immediately "approve" their own coding
- No enforcement that a different person must review

**Risk:** Coding errors go undetected; reduces case quality

**Issue 2: No QC Role**

- PV Coordinator performs all QC; same person who coded can QC
- No independent QC function

**Risk:** Quality gate is ineffective

**Issue 3: No Responsible Reviewer (QPPV) Role**

- No explicit person authorized to approve submissions
- PV_MANAGER is de facto QPPV but no role separation

**Risk:** Cannot demonstrate organizational accountability

**Issue 4: Signal Decisions Not Segregated**

- PV Manager alone can raise, validate, confirm, AND act on signals
- No medical expert review required for "Confirmed" signals

**Risk:** Signal decisions may be unreliable; no multi-factor validation

### Recommended Segregation Model

For an organization to be credible to NAFDAC:

1. **Coder role:** Only coding authority, cannot approve own work
2. **Medical Reviewer role:** Reviews coding, assesses causality, cannot code
3. **QC Reviewer role:** Independent final check, cannot code or medical review
4. **Signal Manager role:** Raises and validates signals
5. **Signal Expert role:** Medical expert confirms signals (separate from manager)
6. **Submitter role:** Only person authorized to send to regulatory gateway
7. **QPPV / Responsible Person role:** Ultimate accountability

Current system collapses these into 4 roles, creating audit and quality risks.

---

## SECTION M: AI READINESS AUDIT

### AI Claims in Current UI

[CODE] Landing page (index.tsx) claims:

- "Narrative writing support" (line 24)
- "Signal detection & validation" (line 25)

[CODE] Reality:

- ❌ No AI implementation found in codebase
- ❌ No LLM calls
- ❌ No ML models deployed
- ✅ Case narrative capture exists (text field)
- ⚠️ Signal detection exists (but not AI-driven; simple clustering)

### Where AI Could Help (ASSISTIVE ONLY)

**Safe AI Applications:**

1. **Narrative Extraction** [LOW RISK]
   - Extract structured data from free-text narratives
   - Confidence scoring on extracted data
   - Human reviewer must confirm before saving
   - Use case: Initial case triage, field data capture

2. **Data Quality Flags** [LOW RISK]
   - Flag inconsistencies (patient age=5 but outcome="resumed work")
   - Highlight missing required fields
   - Suggest corrections based on similar cases
   - Human must approve all changes

3. **Coding Suggestions** [MEDIUM RISK]
   - Suggest MedDRA PT based on narrative
   - Confidence score required
   - Coder must validate before committing
   - Support for term search/discovery

4. **Duplicate Similarity Scoring** [MEDIUM RISK]
   - Calculate similarity score between narrative + patient + product
   - Surface candidate duplicates
   - Human must approve merge/link/dismiss

5. **Case Consistency Checks** [LOW RISK]
   - Check narrative aligns with seriousness criteria
   - Flag discrepancies for human review
   - Example: "Severe rash" but criteria_hospitalization=false

6. **Signal Investigation Support** [MEDIUM RISK]
   - Summarize case clusters
   - Extract common features (patient demographics, concomitant drugs, dosing)
   - Suggest related signals or confounders
   - Human must perform final assessment

### Dangerous AI Applications (DO NOT IMPLEMENT)

❌ **Autonomous signal confirmation**

- AI cannot make final regulatory decisions
- Confidence thresholds insufficient for justified safety action

❌ **Autonomous E2B generation**

- Requires human medical review before submission
- Regulatory liability if auto-generated message is inaccurate

❌ **Autonomous case closure**

- Requires human judgment on safety significance
- Risk of missing genuine safety issues

❌ **Autonomous coding without human review**

- Coding errors propagate to signal detection
- Must have human coder approval

### AI Model Governance Requirements

If AI is implemented:

- [IND] Store model version/date with every use
- [IND] Store model inputs and outputs for every prediction
- [IND] Require human review before action (no autonomous decisions)
- [IND] Track model confidence and accuracy over time
- [IND] Implement model versioning and rollback capability
- [IND] Audit trail must record AI suggestion vs. human decision
- [IND] Ability to reproduce AI prediction given same inputs

---

## SECTION N: AEFI / LINE-LIST AUDIT

### Current AEFI Support

[CODE] ❌ No AEFI-specific functionality found  
[CODE] ❌ No vaccine fields  
[CODE] ❌ No dose number  
[CODE] ❌ No batch/lot traceability (batch_number exists but not linked to vaccine investigation)  
[CODE] ❌ No AEFI category (product-related, anxiety-related, coincidental, immunization error)  
[CODE] ❌ No cluster detection for vaccine lots  
[CODE] ❌ No causality categories specific to AEFI

### What's Missing for Vaccine Pharmacovigilance

**Data Fields:**

- vaccine_name (distinct from product_name)
- vaccine_route (route of administration)
- vaccine_site (injection site for local reactions)
- dose_number (1st, 2nd, booster, etc.)
- days_since_vaccination (calculated from vaccination_date)
- batch_number (with lot-level traceability)
- AEFI_category (product-related, anxiety-related, coincidental, immunization error)
- expected_reaction_flag (common expected AE for this vaccine)

**Workflows:**

- Line-list import (CSV of vaccination records + AE reports)
- Batch cluster analysis (multiple cases from same lot)
- AEFI causality assessment (specific for vaccines, not drugs)
- Expected vs. unexpected reaction analysis

**Regulatory:**

- WHO guidelines for vaccine signal detection (different thresholds than drug PV)
- Background incidence data (for observed vs. expected)
- Cluster investigation workflow

### Why This Matters for Nigeria

[IND] AEFI/vaccine PV is managed by NAFDAC's separate divisions. SafetyCore cannot claim to support vaccine program without:

- Vaccine-specific data model
- AEFI-specific workflows
- Integration with vaccine cold chain / lot tracking
- Support for line-list import (from immunization programs)

**Current Status:** Drug-only system; no vaccine support.

---

## SECTION O: PSUR / PBRER AUDIT

### Current PSUR Implementation

[CODE] ✅ Reports table exists (aggregate_reports)  
[CODE] ✅ UI captures report type (PSUR, PBRER, DSUR)  
[CODE] ✅ Period selection (from/to dates)  
[CODE] ✅ Product selection  
[CODE] ✅ Case filtering by period  
[CODE] ✅ Case count, serious count, SOC distribution calculated  
[CODE] ✅ Draft status management  
[CODE] ❌ No document generation  
[CODE] ❌ No report sections (Summary, Safety Specification, Follow-up, Conclusions)  
[CODE] ❌ No cumulative vs. interval data tracking  
[CODE] ❌ No exposure data  
[CODE] ❌ No benefit-risk summary  
[CODE] ❌ No regulatory history section

### PSUR Sections Required

[REG] ICH E2C(R2) PSUR sections:

1. **Title Page & Cover Letter** ❌ No automation
2. **Quality Overall Summary** ❌ Not supported
3. **Nonclinical Overview & Summary** ❌ Not supported
4. **Clinical Overview & Summary** ❌ Not supported
5. **Clinical Summary Safety Specification** ❌ Not supported
6. **Pharmacovigilance Plan & Assessment** ✅ PARTIAL (case summary exists, not assessment)
7. **Literature Search & Assessment** ❌ Not supported
8. **Post-Marketing Experience** ✅ PARTIAL (cases exist, not formatted)
9. **Safety Summary by System Organ Class** ✅ PARTIAL (bySoc calculation in reports.tsx)
10. **Conclusions** ❌ Not supported
11. **Recommendations** ❌ Not supported
12. **Case Narratives (Line-List)** ✅ PARTIAL (cases table exists)

### Data Loss in Current PSUR Generation

[CODE] reports.tsx lines 58-72:

```typescript
const inScope = (cases ?? []).filter(
  (c) =>
    (!product || c.product_name === product) && c.received_date >= from && c.received_date <= to,
);
```

**Issue:** Uses received_date to filter, NOT report_date or submission_date. This means:

- A case received 2 years ago but coded/submitted this reporting period is excluded
- Aggregate data becomes inaccurate
- Cannot support "periodic" vs. "cumulative" PSUR requirements

### What's Required for Production PSUR

1. **Data Snapshot:** Freeze case data at reporting period end (data lock point)
2. **Exposure Data:** Calculate/import exposure (defined daily doses, patient-months, etc.)
3. **Benefit-Risk:** Assessment template and evidence tracking
4. **Regulatory History:** Track prior PSUR findings, recommendations, actions
5. **Report Generation:** Word/PDF export with proper formatting
6. **Review Workflow:** Draft → Medical review → QA → Submission
7. **Versioning:** Track report versions and submission history

---

## SECTION P: QMS GAPS AUDIT

### Current QMS Implementation

[CODE] ✅ qms_entries table exists (simple logging)  
[CODE] ✅ Manual entry UI (entry type, event, reference)  
[CODE] ✅ Events logged for: Signal decisions, submissions, report generation  
[CODE] ❌ No SOP documents stored  
[CODE] ❌ No SOP versioning or effective dates  
[CODE] ❌ No training records or certificates  
[CODE] ❌ No deviation workflow  
[CODE] ❌ No CAPA workflow (links to corrective action)  
[CODE] ❌ No change control process  
[CODE] ❌ No audit findings tracking  
[CODE] ❌ No closure or evidence records

### QMS Components Missing for Production

| Component                    |         Current         |                           Required                            |
| ---------------------------- | :---------------------: | :-----------------------------------------------------------: |
| **SOP Library**              | ❌ Reference field only |         Document storage, versioning, effective dates         |
| **Training Tracking**        |    ❌ Not supported     |      Course records, certificates, competency assessment      |
| **Deviations**               |   ⚠️ Entry type only    |       Structured deviation form, investigation, impact        |
| **CAPA (Corrective Action)** |   ⚠️ Entry type only    | Root cause analysis, corrective actions, effectiveness review |
| **Change Control**           |    ❌ Not supported     |  Change request, impact assessment, approval, implementation  |
| **Internal Audits**          |    ❌ Not supported     |         Audit findings, evidence, corrective actions          |
| **Management Review**        |    ❌ Not supported     |            Periodic review of system effectiveness            |
| **Complaints & Feedback**    |    ❌ Not supported     |               User feedback, complaint handling               |
| **Non-Conformances**         |    ❌ Not supported     |         Quality issues, root cause, corrective action         |

### Regulatory QMS Expectations

[REG] Organizations seeking NAFDAC approval must demonstrate:

- Documented SOPs for all critical processes
- Evidence that SOPs are followed
- Documented training for all personnel
- Deviation handling (when SOP not followed)
- Corrective action process
- Management oversight

**Current State:** SafetyCore QMS is an event log, not a process management system.

---

## SECTION Q: NAFDAC / ORGANIZATIONAL READINESS ASSESSMENT

### What Makes SafetyCore More Credible to NAFDAC

1. ✅ **Append-only audit trail**
   - Every action recorded with timestamp, actor, details
   - Demonstrates traceability expected in 21 CFR Part 11

2. ✅ **Role-based access control**
   - Different users see different data
   - Supports segregation of duties
   - Shows organizational control

3. ✅ **Case status workflow**
   - Enforces workflow progression (Triage → Coding → Review → QC → Submission)
   - Reduces ad-hoc processing
   - Demonstrates systematic approach

4. ✅ **Regulatory clock tracking**
   - 15-day serious / 90-day non-serious deadlines enforced
   - Overdue tracking prevents missed submissions
   - Demonstrates compliance focus

5. ✅ **Immediate E2B attestation**
   - Person submitting attests to accuracy
   - Attestation recorded in audit trail
   - Supports regulatory accountability

6. ✅ **Multi-organization support**
   - RLS enforces data isolation
   - Different orgs cannot see each other's data
   - Ready for managed service or multi-tenant deployment

### What Would Make Auditor Uncomfortable

1. ❌ **Signal detection not statistically validated**
   - "Confirmed" signals based only on case count n≥2
   - Auditor would ask: "What statistical methodology justifies this threshold?"
   - Answer: "None." → Audit finding.

2. ❌ **E2B marked "Transmitted" without proof**
   - case_submissions.state = "Transmitted" but no gateway integration
   - Auditor would ask: "Show me the transmission log from the gateway."
   - Answer: "The log is only on our system." → Audit finding (no independent verification).

3. ❌ **MedDRA is hardcoded placeholder**
   - Auditor would ask: "What MedDRA version is this based on?"
   - Answer: "We use 15 internal terms." → Audit finding (invalid coding).

4. ❌ **No duplicate detection**
   - Auditor would ask: "How do you identify duplicate cases?"
   - Answer: "We don't." → Audit finding (case counts unreliable).

5. ❌ **Audit trail can be truncated**
   - Auditor would ask: "Can anyone delete audit records?"
   - Answer: "Admin/service role can drop tables." → Audit finding (no immutability).

6. ❌ **Minimal segregation of duties**
   - Auditor would ask: "Who can code AND submit their own case?"
   - Answer: "PV_MANAGER." → Audit finding (no segregation).

7. ❌ **Case versioning incomplete**
   - Auditor would ask: "Show me which follow-up version was submitted."
   - Answer: "We don't track versions." → Audit finding (version control missing).

8. ❌ **QMS is logging only**
   - Auditor would ask: "Show me evidence that SOPs are followed."
   - Answer: "We have a log." → Insufficient (no process control).

9. ❌ **No data validation**
   - Auditor would ask: "What validation ensures data quality?"
   - Answer: "Users must enter correctly." → Audit finding (no controls).

10. ❌ **Test accounts in production code**
    - Auditor would ask: "Why are hardcoded credentials in source?"
    - Answer: "For demo." → Audit finding (security risk).

---

## SECTION R: VALIDATION / CSV (COMPUTERIZED SYSTEM VALIDATION) READINESS

### What Would Be Required for Regulated Deployment

[IND] Organizations deploying computerized systems in regulated environments typically follow:

- **IQ/OQ/PQ** (GAMP 5 approach for software)
- **V&V** (Validation & Verification)
- **Configuration management** (change control)
- **Requirements traceability**
- **Risk assessment**

### Architecture Requirements for Future CSV

**Requirement 1: Functional Requirements Document (FRD)**

- What does SafetyCore do?
- What are acceptance criteria?
- Which features are validated vs. support-only?

**Requirement 2: Risk Assessment**

- What could go wrong?
- What are consequences?
- What controls mitigate risk?

**Requirement 3: Data-Flow Documentation**

- How does data flow from intake → storage → output?
- Where are validation checks?
- Where is data locked/immutable?

**Requirement 4: Test Protocols**

- URS (User Requirement Spec): What users need
- FRS (Functional Requirement Spec): What software must do
- TRS (Test Requirement Spec): What tests must pass
- IQ/OQ/PQ protocols (Infrastructure, Operational, Performance)

**Requirement 5: Traceability Matrix**

- Requirements → Design → Code → Tests → Evidence

**Requirement 6: Configuration Management**

- How are code changes controlled?
- How are database changes tracked?
- How are deployments verified?

**Requirement 7: Back-Up & Disaster Recovery**

- How is data backed up?
- How is recovery tested?
- What is RTO/RPO (Recovery Time/Point Objective)?

### Software Architecture Must Support

✅ **Existing:**

- Audit trail (append-only)
- Data isolation (multi-org)
- Role-based access (RLS)

❌ **Missing:**

- Data validation rules (must be enforceable at database level)
- Immutable case snapshots (for versioning)
- Calculated fields with provenance (signal run parameters)
- Data integrity checks (checksums, audit verification)

### What to Document NOW for Future CSV

1. Create **Architecture Decision Records (ADRs)** for key design choices
2. Document **database schema rationale**
3. Create **API specification** for case submission/retrieval
4. Define **data validation rules** (at field level)
5. Document **role/permission model**
6. Create **audit trail specifications** (what events must be logged)
7. Define **performance baselines** (acceptable query response times)

---

## SECTION S: PERFORMANCE / RELIABILITY AUDIT

### Current Performance Characteristics

[CODE] ✅ Cases table indexed on: org_id, assigned_to, status, due_date  
[CODE] ✅ Cases has text search index (tsvector on case_number || product_name || meddra_term || narrative)  
[CODE] ⚠️ Client-side pagination (all cases fetched, filtered in React)  
[CODE] ✅ React Query caching (staleTime=0, so always fresh)

### Performance Risks

**Risk 1: Client-Side Fetching at Scale**
[CODE] cases.index.tsx line 37:

```typescript
const { data: cases, isLoading } = useQuery({
  queryKey: ["cases", "all"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("cases")
      .select("*")  // ← Fetches ALL cases, no limit
      .order("received_date", { ascending: false });
```

**Risk at Scale:**

- 100 cases: ~50KB data, negligible
- 10,000 cases: ~5MB data, 2-3 second load time
- 100,000 cases: ~50MB data, unusable
- No pagination = linear scaling of load time with case volume

**Fix Required:** Implement server-side pagination (limit 50, offset)

**Risk 2: N+1 Queries**
[CODE] No obvious N+1 issues in current code (Supabase avoids this with PostgREST), but:

- Dashboard fetches: cases, profiles, signals, waThreads separately
- Could be combined into single query with proper schema design

**Risk 3: Signal Calculation on Every Load**
[CODE] signals.tsx line 61-70: clusters recalculated every render (O(n) operation)

- At n=10,000 cases, this is fast on modern browsers
- But inefficient if recalculated frequently

**Fix Required:** Memoization or server-side pre-calculation

### Reliability Issues

**Issue 1: No Retry Logic**
[CODE] Case mutations use single request; if network fails, user must retry manually

**Fix Required:** Implement exponential backoff retry (standard React Query pattern)

**Issue 2: No Concurrent Update Handling**
[CODE] If two managers edit same case simultaneously, last write wins (no conflict detection)

**Fix Required:** Implement optimistic locking or version numbers

**Issue 3: No Background Job Processing**
[CODE] All operations are synchronous (audit log, notification, signals)

- At scale, this causes latency spikes
- No queue/job processing

**Fix Required:** Implement task queue (Bull, Inngest, or similar)

---

## SECTION T: QUICK WINS (Low-Effort, High-Impact Improvements)

### Quick Win 1: Add Country Field to Cases

**Effort:** 30 minutes  
**Impact:** MEDIUM - Required for NAFDAC reporting  
**Steps:**

1. Add country field to cases table (migration)
2. Add country selector to intake UI
3. Include country in E2B preview

### Quick Win 2: Remove Hardcoded Test Credentials from UI

**Effort:** 15 minutes  
**Impact:** MEDIUM - Security improvement  
**Steps:**

1. Remove test account buttons from auth.tsx
2. Move test credentials to separate .env.test file or documentation
3. Implement environment-based conditional rendering

### Quick Win 3: Implement Case Pagination

**Effort:** 1 hour  
**Impact:** MEDIUM - Performance and scalability  
**Steps:**

1. Modify cases query to include limit/offset parameters
2. Add pagination controls to cases.index.tsx
3. Implement "Load More" button or page selector

### Quick Win 4: Add Concomitant Medications Field

**Effort:** 1.5 hours  
**Impact:** LOW - Improves data completeness  
**Steps:**

1. Add concomitant_medications text field to cases table
2. Add textarea to case detail UI
3. Include in E2B preview

### Quick Win 5: Add Dechallenge/Rechallenge Fields

**Effort:** 1 hour  
**Impact:** LOW-MEDIUM - Supports causality assessment  
**Steps:**

1. Add dechallenge_outcome, rechallenge_outcome to cases
2. Add selectors to case detail UI
3. Include in audit trail

### Quick Win 6: Implement Basic Data Validation

**Effort:** 2 hours  
**Impact:** MEDIUM - Improves data quality  
**Steps:**

1. Add validation on intake form (patient age range, required fields)
2. Add database check constraints (age > 0, seriousness non-null)
3. Add error messages to intake UI

### Quick Win 7: Add Email Notifications for Overdue Cases

**Effort:** 2 hours  
**Impact:** MEDIUM - Improves operational compliance  
**Steps:**

1. Create background job to find overdue cases
2. Send email to assigned user with case list
3. Add email template with links to case detail

### Quick Win 8: Track Case Assignment Changes

**Effort:** 1 hour  
**Impact:** LOW - Improves audit completeness  
**Steps:**

1. Log assignment changes in audit trail
2. Add assigned_to change to logAudit() call
3. Display assignment history in case detail

### Quick Win 9: Add Signal Review Comments

**Effort:** 1 hour  
**Impact:** LOW-MEDIUM - Improves signal decision documentation  
**Steps:**

1. Add comments field to signal_reviews table
2. Add textarea to signal review UI
3. Display review comments in signal detail

### Quick Win 10: Export Cases to CSV

**Effort:** 1 hour  
**Impact:** MEDIUM - Useful for analysis and reporting  
**Steps:**

1. Implement toCsv() helper (already exists in pv.ts)
2. Add "Export CSV" button to cases.index.tsx (already exists!)
3. Verify it includes all relevant fields

---

## SECTION U: RECOMMENDED IMPLEMENTATION ROADMAP

### Phase 1: Foundation (Weeks 1-4) — Stabilize Core PV Functions

**P1-1: Add Missing Case Data Fields** [1 week]

- Country, indication, dose/route, therapy dates
- Concomitant medications (basic)
- Dechallenge/rechallenge
- Database migration + UI updates

**P1-2: Implement Real MedDRA Integration** [3 weeks]

- Procure MedDRA license
- Ingest MedDRA hierarchy (LLT/PT/HLT/SOC)
- Build MedDRA browser UI
- Support version tracking and upgrades

**Impact:** Cases now capture realistic data; E2B can include valid coding.

### Phase 2: Signal Detection (Weeks 5-8) — Add Statistical Rigor

**P2-1: Implement PRR/ROR Calculations** [1.5 weeks]

- Add signal_calculations table (stores results)
- Implement PRR and ROR statistics
- Support configurable thresholds
- Store calculation parameters with results

**P2-2: Separate "Detected" vs. "Confirmed"** [1 week]

- Modify signal workflow (New → Under Validation → Confirmed → Closed)
- Require evidence checklist before confirmation
- Implement medical review step
- Add signal review comments/justification

**P2-3: Implement Duplicate Detection** [1.5 weeks]

- Add duplicate_of_case_id and master_case_id to cases table
- Implement deterministic matching algorithm
- Build duplicate candidate UI
- Implement merge/link/dismiss workflow

**Impact:** Signals now have statistical basis; duplicates are managed.

### Phase 3: E2B / Submissions (Weeks 9-12) — Enable Actual Regulatory Submissions

**P3-1: Implement Real E2B(R3) Generation** [2 weeks]

- XML schema library + validation
- Proper HL7 v3 RIM message generation
- Message ID generation
- nullFlavor handling for missing data

**P3-2: Implement Gateway Integration** [1.5 weeks]

- Actual API call to E2B gateway (or SFTP for demo)
- Message delivery tracking
- Acknowledgment handling
- Retry logic for failed transmissions

**P3-3: Fix Case Versioning** [1 week]

- Implement follow-up case linking
- Version snapshot mechanism
- Track which version was submitted
- Follow-up workflow UI

**Impact:** Cases can be actually submitted with confidence; versions are traceable.

### Phase 4: Reporting (Weeks 13-15) — Enable Regulatory Reporting

**P4-1: Implement PSUR Generation** [2 weeks]

- Data lock point mechanism
- PSUR section templates
- Document generation (Word/PDF export)
- Review/approval workflow

**P4-2: Implement QMS Process Controls** [1 week]

- SOP document storage
- Training record linking
- Deviation/CAPA workflow
- Audit finding tracking

**Impact:** Organizations can generate regulatory reports and demonstrate QMS.

### Phase 5: Enterprise Readiness (Weeks 16-18) — Polish for Production

**P5-1: Implement Immutable Audit Trail** [1 week]

- Cryptographic chaining
- Export/verification mechanism
- Separate write-ahead log
- Access control hardening

**P5-2: Implement Proper Segregation of Duties** [1 week]

- Add role definitions (Coder, Reviewer, QC, Submitter, QPPV)
- Enforce role separation at database level
- Update audit trail to track who did what role

**P5-3: Performance & Scaling** [1 week]

- Server-side pagination
- Caching optimization
- Background job processing for signals
- Load testing and optimization

**Impact:** System is production-ready for regulated deployment.

### Phase 6: NAFDAC-Specific Features (Weeks 19-22)

**P6-1: AEFI/Vaccine Support (Optional)** [2 weeks]

- Vaccine-specific data model
- AEFI category classification
- Batch cluster analysis
- Line-list import UI

**P6-2: Advanced Features (Optional)** [2 weeks]

- AI-assisted coding suggestions
- Narrative extraction
- Duplicate similarity scoring
- Signal investigation dashboard

---

## SECTION V: TOP 10 CRITICAL FIXES

### **1. Fix E2B "Transmitted" False Status (P0)**

- **Problem:** Cases marked transmitted without actual transmission
- **Why it matters:** Regulatory risk; data integrity
- **Fix:** Implement actual E2B gateway API or change status label
- **Effort:** 2-4 weeks
- **Prerequisite:** Gateway API documentation

### **2. Implement Real MedDRA (P0)**

- **Problem:** Hardcoded 15-term placeholder cannot support real PV
- **Why it matters:** Cannot generate valid E2B or PSUR
- **Fix:** Procure MedDRA license and integrate hierarchy
- **Effort:** 3-6 weeks
- **Prerequisite:** MedDRA licensing agreement

### **3. Add Duplicate Detection (P0)**

- **Problem:** Same case counted multiple times in signals
- **Why it matters:** Signal counts become unreliable
- **Fix:** Implement deterministic + probabilistic matching
- **Effort:** 2-3 weeks
- **Prerequisite:** None

### **4. Implement Statistical Signal Detection (P0)**

- **Problem:** Case clustering (n≥2) is not validated statistics
- **Why it matters:** "Confirmed" signals will be rejected by regulators
- **Fix:** Implement PRR/ROR + validation workflow
- **Effort:** 2-3 weeks
- **Prerequisite:** PRR/ROR algorithm documentation

### **5. Fix Case Versioning (P0)**

- **Problem:** Follow-up cases not linked to originals
- **Why it matters:** Cannot reproduce case evolution or submission version
- **Fix:** Implement version chain with snapshot mechanism
- **Effort:** 1-2 weeks
- **Prerequisite:** None

### **6. Make Audit Trail Immutable (P1)**

- **Problem:** Admin can truncate audit events
- **Why it matters:** Cannot guarantee audit trail integrity
- **Fix:** Implement cryptographic chaining + separate ledger
- **Effort:** 1-2 weeks
- **Prerequisite:** None

### **7. Enforce Segregation of Duties (P1)**

- **Problem:** One person can code, review, QC, and submit
- **Why it matters:** Quality gates are ineffective
- **Fix:** Add role definitions; enforce at DB level
- **Effort:** 1-2 weeks
- **Prerequisite:** Role model design

### **8. Add Country Field (P1)**

- **Problem:** NAFDAC requires country of adverse event
- **Why it matters:** Cannot report to NAFDAC without country
- **Fix:** Add country selector to intake UI and cases table
- **Effort:** 30 minutes
- **Prerequisite:** None

### **9. Implement Server-Side Pagination (P1)**

- **Problem:** Fetches all cases into memory; doesn't scale
- **Why it matters:** Performance degradation at >10K cases
- **Fix:** Implement offset/limit pagination
- **Effort:** 1 hour
- **Prerequisite:** None

### **10. Add Data Validation Rules (P1)**

- **Problem:** No validation; users can enter invalid data
- **Why it matters:** Garbage data → unreliable signals
- **Fix:** Add form validation + database constraints
- **Effort:** 2 hours
- **Prerequisite:** Validation rule specification

---

## SECTION W: TOP 10 IMPROVEMENTS FOR NAFDAC CREDIBILITY

### **1. Proper Signal Detection Statistics**

- Implement PRR or ROR with documented methodology
- Show confidence intervals, not just point estimates
- Support signal reproducibility (frozen inputs)
- **Credibility gain:** MEDIUM-HIGH

### **2. Real E2B(R3) Transmission**

- Implement actual gateway API integration
- Show delivery confirmation from regulator
- Maintain transmission audit log
- **Credibility gain:** HIGH (shows serious intent)

### **3. Valid MedDRA Coding**

- Licensed, versioned MedDRA dictionary
- Support MedDRA hierarchy queries
- Track coding history and changes
- **Credibility gain:** HIGH (necessary for any submission)

### **4. Duplicate Management Workflow**

- Identify and link duplicate cases
- Track duplicate decisions
- Update signals to exclude linked duplicates
- **Credibility gain:** MEDIUM (shows data quality discipline)

### **5. Segregation of Duties**

- Enforce role separation (Coder ≠ Reviewer ≠ QC ≠ Submitter)
- Audit trail shows who did what role
- Cannot bypass segregation via UI
- **Credibility gain:** MEDIUM (shows QA discipline)

### **6. Immutable Audit Trail**

- Cryptographic protection against deletion
- Export/verification capability
- Timestamps and sequence numbers
- **Credibility gain:** MEDIUM-HIGH (required for GxP)

### **7. PSUR / PBRER Generation**

- Document generation (Word/PDF)
- Proper section structure
- Exposure data support
- Benefit-risk assessment
- **Credibility gain:** HIGH (enables regulatory reporting)

### **8. QMS Process Controls**

- SOP document management
- Training records
- Deviation/CAPA workflow
- Audit findings tracking
- **Credibility gain:** MEDIUM (shows organizational maturity)

### **9. Case Versioning & Follow-up Management**

- Track follow-up cases
- Version snapshots at submission
- Follow-up data integrated into case review
- **Credibility gain:** MEDIUM (shows data management rigor)

### **10. AEFI/Vaccine Support (If Applicable)**

- Vaccine-specific data model
- AEFI category classification
- Batch cluster analysis
- **Credibility gain:** HIGH (if vaccine program is target)

---

## SECTION X: THINGS WE SHOULD NOT BUILD YET

### ❌ **AI-Autonomous Signal Confirmation**

Why not: Signals require human judgment; AI cannot make final regulatory decisions.

### ❌ **AEFI Support (Unless NFR)**

Why not: Different regulatory pathway; duplicates effort if not needed for MVP.

### ❌ **Multi-Product Cases Junction Table**

Why not: Current model (single product_id) works for majority of cases; add if needed.

### ❌ **Complex Benefit-Risk Framework**

Why not: Regulatory-specific; start with simple PSUR template.

### ❌ **Advanced ML-Based Duplicate Detection**

Why not: Start with deterministic matching; add ML if dataset is large.

### ❌ **Vaccine Cold Chain Integration**

Why not: Separate system; can be added later if vaccine program is launched.

### ❌ **Real WhatsApp API Integration (Phase 1)**

Why not: Demo UI works; real integration requires WhatsApp Business API setup and telecom partner.

### ❌ **Multi-Language UI**

Why not: Start with English; add localization if international rollout planned.

### ❌ **Custom Workflow Engine**

Why not: Current statuses (Triage → Coding → Review → QC → Submitted) work; extend if needed.

### ❌ **Graph Database or Complex Analytics**

Why not: PostgreSQL sufficient for current data volume; add if >100K cases.

---

## SECTION Y: DECISIONS REQUIRED FROM PV SME / BOSS BEFORE ENGINEERING

### **Decision 1: Signal Detection Methodology**

- Which statistical method(s) should be supported? (PRR, ROR, IC, EBGM?)
- What thresholds justify "Confirmed" signal?
- How many supporting cases required for confidence?
- **Recommendation:** Start with PRR for small datasets; document methodology.

### **Decision 2: MedDRA Version**

- Which MedDRA version to purchase? (Current = 27.0)
- How often to upgrade versions?
- Re-coding policy for old cases when version upgrades?
- **Recommendation:** Purchase current version; annual upgrades.

### **Decision 3: Segregation of Duties Model**

- How many roles? (Current = 4; should be 7-8 for true segregation)
- Who can submit to NAFDAC? (QPPV only, or PV_MANAGER?)
- Can one person hold multiple roles?
- **Recommendation:** Define formal role model; enforce at DB level.

### **Decision 4: Case Versioning Strategy**

- Should follow-up cases be new cases or revisions to existing?
- Which version is submitted to regulator?
- Can submitted case be re-edited in follow-up?
- **Recommendation:** Follow-up as new case version; freeze submitted version.

### **Decision 5: PSUR vs. Draft Reporting**

- Should SafetyCore generate final PSUR documents, or just draft data?
- What document format? (Word, PDF, structured data?)
- Who is responsible for final medical review?
- **Recommendation:** Generate structured draft + automated section templates; require manual medical review for final.

### **Decision 6: AEFI/Vaccine Support**

- Is vaccine PV a target use case? (Phase 1 or Phase 2?)
- Should it be separate app or integrated?
- What's the priority relative to drug PV?
- **Recommendation:** Defer unless client specifically requests; focus on drug PV MVP.

### **Decision 7: E2B Gateway Integration**

- Will NAFDAC accept SFTP file uploads, or require real HL7 MLLP?
- Has gateway been tested?
- Who maintains gateway credentials?
- **Recommendation:** Confirm with NAFDAC; start with file export, add API integration later.

### **Decision 8: Audit Trail Retention**

- How long should audit events be kept? (Forever, or 7 years?)
- Can users export their own audit data?
- Are audit events considered regulated records?
- **Recommendation:** Indefinite retention; export capability required for investigations.

### **Decision 9: Testing/Demo Data Policy**

- Should demo accounts be in production?
- Should test cases be in production database?
- How to validate system without real cases?
- **Recommendation:** Separate test environment; no demo accounts in production.

### **Decision 10: Regulatory Submission Strategy**

- Will SafetyCore itself be "validated" per 21 CFR Part 11?
- Or is it a "support tool" requiring manual validation elsewhere?
- Who is responsible for validation evidence?
- **Recommendation:** Position as "qualified tool"; prepare validation documentation for future regulatory inspections.

---

---

# FINAL SUMMARY

## What SafetyCore IS

✅ A **functional prototype** for case management and basic PV workflows  
✅ A **solid foundation** for audit trails, authorization, and multi-tenancy  
✅ A **demonstration** of pharmacovigilance concepts

## What SafetyCore IS NOT (Yet)

❌ A **statistically valid** signal detection system  
❌ A **real regulatory submission** system (marked "transmitted" falsely)  
❌ A **complete data model** for real-world PV  
❌ A **production-ready** system without substantial remediation

## Blocking Issues That MUST Be Fixed Before NAFDAC Deployment

1. **E2B is not actually transmitted** (data integrity violation)
2. **MedDRA is a placeholder** (cannot generate valid E2B)
3. **Signal detection has no statistics** (will be rejected as unvalidated)
4. **Duplicates are not detected** (case counts unreliable)
5. **Case versioning incomplete** (cannot trace evolution)
6. **Audit trail can be deleted** (not immutable)

## Recommended Timeline

- **4-6 weeks to "production alpha"** (with quick wins + Phase 1 fixes)
- **3-4 months to "NAFDAC-ready"** (all critical fixes + Phase 2-3)
- **6-9 months to "validated"** (full CSV documentation)

## Next Immediate Steps (Priority Order)

1. **Add country field** (30 min, unblocks NAFDAC reporting)
2. **Procure MedDRA** (1-2 weeks lead time)
3. **Fix E2B transmission false status** (clarify: "Exported" vs "Transmitted")
4. **Design signal statistics approach** (PRR? ROR?)
5. **Implement duplicate detection** (2-3 weeks)
6. **Implement proper signal validation workflow** (separate pattern detection from confirmation)

---

**END OF AUDIT REPORT**

_This report reflects the codebase as of 2026-08-12. Findings are based on code inspection (marked [CODE]), database schema inspection (marked [SCHEMA]), regulatory guidance (marked [REG]), industry best practices (marked [IND]), and engineering inference (marked [INFERENCE])._
