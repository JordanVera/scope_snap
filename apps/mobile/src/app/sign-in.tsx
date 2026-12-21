import { useClerk, useSignIn, useSignUp } from "@clerk/expo";
import { useSSO } from "@clerk/expo/experimental";
import { Banner, Button, TextField, useFieldTheme } from "@scopesnap/ui-native";
import { router, type Href } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Check } from "lucide-react-native";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Image, Pressable, Text, View } from "react-native";
import googleLogo from "../../assets/google-logo.png";
import { BrandStage } from "@/components/brand-stage";
import {
  emptyCollectValues,
  fieldFilled,
  methodLabel,
  planSignIn,
  planSignUp,
  readableError,
  signUpUpdate,
  verificationPrompt,
  type CodeMethod,
  type CollectField,
  type CollectValues,
  type SignInPlan,
} from "@/auth/sign-in-continuation";

type ActiveSignIn = ReturnType<typeof useSignIn>["signIn"];
type ActiveSignUp = ReturnType<typeof useSignUp>["signUp"];

type Phase =
  | { name: "credentials" }
  | {
      name: "verify";
      plan: Extract<SignInPlan, { kind: "verify" }>;
      delivery: "sending" | "sent" | "failed" | "none";
    }
  | { name: "new_password" }
  | {
      name: "sign_up_code";
      channel: "email" | "phone";
      delivery: "sending" | "sent" | "failed";
    }
  | { name: "collect"; fields: CollectField[] };

type AuthControl = "google" | "submit" | "resend" | "reset" | CodeMethod;

export default function SignInScreen() {
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const { setActive } = useClerk();
  const { startSSOFlow } = useSSO();
  const attemptRef = useRef<ActiveSignIn>(signIn);
  const signUpRef = useRef<ActiveSignUp>(signUp);
  const [phase, setPhase] = useState<Phase>({ name: "credentials" });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [nextPassword, setNextPassword] = useState("");
  const [details, setDetails] = useState<CollectValues>(emptyCollectValues);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [activeControl, setActiveControl] = useState<{
    phase: Phase["name"];
    control: AuthControl;
  } | null>(null);
  const { onAction } = useFieldTheme();

  useEffect(() => {
    void WebBrowser.warmUpAsync().catch(() => undefined);
    return () => {
      void WebBrowser.coolDownAsync().catch(() => undefined);
    };
  }, []);

  async function activateSession(resource: { finalize: ActiveSignIn["finalize"] }) {
    let navigated = false;
    const finalized = await resource.finalize({
      navigate: ({ decorateUrl }) => {
        navigated = true;
        const url = decorateUrl("/");
        if (url.startsWith("http") && typeof globalThis.location !== "undefined") {
          globalThis.location.assign(url);
          return;
        }
        router.replace(url as Href);
      },
    });
    if (finalized.error) {
      setMessage(
        readableError(finalized.error, "The session could not be saved on this device."),
      );
      return;
    }
    if (!navigated) {
      router.replace("/");
    }
  }

  async function deliverCode(resource: ActiveSignIn, method: CodeMethod) {
    if (method === "email_code") {
      return resource.mfa.sendEmailCode();
    }
    if (method === "phone_code") {
      return resource.mfa.sendPhoneCode();
    }
    return { error: null };
  }

  async function presentSignIn(resource: ActiveSignIn, preferred?: CodeMethod) {
    if (resource.existingSession?.sessionId) {
      if (!setActive) {
        setMessage("The session could not be saved on this device.");
        return;
      }
      await setActive({ session: resource.existingSession.sessionId });
      router.replace("/");
      return;
    }

    const plan = planSignIn(resource.status, resource.supportedSecondFactors, preferred);
    if (plan.kind === "complete") {
      await activateSession(resource);
      return;
    }
    if (plan.kind === "new_password") {
      setNextPassword("");
      setPhase({ name: "new_password" });
      setMessage(null);
      return;
    }
    if (plan.kind === "blocked") {
      setMessage(plan.message);
      return;
    }

    setCode("");
    if (!plan.sendsCode) {
      setPhase({ name: "verify", plan, delivery: "none" });
      setMessage(null);
      return;
    }

    setPhase({ name: "verify", plan, delivery: "sending" });
    setMessage(null);
    const sent = await deliverCode(resource, plan.method);
    if (sent.error) {
      setPhase({ name: "verify", plan, delivery: "failed" });
      setMessage(readableError(sent.error, "The code could not be sent."));
      return;
    }
    setPhase({ name: "verify", plan, delivery: "sent" });
  }

  async function presentSignUp(resource: ActiveSignUp) {
    signUpRef.current = resource;
    const plan = planSignUp(
      resource.status,
      resource.missingFields,
      resource.unverifiedFields,
    );
    if (plan.kind === "complete") {
      await activateSession(resource);
      return;
    }
    if (plan.kind === "collect") {
      setDetails(emptyCollectValues());
      setPhase({ name: "collect", fields: plan.fields });
      setMessage(null);
      return;
    }
    if (plan.kind === "blocked") {
      setMessage(plan.message);
      return;
    }

    const channel = plan.kind === "verify_phone" ? "phone" : "email";
    setCode("");
    setPhase({ name: "sign_up_code", channel, delivery: "sending" });
    setMessage(null);
    const sent =
      channel === "phone"
        ? await resource.verifications.sendPhoneCode()
        : await resource.verifications.sendEmailCode();
    if (sent.error) {
      setPhase({ name: "sign_up_code", channel, delivery: "failed" });
      setMessage(readableError(sent.error, "The code could not be sent."));
      return;
    }
    setPhase({ name: "sign_up_code", channel, delivery: "sent" });
  }

  async function continueWithGoogle() {
    setMessage(null);
    setPending(true);
    try {
      const {
        createdSessionId,
        authSessionResult,
        signIn: googleSignIn,
        signUp: googleSignUp,
      } = await startSSOFlow({
        strategy: "oauth_google",
      });

      if (
        createdSessionId ||
        googleSignIn?.existingSession ||
        googleSignUp?.existingSession
      ) {
        router.replace("/");
        return;
      }

      if (authSessionResult?.type !== "success") {
        if (authSessionResult?.type === "locked") {
          setMessage("Google sign-in is already open.");
        }
        return;
      }

      if (googleSignUp?.status === "missing_requirements") {
        await presentSignUp(googleSignUp);
        return;
      }

      if (googleSignIn) {
        attemptRef.current = googleSignIn;
        await presentSignIn(googleSignIn);
        return;
      }

      setMessage("Google sign-in did not finish. Try again.");
    } catch (error) {
      setMessage(readableError(error, "Google sign-in failed. Try again."));
    } finally {
      setPending(false);
    }
  }

  async function submitPassword() {
    setMessage(null);
    setPending(true);
    try {
      attemptRef.current = signIn;
      const attempt = await signIn.password({
        identifier: email.trim(),
        password,
      });
      if (attempt.error) {
        setMessage(
          readableError(attempt.error, "Sign-in failed. Check the email and password."),
        );
        return;
      }
      setPassword("");
      await presentSignIn(signIn);
    } catch (error) {
      setMessage(readableError(error, "Sign-in failed. Check the email and password."));
    } finally {
      setPending(false);
    }
  }

  async function submitCode() {
    const resource = attemptRef.current;
    if (phase.name !== "verify") {
      return;
    }
    const statusBefore = resource.status;
    setMessage(null);
    setPending(true);
    try {
      const verified =
        phase.plan.method === "email_code"
          ? await resource.mfa.verifyEmailCode({ code: code.trim() })
          : phase.plan.method === "phone_code"
            ? await resource.mfa.verifyPhoneCode({ code: code.trim() })
            : phase.plan.method === "totp"
              ? await resource.mfa.verifyTOTP({ code: code.trim() })
              : await resource.mfa.verifyBackupCode({ code: code.trim() });
      if (verified.error) {
        setMessage(readableError(verified.error, "That code was not accepted."));
        return;
      }
      if (
        resource.status === statusBefore &&
        (resource.status === "needs_client_trust" ||
          resource.status === "needs_second_factor")
      ) {
        setMessage("That code was not accepted.");
        return;
      }
      await presentSignIn(resource);
    } catch (error) {
      setMessage(readableError(error, "That code was not accepted."));
    } finally {
      setPending(false);
    }
  }

  async function submitNewPassword() {
    setMessage(null);
    setPending(true);
    try {
      const submitted = await attemptRef.current.resetPasswordEmailCode.submitPassword({
        password: nextPassword,
      });
      if (submitted.error) {
        setMessage(readableError(submitted.error, "That password was not accepted."));
        return;
      }
      setNextPassword("");
      await presentSignIn(attemptRef.current);
    } catch (error) {
      setMessage(readableError(error, "That password was not accepted."));
    } finally {
      setPending(false);
    }
  }

  async function submitSignUpCode() {
    if (phase.name !== "sign_up_code") {
      return;
    }
    setMessage(null);
    setPending(true);
    try {
      const account = signUpRef.current;
      const verified =
        phase.channel === "phone"
          ? await account.verifications.verifyPhoneCode({ code: code.trim() })
          : await account.verifications.verifyEmailCode({ code: code.trim() });
      if (verified.error) {
        setMessage(readableError(verified.error, "That code was not accepted."));
        return;
      }
      await presentSignUp(account);
    } catch (error) {
      setMessage(readableError(error, "That code was not accepted."));
    } finally {
      setPending(false);
    }
  }

  async function resendSignUpCode() {
    if (phase.name !== "sign_up_code") {
      return;
    }
    setPending(true);
    setMessage(null);
    setPhase({ name: "sign_up_code", channel: phase.channel, delivery: "sending" });
    try {
      const account = signUpRef.current;
      const sent =
        phase.channel === "phone"
          ? await account.verifications.sendPhoneCode()
          : await account.verifications.sendEmailCode();
      if (sent.error) {
        setPhase({ name: "sign_up_code", channel: phase.channel, delivery: "failed" });
        setMessage(readableError(sent.error, "The code could not be sent."));
        return;
      }
      setPhase({ name: "sign_up_code", channel: phase.channel, delivery: "sent" });
    } catch (error) {
      setPhase({ name: "sign_up_code", channel: phase.channel, delivery: "failed" });
      setMessage(readableError(error, "The code could not be sent."));
    } finally {
      setPending(false);
    }
  }

  async function submitDetails() {
    if (phase.name !== "collect") {
      return;
    }
    const update = signUpUpdate(phase.fields, details);
    if (!update.ok) {
      setMessage(update.message);
      return;
    }
    setMessage(null);
    setPending(true);
    try {
      const account = signUpRef.current;
      const saved = await account.update(update.params);
      if (saved.error) {
        setMessage(readableError(saved.error, "Those details could not be saved."));
        return;
      }
      await presentSignUp(account);
    } catch (error) {
      setMessage(readableError(error, "Those details could not be saved."));
    } finally {
      setPending(false);
    }
  }

  async function startOver() {
    setPending(true);
    setMessage(null);
    try {
      await attemptRef.current.reset();
      await signUpRef.current.reset();
    } catch (error) {
      setMessage(readableError(error, "Sign-in could not be restarted."));
    } finally {
      attemptRef.current = signIn;
      signUpRef.current = signUp;
      setPhase({ name: "credentials" });
      setCode("");
      setNextPassword("");
      setDetails(emptyCollectValues());
      setPending(false);
    }
  }

  const subtitle =
    phase.name === "verify"
      ? phase.plan.reason === "device"
        ? "Confirm this phone to finish signing in."
        : "This account needs a second check."
      : phase.name === "new_password"
        ? "Choose a new password for this account."
        : phase.name === "sign_up_code" || phase.name === "collect"
          ? "Finish creating the account on this phone."
          : "Use Google or your ScopeSnap company account.";

  const detailsReady =
    phase.name === "collect" &&
    phase.fields.every((field) => fieldFilled(field, details));

  function buttonState(control: AuthControl, onPress: () => void, disabled = false) {
    return {
      busy:
        pending &&
        activeControl?.phase === phase.name &&
        activeControl.control === control,
      disabled: pending || disabled,
      onPress: () => {
        setActiveControl({ phase: phase.name, control });
        onPress();
      },
    };
  }

  return (
    <SignInChrome phase={phase} subtitle={subtitle}>
      {phase.name === "credentials" ? (
        <>
          <Button
            label="Continue with Google"
            variant="secondary"
            {...buttonState("google", () => void continueWithGoogle())}
            icon={
              <Image
                accessible={false}
                accessibilityIgnoresInvertColors
                source={googleLogo}
                className="h-5 w-5 shrink-0"
                resizeMode="contain"
              />
            }
          />
          <View className="flex-row items-center gap-3">
            <View className="h-px flex-1 bg-border" />
            <Text className="shrink text-center font-sans text-xs uppercase tracking-widest text-muted">
              or with email
            </Text>
            <View className="h-px flex-1 bg-border" />
          </View>
          <TextField
            autoCapitalize="none"
            autoComplete="email"
            editable={!pending}
            keyboardType="email-address"
            label="Email"
            onChangeText={setEmail}
            value={email}
          />
          <TextField
            editable={!pending}
            label="Password"
            onChangeText={setPassword}
            secureTextEntry
            value={password}
          />
          <Button
            label="Continue"
            {...buttonState("submit", () => void submitPassword())}
          />
        </>
      ) : null}

      {phase.name === "verify" ? (
        <>
          <Text
            accessibilityLiveRegion="polite"
            className="font-sans text-base text-muted"
          >
            {verificationPrompt(
              phase.plan.method,
              phase.plan.safeIdentifier,
              phase.delivery,
            )}
          </Text>
          <TextField
            autoCapitalize="none"
            autoComplete={phase.plan.method === "backup_code" ? "off" : "one-time-code"}
            autoCorrect={false}
            editable={!pending}
            keyboardType={phase.plan.method === "backup_code" ? "default" : "number-pad"}
            label="Code"
            onChangeText={setCode}
            textContentType={phase.plan.method === "backup_code" ? "none" : "oneTimeCode"}
            value={code}
          />
          <Button
            label="Continue"
            {...buttonState("submit", () => void submitCode(), code.trim().length === 0)}
          />
          {phase.plan.sendsCode ? (
            <Button
              label="Resend code"
              variant="ghost"
              {...buttonState("resend", () => {
                setPending(true);
                void presentSignIn(attemptRef.current, phase.plan.method).finally(() =>
                  setPending(false),
                );
              })}
            />
          ) : null}
          {phase.plan.alternatives.map((alternative) => (
            <Button
              key={alternative.method}
              label={`Use ${methodLabel(alternative.method)}`}
              variant="ghost"
              {...buttonState(alternative.method, () => {
                setPending(true);
                void presentSignIn(attemptRef.current, alternative.method).finally(() =>
                  setPending(false),
                );
              })}
            />
          ))}
        </>
      ) : null}

      {phase.name === "new_password" ? (
        <>
          <TextField
            autoComplete="new-password"
            editable={!pending}
            label="New password"
            onChangeText={setNextPassword}
            secureTextEntry
            textContentType="newPassword"
            value={nextPassword}
          />
          <Button
            label="Save password"
            {...buttonState(
              "submit",
              () => void submitNewPassword(),
              nextPassword.length === 0,
            )}
          />
        </>
      ) : null}

      {phase.name === "sign_up_code" ? (
        <>
          <Text
            accessibilityLiveRegion="polite"
            className="font-sans text-base text-muted"
          >
            {phase.delivery === "failed"
              ? "The code could not be sent."
              : phase.delivery === "sent"
                ? phase.channel === "phone"
                  ? "Enter the code sent to your phone."
                  : "Enter the code sent to your email."
                : phase.channel === "phone"
                  ? "Sending a code to your phone."
                  : "Sending a code to your email."}
          </Text>
          <TextField
            autoComplete="one-time-code"
            editable={!pending}
            keyboardType="number-pad"
            label="Code"
            onChangeText={setCode}
            textContentType="oneTimeCode"
            value={code}
          />
          <Button
            label="Continue"
            {...buttonState(
              "submit",
              () => void submitSignUpCode(),
              code.trim().length === 0,
            )}
          />
          <Button
            label="Resend code"
            variant="ghost"
            {...buttonState("resend", () => void resendSignUpCode())}
          />
        </>
      ) : null}

      {phase.name === "collect" ? (
        <>
          {phase.fields.map((field) =>
            field === "legal_accepted" ? (
              <Pressable
                key={field}
                accessibilityRole="checkbox"
                accessibilityState={{
                  checked: details.legal_accepted,
                  disabled: pending,
                }}
                disabled={pending}
                onPress={() =>
                  setDetails((current) => ({
                    ...current,
                    legal_accepted: !current.legal_accepted,
                  }))
                }
                className="min-h-12 flex-row items-center gap-3 rounded-md p-2 active:bg-accent disabled:opacity-50"
              >
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  className={
                    details.legal_accepted
                      ? "h-6 w-6 shrink-0 items-center justify-center rounded-sm border border-primary bg-primary"
                      : "h-6 w-6 shrink-0 rounded-sm border border-muted bg-surface"
                  }
                >
                  {details.legal_accepted ? <Check color={onAction} size={16} /> : null}
                </View>
                <Text className="flex-1 font-sans text-base text-foreground">
                  I accept the account terms
                </Text>
              </Pressable>
            ) : (
              <TextField
                key={field}
                autoCapitalize={
                  field === "email_address" || field === "username" ? "none" : "words"
                }
                autoComplete={
                  field === "email_address"
                    ? "email"
                    : field === "password"
                      ? "new-password"
                      : "off"
                }
                editable={!pending}
                keyboardType={
                  field === "email_address"
                    ? "email-address"
                    : field === "phone_number"
                      ? "phone-pad"
                      : "default"
                }
                label={collectLabel(field)}
                onChangeText={(value) =>
                  setDetails((current) => ({ ...current, [field]: value }))
                }
                secureTextEntry={field === "password"}
                value={details[field]}
              />
            ),
          )}
          <Button
            label="Continue"
            {...buttonState("submit", () => void submitDetails(), !detailsReady)}
          />
        </>
      ) : null}

      {phase.name !== "credentials" ? (
        <Button
          label="Start over"
          variant="ghost"
          {...buttonState("reset", () => void startOver())}
        />
      ) : null}

      {message ? <Banner title={message} tone="danger" /> : null}
      <View nativeID="clerk-captcha" />
    </SignInChrome>
  );
}

function SignInChrome({
  phase,
  subtitle,
  children,
}: {
  phase: Phase;
  subtitle: string;
  children: ReactNode;
}) {
  const heading =
    phase.name === "credentials"
      ? "Sign in"
      : phase.name === "verify"
        ? phase.plan.reason === "device"
          ? "Confirm this phone"
          : "Second check"
        : phase.name === "new_password"
          ? "New password"
          : "Create account";

  return (
    <BrandStage
      compactHero={phase.name !== "credentials"}
      heading={heading}
      subtitle={subtitle}
    >
      {children}
    </BrandStage>
  );
}

function collectLabel(field: Exclude<CollectField, "legal_accepted">): string {
  if (field === "email_address") {
    return "Email";
  }
  if (field === "phone_number") {
    return "Phone";
  }
  if (field === "first_name") {
    return "First name";
  }
  if (field === "last_name") {
    return "Last name";
  }
  if (field === "username") {
    return "Username";
  }
  return "Password";
}
