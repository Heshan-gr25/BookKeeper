import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Book-Keeper | Multi-Tenant Accounting Platform",
  description: "Cloud-based double-entry accounting platform for Sri Lankan businesses.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
