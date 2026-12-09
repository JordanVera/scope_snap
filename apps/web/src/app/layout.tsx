import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import { AuthControls } from "@/components/auth-controls";
import { ThemeToggle } from "@/components/theme-toggle";
import "./globals.css";

const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
});

export const metadata: Metadata = {
  title: "ScopeSnap",
  description: "Walk it. Capture it. Quote it.",
};

const publishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const frame = (
    <>
      <header className="border-border flex items-center justify-between border-b px-6 py-4">
        <a href="/" className="text-foreground text-sm tracking-[0.18em] uppercase">
          ScopeSnap
        </a>
        <div className="flex items-center gap-3">
          <ThemeToggle />
          {publishableKey ? <AuthControls /> : null}
        </div>
      </header>
      {children}
    </>
  );

  return (
    <html lang="en" data-theme="dark" className={`${geist.variable} ${geistMono.variable}`}>
      <body
        style={{
          ["--font-sans" as string]: "var(--font-geist), Geist, ui-sans-serif, system-ui",
          ["--font-mono" as string]: "var(--font-geist-mono), ui-monospace, monospace",
        }}
      >
        {publishableKey ? (
          <ClerkProvider publishableKey={publishableKey}>{frame}</ClerkProvider>
        ) : (
          frame
        )}
      </body>
    </html>
  );
}
