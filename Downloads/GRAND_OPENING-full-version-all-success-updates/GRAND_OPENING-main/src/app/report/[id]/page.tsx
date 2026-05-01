'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { AppHeader } from '@/components/AppHeader';
import { ReportPreview } from '@/components/ReportPreview';
import { getReport } from '@/lib/localStore';
import { loadRemoteReport } from '@/lib/convexClient';
import { ReportData } from '@/lib/types';
import { exportReportToPdf } from '@/lib/pdfExport';
import { syncCrewDependentRows } from '@/lib/reportDefaults';

export default function ReportPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [report, setReport] = useState<ReportData | null>(null);
  const [message, setMessage] = useState('Loading...');
  const [downloading, setDownloading] = useState(false);
  const [corporateMode, setCorporateMode] = useState(false);

  useEffect(() => {
    async function load() {
      let remote: ReportData | null = null;
      try { remote = await loadRemoteReport(id); } catch { /* ignore */ }
      const local = getReport(id);
      const loaded = remote ?? local;
      setReport(loaded ? syncCrewDependentRows(loaded) : null);
      setMessage(loaded ? '' : 'Report tidak ditemukan.');
    }
    load();
  }, [id]);

  async function downloadPdf() {
    if (!report) return;
    setDownloading(true);
    try {
      await exportReportToPdf(`Regional Bestie NSO Report - ${report.storeName}`);
    } finally {
      setDownloading(false);
    }
  }

  if (!report) {
    return <main><AppHeader /><div className="container"><section className="card"><p>{message}</p><Link href="/facilitator">Kembali</Link></section></div></main>;
  }

  return (
    <main>
      <AppHeader title={`Preview PDF - ${report.storeName}`} />
      <div className="print-toolbar no-print">
        <Link className="btn secondary" href={`/facilitator/${report.id}`}>Edit Data</Link>
        <button className="btn green download-btn" disabled={downloading} onClick={downloadPdf}>{downloading ? <span className="spinner" /> : null}{downloading ? 'Membuat PDF...' : 'Download PDF'}</button>
        <button className={corporateMode ? 'btn blue active' : 'btn secondary'} onClick={() => setCorporateMode((value) => !value)}>{corporateMode ? 'Versi Corporate Aktif' : 'Generate Versi Corporate'}</button>
        <button className="btn blue" onClick={() => window.print()}>Print Browser</button>
        <span className="muted">Export memakai halaman 960 x 540 pt.</span>
      </div>
      {downloading ? <div className="pdf-loading no-print"><span className="spinner large" /> Menyiapkan PDF...</div> : null}
      <ReportPreview report={report} variant={corporateMode ? 'corporate' : 'standard'} />
    </main>
  );
}
