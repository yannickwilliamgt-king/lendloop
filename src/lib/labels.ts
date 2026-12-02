import { CATEGORIES, CONDITIONS } from "../../convex/constants";

// Text labels live in the dictionaries (src/i18n). Only language-neutral visuals stay here.
export type Category = (typeof CATEGORIES)[number];
export type Condition = (typeof CONDITIONS)[number];
export { CATEGORIES, CONDITIONS };

export const CATEGORY_ICON: Record<Category, string> = {
  power_tools: "🔌",
  hand_tools: "🔧",
  garden: "🌱",
  kitchen: "🍳",
  camping: "⛺",
  cleaning: "🧽",
  other: "📦",
};

export const STATUS_STYLE: Record<string, string> = {
  available: "bg-brand-50 text-brand-700 ring-brand-100",
  on_loan: "bg-zinc-100 text-zinc-600 ring-zinc-200",
  requested: "bg-amber-50 text-amber-800 ring-amber-200",
  approved: "bg-brand-50 text-brand-700 ring-brand-100",
  declined: "bg-rose-50 text-rose-700 ring-rose-200",
  cancelled: "bg-zinc-100 text-zinc-600 ring-zinc-200",
  returned: "bg-sky-50 text-sky-700 ring-sky-200",
  overdue: "bg-rose-100 text-rose-800 ring-rose-300",
};
