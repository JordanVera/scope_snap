import { useClerk } from "@clerk/expo";
import { Button } from "@scopesnap/ui-native";
import { useState } from "react";
import { Alert, Text } from "react-native";

export function SignOutButton() {
  const { signOut } = useClerk();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  function leave() {
    Alert.alert("Sign out", "This phone will need a sign-in before it can open your company again.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign out",
        style: "destructive",
        onPress: () => {
          void endSession();
        },
      },
    ]);
  }

  async function endSession() {
    setPending(true);
    setMessage(null);
    try {
      await signOut();
    } catch (error: unknown) {
      setMessage(error instanceof Error ? error.message : "Sign out failed. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {message ? <Text className="font-sans text-base text-muted">{message}</Text> : null}
      <Button label={pending ? "Signing out…" : "Sign out"} disabled={pending} onPress={leave} />
    </>
  );
}
