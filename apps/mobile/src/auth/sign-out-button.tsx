import { useClerk } from "@clerk/expo";
import { Banner, Button, ConfirmDialog, useFieldTheme } from "@scopesnap/ui-native";
import { LogOut } from "lucide-react-native";
import { useRef, useState } from "react";

export function SignOutButton() {
  const { signOut } = useClerk();
  const theme = useFieldTheme();
  const inFlight = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function endSession() {
    if (inFlight.current) return;
    inFlight.current = true;
    setConfirming(false);
    setPending(true);
    setFailed(false);
    try {
      await signOut();
    } catch {
      setFailed(true);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <>
      {failed ? (
        <Banner
          title="Could not sign out"
          detail="Check your connection and try again."
          tone="danger"
        />
      ) : null}
      <Button
        label={pending ? "Signing out…" : "Sign out of ScopeSnap"}
        variant="secondary"
        busy={pending}
        icon={<LogOut color={theme.ink} size={18} />}
        onPress={() => {
          if (!inFlight.current) setConfirming(true);
        }}
      />
      {confirming ? (
        <ConfirmDialog
          title="Sign out of ScopeSnap?"
          detail="You’ll need to sign in again to open your company. Signing out doesn’t delete captures stored on this phone."
          label="Sign out"
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            void endSession();
          }}
        />
      ) : null}
    </>
  );
}
