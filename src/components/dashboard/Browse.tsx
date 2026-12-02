"use client";

import { useAction as useConvexAction, useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { CATEGORIES, CATEGORY_ICON, type Category } from "@/lib/labels";
import { useI18n } from "@/i18n/I18nProvider";
import { Empty, ErrorText, Loading, Modal, StatusBadge, TrustedBadge, useAction } from "@/components/ui";

const today = () => new Date().toISOString().slice(0, 10);

export function Browse({ isAdmin }: { isAdmin: boolean }) {
  const { t, locale, tag } = useI18n();
  const [category, setCategory] = useState<Category | undefined>();
  const tools = useQuery(api.tools.list, { category, lang: locale });
  const [showOriginal, setShowOriginal] = useState<Set<string>>(new Set());
  const translating = useAutoTranslate(tools, locale);
  const languageName = (code: string) => {
    try {
      return new Intl.DisplayNames(tag, { type: "language" }).of(code.slice(0, 2).toLowerCase()) ?? code;
    } catch {
      return code;
    }
  };
  const toggleOriginal = (id: string) =>
    setShowOriginal((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const [borrowing, setBorrowing] = useState<{ id: Id<"tools">; name: string } | null>(null);
  const remove = useMutation(api.tools.remove);
  const action = useAction();

  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label={t.browse.filterLabel}>
        <FilterChip active={!category} onClick={() => setCategory(undefined)}>
          {t.browse.all}
        </FilterChip>
        {CATEGORIES.map((c) => (
          <FilterChip key={c} active={category === c} onClick={() => setCategory(c)}>
            {CATEGORY_ICON[c]} {t.categories[c]}
          </FilterChip>
        ))}
      </div>
      <ErrorText error={action.error} />

      {tools === undefined ? (
        <Loading />
      ) : tools.length === 0 ? (
        <Empty>{t.browse.empty}</Empty>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {tools.map((tool) => {
            const tr = tool.translation && !showOriginal.has(tool._id) ? tool.translation : null;
            const name = tr?.name ?? tool.name;
            const description = tr ? tr.description : tool.description;
            return (
            <li key={tool._id} className="card flex flex-col p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-medium" lang={tr ? locale : undefined}>{name}</p>
                  <p className="text-sm text-zinc-500">
                    {CATEGORY_ICON[tool.category]} {t.categories[tool.category]} · {t.conditions[tool.condition]}
                  </p>
                </div>
                <StatusBadge status={tool.status} />
              </div>
              {description && (
                <p className="mt-2 line-clamp-2 text-sm text-zinc-600" lang={tr ? locale : undefined}>
                  {description}
                </p>
              )}
              {tool.translation && (
                <p className="mt-1 text-xs text-zinc-400">
                  {t.browse.translatedFrom(languageName(tool.translation.from))} ·{" "}
                  <button className="underline hover:text-zinc-600" onClick={() => toggleOriginal(tool._id)}>
                    {showOriginal.has(tool._id) ? t.browse.showTranslation : t.browse.showOriginal}
                  </button>
                </p>
              )}
              {tool.translationPending && translating.has(tool._id) && <p className="mt-1 text-xs text-zinc-400">{t.browse.translating}</p>}
              <div className="mt-3 flex items-center gap-2 text-sm text-zinc-500">
                <span>{t.browse.lentBy(tool.isMine ? t.browse.you : tool.ownerFirstName)}</span>
                {tool.ownerTrusted && <TrustedBadge />}
              </div>
              <div className="mt-4 flex gap-2">
                {!tool.isMine && (
                  <button className="btn bg-brand-600 text-white hover:bg-brand-700" onClick={() => setBorrowing({ id: tool._id, name: tool.name })}>
                    {t.browse.requestToBorrow}
                  </button>
                )}
                {isAdmin && (
                  <button
                    className="btn text-rose-700 hover:bg-rose-50"
                    disabled={action.busy}
                    onClick={() => {
                      if (confirm(t.browse.confirmRemove(tool.name))) void action.run(() => remove({ toolId: tool._id }));
                    }}
                  >
                    {t.browse.removeAdmin}
                  </button>
                )}
              </div>
            </li>
            );
          })}
        </ul>
      )}

      {borrowing && <BorrowDialog tool={borrowing} onClose={() => setBorrowing(null)} />}
    </div>
  );
}

/**
 * Asks Convex to translate the listings shown that have no translation in the reader's
 * language yet. Each tool is asked once per language and session; results arrive through
 * the reactive query. If translation is off or fails, the original text simply stays.
 */
function useAutoTranslate(tools: { _id: Id<"tools">; translationPending: boolean }[] | undefined, locale: "en" | "fr" | "es") {
  const ensure = useConvexAction(api.translations.ensure);
  const asked = useRef(new Set<string>());
  const [inFlight, setInFlight] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!tools) return;
    const ids = tools.filter((x) => x.translationPending && !asked.current.has(`${locale}:${x._id}`)).map((x) => x._id);
    if (ids.length === 0) return;
    ids.forEach((id) => asked.current.add(`${locale}:${id}`));
    for (let i = 0; i < ids.length; i += 25) {
      const batch = ids.slice(i, i + 25);
      setInFlight((prev) => new Set([...prev, ...batch]));
      void ensure({ toolIds: batch, lang: locale })
        .catch(() => {})
        .finally(() => setInFlight((prev) => new Set([...prev].filter((id) => !batch.includes(id as Id<"tools">)))));
    }
  }, [tools, locale, ensure]);
  return inFlight;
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
  const { t } = useI18n();
  const request = useMutation(api.loans.request);
  const [startDate, setStart] = useState(today());
  const [endDate, setEnd] = useState(today());
  const action = useAction();
  const [done, setDone] = useState(false);

  return (
    <Modal title={t.borrow.title(tool.name)} onClose={onClose}>
      {done ? (
        <div>
          <p className="text-sm text-zinc-600">{t.borrow.sent}</p>
          <button className="btn mt-4 bg-brand-600 text-white" onClick={onClose}>
            {t.common.close}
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
              {t.borrow.from}
              <input type="date" className="field mt-1" min={today()} value={startDate} onChange={(e) => setStart(e.target.value)} required />
            </label>
            <label className="text-sm">
              {t.borrow.until}
              <input type="date" className="field mt-1" min={startDate} value={endDate} onChange={(e) => setEnd(e.target.value)} required />
            </label>
          </div>
          <p className="mt-2 text-xs text-zinc-500">{t.borrow.hint}</p>
          <ErrorText error={action.error} />
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className="btn hover:bg-zinc-100" onClick={onClose}>
              {t.common.cancel}
            </button>
            <button className="btn bg-brand-600 text-white hover:bg-brand-700" disabled={action.busy}>
              {action.busy ? t.borrow.sending : t.borrow.send}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
