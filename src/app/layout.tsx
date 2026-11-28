import type { Metadata, Viewport } from 'next';
import { IBM_Plex_Mono, Instrument_Sans, Urbanist } from 'next/font/google';
import './globals.css';
import { Providers } from './providers';

const instrumentSans = Instrument_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-instrument-sans',
  display: 'swap',
});

const urbanist = Urbanist({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-urbanist',
  display: 'swap',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-ibm-plex-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'ArthaDvisor — Quantitative MF Planning Suite',
  description:
    'Free, open-source Indian mutual fund planning, historical research, portfolio X-ray, and tax-aware SWP simulator. Zero data leaves your browser.',
  keywords: [
    'mutual fund',
    'SIP calculator',
    'XIRR',
    'rolling returns',
    'portfolio overlap',
    'India',
    'AMFI',
  ],
  authors: [{ name: 'ArthaDvisor' }],
  robots: 'index, follow',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
  },
  openGraph: {
    type: 'website',
    siteName: 'ArthaDvisor',
    title: 'ArthaDvisor — Quantitative MF Planning Suite',
    description:
      'Free, open-source Indian mutual fund planning, historical research, portfolio X-ray, and tax-aware SWP simulator. Zero data leaves your browser.',
    url: 'https://arthadvisor.vercel.app',
  },
  twitter: {
    card: 'summary',
    title: 'ArthaDvisor — Quantitative MF Planning Suite',
    description:
      'Free, open-source Indian mutual fund research workbench. SIP, XIRR, rolling returns, portfolio overlap. Zero logins, zero data leaks.',
  },
};

export const viewport: Viewport = {
  themeColor: '#121212',
  width: 'device-width',
  initialScale: 1,
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('ad_theme');if(t==='light'){document.documentElement.dataset.theme='light';document.documentElement.classList.remove('dark');document.documentElement.classList.add('light');}else{document.documentElement.dataset.theme='dark';document.documentElement.classList.remove('light');document.documentElement.classList.add('dark');}}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      data-theme="dark"
      suppressHydrationWarning
      className={`dark ${instrumentSans.variable} ${urbanist.variable} ${ibmPlexMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="bg-[var(--ad-paper)] text-[var(--ad-ink)] antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
