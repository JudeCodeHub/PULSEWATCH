import { RegistrationForm } from "../../components/auth/registration-form";

export default function RegisterPage() {
  return (
    <main className="auth-page">
      <div className="auth-card">
        <p className="eyebrow">PulseWatch account</p>
        <h1>Create your account</h1>
        <p>Start monitoring APIs after verifying your email address.</p>
        <RegistrationForm />
      </div>
    </main>
  );
}
