'use client';

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import {
  BEHAVIOR_METRICS,
  CREW_LEVELS,
  SPEED_CASHIER_METRICS,
  CrewBehaviorRow,
  CrewMember,
  CrewSpeedRow,
  ReportData,
  SpeedAccuracyGroup
} from '@/lib/types';
import { calculateSuggestPosition, formatStandard, ICE_TEA_STANDARD_MS, KSK_STANDARD_MS } from '@/lib/evaluation';

function shortLabel(label: string) {
  const map: Record<string, string> = {
    'Berterimakasih': 'Terima kasih',
    'Cekatan & Inisiatif': 'Cekatan',
    'Personal Hygiene': 'Hygiene',
    'Kebersihan Area Kerja': 'Area Kerja',
    'Cross Selling': 'Cross Sell',
    'Suggestive Selling': 'Suggestive',
    'Informasikan Harga dan pembayaran': 'Info Harga',
    'Menyerahkan Barang': 'Serah Barang',
    'KSK Sesuai SOP': 'KSK SOP',
    'ICE TEA Sesuai SOP': 'ICE TEA SOP'
  };
  return map[label] ?? label;
}

function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result.length ? result : [[]];
}

function PdfLogo() {
  return (
    <div className="pdf-logo">
      <div className="fg" />
      <div className="fw">FamilyMart</div>
      <div className="fb" />
    </div>
  );
}

function PageTitle({ children, subtitle }: { children: ReactNode; subtitle?: string }) {
  return (
    <>
      <PdfLogo />
      <div className="pdf-title-row"><h2>{children}</h2>{subtitle ? <div className="pdf-subtitle">{subtitle}</div> : null}</div>
    </>
  );
}

function Placeholder() {
  return <div className="avatar-pdf" />;
}

function PhotoOrEmpty({ src, className = '' }: { src?: string; className?: string }) {
  if (!src) return <div className={`photo-empty ${className}`} />;
  return <img src={src} alt="uploaded" className={className} />;
}

function checkLabel(value?: string) {
  return value === 'Y' ? 'OK' : '-';
}

function displayDate(value: string) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' });
}

function CoverPage({ report }: { report: ReportData }) {
  const facilitator = [report.general.facilitator, report.general.facilitator2].filter(Boolean).join(' / ') || '-';
  return (
    <section className="pdf-page cover-page-pdf">
      {report.general.coverPhotoUrl ? <img className="cover-photo" src={report.general.coverPhotoUrl} alt="Cover" /> : <div className="cover-placeholder">Foto Cover</div>}
      <div className="cover-bars"><div className="green" /><div className="blue" /></div>
      <div className="cover-left">
        <h1>{report.general.title}<br />{report.general.subtitle}</h1>
        <div className="cover-store">{report.storeName || 'Nama Store'}</div>
        <div className="cover-info">
          <span>Store Leader</span><span>:</span><b>{report.general.storeLeader || '-'}</b>
          <span>Kode Toko</span><span>:</span><b>{report.general.storeCode || report.storeKey || '-'}</b>
          <span>Area Manager</span><span>:</span><b>{report.general.areaManager || '-'}</b>
          <span>Regional Manager</span><span>:</span><b>{report.general.regionalManager || '-'}</b>
          <span>Store Type</span><span>:</span><b>{report.general.storeType || '-'}</b>
          <span>MPA/MPS</span><span>:</span><b>{report.general.mpaMps || '-'}</b>
          <span>Tanggal Pelaksanaan</span><span>:</span><b>{displayDate(report.general.date)}</b>
          <span>Fasilitator</span><span>:</span><b>{facilitator}</b>
        </div>
      </div>
    </section>
  );
}

function CrewPage({ crews, startIndex = 0 }: { crews: CrewMember[]; startIndex?: number }) {
  return (
    <section className="pdf-page crew-store-page">
      <PageTitle>Crew Store</PageTitle>
      <div className="crew-single-grid-pdf">
        {crews.map((crew, index) => (
          <table className="crew-single-table-pdf" key={crew.id}>
            <tbody>
              <tr><th colSpan={2}>{startIndex + index + 1}. {crew.name || '-'}</th></tr>
              <tr>
                <td className="crew-single-photo" rowSpan={2}>{crew.photoUrl || crew.groomingPhotoUrl ? <img src={crew.photoUrl || crew.groomingPhotoUrl} alt={crew.name} /> : <Placeholder />}</td>
                <td><span>NIK</span><b>{crew.nik || '-'}</b></td>
              </tr>
              <tr><td><span>LEVEL</span><b>{crew.level.replace('NS3', 'NS 3')}</b></td></tr>
            </tbody>
          </table>
        ))}
      </div>
    </section>
  );
}

function BehaviorTable({ rows, crews }: { rows: CrewBehaviorRow[]; crews: CrewMember[] }) {
  const crewMap = new Map(crews.map((crew) => [crew.id, crew]));
  return (
    <table className="pdf-table behavior-pdf-table">
      <thead>
        <tr>
          <th className="name-col" rowSpan={2}>Nama Crew</th>
          <th className="group-head" colSpan={5}>Service</th>
          <th className="group-head" colSpan={3}>Team Work</th>
          <th className="group-head" colSpan={2}>Hygiene</th>
          <th className="group-head" colSpan={1}>Grooming</th>
          <th className="text-col" rowSpan={2}>Gap Learning</th>
          <th className="text-col" rowSpan={2}>Gap non-Learning</th>
          <th className="text-col" rowSpan={2}>Correction</th>
        </tr>
        <tr>
          {BEHAVIOR_METRICS.map((metric) => (
            <th className="rotate-head" key={metric}><div>{shortLabel(metric)}</div></th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const crew = crewMap.get(row.crewId);
          return (
            <tr key={row.crewId}>
              <td className="name-col">{crew?.name || '-'}</td>
              {BEHAVIOR_METRICS.map((metric) => <td className="check-col" key={metric}>{checkLabel(row.values[metric])}</td>)}
              <td>{row.gapLearning || '-'}</td>
              <td>{row.gapNonLearning || '-'}</td>
              <td>{row.correction || '-'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function BehaviorPage({ rows, crews }: { rows: CrewBehaviorRow[]; crews: CrewMember[] }) {
  return (
    <section className="pdf-page">
      <PageTitle>Crew Behavior</PageTitle>
      <BehaviorTable rows={rows} crews={crews} />
    </section>
  );
}

function BehaviorCoverPage() {
  return (
    <section className="pdf-page team-cover-page behavior-cover-page">
      <PdfLogo />
      <div className="team-cover-content behavior-cover-content">
        <h1>Crew Behavior</h1>
        <p>Observation Summary</p>
      </div>
    </section>
  );
}

function SpeedCrewTable({ rows, crews }: { rows: CrewSpeedRow[]; crews: CrewMember[] }) {
  const crewMap = new Map(crews.map((crew) => [crew.id, crew]));
  return (
    <table className="pdf-table speed-crew-table">
      <thead>
        <tr>
          <th className="name-col" rowSpan={2}>Nama</th>
          <th className="group-head" colSpan={SPEED_CASHIER_METRICS.length}>Cashier</th>
          <th className="group-head" colSpan={4}>Barista</th>
          <th className="text-col" rowSpan={2}>Gap Learning</th>
          <th className="text-col" rowSpan={2}>Gap Non-Learning</th>
          <th className="text-col" rowSpan={2}>Correction</th>
          <th className="suggest-col" rowSpan={2}>Suggest Position</th>
        </tr>
        <tr>
          {SPEED_CASHIER_METRICS.map((metric) => <th className="rotate-head" key={metric}><div>{shortLabel(metric)}</div></th>)}
          <th className="rotate-head"><div>KSK SOP</div></th>
          <th className="rotate-head time-head"><div>Waktu KSK {formatStandard(KSK_STANDARD_MS)}</div></th>
          <th className="rotate-head"><div>ICE TEA SOP</div></th>
          <th className="rotate-head time-head"><div>Waktu ICE TEA {formatStandard(ICE_TEA_STANDARD_MS)}</div></th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const crew = crewMap.get(row.crewId);
          return (
            <tr key={row.crewId}>
              <td className="name-col">{crew?.name || '-'}</td>
              {SPEED_CASHIER_METRICS.map((metric) => <td className="check-col" key={metric}>{checkLabel(row.values[metric])}</td>)}
              <td className="check-col">{checkLabel(row.values['KSK Sesuai SOP'])}</td>
              <td className="time-col">{row.kskTime || '-'}</td>
              <td className="check-col">{checkLabel(row.values['ICE TEA Sesuai SOP'])}</td>
              <td className="time-col">{row.iceTeaTime || '-'}</td>
              <td>{row.gapLearning || '-'}</td>
              <td>{row.gapNonLearning || '-'}</td>
              <td>{row.correction || '-'}</td>
              <td className="suggest-col"><b>{calculateSuggestPosition(row) || 'Belum Memenuhi'}</b></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function SpeedCrewCoverPage() {
  return (
    <section className="pdf-page team-cover-page speed-crew-cover-page">
      <PdfLogo />
      <div className="team-cover-content speed-crew-cover-content">
        <h1>Speed &amp; Accuracy Crew<br /><span>(Hasil Test Per Crew)</span></h1>
      </div>
    </section>
  );
}

function SpeedCrewPage({ rows, crews }: { rows: CrewSpeedRow[]; crews: CrewMember[] }) {
  return (
    <section className="pdf-page speed-page">
      <PageTitle subtitle="(Hasil Test Per Crew)">Speed & Accuracy Crew</PageTitle>
      <SpeedCrewTable rows={rows} crews={crews} />
    </section>
  );
}

function TransactionProducts({ group, index }: { group: SpeedAccuracyGroup; index: number }) {
  const trx = group.transactions[index];
  if (!trx) return null;
  const products = trx.products.length ? trx.products : [{ id: `empty-${trx.id}`, product: '-', qty: 1 }];
  return (
    <table className="trx-table">
      <thead>
        <tr><th className="trx-no-col">Trx</th><th>Produk</th><th className="trx-qty-col">Qty</th></tr>
      </thead>
      <tbody>
        {products.map((item, rowIndex) => (
          <tr key={item.id}>
            {rowIndex === 0 ? <td className="trx-no-cell" rowSpan={products.length}>{trx.label}</td> : null}
            <td className="trx-product-name">{item.product || '-'}</td><td className="trx-qty-cell">{item.qty || '-'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TeamCell({ group }: { group: SpeedAccuracyGroup }) {
  const teamText = (group.roleComposition || group.teamMembers || '-').trim();
  const lines = teamText.split('\n').map((line) => line.trim()).filter(Boolean);
  const [modeLine, ...roleLines] = lines.length ? lines : ['-'];
  return (
    <div className="team-cell-content">
      <div className="team-mode-line">{modeLine}</div>
      {roleLines.length ? (
        <div className="team-role-lines">
          {roleLines.map((line) => <div key={line}>{line}</div>)}
        </div>
      ) : null}
    </div>
  );
}

function TeamSpeedCoverPage() {
  return (
    <section className="pdf-page team-cover-page">
      <PdfLogo />
      <div className="team-cover-content">
        <h1>Speed &amp; Accuracy Team</h1>
      </div>
    </section>
  );
}

function TeamSpeedPage({ group }: { group: SpeedAccuracyGroup }) {
  const transactions = group.transactions.slice(0, 4);
  return (
    <section className="pdf-page team-speed-page">
      <PageTitle>{group.title}</PageTitle>
      <table className="team-pdf-table">
        <thead>
          <tr>
            <th className="team-col">Team</th>
            <th className="products-col">Transaksi / Produk</th>
            <th className="target-col">Target<br />Waktu</th>
            <th className="actual-col">Actual</th>
            <th className="note-col">Keterangan</th>
            <th className="note-col">Gap Finding</th>
            <th className="note-col">Correction</th>
          </tr>
        </thead>
        <tbody>
          {transactions.map((trx, index) => (
            <tr key={trx.id}>
              {index === 0 ? <td className="team-members-pdf" rowSpan={transactions.length}><TeamCell group={group} /></td> : null}
              <td className="products-cell"><TransactionProducts group={group} index={index} /></td>
              <td className="target-col">{trx.targetTime}</td>
              <td className="actual-col">{trx.actualTime || '-'}</td>
              <td className="note-cell">{trx.keterangan || '-'}</td>
              <td className="note-cell">{trx.gapFinding || '-'}</td>
              <td className="note-cell">{trx.correction || '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
function splitSummaryItems(report: ReportData) {
  const pages: ReportData['summaryItems'][] = [];
  let current: ReportData['summaryItems'] = [];
  let weight = 0;
  report.summaryItems.forEach((item) => {
    const itemWeight = 1 + Math.ceil(((item.keterangan || '').length + (item.koreksi || '').length) / 210);
    if (current.length && (current.length >= 5 || weight + itemWeight > 8)) {
      pages.push(current);
      current = [];
      weight = 0;
    }
    current.push(item);
    weight += itemWeight;
  });
  if (current.length) pages.push(current);
  return pages.length ? pages : [[]];
}

function SummaryPage({ items }: { items: ReportData['summaryItems'] }) {
  return (
    <section className="pdf-page">
      <PageTitle>Summary</PageTitle>
      <table className="summary-table">
        <thead><tr><th>Jenis</th><th>Keterangan</th><th>Koreksi</th></tr></thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id}><td>{item.jenis}</td><td>{item.keterangan}</td><td>{item.koreksi}</td></tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function SummaryCoverPage() {
  return (
    <section className="pdf-page team-cover-page summary-cover-page">
      <PdfLogo />
      <div className="team-cover-content summary-cover-content">
        <h1>Summary</h1>
        <p>Key Findings & Correction Plan</p>
      </div>
    </section>
  );
}

function PhotoCollagePage({ title, photos }: { title: string; photos: string[] }) {
  const fill = [...photos];
  while (fill.length < 10) fill.push('');
  return (
    <section className="pdf-page">
      <PageTitle>{title}</PageTitle>
      <div className="photo-grid-pdf">
        {fill.slice(0, 10).map((src, index) => src ? <img src={src} key={`${src}-${index}`} alt="Dokumentasi" /> : <div className="photo-empty" key={`empty-${index}`} />)}
      </div>
    </section>
  );
}

function LayoutPage({ title, photos, type }: { title: string; photos: string[]; type: 'layout' | 'planogram' }) {
  const fill = [...photos];
  while (fill.length < 4) fill.push('');
  return (
    <section className="pdf-page">
      <PageTitle>{title}</PageTitle>
      <div className={type === 'layout' ? 'layout-grid-pdf' : 'planogram-grid-pdf'}>
        {fill.slice(0, 4).map((src, index) => <PhotoOrEmpty src={src} key={`${src}-${index}`} />)}
      </div>
    </section>
  );
}

function ThankYouPage({ note }: { note: string }) {
  return <section className="pdf-page"><div className="thankyou">{note || '"Thank You"'}</div></section>;
}

export function ReportPreview({ report, variant = 'standard' }: { report: ReportData; variant?: 'standard' | 'corporate' }) {
  const crewSortOrder = new Map(CREW_LEVELS.map((level, index) => [level, index]));
  const sortedCrews = [...report.crews].sort((a, b) => (crewSortOrder.get(a.level) ?? 999) - (crewSortOrder.get(b.level) ?? 999) || a.name.localeCompare(b.name));
  const orderedBehaviorRows = sortedCrews.map((crew) => report.behaviorRows.find((row) => row.crewId === crew.id)).filter(Boolean) as CrewBehaviorRow[];
  const orderedSpeedRows = sortedCrews.map((crew) => report.speedRows.find((row) => row.crewId === crew.id)).filter(Boolean) as CrewSpeedRow[];
  const crewChunks = chunks(sortedCrews, 6);
  const behaviorChunks = chunks(orderedBehaviorRows, 8);
  const speedChunks = chunks(orderedSpeedRows, 8);
  const docChunks = chunks(report.documentationPhotos, 10);
  const layoutChunks = chunks(report.layoutCounterPhotos, 4);
  const planoChunks = chunks(report.planogramPhotos, 4);
  const summaryChunks = splitSummaryItems(report);

  const pageItems = [
    { key: 'cover', node: <CoverPage report={report} /> },
    ...crewChunks.map((part, index) => ({ key: `crew-${index}`, node: <CrewPage crews={part} startIndex={index * 6} /> })),
    { key: 'behavior-cover', node: <BehaviorCoverPage /> },
    ...behaviorChunks.map((part, index) => ({ key: `behavior-${index}`, node: <BehaviorPage rows={part} crews={sortedCrews} /> })),
    { key: 'speed-crew-cover', node: <SpeedCrewCoverPage /> },
    ...speedChunks.map((part, index) => ({ key: `speed-${index}`, node: <SpeedCrewPage rows={part} crews={sortedCrews} /> })),
    { key: 'team-cover', node: <TeamSpeedCoverPage /> },
    ...report.speedGroups.map((group) => ({ key: `team-${group.id}`, node: <TeamSpeedPage group={group} /> })),
    { key: 'summary-cover', node: <SummaryCoverPage /> },
    ...summaryChunks.map((part, index) => ({ key: `summary-${index}`, node: <SummaryPage items={part} /> })),
    ...docChunks.map((part, index) => ({ key: `doc-${index}`, node: <PhotoCollagePage title="Dokumentasi Preparation & Simulasi Store" photos={part} /> })),
    ...layoutChunks.map((part, index) => ({ key: `layout-${index}`, node: <LayoutPage title="Layout Counter" photos={part} type="layout" /> })),
    ...planoChunks.map((part, index) => ({ key: `plano-${index}`, node: <LayoutPage title="Display Planogram" photos={part} type="planogram" /> })),
    { key: 'thanks', node: <ThankYouPage note={report.general.closingNote} /> }
  ];

  const [previewScale, setPreviewScale] = useState(1);

  useEffect(() => {
    function updatePreviewScale() {
      setPreviewScale(Math.min(1, Math.max(0.32, (window.innerWidth - 24) / 960)));
    }
    updatePreviewScale();
    window.addEventListener('resize', updatePreviewScale);
    return () => window.removeEventListener('resize', updatePreviewScale);
  }, []);

  const frameStyle: CSSProperties | undefined = previewScale < 1
    ? ({ width: `${960 * previewScale}px`, height: `${540 * previewScale}px`, '--preview-scale': String(previewScale) } as CSSProperties)
    : undefined;

  return (
    <div className={`report-stage ${variant === 'corporate' ? 'corporate-report-stage' : ''}`} id="report-preview">
      {pageItems.map((item) => <div className="pdf-page-frame" style={frameStyle} key={item.key}>{item.node}</div>)}
    </div>
  );
}
