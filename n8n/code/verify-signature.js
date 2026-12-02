// n8n Code node — "Verify signature" (Run once for all items).
// Checks the HMAC that Convex puts on every webhook call, then de-duplicates retries by event id.
// Needs: NODE_FUNCTION_ALLOW_BUILTIN=crypto, N8N_BLOCK_ENV_ACCESS_IN_NODE=false,
//        LENDLOOP_WEBHOOK_SECRET (the same value as N8N_WEBHOOK_SECRET in Convex).
const crypto = require("crypto");

const TOLERANCE_SECONDS = 300;
const PATH = $env.LENDLOOP_WEBHOOK_PATH || "/webhook/lendloop-loan-events";
const secret = $env.LENDLOOP_WEBHOOK_SECRET;

const item = $input.first();
const headers = item.json.headers || {};
const header = headers["x-lendloop-signature"] || "";

// The signature covers the exact bytes Convex sent, so we use the raw body, not re-serialised JSON.
let raw;
if (item.binary && item.binary.data) {
  raw = (await this.helpers.getBinaryDataBuffer(0, "data")).toString("utf8");
} else {
  raw = JSON.stringify(item.json.body);
}

function check() {
  if (!secret) return "server secret not configured";
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=", 2)));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || !parts.v1) return "missing or malformed signature";
  if (Math.abs(Date.now() / 1000 - t) > TOLERANCE_SECONDS) return "signature expired";
  const expected = crypto.createHmac("sha256", secret).update(`${t}.POST.${PATH}.${raw}`).digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(String(parts.v1), "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return "bad signature";
  return null;
}

const reason = check();
if (reason) {
  // Never log the body of a rejected request: it may not come from Convex at all.
  console.warn(`LendLoop webhook rejected: ${reason}`);
  return [{ json: { valid: false, reason } }];
}

const event = JSON.parse(raw);
const seen = $getWorkflowStaticData("global").processedEvents || {};
return [{ json: { valid: true, duplicate: Boolean(seen[event.id]), event } }];
