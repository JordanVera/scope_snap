import type { Metadata } from "next";
import { Inter, Sora } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import { AuthControls } from "@/components/auth-controls";
import { clerkAppearance } from "@/components/clerk-appearance";
import { Lockup } from "@/components/logo";
import { SiteChrome } from "@/components/site-chrome";
import { ThemeToggle } from "@/components/theme-toggle";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
  display: "swap",
});

const sora = Sora({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sora",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ScopeSnap",
  description:
    "ScopeSnap is an AI-powered estimating platform for residential and commercial general contractors—built to capture the job, price it accurately, and close faster.",
};

const publishableKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const frame = (
    <>
      <SiteChrome>
        <header className="border-border flex items-center justify-between border-b px-8 py-8">
          <a href="/" className="inline-flex min-h-12 items-center">
            <Lockup />
          </a>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            {publishableKey ? <AuthControls /> : null}
          </div>
        </header>
      </SiteChrome>
      {children}
    </>
  );

  return (
    <html lang="en" data-theme="dark" className={`${inter.variable} ${sora.variable}`}>
      <body>
        {publishableKey ? (
          <ClerkProvider appearance={clerkAppearance} publishableKey={publishableKey}>
            {frame}
          </ClerkProvider>
        ) : (
          frame
        )}
      </body>
    </html>
  );
}
