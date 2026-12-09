/**
 * ScopeSnap color roles. Dark is the default.
 * Muted is 68% Slate 200 (#E8EDF3) mixed into Charcoal 950 (#07090C).
 * Primary hover is the same hue as electric blue, one lightness step lighter.
 * Light muted is the inverse mix (68% Charcoal 950 into Slate 200).
 * Light borders are 22% Charcoal 950 mixed into Slate 200.
 */
export const palette = {
  background: "#07090C",
  surface: "#0D1117",
  surface2: "#161C24",
  border: "#232836",
  foreground: "#E8EDF3",
  muted: "#A0A4A9",
  primary: "#0A84FF",
  primaryHover: "#3D9EFF",
  primaryForeground: "#E8EDF3",
  success: "#1F8A4C",
  warning: "#C4841D",
  danger: "#D92D20",
  recording: "#E10600",
  light: {
    background: "#E8EDF3",
    surface: "#FFFFFF",
    surface2: "#FFFFFF",
    border: "#B6BBC0",
    foreground: "#07090C",
    muted: "#4F5256",
  },
} as const;

/** Geometric S and the two viewfinder brackets. Electric blue when filled. */
export const mark = {
  viewBox: "34 23 112 126",
  upper: "M82 43H136V65H104L79 90H60V65L82 43Z",
  lower: "M97 128H43V106H75L100 81H119V106L97 128Z",
  bracketStart: "M38 27H72V37H48V59H38Z",
  bracketEnd: "M141 144H107V134H131V112H141Z",
} as const;
