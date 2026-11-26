import { SessionManager } from "../../../components/auth/session-manager";

export default function SessionsPage() {
  return (
    <main>
      <p className="eyebrow">Account security</p>
      <h1>Sessions</h1>
      <SessionManager />
    </main>
  );
}
