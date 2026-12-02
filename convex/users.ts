import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { getViewer, notFound, requireAdmin } from "./lib/auth";
import { locale, role } from "./schema";

/** Called by the client right after sign-in: creates or refreshes the user's row. */
export const store = mutation({
  args: { locale: v.optional(locale) },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    // name/email come from the Clerk session token claims (see README → Clerk step 5).
    const email = identity.email;
    const name = identity.name?.trim() || identity.givenName || identity.nickname || email?.split(/[@+]/)[0] || "Neighbor";
    const existing = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
      .unique();
    const preferred = args.locale ?? existing?.locale;
    if (existing) {
      if (existing.name !== name || existing.email !== email || existing.locale !== preferred)
        await ctx.db.patch(existing._id, { name, email, locale: preferred });
      return existing._id;
    }
    // Role is never taken from the client: everyone starts as "user".
    return await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      name,
      email,
      role: "user",
      trustedLender: false,
      locale: preferred,
    });
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await getViewer(ctx);
    if (!user) return null;
    return { _id: user._id, name: user.name, role: user.role, trustedLender: user.trustedLender, locale: user.locale ?? "en" };
  },
});

/** Admin: list members to manage the "Trusted Lender" badge. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").collect();
    return users.map((u) => ({ _id: u._id, name: u.name, email: u.email, role: u.role, trustedLender: u.trustedLender }));
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    await requireAdmin(ctx);
    const user = await ctx.db.get(userId);
    if (!user) notFound("User");
    await ctx.db.patch(userId, { trustedLender: trusted });
  },
});

/**
 * Promote or demote someone. Internal on purpose: it can only be run by an operator
 * from the CLI or dashboard (`npx convex run users:setRole '{"email":"…","role":"admin"}'`).
 */
export const setRole = internalMutation({
  args: { email: v.optional(v.string()), userId: v.optional(v.id("users")), role },
  handler: async (ctx, args) => {
    const user = args.userId
      ? await ctx.db.get(args.userId)
      : args.email
        ? await ctx.db.query("users").withIndex("by_email", (q) => q.eq("email", args.email)).unique()
        : null;
    if (!user) throw new Error("User not found: pass an existing email or userId (sign in once first).");
    await ctx.db.patch(user._id, { role: args.role });
    return user._id;
  },
});
