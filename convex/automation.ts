import { v } from "convex/values";
import { internalMutation, internalQuery, query } from "./_generated/server";
import { requireAdmin } from "./lib/auth";
import { daysBetween, todayUTC } from "./lib/dates";

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "Neighbor";

/** Overdue loans for the daily n8n workflow, with the idempotency key to send back. */
export const overdueLoans = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) => q.eq("status", "approved").lt("endDate", today))
      .collect();
    const out = [];
    for (const loan of loans) {
      const key = `${loan._id}:${today}`;
      // Already handled today (n8n retried the whole run): skip it.
      const done = await ctx.db.query("reminders").withIndex("by_key", (q) => q.eq("key", key)).unique();
      if (done?.outcome === "sent") continue;
      const [tool, borrower] = await Promise.all([ctx.db.get(loan.toolId), ctx.db.get(loan.borrowerId)]);
      out.push({
        loanId: loan._id,
        reminderKey: key,
        toolName: tool?.name ?? "a tool",
        endDate: loan.endDate,
        daysOverdue: daysBetween(loan.endDate, today),
        borrower: { firstName: borrower ? firstName(borrower.name) : "Neighbor", email: borrower?.email ?? null, locale: borrower?.locale ?? "en" },
      });
    }
    return out;
  },
});

/**
 * Write-back from n8n. Idempotent: the same key twice is a no-op ("duplicate"), and a
 * later "sent" upgrades an earlier "failed" for the same day.
 */
export const recordReminder = internalMutation({
  args: {
    key: v.string(),
    outcome: v.union(v.literal("sent"), v.literal("failed")),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { key, outcome, error }) => {
    const [loanIdPart, day] = key.split(":");
    const loanId = ctx.db.normalizeId("loans", loanIdPart ?? "");
    if (!loanId || !day) return { status: "rejected" as const, reason: "malformed key" };
    const loan = await ctx.db.get(loanId);
    if (!loan) return { status: "rejected" as const, reason: "unknown loan" };

    const existing = await ctx.db.query("reminders").withIndex("by_key", (q) => q.eq("key", key)).unique();
    if (existing) {
      if (existing.outcome === "failed" && outcome === "sent") {
        await ctx.db.patch(existing._id, { outcome, error: undefined });
        return { status: "updated" as const };
      }
      return { status: "duplicate" as const };
    }
    await ctx.db.insert("reminders", { key, loanId, outcome, error: error?.slice(0, 500) });
    return { status: "created" as const };
  },
});

export const recordWorkflowError = internalMutation({
  args: { workflow: v.string(), node: v.optional(v.string()), message: v.string(), executionId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await ctx.db.insert("automationErrors", { ...args, message: args.message.slice(0, 1000) });
  },
});

/** Admin health view: nothing fails silently. */
export const status = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const [failed, pending, errors] = await Promise.all([
      ctx.db.query("outbox").withIndex("by_state", (q) => q.eq("state", "failed")).collect(),
      ctx.db.query("outbox").withIndex("by_state", (q) => q.eq("state", "pending")).collect(),
      ctx.db.query("automationErrors").order("desc").take(20),
    ]);
    return {
      today: todayUTC(),
      pendingNotifications: pending.length,
      failedNotifications: failed.map((e) => ({ _id: e._id, loanStatus: e.loanStatus, attempts: e.attempts, lastError: e.lastError, at: e._creationTime })),
      workflowErrors: errors.map((e) => ({ _id: e._id, workflow: e.workflow, node: e.node, message: e.message, at: e._creationTime })),
    };
  },
});
