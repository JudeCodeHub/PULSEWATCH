import { VerificationStatus } from "../../components/auth/verification-status";

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const tokenValue = (await searchParams).token;
  const token = Array.isArray(tokenValue) ? tokenValue[0] : tokenValue;
  return (
    <main className="auth-page">
      <div className="auth-card">
        <p className="eyebrow">Email verification</p>
        <h1>Verify your email</h1>
        <VerificationStatus token={token} />
      </div>
    </main>
  );
}
