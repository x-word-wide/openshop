import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "OpenShop",
  description: "Programmable multi-milestone escrow on Base",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
