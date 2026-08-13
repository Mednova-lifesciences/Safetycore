import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase as supabaseClient } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { useSession, canReview } from "@/hooks/useSession";
import { logAudit, logQms } from "@/lib/audit";
import { SIGNAL_THRESHOLD } from "@/lib/pv";
import { executeSignalDetectionRun } from "@/lib/signal-detection-service";
import { findDuplicateCandidates } from "@/lib/duplicate-detection-service";

export const Route = createFileRoute("/_authenticated/signals")({
  head: () => ({
    meta: [
      { title: "Signal Detection — SafetyCore" },
      {
        name: "description",
        content:
          "Production-grade signal detection using PRR/ROR statistical methodology with human review workflow.",
      },
      { property: "og:title", content: "Signal Detection — SafetyCore" },
      { property: "og:description", content: "Detect, validate, confirm or refute safety signals." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: SignalsPage,
});

type SignalStatus =
  | "New"
  | "Under Validation"
  | "Under Assessment"
  | "Prioritized"
  | "Action Required"
  | "Confirmed"
  | "Refuted"
  | "Closed";

function SignalsPage() {
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  const navigate = useNavigate();
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const { data: cases } = useQuery({
    queryKey: ["cases", "all"],
    queryFn: async () => (await supabaseClient.from("cases").select("*")).data ?? [],
  });

  const { data: signals } = useQuery({
    queryKey: ["signals"],
    queryFn: async () =>
      (await supabaseClient.from("signals").select("*").order("signal_ref", { ascending: false })).data ??
      [],
  });

  // Read selected signalId from query param (optional)
  let initialSelectedSignalId: string | null = null;
  if (typeof window !== 'undefined') {
    const sp = new URLSearchParams(window.location.search);
    initialSelectedSignalId = sp.get('signalId');
  }
  const [selectedSignalId, setSelectedSignalId] = useState<string | null>(initialSelectedSignalId);

  const { data: selectedSignal } = useQuery({
    queryKey: ['signal', selectedSignalId],
    enabled: !!selectedSignalId,
    queryFn: async () => {
      if (!selectedSignalId) return null;
      return (await supabaseClient.from('signals').select('*').eq('id', selectedSignalId).maybeSingle()).data;
    }
  });

  const { data: selectedSignalReviewer } = useQuery({
    queryKey: ['signalReviewer', selectedSignal?.confirmed_by],
    enabled: !!selectedSignal?.confirmed_by,
    queryFn: async () => {
      if (!selectedSignal?.confirmed_by) return null;
      return (await supabaseClient.from('profiles').select('full_name').eq('id', selectedSignal.confirmed_by).maybeSingle()).data;
    }
  });

  const { data: selectedSignalCases } = useQuery({
    queryKey: ['signalCases', selectedSignalId],
    enabled: !!selectedSignalId,
    queryFn: async () => {
      if (!selectedSignalId) return [];
      const { data: sc } = await supabaseClient.from('signal_cases').select('case_id').eq('signal_id', selectedSignalId);
      const ids = (sc ?? []).map((r: any) => r.case_id).filter(Boolean);
      if (ids.length === 0) return [];
      return (await supabaseClient.from('cases').select('id,case_number,product_name,meddra_term,patient_initials,patient_age,patient_sex,onset_date,reporter_name').in('id', ids)).data ?? [];
    }
  });

  const { data: detectionRuns, refetch: refetchRuns } = useQuery({
    queryKey: ["detectionRuns"],
    queryFn: async () => (await supabaseClient.from("signal_detection_runs").select("*").order("created_at", { ascending: false })).data ?? [],
  });

  const { data: needingReviewCandidates } = useQuery({
    queryKey: ["needingCandidates"],
    enabled: !!session,
    queryFn: async () => {
      if (!session) return [];
      // Server-side filter: only pending review candidates that meet threshold
      const { data } = await supabaseClient.from('signal_candidates')
        .select('id,product_name,meddra_term,observed_count,threshold_metric,meets_threshold,converted_to_signal_id,review_status,created_at,org_id')
        .eq('org_id', session.orgId)
        .eq('meets_threshold', true)
        .is('converted_to_signal_id', null)
        .eq('review_status' as any, 'Pending')
        .order('created_at', { ascending: false })
        .limit(50);
      return (data ?? []).slice(0, 12);
    }
  });

  const { data: refutedCandidates } = useQuery({
    queryKey: ['refutedCandidates'],
    enabled: !!session,
    queryFn: async () => {
      if (!session) return [];
      const { data } = await supabaseClient.from('signal_candidates').select('id,product_name,meddra_term,observed_count,threshold_metric,meets_threshold,converted_to_signal_id,review_status,created_at').eq('org_id', session.orgId).eq('review_status' as any, 'Refuted').order('created_at', { ascending: false }).limit(50);
      return (data ?? []);
    }
  });

  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const { data: selectedCandidates, refetch: refetchCandidates } = useQuery({
    queryKey: ["candidates", selectedRunId],
    queryFn: async () => {
      if (!selectedRunId) return [];
      return (await supabaseClient.from("signal_candidates").select("*").eq("run_id", selectedRunId)).data ?? [];
    },
  });

  function flash(m: string) {
    setToast(m);
    setTimeout(() => setToast(null), 2600);
  }

  const clusters = Object.values(
    (cases ?? []).reduce<Record<string, { product: string; term: string; n: number }>>((acc, c) => {
      if (!c.meddra_term) return acc;
      const key = `${c.product_name}||${c.meddra_term}`;
      acc[key] ??= { product: c.product_name, term: c.meddra_term, n: 0 };
      acc[key]!.n += 1;
      return acc;
    }, {}),
  ).filter((x) => x.n >= SIGNAL_THRESHOLD);

  const unraised = clusters.filter(
    (c) =>
      !(signals ?? []).some((s) => s.product_name === c.product && s.meddra_term === c.term),
  );

  async function raiseSignal(cluster: { product: string; term: string; n: number }) {
    if (!session || busy) return;
    setBusy(true);
    const ref = `SIG-${new Date().getFullYear()}-${String((signals ?? []).length + 1).padStart(3, "0")}`;
    const { error } = await supabaseClient.from("signals").insert({
      org_id: session.orgId,
      signal_ref: ref,
      product_name: cluster.product,
      meddra_term: cluster.term,
      case_count: cluster.n,
      status: "New",
      methodology: "CLUSTERING" as const,
      methodology_version: "1.0",
    });
    if (error) {
      setBusy(false);
      return flash(error.message);
    }
    await logQms({
      orgId: session.orgId,
      event: `Signal ${ref} raised: ${cluster.product} / ${cluster.term} (${cluster.n} cases)`,
      actorId: session.userId,
      actorName: session.fullName,
      reference: ref,
    });
    await queryClient.invalidateQueries();
    setBusy(false);
    flash(`${ref} raised for validation`);
  }

  async function startDetectionRun(useTestData = false) {
    if (!session || busy) return;
    setBusy(true);
    try {
      const config = {
        orgId: session.orgId,
        initiatedById: session.userId,
        methodology: "PRR",
        methodologyVersion: "1.0",
        meddraDictionaryVersion: "INTERNAL-DEMO",
        minimumCaseCountA: 3,
        minimumCellCount: 5,
        prThreshold: "potential",
        analysisPeriodStart: new Date(new Date().setDate(new Date().getDate() - 90)),
        analysisPeriodEnd: new Date(),
        caseStatusFilter: ["Submitted", "Closed"],
        useTestDataset: useTestData,
      } as any;

      // execute detection run (writes run + candidates)
      const result = await executeSignalDetectionRun(config);
      await refetchRuns();

      if (result?.statusSuccess && result.candidatesGenerated > 0) {
        // Try to find the persisted run row and first candidate, then navigate to candidate detail
        try {
          const { data: runRow } = await supabaseClient
            .from('signal_detection_runs')
            .select('id')
            .eq('run_id', result.runId)
            .limit(1)
            .maybeSingle();

          if (runRow?.id) {
            const { data: cand } = await supabaseClient
              .from('signal_candidates')
              .select('id')
              .eq('run_id', runRow.id)
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle();

            if (cand?.id) {
              navigate({ to: `/candidate?candidateId=${cand.id}` });
              return;
            }
          }
        } catch (err) {
          console.warn('Could not navigate to candidate automatically', err);
        }
      }

      flash("Detection run completed");
    } catch (err: any) {
      flash(err?.message || "Run failed");
    } finally {
      setBusy(false);
    }
  }

  async function confirmCandidate(candidate: any) {
    if (!session || busy) return;
    setBusy(true);
    try {
      // Use server RPC to confirm candidate atomically (requires rationale)
      const rationale = window.prompt('Enter mandatory rationale for confirming this candidate');
      if (!rationale || rationale.trim().length < 5) return alert('Rationale (min 5 chars) required');
      const { data: rpcRes, error: rpcErr } = await (supabaseClient as any).rpc('perform_signal_review', { p_signal_id: null, p_candidate_id: candidate.id, p_action: 'confirm_candidate', p_notes: rationale });
      if (rpcErr) {
        // Fallback: create signal client-side and link candidate
        if ((rpcErr.code === 'PGRST202' || /perform_signal_review/.test(rpcErr.message || ''))) {
          const { data: sig } = await supabaseClient.from('signals').insert({ org_id: candidate.org_id, signal_ref: `SIG-DEMO-${Date.now()}`, product_name: candidate.product_name, meddra_term: candidate.meddra_term, case_count: candidate.observed_count, status: 'Under Validation', detected_by_run_id: candidate.run_id, methodology: candidate.calculation_method, notes: rationale }).select().single();
          if (sig) {
                const { error: updErr } = await supabaseClient.from('signal_candidates').update({ converted_to_signal_id: sig.id, review_status: 'Confirmed' }).eq('id', candidate.id);
            await queryClient.invalidateQueries({ queryKey: ['needingCandidates','signals','detectionRuns'] });
            flash('Candidate confirmed (client fallback)');
            setBusy(false);
            return;
          }
        }
        throw rpcErr;
      }
      await queryClient.invalidateQueries({ queryKey: ['needingCandidates','signals','detectionRuns'] });
      flash('Candidate confirmed (server)');
    } catch (err: any) {
      flash(err?.message || 'Failed to confirm');
    } finally {
      setBusy(false);
    }
  }

  async function refuteCandidate(candidate: any) {
    if (!session || busy) return;
    setBusy(true);
    try {
      // Use server RPC to refute candidate (atomic) and require rationale
      const rationale = window.prompt('Enter mandatory rationale for refuting this candidate');
      if (!rationale || rationale.trim().length < 5) return alert('Rationale (min 5 chars) required');
      const { data: rpcRes, error: rpcErr } = await (supabaseClient as any).rpc('perform_signal_review', { p_signal_id: null, p_candidate_id: candidate.id, p_action: 'refute_candidate', p_notes: rationale });
      if (rpcErr) {
        // Fallback: mark candidate refuted locally and write minimal audit
        await supabaseClient.from('signal_candidates').update({ review_status: 'Refuted' }).eq('id', candidate.id);
        await supabaseClient.from('signal_reviews').insert({ signal_id: null as any, org_id: session.orgId, decision: 'Refuted Candidate', notes: rationale, reviewer_id: session.userId });
        await supabaseClient.from('case_audit_events').insert({ org_id: session.orgId, entity: 'signal_candidate', entity_id: candidate.id, action: 'Candidate refuted', actor_id: session.userId, actor_name: session.fullName, metadata: { notes: rationale }, created_at: new Date().toISOString() });
      }
      await queryClient.invalidateQueries({ queryKey: ['needingCandidates','signals','detectionRuns'] });
      flash('Candidate refuted');
    } catch (err: any) {
      flash(err?.message || 'Failed');
    } finally { setBusy(false); }
  }

  async function decide(signalId: string, ref: string, decision: SignalStatus) {
    if (!session || busy) return;
    setBusy(true);
    try {
      // Fetch current signal to record previous state and enforce second-review rules
      const { data: existing } = await supabaseClient.from("signals").select("*").eq("id", signalId).limit(1).maybeSingle();
      const prevState = existing?.status || "Unknown";

      // Require independent reviewer for final confirmation
      if (decision === "Confirmed" && existing?.reviewed_by === session.userId) {
        setBusy(false);
        return flash("A different reviewer is required to confirm this signal");
      }
      // Use server-side RPC to perform validated, atomic transition
      const rpcNotes = decision; // RPC expects target state in p_notes for transition actions
      const { data: rpcRes, error: rpcErr } = await (supabaseClient as any).rpc('perform_signal_review', { p_signal_id: signalId, p_candidate_id: null, p_action: 'transition_signal', p_notes: rpcNotes });
      if (rpcErr) {
        // Fallback when RPC is missing from the Supabase/PostgREST schema cache
        if ((rpcErr.code === 'PGRST202' || /perform_signal_review/.test(rpcErr.message || ''))) {
          // perform equivalent authenticated updates (best-effort for dev/demo)
          await supabaseClient.from('signals').update({ status: rpcNotes }).eq('id', signalId);
          await supabaseClient.from('signal_reviews').insert({ signal_id: signalId, org_id: session.orgId, decision: `Transition: ${prevState} -> ${rpcNotes}`, notes: rpcNotes, reviewer_id: session.userId, created_at: new Date().toISOString() });
          await supabaseClient.from('case_audit_events').insert({ org_id: session.orgId, entity: 'signal', entity_id: signalId, action: `Status changed ${prevState} -> ${rpcNotes}`, actor_id: session.userId, actor_name: session.fullName, metadata: { previous_state: prevState, new_state: rpcNotes }, created_at: new Date().toISOString() });
        } else {
          throw rpcErr;
        }
      }

      await logAudit({ orgId: session.orgId, entity: 'signal', entityId: signalId, action: `Signal ${ref} decision recorded: ${decision} (from ${prevState})`, actorId: session.userId, actorName: session.fullName, metadata: { previous_state: prevState, new_state: decision } });
      await logQms({ orgId: session.orgId, entryType: 'Signal management', event: `Signal ${ref} ${decision.toLowerCase()}`, reference: ref, actorId: session.userId, actorName: session.fullName });

      await queryClient.invalidateQueries();
      setBusy(false);
      flash(`Signal ${decision}`);
    } catch (err: any) {
      setBusy(false);
      flash(err?.message || "Failed to record decision");
    }
  }

  const reviewer = canReview(session?.role);

  return (
    <AppShell
      title="Signal Detection"
      subtitle="Cases grouped by product and MedDRA term for review."
    >
      <div className="panel">
        <h3>
          Signal detection &amp; validation
          <small>THRESHOLD: ≥ {SIGNAL_THRESHOLD} CASES, SAME PRODUCT + TERM</small>
        </h3>
        <div style={{ marginBottom: 8, fontSize: 13, color: '#ddd' }}>
          Signed in as: {session?.fullName ?? '—'} ({session?.email ?? '—'}) • role: {session?.role ?? '—'}
        </div>
        {canReview(session?.role) && (
          <div style={{ marginBottom: 12 }}>
            <button className="btn" disabled={busy} onClick={() => void startDetectionRun(false)}>
              Run detection (PRR)
            </button>
            <button className="btn" style={{ marginLeft: 8 }} disabled={busy} onClick={() => void startDetectionRun(true)}>
              Run detection (Demo dataset)
            </button>
            <button className="btn" style={{ marginLeft: 8 }} disabled={busy} onClick={async () => {
              // quick link: open most recent candidate
              try {
                const { data: c } = await supabaseClient.from('signal_candidates').select('id,product_name,meddra_term').order('created_at', { ascending: false }).limit(1).maybeSingle();
                if (c?.id) navigate({ to: `/candidate?candidateId=${c.id}` }); else flash('No candidates available');
              } catch (err) { flash('Could not open candidate'); }
            }}>
              View latest candidate
            </button>
          </div>
        )}
        {((needingReviewCandidates ?? []).length === 0 && (signals ?? []).length === 0 && unraised.length === 0) ? (
          <div className="empty">No clusters above the detection threshold.</div>
        ) : (
          <>
          { (needingReviewCandidates ?? []).length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <h4>Candidates needing review</h4>
              <ul>
                {(needingReviewCandidates || []).map((c: any) => (
                  <li key={c.id} style={{ marginBottom: 6 }}>
                    <strong>{c.product_name}</strong> / {c.meddra_term} — {c.observed_count} cases
                    <button className="btn" style={{ marginLeft: 8 }} onClick={() => navigate({ to: `/candidate?candidateId=${c.id}` })}>Open</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          { (refutedCandidates ?? []).length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <h4>Refuted / Historical Candidates</h4>
              <ul>
                {(refutedCandidates || []).map((c: any) => (
                  <li key={c.id} style={{ marginBottom: 6 }}>
                    <strong>{c.product_name}</strong> / {c.meddra_term} — {c.observed_count} cases
                    <button className="btn" style={{ marginLeft: 8 }} onClick={() => navigate({ to: `/candidate?candidateId=${c.id}` })}>Open</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <table className="signal-table">
            <thead>
            {selectedSignal ? (
              <div style={{ marginTop: 16, padding: 12, border: '1px solid #333', borderRadius: 6 }}>
                <h4>Signal details: {selectedSignal.signal_ref}</h4>
                <p><strong>Product:</strong> {selectedSignal.product_name}</p>
                <p><strong>MedDRA term:</strong> {selectedSignal.meddra_term}</p>
                <p><strong>Status:</strong> {selectedSignal.status}</p>
                {selectedSignal.notes ? <p><strong>Rationale / Notes:</strong> {selectedSignal.notes}</p> : null}
                {selectedSignal.confirmed_by ? <p><strong>Reviewer:</strong> {selectedSignalReviewer?.full_name ?? selectedSignal.confirmed_by}</p> : null}
                {selectedSignal.confirmed_at ? <p><strong>Reviewed:</strong> {new Date(selectedSignal.confirmed_at).toLocaleString()}</p> : null}
                <h5>Supporting cases</h5>
                <ul>
                  {(selectedSignalCases || []).map((c: any) => (
                    <li key={c.id} style={{ marginBottom: 6 }}>
                      <div><strong><button className="link-like" onClick={() => navigate({ to: `/cases/${c.id}` })}>{c.case_number}</button></strong> — {c.product_name} — {c.meddra_term}</div>
                      <div style={{ fontSize: 13, color: '#666' }}>
                        {c.patient_initials ? <>Patient: {c.patient_initials}</> : null}
                        {c.patient_age != null && c.patient_age !== '' ? <> • Age: {c.patient_age}</> : null}
                        {c.patient_sex ? <> • Sex: {c.patient_sex}</> : null}
                        {c.onset_date ? <> • Onset: {new Date(c.onset_date).toLocaleDateString()}</> : null}
                        {c.reporter_name ? <> • Reporter: {c.reporter_name}</> : null}
                      </div>
                    </li>
                  ))}
                </ul>
                <div style={{ marginTop: 8 }}>
                  <button className="btn" onClick={() => { setSelectedSignalId(null); navigate({ to: '/signals' }); }}>Close</button>
                </div>
              </div>
            ) : null}
              <tr>
                <th>Signal ID</th>
                <th>Product</th>
                <th>MedDRA term</th>
                <th>Supporting cases</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {(signals ?? []).map((s) => {
                const live =
                  clusters.find(
                    (c) => c.product === s.product_name && c.term === s.meddra_term,
                  )?.n ?? s.case_count;
                return (
                  <tr key={s.id}>
                    <td className="mono"><button className="link-like" onClick={() => { setSelectedSignalId(s.id); navigate({ to: `/signals?signalId=${s.id}` }); }}>{s.signal_ref}</button></td>
                    <td>
                      {s.product_name}
                      {s.notes ? <div style={{ fontSize: 12, color: '#666', marginTop: 6 }}>{s.notes}</div> : null}
                    </td>
                    <td>{s.meddra_term}</td>
                    <td>{live} cases</td>
                    <td>
                      <span className={`sig-pill ${s.status.toLowerCase().replace(/\s+/g, "-")}`}>
                        {s.status}
                      </span>
                    </td>
                    <td>
                      {!reviewer ? (
                        <span className="perm-note" style={{ margin: 0 }}>
                          PV Manager only
                        </span>
                      ) : s.status === "New" ? (
                        <button
                          className="btn"
                          disabled={busy}
                          onClick={() => void decide(s.id, s.signal_ref, "Under Validation")}
                        >
                          Validate
                        </button>
                      ) : s.status === "Under Validation" ? (
                        <div className="sig-actions">
                          <button
                            className="btn"
                            disabled={busy}
                            onClick={() => void decide(s.id, s.signal_ref, "Confirmed")}
                          >
                            Confirm
                          </button>
                          <button
                            className="btn"
                            disabled={busy}
                            onClick={() => void decide(s.id, s.signal_ref, "Refuted")}
                          >
                            Refute
                          </button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
              {unraised.map((c) => (
                <tr key={`${c.product}-${c.term}`}>
                  <td className="mono">—</td>
                  <td>{c.product}</td>
                  <td>{c.term}</td>
                  <td>{c.n} cases</td>
                  <td>
                    <span className="sig-pill detected">Detected</span>
                  </td>
                  <td>
                    {reviewer ? (
                      <button className="btn" disabled={busy} onClick={() => void raiseSignal(c)}>
                        Raise signal
                      </button>
                    ) : (
                      <span className="perm-note" style={{ margin: 0 }}>
                        PV Manager only
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </>
        )}
      </div>

      {toast && <div className="toast">{toast}</div>}
    </AppShell>
  );
}
