"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ApiError, apiRequest } from "../../lib/api-client";
import { Feedback } from "../ui";

export function DestinationVerification() {
  const search = useSearchParams();
  const token = search.get("token");
  const [state, setState] = useState<"working" | "verified" | "error">(
    token ? "working" : "error",
  );
  const [message, setMessage] = useState(
    token
      ? "Verifying destination…"
      : "The destination verification link is incomplete.",
  );

  useEffect(() => {
    if (!token) return;
    void apiRequest<{ verified: boolean }>(
      "/api/v1/alert-destinations/verify-email",
      { method: "POST", body: { token } },
    )
      .then(() => {
        setState("verified");
        setMessage("Email destination verified. It can now receive alerts.");
      })
      .catch((cause: unknown) => {
        setState("error");
        setMessage(
          cause instanceof ApiError
            ? cause.message
            : "Destination verification failed.",
        );
      });
  }, [token]);

  return (
    <Feedback
      tone={
        state === "error" ? "error" : state === "verified" ? "success" : "info"
      }
    >
      {message}
    </Feedback>
  );
}
