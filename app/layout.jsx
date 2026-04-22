import { Fira_Code, Outfit, Work_Sans } from 'next/font/google';
import './globals.css';

const workSans = Work_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const outfit = Outfit({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-display',
  display: 'swap',
});

const firaCode = Fira_Code({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata = {
  title: '豆包视频创作控制台',
  description: '基于多个豆包网页版 Cookie 批量分发和执行 AI 视频创作任务',
};

export default function RootLayout({ children }) {
  return (
    <html lang="zh-CN">
      <body className={`${workSans.variable} ${outfit.variable} ${firaCode.variable}`}>{children}</body>
    </html>
  );
}
