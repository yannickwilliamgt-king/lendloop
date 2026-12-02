"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Doc } from "../../../convex/_generated/dataModel";
import { CATEGORIES, CATEGORY_ICON, CONDITIONS, type Category, type Condition } from "@/lib/labels";
import { useI18n } from "@/i18n/I18nProvider";
import { Empty, ErrorText, Loading, Modal, StatusBadge, useAction } from "@/components/ui";

type Draft = { name: string; category: Category; condition: Condition; description: string };
const EMPTY: Draft = { name: "", category: "power_tools", condition: "good", description: "" };

export function Listings() {
  const { t } = useI18n();
  const tools = useQuery(api.tools.myListings);
  const remove = useMutation(api.tools.remove);
  const [editing, setEditing] = useState<Doc<"tools"> | "new" | null>(null);
  const action = useAction();

  return (
    <div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-sm text-zinc-500">{t.listings.intro}</p>
        <button className="btn bg-brand-600 text-white hover:bg-brand-700" onClick={() => setEditing("new")}>
          {t.listings.add}
        </button>
      </div>
      <ErrorText error={action.error} />
      {tools === undefined ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>{t.listings.empty}</Empty>
      ) : (
        <ul className="space-y-3">
          {tools.map((tool) => (
            <li key={tool._id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-lg bg-brand-50 text-xl" aria-hidden>
                  {CATEGORY_ICON[tool.category]}
                </span>
                <div>
                  <p className="font-medium">{tool.name}</p>
                  <p className="text-sm text-zinc-500">
                    {t.categories[tool.category]} · {t.conditions[tool.condition]}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={tool.status} />
                <button className="btn hover:bg-zinc-100" onClick={() => setEditing(tool)}>
                  {t.listings.edit}
                </button>
                <button
                  className="btn text-rose-700 hover:bg-rose-50"
                  disabled={action.busy}
                  onClick={() => {
                    if (confirm(t.listings.confirmDelete(tool.name))) void action.run(() => remove({ toolId: tool._id }));
                  }}
                >
                  {t.listings.delete}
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
  const { t } = useI18n();
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const [draft, setDraft] = useState<Draft>(
    tool ? { name: tool.name, category: tool.category, condition: tool.condition, description: tool.description } : EMPTY,
  );
  const action = useAction();
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  return (
    <Modal title={tool ? t.listings.editTitle : t.listings.newTitle} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await action.run(() => (tool ? update({ toolId: tool._id, ...draft }) : create(draft)));
          if (ok) onClose();
        }}
      >
        <label className="block text-sm">
          {t.listings.name}
          <input className="field mt-1" value={draft.name} onChange={(e) => set("name", e.target.value)} maxLength={80} required placeholder={t.listings.namePlaceholder} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm">
            {t.listings.category}
            <select className="field mt-1" value={draft.category} onChange={(e) => set("category", e.target.value as Category)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t.categories[c]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            {t.listings.condition}
            <select className="field mt-1" value={draft.condition} onChange={(e) => set("condition", e.target.value as Condition)}>
              {CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {t.conditions[c]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="block text-sm">
          {t.listings.description}
          <textarea
            className="field mt-1"
            rows={3}
            maxLength={500}
            value={draft.description}
            onChange={(e) => set("description", e.target.value)}
            placeholder={t.listings.descriptionPlaceholder}
          />
        </label>
        <ErrorText error={action.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn hover:bg-zinc-100" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button className="btn bg-brand-600 text-white hover:bg-brand-700" disabled={action.busy}>
            {tool ? t.common.save : t.listings.submitNew}
          </button>
        </div>
      </form>
    </Modal>
  );
}
