import { CATEGORIES, CONDITIONS } from "../../convex/constants";

export type Category = (typeof CATEGORIES)[number];
export type Condition = (typeof CONDITIONS)[number];
export { CATEGORIES, CONDITIONS };

export const CATEGORY_LABEL: Record<Category, string> = {
  power_tools: "Power tools",
  hand_tools: "Hand tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  cleaning: "Cleaning",
  other: "Other",
};

export const CATEGORY_ICON: Record<Category, string> = {
  power_tools: "🔌",
  hand_tools: "🔧",
  garden: "🌱",
  kitchen: "🍳",
  camping: "⛺",
  cleaning: "🧽",
  other: "📦",
};

export const CONDITION_LABEL: Record<Condition, string> = {
  new: "Like new",
  good: "Good",
  fair: "Fair",
  worn: "Worn but works",
};

export const STATUS_STYLE: Record<string, string> = {
  requested: "bg-amber-50 text-amber-800 ring-amber-200",
  approved: "bg-brand-50 text-brand-700 ring-brand-100",
  declined: "bg-rose-50 text-rose-700 ring-rose-200",
  cancelled: "bg-zinc-100 text-zinc-600 ring-zinc-200",
  returned: "bg-sky-50 text-sky-700 ring-sky-200",
  overdue: "bg-rose-100 text-rose-800 ring-rose-300",
};

export function timeAgo(ms: number, now = Date.now()): string {
  const s = Math.round((now - ms) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

export function formatDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** Human message from a ConvexError ({ code, message }) or any error. */
export function errorMessage(e: unknown): string {
  const data = (e as { data?: { message?: string } })?.data;
  if (data?.message) return data.message;
  return "Something went wrong. Please try again.";
}
