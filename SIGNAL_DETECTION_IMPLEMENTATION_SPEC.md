# SafetyCore Signal Detection Implementation Specification

**Version:** 1.0  
**Date:** 2026-08-13  
**Scope:** Production-grade signal detection subsystem design (architecture & data model only)  
**Status:** Design specification — PRE-IMPLEMENTATION  
**Note:** No code or migrations provided; design for review and approval before engineering starts

---

## 1. CURRENT DATA FOUNDATION

### 1.1 Existing Database Tables Relevant to Signal Detection

#### **cases table**

```sql
Columns:
  - id (uuid, PK)
  - org_id (uuid, FK → organizations)
  - case_number (text, UNIQUE)
  - product_id (uuid, FK → products)
  - product_name (text) — duplicates product.name
  - meddra_term (text, can be NULL)
  - meddra_soc (text)
  - batch_number (text)
  - reporter_type (text)
  - patient_initials (text)
  - patient_age (int)
  - patient_sex (text)
  - seriousness (enum: Serious | Non-serious)
  - criteria_death, criteria_hospitalization, criteria_life_threatening,
    criteria_disability, criteria_other (boolean)
  - severity (text)
  - outcome (text)
  - received_date (date)
  - created_at, updated_at (timestamptz)
  - assigned_to, created_by, submitted_by (uuid)
  - status (enum: Triage | Coding | Medical Review | QC | Submitted | Closed)
  - submitted_at (timestamptz)
  - follow_up_count (int)

Indexes: org_id, assigned_to, status, due_date, full-text search on case_number+product_name+meddra_term+narrative
RLS: Row-level security enforced via can_see_case() function per org_id and role
Audit: All changes logged in case_audit_events table
```

**Assessment:** Foundation adequate for basic signal detection. Single `meddra_term` and `product_id` per case limits scope to simple drug-reaction pairs.

---

#### **case_codings table**

```sql
Columns:
  - id (uuid, PK)
  - case_id (uuid, FK → cases, ON DELETE CASCADE)
  - org_id (uuid, FK → organizations)
  - meddra_term (text) — current coding
  - meddra_soc (text)
  - dictionary_version (text, DEFAULT 'INTERNAL-DEMO')
  - coded_by (uuid, NOT NULL)
  - created_at (timestamptz, NOT NULL)

Constraints: PK on id only; no UNIQUE constraint on (case_id, created_at)
RLS: INSERT-only via authenticated users; SELECT based on case access
Audit: No separate audit; immutable history via append-only inserts
```

**Assessment:** Structure supports coding history but `dictionary_version='INTERNAL-DEMO'` means versions are not real MedDRA. No PT/HLT/SOC hierarchy tracking. Reproducibility limited if MedDRA version changes.

---

#### **signals table (Current)**

```sql
Columns:
  - id (uuid, PK)
  - org_id (uuid, FK → organizations)
  - signal_ref (text) — human-friendly identifier
  - product_name (text)
  - meddra_term (text)
  - case_count (int) — STATIC field set at signal creation
  - period_start, period_end (date, nullable)
  - status (enum: New | Under Validation | Confirmed | Refuted)
  - reviewed_by (uuid, nullable)
  - reviewed_at (timestamptz, nullable)
  - review_decision (text, nullable)
  - notes (text, nullable)
  - created_at, updated_at (timestamptz)

Constraints: UNIQUE (org_id, product_name, meddra_term)
RLS: SELECT/INSERT restricted to non-FIELD_ASSOCIATE users; UPDATE restricted to managers
Audit: Logged as QMS entry; no signal-specific audit trail
```

**Critical limitation:** `case_count` is static at creation time. If a user re-runs signal detection later, they cannot see which cases were included in the original detection. Signal methodology, thresholds, and calculation parameters are NOT recorded.

---

#### **signal_reviews table (Current)**

```sql
Columns:
  - id (uuid, PK)
  - signal_id (uuid, FK → signals)
  - org_id (uuid, FK → organizations)
  - decision (text) — reviewer's decision
  - notes (text) — rationale
  - reviewer_id (uuid, NOT NULL)
  - created_at (timestamptz)

Constraints: No enforcement that reviewer ≠ signal creator
```

**Assessment:** Minimal; only stores one decision per review. Does not capture medical review evidence, causality assessment, or validation criteria.

---

### 1.2 Existing Tables Supporting Signal Detection

#### **case_audit_events**

```sql
Columns:
  - id (uuid, PK)
  - org_id, case_id (uuid)
  - action (text)
  - actor_id, actor_name (uuid, text)
  - before_state, after_state (jsonb)
  - metadata (jsonb)
  - created_at (timestamptz)
```

**Usage for signals:** Can trace when meddra_term or seriousness was changed. Useful for reproducibility but not directly used in signal detection yet.

---

#### **case_follow_ups**

```sql
Columns:
  - case_id (uuid, FK → cases)
  - org_id (uuid)
  - request, response (text)
  - owner_id (uuid)
  - due_date (date)
  - status (text)
  - created_by, created_at, updated_at (timestamptz)
```

**Current limitation:** Represents follow-up requests (questions to reporters), NOT follow-up cases (revised ICSR submissions). No link from follow-up case to original case (`follow_up_of_case_id` missing).

---

### 1.3 Data Classification: What's Missing & What Type of Work Required

| Data Element                         | Current Status            | Classification                  | Complexity | PV SME Input                           |
| ------------------------------------ | ------------------------- | ------------------------------- | ---------- | -------------------------------------- |
| **Duplicate detection**              | Not implemented           | Required database change        | MEDIUM     | Define matching criteria               |
| **Master case tracking**             | Not implemented           | Required database change        | MEDIUM     | Define version model                   |
| **Country of occurrence**            | Not in schema             | Required database change        | LOW        | Required field spec                    |
| **Indication for use**               | Not in schema             | Required database change        | LOW        | Required field spec                    |
| **Dose/route/frequency**             | Not in schema             | Required database change        | MEDIUM     | Data model design                      |
| **Therapy dates (start/end)**        | Not in schema             | Required database change        | LOW        | Required field spec                    |
| **Concomitant medications**          | Not in schema             | Required database change        | MEDIUM     | Structured vs. text?                   |
| **Dechallenge/rechallenge outcome**  | Not in schema             | Required database change        | LOW        | Enum or text?                          |
| **Multiple reactions per case**      | Single meddra_term only   | Required database change        | HIGH       | Requires case_reactions junction table |
| **Multiple products per case**       | Single product_id only    | Required database change        | HIGH       | Requires case_products junction table  |
| **Exposure denominator**             | Not available             | External data                   | HIGH       | Source? How to import?                 |
| **Temporal data**                    | Partial (onset_date only) | Derived field + database change | MEDIUM     | Calendar-based calculations?           |
| **Real MedDRA hierarchy**            | Hardcoded 15-term list    | Licensed dictionary             | HIGH       | Procurement + integration              |
| **MedDRA coding version history**    | Hardcoded 'INTERNAL-DEMO' | Database field + RLS            | MEDIUM     | Track with every coding decision       |
| **Signal calculation parameters**    | Not stored                | Required database change        | MEDIUM     | What to store?                         |
| **Signal run snapshots**             | Not implemented           | Required database change        | HIGH       | Full reproducibility architecture      |
| **Calculation methodology metadata** | Not stored                | Required database change        | MEDIUM     | Algorithm version, thresholds, etc.    |

---

### 1.4 Data Completeness for Current Basic Cases

**Based on existing cases table structure:**

- ✅ **Product:** Available (product_name, product_id)
- ✅ **Reaction term:** Available (meddra_term, meddra_soc)
- ✅ **Seriousness:** Available (seriousness enum, criteria flags)
- ✅ **Outcome:** Available (outcome text field)
- ✅ **Reporter type:** Available (reporter_type text)
- ✅ **Patient demographics:** Partial (initials, age, sex only; no date of birth, weight, etc.)
- ⚠️ **Batch/lot:** Available but not linked to product or vaccine traceability
- ❌ **Indication:** Missing
- ❌ **Dose/route:** Missing
- ❌ **Therapy dates:** Missing (only onset_date available)
- ❌ **Concomitant drugs:** Missing
- ❌ **Medical history:** Missing
- ❌ **Dechallenge/rechallenge:** Missing
- ❌ **Country of occurrence:** Missing
- ❌ **Duplicate relationships:** Missing

**Implication:** Signal detection can work on current data (product + term + case count), but lacks depth for robust causality assessment, stratification, or exposure-based analysis.

---

## 2. DUPLICATE HANDLING

### 2.1 Duplicate Detection Problem Statement

**Current state:** Every case is treated as independent. A reporter can submit the same adverse event 3 times; each is counted separately in signal calculations. Duplicates inflate case counts and make thresholds unreliable.

**Regulatory requirement:** [IND] Pharmacovigilance organizations must identify and manage duplicate cases to ensure reliable signal detection.

### 2.2 Duplicate Classification

#### **Duplicate Candidate**

A case pair (Case A, Case B) that meets probabilistic criteria suggesting they may be the same event:

- Reporter name match or very similar
- Patient initials + age match or within 1 year
- Product name exact match
- Adverse reaction term match (or very similar MedDRA PT)
- Event onset date within 7 days
- Narrative text similarity score > threshold (Levenshtein/Jaccard)

**Action:** Automatic UI flag suggesting "Possible duplicate"

**Database requirement:** No change; score calculated at query time or cached

---

#### **Confirmed Duplicate**

A case pair (Case A, Case B) linked via `duplicate_of_case_id` after human review and decision to treat as duplicate.

**Characteristics:**

- One case is marked as master (original report)
- Other case is marked as duplicate
- Relationship is immutable (never deleted)
- Both cases retain their data (not merged)
- Audit trail records who confirmed the duplicate and when

**Action:** Manual review required; PV_COORDINATOR or PV_MANAGER confirms via UI

**Database requirement:**

```sql
ALTER TABLE cases ADD COLUMN duplicate_of_case_id uuid REFERENCES cases(id);
ALTER TABLE cases ADD COLUMN duplicate_decision_by uuid REFERENCES profiles(id);
ALTER TABLE cases ADD COLUMN duplicate_decision_at timestamptz;
ALTER TABLE cases ADD COLUMN duplicate_decision_notes text;
```

---

#### **Master Case**

The authoritative version of an event when duplicates are linked.

**Characteristics:**

- `duplicate_of_case_id` is NULL (not a duplicate of anything)
- May have other cases linked to it via their `duplicate_of_case_id`
- Coding, submissions, follow-ups refer to master case
- Signal calculations include only master cases

**Query pattern:**

```sql
-- Include only master cases in signal detection
WHERE duplicate_of_case_id IS NULL
```

---

#### **Linked Case**

A case that duplicates another case; marked via `duplicate_of_case_id = <master_case_id>`.

**Characteristics:**

- Retained in database for audit trail
- Not included in signal calculations
- Still queryable for compliance verification

**UI treatment:** Shown as "Duplicate of Case #ABC" with link to master

---

#### **Excluded Case**

A case manually marked for exclusion from signal detection (not a duplicate; other reasons):

- Quality issues (corrupt data, incomplete, obviously false)
- Out-of-scope (safety case not reportable, AEFI vs. drug AE confusion)
- Retraction by reporter

**Marker:** `is_excluded` boolean or `exclusion_reason` text field

**Database requirement:**

```sql
ALTER TABLE cases ADD COLUMN is_excluded boolean DEFAULT false;
ALTER TABLE cases ADD COLUMN exclusion_reason text;
ALTER TABLE cases ADD COLUMN excluded_by uuid REFERENCES profiles(id);
ALTER TABLE cases ADD COLUMN excluded_at timestamptz;
```

---

#### **Versioned Follow-up**

A case that is a structured follow-up to a previous case (not a duplicate; data evolution):

- Original report: 100-year-old patient, mild rash
- Follow-up report: Same reporter confirms patient is 60 years old, rash evolved to anaphylaxis
- Both cases are valid; follow-up adds new information
- Linked via `follow_up_of_case_id` relationship

**Characteristics:**

- Both cases included in signal detection (not excluded)
- Stored as separate cases in database (not merged)
- Linked for traceability and case review workflow

**Database requirement:**

```sql
ALTER TABLE cases ADD COLUMN follow_up_of_case_id uuid REFERENCES cases(id);
-- Opposite direction: a case may have multiple follow-ups (child cases)
```

---

### 2.3 Impact on Signal Calculations

#### **Signal Count Calculation (Revised)**

```
signal_case_count = COUNT(cases)
  WHERE org_id = current_org
  AND product_name = signal_product
  AND meddra_term = signal_term (or PT in hierarchy when MedDRA is real)
  AND duplicate_of_case_id IS NULL        -- EXCLUDE duplicates
  AND is_excluded = false                  -- EXCLUDE manually excluded
  AND status != 'Closed'                   -- EXCLUDE closed cases (if applicable)
```

**Implication:** A signal that reached threshold at n=5 (2 originals + 3 duplicates) is actually n=2, possibly below threshold.

---

#### **Duplicate Decision Audit Trail**

```sql
-- Every duplicate link must be audited
INSERT INTO case_audit_events (
  org_id, case_id, action, actor_id, actor_name, after_state, metadata, created_at
) VALUES (
  $org_id,
  $case_id_of_duplicate,
  'Marked duplicate of case ' || $master_case_id,
  auth.uid(),
  $actor_name,
  jsonb_build_object('duplicate_of_case_id', $master_case_id, 'notes', $notes),
  jsonb_build_object('master_case_id', $master_case_id, 'decision_notes', $notes),
  now()
);
```

---

### 2.4 Duplicate Detection Workflow

**Phase 1: Candidate Identification (Automatic)**

1. Every time a case is submitted (status = "Submitted"), run deterministic matching:
   - Query: Cases with (reporter_name similar AND product_name exact AND meddra_term exact AND onset_date within 7d)
   - Return top 5 candidates ranked by match score
2. UI shows: "Possible duplicates found. Review and confirm."

**Phase 2: Manual Review**

1. PV_COORDINATOR or PV_MANAGER reviews candidate pairs
2. Decides: (a) "Confirm duplicate", (b) "Not a duplicate", (c) "Defer"
3. If confirmed, marks Case B as `duplicate_of_case_id = Case A`
4. Audit logged

**Phase 3: Signal Recalculation**

1. When a duplicate is confirmed, re-run signal detection for affected signals
2. If signal case_count drops below threshold, status changes to "Needs Review"
3. Signal reviewer notified: "Signal flagged 5 cases; 2 were duplicates. Actual count: 3."

---

## 3. CODING

### 3.1 Current Coding Structure

**Problem:** Coding is flattened into a single `meddra_term` field per case. Real MedDRA has hierarchy:

```
LLT (Lowest Level Term)
  → PT (Preferred Term)
    → HLT (High Level Term)
      → SOC (System Organ Class)
```

**Current state:**

- `cases.meddra_term` = text string (e.g., "Rash")
- `cases.meddra_soc` = manually mapped text (e.g., "Skin and subcutaneous tissue disorders")
- `case_codings.dictionary_version` = hardcoded "INTERNAL-DEMO"

**SME DECISION REQUIRED:** Confirm MedDRA version and hierarchy support requirements.

---

### 3.2 Product Coding Architecture

#### **Current state:**

- `cases.product_id` → `products.id`
- `products.name` (text, e.g., "Amoxicilav 500mg")
- No WHO-Drug coding, strength, form, route

#### **For signal detection, we need:**

1. **Active ingredient identification:**
   - Same drug, different strengths/formulations should cluster together
   - Example: "Amoxicilav 250mg" + "Amoxicilav 500mg" = same signal
2. **Batch/lot linkage:**
   - Track whether multiple cases involve same batch (cluster investigation)
   - Flag: "5 cases from same lot → potential manufacturing defect"

#### **Proposed structure:**

```sql
-- New table: product_drug_associations
CREATE TABLE product_drug_associations (
  id uuid PRIMARY KEY,
  org_id uuid,
  product_id uuid REFERENCES products(id),
  drug_name text,              -- Active ingredient
  strength text,               -- "500mg"
  form text,                   -- "Tablet", "Capsule", etc.
  route text,                  -- "Oral", "IV", etc.
  indication text,             -- Clinical use
  whodrug_code text,          -- WHO-Drug code (when implemented)
  whodrug_version text,
  created_at timestamptz
);
```

**Why this matters:** Signal detection can group by:

- Product ID (current: includes all formulations separately)
- Drug + strength (new: groups same drug, different strengths)
- Drug only (new: groups same drug across all formulations)

---

### 3.3 Reaction Coding: MedDRA Hierarchy

#### **Real MedDRA Structure** (NOT implemented yet):

```sql
CREATE TABLE meddra_llt (
  llt_id int PRIMARY KEY,
  llt_name text NOT NULL,
  pt_id int NOT NULL,
  meddra_version text NOT NULL,
  created_at timestamptz
);

CREATE TABLE meddra_pt (
  pt_id int PRIMARY KEY,
  pt_name text NOT NULL,
  hlt_id int NOT NULL,
  meddra_version text,
  created_at timestamptz
);

CREATE TABLE meddra_hlt (
  hlt_id int PRIMARY KEY,
  hlt_name text NOT NULL,
  soc_id int NOT NULL,
  meddra_version text,
  created_at timestamptz
);

CREATE TABLE meddra_soc (
  soc_id int PRIMARY KEY,
  soc_name text NOT NULL,
  meddra_version text,
  created_at timestamptz
);
```

**Signal detection queries:**

```sql
-- Exact term match (PT level)
SELECT COUNT(*) FROM cases c
JOIN meddra_llt l ON c.meddra_llt_id = l.llt_id
JOIN meddra_pt p ON l.pt_id = p.pt_id
WHERE p.pt_name = 'Rash' AND c.meddra_version = '27.0';

-- Broad match (SOC level)
SELECT COUNT(*) FROM cases c
JOIN meddra_llt l ON c.meddra_llt_id = l.llt_id
JOIN meddra_pt p ON l.pt_id = p.pt_id
JOIN meddra_hlt h ON p.hlt_id = h.hlt_id
JOIN meddra_soc s ON h.soc_id = s.soc_id
WHERE s.soc_name = 'Skin and subcutaneous tissue disorders';
```

---

### 3.4 Coding Version Tracking

**Problem:** If MedDRA version changes from 27.0 → 28.0, old cases cannot be re-analyzed without knowing which version they were coded to.

**Solution:**

1. Store MedDRA version with EVERY coding decision:

   ```sql
   INSERT INTO case_codings (case_id, meddra_term, meddra_version, coded_by, created_at)
   VALUES ($case_id, 'Rash', '27.0', auth.uid(), now());
   ```

2. Store version in cases table snapshot at submission:

   ```sql
   ALTER TABLE case_submissions ADD COLUMN meddra_version_at_submission text;
   ```

3. Store version in signal run (see Section 5: Detection Runs)

**Query for reproducibility:**

```sql
-- Reproduce signal from 3 months ago
SELECT COUNT(*) FROM signals s
JOIN signal_cases sc ON s.id = sc.signal_id
JOIN cases c ON sc.case_id = c.id
WHERE s.id = $signal_id
AND c.meddra_version = s.meddra_version_at_run
AND s.created_at BETWEEN '2026-05-13' AND '2026-05-14';
```

---

### 3.5 Coding Reconciliation

**Current workflow:** One coder per case; coding_complete boolean in cases table.

**Missing piece:** If MedDRA version upgrades, which cases need re-coding?

**Proposed:**

```sql
-- Cases coded in old MedDRA version
SELECT COUNT(*) FROM cases
WHERE meddra_version != current_meddra_version()
  AND status IN ('Submitted', 'Closed');

-- Automated workflow: flag for "Re-coding Required"
ALTER TABLE cases ADD COLUMN requires_recoding boolean DEFAULT false;
```

---

## 4. SIGNAL CALCULATION ENGINE

### 4.1 Statistical Methods: Architecture & Decisions

Signal detection must support multiple statistical approaches. For each method, document:

- **Input requirements**
- **Numerator & denominator definitions**
- **Minimum case count** (when to suppress calculation)
- **Confidence interval** methodology
- **Statistical threshold** (p-value, IC, etc.)
- **Limitations** (when NOT to use)
- **Regulatory interpretation** (what does "Confirmed" mean?)

---

### 4.2 Method 1: PRR (Proportional Reporting Ratio)

#### **Definition**

Ratio of two proportions:

- Proportion of reports for drug D that mention reaction R
- Proportion of reports for OTHER drugs that mention reaction R

#### **Formula**

```
PRR = (A / (A + B)) / (C / (C + D))

Where:
A = Cases: Product X, Reaction R (numerator events)
B = Cases: Product X, Other reactions (numerator non-events)
C = Cases: Other products, Reaction R (control events)
D = Cases: Other products, Other reactions (control non-events)
```

#### **Input Requirements**

- Product subset (must be explicitly defined; signal usually for single product)
- Reaction term (PT or SOC level; depends on specificity)
- Case set definition (all submitted? only serious? only certain date range?)
- Minimum cell counts (to avoid unstable ratios)

#### **Minimum Case Count**

- PRR requires: A + C ≥ 3 (at least 3 cases with reaction across all products)
- Standard practice: A ≥ 3 AND (A + B) ≥ 30 (at least 3 exposed, 30 total exposed)
- **SME DECISION REQUIRED:** What are acceptable minimums for SafetyCore context?

#### **Confidence Interval**

- Use **95% CI on log(PRR)** via Poisson method
- Lower bound (LL) and upper bound (UL)
- If LL > 1.0 → PRR is "statistically elevated at p<0.05"

#### **Statistical Thresholds**

- ⚠️ **WEAK** signal: PRR ≥ 1.0 AND LL > 1.0 (95% CI excludes 1.0)
- ⚠️ **POTENTIAL** signal: PRR ≥ 2.0 AND LL > 1.0
- 🟡 **NOTABLE** signal: PRR ≥ 3.0 AND LL > 1.0 AND A ≥ 5
- **SME DECISION REQUIRED:** Which threshold triggers "Confirmed"?

#### **Limitations**

- Assumes proportionality (ignores absolute risk)
- Sensitive to reporting trends (common reactions stay common)
- Does NOT account for exposure (denominator is "reports", not "patients exposed")
- Biased by under-reporting (varies by product, indication, population)

#### **Interpretation**

- PRR > 1.0: Reaction more common for this product vs. other products
- PRR > 2.0: Reaction ~twice as common (but may be natural frequency variation)
- PRR > 3.0 with ≥5 cases: Potentially disproportionate reporting

#### **When NOT to Calculate**

- Product has <3 total cases
- Reaction has <3 total cases across all products
- Reaction is known common adverse event for drug class (false positive risk)
- Data contamination (e.g., mass recall event flooding database)

---

### 4.3 Method 2: ROR (Reporting Odds Ratio)

#### **Definition**

Odds ratio of reporting reaction R with drug D vs. without drug D (in other drugs).

#### **Formula**

```
ROR = (A / B) / (C / D)

Same A, B, C, D as PRR (see above)

Alternative calculation:
ROR = (A × D) / (B × C)
```

#### **Advantages over PRR**

- ROR ≈ PRR when background reaction rate is low (<10%)
- More intuitive odds ratio interpretation
- Comparable to case-control study design

#### **Minimum Case Count**

- Similar to PRR: A ≥ 3, total ≥ 30
- More sensitive at lower counts (smaller minimum often acceptable)
- **SME DECISION REQUIRED:** Acceptable minimum for SafetyCore?

#### **Confidence Interval**

- Use **95% CI on log(ROR)**
- Calculation similar to PRR

#### **Statistical Thresholds**

- ⚠️ **WEAK** signal: ROR ≥ 1.0 AND LL > 1.0
- ⚠️ **POTENTIAL** signal: ROR ≥ 2.0 AND LL > 1.0
- 🟡 **NOTABLE** signal: ROR ≥ 3.0 AND LL > 1.0 AND A ≥ 5

#### **Limitations**

- Still proportionality-based (ignores absolute risk)
- High ROR with low case counts can be statistical noise
- Similar reporting bias issues as PRR

#### **When to Use**

- Small pharmacovigilance programs (typical for SafetyCore MVP)
- Early signal detection (can flag potential signal even with few cases)
- Comparative analysis across products

---

### 4.4 Method 3: IC / BCPNN (Bayesian Confidence Propagation Neural Network)

#### **Definition**

Information Component (IC) = log₂(observed / expected), where expected is calculated from Bayesian priors.

#### **Formula**

```
IC = log₂ (observed / expected)

Where:
  observed = A (cases with product D and reaction R)
  expected = E[observed] = (A+B) × (A+C) / (total cases)
           with Bayesian correction for uncertainty

BCPNN is the Bayesian variant with credibility intervals.
```

#### **Minimum Case Count**

- IC requires larger dataset to be reliable
- Minimum typically: A ≥ 5 AND total ≥ 100 (small dataset limitation)
- **NOT recommended for SafetyCore MVP** (insufficient case volume)

#### **Confidence Interval**

- Credibility interval (not traditional CI) around IC
- Incorporates prior probability of disproportionality

#### **Statistical Thresholds**

- IC ≥ 0 (observed > expected)
- IC ≥ 0.5 (potential signal)
- IC ≥ 1.0 (notable signal, with credibility interval > 0)
- **Drawback:** Thresholds are more complex, less intuitive than PRR/ROR

#### **When NOT to Use**

- SafetyCore MVP with <500 cases total (IC lacks power)
- Early detection phase (requires many cases for credibility)
- Small pharmacovigilance programs

#### **Recommendation**

- Start with PRR/ROR for SafetyCore
- IC as advanced feature for Phase 2+ (after case volume >500)

---

### 4.5 Bayesian Ranking Algorithm (BCPNN / ROR-Temporal)

Not recommended for MVP. Defer to Phase 2 if case volume grows.

---

### 4.6 Minimum Case Count Policy

**Current:** Hardcoded `SIGNAL_THRESHOLD = 2` (any product-reaction pair with ≥2 cases)

**Proposed:**

| Statistic           | Method      | Minimum A | Minimum Total | Minimum B+C+D | Recommendation             |
| ------------------- | ----------- | --------- | ------------- | ------------- | -------------------------- |
| **Case clustering** | Descriptive | 2         | —             | —             | Current (exploratory only) |
| **PRR**             | Frequentist | 3         | 30            | 10            | **MVP: Use this**          |
| **ROR**             | Frequentist | 3         | 30            | 10            | **MVP: Alternative**       |
| **IC/BCPNN**        | Bayesian    | 5         | 100           | 50            | Phase 2+ only              |

**SME DECISION REQUIRED:**

1. Which statistical method(s) to implement?
2. For PRR/ROR: What minimum case counts are acceptable for Nigerian NAFDAC context?
3. Should different drugs/products have different minimums?

---

### 4.7 Confidence Interval Calculation

#### **PRR/ROR Confidence Interval (95%)**

```
CI on log(PRR) = log(PRR) ± 1.96 × SE(log(PRR))

Where:
SE(log(PRR)) = sqrt(1/A + 1/B + 1/C + 1/D)
              (exact Poisson formula or approximation)

95% CI on PRR: [exp(lower), exp(upper)]
```

#### **Interpretation for Reviewers**

- **95% CI does NOT contain 1.0** → PRR is statistically elevated (p < 0.05)
- Example: PRR = 2.5, 95% CI [1.2, 4.8] → Elevated
- Example: PRR = 2.5, 95% CI [0.8, 5.2] → NOT elevated (CI contains 1.0)

#### **Display to PV Professional:**

```
Signal: Amoxicilav + Rash

PRR = 2.8 (95% CI: 1.4 - 5.6)
Cases: 8 / Product reports: 45
Background reaction rate: 2.1%

Interpretation: 2.8× more common than expected
Status: POTENTIAL SIGNAL (meets PRR ≥ 2.0, CI > 1.0, n=8)
```

---

### 4.8 Temporal Analysis (Optional for MVP)

**NOT recommended for Phase 1**, but important for Phase 2 signal assessment:

- Cumulative case count over time (trend)
- Onset date trend (accelerating? plateauing?)
- Reporting lag (time from onset → report submission)
- Seasonal variation

**Deferred to signal validation workflow (manual review)**, not automated detection.

---

### 4.9 Exposure-Based Analysis (Future, Requires External Data)

**NOT available for SafetyCore MVP** (no exposure denominator data).

For Phase 2+:

- Need: Number of exposed patients (Defined Daily Doses, prescriptions, etc.)
- Then calculate: Risk ratio, absolute risk difference
- Problem: Exposure data rarely available for drug safety (only for vaccines from immunization programs)

---

## 5. DETECTION RUNS

### 5.1 Problem: Current Approach

Today: A signal is raised when cases cluster to n≥2. The signal stores `case_count=N` but:

- No record of WHICH cases contributed
- No record of WHAT methodology was used
- No record of WHEN the calculation was run or by WHOM
- Recalculating today gives different result if new cases were submitted

**This violates reproducibility requirements.**

---

### 5.2 Signal Detection Run Concept

A **SignalDetectionRun** is a complete "snapshot" of a signal detection analysis at a point in time. It records:

```sql
CREATE TABLE signal_detection_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id),
  run_id text NOT NULL UNIQUE,                 -- e.g., SDR-2026-08-13-001

  -- Execution context
  initiated_by uuid NOT NULL REFERENCES profiles(id),
  initiated_at timestamptz NOT NULL DEFAULT now(),
  run_date date NOT NULL DEFAULT CURRENT_DATE,

  -- Analysis configuration
  methodology text NOT NULL,                   -- 'PRR', 'ROR', 'CLUSTERING'
  methodology_version text NOT NULL,           -- '1.0' for future algorithm changes
  meddra_version text NOT NULL,                -- 'INTERNAL-DEMO', '27.0', etc.

  -- Threshold configuration (frozen at run time)
  minimum_case_count int NOT NULL,
  minimum_cell_count int,                      -- For PRR/ROR
  statistical_threshold text,                  -- 'PRR >= 2.0 && LL > 1.0'

  -- Data scope
  analysis_period_start date,
  analysis_period_end date,
  case_status_filter text,                     -- 'Submitted,Closed' or NULL (all)
  included_case_count int NOT NULL,
  excluded_case_count int NOT NULL,            -- Duplicates, excluded cases
  excluded_duplicate_count int,
  excluded_manual_count int,

  -- Dataset versioning
  dataset_snapshot_id text,                    -- Link to case/coding snapshot

  -- Results summary
  signals_detected int NOT NULL,               -- Total signals found
  new_signals int NOT NULL,                    -- Not previously raised
  recurrent_signals int,                       -- Already in database

  -- Status & quality
  status text NOT NULL DEFAULT 'Complete',     -- 'In Progress', 'Complete', 'Failed'
  error_message text,
  calculation_time_ms int,                     -- Performance tracking

  -- Audit
  reviewed_by uuid,                            -- PV_MANAGER reviews run results
  reviewed_at timestamptz,
  review_notes text,

  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX signal_runs_org_idx ON signal_detection_runs(org_id, created_at DESC);
```

---

### 5.3 Required Fields Explained

| Field                       | Purpose                                      | Example                               |
| --------------------------- | -------------------------------------------- | ------------------------------------- |
| `run_id`                    | Human-readable identifier for audit trail    | "SDR-2026-08-13-001"                  |
| `initiated_by`              | Who triggered the analysis                   | User UUID                             |
| `methodology`               | Algorithm used                               | "PRR" or "ROR" or "CLUSTERING"        |
| `methodology_version`       | Algorithm version (for future compatibility) | "1.0"                                 |
| `meddra_version`            | Which MedDRA version was used                | "27.0" or "INTERNAL-DEMO"             |
| `minimum_case_count`        | Threshold for minimum cases                  | 3                                     |
| `statistical_threshold`     | Decision rule                                | "PRR >= 2.0 && CI_LL > 1.0 && n >= 5" |
| `analysis_period_start/end` | Time range analyzed                          | 2026-01-01 to 2026-08-13              |
| `included_case_count`       | Cases actually used                          | 150                                   |
| `excluded_case_count`       | Cases NOT used                               | 25 (duplicates + excluded)            |
| `signals_detected`          | How many signals flagged                     | 8                                     |
| `dataset_snapshot_id`       | Link to immutable case snapshot              | "SNAP-2026-08-13-150cases"            |

---

### 5.4 Example: Reproducing a Signal 6 Months Later

**Scenario:** A signal from August 2026 is being investigated in February 2027. Need to verify original calculation.

**Process:**

1. Query: `SELECT * FROM signal_detection_runs WHERE run_id = 'SDR-2026-08-13-001'`
2. Retrieve run config: PRR method, MedDRA 27.0, minimum n=3, threshold PRR≥2.0, period Aug 1 - Aug 13
3. Query historical case data: Cases from Aug 1-13 coded with MedDRA 27.0
4. Re-run calculation with same parameters
5. Compare results: If identical → run reproducible ✅

---

### 5.5 Signal-Run Association

Signals must be linked to the run that detected them:

```sql
ALTER TABLE signals ADD COLUMN detected_by_run_id uuid REFERENCES signal_detection_runs(id);
ALTER TABLE signals ADD COLUMN methodology text;          -- Denormalized for quick access
ALTER TABLE signals ADD COLUMN methodology_version text;
```

When a signal status changes (e.g., "New" → "Under Validation"), the run that detected it is IMMUTABLE. A subsequent run may re-detect the signal, but is recorded separately.

---

## 6. SIGNAL RESULT STRUCTURE

### 6.1 Signal Candidate Definition

A **SignalCandidate** is the output of one signal detection run for one product-reaction pair.

```sql
CREATE TABLE signal_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES signal_detection_runs(id),
  org_id uuid NOT NULL REFERENCES organizations(id),

  -- Identification
  product_id uuid REFERENCES products(id),
  product_name text NOT NULL,
  meddra_llt_id int,                          -- When MedDRA is real
  meddra_pt_id int,
  meddra_term text NOT NULL,                  -- Current: text; Future: PT name from hierarchy
  meddra_soc text,

  -- Detection result
  observed_count int NOT NULL,                -- Cases found
  expected_count float,                       -- For statistical methods
  calculation_method text NOT NULL,           -- 'PRR', 'ROR', etc.

  -- Statistical output (varies by method)
  prr_value float,                            -- If PRR method
  prr_ci_lower float,
  prr_ci_upper float,
  ror_value float,                            -- If ROR method
  ror_ci_lower float,
  ror_ci_upper float,
  ic_value float,                             -- If BCPNN method

  -- Threshold decision
  meets_threshold boolean NOT NULL,           -- TRUE if exceeds configured threshold
  threshold_metric text,                      -- 'PRR >= 2.0 && LL > 1.0'

  -- Case details
  supporting_case_ids text,                   -- JSON array: [case-id-1, case-id-2, ...]
  case_count_in_period int,                   -- Cases in analysis period
  case_count_all_time int,                    -- Cases since product registered

  -- Characteristics
  serious_case_count int,                     -- How many were serious?
  serious_percentage float,
  outcome_distribution jsonb,                 -- {"Recovered": 5, "Fatal": 1}

  -- Signal tracking
  previous_signal_id uuid,                    -- If this product-term was detected before
  last_detection_date date,                   -- Most recent detection before this
  is_recurrent boolean,                       -- Detected in multiple runs

  -- Context
  analysis_period_start date,
  analysis_period_end date,

  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX sig_cand_run_idx ON signal_candidates(run_id);
CREATE INDEX sig_cand_product_term_idx ON signal_candidates(org_id, product_name, meddra_term);
```

---

### 6.2 Answering "What Caused This Signal?"

**Question:** Why did SafetyCore flag "Amoxicilav + Rash" as a signal?

**Answer (from signal_candidates):**

1. **Observed:** 8 cases of rash with Amoxicilav in period Aug 1-13
2. **Expected:** 2.1 cases (based on background rate)
3. **Methodology:** PRR
4. **Result:** PRR = 3.8 (95% CI: 1.5 - 8.2)
5. **Threshold:** "PRR ≥ 2.0 AND LL > 1.0 AND n ≥ 5" → ✅ MEETS THRESHOLD
6. **Supporting cases:** [case-001, case-045, case-123, ...] (8 cases listed)

**UI Display Example:**

```
DETECTED SIGNAL
Product: Amoxicilav 500mg
Reaction: Rash (PT) / Skin disorders (SOC)
Detection Date: 2026-08-13
Method: PRR

Statistics:
  Observed: 8 cases
  Background rate: 2.1% (estimated)
  PRR: 3.8 (95% CI: 1.5 - 8.2)

Interpretation: 3.8× higher reporting than expected

Cases Included: [Link to case list]
Analysis Period: Aug 1 - Aug 13, 2026
MedDRA Version: 27.0

Review Status: NEW (awaiting validation)
```

---

## 7. SIGNAL LIFECYCLE

### 7.1 Proposed Signal States

```
[NEW]
  ↓ (Automatic) — Signal detected by detection run
  ↓
[DETECTED PATTERN]
  ↓ (Triggered by detection run meeting threshold)
  ↓ (Awaiting human review)
  ↓
[UNDER REVIEW]
  ├─→ [VALIDATED] (PV_COORDINATOR confirms meets threshold)
  ├─→ [REJECTED] (PV_COORDINATOR finds methodological flaw)
  └─→ [NEEDS DATA] (Further investigation required)

[VALIDATED]
  ↓ (Confirmed by medical review)
  ↓
[PRIORITIZED]
  ├─→ [HIGH] (Serious outcomes, large case count)
  ├─→ [MEDIUM]
  └─→ [LOW]

[PRIORITIZED]
  ↓ (Risk assessment required)
  ↓
[UNDER ASSESSMENT]
  ├─→ [ACTION REQUIRED] (Benefit-risk unfavorable)
  ├─→ [MONITOR] (Watch for more cases)
  └─→ [CLOSED - NO ACTION] (Risk acceptable)

[ACTION REQUIRED]
  ├─→ [SUBMITTED TO AUTHORITY] (Escalated to NAFDAC, etc.)
  ├─→ [RISK MITIGATION] (Label update, Dear HCP, etc.)
  └─→ [PRODUCT WITHDRAWAL / RECALL]

[MONITOR]
  └─→ [CLOSED - INACTIVE] (No new cases, threshold dropped)

[CLOSED - *]
  ← (Terminal state) No further action
```

---

### 7.2 Transitions & Authorization

| From State       | To State         | Required Role  | Evidence Required                         | Requires 2nd Reviewer?            |
| ---------------- | ---------------- | -------------- | ----------------------------------------- | --------------------------------- |
| DETECTED         | UNDER REVIEW     | PV_COORDINATOR | Signal meets threshold                    | NO                                |
| UNDER REVIEW     | VALIDATED        | PV_COORDINATOR | Manual review confirms statistical result | **YES** (PV_MANAGER)              |
| UNDER REVIEW     | REJECTED         | PV_COORDINATOR | Document flaw (e.g., data quality issue)  | **YES**                           |
| VALIDATED        | PRIORITIZED      | PV_MANAGER     | Risk ranking (high/med/low)               | NO                                |
| PRIORITIZED      | UNDER ASSESSMENT | PV_MANAGER     | Schedule medical review                   | NO                                |
| UNDER ASSESSMENT | ACTION REQUIRED  | PV_MANAGER     | Benefit-risk assessment complete          | **YES** (QPPV/Responsible Person) |
| UNDER ASSESSMENT | MONITOR          | PV_MANAGER     | Risk acceptable; continue tracking        | **YES**                           |
| ACTION REQUIRED  | SUBMITTED        | PV_MANAGER     | Submit to authority                       | **YES** (QPPV)                    |
| SUBMITTED        | CLOSED           | PV_MANAGER     | Authority response received               | **YES**                           |
| MONITOR          | CLOSED           | PV_MANAGER     | Threshold no longer met                   | NO                                |
| MONITOR          | UNDER ASSESSMENT | PV_MANAGER     | New data warrants reassessment            | NO                                |

---

### 7.3 Audit Trail for Lifecycle

Every state transition must be logged:

```sql
INSERT INTO case_audit_events (
  org_id, case_id, entity, entity_id, action, actor_id, actor_name,
  before_state, after_state, metadata, created_at
) VALUES (
  $org_id,
  NULL,  -- Signal, not case-specific
  'signal',
  $signal_id,
  'Status changed: DETECTED_PATTERN -> UNDER_REVIEW',
  auth.uid(),
  $actor_name,
  jsonb_build_object('status', 'DETECTED_PATTERN'),
  jsonb_build_object('status', 'UNDER_REVIEW'),
  jsonb_build_object('notes', 'Coordinator review initiated'),
  now()
);
```

---

## 8. HUMAN REVIEW

### 8.1 Critical Distinction: Statistical Flag vs. Confirmed Signal

**The system must NOT conflate these:**

#### **Statistical Flag (Automatic)**

- Algorithm says: "This exceeds a threshold"
- Example: "PRR = 3.2, meets PRR ≥ 2.0 threshold"
- No human judgment yet
- Could be false positive (reporting trend, data quality issue, etc.)

#### **Validated Signal (Human Judgment)**

- PV professional says: "The statistical result is credible"
- Requires review of:
  - Case quality (are cases properly coded? complete?)
  - Reporting trend (is this an artifact of increased reporting?)
  - Temporal pattern (cases clustered or spread over time?)
  - Case characteristics (are these typical patients for this drug?)

#### **Confirmed Safety Signal (Medical Review)**

- Medical professional says: "This represents a real adverse effect"
- Requires:
  - Causality assessment (temporal relationship? dechallenge/rechallenge?)
  - Mechanism evaluation (biologically plausible?)
  - Literature review (is this reported elsewhere?)
  - Benefit-risk analysis (do benefits outweigh risks?)

**Regulatory Requirement:** A signal labeled "Confirmed" MUST have human medical review documentation.

---

### 8.2 Review Workflow - Explicit Checkboxes

#### **Signal Detected → Coordinator Review**

```
□ Case coding is complete and consistent
□ Reporter information is credible
□ No data quality flags (e.g., obviously false age 200 years old)
□ Cases appear to be truly independent (not duplicates)
□ Reporting rate is consistent (not sudden spike from one reporter)
□ Statistical methodology is appropriate for case volume
  ✓ PRR: ✓ YES / ⚠️ BORDERLINE / ❌ NO
□ Threshold is exceeded: ✓ YES / ❌ NO
□ Previous signals for this product (check database)
□ Comments/Notes:
   [text box]

DECISION:
  ○ VALIDATE (proceed to medical review)
  ○ REJECT (document reason)
  ○ REQUEST DATA (list specific follow-up required)
```

#### **Validated Signal → Medical Review**

```
□ Temporal relationship: □ Clear □ Unclear □ Unknown
□ Dechallenge outcome: □ Positive □ Negative □ Not done
□ Rechallenge outcome: □ Positive □ Negative □ Not done
□ Concomitant medications reviewed: □ YES □ NO
□ Medical history considered: □ YES □ NO
□ Alternative explanations ruled out: □ YES □ NO
□ Causality assessment: □ PROBABLE □ POSSIBLE □ UNLIKELY

Benefit-Risk Assessment:
  □ Serious adverse outcome? □ YES □ NO
  □ Permanent disability? □ YES □ NO
  □ Case fatality? □ YES □ NO
  □ Known therapeutic benefit? □ HIGH □ MODERATE □ LOW

Literature search: [date, sources checked]

DECISION:
  ○ CONFIRMED SIGNAL (recommend action)
  ○ PROBABLE SIGNAL (continue monitoring)
  ○ POSSIBLE SIGNAL (insufficient evidence)
  ○ NOT A SIGNAL (probable reporting artifact or alternative cause)

Recommended Action:
  ○ Monitoring only
  ○ Label revision
  ○ Dear HCP letter
  ○ Restricted distribution
  ○ Market withdrawal
```

---

## 9. UI REQUIREMENTS

### 9.1 Current Signal Page Inspection

[Current SafetyCore signals.tsx shows]:

- List of detected signals (product, term, case count, status)
- Buttons: "Raise Signal", "Validate", "Confirm", "Refute"
- Simple UI; minimal context

### 9.2 Proposed UI Enhancements (WITHOUT Redesign)

The current signal page must be extended to display:

#### **Signal Detail Card (Expanded View)**

```
┌─ SIGNAL ──────────────────────────────────────────────┐
│                                                       │
│ Product: Amoxicilav 500mg                            │
│ Reaction: Rash                                        │
│ Status: DETECTED_PATTERN                              │
│                                                       │
│ ──────────────────────────────────────────────────    │
│ DETECTION STATISTICS                                  │
│ ──────────────────────────────────────────────────    │
│ Detected: Aug 13, 2026                                │
│ Detection Run: SDR-2026-08-13-001                     │
│                                                       │
│ Observed Cases: 8                                     │
│ Background Expected: 2.1                              │
│ Calculation Method: PRR                               │
│ Result: PRR = 3.8 (95% CI: 1.5 - 8.2)                │
│ Threshold: PRR ≥ 2.0, LL > 1.0, n ≥ 5 ✓ MEETS       │
│                                                       │
│ Case Characteristics:                                 │
│   • Serious: 6/8 (75%)                               │
│   • Outcome: Recovered (5), Fatal (1), Unknown (2)   │
│   • Age range: 18-65 years                           │
│                                                       │
│ Analysis Period: Aug 1 - Aug 13, 2026                │
│ MedDRA Version: 27.0                                  │
│ Data Version: SNAP-2026-08-13-150cases               │
│                                                       │
│ ──────────────────────────────────────────────────    │
│ REVIEW HISTORY                                        │
│ ──────────────────────────────────────────────────    │
│ Aug 13 10:30 — Detected (automated)                  │
│ Aug 13 14:15 — Under Review (J.Smith, PV_COORD)      │
│ [awaiting validation]                                │
│                                                       │
│ ──────────────────────────────────────────────────    │
│ ACTIONS                                               │
│ ──────────────────────────────────────────────────    │
│ [View Supporting Cases]  [Run Analysis]               │
│ [Validate]  [Reject]  [Request Data]                 │
│                                                       │
└───────────────────────────────────────────────────────┘
```

#### **Supporting Cases Table**

```
 Case # │ Product    │ Age │ Outcome        │ Status    │ Action
────────┼────────────┼─────┼────────────────┼───────────┼──────────
 NG-123 │ Amoxicilav │ 35F │ Recovered      │ Submitted │ [View]
 NG-156 │ Amoxicilav │ 42M │ Fatal          │ Submitted │ [View]
 NG-178 │ Amoxicilav │ 28F │ Recovering     │ Coding    │ [View]
```

#### **Detection Run Metadata** (Collapsible)

```
Detection Run Details
├─ Run ID: SDR-2026-08-13-001
├─ Initiated by: John Smith (PV_MANAGER)
├─ Initiated at: 2026-08-13 10:00 UTC
├─ Methodology: PRR v1.0
├─ MedDRA Version: 27.0
├─ Minimum Case Count: 3
├─ Statistical Threshold: PRR ≥ 2.0, LL > 1.0, n ≥ 5
├─ Analysis Period: 2026-08-01 to 2026-08-13
├─ Cases Analyzed: 150 total
│  ├─ Included: 150
│  └─ Excluded: 0 (no duplicates)
└─ Signals Detected: 8 total
```

---

### 9.3 Signal Comparison View (Not in MVP, but plan for Phase 2)

**Purpose:** Compare signal statistics across multiple runs to see trend.

```
Amoxicilav + Rash — Trend
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Aug 1-7:   3 cases, PRR = 1.2, Not threshold
Aug 8-13:  8 cases, PRR = 3.8, ✓ Meets threshold ← Current
Aug 14-20: [projected]  ~12 cases, PRR ≈ 4.2, escalating
```

---

## 10. DATABASE CHANGES

### 10.1 Core New Tables

#### **Table 1: signal_detection_runs**

Purpose: Immutable record of each signal detection analysis execution

```sql
CREATE TABLE signal_detection_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,

  -- Identification
  run_id text NOT NULL UNIQUE,
  initiated_by uuid NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  initiated_at timestamptz NOT NULL DEFAULT now(),
  run_date date NOT NULL DEFAULT CURRENT_DATE,

  -- Configuration (frozen at run time)
  methodology text NOT NULL CHECK (methodology IN ('CLUSTERING', 'PRR', 'ROR', 'IC')),
  methodology_version text NOT NULL DEFAULT '1.0',
  meddra_version text NOT NULL,
  minimum_case_count int NOT NULL DEFAULT 3,
  minimum_cell_count int DEFAULT NULL,
  statistical_threshold text NOT NULL,

  -- Analysis scope
  analysis_period_start date NOT NULL,
  analysis_period_end date NOT NULL,
  case_status_filter text,

  -- Results
  included_case_count int NOT NULL,
  excluded_case_count int NOT NULL,
  excluded_duplicate_count int DEFAULT 0,
  excluded_manual_count int DEFAULT 0,
  signals_detected int NOT NULL,

  -- Status
  status text NOT NULL CHECK (status IN ('In Progress', 'Complete', 'Failed')) DEFAULT 'In Progress',
  error_message text,
  calculation_time_ms int,

  -- Audit
  reviewed_by uuid REFERENCES profiles(id),
  reviewed_at timestamptz,
  review_notes text,

  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX signal_runs_org_date_idx ON signal_detection_runs(org_id, created_at DESC);
CREATE INDEX signal_runs_run_id_idx ON signal_detection_runs(run_id);
ALTER TABLE signal_detection_runs ENABLE ROW LEVEL SECURITY;

-- RLS: Users see only their org's runs
CREATE POLICY "read signal runs" ON signal_detection_runs
  FOR SELECT TO authenticated
  USING (org_id = current_org());

CREATE POLICY "manager creates runs" ON signal_detection_runs
  FOR INSERT TO authenticated
  WITH CHECK (org_id = current_org() AND is_manager());
```

**Indexes:** org_id + created_at (most common query: "show recent runs for this org")

---

#### **Table 2: signal_candidates**

Purpose: Individual signal detection results (one row per product-reaction pair per run)

```sql
CREATE TABLE signal_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES signal_detection_runs(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,

  -- Product & Reaction
  product_id uuid REFERENCES products(id) ON DELETE SET NULL,
  product_name text NOT NULL,
  meddra_term text NOT NULL,
  meddra_soc text,

  -- Observed data
  observed_count int NOT NULL,
  expected_count float,
  serious_count int,
  serious_percentage float,
  outcome_distribution jsonb,

  -- Statistical results (method-agnostic)
  calculation_method text NOT NULL,
  prr_value float,
  prr_ci_lower float,
  prr_ci_upper float,
  ror_value float,
  ror_ci_lower float,
  ror_ci_upper float,
  ic_value float,

  -- Decision
  meets_threshold boolean NOT NULL,
  threshold_metric text,

  -- Traceability
  supporting_case_ids jsonb NOT NULL,  -- ["case-id-1", "case-id-2", ...]
  analysis_period_start date,
  analysis_period_end date,

  -- Recurrence
  is_recurrent boolean DEFAULT false,
  previous_signal_id uuid REFERENCES signals(id),
  last_detection_date date,

  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX sig_cand_run_idx ON signal_candidates(run_id);
CREATE INDEX sig_cand_product_term_idx ON signal_candidates(org_id, product_name, meddra_term, created_at DESC);
ALTER TABLE signal_candidates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "read candidates" ON signal_candidates
  FOR SELECT TO authenticated
  USING (org_id = current_org() AND NOT has_role(auth.uid(), 'FIELD_ASSOCIATE'));

CREATE POLICY "manager inserts candidates" ON signal_candidates
  FOR INSERT TO authenticated
  WITH CHECK (org_id = current_org() AND is_manager());
```

---

#### **Table 3: signal_cases** (Junction)

Purpose: Track which cases contributed to a signal at confirmation time

```sql
CREATE TABLE signal_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  signal_id uuid NOT NULL REFERENCES signals(id) ON DELETE CASCADE,
  case_id uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,

  -- Metadata
  included_at timestamptz NOT NULL DEFAULT now(),
  included_by uuid NOT NULL REFERENCES profiles(id),
  is_supporting_case boolean NOT NULL DEFAULT true,  -- true = counted in signal

  -- Immutable snapshot of case state at inclusion
  case_number_at_inclusion text,
  meddra_term_at_inclusion text,
  meddra_version_at_inclusion text,
  seriousness_at_inclusion text,
  outcome_at_inclusion text,

  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX signal_cases_signal_idx ON signal_cases(signal_id);
CREATE INDEX signal_cases_case_idx ON signal_cases(case_id);
ALTER TABLE signal_cases ENABLE ROW LEVEL SECURITY;

CREATE POLICY "read signal_cases" ON signal_cases
  FOR SELECT TO authenticated
  USING (org_id = current_org());

CREATE POLICY "manager inserts signal_cases" ON signal_cases
  FOR INSERT TO authenticated
  WITH CHECK (org_id = current_org() AND is_manager());
```

**Purpose:** When a signal is "Confirmed", snapshot the supporting cases so decision can be reproduced later.

---

### 10.2 Modifications to Existing Tables

#### **signals table**

```sql
ALTER TABLE signals ADD COLUMN IF NOT EXISTS detected_by_run_id uuid REFERENCES signal_detection_runs(id);
ALTER TABLE signals ADD COLUMN IF NOT EXISTS methodology text;
ALTER TABLE signals ADD COLUMN IF NOT EXISTS methodology_version text;
ALTER TABLE signals ADD COLUMN IF NOT EXISTS statistical_result jsonb;  -- Store PRR/ROR/etc
ALTER TABLE signals ADD COLUMN IF NOT EXISTS confidence_interval_lower float;
ALTER TABLE signals ADD COLUMN IF NOT EXISTS confidence_interval_upper float;
ALTER TABLE signals ADD COLUMN IF NOT EXISTS confirmed_by uuid REFERENCES profiles(id);
ALTER TABLE signals ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;

-- Deprecate: case_count becomes calculated field
-- ALTER TABLE signals DROP COLUMN case_count;  -- or keep for backward compat
```

**Rationale:** Freeze methodology + result at detection time for reproducibility.

---

#### **cases table**

```sql
ALTER TABLE cases ADD COLUMN IF NOT EXISTS duplicate_of_case_id uuid REFERENCES cases(id);
ALTER TABLE cases ADD COLUMN IF NOT EXISTS duplicate_decision_by uuid REFERENCES profiles(id);
ALTER TABLE cases ADD COLUMN IF NOT EXISTS duplicate_decision_at timestamptz;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS duplicate_decision_notes text;

ALTER TABLE cases ADD COLUMN IF NOT EXISTS is_excluded boolean DEFAULT false;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS exclusion_reason text;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS excluded_by uuid REFERENCES profiles(id);
ALTER TABLE cases ADD COLUMN IF NOT EXISTS excluded_at timestamptz;

ALTER TABLE cases ADD COLUMN IF NOT EXISTS follow_up_of_case_id uuid REFERENCES cases(id);
```

---

#### **case_codings table**

```sql
-- Already has: dictionary_version
-- Add: explicit version handling, no changes needed for MVP
```

---

#### **signal_reviews table**

```sql
ALTER TABLE signal_reviews ADD COLUMN IF NOT EXISTS validation_checklist jsonb;  -- Store review form responses
ALTER TABLE signal_reviews ADD COLUMN IF NOT EXISTS medical_review_evidence jsonb;
ALTER TABLE signal_reviews ADD COLUMN IF NOT EXISTS causality_assessment text;
ALTER TABLE signal_reviews ADD COLUMN IF NOT EXISTS benefit_risk_summary text;
```

---

### 10.3 Indexes for Performance

```sql
-- Signal detection runs
CREATE INDEX signal_runs_org_date_idx ON signal_detection_runs(org_id, created_at DESC);
CREATE INDEX signal_runs_run_id_idx ON signal_detection_runs(run_id);

-- Signal candidates
CREATE INDEX sig_cand_run_product_term_idx ON signal_candidates(run_id, product_name, meddra_term);
CREATE INDEX sig_cand_org_recent_idx ON signal_candidates(org_id, created_at DESC);

-- Signal-case junction
CREATE INDEX signal_cases_signal_idx ON signal_cases(signal_id);
CREATE INDEX signal_cases_case_idx ON signal_cases(case_id);

-- Cases (for duplicate detection queries)
CREATE INDEX cases_duplicate_candidate_idx ON cases(org_id, product_name, meddra_term, COALESCE(patient_initials, ''), COALESCE(patient_age, 0));

-- Existing case audit
-- (indexes already exist)
```

---

### 10.4 RLS Policies

#### **signal_detection_runs**

```sql
-- PV_MANAGER/ADMIN: Full access
-- PV_COORDINATOR: Read only, cannot modify
-- FIELD_ASSOCIATE: No access
-- Cross-org: Never
```

#### **signal_candidates**

```sql
-- Same as signal_detection_runs: managers only, not field associates
```

#### **signal_cases**

```sql
-- Read: Anyone who can see the signal (manager, coordinator)
-- Write: Only managers when confirming signal
```

---

### 10.5 Audit Requirements

**Automatic audit triggers for:**

- Duplicate marking (duplicate_of_case_id change)
- Case exclusion (is_excluded change)
- Signal confirmation (signals.confirmed_at)
- Follow-up linking (follow_up_of_case_id change)

**Manual logging for:**

- Signal detection run completion
- Run review completion

---

## 11. PERFORMANCE ARCHITECTURE

### 11.1 Calculation Location Decision

**Where should signal detection run?**

| Location                          | Pros                                 | Cons                                                | Recommendation         |
| --------------------------------- | ------------------------------------ | --------------------------------------------------- | ---------------------- |
| **Browser (React)**               | Real-time, user-controlled           | Slow at >1000 cases, blocks UI                      | ❌ NOT for calculation |
| **Supabase Postgres**             | Fast, server-side, can scale         | Need PostgreSQL extensions (if using complex stats) | ✅ MVP: Yes            |
| **Edge Function (Deno)**          | Scalable, fast, JSON output          | Adds infrastructure, 5s timeout limit               | ⚠️ Phase 2: Maybe      |
| **Background Job (Bull/Inngest)** | Async, no timeout, can email results | Setup complexity, delayed feedback                  | ⚠️ Phase 2+: Yes       |

**MVP Recommendation:** Supabase/PostgreSQL

---

### 11.2 Calculation in Postgres

**Advantage:** All case data and products are in Postgres; no data transfer.

```sql
-- Example: PRR calculation in SQL
WITH signal_data AS (
  SELECT
    c.product_name,
    c.meddra_term,
    COUNT(*) FILTER (WHERE c.duplicate_of_case_id IS NULL AND c.is_excluded = false) as A,
    COUNT(*) FILTER (WHERE c.product_name = $product_name AND c.meddra_term != $meddra_term
                      AND c.duplicate_of_case_id IS NULL AND c.is_excluded = false) as B,
    COUNT(*) FILTER (WHERE c.product_name != $product_name AND c.meddra_term = $meddra_term
                      AND c.duplicate_of_case_id IS NULL AND c.is_excluded = false) as C,
    COUNT(*) FILTER (WHERE c.product_name != $product_name AND c.meddra_term != $meddra_term
                      AND c.duplicate_of_case_id IS NULL AND c.is_excluded = false) as D
  FROM cases c
  WHERE c.org_id = $org_id
    AND c.received_date BETWEEN $period_start AND $period_end
    AND c.status IN ('Submitted', 'Closed')
  GROUP BY c.product_name, c.meddra_term
)
SELECT
  product_name,
  meddra_term,
  A as observed_count,
  (A + B) * (A + C) / (A + B + C + D) as expected_count,
  (A / (A + B)) / (C / (C + D)) as prr_value,
  -- CI calculation (see next section)
  ...
FROM signal_data
WHERE A >= 3 AND (A + B) >= 30;  -- Minimum thresholds
```

---

### 11.3 Performance at Scale

| Case Volume | Query Time | Storage Size | Recommendation                           |
| ----------- | ---------- | ------------ | ---------------------------------------- |
| < 100       | <100ms     | <5 MB        | Suitable for MVP                         |
| 100-1000    | 100-500ms  | 5-50 MB      | Acceptable                               |
| 1000-10000  | 500ms-2s   | 50-500 MB    | May need optimization                    |
| > 10000     | > 2s       | > 500 MB     | Consider Edge Function or background job |

**MVP ceiling:** ~5000 cases. If exceeding this, move to background job (Phase 2).

---

### 11.4 UI Responsiveness

**Signal detection should NOT block user interface:**

**Option 1 (MVP):** Synchronous, with loading indicator

- User clicks "Run Signal Detection"
- UI shows spinner ("Analyzing 500 cases...")
- After 1-2 seconds: Results displayed
- **Limitation:** Blocks on slow connections

**Option 2 (Phase 2):** Async with polling

- User clicks "Run Signal Detection"
- UI immediately shows "Analysis queued"
- JavaScript polls `/api/signal-detection-status` every 2 seconds
- When complete, results auto-refresh
- **Advantage:** Non-blocking, scales better

---

## 12. REPRODUCIBILITY

### 12.1 Reproducibility Requirements

**Requirement:** A signal detection run from August 2026 must still be explainable in February 2027.

**Challenge:** Case data changes (corrections, new follow-ups added).

**Solution:** Snapshot methodology + inputs + outputs.

---

### 12.2 Data to Store Immutably

```
At time of detection run:

1. Configuration (frozen)
   - Methodology (PRR, ROR, etc.)
   - Methodology version (1.0, 2.0, ...)
   - MedDRA version (27.0, 28.0, ...)
   - Thresholds (PRR >= 2.0 && LL > 1.0 && n >= 5)
   - Minimum case counts
   - Analysis period (Aug 1 - Aug 13)

2. Input dataset (reference, not copy)
   - Case count: 150 cases included
   - Duplicate count: 0 excluded
   - Manual exclusions: 0
   - Dataset snapshot ID: SNAP-2026-08-13-150cases

3. Outputs (stored for each candidate signal)
   - Observed count per product-reaction
   - Expected count
   - PRR/ROR value and confidence interval
   - Decision: meets_threshold = TRUE/FALSE

4. Supporting data
   - List of supporting case IDs (stored in signal_cases table)
   - Case snapshots (immutable at signal confirmation time)
```

---

### 12.3 Immutability Strategy

**Problem:** We store `supporting_case_ids` as JSON array, but if someone later deletes a case, the ID list becomes stale.

**Solution:**

```sql
-- Do NOT delete cases (soft-delete instead)
ALTER TABLE cases ADD COLUMN IF NOT EXISTS is_deleted boolean DEFAULT false;
-- OR: retain all historical data in audit_events table
```

---

### 12.4 Reproducibility Workflow

**Scenario:** Feb 2027 internal audit. Need to verify Aug 2026 signal.

**Steps:**

1. Query: `SELECT * FROM signal_detection_runs WHERE run_id = 'SDR-2026-08-13-001'`
2. Retrieve: Methodology (PRR v1.0), MedDRA 27.0, thresholds, period
3. Query: `SELECT supporting_case_ids FROM signal_candidates WHERE run_id = $run_id AND product = 'Amoxicilav'`
4. Retrieve: Case list [NG-123, NG-156, NG-178, ...]
5. Manual verification: Pull those specific cases, re-run PRR calculation
6. Compare to stored result
7. **Reproducible?** ✅ If numbers match exactly

---

## 13. SECURITY / RLS

### 13.1 Requirement: Org Isolation

SafetyCore is multi-tenant. Organization A must NEVER see Organization B's signals.

### 13.2 RLS Implementation

```sql
-- All signal-related tables must have org_id
-- All SELECT/INSERT/UPDATE must check org_id via current_org()

CREATE POLICY "read signal runs" ON signal_detection_runs
  FOR SELECT TO authenticated
  USING (org_id = current_org());

CREATE POLICY "read signal candidates" ON signal_candidates
  FOR SELECT TO authenticated
  USING (org_id = current_org() AND NOT has_role(auth.uid(), 'FIELD_ASSOCIATE'));

CREATE POLICY "read signal cases" ON signal_cases
  FOR SELECT TO authenticated
  USING (org_id = current_org());

-- Prevent cross-org updates
CREATE POLICY "manager updates own org" ON signals
  FOR UPDATE TO authenticated
  USING (org_id = current_org() AND is_manager())
  WITH CHECK (org_id = current_org());
```

### 13.3 Role-Based Restrictions

- **FIELD_ASSOCIATE:** No signal view/create (field workers only submit cases)
- **PV_COORDINATOR:** View signals, validate/review, but cannot run detection or confirm
- **PV_MANAGER:** Full signal detection workflow
- **ADMIN:** Full access + user management

---

## 14. FINAL OUTPUT

### A. CURRENT ARCHITECTURE

**Existing capabilities:**

- ✅ Simple case clustering (product + term, n ≥ 2)
- ✅ Signal status workflow (New → Validation → Confirmed → Refuted)
- ✅ Multi-org isolation via RLS
- ✅ Audit trail for case changes
- ✅ Basic signal review (reviewer name + notes)

**Limitations:**

- ❌ No statistical methodology (clustering is not validation)
- ❌ Signal methodology not recorded (non-reproducible)
- ❌ No duplicate detection
- ❌ No evidence of case inclusion
- ❌ No detection run history
- ❌ No exposure-based analysis
- ❌ No real MedDRA hierarchy

---

### B. EXACT MISSING FOUNDATIONS

| Capability                       | Why Needed               | Complexity  |
| -------------------------------- | ------------------------ | ----------- |
| **Duplicate detection**          | Signal counts unreliable | MEDIUM      |
| **Statistical methodology**      | Regulatory credibility   | MEDIUM-HIGH |
| **Reproducibility system**       | Audit compliance         | MEDIUM      |
| **Signal methodology recording** | Traceability             | LOW         |
| **Real MedDRA**                  | Valid E2B submissions    | HIGH        |
| **Detection run history**        | Trend analysis           | MEDIUM      |
| **Case snapshots**               | Immutability             | LOW         |
| **Evidence framework**           | Human review             | LOW         |

---

### C. PROPOSED DATABASE MODEL

**New tables:**

1. `signal_detection_runs` — Execution records
2. `signal_candidates` — Detection results per product-reaction pair
3. `signal_cases` — Junction table for supporting cases

**Modified tables:**

1. `signals` — Add methodology fields, detected_run_id
2. `cases` — Add duplicate tracking, exclusion, follow-up linking
3. `signal_reviews` — Add validation checklist, medical review fields

**Indexes:** Optimized for org_id lookups and time-range queries

**RLS:** All tables check org_id via current_org(); field associates excluded from signal tables

---

### D. SIGNAL CALCULATION ARCHITECTURE

**MVP: PRR/ROR in Postgres**

- Synchronous calculation
- <2 second latency for <5000 cases
- Results cached in signal_candidates table

**Phase 2: Background jobs**

- Async calculation for large datasets
- Email notification when complete
- Support IC/BCPNN methods

**Decision points:**

- Which statistical method(s)? → **SME DECISION**
- What minimum case counts? → **SME DECISION**
- What confidence interval thresholds? → **SME DECISION**

---

### E. SIGNAL LIFECYCLE

```
DETECTED_PATTERN (automatic)
  ↓ (requires coordinator review)
UNDER_REVIEW
  ├─ VALIDATED (meets threshold)
  └─ REJECTED (flaw found)

VALIDATED
  ↓ (medical review)
PRIORITIZED (risk ranking)
  ↓
UNDER_ASSESSMENT
  ├─ ACTION_REQUIRED
  ├─ MONITOR
  └─ CLOSED_NO_ACTION

ACTION_REQUIRED
  └─ SUBMITTED_TO_AUTHORITY

MONITOR / SUBMITTED
  └─ CLOSED
```

**Audit:** Every transition logged with actor, timestamp, reason.

---

### F. UI REQUIREMENTS

**Signal Detail Card must display:**

1. Product + Reaction identification
2. Statistical results (PRR/ROR, CI, observed count)
3. Methodology used
4. Analysis period
5. Supporting case list (with link to case details)
6. Detection run metadata
7. Review history (coordinator, medical reviewer, confirmations)
8. Audit trail of status changes
9. Action buttons (Validate, Reject, Request Data, Confirm, etc.)

**No redesign of existing interface; extend current signals page.**

---

### G. SECURITY / RLS REQUIREMENTS

```
signal_detection_runs:
  - org_id isolation mandatory
  - Managers only (PV_MANAGER, ADMIN)
  - No FIELD_ASSOCIATE access

signal_candidates:
  - org_id isolation mandatory
  - Managers + coordinators (not field associates)
  - INSERT by managers only

signal_cases:
  - org_id isolation mandatory
  - Read: managers + coordinators
  - Write: managers only

signals table (modified):
  - Add org_id check to all policies
  - UPDATE restricted to confirmed_by = auth.uid() OR is_manager()
```

---

### H. PERFORMANCE ARCHITECTURE

**MVP:**

- Postgres-based calculation
- Suitable for < 5000 cases
- Synchronous, 1-2 second latency
- Simple case clustering → complex PRR/ROR upgrade path

**Phase 2:**

- Background job processing (Bull/Inngest)
- Async runs (queued + email notification)
- Suitable for > 5000 cases

**Phase 3:**

- Materialized views for historical signal trends
- Caching of frequently-accessed results

---

### I. SME DECISIONS REQUIRED

**Before implementation can start:**

1. **Statistical method?**
   - PRR, ROR, or both?
   - IC/BCPNN for MVP or Phase 2+?

2. **Minimum case count thresholds?**
   - A ≥ 3 (cases with drug + reaction)?
   - Total ≥ 30 (all exposed)?
   - Minimum different minimums per product?

3. **Statistical threshold for "Confirmed" signal?**
   - PRR ≥ 2.0 && LL > 1.0?
   - PRR ≥ 3.0 && LL > 1.0 && n ≥ 5?
   - Or more conservative?

4. **Duplicate matching criteria?**
   - Reporter name exact match or fuzzy?
   - Date tolerance (same day, within 7 days, within 30 days)?
   - Narrative similarity threshold?

5. **Follow-up case model?**
   - New case version or amended case?
   - Should follow-ups automatically trigger signal recalculation?

6. **MedDRA hierarchy requirement?**
   - Which MedDRA version to procure?
   - PT-level or SOC-level signal detection?
   - Immediate or Phase 2+?

7. **Segregation of duties for signals?**
   - Can one person detect + validate + confirm?
   - Or require separate users at each stage?

8. **Reproducibility priority?**
   - Store full case snapshots at confirmation (extra storage)?
   - Or reference case IDs only?

9. **Regulatory target?**
   - NAFDAC-only, or WHO-DD / international?
   - What E2B version to support?

10. **Performance target?**
    - What max case volume for MVP (5K? 10K?)?
    - Acceptable signal detection latency?

---

### J. RECOMMENDED IMPLEMENTATION PHASES

#### **PHASE 1: Foundation (Weeks 1-3)**

- [ ] Add duplicate_of_case_id to cases table
- [ ] Add is_excluded, exclusion_reason to cases table
- [ ] Implement duplicate candidate detection (UI flag only, no linking yet)
- [ ] Implement PRR calculation in Postgres
- [ ] Create signal_detection_runs table
- [ ] Create signal_candidates table
- [ ] Create signal_cases junction table
- [ ] Add detected_by_run_id to signals table
- [ ] Implement signal detection run endpoint
- [ ] Update signal detail UI to show methodology + results

**Output:** Statistically defensible signal detection (PRR-based) with reproducibility.

#### **PHASE 2: Workflow Enhancement (Weeks 4-6)**

- [ ] Implement duplicate linking workflow (UI + decision recording)
- [ ] Add validation checklist to signal_reviews
- [ ] Implement second-reviewer requirement for confirmation
- [ ] Add evidence fields (causality, benefit-risk assessment)
- [ ] Implement signal lifecycle state machine
- [ ] Add audit logging for all state transitions
- [ ] Implement ROR as alternative method (A/B testing)

**Output:** Production-grade signal review workflow with evidence tracking.

#### **PHASE 3: Data Completeness (Weeks 7-10)**

- [ ] Procure MedDRA license + integrate hierarchy
- [ ] Add meddra_version to cases table
- [ ] Implement MedDRA browser UI for coding
- [ ] Add version tracking to case_codings
- [ ] Implement duplicate matching at MedDRA PT level (not just text)
- [ ] Add country field to cases
- [ ] Add indication, dose, therapy_dates to cases

**Output:** Rich data model supporting multi-dimensional signal analysis.

#### **PHASE 4: Performance (Weeks 11-12)**

- [ ] Implement background job processing (if volume > 5K cases)
- [ ] Optimize Postgres queries for large datasets
- [ ] Implement materialized views for trending
- [ ] Add caching layer

**Output:** Scalable signal detection for >10K cases.

---

### K. WHAT SHOULD NOT BE IMPLEMENTED YET

❌ **AI-based coding suggestions** — Manual PRR/ROR sufficient for MVP

❌ **SMQ (Standardized MedDRA Queries) detection** — Requires full MedDRA hierarchy; Phase 3+

❌ **Exposure-based RR/IRR** — No exposure data; defer to vaccine PV module

❌ **Temporal trend forecasting** — Insufficient historical data; Phase 2+

❌ **IC/BCPNN** — Requires large case volume (>500); Phase 2+

❌ **Multi-product aggregate analysis** — Start with product-specific; Phase 2+

❌ **WhatsApp real-time signal updates** — Demo UI sufficient

❌ **Regulatory submission automation** — E2B generation requires manual review first

❌ **Machine learning for duplicate detection** — Deterministic matching sufficient

❌ **Data quality scoring** — Simple completeness checks sufficient for MVP

❌ **Advanced analytics dashboards** — Basic metrics sufficient for MVP

---

---

## FINAL NOTES

This specification is **design-only** and includes:

- No code
- No migrations
- No implementation details
- Explicit **SME DECISION REQUIRED** markers where PV expertise is needed
- Realistic assessment of what's missing and work required
- Security, performance, and regulatory considerations

**Next step:** Review with PV SME to finalize decisions in Section I before engineering begins.
