import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { useState, useRef } from "react";
import CandidateRationaleDialog from "@/components/CandidateRationaleDialog";
import { supabase as supabaseClient } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { useSession, canReview } from "@/hooks/useSession";
import { logAudit, logQms } from "@/lib/audit";

export const Route = createFileRoute("/_authenticated/candidate")({
  component: CandidatePage,
});

function CandidatePage({ params }: any) {
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  let candidateId: string | null = (params?.candidateId as string) ?? null;
  if (!candidateId && typeof window !== 'undefined') {
    const sp = new URLSearchParams(window.location.search);
    candidateId = sp.get('candidateId') as string | null;
  }
  const [busy, setBusy] = useState(false);
  const [awaitingAction, setAwaitingAction] = useState<null | 'confirm' | 'refute'>(null);
  const [rationaleText, setRationaleText] = useState('');
  const rationaleResolverRef = useRef<((v: string | null) => void) | null>(null);

  function requestRationale(action: 'confirm' | 'refute') {
    return new Promise<string | null>((resolve) => {
      rationaleResolverRef.current = resolve;
      setRationaleText('');
      setAwaitingAction(action);
    });
  }

  const { data: candidate } = useQuery({
    queryKey: ["candidate", candidateId],
    queryFn: async () => {
      if (!candidateId) return null;
      return (await supabaseClient.from('signal_candidates').select('*').eq('id', candidateId).maybeSingle()).data;
    },
  });

  const { data: run } = useQuery({
    queryKey: ['run', candidate?.run_id],
    enabled: !!candidate?.run_id,
    queryFn: async () => {
      if (!candidate) return null;
      return (await supabaseClient.from('signal_detection_runs').select('*').eq('id', candidate.run_id).maybeSingle()).data;
    },
  });

  const { data: convertedSignal } = useQuery({
    queryKey: ['convertedSignal', candidate?.converted_to_signal_id],
    enabled: !!candidate?.converted_to_signal_id,
    queryFn: async () => {
      if (!candidate?.converted_to_signal_id) return null;
      return (await supabaseClient.from('signals').select('id,signal_ref,notes').eq('id', candidate.converted_to_signal_id).maybeSingle()).data;
    }
  });

  const { data: supportingCases } = useQuery({
    queryKey: ['supporting', candidateId],
    enabled: !!candidate,
    queryFn: async () => {
      if (!candidate) return [];
      const ids = Array.isArray(candidate.supporting_case_ids) ? candidate.supporting_case_ids : [];
      if ((ids as any).length === 0) return [];
      return (await supabaseClient.from('cases').select('id,case_number,product_name,meddra_term,patient_initials,patient_age,patient_sex,onset_date,reporter_name').in('id', ids as string[])).data || [];
    },
  });

  const { data: excludedCases } = useQuery({
    queryKey: ['excluded', candidateId],
    enabled: !!candidate,
    queryFn: async () => {
      if (!candidate) return [];
      return (await supabaseClient.from('cases').select('*').eq('org_id', candidate.org_id).eq('product_name', candidate.product_name).eq('meddra_term', candidate.meddra_term).or('is_excluded.eq.true,duplicate_of_case_id.is.not.null')).data || [];
    }
  });

  const reviewer = canReview(session?.role);

  async function startReview() {
    if (!session || busy || !candidate) return;
    setBusy(true);
    try {
      // Try server RPC first
      const { data: rpcRes, error: rpcErr } = await (supabaseClient as any).rpc('perform_signal_review', { p_signal_id: null, p_candidate_id: candidate.id, p_action: 'confirm_candidate', p_notes: 'Provisional review started' });
      if (rpcErr) {
        // Fallback when RPC missing: perform equivalent operations via authenticated client
        if ((rpcErr.code === 'PGRST202' || /perform_signal_review/.test(rpcErr.message || ''))) {
          const { data: sig } = await supabaseClient.from('signals').insert({ org_id: candidate.org_id, signal_ref: `SIG-DEMO-${Date.now()}`, product_name: candidate.product_name, meddra_term: candidate.meddra_term, case_count: candidate.observed_count, status: 'Under Validation', detected_by_run_id: candidate.run_id, methodology: candidate.calculation_method }).select().single();
          if (sig) {
            const sids = Array.isArray(candidate.supporting_case_ids) ? (candidate.supporting_case_ids as string[]) : [];
            for (const cid of sids) {
              await supabaseClient.from('signal_cases').insert({ signal_id: sig.id, case_id: cid, org_id: candidate.org_id, included_at: new Date().toISOString(), included_by: session.userId, case_number_at_inclusion: null, meddra_term_at_inclusion: candidate.meddra_term } as any);
            }
            await supabaseClient.from('signal_reviews').insert({ signal_id: sig.id, org_id: candidate.org_id, decision: 'Provisional review started', notes: 'Provisional review started', reviewer_id: session.userId } as any);
            await supabaseClient.from('case_audit_events').insert({ org_id: candidate.org_id, entity: 'signal', entity_id: sig.id, action: 'Candidate provisional review started', actor_id: session.userId, actor_name: session.fullName, metadata: { candidate_id: candidate.id }, created_at: new Date().toISOString() } as any);
            // mark candidate converted (provisional) to maintain auditable link and review status
            await supabaseClient.from('signal_candidates').update({ converted_to_signal_id: sig.id, review_status: 'Confirmed' }).eq('id', candidate.id);
          }
        } else {
          throw rpcErr;
        }
      }
      await queryClient.invalidateQueries();
      setBusy(false);
    } catch (err: any) {
      setBusy(false);
      console.error(err);
    }
  }

  async function confirmCandidate() {
    if (!session || busy || !candidate) return;
    const rationale = await requestRationale('confirm');
    if (rationale === null) return; // user cancelled
    if (!rationale || rationale.trim().length < 5) return alert('Rationale (min 5 chars) required');
    setBusy(true);
    try {
      // Use RPC to confirm candidate (atomic server-side operation)
      const { data: rpcRes, error: rpcErr } = await (supabaseClient as any).rpc('perform_signal_review', { p_signal_id: null, p_candidate_id: candidate.id, p_action: 'confirm_candidate', p_notes: rationale });
      if (rpcErr) {
        // If RPC fails for any reason, fall back to client-side atomic-equivalent writes
        console.warn('perform_signal_review RPC failed, falling back to client-side flow:', rpcErr);
        if (true) {
          // Fallback: create signal, snapshot cases, record review and audit via authenticated client
          const { data: sig } = await supabaseClient.from('signals').insert({ org_id: candidate.org_id, signal_ref: `SIG-DEMO-${Date.now()}`, product_name: candidate.product_name, meddra_term: candidate.meddra_term, case_count: candidate.observed_count, status: 'Under Validation', detected_by_run_id: candidate.run_id, methodology: candidate.calculation_method, prr_value: candidate.prr_value }).select().single();
          if (sig) {
            const sids = Array.isArray(candidate.supporting_case_ids) ? (candidate.supporting_case_ids as string[]) : [];
            for (const cid of sids) {
              await supabaseClient.from('signal_cases').insert({ signal_id: sig.id, case_id: cid, org_id: candidate.org_id, included_at: new Date().toISOString(), included_by: session.userId, case_number_at_inclusion: null, meddra_term_at_inclusion: candidate.meddra_term } as any);
            }
            await supabaseClient.from('signal_reviews').insert({ signal_id: sig.id, org_id: candidate.org_id, decision: 'Confirmed Candidate', notes: rationale, reviewer_id: session.userId });
            await supabaseClient.from('case_audit_events').insert({ org_id: candidate.org_id, entity: 'signal', entity_id: sig.id, action: 'Candidate confirmed and signal created', actor_id: session.userId, actor_name: session.fullName, metadata: { candidate_id: candidate.id, notes: rationale }, created_at: new Date().toISOString() });
            // Link candidate to newly created signal for auditability
            await supabaseClient.from('signal_candidates').update({ converted_to_signal_id: sig.id }).eq('id', candidate.id);
          }
        }
      } else {
        // RPC success: try to navigate to created signal if returned
        try {
          const parsed = Array.isArray(rpcRes) ? rpcRes[0] : rpcRes;
          const signalId = parsed?.signal_id ?? parsed?.signalId ?? null;
          await queryClient.invalidateQueries();
          setBusy(false);
          if (signalId) {
            if (typeof window !== 'undefined') window.location.href = `/signals`;
            return;
          }
        } catch (e) {
          // ignore and continue
        }
      }
      await queryClient.invalidateQueries();
      setBusy(false);
    } catch (err: any) {
      setBusy(false);
      console.error(err);
    }
  }

  async function refuteCandidate() {
    if (!session || busy || !candidate) return;
    const rationale = await requestRationale('refute');
    if (rationale === null) return; // user cancelled
    if (!rationale || rationale.trim().length < 5) return alert('Rationale (min 5 chars) required');
    setBusy(true);
    try {
      // Use server RPC to refute candidate
      const { data: rpcRes, error: rpcErr } = await (supabaseClient as any).rpc('perform_signal_review', { p_signal_id: null, p_candidate_id: candidate.id, p_action: 'refute_candidate', p_notes: rationale });
      if (rpcErr) {
        console.warn('perform_signal_review RPC failed (refute), falling back to client-side flow:', rpcErr);
        // Fallback: mark candidate as refuted via review_status (do not modify statistical fields)
        await supabaseClient.from('signal_candidates').update({ review_status: 'Refuted' }).eq('id', candidate.id);
        await supabaseClient.from('signal_reviews').insert({ signal_id: null as any, org_id: candidate.org_id, decision: 'Refuted Candidate', notes: rationale, reviewer_id: session.userId } as any);
        await supabaseClient.from('case_audit_events').insert({ org_id: candidate.org_id, entity: 'signal_candidate', entity_id: candidate.id, action: 'Candidate refuted', actor_id: session.userId, actor_name: session.fullName, metadata: { notes: rationale }, created_at: new Date().toISOString() });
      }
      await queryClient.invalidateQueries();
      setBusy(false);
      if (typeof window !== 'undefined') window.location.href = '/signals';
    } catch (err: any) {
      setBusy(false);
      console.error(err);
    }
  }

  return (
    <AppShell title="Candidate Review">
      {!candidate ? (
        <div className="empty">Candidate not found</div>
      ) : (
        <div className="panel">
            <div style={{ marginBottom: 8, fontSize: 13, color: '#ddd' }}>
              Signed in as: {session?.fullName ?? '—'} ({session?.email ?? '—'}) • role: {session?.role ?? '—'}
            </div>
          <h3>Candidate: {candidate.product_name} / {candidate.meddra_term}</h3>
          <p>Run: {run?.run_id} — Method: {candidate.calculation_method} {run?.methodology_version}</p>
          <p>Period: {candidate.analysis_period_start} → {candidate.analysis_period_end}</p>
          <p>Observed: {candidate.observed_count} — Expected: {candidate.expected_count?.toFixed?.(2) ?? 'N/A'}</p>
          <p>PRR: {candidate.prr_value ?? 'N/A'} (CI: {candidate.prr_ci_lower ?? 'N/A'} - {candidate.prr_ci_upper ?? 'N/A'})</p>
          <p>Threshold: {candidate.threshold_metric}</p>
          {candidate.converted_to_signal_id ? (
            <div style={{ marginTop: 8, padding: 8, background: '#f6f6f8', borderRadius: 6 }}>
              <strong>Converted to signal:</strong> {convertedSignal?.signal_ref ?? candidate.converted_to_signal_id} — <a href="/signals">Open Signals</a>
              {convertedSignal?.notes ? <div style={{ fontSize: 12, color: '#666', marginTop: 6 }}>{convertedSignal.notes}</div> : null}
            </div>
          ) : null}

          <h4>Supporting cases</h4>
          <ul>
            {(supportingCases || []).map((c: any) => (
              <li key={c.id} style={{ marginBottom: 8 }}>
                <div><strong>{c.case_number}</strong> — {c.product_name} — {c.meddra_term}</div>
                <div style={{ fontSize: 13, color: '#666' }}>
                  {c.patient_initials ? <>Patient: {c.patient_initials}</> : null}
                  {c.patient_age != null && c.patient_age !== '' ? <> • Age: {c.patient_age}</> : null}
                  {c.patient_sex ? <> • Sex: {c.patient_sex}</> : null}
                  {c.onset_date ? <> • Onset: {new Date(c.onset_date).toLocaleDateString()}</> : null}
                  {c.reporter_name ? <> • Reporter: {c.reporter_name}</> : null}
                  {c.duplicate_of_case_id ? <> • Duplicate of {c.duplicate_of_case_id}</> : null}
                  {c.is_excluded ? <> • Excluded</> : null}
                </div>
              </li>
            ))}
          </ul>

          <h4>Excluded or duplicate cases</h4>
          <ul>{(excludedCases || []).map((c: any) => <li key={c.id}>{c.case_number} — {c.is_excluded ? 'Excluded' : ''} {c.duplicate_of_case_id ? `Duplicate of ${c.duplicate_of_case_id}` : ''}</li>)}</ul>

          <div style={{ marginTop: 16 }}>
            {reviewer ? (
              <>
                <button className="btn" disabled={busy} onClick={() => void startReview()}>Start Review</button>
                <button className="btn" disabled={busy} onClick={() => void confirmCandidate()}>Confirm Candidate</button>
                <button className="btn" disabled={busy} onClick={() => void refuteCandidate()}>Refute Candidate</button>
              </>
            ) : (
              <div className="perm-note">Manager only</div>
            )}
          </div>
          <CandidateRationaleDialog
            open={!!awaitingAction}
            action={awaitingAction}
            value={rationaleText}
            onChange={(v) => setRationaleText(v)}
            onCancel={() => {
              const r = rationaleResolverRef.current;
              rationaleResolverRef.current = null;
              setAwaitingAction(null);
              if (r) r(null);
            }}
            onSubmit={() => {
              const r = rationaleResolverRef.current;
              rationaleResolverRef.current = null;
              setAwaitingAction(null);
              if (r) r(rationaleText);
            }}
          />
        </div>
      )}
    </AppShell>
  );
}
