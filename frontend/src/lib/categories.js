// Event categories: label, emoji for chips, and the colours the generated poster art uses.
export const CATEGORIES = {
  music: { label: "Music", icon: "🎸", colors: ["#6d28d9", "#ec4899", "#22d3ee"] },
  comedy: { label: "Comedy", icon: "🎤", colors: ["#f59e0b", "#ef4444", "#fde047"] },
  sports: { label: "Sports", icon: "🏏", colors: ["#047857", "#0ea5e9", "#facc15"] },
  festival: { label: "Festivals", icon: "🎪", colors: ["#e11d48", "#a855f7", "#fb923c"] },
  theatre: { label: "Theatre", icon: "🎭", colors: ["#7f1d1d", "#f59e0b", "#312e81"] },
  other: { label: "Other", icon: "✨", colors: ["#334155", "#6366f1", "#22d3ee"] },
};

export const categoryOf = (key) => CATEGORIES[key] ?? CATEGORIES.other;
