"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { queryStore } from "../../lib/query-store";
import { Button, Feedback, Field } from "../ui";

export function ResetPasswordForm({ token }: { token: string | undefined }) {
  const [pending, setPending] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [error, setError] = useState<string>();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") ?? "");
    if (password !== String(data.get("confirmation") ?? "")) {
      setError("Passwords do not match.");
      return;
    }
    setPending(true);
    setError(undefined);
    try {
      await apiRequest<{ completed: true }>(
        "/api/v1/auth/password-reset/complete",
        { method: "POST", body: { token, password } },
      );
      queryStore.clear();
      setCompleted(true);
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.code === "INVALID_RESET_TOKEN"
          ? "This reset link is invalid, expired, or already used."
          : cause instanceof ApiError
            ? cause.message
            : "The password could not be reset.",
      );
    } finally {
      setPending(false);
    }
  }

  if (!token) {
    return (
      <div className="auth-form">
        <Feedback tone="error">
          The password reset link is missing its token.
        </Feedback>
        <Link href="/forgot-password">Request another reset link</Link>
      </div>
    );
  }
  if (completed) {
    return (
      <div className="auth-form">
        <Feedback tone="success">
          Your password was changed and existing sessions were signed out.
        </Feedback>
        <Link href="/sign-in">Sign in with your new password</Link>
      </div>
    );
  }

  return (
    <form className="auth-form" onSubmit={submit} noValidate>
      {error && <Feedback tone="error">{error}</Feedback>}
      <Field
        label="New password"
        hint="Use at least 12 characters."
        name="password"
        type="password"
        autoComplete="new-password"
        minLength={12}
        required
      />
      <Field
        label="Confirm new password"
        name="confirmation"
        type="password"
        autoComplete="new-password"
        minLength={12}
        required
      />
      <Button type="submit" loading={pending}>
        Reset password
      </Button>
    </form>
  );
}
