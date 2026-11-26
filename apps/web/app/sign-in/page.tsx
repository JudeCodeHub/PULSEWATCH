import { SignInForm } from "../../components/auth/sign-in-form";

function safeReturnPath(value: string | string[] | undefined): string {
  const path = Array.isArray(value) ? value[0] : value;
  return path?.startsWith("/") && !path.startsWith("//") ? path : "/workspaces";
}

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const returnTo = safeReturnPath((await searchParams).next);
  return (
    <main className="auth-page">
      <div className="auth-card">
        <p className="eyebrow">PulseWatch account</p>
        <h1>Sign in</h1>
        <p>Continue to your monitoring workspaces.</p>
        <SignInForm returnTo={returnTo} />
      </div>
    </main>
  );
}
