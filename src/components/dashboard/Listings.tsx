"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Doc } from "../../../convex/_generated/dataModel";
import {
  CATEGORIES,
  CATEGORY_ICON,
  CATEGORY_LABEL,
  CONDITIONS,
  CONDITION_LABEL,
  type Category,
  type Condition,
} from "@/lib/labels";
import { Empty, ErrorText, Loading, Modal, StatusBadge, useAction } from "@/components/ui";

type Draft = { name: string; category: Category; condition: Condition; description: string };
const EMPTY: Draft = { name: "", category: "power_tools", condition: "good", description: "" };

export function Listings() {
  const tools = useQuery(api.tools.myListings);
  const remove = useMutation(api.tools.remove);
  const [editing, setEditing] = useState<Doc<"tools"> | "new" | null>(null);
  const action = useAction();

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-zinc-500">Tools you lend to the neighborhood.</p>
        <button className="btn bg-brand-600 text-white hover:bg-brand-700" onClick={() => setEditing("new")}>
          + List a tool
        </button>
      </div>
      <ErrorText error={action.error} />
      {tools === undefined ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>You haven&apos;t listed anything yet.</Empty>
      ) : (
        <ul className="space-y-3">
          {tools.map((t) => (
            <li key={t._id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-lg bg-brand-50 text-xl" aria-hidden>
                  {CATEGORY_ICON[t.category]}
                </span>
                <div>
                  <p className="font-medium">{t.name}</p>
                  <p className="text-sm text-zinc-500">
                    {CATEGORY_LABEL[t.category]} · {CONDITION_LABEL[t.condition]}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={t.status === "on_loan" ? "on loan" : "available"} />
                <button className="btn hover:bg-zinc-100" onClick={() => setEditing(t)}>
                  Edit
                </button>
                <button
                  className="btn text-rose-700 hover:bg-rose-50"
                  disabled={action.busy}
                  onClick={() => {
                    if (confirm(`Delete "${t.name}"?`)) void action.run(() => remove({ toolId: t._id }));
                  }}
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {editing && <ToolForm tool={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ToolForm({ tool, onClose }: { tool: Doc<"tools"> | null; onClose: () => void }) {
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const [draft, setDraft] = useState<Draft>(
    tool ? { name: tool.name, category: tool.category, condition: tool.condition, description: tool.description } : EMPTY,
  );
  const action = useAction();
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  return (
    <Modal title={tool ? "Edit listing" : "List a tool"} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await action.run(() => (tool ? update({ toolId: tool._id, ...draft }) : create(draft)));
          if (ok) onClose();
        }}
      >
        <label className="block text-sm">
          Name
          <input className="field mt-1" value={draft.name} onChange={(e) => set("name", e.target.value)} maxLength={80} required placeholder="Cordless drill" />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm">
            Category
            <select className="field mt-1" value={draft.category} onChange={(e) => set("category", e.target.value as Category)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABEL[c]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Condition
            <select className="field mt-1" value={draft.condition} onChange={(e) => set("condition", e.target.value as Condition)}>
              {CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {CONDITION_LABEL[c]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="block text-sm">
          Short description
          <textarea className="field mt-1" rows={3} maxLength={500} value={draft.description} onChange={(e) => set("description", e.target.value)} placeholder="18V, two batteries, comes with a drill bit set." />
        </label>
        <ErrorText error={action.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn hover:bg-zinc-100" onClick={onClose}>
            Cancel
          </button>
          <button className="btn bg-brand-600 text-white hover:bg-brand-700" disabled={action.busy}>
            {tool ? "Save" : "List tool"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
