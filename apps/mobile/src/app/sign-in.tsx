import { useSignIn } from "@clerk/expo";
import { useSSO } from "@clerk/expo/experimental";
import { palette } from "@scopesnap/design-tokens";
import { Button, Screen } from "@scopesnap/ui-native";
import { router } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useState } from "react";
import { Pressable, Text, TextInput, useColorScheme, View } from "react-native";

function messageFromUnknown(error: unknown): string {
  if (typeof error === "object" && error !== null) {
    if ("longMessage" in error && typeof error.longMessage === "string" && error.longMessage.length > 0) {
      return error.longMessage;
    }
    if ("message" in error && typeof error.message === "string" && error.message.length > 0) {
      return error.message;
    }
  }
  return "Google sign-in failed. Try again.";
}

export default function SignInScreen() {
  const { signIn } = useSignIn();
  const { startSSOFlow } = useSSO();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const scheme = useColorScheme();
  const placeholderColor = scheme === "light" ? palette.light.muted : palette.muted;

  useEffect(() => {
    void WebBrowser.warmUpAsync().catch(() => undefined);
    return () => {
      void WebBrowser.coolDownAsync().catch(() => undefined);
    };
  }, []);

  async function continueWithGoogle() {
    setMessage(null);
    setPending(true);
    try {
      const { createdSessionId, authSessionResult, signIn: googleSignIn, signUp } = await startSSOFlow({
        strategy: "oauth_google",
      });

      if (createdSessionId) {
        router.replace("/");
        return;
      }

      if (authSessionResult?.type !== "success") {
        if (authSessionResult?.type === "locked") {
          setMessage("Google sign-in is already open.");
        }
        return;
      }

      if (signUp?.status === "missing_requirements") {
        setMessage("Google did not provide everything this account needs. Finish sign-up on the web for now.");
        return;
      }

      if (
        googleSignIn?.status === "needs_second_factor" ||
        googleSignIn?.status === "needs_client_trust" ||
        googleSignIn?.status === "needs_new_password"
      ) {
        setMessage("Additional verification is required. Finish sign-in on the web for now.");
        return;
      }

      setMessage("Google sign-in did not finish. Try again.");
    } catch (error) {
      setMessage(messageFromUnknown(error));
    } finally {
      setPending(false);
    }
  }

  async function submit() {
    setMessage(null);
    setPending(true);
    try {
      const attempt = await signIn.password({
        identifier: email.trim(),
        password,
      });
      if (attempt.error) {
        setMessage(attempt.error.message || "Sign-in failed. Check the email and password.");
        return;
      }

      if (signIn.status !== "complete") {
        setMessage("Additional verification is required. Finish sign-in on the web for now.");
        return;
      }

      const finalized = await signIn.finalize();
      if (finalized.error) {
        setMessage(finalized.error.message || "The session could not be saved on this device.");
        return;
      }

      router.replace("/");
    } finally {
      setPending(false);
    }
  }

  return (
    <Screen safeBottom title="Sign in" subtitle="Use Google or your ScopeSnap company account.">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: pending }}
        disabled={pending}
        onPress={() => void continueWithGoogle()}
        className="min-h-12 items-center justify-center rounded-md border border-border bg-surface px-5 active:opacity-80 disabled:opacity-50"
      >
        <Text className="font-sans text-base text-foreground">Continue with Google</Text>
      </Pressable>
      <View className="flex-row items-center gap-3">
        <View className="h-px flex-1 bg-border" />
        <Text className="font-sans text-sm text-muted">or</Text>
        <View className="h-px flex-1 bg-border" />
      </View>
      <TextInput
        autoCapitalize="none"
        autoComplete="email"
        editable={!pending}
        keyboardType="email-address"
        onChangeText={setEmail}
        placeholder="Email"
        placeholderTextColor={placeholderColor}
        value={email}
        className="min-h-12 rounded-md border border-border bg-surface px-4 font-sans text-base text-foreground"
      />
      <TextInput
        editable={!pending}
        onChangeText={setPassword}
        placeholder="Password"
        placeholderTextColor={placeholderColor}
        secureTextEntry
        value={password}
        className="min-h-12 rounded-md border border-border bg-surface px-4 font-sans text-base text-foreground"
      />
      <Button disabled={pending} label="Continue" onPress={() => void submit()} />
      {message ? <Text className="font-sans text-sm text-danger">{message}</Text> : null}
    </Screen>
  );
}
