"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../convex/_generated/api";
import { formatDay, timeAgo, useI18n } from "@/i18n/I18nProvider";
import { Empty, ErrorText, Loading, StatusBadge, TrustedBadge, useAction } from "@/components/ui";

type Loan = FunctionReturnType<typeof api.loans.myRequests>[number];

export function MyRequests() {
  const { t } = useI18n();
  const loans = useQuery(api.loans.myRequests);
  return <LoanList loans={loans} empty={t.loans.emptyMine} perspective="borrower" />;
}

export function Incoming() {
  const { t } = useI18n();
  const loans = useQuery(api.loans.incoming);
  return <LoanList loans={loans} empty={t.loans.emptyIncoming} perspective="owner" />;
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
  const { t, tag } = useI18n();
  const decide = useMutation(api.loans.decide);
  const cancel = useMutation(api.loans.cancel);
  const markReturned = useMutation(api.loans.markReturned);
  const action = useAction();

  const who =
    perspective === "owner" ? (
      <>{t.loans.requestedBy(loan.borrowerFirstName)}</>
    ) : perspective === "borrower" ? (
      <>
        {t.loans.lentBy(loan.ownerFirstName)} {loan.ownerTrusted && <TrustedBadge />}
      </>
    ) : (
      <>{t.loans.borrowsFrom(loan.borrowerFirstName, loan.ownerFirstName)}</>
    );

  const stateLabel = (state: string) => {
    const s = t.loans.activityState;
    if (state === "delivered" || state === "sent") return s.sent;
    if (state === "pending") return s.queued;
    if (state === "skipped") return s.skipped;
    return s.failed;
  };

  return (
    <li className="card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-medium">{loan.toolName}</p>
          <p className="text-sm text-zinc-500">
            {formatDay(loan.startDate, tag)} → {formatDay(loan.endDate, tag)} · <span className="inline-flex items-center gap-1">{who}</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          {loan.overdue && <StatusBadge status="overdue" />}
          <StatusBadge status={loan.status} />
        </div>
      </div>

      {loan.activity.length > 0 && (
        <ul className="mt-3 space-y-1 border-t border-black/5 pt-3 text-xs text-zinc-500" aria-label={t.loans.activityLabel}>
          {loan.activity.slice(0, 3).map((a, i) => (
            <li key={i}>
              {a.kind === "reminder" ? "⏰" : "✉️"} {a.kind === "reminder" ? t.loans.reminder : t.loans.notification(t.status[a.loanStatus ?? "requested"])} —{" "}
              {stateLabel(a.state)} {timeAgo(a.at, tag)}
            </li>
          ))}
        </ul>
      )}

      <ErrorText error={action.error} />
      <div className="mt-3 flex flex-wrap gap-2">
        {loan.isOwner && loan.status === "requested" && (
          <>
            <button className="btn bg-brand-600 text-white hover:bg-brand-700" disabled={action.busy} onClick={() => action.run(() => decide({ loanId: loan._id, approve: true }))}>
              {t.loans.approve}
            </button>
            <button className="btn text-rose-700 hover:bg-rose-50" disabled={action.busy} onClick={() => action.run(() => decide({ loanId: loan._id, approve: false }))}>
              {t.loans.decline}
            </button>
          </>
        )}
        {(loan.isOwner || perspective === "admin") && loan.status === "approved" && (
          <button className="btn bg-sky-600 text-white hover:bg-sky-700" disabled={action.busy} onClick={() => action.run(() => markReturned({ loanId: loan._id }))}>
            {t.loans.markReturned}
          </button>
        )}
        {loan.isBorrower && loan.status === "requested" && (
          <button className="btn hover:bg-zinc-100" disabled={action.busy} onClick={() => action.run(() => cancel({ loanId: loan._id }))}>
            {t.loans.cancelRequest}
          </button>
        )}
      </div>
    </li>
  );
}
