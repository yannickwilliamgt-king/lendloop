// n8n Code node — "Describe and sign error" (Run once for all items).
// Turns the Error Trigger payload into a short report and signs it for Convex,
// so failed runs show up in the LendLoop admin page instead of failing silently.
const crypto = require("crypto");
const { execution = {}, workflow = {} } = $input.first().json;

const report = {
  workflow: String(workflow.name || "unknown workflow").slice(0, 200),
  node: execution.lastNodeExecuted ? String(execution.lastNodeExecuted).slice(0, 200) : undefined,
  message: String((execution.error && execution.error.message) || "Unknown error").slice(0, 2000),
  executionId: execution.id ? String(execution.id) : undefined,
};
console.error(`[LendLoop automation error] ${report.workflow} › ${report.node || "?"}: ${report.message}`);

const body = JSON.stringify(report);
const t = Math.floor(Date.now() / 1000);
const v1 = crypto.createHmac("sha256", $env.LENDLOOP_CALLBACK_SECRET).update(`${t}.POST./n8n/workflow-errors.${body}`).digest("hex");
return [{ json: { body, signature: `t=${t},v1=${v1}` } }];
