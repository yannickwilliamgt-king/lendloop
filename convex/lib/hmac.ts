/**
 * HMAC-SHA256 request signing shared by both directions (Convex → n8n and n8n → Convex).
 *
 * Header:   X-LendLoop-Signature: t=<unix seconds>,v1=<hex hmac>
 * Signed:   `${t}.${METHOD}.${path}.${rawBody}`
 *
 * The timestamp is part of the signed string, so an old request cannot be replayed
 * after the tolerance window, and the method + path stop a signature from one
 * endpoint being reused on another.
 */
export const SIGNATURE_HEADER = "X-LendLoop-Signature";
export const TOLERANCE_SECONDS = 300;

const enc = new TextEncoder();

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function signedString(t: number, method: string, path: string, body: string): string {
  return `${t}.${method.toUpperCase()}.${path}.${body}`;
}

export async function sign(secret: string, method: string, path: string, body: string, now = Date.now()) {
  const t = Math.floor(now / 1000);
  const v1 = await hmacHex(secret, signedString(t, method, path, body));
  return `t=${t},v1=${v1}`;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export type VerifyResult = { ok: true } | { ok: false; reason: string };

export async function verify(
  secret: string | undefined,
  header: string | null,
  method: string,
  path: string,
  body: string,
  now = Date.now(),
): Promise<VerifyResult> {
  if (!secret) return { ok: false, reason: "server secret not configured" };
  if (!header) return { ok: false, reason: "missing signature" };
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=", 2) as [string, string]));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || !parts.v1) return { ok: false, reason: "malformed signature" };
  if (Math.abs(now / 1000 - t) > TOLERANCE_SECONDS) return { ok: false, reason: "signature expired" };
  const expected = await hmacHex(secret, signedString(t, method, path, body));
  return timingSafeEqual(expected, parts.v1) ? { ok: true } : { ok: false, reason: "bad signature" };
}
