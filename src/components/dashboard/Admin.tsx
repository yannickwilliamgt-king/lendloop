"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { timeAgo, useI18n } from "@/i18n/I18nProvider";
import { ErrorText, Loading, useAction } from "@/components/ui";
import { LoanList } from "./Loans";

export function Admin() {
  const { t, tag } = useI18n();
  const users = useQuery(api.users.list);
  const loans = useQuery(api.loans.all);
  const health = useQuery(api.automation.status);
  const setTrusted = useMutation(api.users.setTrustedLender);
  const action = useAction();

  return (
    <div className="space-y-8">
      <section>
        <h2 className="mb-3 font-semibold">{t.admin.health}</h2>
        {health === undefined ? (
          <Loading />
        ) : (
          <div className="card p-4 text-sm">
            <p>
              {t.admin.queued}: <b>{health.pendingNotifications}</b> · {t.admin.failed}:{" "}
              <b className={health.failedNotifications.length ? "text-rose-700" : ""}>{health.failedNotifications.length}</b> · {t.admin.workflowErrors}:{" "}
              <b className={health.workflowErrors.length ? "text-rose-700" : ""}>{health.workflowErrors.length}</b>
            </p>
            {[
              ...health.failedNotifications.map((f) => ({
                id: f._id,
                at: f.at,
                text: t.admin.failedNotification(t.status[f.loanStatus], f.attempts, f.lastError ?? t.admin.unknownError),
              })),
              ...health.workflowErrors.map((e) => ({ id: e._id, at: e.at, text: `${e.workflow}${e.node ? ` › ${e.node}` : ""}: ${e.message}` })),
            ]
              .sort((a, b) => b.at - a.at)
              .slice(0, 10)
              .map((x) => (
                <p key={x.id} className="mt-2 text-xs text-rose-700">
                  {timeAgo(x.at, tag)} — {x.text}
                </p>
              ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 font-semibold">{t.admin.members}</h2>
        <ErrorText error={action.error} />
        {users === undefined ? (
          <Loading />
        ) : (
          <div className="card divide-y divide-black/5">
            {users.map((u) => (
              <div key={u._id} className="flex items-center justify-between gap-3 p-3 text-sm">
                <div>
                  <p className="font-medium">
                    {u.name}{" "}
                    {u.role === "admin" && <span className="ml-1 rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] uppercase text-white">{t.admin.adminTag}</span>}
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
                  {t.admin.trustedLender}
                </label>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 font-semibold">{t.admin.allLoans}</h2>
        <LoanList loans={loans} empty={t.admin.noLoans} perspective="admin" />
      </section>
    </div>
  );
}
