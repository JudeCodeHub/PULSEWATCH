"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Button, Feedback, Field } from "../ui";

interface RegisteredAccount {
  id: string;
  email: string;
  verified: boolean;
  createdAt: string;
}

export function RegistrationForm() {
  const [pending, setPending] = useState(false);
  const [email, setEmail] = useState("");
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState<ApiError>();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(undefined);
    const data = new FormData(event.currentTarget);
    try {
      const account = await apiRequest<RegisteredAccount>(
        "/api/v1/auth/register",
        {
          method: "POST",
          body: { email, password: data.get("password") },
        },
      );
      setEmail(account.email);
      setComplete(true);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause
          : new ApiError(
              0,
              "NETWORK_ERROR",
              "Registration could not be completed.",
            ),
      );
    } finally {
      setPending(false);
    }
  }

  if (complete) {
    return (
      <Feedback tone="success">
        Account created for <strong>{email}</strong>. Open the verification link
        sent to your email before signing in.
      </Feedback>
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
        value={email}
        onChange={(event) => setEmail(event.currentTarget.value)}
        error={error?.fieldErrors?.email?.[0]}
      />
      <Field
        label="Password"
        hint="Use at least 12 characters."
        name="password"
        type="password"
        autoComplete="new-password"
        minLength={12}
        required
        error={error?.fieldErrors?.password?.[0]}
      />
      <Button type="submit" loading={pending}>
        Create account
      </Button>
      <p>
        Already registered? <Link href="/sign-in">Sign in</Link>
      </p>
    </form>
  );
}
