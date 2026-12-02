import { v } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { forbidden, invalid, notFound, requireUser } from "./lib/auth";
import { enqueueLoanEvent } from "./outbox";
import { category, condition, locale } from "./schema";
import { translationFor } from "./translations";

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "Neighbor";

function cleanText(value: string, field: "name" | "description", max: number, min = 1): string {
  const s = value.trim();
  if (s.length < min || s.length > max) {
    const label = field === "name" ? "Name" : "Description";
    invalid("invalid.length", `${label} must be between ${min} and ${max} characters.`, { field, min, max });
  }
  return s;
}

/**
 * Public page: name and category only. No owner, no condition, no description.
 * The name is shown in the visitor's language when a translation is already cached
 * (anonymous visitors never trigger a new translation).
 */
export const listPublic = query({
  args: { lang: v.optional(locale) },
  handler: async (ctx, args) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_removed_category", (q) => q.eq("removed", false))
      .collect();
    const available = tools.filter((t) => !t.onLoan);
    return Promise.all(
      available.map(async (t) => {
        const { translation } = await translationFor(ctx, t, args.lang);
        return { _id: t._id, name: translation?.name ?? t.name, category: t.category };
      }),
    );
  },
});

/** Signed-in catalogue with availability, filterable by category. */
export const list = query({
  args: { category: v.optional(category), lang: v.optional(locale) },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_removed_category", (q) =>
        args.category ? q.eq("removed", false).eq("category", args.category) : q.eq("removed", false),
      )
      .collect();
    const owners = new Map<Id<"users">, Doc<"users"> | null>();
    for (const t of tools) if (!owners.has(t.ownerId)) owners.set(t.ownerId, await ctx.db.get(t.ownerId));
    return Promise.all(tools.map(async (t) => {
      const owner = owners.get(t.ownerId);
      // Your own listings are shown as you wrote them.
      const { translation, pending } = t.ownerId === me._id ? { translation: null, pending: false } : await translationFor(ctx, t, args.lang);
      return {
        _id: t._id,
        name: t.name,
        category: t.category,
        condition: t.condition,
        description: t.description,
        status: t.onLoan ? ("on_loan" as const) : ("available" as const),
        isMine: t.ownerId === me._id,
        ownerFirstName: owner ? firstName(owner.name) : "Neighbor",
        ownerTrusted: owner?.trustedLender ?? false,
        translation,
        translationPending: pending,
      };
    }));
  },
});

export const myListings = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const tools = await ctx.db.query("tools").withIndex("by_owner", (q) => q.eq("ownerId", me._id)).collect();
    return tools
      .filter((t) => !t.removed)
      .map((t) => ({ ...t, status: t.onLoan ? ("on_loan" as const) : ("available" as const) }));
  },
});

export const create = mutation({
  args: { name: v.string(), category, condition, description: v.string() },
  handler: async (ctx, args) => {
    const me = await requireUser(ctx);
    return await ctx.db.insert("tools", {
      ownerId: me._id,
      name: cleanText(args.name, "name", 80, 2),
      category: args.category,
      condition: args.condition,
      description: cleanText(args.description, "description", 500, 0),
      onLoan: false,
      removed: false,
    });
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), name: v.string(), category, condition, description: v.string() },
  handler: async (ctx, { toolId, ...args }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.removed) notFound("Tool");
    // Users edit only their own listings. Admins moderate by removing, not by rewriting.
    if (tool.ownerId !== me._id) forbidden("forbidden.editOwn", "You can only edit your own listings.");
    // The text changes: cached translations are now wrong.
    const cached = await ctx.db.query("translations").withIndex("by_tool", (q) => q.eq("toolId", toolId)).collect();
    for (const row of cached) await ctx.db.delete(row._id);
    await ctx.db.patch(toolId, {
      name: cleanText(args.name, "name", 80, 2),
      category: args.category,
      condition: args.condition,
      description: cleanText(args.description, "description", 500, 0),
    });
  },
});

/** Owners delete their own listing; admins can remove any listing. */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.removed) notFound("Tool");
    const isOwner = tool.ownerId === me._id;
    if (!isOwner && me.role !== "admin") forbidden("forbidden.deleteOwn", "You can only delete your own listings.");
    if (isOwner && me.role !== "admin" && tool.onLoan) invalid("invalid.onLoan", "This tool is on loan: mark it as returned first.");
    await ctx.db.patch(toolId, { removed: true });
    await closeOpenLoans(ctx, toolId);
  },
});

/** Pending requests on a removed tool are declined so borrowers are told, and nothing is left dangling. */
async function closeOpenLoans(ctx: MutationCtx, toolId: Id<"tools">) {
  const loans = await ctx.db.query("loans").withIndex("by_tool", (q) => q.eq("toolId", toolId)).collect();
  for (const loan of loans) {
    if (loan.status === "requested") {
      await ctx.db.patch(loan._id, { status: "declined", decidedAt: Date.now() });
      await enqueueLoanEvent(ctx, loan._id, "declined");
    }
  }
}
