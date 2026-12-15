import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "رایان — دستیار هوشمند فارسی",
  description:
    "رایان: هوش مصنوعی فارسی‌زبان با الهام از Claude — گفت‌وگوی استریمی، پشتیبانی از Anthropic، OpenAI، Google و OpenRouter با پشتیبانی کامل راست‌به‌چپ.",
  applicationName: "رایان",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#faf9f5",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning>
      <body className="antialiased">{children}</body>
    </html>
  );
}
