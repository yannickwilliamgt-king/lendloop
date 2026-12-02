import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

type Ctx = QueryCtx | MutationCtx;

/** The signed-in user's row, or null when signed out / not yet stored. */
export async function getViewer(ctx: Ctx): Promise<Doc<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
    .unique();
}

/** Every protected function starts here: authorization lives on the server, not in the UI. */
export async function requireUser(ctx: Ctx): Promise<Doc<"users">> {
  const user = await getViewer(ctx);
  if (!user) throw new ConvexError({ code: "UNAUTHENTICATED", message: "Please sign in." });
  return user;
}

export async function requireAdmin(ctx: Ctx): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (user.role !== "admin") throw new ConvexError({ code: "FORBIDDEN", message: "Admins only." });
  return user;
}

export function forbidden(message = "You are not allowed to do this."): never {
  throw new ConvexError({ code: "FORBIDDEN", message });
}

export function notFound(what = "Item"): never {
  // Same answer whether the item does not exist or the caller cannot see it.
  throw new ConvexError({ code: "NOT_FOUND", message: `${what} not found.` });
}

export function invalid(message: string): never {
  throw new ConvexError({ code: "INVALID", message });
}
