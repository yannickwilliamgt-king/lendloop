import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

type Ctx = QueryCtx | MutationCtx;
type Params = Record<string, string | number>;

/**
 * Every error the UI can show carries:
 *  - `code`:    the category (UNAUTHENTICATED, FORBIDDEN, NOT_FOUND, INVALID)
 *  - `key`:     a stable id the UI translates (src/i18n/*.ts → errors)
 *  - `params`:  values to insert in the translation
 *  - `message`: an English fallback (also what logs and tests read)
 */
function fail(code: string, key: string, message: string, params?: Params): never {
  throw new ConvexError({ code, key, message, ...(params ? { params } : {}) });
}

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
  if (!user) fail("UNAUTHENTICATED", "auth.signIn", "Please sign in.");
  return user;
}

export async function requireAdmin(ctx: Ctx): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (user.role !== "admin") fail("FORBIDDEN", "auth.adminsOnly", "Admins only.");
  return user;
}

export function forbidden(key: string, message: string): never {
  fail("FORBIDDEN", key, message);
}

/** Same answer whether the item does not exist or the caller cannot see it. */
export function notFound(what: "Tool" | "Request" | "Loan" | "User"): never {
  fail("NOT_FOUND", `notFound.${what.toLowerCase()}`, `${what} not found.`);
}

export function invalid(key: string, message: string, params?: Params): never {
  fail("INVALID", key, message, params);
}
