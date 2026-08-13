import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { findDuplicateCandidates, confirmDuplicate } from "@/lib/duplicate-detection-service";
import { useSession, canReview } from "@/hooks/useSession";
import { logQms } from "@/lib/audit";
import { useState } from "react";

export const Route = createFileRoute("/_authenticated/duplicates")({
  head: () => ({ meta: [{ title: "Duplicate Candidates — SafetyCore" }] }),
  component: DuplicatesPage,
});

function DuplicatesPage() {
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  const { data: candidates, refetch } = useQuery({
    queryKey: ["duplicateCandidates"],
    queryFn: async () => {
      if (!session) return [];
      return await findDuplicateCandidates(session.orgId, 90);
    },
  });

  const reviewer = canReview(session?.role);

  async function handleConfirm(cand: any) {
    if (!session || busy) return;
    setBusy(true);
    try {
      const decision = {
        masterCaseId: cand.masterCaseId,
        duplicateCaseId: cand.potentialDupCaseId,
        decisionBy: session.userId,
        decisionAt: new Date(),
        isDuplicate: true,
        notes: `Confirmed via UI; score ${cand.matchingScore}`,
      };
      const res = await confirmDuplicate(decision);
      if (!res.success) throw new Error(res.error || 'Failed');
      await logQms({ orgId: session.orgId, event: `Duplicate confirmed: ${cand.potentialDupCaseNumber} → ${cand.masterCaseNumber}`, actorId: session.userId, actorName: session.fullName });
      await refetch();
    } catch (err: any) {
      console.error(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleDismiss(cand: any) {
    // No action other than removing from UI for now; real dismissal should be audited
    // We'll create a QMS log entry
    if (!session) return;
    await logQms({ orgId: session.orgId, event: `Duplicate dismissed: ${cand.potentialDupCaseNumber}`, actorId: session.userId, actorName: session.fullName });
    await refetch();
  }

  return (
    <AppShell title="Duplicate Candidates" subtitle="Review potential duplicate case pairs">
      <div className="panel">
        <h3>Potential duplicates</h3>
        {!candidates || candidates.length === 0 ? (
          <div className="empty">No candidates found.</div>
        ) : (
          <table className="signal-table">
            <thead>
              <tr>
                <th>Master</th>
                <th>Candidate</th>
                <th>Product</th>
                <th>Term</th>
                <th>Days Apart</th>
                <th>Score</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {candidates.map((c: any) => (
                <tr key={`${c.masterCaseId}-${c.potentialDupCaseId}`}>
                  <td>{c.masterCaseNumber}</td>
                  <td>{c.potentialDupCaseNumber}</td>
                  <td>{c.productName}</td>
                  <td>{c.meddraTermText}</td>
                  <td>{Math.round(c.receivedDateDaysDiff)}</td>
                  <td>{c.matchingScore}</td>
                  <td>
                    {reviewer ? (
                      <>
                        <button className="btn" disabled={busy} onClick={() => void handleConfirm(c)}>
                          Confirm Duplicate
                        </button>
                        <button className="btn" disabled={busy} onClick={() => void handleDismiss(c)}>
                          Dismiss
                        </button>
                      </>
                    ) : (
                      <span className="perm-note">PV Manager only</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </AppShell>
  );
}
