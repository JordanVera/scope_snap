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
          <button type="button" className="text-foreground px-3 py-2 text-sm">
            Sign in
          </button>
        </SignInButton>
        <SignUpButton mode="redirect">
          <button
            type="button"
            className="bg-primary text-primary-foreground rounded-md px-3 py-2 text-sm"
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
