"use client";

import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";

type Props = {
  open: boolean;
  action: "confirm" | "refute" | null;
  value: string;
  onChange: (v: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
};

export default function CandidateRationaleDialog({ open, action, value, onChange, onCancel, onSubmit }: Props) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onCancel(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{action === 'confirm' ? 'Confirm candidate' : 'Refute candidate'}</DialogTitle>
          <DialogDescription>Please provide a brief rationale (min 5 characters) to proceed.</DialogDescription>
        </DialogHeader>
        <Textarea rows={6} value={value} onChange={(e) => onChange(e.target.value)} />
        <DialogFooter>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="outline" onClick={onCancel}>Cancel</Button>
            <Button onClick={onSubmit}>Submit</Button>
          </div>
        </DialogFooter>
        <DialogClose />
      </DialogContent>
    </Dialog>
  );
}
