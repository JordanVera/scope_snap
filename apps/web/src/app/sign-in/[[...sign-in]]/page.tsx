import { SignIn } from "@clerk/nextjs";
import { clerkAppearance } from "@/components/clerk-appearance";

export default function SignInPage() {
  if (!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY) {
    return (
      <main className="mx-auto max-w-lg px-6 py-20">
        <h1 className="text-3xl font-semibold">Sign in is not configured</h1>
        <p className="text-muted mt-4 text-sm leading-relaxed">
          Add Clerk keys to the environment and restart the web server. This screen does
          not create a local session.
        </p>
      </main>
    );
  }

  return (
    <main className="flex justify-center px-6 py-16">
      <SignIn appearance={clerkAppearance} />
    </main>
  );
}
