// n8n Code node — "Sign fetch request" (Run once for all items).
// Signs GET /n8n/overdue-loans with LENDLOOP_CALLBACK_SECRET (same value as N8N_CALLBACK_SECRET in Convex).
const crypto = require("crypto");
const secret = $env.LENDLOOP_CALLBACK_SECRET;
if (!secret) throw new Error("LENDLOOP_CALLBACK_SECRET is not set");
if (!$env.CONVEX_SITE_URL) throw new Error("CONVEX_SITE_URL is not set");

const t = Math.floor(Date.now() / 1000);
const v1 = crypto.createHmac("sha256", secret).update(`${t}.GET./n8n/overdue-loans.`).digest("hex");
return [{ json: { signature: `t=${t},v1=${v1}` } }];
