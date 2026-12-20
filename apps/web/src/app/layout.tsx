import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';

import { Providers } from '@/components/providers';
import './globals.css';

// Arabic-capable font (Geist has weak Arabic coverage). Loaded at RUNTIME via a
// <link> to Google Fonts (see <head> below) instead of next/font/google, so the
// production build never needs network access. --font-arabic + the Tajawal/Cairo
// fallbacks are defined in globals.css, so Arabic still renders cleanly offline.

const dirOf = (l?: string): 'rtl' | 'ltr' => (l === 'ar' ? 'rtl' : 'ltr');

export const metadata: Metadata = {
  title: {
    default: 'Industry360 — Switchgear Assembly Execution',
    template: '%s | Industry360',
  },
  description:
    'Industry360 SWG360: execution system for switchgear panel assembly — release gate, e-traveler, scan-to-verify, torque, routine tests, FAT, data books, dispatch and safety.',
  keywords: ['MES', 'Switchgear', 'IEC 62271-200', 'IEC 61439', 'Traceability', 'Data book', 'FAT'],
  authors: [{ name: 'Industry360' }],
  creator: 'Industry360',
  publisher: 'Industry360',
  manifest: '/manifest.json',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '32x32' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
  robots: {
    index: false,
    follow: false,
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f6f8f7' },
    { media: '(prefers-color-scheme: dark)', color: '#0b1310' },
  ],
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const locale = (await cookies()).get('locale')?.value ?? 'en';
  return (
    <html
      lang={locale}
      dir={dirOf(locale)}
      suppressHydrationWarning
      className={`${GeistSans.variable} ${GeistMono.variable}`}
    >
      <head>
        {/* Arabic webfont at runtime (build stays offline). Falls back to Tajawal/Cairo/system. */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap"
        />
      </head>
      <body className="min-h-screen bg-background font-sans antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
