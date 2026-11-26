import { ForgotPasswordForm } from "../../components/auth/forgot-password-form";

export default function ForgotPasswordPage() {
  return (
    <main className="auth-page">
      <div className="auth-card">
        <p className="eyebrow">Account recovery</p>
        <h1>Reset your password</h1>
        <p>Enter your email address to request a secure reset link.</p>
        <ForgotPasswordForm />
      </div>
    </main>
  );
}
