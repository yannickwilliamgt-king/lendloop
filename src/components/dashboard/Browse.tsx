"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { CATEGORIES, CATEGORY_ICON, CATEGORY_LABEL, CONDITION_LABEL, type Category } from "@/lib/labels";
import { Empty, ErrorText, Loading, Modal, StatusBadge, TrustedBadge, useAction } from "@/components/ui";

const today = () => new Date().toISOString().slice(0, 10);

export function Browse({ isAdmin }: { isAdmin: boolean }) {
  const [category, setCategory] = useState<Category | undefined>();
  const tools = useQuery(api.tools.list, { category });
  const [borrowing, setBorrowing] = useState<{ id: Id<"tools">; name: string } | null>(null);
  const remove = useMutation(api.tools.remove);
  const action = useAction();

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter by category">
        <FilterChip active={!category} onClick={() => setCategory(undefined)}>
          All
        </FilterChip>
        {CATEGORIES.map((c) => (
          <FilterChip key={c} active={category === c} onClick={() => setCategory(c)}>
            {CATEGORY_ICON[c]} {CATEGORY_LABEL[c]}
          </FilterChip>
        ))}
      </div>
      <ErrorText error={action.error} />

      {tools === undefined ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>No tools in this category yet.</Empty>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {tools.map((t) => (
            <li key={t._id} className="card flex flex-col p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-medium">{t.name}</p>
                  <p className="text-sm text-zinc-500">
                    {CATEGORY_ICON[t.category]} {CATEGORY_LABEL[t.category]} · {CONDITION_LABEL[t.condition]}
                  </p>
                </div>
                <StatusBadge status={t.status === "on_loan" ? "on loan" : "available"} />
              </div>
              {t.description && <p className="mt-2 line-clamp-2 text-sm text-zinc-600">{t.description}</p>}
              <div className="mt-3 flex items-center gap-2 text-sm text-zinc-500">
                <span>Lent by {t.isMine ? "you" : t.ownerFirstName}</span>
                {t.ownerTrusted && <TrustedBadge />}
              </div>
              <div className="mt-4 flex gap-2">
                {!t.isMine && (
                  <button className="btn bg-brand-600 text-white hover:bg-brand-700" onClick={() => setBorrowing({ id: t._id, name: t.name })}>
                    Request to borrow
                  </button>
                )}
                {isAdmin && (
                  <button
                    className="btn text-rose-700 hover:bg-rose-50"
                    disabled={action.busy}
                    onClick={() => {
                      if (confirm(`Remove "${t.name}" from LendLoop? Pending requests will be declined.`))
                        void action.run(() => remove({ toolId: t._id }));
                    }}
                  >
                    Remove (admin)
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {borrowing && <BorrowDialog tool={borrowing} onClose={() => setBorrowing(null)} />}
    </div>
  );
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full px-3 py-1.5 text-sm ring-1 ring-inset transition ${active ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-zinc-700 ring-black/10 hover:bg-zinc-50"}`}
    >
      {children}
    </button>
  );
}

function BorrowDialog({ tool, onClose }: { tool: { id: Id<"tools">; name: string }; onClose: () => void }) {
  const request = useMutation(api.loans.request);
  const [startDate, setStart] = useState(today());
  const [endDate, setEnd] = useState(today());
  const action = useAction();
  const [done, setDone] = useState(false);

  return (
    <Modal title={`Borrow “${tool.name}”`} onClose={onClose}>
      {done ? (
        <div>
          <p className="text-sm text-zinc-600">Request sent! The owner will be notified and you&apos;ll get an answer in “My requests”.</p>
          <button className="btn mt-4 bg-brand-600 text-white" onClick={onClose}>
            Close
          </button>
        </div>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (await action.run(() => request({ toolId: tool.id, startDate, endDate }))) setDone(true);
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm">
              From
              <input type="date" className="field mt-1" min={today()} value={startDate} onChange={(e) => setStart(e.target.value)} required />
            </label>
            <label className="text-sm">
              Until
              <input type="date" className="field mt-1" min={startDate} value={endDate} onChange={(e) => setEnd(e.target.value)} required />
            </label>
          </div>
          <p className="mt-2 text-xs text-zinc-500">Up to 30 days. Dates are in UTC.</p>
          <ErrorText error={action.error} />
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className="btn hover:bg-zinc-100" onClick={onClose}>
              Cancel
            </button>
            <button className="btn bg-brand-600 text-white hover:bg-brand-700" disabled={action.busy}>
              {action.busy ? "Sending…" : "Send request"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
