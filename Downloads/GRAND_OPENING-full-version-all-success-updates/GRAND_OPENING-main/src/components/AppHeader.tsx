'use client';

import Link from 'next/link';

export function AppHeader({ title = 'Regional Bestie NSO Report' }: { title?: string }) {
  return (
    <header className="topbar">
      <Link href="/facilitator" className="brand" style={{ textDecoration: 'none' }}>
        <span className="brand-badge" aria-hidden="true">
          <span className="g" />
          <span className="w">FamilyMart</span>
          <span className="b" />
        </span>
        <span>{title}</span>
      </Link>
      <div className="actions">
        <Link className="btn secondary" href="/facilitator">Fasilitator</Link>
      </div>
    </header>
  );
}
