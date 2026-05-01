import Link from 'next/link';
import { AppHeader } from '@/components/AppHeader';

export default function LoginPage() {
  return (
    <main className="app-shell">
      <AppHeader />
      <section className="card login-box">
        <h1>Login tidak digunakan</h1>
        <p className="muted">Dashboard revisi ini memakai akses langsung tanpa login. Buka dashboard fasilitator untuk membuat atau melanjutkan report store.</p>
        <Link className="btn green" href="/facilitator">Buka Dashboard Fasilitator</Link>
      </section>
    </main>
  );
}
