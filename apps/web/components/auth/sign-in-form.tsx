"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { queryStore } from "../../lib/query-store";
import { Button, Feedback, Field } from "../ui";

interface CurrentSession {
  authenticated: true;
  userId: string;
  expiresAt: string;
}

export function SignInForm({ returnTo }: { returnTo: string }) {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError>();

  useEffect(() => {
    const controller = new AbortController();
    apiRequest<CurrentSession>("/api/v1/auth/session", {
      signal: controller.signal,
    })
      .then(() => router.replace(returnTo))
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        if (cause instanceof ApiError && cause.status !== 401) setError(cause);
        setChecking(false);
      });
    return () => controller.abort();
  }, [returnTo, router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(undefined);
    const data = new FormData(event.currentTarget);
    try {
      await apiRequest<{ authenticated: true; expiresAt: string }>(
        "/api/v1/auth/login",
        {
          method: "POST",
          body: {
            email: data.get("email"),
            password: data.get("password"),
          },
        },
      );
      queryStore.clear();
      router.replace(returnTo);
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause
          : new ApiError(0, "NETWORK_ERROR", "Sign in could not be completed."),
      );
      setPending(false);
    }
  }

  if (checking) return <Feedback>Checking your session…</Feedback>;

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
      <Field
        label="Password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
        error={error?.fieldErrors?.password?.[0]}
      />
      <Button type="submit" loading={pending}>
        Sign in
      </Button>
      <div className="auth-links">
        <Link href="/forgot-password">Forgot password?</Link>
        <Link href="/register">Create account</Link>
      </div>
    </form>
  );
}
