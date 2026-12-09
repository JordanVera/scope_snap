"use client";

import { useState } from "react";

export function ThemeToggle() {
  const [theme, setTheme] = useState<"dark" | "light">("dark");

  function apply(next: "dark" | "light") {
    setTheme(next);
    document.documentElement.dataset.theme = next;
  }

  return (
    <button
      type="button"
      className="border-border text-muted hover:text-foreground rounded-md border px-3 py-2 text-sm"
      onClick={() => apply(theme === "dark" ? "light" : "dark")}
    >
      {theme === "dark" ? "Light theme" : "Dark theme"}
    </button>
  );
}
