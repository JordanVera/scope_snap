import { describe, expect, it } from "vitest";
import {
  emptyCollectValues,
  fieldFilled,
  methodLabel,
  planSignIn,
  planSignUp,
  readableError,
  signUpUpdate,
  verificationPrompt,
} from "./sign-in-continuation";

describe("planSignIn", () => {
  it("finishes when Clerk already created the session", () => {
    expect(planSignIn("complete", [])).toEqual({ kind: "complete" });
  });

  it("asks for a new password when Clerk requires one", () => {
    expect(planSignIn("needs_new_password", [])).toEqual({ kind: "new_password" });
  });

  it("sends an email code for a new device and keeps a text message as a backup", () => {
    expect(
      planSignIn("needs_client_trust", [
        { strategy: "phone_code", safeIdentifier: "••• ••• 1234" },
        { strategy: "email_code", safeIdentifier: "v***@gmail.com" },
        { strategy: "email_link", safeIdentifier: "v***@gmail.com" },
      ]),
    ).toEqual({
      kind: "verify",
      reason: "device",
      method: "email_code",
      safeIdentifier: "v***@gmail.com",
      sendsCode: true,
      alternatives: [{ method: "phone_code", safeIdentifier: "••• ••• 1234" }],
    });
  });

  it("uses an authenticator code before a backup code when the account has both", () => {
    const plan = planSignIn("needs_second_factor", [
      { strategy: "backup_code" },
      { strategy: "totp" },
    ]);
    expect(plan).toMatchObject({
      kind: "verify",
      reason: "mfa",
      method: "totp",
      sendsCode: false,
      alternatives: [{ method: "backup_code" }],
    });
  });

  it("honors a chosen backup method", () => {
    expect(
      planSignIn(
        "needs_second_factor",
        [{ strategy: "totp" }, { strategy: "backup_code" }],
        "backup_code",
      ),
    ).toMatchObject({ method: "backup_code", alternatives: [{ method: "totp" }] });
  });

  it("names an unsupported factor instead of sending the person to the web", () => {
    expect(
      planSignIn("needs_client_trust", [
        { strategy: "email_link", safeIdentifier: "a***@x.com" },
      ]),
    ).toEqual({
      kind: "blocked",
      message:
        "This sign-in offered email_link. This screen can collect an email code, a text message, an authenticator code, or a backup code.",
    });
  });

  it("describes a Protect challenge as something this phone cannot run", () => {
    expect(planSignIn("needs_protect_check", []).kind).toBe("blocked");
  });
});

describe("verification copy", () => {
  it("tells the truth about whether the email code has been sent", () => {
    expect(verificationPrompt("email_code", "v***@gmail.com", "sending")).toBe(
      "Sending a code to v***@gmail.com.",
    );
    expect(verificationPrompt("email_code", "v***@gmail.com", "sent")).toBe(
      "Enter the code sent to v***@gmail.com.",
    );
    expect(verificationPrompt("email_code", "v***@gmail.com", "failed")).toBe(
      "The code could not be sent to v***@gmail.com.",
    );
  });

  it("labels the methods a person can switch to", () => {
    expect(methodLabel("totp")).toBe("Authenticator app");
    expect(methodLabel("backup_code")).toBe("Backup code");
  });
});

describe("planSignUp", () => {
  it("collects a missing email before asking for a code", () => {
    expect(
      planSignUp(
        "missing_requirements",
        ["email_address", "first_name"],
        ["email_address"],
      ),
    ).toEqual({
      kind: "collect",
      fields: ["email_address", "first_name"],
    });
  });

  it("verifies an email Google already supplied", () => {
    expect(planSignUp("missing_requirements", [], ["email_address"])).toEqual({
      kind: "verify_email",
    });
  });

  it("is complete when Clerk has nothing left", () => {
    expect(planSignUp("complete", [], [])).toEqual({ kind: "complete" });
  });

  it("reports a field this screen does not collect", () => {
    expect(planSignUp("missing_requirements", ["web3_wallet"], [])).toEqual({
      kind: "blocked",
      message: "The account still needs web3_wallet.",
    });
  });
});

describe("signUpUpdate", () => {
  it("rejects a blank required field", () => {
    const values = emptyCollectValues();
    expect(fieldFilled("email_address", values)).toBe(false);
    expect(signUpUpdate(["email_address"], values)).toEqual({
      ok: false,
      message: "Fill in every field to continue.",
    });
  });

  it("trims the email and records legal acceptance", () => {
    const values = {
      ...emptyCollectValues(),
      email_address: "  ada@example.com  ",
      legal_accepted: true,
    };
    expect(signUpUpdate(["email_address", "legal_accepted"], values)).toEqual({
      ok: true,
      params: {
        emailAddress: "ada@example.com",
        phoneNumber: undefined,
        firstName: undefined,
        lastName: undefined,
        username: undefined,
        password: undefined,
        legalAccepted: true,
      },
    });
  });
});

describe("readableError", () => {
  it("prefers Clerk's long message, including a nested API error", () => {
    expect(
      readableError(
        { message: "short", longMessage: "Use the longer message." },
        "fallback",
      ),
    ).toBe("Use the longer message.");
    expect(
      readableError({ errors: [{ longMessage: "Password is incorrect." }] }, "fallback"),
    ).toBe("Password is incorrect.");
    expect(readableError(null, "fallback")).toBe("fallback");
  });
});
