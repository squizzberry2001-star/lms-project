'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AppHeader } from '@/components/AppHeader';
import { createBlankReport } from '@/lib/reportDefaults';
import { getHistory, saveReport } from '@/lib/localStore';
import { StoreHistoryItem } from '@/lib/types';
import { listRemoteReports, subscribeReports, convex, upsertRemoteReport } from '@/lib/convexClient';

export default function FacilitatorHome() {
  const [items, setItems] = useState<StoreHistoryItem[]>([]);
  const [storeName, setStoreName] = useState('');
  const [message, setMessage] = useState('');

  async function refresh() {
    const local = convex ? [] : getHistory();
    try {
      const remote = await listRemoteReports();
      const merged = convex ? remote : [...remote, ...local.filter((l) => !remote.some((r) => r.id === l.id))];
      setItems(merged);
      setMessage('');
    } catch (error) {
      setItems(local);
      setMessage(error instanceof Error ? error.message : 'Gagal memuat data remote.');
    }
  }

  useEffect(() => {
    refresh();
    const unsubscribe = subscribeReports(refresh);
    return unsubscribe;
  }, []);

  async function createNew() {
    if (!storeName.trim()) {
      setMessage('Isi nama store terlebih dahulu.');
      return;
    }
    const report = createBlankReport(storeName.trim().toUpperCase());
    if (convex) {
      try { await upsertRemoteReport(report); } catch { saveReport(report); }
    } else {
      saveReport(report);
    }
    window.location.href = `/facilitator/${report.id}`;
  }

  return (
    <main className="app-shell">
      <AppHeader />
      <div className="container grid">
        <section className="card hero-card">
          <p className="eyebrow">No Login</p>
          <h1>Dashboard Fasilitator</h1>
          <p className="muted">Buat NSO baru atau buka history store. Clear data store tersedia di halaman detail masing-masing store.</p>
          {!convex ? <p className="notice">Mode localStorage aktif. Untuk sinkronisasi realtime multi-device, isi NEXT_PUBLIC_CONVEX_URL.</p> : null}
          {message ? <p className="notice">{message}</p> : null}
          <div className="grid grid-2 align-end">
            <div className="field">
              <label>Nama Store Baru</label>
              <input
                value={storeName}
                onChange={(event) => setStoreName(event.target.value.toUpperCase())}
                autoCapitalize="characters"
                style={{ textTransform: 'uppercase' }}
                placeholder="CONTOH: FAMILYMART BRAGA BDG 3004"
              />
            </div>
            <div className="actions">
              <button className="btn green icon-home-btn" onClick={createNew}>＋ Create</button>
              <button className="btn secondary icon-home-btn" onClick={refresh}>↻ Refresh</button>
            </div>
          </div>
        </section>

        <section className="card">
          <h2>History Store</h2>
          <div className="history-list">
            {items.length === 0 ? <p className="muted">Belum ada NSO. Buat data baru untuk mulai input.</p> : null}
            {items.map((item) => (
              <div className="history-item" key={item.id}>
                <div>
                  <b>{item.storeName}</b><br />
                  <span className="muted">Updated: {new Date(item.updatedAt).toLocaleString('id-ID')}</span><br />
                  <span className="muted">Token audience: {item.audienceToken}</span>
                </div>
                <div className="actions">
                  <Link className="btn blue icon-home-btn" href={`/facilitator/${item.id}`}>✎ Buka</Link>
                  <Link className="btn secondary icon-home-btn" href={`/report/${item.id}`}>PDF</Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
