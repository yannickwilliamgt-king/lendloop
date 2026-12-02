import { v } from "convex/values";
import { internalMutation } from "./_generated/server";

/**
 * Demo helper: moves an approved loan into the past so the overdue workflow has
 * something to remind. `npx convex run seed:backdateLoan '{"loanId":"…","daysAgo":3}'`
 */
export const backdateLoan = internalMutation({
  args: { loanId: v.id("loans"), daysAgo: v.number() },
  handler: async (ctx, { loanId, daysAgo }) => {
    const loan = await ctx.db.get(loanId);
    if (!loan || loan.status !== "approved") throw new Error("Only an approved loan can be backdated.");
    const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
    await ctx.db.patch(loanId, { startDate: day(daysAgo + 2), endDate: day(daysAgo) });
  },
});

/**
 * Demo data for local development: `npx convex run seed:demo`.
 * Creates two fictional neighbors (they cannot sign in) and a few tools, only if the
 * database has no tools yet.
 */
export const demo = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (await ctx.db.query("tools").first()) return "already seeded";
    const nina = await ctx.db.insert("users", { tokenIdentifier: "demo|nina", name: "Nina Demo", email: "nina@example.com", role: "user", trustedLender: true });
    const omar = await ctx.db.insert("users", { tokenIdentifier: "demo|omar", name: "Omar Demo", email: "omar@example.com", role: "user", trustedLender: false });
    const tools = [
      { ownerId: nina, name: "Cordless drill", category: "power_tools", condition: "good", description: "18V, two batteries and a bit set." },
      { ownerId: nina, name: "Extension ladder (6 m)", category: "hand_tools", condition: "fair", description: "Aluminium, a bit scratched." },
      { ownerId: omar, name: "Hedge trimmer", category: "garden", condition: "new", description: "Electric, 55 cm blade." },
      { ownerId: omar, name: "4-person tent", category: "camping", condition: "good", description: "Easy setup, rainfly included." },
      { ownerId: nina, name: "Pasta maker", category: "kitchen", condition: "good", description: "Manual, with linguine attachment." },
      { ownerId: omar, name: "Pressure washer", category: "cleaning", condition: "worn", description: "Works great, hose is a bit short." },
    ] as const;
    for (const t of tools) await ctx.db.insert("tools", { ...t, onLoan: false, removed: false });
    return `seeded ${tools.length} tools`;
  },
});
