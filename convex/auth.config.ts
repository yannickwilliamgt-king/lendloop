import type { AuthConfig } from "convex/server";

// Clerk issues the JWTs; Convex verifies them. Set CLERK_JWT_ISSUER_DOMAIN in the
// Convex deployment's environment variables (Clerk dashboard → Convex integration).
// Without it no token is accepted, so every protected function answers "Please sign in."
const domain = process.env.CLERK_JWT_ISSUER_DOMAIN;

export default {
  providers: domain ? [{ domain, applicationID: "convex" }] : [],
} satisfies AuthConfig;
