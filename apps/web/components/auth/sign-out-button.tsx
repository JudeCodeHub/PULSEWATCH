"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { apiRequest } from "../../lib/api-client";
import { queryStore } from "../../lib/query-store";
import { Button } from "../ui";

export function SignOutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signOut() {
    setPending(true);
    setFailed(false);
    try {
      await apiRequest<void>("/api/v1/auth/logout", { method: "POST" });
      queryStore.clear();
      router.replace("/sign-in");
      router.refresh();
    } catch {
      setFailed(true);
      setPending(false);
    }
  }

  return (
    <div className="sign-out-control">
      <Button variant="secondary" loading={pending} onClick={signOut}>
        Sign out
      </Button>
      {failed && (
        <span role="alert" className="ui-field__error">
          Sign out failed. Try again.
        </span>
      )}
    </div>
  );
}
