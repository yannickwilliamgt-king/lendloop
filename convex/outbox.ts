import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { sign, SIGNATURE_HEADER } from "./lib/hmac";
import { loanStatus } from "./schema";

/** Delays before each retry. After the last one the event is marked "failed" (visible in the app). */
export const RETRY_DELAYS_MS = [30_000, 2 * 60_000, 10 * 60_000, 60 * 60_000, 6 * 60 * 60_000];

/**
 * Called inside the same mutation that changes a loan: the event row is written in the
 * same transaction, so a status change can never happen without its notification
 * being queued (transactional outbox).
 */
export async function enqueueLoanEvent(
  ctx: MutationCtx,
  loanId: Id<"loans">,
  status: (typeof loanStatus)["type"],
) {
  const eventId = await ctx.db.insert("outbox", {
    loanId,
    type: "loan.status_changed",
    loanStatus: status,
    state: "pending",
    attempts: 0,
  });
  await ctx.scheduler.runAfter(0, internal.outbox.deliver, { eventId });
  return eventId;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "Neighbor";

/**
 * The exact payload sent to n8n. Data minimisation: only what is needed to notify one
 * person: first name, e-mail, tool name, dates and status. No ids of other users.
 */
export const payload = internalQuery({
  args: { eventId: v.id("outbox") },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.db.get(eventId);
    if (!event) return null;
    const loan = await ctx.db.get(event.loanId);
    if (!loan) return null;
    const [tool, owner, borrower] = await Promise.all([
      ctx.db.get(loan.toolId),
      ctx.db.get(loan.ownerId),
      ctx.db.get(loan.borrowerId),
    ]);
    // A new request or a cancellation concerns the owner; every answer concerns the borrower.
    const toOwner = event.loanStatus === "requested" || event.loanStatus === "cancelled";
    const recipient = toOwner ? owner : borrower;
    return {
      state: event.state,
      body: {
        id: eventId,
        type: event.type,
        occurredAt: new Date(event._creationTime).toISOString(),
        loan: {
          id: loan._id,
          status: event.loanStatus,
          toolName: tool?.name ?? "a tool",
          startDate: loan.startDate,
          endDate: loan.endDate,
        },
        recipient: {
          role: toOwner ? "owner" : "borrower",
          firstName: recipient ? firstName(recipient.name) : "Neighbor",
          email: recipient?.email ?? null,
          locale: recipient?.locale ?? "en",
        },
      },
    };
  },
});

export const deliver = internalAction({
  args: { eventId: v.id("outbox") },
  handler: async (ctx, { eventId }) => {
    const data = await ctx.runQuery(internal.outbox.payload, { eventId });
    if (!data || data.state === "delivered" || data.state === "failed") return;

    const url = process.env.N8N_WEBHOOK_URL;
    const secret = process.env.N8N_WEBHOOK_SECRET;
    if (!url || !secret) {
      await ctx.runMutation(internal.outbox.record, { eventId, outcome: "skipped", error: "N8N_WEBHOOK_URL or N8N_WEBHOOK_SECRET not set" });
      return;
    }

    const body = JSON.stringify(data.body);
    const path = new URL(url).pathname;
    let error: string | undefined;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [SIGNATURE_HEADER]: await sign(secret, "POST", path, body),
          "X-LendLoop-Event-Id": eventId, // lets n8n de-duplicate retries
        },
        body,
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) error = `n8n answered HTTP ${res.status}`;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    await ctx.runMutation(internal.outbox.record, { eventId, outcome: error ? "error" : "delivered", error });
  },
});

export const record = internalMutation({
  args: {
    eventId: v.id("outbox"),
    outcome: v.union(v.literal("delivered"), v.literal("error"), v.literal("skipped")),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { eventId, outcome, error }) => {
    const event = await ctx.db.get(eventId);
    if (!event) return;
    const attempts = event.attempts + 1;
    if (outcome === "delivered") {
      await ctx.db.patch(eventId, { state: "delivered", attempts, deliveredAt: Date.now(), lastError: undefined });
    } else if (outcome === "skipped") {
      await ctx.db.patch(eventId, { state: "skipped", attempts, lastError: error });
    } else if (attempts > RETRY_DELAYS_MS.length) {
      await ctx.db.patch(eventId, { state: "failed", attempts, lastError: error });
    } else {
      await ctx.db.patch(eventId, { state: "pending", attempts, lastError: error });
      await ctx.scheduler.runAfter(RETRY_DELAYS_MS[attempts - 1], internal.outbox.deliver, { eventId });
    }
  },
});
