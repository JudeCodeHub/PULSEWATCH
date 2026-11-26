"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Feedback } from "../ui";

type VerificationState = "checking" | "verified" | "invalid";

export function VerificationStatus({ token }: { token: string | undefined }) {
  const [state, setState] = useState<VerificationState>(
    token ? "checking" : "invalid",
  );
  const [message, setMessage] = useState(
    token
      ? "Verifying your email address…"
      : "The verification link is missing its token.",
  );

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    apiRequest<{ verified: true }>("/api/v1/auth/verify-email", {
      method: "POST",
      body: { token },
      signal: controller.signal,
    })
      .then(() => {
        setState("verified");
        setMessage("Your email address is verified. You can now sign in.");
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setState("invalid");
        setMessage(
          cause instanceof ApiError &&
            cause.code === "INVALID_VERIFICATION_TOKEN"
            ? "This verification link is invalid, expired, or already used."
            : "We could not verify this email address. Please try again.",
        );
      });
    return () => controller.abort();
  }, [token]);

  return (
    <div className="auth-form">
      <Feedback
        tone={
          state === "verified"
            ? "success"
            : state === "invalid"
              ? "error"
              : "info"
        }
      >
        {message}
      </Feedback>
      {state === "verified" && <Link href="/sign-in">Continue to sign in</Link>}
      {state === "invalid" && (
        <Link href="/register">Create a new account</Link>
      )}
    </div>
  );
}
