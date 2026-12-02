import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { forbidden, invalid, notFound, requireAdmin, requireUser } from "./lib/auth";
import { daysBetween, isIsoDay, overlaps, todayUTC } from "./lib/dates";
import { enqueueLoanEvent } from "./outbox";

const MAX_LOAN_DAYS = 30;
const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "Neighbor";

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.removed) notFound("Tool");
    if (tool.ownerId === me._id) invalid("invalid.ownTool", "You cannot borrow your own tool.");
    if (!isIsoDay(startDate) || !isIsoDay(endDate)) invalid("invalid.dates", "Dates must be valid days (YYYY-MM-DD).");
    if (startDate < todayUTC()) invalid("invalid.pastStart", "The start date cannot be in the past.");
    if (endDate < startDate) invalid("invalid.endBeforeStart", "The end date must be on or after the start date.");
    if (daysBetween(startDate, endDate) + 1 > MAX_LOAN_DAYS) invalid("invalid.tooLong", `A loan cannot be longer than ${MAX_LOAN_DAYS} days.`, { max: MAX_LOAN_DAYS });

    const loans = await ctx.db.query("loans").withIndex("by_tool", (q) => q.eq("toolId", toolId)).collect();
    if (loans.some((l) => l.status === "approved" && overlaps(l.startDate, l.endDate, startDate, endDate)))
      invalid("invalid.alreadyLent", "The tool is already lent during these dates.");
    if (loans.some((l) => l.borrowerId === me._id && l.status === "requested"))
      invalid("invalid.pendingExists", "You already have a pending request for this tool.");

    const loanId = await ctx.db.insert("loans", {
      toolId,
      ownerId: tool.ownerId,
      borrowerId: me._id,
      startDate,
      endDate,
      status: "requested",
    });
    await enqueueLoanEvent(ctx, loanId, "requested");
    return loanId;
  },
});

/** Approve or decline: only the owner of the tool. */
export const decide = mutation({
  args: { loanId: v.id("loans"), approve: v.boolean() },
  handler: async (ctx, { loanId, approve }) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan || (loan.ownerId !== me._id && loan.borrowerId !== me._id)) notFound("Request");
    if (loan.ownerId !== me._id) forbidden("forbidden.ownerAnswers", "Only the owner of the tool can answer this request.");
    if (loan.status !== "requested") invalid("invalid.alreadyAnswered", "This request has already been answered.");

    if (approve) {
      const tool = await ctx.db.get(loan.toolId);
      if (!tool || tool.removed) invalid("invalid.notListed", "This tool is no longer listed.");
      if (tool.onLoan) invalid("invalid.onLoan", "The tool is currently on loan: mark it as returned first.");
      const others = await ctx.db.query("loans").withIndex("by_tool", (q) => q.eq("toolId", loan.toolId)).collect();
      if (others.some((l) => l.status === "approved" && overlaps(l.startDate, l.endDate, loan.startDate, loan.endDate)))
        invalid("invalid.overlap", "Another approved loan overlaps these dates.");
      await ctx.db.patch(loan.toolId, { onLoan: true });
    }
    const status = approve ? "approved" : "declined";
    await ctx.db.patch(loanId, { status, decidedAt: Date.now() });
    await enqueueLoanEvent(ctx, loanId, status);
  },
});

/** The borrower withdraws a request that has not been answered yet. */
export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    if (!loan || (loan.ownerId !== me._id && loan.borrowerId !== me._id)) notFound("Request");
    if (loan.borrowerId !== me._id) forbidden("forbidden.borrowerCancels", "Only the borrower can cancel this request.");
    if (loan.status !== "requested") invalid("invalid.onlyPendingCancel", "Only pending requests can be cancelled.");
    await ctx.db.patch(loanId, { status: "cancelled", decidedAt: Date.now() });
    await enqueueLoanEvent(ctx, loanId, "cancelled");
  },
});

/** The owner confirms the tool came back (admins can too, e.g. to resolve a dispute). */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const me = await requireUser(ctx);
    const loan = await ctx.db.get(loanId);
    const isParty = loan && (loan.ownerId === me._id || loan.borrowerId === me._id);
    if (!loan || (!isParty && me.role !== "admin")) notFound("Loan");
    if (loan.ownerId !== me._id && me.role !== "admin") forbidden("forbidden.ownerReturns", "Only the owner can mark the tool as returned.");
    if (loan.status !== "approved") invalid("invalid.onlyActiveReturn", "Only an active loan can be marked as returned.");
    await ctx.db.patch(loanId, { status: "returned", returnedAt: Date.now() });
    await ctx.db.patch(loan.toolId, { onLoan: false });
    await enqueueLoanEvent(ctx, loanId, "returned");
  },
});

// ------------------------------------------------------------------ views

async function present(ctx: QueryCtx, loan: Doc<"loans">, viewerId: Id<"users">) {
  const [tool, owner, borrower] = await Promise.all([
    ctx.db.get(loan.toolId),
    ctx.db.get(loan.ownerId),
    ctx.db.get(loan.borrowerId),
  ]);
  const today = todayUTC();
  return {
    _id: loan._id,
    _creationTime: loan._creationTime,
    toolName: tool?.name ?? "Removed tool",
    toolCategory: tool?.category,
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    overdue: loan.status === "approved" && loan.endDate < today,
    ownerFirstName: owner ? firstName(owner.name) : "Neighbor",
    ownerTrusted: owner?.trustedLender ?? false,
    borrowerFirstName: borrower ? firstName(borrower.name) : "Neighbor",
    isOwner: loan.ownerId === viewerId,
    isBorrower: loan.borrowerId === viewerId,
    activity: await activityFor(ctx, loan._id),
  };
}

/** Last automation events for a loan, e.g. "Reminder sent 2 days ago". */
async function activityFor(ctx: QueryCtx, loanId: Id<"loans">) {
  const [events, reminders] = await Promise.all([
    ctx.db.query("outbox").withIndex("by_loan", (q) => q.eq("loanId", loanId)).collect(),
    ctx.db.query("reminders").withIndex("by_loan", (q) => q.eq("loanId", loanId)).collect(),
  ]);
  return [
    // No display text here: the UI builds the label in the viewer's language.
    ...events.map((e) => ({
      kind: "notification" as const,
      at: e.deliveredAt ?? e._creationTime,
      loanStatus: e.loanStatus,
      state: e.state,
    })),
    ...reminders.map((r) => ({
      kind: "reminder" as const,
      at: r._creationTime,
      loanStatus: undefined,
      state: r.outcome,
    })),
  ]
    .sort((a, b) => b.at - a.at)
    .slice(0, 5);
}

const newestFirst = (a: Doc<"loans">, b: Doc<"loans">) => b._creationTime - a._creationTime;

export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db.query("loans").withIndex("by_borrower", (q) => q.eq("borrowerId", me._id)).collect();
    return Promise.all(loans.sort(newestFirst).map((l) => present(ctx, l, me._id)));
  },
});

export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const loans = await ctx.db.query("loans").withIndex("by_owner", (q) => q.eq("ownerId", me._id)).collect();
    return Promise.all(loans.sort(newestFirst).map((l) => present(ctx, l, me._id)));
  },
});

export const all = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireAdmin(ctx);
    const loans = await ctx.db.query("loans").collect();
    return Promise.all(loans.sort(newestFirst).map((l) => present(ctx, l, me._id)));
  },
});
