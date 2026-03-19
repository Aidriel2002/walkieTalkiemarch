export const COLORS = {
  // Base
  bg: "#0a0a0a",
  bgCard: "#111111",
  bgInput: "#1a1a1a",
  border: "#2a2a2a",
  borderFocus: "#4ade80",

  // Text
  text: "#f5f5f5",
  textMuted: "#888888",
  textDim: "#555555",

  // Brand - neon green accent
  primary: "#4ade80",
  primaryDark: "#22c55e",
  primaryGlow: "rgba(74, 222, 128, 0.15)",

  // Status
  error: "#f87171",
  errorBg: "rgba(248, 113, 113, 0.1)",
  warning: "#fbbf24",
  success: "#4ade80",

  // Roles
  admin: "#c084fc",
  adminBg: "rgba(192, 132, 252, 0.12)",
  staff: "#60a5fa",
  staffBg: "rgba(96, 165, 250, 0.12)",
  user: "#4ade80",
  userBg: "rgba(74, 222, 128, 0.12)",
};

export const FONT = {
  sizes: {
    xs: 11,
    sm: 13,
    md: 15,
    lg: 17,
    xl: 20,
    xxl: 26,
    hero: 36,
  },
  weights: {
    light:    "300" as const,
    regular:  "400" as const,
    medium:   "500" as const,
    semibold: "600" as const,
    bold:     "700" as const,
    black:    "900" as const,
  },
};

export const RADIUS = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  full: 999,
};

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
};
