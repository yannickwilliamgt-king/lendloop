"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../convex/_generated/api";
import { formatDay, timeAgo } from "@/lib/labels";
import { Empty, ErrorText, Loading, StatusBadge, TrustedBadge, useAction } from "@/components/ui";

type Loan = FunctionReturnType<typeof api.loans.myRequests>[number];

export function MyRequests() {
  const loans = useQuery(api.loans.myRequests);
  return <LoanList loans={loans} empty="You haven't asked to borrow anything yet." perspective="borrower" />;
}

export function Incoming() {
  const loans = useQuery(api.loans.incoming);
  return <LoanList loans={loans} empty="Nobody has asked to borrow your tools yet." perspective="owner" />;
}

export function LoanList({ loans, empty, perspective }: { loans: Loan[] | undefined; empty: string; perspective: "owner" | "borrower" | "admin" }) {
  if (loans === undefined) return <Loading />;
  if (loans.length === 0) return <Empty>{empty}</Empty>;
  return (
    <ul className="space-y-3">
      {loans.map((l) => (
        <LoanCard key={l._id} loan={l} perspective={perspective} />
      ))}
    </ul>
  );
}

function LoanCard({ loan, perspective }: { loan: Loan; perspective: "owner" | "borrower" | "admin" }) {
  const decide = useMutation(api.loans.decide);
  const cancel = useMutation(api.loans.cancel);
  const markReturned = useMutation(api.loans.markReturned);
  const action = useAction();

  const who =
    perspective === "owner" ? (
      <>Requested by {loan.borrowerFirstName}</>
    ) : perspective === "borrower" ? (
      <>
        Lent by {loan.ownerFirstName} {loan.ownerTrusted && <TrustedBadge />}
      </>
    ) : (
      <>
        {loan.borrowerFirstName} borrows from {loan.ownerFirstName}
      </>
    );

  return (
    <li className="card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-medium">{loan.toolName}</p>
          <p className="text-sm text-zinc-500">
            {formatDay(loan.startDate)} → {formatDay(loan.endDate)} · <span className="inline-flex items-center gap-1">{who}</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          {loan.overdue && <StatusBadge status="overdue" />}
          <StatusBadge status={loan.status} />
        </div>
      </div>

      {loan.activity.length > 0 && (
        <ul className="mt-3 space-y-1 border-t border-black/5 pt-3 text-xs text-zinc-500" aria-label="Automation activity">
          {loan.activity.slice(0, 3).map((a, i) => (
            <li key={i}>
              {a.kind === "reminder" ? "⏰" : "✉️"} {a.label} — {stateLabel(a.state)} {timeAgo(a.at)}
            </li>
          ))}
        </ul>
      )}

      <ErrorText error={action.error} />
      <div className="mt-3 flex flex-wrap gap-2">
        {loan.isOwner && loan.status === "requested" && (
          <>
            <button className="btn bg-brand-600 text-white hover:bg-brand-700" disabled={action.busy} onClick={() => action.run(() => decide({ loanId: loan._id, approve: true }))}>
              Approve
            </button>
            <button className="btn text-rose-700 hover:bg-rose-50" disabled={action.busy} onClick={() => action.run(() => decide({ loanId: loan._id, approve: false }))}>
              Decline
            </button>
          </>
        )}
        {(loan.isOwner || perspective === "admin") && loan.status === "approved" && (
          <button className="btn bg-sky-600 text-white hover:bg-sky-700" disabled={action.busy} onClick={() => action.run(() => markReturned({ loanId: loan._id }))}>
            Mark as returned
          </button>
        )}
        {loan.isBorrower && loan.status === "requested" && (
          <button className="btn hover:bg-zinc-100" disabled={action.busy} onClick={() => action.run(() => cancel({ loanId: loan._id }))}>
            Cancel request
          </button>
        )}
      </div>
    </li>
  );
}

function stateLabel(state: string) {
  switch (state) {
    case "delivered":
    case "sent":
      return "sent";
    case "pending":
      return "queued";
    case "skipped":
      return "skipped (automation off)";
    default:
      return state;
  }
}
