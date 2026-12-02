// n8n Code node — "Send reminder (mock)" (Run once for each item).
// Sends one reminder in the borrower's language, then prepares the signed, idempotent
// write-back for Convex. A failure to send does not stop the other reminders: it is
// written back as "failed".
const crypto = require("crypto");
const loan = $json;
const { firstName, locale } = loan.borrower;

const TEMPLATES = {
  en: `Hi ${firstName}, "${loan.toolName}" was due back on ${loan.endDate} (${loan.daysOverdue} day(s) ago). Please return it or contact the owner.`,
  fr: `Bonjour ${firstName}, « ${loan.toolName} » devait être rendu le ${loan.endDate} (il y a ${loan.daysOverdue} jour(s)). Merci de le rendre ou de contacter le propriétaire.`,
  es: `Hola ${firstName}, «${loan.toolName}» debía devolverse el ${loan.endDate} (hace ${loan.daysOverdue} día(s)). Devuélvelo o contacta con el propietario.`,
};

let outcome = "sent";
let error;
try {
  const lang = TEMPLATES[locale] ? locale : "en";
  // Mock delivery — replace with an Email / Slack / Discord node in production.
  console.log(`[LendLoop reminder] key=${loan.reminderKey} to=borrower:${firstName} lang=${lang} :: ${TEMPLATES[lang]}`);
} catch (e) {
  outcome = "failed";
  error = String(e && e.message ? e.message : e).slice(0, 500);
}

// reminderKey = `${loanId}:${YYYY-MM-DD}` — Convex ignores a second write with the same key.
const body = JSON.stringify(error ? { reminderKey: loan.reminderKey, outcome, error } : { reminderKey: loan.reminderKey, outcome });
const t = Math.floor(Date.now() / 1000);
const v1 = crypto.createHmac("sha256", $env.LENDLOOP_CALLBACK_SECRET).update(`${t}.POST./n8n/reminders.${body}`).digest("hex");
return { json: { reminderKey: loan.reminderKey, outcome, body, signature: `t=${t},v1=${v1}` } };
