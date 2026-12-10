export const codeMethods = ["email_code", "phone_code", "totp", "backup_code"] as const;

export type CodeMethod = (typeof codeMethods)[number];

export type FactorSnapshot = {
  strategy: string;
  safeIdentifier?: string;
};

export type VerificationMethod = {
  method: CodeMethod;
  safeIdentifier?: string;
};

export type SignInPlan =
  | { kind: "complete" }
  | { kind: "new_password" }
  | {
      kind: "verify";
      reason: "device" | "mfa";
      method: CodeMethod;
      safeIdentifier?: string;
      sendsCode: boolean;
      alternatives: VerificationMethod[];
    }
  | { kind: "blocked"; message: string };

const deviceOrder: readonly CodeMethod[] = ["email_code", "phone_code", "totp", "backup_code"];
const mfaOrder: readonly CodeMethod[] = ["totp", "phone_code", "email_code", "backup_code"];

export function planSignIn(
  status: string,
  factors: readonly FactorSnapshot[],
  preferred?: CodeMethod,
): SignInPlan {
  if (status === "complete") {
    return { kind: "complete" };
  }
  if (status === "needs_new_password") {
    return { kind: "new_password" };
  }
  if (status === "needs_client_trust" || status === "needs_second_factor") {
    const reason = status === "needs_client_trust" ? "device" : "mfa";
    const order = reason === "device" ? deviceOrder : mfaOrder;
    const available = factors.filter((factor): factor is FactorSnapshot & { strategy: CodeMethod } =>
      isCodeMethod(factor.strategy),
    );
    const preferredFactor =
      preferred === undefined ? undefined : available.find((factor) => factor.strategy === preferred);
    const primary =
      preferredFactor ?? order.map((method) => available.find((factor) => factor.strategy === method)).find(Boolean);
    if (!primary) {
      const offered = factors.map((factor) => factor.strategy);
      const message =
        offered.length > 0
          ? `This sign-in offered ${offered.join(", ")}. This screen can collect an email code, a text message, an authenticator code, or a backup code.`
          : "Clerk asked for another check and did not offer a code or authenticator method.";
      return { kind: "blocked", message };
    }
    const alternatives: VerificationMethod[] = [];
    for (const method of order) {
      if (method === primary.strategy) {
        continue;
      }
      const factor = available.find((candidate) => candidate.strategy === method);
      if (factor) {
        alternatives.push({ method, safeIdentifier: factor.safeIdentifier });
      }
    }
    return {
      kind: "verify",
      reason,
      method: primary.strategy,
      safeIdentifier: primary.safeIdentifier,
      sendsCode: primary.strategy === "email_code" || primary.strategy === "phone_code",
      alternatives,
    };
  }
  if (status === "needs_protect_check") {
    return {
      kind: "blocked",
      message: "Clerk asked for a Protect challenge. This phone cannot complete that check.",
    };
  }
  return { kind: "blocked", message: "Sign-in stopped before a session was created." };
}

export function verificationPrompt(
  method: CodeMethod,
  safeIdentifier: string | undefined,
  delivery: "sending" | "sent" | "failed" | "none",
): string {
  if (method === "totp") {
    return "Enter the code from your authenticator app.";
  }
  if (method === "backup_code") {
    return "Enter one of your backup codes.";
  }
  const target = safeIdentifier ?? (method === "phone_code" ? "your phone" : "your email");
  if (delivery === "failed") {
    return `The code could not be sent to ${target}.`;
  }
  if (delivery === "sent") {
    return `Enter the code sent to ${target}.`;
  }
  return `Sending a code to ${target}.`;
}

export function methodLabel(method: CodeMethod): string {
  if (method === "email_code") {
    return "Email code";
  }
  if (method === "phone_code") {
    return "Text message";
  }
  if (method === "totp") {
    return "Authenticator app";
  }
  return "Backup code";
}

export const collectFields = [
  "email_address",
  "phone_number",
  "first_name",
  "last_name",
  "username",
  "password",
  "legal_accepted",
] as const;

export type CollectField = (typeof collectFields)[number];

export type SignUpPlan =
  | { kind: "complete" }
  | { kind: "verify_email" }
  | { kind: "verify_phone" }
  | { kind: "collect"; fields: CollectField[] }
  | { kind: "blocked"; message: string };

export function planSignUp(status: string, missing: readonly string[], unverified: readonly string[]): SignUpPlan {
  if (status === "complete" || (missing.length === 0 && unverified.length === 0)) {
    return { kind: "complete" };
  }
  const fields = collectFields.filter((field) => missing.includes(field));
  if (fields.length > 0) {
    return { kind: "collect", fields: [...fields] };
  }
  if (unverified.includes("email_address")) {
    return { kind: "verify_email" };
  }
  if (unverified.includes("phone_number")) {
    return { kind: "verify_phone" };
  }
  const leftover = [...missing, ...unverified];
  return {
    kind: "blocked",
    message: `The account still needs ${leftover.join(", ")}.`,
  };
}

export type CollectValues = {
  email_address: string;
  phone_number: string;
  first_name: string;
  last_name: string;
  username: string;
  password: string;
  legal_accepted: boolean;
};

export function emptyCollectValues(): CollectValues {
  return {
    email_address: "",
    phone_number: "",
    first_name: "",
    last_name: "",
    username: "",
    password: "",
    legal_accepted: false,
  };
}

export function fieldFilled(field: CollectField, values: CollectValues): boolean {
  if (field === "legal_accepted") {
    return values.legal_accepted;
  }
  return values[field].trim().length > 0;
}

export type SignUpUpdate =
  | {
      ok: true;
      params: {
        emailAddress?: string;
        phoneNumber?: string;
        firstName?: string;
        lastName?: string;
        username?: string;
        password?: string;
        legalAccepted?: boolean;
      };
    }
  | { ok: false; message: string };

export function signUpUpdate(fields: readonly CollectField[], values: CollectValues): SignUpUpdate {
  const missing = fields.find((field) => !fieldFilled(field, values));
  if (missing) {
    return { ok: false, message: "Fill in every field to continue." };
  }
  return {
    ok: true,
    params: {
      emailAddress: fields.includes("email_address") ? values.email_address.trim() : undefined,
      phoneNumber: fields.includes("phone_number") ? values.phone_number.trim() : undefined,
      firstName: fields.includes("first_name") ? values.first_name.trim() : undefined,
      lastName: fields.includes("last_name") ? values.last_name.trim() : undefined,
      username: fields.includes("username") ? values.username.trim() : undefined,
      password: fields.includes("password") ? values.password : undefined,
      legalAccepted: fields.includes("legal_accepted") ? true : undefined,
    },
  };
}

export function readableError(error: unknown, fallback: string): string {
  if (typeof error !== "object" || error === null) {
    return fallback;
  }
  const record = error as { longMessage?: unknown; message?: unknown; errors?: unknown };
  if (typeof record.longMessage === "string" && record.longMessage.length > 0) {
    return record.longMessage;
  }
  if (Array.isArray(record.errors)) {
    const first: unknown = record.errors[0];
    if (typeof first === "object" && first !== null) {
      const nested = first as { longMessage?: unknown; message?: unknown };
      if (typeof nested.longMessage === "string" && nested.longMessage.length > 0) {
        return nested.longMessage;
      }
      if (typeof nested.message === "string" && nested.message.length > 0) {
        return nested.message;
      }
    }
  }
  if (typeof record.message === "string" && record.message.length > 0) {
    return record.message;
  }
  return fallback;
}

function isCodeMethod(value: string): value is CodeMethod {
  return codeMethods.some((method) => method === value);
}
