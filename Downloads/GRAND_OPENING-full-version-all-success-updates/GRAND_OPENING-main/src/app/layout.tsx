import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import '@/styles/report.css';
import { ConvexClientProvider } from './ConvexClientProvider';

export const metadata: Metadata = {
  title: 'Regional Bestie NSO Report',
  description: 'Dashboard fasilitator dan audience untuk generate PDF NSO report.'
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id">
      <body><ConvexClientProvider>{children}</ConvexClientProvider></body>
    </html>
  );
}
