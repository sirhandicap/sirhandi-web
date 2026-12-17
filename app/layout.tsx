import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Sir Handicap — Quant Sports Analytics & Market Book Map',
  description:
    'Hệ thống phân tích thể thao định lượng, tín hiệu 1X2 / Tài 2.5, mô phỏng NBA và bản đồ dòng tiền thị trường.',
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
    <html lang="vi" className="dark">
      <body className="antialiased selection:bg-gold/30 selection:text-goldSoft">
        {children}
      </body>
    </html>
  );
}
