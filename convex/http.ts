import { httpRouter } from "convex/server";
import { z } from "zod";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { todayUTC } from "./lib/dates";
import { SIGNATURE_HEADER, verify } from "./lib/hmac";

/**
 * Endpoints called by n8n only. Every request must carry a valid HMAC signature made
 * with N8N_CALLBACK_SECRET (a different secret from the outgoing webhook one), so a
 * leaked secret only opens one direction.
 */
const http = httpRouter();

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function authenticate(req: Request, body: string) {
  const url = new URL(req.url);
  const result = await verify(process.env.N8N_CALLBACK_SECRET, req.headers.get(SIGNATURE_HEADER), req.method, url.pathname, body);
  if (!result.ok) console.warn(`Rejected n8n call to ${url.pathname}: ${result.reason}`);
  return result;
}

http.route({
  path: "/n8n/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, req) => {
    const auth = await authenticate(req, "");
    if (!auth.ok) return json(401, { error: "unauthorized" });
    const today = todayUTC();
    const loans = await ctx.runQuery(internal.automation.overdueLoans, { today });
    return json(200, { today, loans });
  }),
});

const reminderBody = z.object({
  reminderKey: z.string().min(3).max(100),
  outcome: z.enum(["sent", "failed"]),
  error: z.string().max(500).optional(),
});

http.route({
  path: "/n8n/reminders",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const raw = await req.text();
    const auth = await authenticate(req, raw);
    if (!auth.ok) return json(401, { error: "unauthorized" });
    let parsed;
    try {
      parsed = reminderBody.safeParse(JSON.parse(raw));
    } catch {
      return json(400, { error: "invalid JSON" });
    }
    if (!parsed.success) return json(400, { error: "invalid body" });
    const result = await ctx.runMutation(internal.automation.recordReminder, {
      key: parsed.data.reminderKey,
      outcome: parsed.data.outcome,
      error: parsed.data.error,
    });
    return json(result.status === "rejected" ? 422 : 200, result);
  }),
});

const errorBody = z.object({
  workflow: z.string().min(1).max(200),
  node: z.string().max(200).optional(),
  message: z.string().min(1).max(2000),
  executionId: z.string().max(100).optional(),
});

http.route({
  path: "/n8n/workflow-errors",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const raw = await req.text();
    const auth = await authenticate(req, raw);
    if (!auth.ok) return json(401, { error: "unauthorized" });
    let parsed;
    try {
      parsed = errorBody.safeParse(JSON.parse(raw));
    } catch {
      return json(400, { error: "invalid JSON" });
    }
    if (!parsed.success) return json(400, { error: "invalid body" });
    await ctx.runMutation(internal.automation.recordWorkflowError, parsed.data);
    return json(200, { status: "recorded" });
  }),
});

export default http;
