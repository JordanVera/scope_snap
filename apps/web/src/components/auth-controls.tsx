import {
  OrganizationSwitcher,
  Show,
  SignInButton,
  SignUpButton,
  UserButton,
} from "@clerk/nextjs";
import { Suspense } from "react";

export function AuthControls() {
  return (
    <Suspense>
      <Show when="signed-out">
        <SignInButton mode="redirect">
          <button type="button" className="text-foreground min-h-12 px-3 text-sm">
            Sign in
          </button>
        </SignInButton>
        <SignUpButton mode="redirect">
          <button
            type="button"
            className="bg-primary text-primary-foreground hover:bg-primary-hover min-h-12 rounded-md px-4 text-sm font-medium"
          >
            Create account
          </button>
        </SignUpButton>
      </Show>
      <Show when="signed-in">
        <OrganizationSwitcher />
        <UserButton />
      </Show>
    </Suspense>
  );
}
