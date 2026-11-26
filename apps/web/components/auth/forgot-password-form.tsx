"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Feedback, Field } from "../ui";

export function ForgotPasswordForm() {
  const [pending, setPending] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState<ApiError>();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(undefined);
    const data = new FormData(event.currentTarget);
    try {
      await apiRequest<{ accepted: true }>(
        "/api/v1/auth/password-reset/request",
        { method: "POST", body: { email: data.get("email") } },
      );
      setAccepted(true);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause
          : new ApiError(
              0,
              "NETWORK_ERROR",
              "The request could not be completed.",
            ),
      );
    } finally {
      setPending(false);
    }
  }

  if (accepted) {
    return (
      <div className="auth-form">
        <Feedback tone="success">
          If a verified account exists for that address, a password reset link
          has been sent.
        </Feedback>
        <Link href="/sign-in">Return to sign in</Link>
      </div>
    );
  }

  return (
    <form className="auth-form" onSubmit={submit} noValidate>
      {error && <Feedback tone="error">{error.message}</Feedback>}
      <Field
        label="Email address"
        name="email"
        type="email"
        autoComplete="email"
        required
        error={error?.fieldErrors?.email?.[0]}
      />
      <Button type="submit" loading={pending}>
        Send reset link
      </Button>
      <Link href="/sign-in">Return to sign in</Link>
    </form>
  );
}
