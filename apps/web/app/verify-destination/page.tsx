import { DestinationVerification } from "../../components/alerts/destination-verification";

export default function VerifyDestinationPage() {
  return (
    <main className="auth-page">
      <p className="eyebrow">Alert destinations</p>
      <h1>Verify email destination</h1>
      <DestinationVerification />
    </main>
  );
}
