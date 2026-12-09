"use client";

import { useState } from "react";

export function ThemeToggle() {
  const [theme, setTheme] = useState<"dark" | "light">("dark");

  function apply(next: "dark" | "light") {
    setTheme(next);
    document.documentElement.dataset.theme = next;
  }

  const nextTheme = theme === "dark" ? "light" : "dark";

  return (
    <button
      type="button"
      className="border-border text-muted hover:text-foreground min-h-12 rounded-md border px-3 text-sm"
      aria-pressed={theme === "light"}
      onClick={() => apply(nextTheme)}
    >
      {theme === "dark" ? "Light theme" : "Dark theme"}
    </button>
  );
}
