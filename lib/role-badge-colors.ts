export type RoleBadgeColors = {
  backgroundColor: string;
  borderColor: string;
  color: string;
};

const roleBadgePalette: RoleBadgeColors[] = [
  { backgroundColor: "#eff6ff", borderColor: "#bfdbfe", color: "#1d4ed8" },
  { backgroundColor: "#f0fdf4", borderColor: "#bbf7d0", color: "#15803d" },
  { backgroundColor: "#fefce8", borderColor: "#fef08a", color: "#a16207" },
  { backgroundColor: "#fff7ed", borderColor: "#fed7aa", color: "#c2410c" },
  { backgroundColor: "#fdf2f8", borderColor: "#fbcfe8", color: "#be185d" },
  { backgroundColor: "#f5f3ff", borderColor: "#ddd6fe", color: "#6d28d9" },
  { backgroundColor: "#ecfeff", borderColor: "#a5f3fc", color: "#0e7490" },
  { backgroundColor: "#f0fdfa", borderColor: "#99f6e4", color: "#0f766e" },
  { backgroundColor: "#fef2f2", borderColor: "#fecaca", color: "#b91c1c" },
  { backgroundColor: "#f8fafc", borderColor: "#cbd5e1", color: "#475569" },
  { backgroundColor: "#eef2ff", borderColor: "#c7d2fe", color: "#4338ca" },
  { backgroundColor: "#f7fee7", borderColor: "#d9f99d", color: "#4d7c0f" },
  { backgroundColor: "#fff1f2", borderColor: "#fecdd3", color: "#be123c" },
  { backgroundColor: "#faf5ff", borderColor: "#e9d5ff", color: "#7e22ce" },
  { backgroundColor: "#f0f9ff", borderColor: "#bae6fd", color: "#0369a1" },
  { backgroundColor: "#ecfdf5", borderColor: "#a7f3d0", color: "#047857" },
  { backgroundColor: "#fffbeb", borderColor: "#fde68a", color: "#b45309" },
  { backgroundColor: "#fff7ed", borderColor: "#fdba74", color: "#9a3412" },
  { backgroundColor: "#fdf4ff", borderColor: "#f5d0fe", color: "#a21caf" },
  { backgroundColor: "#f5f5f4", borderColor: "#d6d3d1", color: "#57534e" },
  { backgroundColor: "#e0f2fe", borderColor: "#7dd3fc", color: "#075985" },
  { backgroundColor: "#dcfce7", borderColor: "#86efac", color: "#166534" },
  { backgroundColor: "#fef9c3", borderColor: "#fde047", color: "#854d0e" },
  { backgroundColor: "#ffe4e6", borderColor: "#fda4af", color: "#9f1239" },
  { backgroundColor: "#ede9fe", borderColor: "#c4b5fd", color: "#5b21b6" },
  { backgroundColor: "#cffafe", borderColor: "#67e8f9", color: "#155e75" },
  { backgroundColor: "#ccfbf1", borderColor: "#5eead4", color: "#115e59" },
  { backgroundColor: "#fee2e2", borderColor: "#fca5a5", color: "#991b1b" },
  { backgroundColor: "#e2e8f0", borderColor: "#94a3b8", color: "#334155" },
  { backgroundColor: "#dbeafe", borderColor: "#93c5fd", color: "#1e40af" },
];

function hashRoleName(roleName: string) {
  return Array.from(roleName).reduce(
    (hash, character) => (hash * 31 + character.charCodeAt(0)) >>> 0,
    0,
  );
}

export function getRoleBadgeColors(roleName?: string | null): RoleBadgeColors | null {
  const normalizedRoleName = roleName?.trim();
  if (!normalizedRoleName) return null;

  return roleBadgePalette[hashRoleName(normalizedRoleName) % roleBadgePalette.length];
}
