// n8n Code node — "Send reminder (mock)" (Run once for each item).
// Sends one reminder, then prepares the signed, idempotent write-back for Convex.
// A failure to send does not stop the other reminders: it is written back as "failed".
const crypto = require("crypto");
const loan = $json;

let outcome = "sent";
let error;
try {
  const text = `Hi ${loan.borrower.firstName}, "${loan.toolName}" was due back on ${loan.endDate} (${loan.daysOverdue} day(s) ago). Please return it or contact the owner.`;
  // Mock delivery — replace with an Email / Slack / Discord node in production.
  console.log(`[LendLoop reminder] key=${loan.reminderKey} to=borrower:${loan.borrower.firstName} :: ${text}`);
} catch (e) {
  outcome = "failed";
  error = String(e && e.message ? e.message : e).slice(0, 500);
}

// reminderKey = `${loanId}:${YYYY-MM-DD}` — Convex ignores a second write with the same key.
const body = JSON.stringify(error ? { reminderKey: loan.reminderKey, outcome, error } : { reminderKey: loan.reminderKey, outcome });
const t = Math.floor(Date.now() / 1000);
const v1 = crypto.createHmac("sha256", $env.LENDLOOP_CALLBACK_SECRET).update(`${t}.POST./n8n/reminders.${body}`).digest("hex");
return { json: { reminderKey: loan.reminderKey, outcome, body, signature: `t=${t},v1=${v1}` } };
