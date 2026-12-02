// Builds the exported n8n workflow JSON files in n8n/workflows/ from readable JS.
// The Code-node sources live in n8n/code/*.js so they can be reviewed (and linted) as code.
// Run: node n8n/build-workflows.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const code = (name) => readFileSync(join(here, "code", `${name}.js`), "utf8");
const out = join(here, "workflows");
mkdirSync(out, { recursive: true });

const ERROR_WORKFLOW_ID = "lendloopErrorWf1";
const settings = { executionOrder: "v1", errorWorkflow: ERROR_WORKFLOW_ID, saveDataErrorExecution: "all", saveDataSuccessExecution: "all" };
const retry = { retryOnFail: true, maxTries: 3, waitBetweenTries: 5000 };

const codeNode = (name, jsCode, position, mode = "runOnceForAllItems") => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
  name,
  type: "n8n-nodes-base.code",
  typeVersion: 2,
  position,
  parameters: { mode, jsCode },
});

const ifNode = (name, leftValue, position) => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
  name,
  type: "n8n-nodes-base.if",
  typeVersion: 2.2,
  position,
  parameters: {
    conditions: {
      options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 },
      conditions: [{ id: `${name}-cond`, leftValue, rightValue: "", operator: { type: "boolean", operation: "true", singleValue: true } }],
      combinator: "and",
    },
    options: {},
  },
});

const respond = (name, status, body, position) => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
  name,
  type: "n8n-nodes-base.respondToWebhook",
  typeVersion: 1.1,
  position,
  parameters: { respondWith: "json", responseBody: body, options: { responseCode: status } },
});

const signedHttp = (name, method, urlExpr, position, withBody) => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
  name,
  type: "n8n-nodes-base.httpRequest",
  typeVersion: 4.2,
  position,
  ...retry,
  parameters: {
    method,
    url: urlExpr,
    sendHeaders: true,
    headerParameters: { parameters: [{ name: "X-LendLoop-Signature", value: "={{ $json.signature }}" }] },
    ...(withBody ? { sendBody: true, contentType: "raw", rawContentType: "application/json", body: "={{ $json.body }}" } : {}),
    options: { timeout: 10000 },
  },
});

// ---------------------------------------------------------------- 1. Request notification
const notify = {
  id: "lendloopNotify01",
  name: "LendLoop – Loan request notification",
  active: false,
  settings,
  nodes: [
    {
      id: "webhook",
      name: "Loan event webhook",
      type: "n8n-nodes-base.webhook",
      typeVersion: 2,
      position: [0, 0],
      webhookId: "6c1f4b8e-2d5a-4c1e-9b7a-3f0e1d2c4b5a",
      parameters: { httpMethod: "POST", path: "lendloop-loan-events", responseMode: "responseNode", options: { rawBody: true } },
    },
    codeNode("Verify signature", code("verify-signature"), [220, 0]),
    ifNode("Valid signature?", "={{ $json.valid }}", [440, 0]),
    respond("Reject (401)", 401, '={{ { "error": "unauthorized" } }}', [660, 160]),
    ifNode("Already processed?", "={{ $json.duplicate }}", [660, -60]),
    respond("Ack duplicate (200)", 200, '={{ { "status": "duplicate", "eventId": $json.event.id } }}', [880, -200]),
    codeNode("Send notification (mock)", code("send-notification"), [880, 40]),
    respond("Ack processed (200)", 200, '={{ { "status": "processed", "eventId": $json.eventId } }}', [1100, 40]),
  ],
  connections: {
    "Loan event webhook": { main: [[{ node: "Verify signature", type: "main", index: 0 }]] },
    "Verify signature": { main: [[{ node: "Valid signature?", type: "main", index: 0 }]] },
    "Valid signature?": { main: [[{ node: "Already processed?", type: "main", index: 0 }], [{ node: "Reject (401)", type: "main", index: 0 }]] },
    "Already processed?": { main: [[{ node: "Ack duplicate (200)", type: "main", index: 0 }], [{ node: "Send notification (mock)", type: "main", index: 0 }]] },
    "Send notification (mock)": { main: [[{ node: "Ack processed (200)", type: "main", index: 0 }]] },
  },
};

// ---------------------------------------------------------------- 2. Overdue reminders
const overdue = {
  id: "lendloopOverdue1",
  name: "LendLoop – Daily overdue reminders",
  active: false,
  settings,
  nodes: [
    {
      id: "schedule",
      name: "Every day at 08:00",
      type: "n8n-nodes-base.scheduleTrigger",
      typeVersion: 1.2,
      position: [0, 0],
      parameters: { rule: { interval: [{ field: "cronExpression", expression: "0 8 * * *" }] } },
    },
    // Same flow on demand: handy for demos and for `n8n execute --id=lendloopOverdue1`.
    { id: "manual", name: "Run now (manual)", type: "n8n-nodes-base.manualTrigger", typeVersion: 1, position: [0, 180], parameters: {} },
    codeNode("Sign fetch request", code("sign-fetch"), [220, 0]),
    signedHttp("Fetch overdue loans", "GET", "={{ $env.CONVEX_SITE_URL }}/n8n/overdue-loans", [440, 0], false),
    codeNode("One item per loan", "return ($input.first().json.loans ?? []).map((loan) => ({ json: loan }));", [660, 0]),
    codeNode("Send reminder (mock)", code("send-reminder"), [880, 0], "runOnceForEachItem"),
    signedHttp("Write back to Convex", "POST", "={{ $env.CONVEX_SITE_URL }}/n8n/reminders", [1100, 0], true),
  ],
  connections: {
    "Every day at 08:00": { main: [[{ node: "Sign fetch request", type: "main", index: 0 }]] },
    "Run now (manual)": { main: [[{ node: "Sign fetch request", type: "main", index: 0 }]] },
    "Sign fetch request": { main: [[{ node: "Fetch overdue loans", type: "main", index: 0 }]] },
    "Fetch overdue loans": { main: [[{ node: "One item per loan", type: "main", index: 0 }]] },
    "One item per loan": { main: [[{ node: "Send reminder (mock)", type: "main", index: 0 }]] },
    "Send reminder (mock)": { main: [[{ node: "Write back to Convex", type: "main", index: 0 }]] },
  },
};

// ---------------------------------------------------------------- 3. Error workflow
const errors = {
  id: ERROR_WORKFLOW_ID,
  name: "LendLoop – Error handler",
  active: false,
  settings: { executionOrder: "v1" },
  nodes: [
    { id: "error-trigger", name: "On workflow error", type: "n8n-nodes-base.errorTrigger", typeVersion: 1, position: [0, 0], parameters: {} },
    codeNode("Describe and sign error", code("describe-error"), [220, 0]),
    signedHttp("Report to Convex", "POST", "={{ $env.CONVEX_SITE_URL }}/n8n/workflow-errors", [440, 0], true),
  ],
  connections: {
    "On workflow error": { main: [[{ node: "Describe and sign error", type: "main", index: 0 }]] },
    "Describe and sign error": { main: [[{ node: "Report to Convex", type: "main", index: 0 }]] },
  },
};

for (const [file, wf] of [["01-loan-request-notification.json", notify], ["02-overdue-reminders.json", overdue], ["03-error-handler.json", errors]]) {
  writeFileSync(join(out, file), JSON.stringify({ ...wf, pinData: {}, meta: { templateCredsSetupCompleted: true } }, null, 2) + "\n");
  console.log("wrote", file);
}
