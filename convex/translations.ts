import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import { locale } from "./schema";

/**
 * Automatic translation of listings with the DeepL API.
 *
 *  - Translations are made on demand (when someone reads a listing in another language)
 *    and cached in the `translations` table: each listing is translated once per language.
 *  - Only signed-in users can trigger a translation, in batches of at most 25 listings,
 *    so anonymous traffic cannot burn the monthly quota.
 *  - Only the tool's name and description are sent to DeepL: never who owns it.
 *  - Without DEEPL_API_KEY the feature is off and listings are shown as written.
 */

export const MAX_BATCH = 25;
const DEEPL_TARGET: Record<(typeof locale)["type"], string> = { en: "EN-US", fr: "FR", es: "ES" };

export type ToolTranslation = { name: string; description: string; from: string } | null;

/**
 * What to show for one tool in one language:
 *  - `translation`: the cached translation, or null (none yet, or already in that language)
 *  - `pending`:     true when no cache row exists yet, so the client may ask for one
 */
export async function translationFor(ctx: QueryCtx, tool: Doc<"tools">, lang: (typeof locale)["type"] | undefined) {
  if (!lang) return { translation: null as ToolTranslation, pending: false };
  const row = await ctx.db
    .query("translations")
    .withIndex("by_tool_lang", (q) => q.eq("toolId", tool._id).eq("lang", lang))
    .unique();
  if (!row) return { translation: null as ToolTranslation, pending: true };
  if (row.same) return { translation: null as ToolTranslation, pending: false };
  return { translation: { name: row.name, description: row.description, from: row.sourceLang } as ToolTranslation, pending: false };
}

/** Tools among `toolIds` that have no cached translation in `lang` yet. */
export const missing = internalQuery({
  args: { toolIds: v.array(v.id("tools")), lang: locale },
  handler: async (ctx, { toolIds, lang }) => {
    const out: { _id: Id<"tools">; name: string; description: string }[] = [];
    for (const id of toolIds) {
      const tool = await ctx.db.get(id);
      if (!tool || tool.removed) continue;
      const cached = await ctx.db
        .query("translations")
        .withIndex("by_tool_lang", (q) => q.eq("toolId", id).eq("lang", lang))
        .unique();
      if (!cached) out.push({ _id: tool._id, name: tool.name, description: tool.description });
    }
    return out;
  },
});

/** Stores results, skipping any tool edited while DeepL was working (its text changed). */
export const save = internalMutation({
  args: {
    lang: locale,
    rows: v.array(
      v.object({
        toolId: v.id("tools"),
        originalName: v.string(),
        originalDescription: v.string(),
        sourceLang: v.string(),
        name: v.string(),
        description: v.string(),
      }),
    ),
  },
  handler: async (ctx, { lang, rows }) => {
    let saved = 0;
    for (const r of rows) {
      const tool = await ctx.db.get(r.toolId);
      if (!tool || tool.name !== r.originalName || tool.description !== r.originalDescription) continue;
      const exists = await ctx.db
        .query("translations")
        .withIndex("by_tool_lang", (q) => q.eq("toolId", r.toolId).eq("lang", lang))
        .unique();
      if (exists) continue; // another reader got there first
      const same = r.sourceLang.slice(0, 2).toLowerCase() === lang;
      await ctx.db.insert("translations", {
        toolId: r.toolId,
        lang,
        sourceLang: r.sourceLang,
        same,
        name: same ? "" : r.name,
        description: same ? "" : r.description,
      });
      saved++;
    }
    return saved;
  },
});

/**
 * Operator tool: empties the translation cache (e.g. after changing provider or fixing
 * detection). Listings are translated again on their next read.
 * `npx convex run translations:clearAll`
 */
export const clearAll = internalMutation({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("translations").collect();
    for (const row of rows) await ctx.db.delete(row._id);
    return rows.length;
  },
});

type DeepLResponse ={ translations: { detected_source_language: string; text: string }[] };

async function deepl(texts: string[], target: string, key: string): Promise<DeepLResponse> {
  // Free keys end with ":fx" and use a different host.
  const host = key.endsWith(":fx") ? "https://api-free.deepl.com" : "https://api.deepl.com";
  const res = await fetch(`${host}/v2/translate`, {
    method: "POST",
    headers: { Authorization: `DeepL-Auth-Key ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ text: texts, target_lang: target }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`DeepL answered HTTP ${res.status}`); // 456 = monthly quota reached
  return (await res.json()) as DeepLResponse;
}

/**
 * Called by the UI with the listings it is about to show. Translates those that have no
 * cached translation yet; the reactive queries then pick up the new rows by themselves.
 */
export const ensure = action({
  args: { toolIds: v.array(v.id("tools")), lang: locale },
  handler: async (ctx, { toolIds, lang }): Promise<{ status: "disabled" | "done" | "error"; translated: number }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return { status: "disabled", translated: 0 }; // anonymous visitors never spend quota
    const key = process.env.DEEPL_API_KEY;
    if (!key) return { status: "disabled", translated: 0 };

    const todo = await ctx.runQuery(internal.translations.missing, { toolIds: toolIds.slice(0, MAX_BATCH), lang });
    if (todo.length === 0) return { status: "done", translated: 0 };

    // One request for the whole batch: [name1, desc1, name2, desc2, …]. Empty descriptions stay empty.
    const texts = todo.flatMap((t) => [t.name, t.description || " "]);
    let result: DeepLResponse;
    try {
      result = await deepl(texts, DEEPL_TARGET[lang], key);
    } catch (e) {
      console.warn(`Translation to ${lang} failed: ${e instanceof Error ? e.message : String(e)}`);
      return { status: "error", translated: 0 }; // the UI keeps showing the original text
    }
    const rows = todo.map((t, i) => {
      const name = result.translations[2 * i];
      const desc = result.translations[2 * i + 1];
      return {
        toolId: t._id,
        originalName: t.name,
        originalDescription: t.description,
        // Short names fool language detection ("Pasta maker" → Dutch): trust the longer description when there is one.
        sourceLang: (t.description ? desc?.detected_source_language : undefined) ?? name?.detected_source_language ?? "?",
        name: name?.text ?? t.name,
        description: t.description ? (desc?.text ?? t.description) : "",
      };
    });
    const translated = await ctx.runMutation(internal.translations.save, { lang, rows });
    return { status: "done", translated };
  },
});
