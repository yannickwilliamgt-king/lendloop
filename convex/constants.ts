// Shared by the Convex schema and the Next.js UI. No imports: safe in the client bundle.
export const CATEGORIES = ["power_tools", "hand_tools", "garden", "kitchen", "camping", "cleaning", "other"] as const;
export const CONDITIONS = ["new", "good", "fair", "worn"] as const;
export const LOCALES = ["en", "fr", "es"] as const;
export const LOAN_STATUSES = ["requested", "approved", "declined", "cancelled", "returned"] as const;
