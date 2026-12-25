import type { Metadata, Viewport } from 'next';
import { Be_Vietnam_Pro } from 'next/font/google';
import './globals.css';
import { Analytics } from '@vercel/analytics/next';

const beVietnam = Be_Vietnam_Pro({
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-be-vietnam',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Sir Handicap — Dữ liệu thể thao & Market Book Map',
  description:
    'Hệ thống phân tích dữ liệu thể thao, tín hiệu 1X2 / Over 2.5, mô phỏng NBA và bản đồ dòng tiền thị trường.',
};

export const viewport: Viewport = {
  themeColor: '#080C15',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" className={`dark ${beVietnam.variable}`}>
      <body className="font-sans selection:bg-gold/30 selection:text-goldSoft">
        {children}
      <Analytics />
      </body>
    </html>
  );
}
