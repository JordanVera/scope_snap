import type { ComponentProps } from "react";
import { ClerkProvider } from "@clerk/nextjs";

type ClerkAppearance = NonNullable<ComponentProps<typeof ClerkProvider>["appearance"]>;

/** Clerk follows the semantic tokens, including the light and dark toggle. */
export const clerkAppearance = {
  variables: {
    colorPrimary: "var(--primary)",
    colorPrimaryForeground: "var(--primary-foreground)",
    colorBackground: "var(--surface)",
    colorForeground: "var(--foreground)",
    colorMuted: "var(--surface-2)",
    colorMutedForeground: "var(--muted)",
    colorInput: "var(--surface-2)",
    colorInputForeground: "var(--foreground)",
    colorBorder: "var(--border)",
    colorNeutral: "var(--border)",
    colorDanger: "var(--danger)",
    colorSuccess: "var(--success)",
    colorWarning: "var(--warning)",
    colorRing: "var(--primary)",
    colorShadow: "var(--background)",
    borderRadius: "0.625rem",
    fontFamily: "var(--font-sans)",
    fontFamilyButtons: "var(--font-sans)",
  },
} satisfies ClerkAppearance;
