import type { Metadata } from 'next';
import { Figtree } from 'next/font/google';
import localFont from 'next/font/local';
import { QueryProvider } from '@/components/providers/QueryProvider';
import './globals.css';

// design.md §5: Switzer for headings, Figtree for body text and for numbers
// (tabular figures). Switzer is fetched by scripts/fetch-fonts.mjs, not committed.
const switzer = localFont({
  src: './fonts/Switzer-Variable.woff2',
  variable: '--font-switzer',
  weight: '100 900',
});

const figtree = Figtree({
  variable: '--font-figtree',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  metadataBase: new URL('http://localhost:3001'),
  title: {
    default: 'OhMyPos — Multi-Branch Point of Sale & Back-Office',
    template: '%s | OhMyPos',
  },
  description:
    'Modern Point of Sale and back-office management system designed for multi-branch F&B businesses. Real-time inventory, sales, and financial reconciliation.',
  applicationName: 'OhMyPos',
  authors: [{ name: 'OhMyPos Team' }],
  keywords: [
    'point of sale',
    'POS',
    'F&B',
    'inventory management',
    'back office',
    'reconciliation',
    'multi-branch',
  ],
  alternates: {
    canonical: '/',
  },
  openGraph: {
    title: 'OhMyPos — Multi-Branch Point of Sale & Back-Office',
    description:
      'Modern Point of Sale and back-office management system designed for multi-branch F&B businesses.',
    url: '/',
    siteName: 'OhMyPos',
    images: [
      {
        url: '/logo.png',
        width: 512,
        height: 512,
        alt: 'OhMyPos Logo',
      },
    ],
    locale: 'id_ID',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'OhMyPos — Multi-Branch Point of Sale & Back-Office',
    description:
      'Modern Point of Sale and back-office management system designed for multi-branch F&B businesses.',
    images: ['/logo.png'],
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="id"
      className={`${switzer.variable} ${figtree.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <QueryProvider>{children}</QueryProvider>
      </body>
    </html>
  );
}
