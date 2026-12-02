"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { timeAgo } from "@/lib/labels";
import { ErrorText, Loading, useAction } from "@/components/ui";
import { LoanList } from "./Loans";

export function Admin() {
  const users = useQuery(api.users.list);
  const loans = useQuery(api.loans.all);
  const health = useQuery(api.automation.status);
  const setTrusted = useMutation(api.users.setTrustedLender);
  const action = useAction();

  return (
    <div className="space-y-8">
      <section>
        <h2 className="mb-3 font-semibold">Automation health</h2>
        {health === undefined ? (
          <Loading />
        ) : (
          <div className="card p-4 text-sm">
            <p>
              Notifications queued: <b>{health.pendingNotifications}</b> · failed after all retries:{" "}
              <b className={health.failedNotifications.length ? "text-rose-700" : ""}>{health.failedNotifications.length}</b> · n8n workflow errors:{" "}
              <b className={health.workflowErrors.length ? "text-rose-700" : ""}>{health.workflowErrors.length}</b>
            </p>
            {[...health.failedNotifications.map((f) => ({ id: f._id, at: f.at, text: `Notification "${f.loanStatus}" failed after ${f.attempts} attempts: ${f.lastError ?? "unknown error"}` })),
              ...health.workflowErrors.map((e) => ({ id: e._id, at: e.at, text: `${e.workflow}${e.node ? ` › ${e.node}` : ""}: ${e.message}` }))]
              .sort((a, b) => b.at - a.at)
              .slice(0, 10)
              .map((x) => (
                <p key={x.id} className="mt-2 text-xs text-rose-700">
                  {timeAgo(x.at)} — {x.text}
                </p>
              ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 font-semibold">Members</h2>
        <ErrorText error={action.error} />
        {users === undefined ? (
          <Loading />
        ) : (
          <div className="card divide-y divide-black/5">
            {users.map((u) => (
              <div key={u._id} className="flex items-center justify-between gap-3 p-3 text-sm">
                <div>
                  <p className="font-medium">
                    {u.name} {u.role === "admin" && <span className="ml-1 rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] uppercase text-white">admin</span>}
                  </p>
                  <p className="text-zinc-500">{u.email}</p>
                </div>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={u.trustedLender}
                    disabled={action.busy}
                    onChange={(e) => action.run(() => setTrusted({ userId: u._id, trusted: e.target.checked }))}
                    className="size-4 accent-amber-500"
                  />
                  Trusted Lender
                </label>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 font-semibold">All loans</h2>
        <LoanList loans={loans} empty="No loans yet." perspective="admin" />
      </section>
    </div>
  );
}
