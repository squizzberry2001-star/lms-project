import Link from 'next/link';
import { AppHeader } from '@/components/AppHeader';

export default function HomePage() {
  return (
    <main className="app-shell">
      <AppHeader />
      <div className="container grid grid-2">
        <section className="card hero-card">
          <p className="eyebrow">Regional Bestie</p>
          <h1>NSO Report</h1>
          <p className="muted">Input fasilitator, peserta/audience, timer customer, realtime Convex, dan export PDF format slide 16:9.</p>
          <div className="actions">
            <Link className="btn green" href="/facilitator">Dashboard Fasilitator</Link>
          </div>
        </section>
        <section className="card feature-card">
          <h2>3 Halaman Utama</h2>
          <p><b>1. Fasilitator</b> untuk input report, QR, section, timer KSK/ICE TEA, dan PDF.</p>
          <p><b>2. Peserta/Audience</b> untuk input data crew dan foto grooming.</p>
          <p><b>3. Timer Customer</b> untuk customer transaksi pada kelompok aktif.</p>
        </section>
      </div>
    </main>
  );
}
