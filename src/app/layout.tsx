import type { Metadata } from "next";
import { connection } from "next/server";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { IdleTimer } from "@/components/auth/IdleTimer";
import "./globals.css";

export const metadata: Metadata = {
  title: "dentsu podcast network (DPN)",
  description: "A curated marketplace connecting India's leading podcasts with advertiser demand through dentsu's managed ecosystem.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Ensure dynamic SSR on every request so Next.js injects the per-request CSP nonce automatically.
  await connection();
  return (
    <html
      lang="en"
      className={`h-full antialiased dark`}
    >
      <body className="min-h-full flex flex-col font-sans">
        <IdleTimer />
        <Navbar />
        <main className="flex-1">{children}</main>
        <Footer />
      </body>
    </html>
  );
}
