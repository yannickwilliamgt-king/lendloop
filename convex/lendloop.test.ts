/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { sign, SIGNATURE_HEADER, verify } from "./lib/hmac";
import { todayUTC } from "./lib/dates";

const modules = import.meta.glob("./**/*.ts");

const CALLBACK_SECRET = "test-callback-secret";
const WEBHOOK_SECRET = "test-webhook-secret";

function addDays(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

async function setup() {
  const t = convexTest(schema, modules);
  const as = (subject: string, name: string, email: string) =>
    t.withIdentity({ subject, tokenIdentifier: `clerk|${subject}`, name, email });
  const alice = as("alice", "Alice Owner", "alice@example.com");
  const bob = as("bob", "Bob Borrower", "bob@example.com");
  const carol = as("carol", "Carol Admin", "carol@example.com");
  await alice.mutation(api.users.store, { locale: "fr" });
  for (const u of [bob, carol]) await u.mutation(api.users.store, {});
  await t.mutation(internal.users.setRole, { email: "carol@example.com", role: "admin" });
  const drill = await alice.mutation(api.tools.create, {
    name: "Cordless drill",
    category: "power_tools",
    condition: "good",
    description: "18V with two batteries",
  });
  return { t, alice, bob, carol, drill };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("N8N_CALLBACK_SECRET", CALLBACK_SECRET);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("public page", () => {
  test("shows only name and category, never owner details", async () => {
    const { t } = await setup();
    const tools = await t.query(api.tools.listPublic, {});
    expect(tools).toHaveLength(1);
    expect(Object.keys(tools[0]).sort()).toEqual(["_id", "category", "name"]);
  });

  test("protected queries refuse anonymous callers", async () => {
    const { t } = await setup();
    await expect(t.query(api.tools.list, {})).rejects.toThrow(/sign in/i);
    await expect(t.query(api.loans.myRequests, {})).rejects.toThrow(/sign in/i);
  });
});

describe("role-based access control", () => {
  test("users edit and delete only their own listings", async () => {
    const { bob, drill } = await setup();
    const edit = { toolId: drill, name: "Mine now", category: "garden" as const, condition: "new" as const, description: "" };
    await expect(bob.mutation(api.tools.update, edit)).rejects.toThrow(/own listings/);
    await expect(bob.mutation(api.tools.remove, { toolId: drill })).rejects.toThrow(/own listings/);
  });

  test("an admin can remove any listing and pending requests are declined", async () => {
    const { bob, carol, drill } = await setup();
    const today = todayUTC();
    const loanId = await bob.mutation(api.loans.request, { toolId: drill, startDate: today, endDate: today });
    await carol.mutation(api.tools.remove, { toolId: drill });
    const [req] = await bob.query(api.loans.myRequests, {});
    expect(req._id).toBe(loanId);
    expect(req.status).toBe("declined");
  });

  test("only admins see all loans and manage the Trusted Lender badge", async () => {
    const { t, alice, carol } = await setup();
    await expect(alice.query(api.loans.all, {})).rejects.toThrow(/admins only/i);
    const users = await carol.query(api.users.list, {});
    const aliceId = users.find((u) => u.email === "alice@example.com")!._id;
    await expect(alice.mutation(api.users.setTrustedLender, { userId: aliceId, trusted: true })).rejects.toThrow(/admins only/i);
    await carol.mutation(api.users.setTrustedLender, { userId: aliceId, trusted: true });
    expect((await alice.query(api.users.me, {}))?.trustedLender).toBe(true);
    void t;
  });

  test("the role cannot be chosen by the client", async () => {
    const { bob } = await setup();
    expect((await bob.query(api.users.me, {}))?.role).toBe("user");
  });
});

describe("loan lifecycle", () => {
  test("request → approve → returned updates availability", async () => {
    const { alice, bob, drill } = await setup();
    const today = todayUTC();
    const loanId = await bob.mutation(api.loans.request, { toolId: drill, startDate: today, endDate: addDays(today, 2) });

    await expect(bob.mutation(api.loans.decide, { loanId, approve: true })).rejects.toThrow(/only the owner/i);
    await alice.mutation(api.loans.decide, { loanId, approve: true });
    expect((await bob.query(api.tools.list, {}))[0].status).toBe("on_loan");

    await expect(bob.mutation(api.loans.markReturned, { loanId })).rejects.toThrow(/only the owner/i);
    await alice.mutation(api.loans.markReturned, { loanId });
    expect((await bob.query(api.tools.list, {}))[0].status).toBe("available");
  });

  test("rejects own tool, past dates, reversed ranges and overlaps", async () => {
    const { t, alice, bob, drill } = await setup();
    const today = todayUTC();
    await expect(alice.mutation(api.loans.request, { toolId: drill, startDate: today, endDate: today })).rejects.toThrow(/your own tool/);
    // Errors carry a stable key the UI translates (en / fr / es).
    await expect(alice.mutation(api.loans.request, { toolId: drill, startDate: today, endDate: today })).rejects.toMatchObject({
      data: { code: "INVALID", key: "invalid.ownTool" },
    });
    await expect(bob.mutation(api.loans.request, { toolId: drill, startDate: addDays(today, -1), endDate: today })).rejects.toThrow(/past/);
    await expect(bob.mutation(api.loans.request, { toolId: drill, startDate: addDays(today, 3), endDate: today })).rejects.toThrow(/on or after/);

    const loanId = await bob.mutation(api.loans.request, { toolId: drill, startDate: today, endDate: addDays(today, 5) });
    await alice.mutation(api.loans.decide, { loanId, approve: true });
    const dave = t.withIdentity({ subject: "dave", tokenIdentifier: "clerk|dave", name: "Dave", email: "dave@example.com" });
    await dave.mutation(api.users.store, {});
    await expect(dave.mutation(api.loans.request, { toolId: drill, startDate: addDays(today, 2), endDate: addDays(today, 3) })).rejects.toThrow(/already lent/);
  });

  test("other users cannot see or act on someone else's loan", async () => {
    const { t, bob, drill } = await setup();
    const today = todayUTC();
    const loanId = await bob.mutation(api.loans.request, { toolId: drill, startDate: today, endDate: today });
    const eve = t.withIdentity({ subject: "eve", tokenIdentifier: "clerk|eve", name: "Eve", email: "eve@example.com" });
    await eve.mutation(api.users.store, {});
    await expect(eve.mutation(api.loans.decide, { loanId, approve: true })).rejects.toThrow(/not found/i);
    await expect(eve.mutation(api.loans.cancel, { loanId })).rejects.toThrow(/not found/i);
    expect(await eve.query(api.loans.incoming, {})).toHaveLength(0);
  });
});

describe("n8n outbox (Convex → n8n)", () => {
  test("a status change sends a signed, minimal payload and records delivery", async () => {
    const { t, bob, drill } = await setup();
    vi.stubEnv("N8N_WEBHOOK_URL", "https://n8n.test/webhook/lendloop-loan-events");
    vi.stubEnv("N8N_WEBHOOK_SECRET", WEBHOOK_SECRET);
    const calls: { headers: Headers; body: string }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      calls.push({ headers: new Headers(init.headers), body: String(init.body) });
      return new Response("ok", { status: 200 });
    }));

    const today = todayUTC();
    await bob.mutation(api.loans.request, { toolId: drill, startDate: today, endDate: today });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(calls).toHaveLength(1);
    const body = JSON.parse(calls[0].body);
    expect(body.recipient).toEqual({ role: "owner", firstName: "Alice", email: "alice@example.com", locale: "fr" });
    expect(JSON.stringify(body)).not.toContain("bob@example.com"); // only the recipient's contact
    const ok = await verify(WEBHOOK_SECRET, calls[0].headers.get(SIGNATURE_HEADER), "POST", "/webhook/lendloop-loan-events", calls[0].body);
    expect(ok).toEqual({ ok: true });
    const events = await t.run((ctx) => ctx.db.query("outbox").collect());
    expect(events[0].state).toBe("delivered");
  });

  test("failures are retried, then marked failed — never silent", async () => {
    const { t, bob, drill } = await setup();
    vi.stubEnv("N8N_WEBHOOK_URL", "https://n8n.test/webhook/lendloop-loan-events");
    vi.stubEnv("N8N_WEBHOOK_SECRET", WEBHOOK_SECRET);
    const fetchMock = vi.fn(async () => new Response("down", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);

    const today = todayUTC();
    await bob.mutation(api.loans.request, { toolId: drill, startDate: today, endDate: today });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(6); // first try + 5 retries
    const [event] = await t.run((ctx) => ctx.db.query("outbox").collect());
    expect(event.state).toBe("failed");
    expect(event.lastError).toContain("503");
  });
});

describe("n8n callbacks (n8n → Convex)", () => {
  async function overdueSetup() {
    const s = await setup();
    const today = todayUTC();
    const loanId = await s.bob.mutation(api.loans.request, { toolId: s.drill, startDate: today, endDate: today });
    await s.alice.mutation(api.loans.decide, { loanId, approve: true });
    // Move the loan into the past: it ended three days ago.
    await s.t.run((ctx) => ctx.db.patch(loanId, { startDate: addDays(today, -5), endDate: addDays(today, -3) }));
    return { ...s, loanId, today };
  }

  test("unsigned or wrongly signed calls are rejected", async () => {
    const { t } = await overdueSetup();
    expect((await t.fetch("/n8n/overdue-loans", { method: "GET" })).status).toBe(401);
    const bad = await sign("wrong-secret", "GET", "/n8n/overdue-loans", "");
    expect((await t.fetch("/n8n/overdue-loans", { method: "GET", headers: { [SIGNATURE_HEADER]: bad } })).status).toBe(401);
  });

  test("a signature for one endpoint cannot be replayed on another", async () => {
    const { t } = await overdueSetup();
    const body = JSON.stringify({ reminderKey: "x:y", outcome: "sent" });
    const sig = await sign(CALLBACK_SECRET, "POST", "/n8n/workflow-errors", body);
    const res = await t.fetch("/n8n/reminders", { method: "POST", body, headers: { [SIGNATURE_HEADER]: sig } });
    expect(res.status).toBe(401);
  });

  test("overdue loans are listed and the reminder write-back is idempotent", async () => {
    const { t, loanId, today } = await overdueSetup();
    const sig = await sign(CALLBACK_SECRET, "GET", "/n8n/overdue-loans", "");
    const res = await t.fetch("/n8n/overdue-loans", { method: "GET", headers: { [SIGNATURE_HEADER]: sig } });
    expect(res.status).toBe(200);
    const { loans } = await res.json();
    expect(loans).toHaveLength(1);
    expect(loans[0]).toMatchObject({ loanId, reminderKey: `${loanId}:${today}`, daysOverdue: 3, borrower: { firstName: "Bob" } });

    const post = async (outcome: "sent" | "failed") => {
      const body = JSON.stringify({ reminderKey: loans[0].reminderKey, outcome });
      const s = await sign(CALLBACK_SECRET, "POST", "/n8n/reminders", body);
      return (await t.fetch("/n8n/reminders", { method: "POST", body, headers: { [SIGNATURE_HEADER]: s } })).json();
    };
    expect(await post("failed")).toEqual({ status: "created" });
    expect(await post("sent")).toEqual({ status: "updated" });
    expect(await post("sent")).toEqual({ status: "duplicate" });
    const reminders = await t.run((ctx) => ctx.db.query("reminders").collect());
    expect(reminders).toHaveLength(1);

    // Already reminded today: a re-run of the workflow does not remind again.
    const again = await t.fetch("/n8n/overdue-loans", { method: "GET", headers: { [SIGNATURE_HEADER]: await sign(CALLBACK_SECRET, "GET", "/n8n/overdue-loans", "") } });
    expect((await again.json()).loans).toHaveLength(0);
  });

  test("the loan shows its automation activity", async () => {
    const { t, bob, loanId } = await overdueSetup();
    const body = JSON.stringify({ reminderKey: `${loanId}:${todayUTC()}`, outcome: "sent" });
    await t.fetch("/n8n/reminders", { method: "POST", body, headers: { [SIGNATURE_HEADER]: await sign(CALLBACK_SECRET, "POST", "/n8n/reminders", body) } });
    const [loan] = await bob.query(api.loans.myRequests, {});
    expect(loan.overdue).toBe(true);
    expect(loan.activity.some((a) => a.kind === "reminder" && a.state === "sent")).toBe(true);
  });

  test("workflow errors reported by n8n are visible to admins", async () => {
    const { t, carol } = await setup();
    const body = JSON.stringify({ workflow: "LendLoop – Overdue reminders", node: "Fetch overdue loans", message: "ECONNREFUSED" });
    const res = await t.fetch("/n8n/workflow-errors", { method: "POST", body, headers: { [SIGNATURE_HEADER]: await sign(CALLBACK_SECRET, "POST", "/n8n/workflow-errors", body) } });
    expect(res.status).toBe(200);
    const status = await carol.query(api.automation.status, {});
    expect(status.workflowErrors[0].message).toBe("ECONNREFUSED");
  });
});

describe("hmac", () => {
  test("expired signatures are refused", async () => {
    const old = await sign("s", "GET", "/p", "", Date.now() - 10 * 60_000);
    expect(await verify("s", old, "GET", "/p", "")).toEqual({ ok: false, reason: "signature expired" });
  });
});
