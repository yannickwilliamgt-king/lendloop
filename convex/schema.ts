import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { CATEGORIES, CONDITIONS, LOAN_STATUSES, LOCALES } from "./constants";

export { CATEGORIES, CONDITIONS, LOAN_STATUSES, LOCALES };

export const category = v.union(...CATEGORIES.map((c) => v.literal(c)));
export const condition = v.union(...CONDITIONS.map((c) => v.literal(c)));
export const loanStatus = v.union(...LOAN_STATUSES.map((s) => v.literal(s)));
export const locale = v.union(...LOCALES.map((l) => v.literal(l)));
export const role = v.union(v.literal("admin"), v.literal("user"));

export default defineSchema({
  // One row per Clerk user. Only what the app needs: no phone, no address.
  users: defineTable({
    tokenIdentifier: v.string(),
    name: v.string(),
    email: v.optional(v.string()),
    role,
    trustedLender: v.boolean(),
    // Language chosen in the UI; n8n writes notifications in it.
    locale: v.optional(locale),
  })
    .index("by_token", ["tokenIdentifier"])
    .index("by_email", ["email"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category,
    condition,
    description: v.string(),
    onLoan: v.boolean(),
    removed: v.boolean(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_removed_category", ["removed", "category"]),

  loans: defineTable({
    toolId: v.id("tools"),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(), // YYYY-MM-DD (UTC)
    endDate: v.string(),
    status: loanStatus,
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
  })
    .index("by_tool", ["toolId"])
    .index("by_owner", ["ownerId"])
    .index("by_borrower", ["borrowerId"])
    .index("by_status_end", ["status", "endDate"]),

  // Machine translations of listings, one row per tool and target language.
  // Deleted when the owner edits the tool, so a stale translation is never shown.
  translations: defineTable({
    toolId: v.id("tools"),
    lang: locale,
    sourceLang: v.string(), // as detected by DeepL, e.g. "EN"
    same: v.boolean(), // already written in `lang`: nothing to translate
    name: v.string(),
    description: v.string(),
  })
    .index("by_tool_lang", ["toolId", "lang"])
    .index("by_tool", ["toolId"]),

  // Outbox of events sent to n8n. Retries are driven from here, never silent.
  outbox: defineTable({
    loanId: v.id("loans"),
    type: v.literal("loan.status_changed"),
    loanStatus,
    state: v.union(v.literal("pending"), v.literal("delivered"), v.literal("failed"), v.literal("skipped")),
    attempts: v.number(),
    lastError: v.optional(v.string()),
    deliveredAt: v.optional(v.number()),
  })
    .index("by_loan", ["loanId"])
    .index("by_state", ["state"]),

  // Write-backs from the overdue workflow. `key` makes retries idempotent.
  reminders: defineTable({
    key: v.string(), // `${loanId}:${YYYY-MM-DD}`
    loanId: v.id("loans"),
    outcome: v.union(v.literal("sent"), v.literal("failed")),
    error: v.optional(v.string()),
  })
    .index("by_key", ["key"])
    .index("by_loan", ["loanId"]),

  // Failed n8n executions reported by the error workflow, shown to admins.
  automationErrors: defineTable({
    workflow: v.string(),
    node: v.optional(v.string()),
    message: v.string(),
    executionId: v.optional(v.string()),
  }),
});
